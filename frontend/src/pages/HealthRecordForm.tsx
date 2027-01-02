import { stampToRu } from '../utils/recordStamp';
import { isMissing } from '../utils/notFound';
import { Fragment, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { isAxiosError } from 'axios';
import { showToast } from '../utils/toast';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { useSessionDraft } from '../hooks/useSessionDraft';
import { useTypedDateProblems } from '../hooks/useTypedDateProblems';
import { deleteWithUndo } from '../utils/deferredDelete';
import { getApiErrorMessage } from '../utils/apiError';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { goBack } from '../utils/navigation';
import { useForm, FormProvider, useWatch } from 'react-hook-form';
import { useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MdButton, MdForm, MdSwitch } from '../components/md';
import { usePet } from '../hooks/usePet';
import { useAuth } from '../hooks/useAuth';
import { useEventTypes } from '../hooks/useEventTypes';
import { actorLabel } from '../utils/memberDisplay';
import type { EventType } from '../services/eventTypes.service';
import { isDefaultableField, type FormSettings } from '../utils/formsConfig';
import { petsService, type Pet } from '../services/pets.service';
import { hardBounds, shown } from '../utils/fieldBounds';
import { ChoiceChip, ChoiceChips } from '../components/ChoiceChips';
import { showUndo } from '../utils/undo';
import { formatDate, formatTime } from '../utils/dateUtils';
import type { FormField as FormFieldType } from '../utils/formsConfig';
import { getCurrentDate, getCurrentTime } from '../utils/dateUtils';
import { healthRecordsService, type HealthRecord, type TimelinePage } from '../services/healthRecords.service';
import { FormField } from '../components/FormField';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/LoadError';
import { NoPetState } from '../components/NoPetState';
import { ChevronDown, PawPrint } from 'lucide-react';
import { onInvalidSubmit } from '../utils/formErrors';
import { wallDate, wallTime } from '../utils/timezone';
import { FormPetBadge } from '../components/FormPetBadge';
import './HealthRecordForm.css';

function normalizeRecordData(data: HealthRecord, fields: FormFieldType[]) {
  const formData: Record<string, unknown> = {
    pet_id: data.pet_id || '',
    comment: data.comment ?? '',
  };

  if (data.date_time) {
    formData.date = wallDate(String(data.date_time));
    formData.time = wallTime(String(data.date_time));
  } else {
    formData.date = data.date ? String(data.date) : '';
    formData.time = data.time ? String(data.time) : '';
  }

  const rawFields = data.fields ?? {};
  for (const field of fields) {
    const raw = rawFields[field.name];
    if (field.type === 'select' && field.options) {
      const norm = raw !== undefined && raw !== null ? String(raw).trim() : '';
      const match = field.options.find((opt) => String(opt.value) === norm);
      formData[field.name] = match ? String(match.value) : norm;
    } else if (field.type === 'number') {
      formData[field.name] = raw !== undefined && raw !== null && raw !== '' ? raw : '';
    } else {
      formData[field.name] = raw !== undefined && raw !== null ? String(raw) : '';
    }
  }

  return formData;
}

/** Builds the field list + title for a registered event type. Date, time
 *  and comment aren't part of `eventType.fields` — every type gets them
 *  the same way, so they're rendered separately (see below) rather than
 *  duplicated into every type's own field list. */
function buildFields(eventType: EventType): FormFieldType[] {
  return eventType.fields.map((f) => ({
    name: f.name,
    type: f.type,
    label: f.label,
    required: f.required,
    options: f.options,
    min: f.min ?? undefined,
    max: f.max ?? undefined,
    step: f.step ?? undefined,
    id: `${eventType.key}-${f.name}`,
  }));
}

/** The times a record is most often written down for after the fact. */
const WHEN_CHOICES: { label: string; at: (now: Date) => Date }[] = [
  { label: 'Сейчас', at: (now) => now },
  { label: 'Час назад', at: (now) => new Date(now.getTime() - 60 * 60 * 1000) },
  { label: '2 часа назад', at: (now) => new Date(now.getTime() - 2 * 60 * 60 * 1000) },
  { label: 'Вчера в это время', at: (now) => new Date(now.getTime() - 24 * 60 * 60 * 1000) },
];

interface SavedRecord {
  message: string;
  id?: string;
}

/** The answer the server gives when the record the person is saving is already written
 *  (web/events.py): the same request sent twice within a few minutes is one record, and the
 *  second answer names the first one. Only that answer counts; any other refusal is a refusal. */
function savedByResponse(err: unknown): SavedRecord | null {
  if (!isAxiosError(err) || err.response?.status !== 409) return null;
  const body = err.response.data as { code?: string; existing?: { id?: string } } | undefined;
  if (body?.code !== 'duplicate_event' || !body.existing?.id) return null;
  return { id: body.existing.id, message: 'Запись уже сохранена' };
}

export function HealthRecordForm() {
  const { type, id } = useParams<{ type: string; id?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { pets, selectedPetId, selectedPetName, getSelectedPet, selectPet, isFetched: petsFetched, isError: petsError, refetchPets } = usePet();
  const { username: currentUsername } = useAuth();
  const queryClient = useQueryClient();
  const { eventTypesByKey, isLoading: eventTypesLoading } = useEventTypes();

  const eventType = type ? eventTypesByKey[type] : undefined;
  const fields = useMemo(() => (eventType ? buildFields(eventType) : []), [eventType]);
  const hasNumberField = useMemo(() => fields.some((f) => f.type === 'number'), [fields]);
  // The last few values of each number field for this pet: «195, 200» for a portion is one tap.
  const lastRecords = useQuery({
    queryKey: ['recent-values', selectedPetId, type],
    queryFn: () => healthRecordsService.getList(type!, selectedPetId!, 1, 12),
    enabled: !!selectedPetId && !!type && !id && (!eventType || hasNumberField),
    staleTime: 60_000,
  });
  const recentValues = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const field of fields) {
      if (field.type !== 'number') continue;
      const seen: string[] = [];
      for (const record of lastRecords.data?.items ?? []) {
        const raw = record.fields?.[field.name];
        if (raw === undefined || raw === null || raw === '') continue;
        const value = String(raw);
        if (!seen.includes(value)) seen.push(value);
        if (seen.length === 3) break;
      }
      out[field.name] = seen;
    }
    return out;
  }, [fields, lastRecords.data]);

  // Create Zod schema dynamically from the type's own fields, plus the
  // date/time/comment every event shares.
  const schema = useMemo(() => {
    const baseFields: Record<string, z.ZodTypeAny> = {
      pet_id: z.string().min(1),
      date: z.string().min(1, 'Выберите дату'),
      time: z.string().min(1, 'Выберите время'),
      comment: z.string().optional(),
    };

    return z.object(
      fields.reduce((acc: Record<string, z.ZodTypeAny>, field) => {
        if (field.type === 'number') {
          // Only enforce a bound the field actually declares — `field.min
          // || 0` used to apply an implicit "can't be negative" to every
          // numeric field, including ones with no declared min at all.
          let numberSchema = z.number({
            // An empty field is asked for by name; something that is not a number is told how a number is written.
            error: (issue) => (issue.input === undefined || issue.input === null ? `Укажите ${field.label.toLowerCase()}` : 'Введите число, например 4,5'),
          });
          const hard = hardBounds(type, field.name);
          const lowest = hard ? Math.max(field.min ?? -Infinity, hard[0]) : field.min;
          const highest = hard ? Math.min(field.max ?? Infinity, hard[1]) : field.max;
          if (lowest !== undefined && Number.isFinite(lowest)) {
            numberSchema = numberSchema.min(lowest, `Не меньше ${shown(lowest)}`);
          }
          if (highest !== undefined && Number.isFinite(highest)) {
            numberSchema = numberSchema.max(highest, `Не больше ${shown(highest)}`);
          }
          const baseSchema = z.preprocess((val) => {
            if (val === '' || val === undefined || val === null) return undefined;
            // A Russian number pad types «4,5»: a comma is a decimal point, and a thin or plain space between thousands is not part of the number.
            if (typeof val === 'string') {
              const text = val.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
              const number = Number(text);
              return text !== '' && Number.isFinite(number) ? number : val;
            }
            return val;
          }, numberSchema);

          acc[field.name] = field.required ? baseSchema : baseSchema.optional().nullable();
        } else {
          acc[field.name] = field.required
            ? z.string().min(1, field.type === 'select' ? 'Выберите' : 'Введите')
            : z.string().optional();
        }
        return acc;
      }, baseFields)
    );
  }, [fields, type]);

  const isEditing = !!id;
  const initialRecord = useMemo((): HealthRecord | undefined => {
    if (!isEditing || !id) return undefined;
    const fromState = (location.state as { recordData?: HealthRecord } | null)?.recordData;
    if (fromState && fromState._id === id) return fromState;
    const timelines = queryClient.getQueriesData<InfiniteData<TimelinePage>>({ queryKey: ['timeline'] });
    for (const [, timeline] of timelines) {
      for (const page of timeline?.pages ?? []) {
        const hit = page.items.find((item) => item._id === id);
        if (hit) return hit;
      }
    }
    return undefined;
  }, [isEditing, id, location.state, queryClient]);
  const [isLoading, setIsLoading] = useState(isEditing && !initialRecord);
  const initializedRecordId = useRef<string | null>(null);
  // The record did not load: the form says so on itself and offers to try again, instead of
  // throwing the person out to the feed.
  const [loadError, setLoadError] = useState(false);
  // The record is not there (deleted, or a link to it is old): said as it is, with no «Повторить».
  const [notFound, setNotFound] = useState(false);
  // Both flags are set together, so a failure after a missing record cannot leave «not found» on the screen.
  const markLoadFailed = (err: unknown) => {
    const gone = isMissing(err);
    setNotFound(gone);
    setLoadError(!gone);
  };
  // A save that is already in flight: a second press while the first is unanswered is the same
  // save, and must not become a second record.
  const savingRef = useRef(false);
  // Who wrote the record down: a household of several people looks at this line to know whom to ask.
  const [recordedBy, setRecordedBy] = useState<string | null>(initialRecord?.username ?? null);
  // When the record was written, in the viewer's own clock: «кто и когда записал».
  const [recordedAt, setRecordedAt] = useState<string | null>(
    typeof initialRecord?.created_at === 'string' ? stampToRu(initialRecord.created_at) : null,
  );
  // The pet the record belongs to, as the record itself says: the form names it, and an edit is saved to it.
  const [recordPetId, setRecordPetId] = useState<string | null>(initialRecord?.pet_id || null);

  // The fields of a new record that can hold a default, and which of them came filled from the person's own defaults.
  // The weight itself is what changes each time; everything else about a record can be remembered.
  const defaultableFields = useMemo(
    () => (!isEditing && type ? fields.filter((f) => isDefaultableField(f) && !(type === 'weight' && f.name === 'weight')) : []),
    [isEditing, type, fields],
  );
  // Which fields are remembered for this pet: what the person has switched, else whatever is remembered already.
  const [pinChanged, setPinChanged] = useState<Record<string, boolean>>({});

  const defaultValues = useMemo((): Record<string, unknown> => {
    if (isEditing && initialRecord && fields.length > 0) {
      return normalizeRecordData(initialRecord, fields);
    }
    // The pet's own: its food or drops are about it, and everyone who can add its records starts from the same.
    const settings: FormSettings = getSelectedPet?.form_defaults ?? {};
    const values: Record<string, string | undefined> = {
      date: isEditing ? '' : getCurrentDate(),
      time: isEditing ? '' : getCurrentTime(),
      pet_id: selectedPetId || '',
      comment: '',
    };

    for (const field of fields) {
      values[field.name] = field.type === 'number' ? undefined : '';
    }

    // A required choice starts with its first option, and the value says so too.
    // The row has always drawn that first option (see FormField), but the form
    // kept an empty string, so «Заполните это поле» appeared under a row that
    // showed an answer, and ten built-in types could not be saved at all. Now
    // what is drawn is what is saved. An optional choice stays empty: nothing
    // is written down that the person did not pick.
    if (!isEditing) {
      for (const field of fields) {
        if (field.type === 'select' && field.required && !values[field.name] && field.options?.length) {
          values[field.name] = field.options[0].value;
        }
      }
    }

    if (!isEditing && type && type in settings) {
      // Only what the field still offers: a value saved before an option was renamed or dropped would be refused on save.
      const saved = (settings[type as keyof typeof settings] ?? {}) as Record<string, string | undefined>;
      for (const field of fields) {
        const value = saved[field.name];
        if (!value) continue;
        if (field.type === 'select' && field.options && !field.options.some((o) => o.value === value)) continue;
        // A number is shown the way it is typed here, with a comma.
        values[field.name] = field.type === 'number' ? value.replace('.', ',') : value;
      }
    }
    return values;
  }, [isEditing, initialRecord, type, selectedPetId, fields, getSelectedPet]);
  const filledFromDefaults = defaultableFields.filter((f) => !!defaultValues[f.name]);
  const defaultableNames = useMemo(() => new Set(defaultableFields.map((f) => f.name)), [defaultableFields]);
  const isPinned = (name: string) => pinChanged[name] ?? !!defaultValues[name];

  const methods = useForm({
    // onInvalidSubmit scrolls to and focuses the first error in page order;
    // RHF's own focus picked the first registered ref instead.
    // Validated when a field is left, and after that as it changes: an error
    // shows as soon as it is known, not only after «Сохранить».
    mode: 'onTouched',
    shouldFocusError: false,
    resolver: zodResolver(schema),
    defaultValues
  });

  // Which quick choice was pressed, and what it wrote. The chip is drawn pressed only while the
  // fields still hold exactly that: change the time by hand afterwards and no chip is pressed
  // again, which is the truth. The moment a chip wrote is remembered instead of recomputed from
  // the clock, because «two hours ago» is a moving target: recomputed a minute into filling the
  // form it would unmark itself under the finger that had just pressed it.
  const [whenChoice, setWhenChoice] = useState<{ label: string; date: string; time: string } | null>(null);
  const [whenExpanded, setWhenExpanded] = useState(false);
  const [extraExpanded, setExtraExpanded] = useState(false);
  const values = useWatch({ control: methods.control }) as Record<string, unknown>;
  const whenIs = (label: string) =>
    whenChoice?.label === label && whenChoice.date === values?.date && whenChoice.time === values?.time;
  /** A «as before» chip is pressed while its value is still the one in the field. A Russian pad
   *  writes «12,4» where the record holds «12.4», so both sides are read as one number. */
  const recentIs = (field: string, value: string) => {
    const inField = String(values?.[field] ?? '').replace(',', '.').trim();
    return inField !== '' && inField === value.replace(',', '.').trim();
  };

  const {
    handleSubmit,
    setValue,
    formState: { isSubmitting, isDirty, errors },
    reset
  } = methods;
  useEffect(() => {
    if (!isEditing && selectedPetId) setValue('pet_id', selectedPetId);
  }, [isEditing, selectedPetId, setValue]);
  const { dialog: leaveDialog, release } = useUnsavedChangesGuard(isDirty);
  // A date typed in digits that is unfinished or impossible is not in the form's value: saving would keep the older date in silence.
  const typedDates = useTypedDateProblems();
  const submit = () => {
    typedDates.refuse();
    void handleSubmit((values) => (typedDates.blocked ? undefined : onSubmit(values)), onInvalidSubmit)();
  };
  useSessionDraft({
    dirty: isDirty,
    // An edit's draft belongs to the record's pet: the selected pet may be
    // another one (or none on this device), and a draft handed to the wrong
    // pet's form would refill somebody else's record.
    petId: (isEditing ? recordPetId : getSelectedPet?._id) ?? null,
    getValues: methods.getValues,
    reset: methods.reset,
    ready: !!eventType && !isLoading,
    release,
  });

  // Maps an API record (date_time + nested fields) onto the form's flat
  // field names — the mirror image of onSubmit's payload building below.
  const normalizeData = useCallback((data: HealthRecord) => normalizeRecordData(data, fields), [fields]);

  useEffect(() => {
    if (!eventType) return;

    if (isEditing) {
      if (!type) return;
      if (initialRecord) {
        if (initializedRecordId.current === initialRecord._id) return;
        initializedRecordId.current = initialRecord._id;
        reset(normalizeData(initialRecord));
        setRecordPetId(initialRecord.pet_id || null);
        setRecordedBy(initialRecord.username ?? null);
        setRecordedAt(typeof initialRecord.created_at === 'string' ? stampToRu(initialRecord.created_at) : null);
        setLoadError(false);
        setNotFound(false);
        setIsLoading(false);
        return;
      }
      const loadData = async () => {
        try {
          setIsLoading(true);
          const data = await healthRecordsService.get(id!);
          initializedRecordId.current = data._id;
          reset(normalizeData(data));
          setRecordPetId(data.pet_id || null);
          setRecordedBy(data.username ?? null);
          setRecordedAt(typeof data.created_at === 'string' ? stampToRu(data.created_at) : null);
          setLoadError(false);
          setNotFound(false);
        } catch (err) {
          console.error('Error loading record:', err);
          // Said on the form itself, with a way back and a way to try again. Leaving at once
          // threw the person out to History, where «Назад» opened this same form again, and
          // that threw them out again.
          markLoadFailed(err);
        } finally {
          setIsLoading(false);
        }
      };
      loadData();
    } else {
      reset(defaultValues);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, type, id, location.state, normalizeData, reset, !!eventType]);

  // «Повторить» asks for the same record again: the effect above only runs when something about
  // the route or the form changes, so the retry is what makes it run.
  const retryLoad = () => {
    setLoadError(false);
    setIsLoading(true);
    healthRecordsService
      .get(id!)
      .then((data) => {
        reset(normalizeData(data));
        setRecordPetId(data.pet_id || null);
        setRecordedBy(data.username ?? null);
        setRecordedAt(typeof data.created_at === 'string' ? stampToRu(data.created_at) : null);
      })
      .catch((err) => {
        console.error('Error loading record:', err);
        markLoadFailed(err);
      })
      .finally(() => setIsLoading(false));
  };

  /** Refreshes the lists the record appears in. Dashboard, History and PetSummaryCard each key
   *  their queries differently ('timeline', 'history-timeline', 'stats', 'pet-summary') — none of
   *  them start with 'history', so a plain invalidateQueries(['history']) silently matched
   *  nothing and every view kept showing pre-submit data until its own staleTime lapsed. */
  const refreshLists = (client: QueryClient) =>
    client.invalidateQueries({
      predicate: (query) => ['timeline', 'history-timeline', 'stats', 'pet-summary', 'medical-card'].includes(query.queryKey[0] as string),
    });

  /** The rest of a successful save, once the person has already left the form. */
  const finishSave = async (data: Record<string, unknown>) => {
    try {
      await refreshLists(queryClient);

      // What the person asked to remember (the pin under a field) goes to the pet: a pinned field
      // takes the value typed now, an unpinned one that was remembered is forgotten. Nothing is
      // sent when nothing changed.
      if (!id && type && defaultableFields.length > 0) {
        const settings = (getSelectedPet?.form_defaults ?? {}) as Record<string, Record<string, string>>;
        const current = { ...(settings[type] ?? {}) };
        const next = { ...current };
        for (const field of defaultableFields) {
          const typed = data[field.name];
          const text = typed === undefined || typed === null ? '' : String(typed).trim();
          if (isPinned(field.name) && text !== '') next[field.name] = text;
          else if (isPinned(field.name) || next[field.name] !== undefined) delete next[field.name];
        }
        if (JSON.stringify(next) !== JSON.stringify(current)) {
          const all = { ...settings };
          if (Object.keys(next).length) all[type] = next;
          else delete all[type];
          const saved = await petsService.saveFormDefaults(selectedPetId as string, all as FormSettings);
          queryClient.setQueryData<Pet[]>(['pets'], (pets) => pets?.map((p) => (p._id === selectedPetId ? { ...p, form_defaults: saved } : p)));
        }
      }
    } catch (err) {
      // The record is written either way; only the tail of the save did not get through, and it
      // is said on the screen the person is on now.
      console.error('Error finishing save:', err);
      showToast.failure('Запись сохранена, а значения по умолчанию не сохранились');
    }
  };

  const onSubmit = async (data: Record<string, unknown>) => {
    // An edit is saved to the record's own pet, which is not necessarily the selected one.
    const petId = isEditing ? recordPetId : selectedPetId;
    if (!petId || !type || !eventType) return;
    // A second press while the first request is still unanswered is the same save: the server
    // answers the repeat with the record it already has (see web/events.py), but there is no
    // point in making it at all.
    if (savingRef.current) return;
    savingRef.current = true;

    try {
      const fieldsPayload: Record<string, unknown> = {};
      for (const field of fields) {
        fieldsPayload[field.name] = data[field.name];
      }
      const payload = {
        pet_id: petId,
        // Zod's resolver already enforced these as non-empty strings
        // before react-hook-form ever calls this handler.
        date: data.date as string,
        time: data.time as string,
        comment: (data.comment as string) || '',
        fields: fieldsPayload,
      };

      let response: SavedRecord;
      try {
        response = id
          ? await healthRecordsService.update(id, payload)
          : await healthRecordsService.create(type, payload);
      } catch (err) {
        // The record did reach the server, its answer did not, and the person pressed
        // «Добавить» again: the server found the very same record and points at it. That is a
        // saved record, not a refusal, so the form behaves as it does after a save.
        const already = savedByResponse(err);
        if (!id && already) response = already;
        else throw err;
      }

      // A new record can be taken back from the bar that follows, not only by finding it in the feed and deleting it.
      if (!id && response.id) {
        const createdId = response.id;
        // Optimistically prepend the new record so the feed and daily hero card never flash stale counts before refetch lands.
        const optimisticItem: HealthRecord = {
          _id: createdId,
          pet_id: petId,
          record_type: type,
          date_time: `${payload.date} ${payload.time}:00`,
          date: payload.date,
          time: payload.time,
          fields: fieldsPayload,
          comment: payload.comment,
          username: currentUsername ?? undefined,
        };
        queryClient.setQueriesData<InfiniteData<TimelinePage>>(
          { queryKey: ['timeline', petId] },
          (old) => {
            if (!old || old.pages.length === 0) return old;
            const [first, ...rest] = old.pages;
            if (first.items.some((item) => item._id === createdId)) return old;
            return {
              ...old,
              pages: [{ ...first, items: [optimisticItem, ...first.items] }, ...rest],
            };
          },
        );
        showUndo({
          message: response.message,
          onUndo: async () => {
            await healthRecordsService.delete(createdId);
            await refreshLists(queryClient);
          },
        });
      } else {
        showToast.success(response.message);
      }
      // Leave at once; the toast lives on over the screen we return to
      // (waiting for it to close kept a saved form on screen for two
      // seconds). Not a fixed destination: this form opens from the
      // Dashboard's quick-add (create) and from a tap or edit swipe on
      // either the Dashboard's or History's timeline (edit) — going back
      // lands on whichever of those actually opened it, tab/scroll
      // position and all, instead of assuming History every time an id is
      // present.
      release();
      goBack(navigate, '/');

      // Everything from here is not the save itself: the lists the person lands on get
      // fresh data, and what they asked to remember goes to the pet. It used to run before
      // leaving, so the «Добавить» button kept spinning for as long as four lists and a pet
      // update took, and a second press could come in the meantime.
      void finishSave(data);
    } catch (error) {
      console.error('Error submitting form:', error);
      const errorMessage = getApiErrorMessage(error, 'Не удалось сохранить');
      showToast.failure(errorMessage);
    } finally {
      savingRef.current = false;
    }
  };

  if (!selectedPetId && !isEditing) {
    if (petsError) {
      return (
        <div className="page-container">
          <div className="max-width-container safe-area-padding">
            <LoadError what="запись" onRetry={refetchPets} />
          </div>
        </div>
      );
    }
    if (!petsFetched || pets.length > 0) return <LoadingSpinner />;
    return <NoPetState what="Записи" />;
  }

  const waitingRecent = !isEditing && !!selectedPetId && hasNumberField && lastRecords.isPending;

  if (eventTypesLoading || isLoading || waitingRecent) {
    return <LoadingSpinner />;
  }

  if (!type || !eventType) {
    return (
      <div style={{ padding: 'var(--spacing-xl)', textAlign: 'center' }}>
        <p>Неизвестный тип записи</p>
        <MdButton variant="outlined" onClick={() => navigate('/')}>На главную</MdButton>
      </div>
    );
  }

  // The record could not be loaded. Said here, where the person is, with the two ways out: back
  // to where the form was opened from, or one more try while the connection holds.
  if (notFound) {
    return (
      <div className="page-container">
        <div className="max-width-container">
          <EmptyState
            icon={PawPrint}
            title="Такой записи нет"
            description="Её удалили или она не открыта вашему питомцу"
            actionLabel="К ленте"
            onAction={() => navigate('/', { replace: true })}
          />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="page-container">
        <div className="max-width-container">
          <EmptyState
            icon={PawPrint}
            title="Запись не загрузилась"
            description="Ничего не пропало и не изменилось. Попробуйте ещё раз"
            actionLabel="Повторить"
            onAction={retryLoad}
          >
            <MdButton block variant="outlined" neutral size="large" onClick={() => goBack(navigate, '/')}>
              Назад
            </MdButton>
          </EmptyState>
        </div>
      </div>
    );
  }

  // The pet the form names. A record being edited names its own pet, from the roster: the selected pet is
  // someone else's name when the record is not theirs, and a pet the roster no longer has (access closed,
  // deleted) is named by nobody. A new record names the selected pet; its saved name stands in until the roster arrives.
  const petName = isEditing
    ? (pets.find((p) => p._id === recordPetId)?.name ?? null)
    : getSelectedPet?.name || selectedPetName;
  // The line under the title belongs to it (4px, the gap the spacing table gives a title and
  // the line it is about). The header block's own bottom margin is the room before whatever
  // comes after the pair, so when the line is there the margin sits on the line instead.
  const hasByline = Boolean(petName || (isEditing && recordedBy));

  const textDefault = (value: unknown): string | undefined =>
    value === undefined || value === null ? undefined : String(value);

  const requiredFields = fields.filter((f) => f.required);
  const primaryFields = isEditing || requiredFields.length === 0 ? fields : requiredFields;
  const primaryNames = new Set(primaryFields.map((f) => f.name));
  const optionalFields = isEditing ? [] : fields.filter((f) => !primaryNames.has(f.name));
  const hasOptionalErrors = optionalFields.some((f) => Boolean(errors[f.name]));
  const filledFromOptionalDefaults = filledFromDefaults.some((f) => !primaryNames.has(f.name));
  const showWhen = isEditing || whenExpanded || Boolean(errors.date || errors.time) || typedDates.blocked;
  const showExtra = isEditing || extraExpanded || hasOptionalErrors || filledFromOptionalDefaults;

  const whenSummary = (() => {
    const rawDate = String(values?.date ?? '');
    const rawTime = String(values?.time ?? '').slice(0, 5);
    const shortDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate.slice(8, 10)}.${rawDate.slice(5, 7)}.${rawDate.slice(0, 4)}` : rawDate;
    const isNow = rawDate === getCurrentDate() && (!whenChoice || whenChoice.label === 'Сейчас');
    const prefix = whenChoice && whenChoice.date === rawDate && whenChoice.time === rawTime
      ? whenChoice.label
      : isNow
        ? 'Сейчас'
        : '';
    if (prefix) return `${prefix} (${shortDate}${rawTime ? `, ${rawTime}` : ''})`;
    return [shortDate, rawTime].filter(Boolean).join(', ') || 'Не выбрано';
  })();

  const renderFieldBlock = (field: FormFieldType) => (
    <Fragment key={field.id}>
      <FormField
        field={field}
        defaultValue={textDefault(defaultValues[field.name])}
      />
      {field.name === filledFromDefaults[filledFromDefaults.length - 1]?.name && (
        <p style={{ margin: '0 0 var(--spacing-sm)', fontSize: 'var(--text-xs)', lineHeight: 1.5, color: 'var(--app-text-secondary)' }}>
          Подставлено из значений по умолчанию питомца: {filledFromDefaults.map((f) => f.label.toLowerCase()).join(', ')}. Чтобы убрать, выключите «Запоминать значения» под полем
        </p>
      )}
      {defaultableNames.has(field.name) && (
        <div className="choice-block choice-block--remember">
          <div className="remember-row">
            <span className="remember-row__label">Запоминать значения</span>
            <div onMouseDown={(event) => event.preventDefault()}>
              <MdSwitch
                aria-label="Запоминать значения"
                checked={isPinned(field.name)}
                onChange={() => setPinChanged((prev) => ({ ...prev, [field.name]: !isPinned(field.name) }))}
              />
            </div>
          </div>
          <span className="choice-block__hint">Подставлять в следующие записи этого вида</span>
        </div>
      )}
      {!isEditing && field.type === 'number' && (recentValues[field.name]?.length ?? 0) > 0 && (
        <div className="choice-block">
          <span className="choice-block__hint" aria-hidden>Как раньше (подставить в поле)</span>
          <ChoiceChips
            label="Как раньше"
            columns={
              recentValues[field.name].length === 3
                ? 3
                : recentValues[field.name].length >= 2
                  ? 2
                  : undefined
            }
          >
            {recentValues[field.name].map((value) => (
              <ChoiceChip key={value} pressed={recentIs(field.name, value)} onClick={() => methods.setValue(field.name, value, { shouldDirty: true, shouldValidate: true })}>
                {value.replace('.', ',')}
              </ChoiceChip>
            ))}
          </ChoiceChips>
        </div>
      )}
    </Fragment>
  );

  return (
    <div className="page-container page-container--bottom-cta">
      <div className="max-width-container">
        <div className="safe-area-padding" style={{
          marginBottom: hasByline ? 0 : 'var(--spacing-lg)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div className="screen-head">
            <h1 className="screen-title">
              {`${id ? 'Изменить запись' : 'Новая запись'}: ${eventType.label.toLowerCase()}`}
            </h1>
          </div>
        </div>
        {/* Whose record: with several pets, a form that does not say is a form that may be for the wrong one.
            The name is the pet's own, not the saved one: `selectedPetName` comes from localStorage
            and is empty when the app was opened with a chosen pet but no saved name (a fresh install,
            storage cleared), which hid the line entirely. The two lines are independent: who wrote the
            record down is worth knowing even when the pet's name is not to hand. */}
        {hasByline && (
          <div className="safe-area-padding" style={{ margin: 'var(--spacing-xs) 0 var(--spacing-md)', color: 'var(--app-text-secondary)', fontSize: 'var(--text-sm)' }}>
            {petName && (
              <FormPetBadge
                pet={isEditing ? pets.find((p) => p._id === recordPetId) : getSelectedPet}
                fallbackName={petName}
                canSwitch={!isEditing}
                className="form-pet-byline form-pet-byline--nested"
                onSelect={(p) => {
                  selectPet(p);
                  setValue('pet_id', p._id);
                }}
              />
            )}
            {isEditing && recordedBy && (
              <p style={{ margin: petName ? 'var(--spacing-2xs)' : 0 }}>
                Записал: <strong style={{ color: 'var(--app-text-primary)' }}>{actorLabel(recordedBy, currentUsername, pets.find((p) => p._id === recordPetId)?.member_names)}</strong>
                {recordedAt ? `, ${recordedAt}` : ''}
              </p>
            )}
          </div>
        )}

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <FormProvider {...methods}>
            <MdForm
              layout="horizontal"
              mode="card"
              style={{
                '--prefix-width': '7em'
              } as React.CSSProperties}
            >
              {primaryFields.map(renderFieldBlock)}

              {!showWhen ? (
                <div className="form-when-summary" style={{ marginTop: 'var(--spacing-xs)' }}>
                  <div className="form-when-summary__body">
                    <span className="form-when-summary__label">Когда</span>
                    <span className="form-when-summary__value">{whenSummary}</span>
                  </div>
                  <button
                    type="button"
                    className="form-when-summary__action tap-feedback"
                    aria-expanded={false}
                    onClick={() => setWhenExpanded(true)}
                  >
                    Изменить
                  </button>
                </div>
              ) : (
                <>
                  {!isEditing && (
                    <div className="choice-block">
                      <span className="choice-block__hint" aria-hidden>Когда было</span>
                      <ChoiceChips label="Когда" columns={2}>
                        {WHEN_CHOICES.map((choice) => (
                          <ChoiceChip
                            key={choice.label}
                            pressed={whenIs(choice.label)}
                            onClick={() => {
                              const at = choice.at(new Date());
                              const date = formatDate(at);
                              const time = formatTime(at);
                              setWhenChoice({ label: choice.label, date, time });
                              methods.setValue('date', date, { shouldDirty: true, shouldValidate: true });
                              methods.setValue('time', time, { shouldDirty: true, shouldValidate: true });
                            }}
                          >
                            {choice.label}
                          </ChoiceChip>
                        ))}
                      </ChoiceChips>
                    </div>
                  )}
                  <FormField field={{ name: 'date', type: 'date', label: 'Дата', required: true, id: 'event-date' }} defaultValue={textDefault(defaultValues.date)} onTypedProblem={typedDates.report('date')} refusals={typedDates.refusals} />
                  <FormField field={{ name: 'time', type: 'time', label: 'Время', required: true, id: 'event-time' }} defaultValue={textDefault(defaultValues.time)} />
                </>
              )}

              {!isEditing && (
                <>
                  <button
                    type="button"
                    className="form-disclosure tap-feedback"
                    aria-expanded={showExtra}
                    onClick={() => setExtraExpanded((v) => !v)}
                  >
                    <span>
                      {optionalFields.length > 0
                        ? 'Дополнительно: заметка и детали'
                        : 'Добавить заметку'}
                    </span>
                    <ChevronDown size={18} strokeWidth={2} className="form-disclosure__chevron" aria-hidden />
                  </button>
                  {showExtra && (
                    <>
                      {optionalFields.map(renderFieldBlock)}
                      <FormField
                        field={{ name: 'comment', type: 'textarea', label: 'Заметка', placeholder: 'Необязательно', rows: 2, id: 'event-comment' }}
                        defaultValue={textDefault(defaultValues.comment)}
                      />
                    </>
                  )}
                </>
              )}

              {isEditing && (
                <FormField
                  field={{ name: 'comment', type: 'textarea', label: 'Заметка', placeholder: 'Необязательно', rows: 2, id: 'event-comment' }}
                  defaultValue={textDefault(defaultValues.comment)}
                />
              )}
            </MdForm>
          </FormProvider>

          {/* A long form: Cancel and the main button stay side by side above the tab bar so Cancel is never pushed under it. */}
          <div className="form-sticky-action safe-area-padding">
            <button
              style={{ display: 'none' }}
              type="submit"
              onClick={(e) => { e.preventDefault(); submit(); }}
            />
            <div className="form-sticky-action__pair">
              <MdButton
                block
                variant="outlined"
                neutral
                size="large"
                onClick={() => goBack(navigate, '/')}
              >
                Отмена
              </MdButton>
              <MdButton
                block
                size="large"
                onClick={submit}
                loading={isSubmitting}
              >
                {id ? 'Сохранить' : 'Добавить'}
              </MdButton>
            </div>
          </div>
          {id && (
            <div className="safe-area-padding form-actions" style={{ paddingBottom: 'var(--spacing-xl)' }}>
              <MdButton
                block
                size="large"
                danger
                onClick={() => {
                  deleteWithUndo({
                    id,
                    path: `/events/${id}`,
                    message: 'Запись удалена',
                    onDeleted: () =>
                      queryClient.invalidateQueries({
                        predicate: (query) =>
                          ['timeline', 'history-timeline', 'stats', 'pet-summary', 'medical-card'].includes(query.queryKey[0] as string),
                      }),
                  });
                  release();
                  navigate('/', { replace: true });
                }}
              >
                Удалить запись
              </MdButton>
            </div>
          )}
        </div>
      </div>
      {leaveDialog}
    </div>
  );
}
