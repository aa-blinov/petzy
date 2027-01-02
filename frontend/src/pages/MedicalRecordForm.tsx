import { useEffect, useMemo, useRef, useState } from 'react';
import { drawableImage, isHeicFile } from '../utils/drawableImage';
import { useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MdBottomSheet, MdButton, MdCheckbox, MdForm, MdFormItem, MdInput, MdList, MdListItem, MdTextArea } from '../components/md';
import { medicalCardService, type MedicalCard } from '../services/medicalCard.service';
import {
  MEDICAL_KIND_LABELS,
  PARASITE_TARGET_LABELS,
  medicalRecordsService,
  type MedicalKind,
  type MedicalRecord,
  type ParasiteTarget,
} from '../services/medicalRecords.service';
import { documentLocalStamp, documentsListQuery, documentsService, listedDocuments, DOCUMENT_CATEGORY_LABELS, type DocumentCategory } from '../services/documents.service';
import { usePet } from '../hooks/usePet';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { useSessionDraft } from '../hooks/useSessionDraft';
import { DatePickerField } from '../components/DatePickerField';
import { FieldError } from '../components/FieldError';
import { fieldNote } from '../components/FieldNote';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/LoadError';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { FormDangerButton } from '../components/FormDangerButton';
import { PickerValue } from '../components/PickerValue';
import { SpinnerButton } from '../components/SpinnerButton';
import { PickerField } from '../components/PickerField';
import { ProductPickerSheet, type ProductGroup } from '../components/ProductPickerSheet';
import { catalogSpecies, inferProtects, useVaccineCatalog } from '../hooks/useVaccineCatalog';
import { getApiErrorMessage } from '../utils/apiError';
import { newFormKey } from '../utils/idempotency';
import { clinicNames, doctorNames } from '../utils/placeOptions';
import { getCurrentDate, getCurrentTime } from '../utils/dateUtils';
import { healthRecordsService } from '../services/healthRecords.service';
import { medicationsListQuery } from '../services/medications.service';
import { deleteWithUndo } from '../utils/deferredDelete';
import { onInvalidSubmit } from '../utils/formErrors';
import { goBack } from '../utils/navigation';
import { formatAmount } from '../utils/stock';
import { getPushSubscriptionState, subscribeToPush, type PushSupportState } from '../utils/pushNotifications';
import { addInterval, daysBetween, DEFAULT_REPEAT, PARASITE_PRODUCTS, parasiteTargetOf, OCCASION_GROUPS, REPEAT_CHOICES } from '../utils/medicalSuggestions';
import { buildVaccinationDocPrefill } from '../utils/vaccinationDocPrefill';
import { showToast } from '../utils/toast';
import { useTypedDateProblems } from '../hooks/useTypedDateProblems';
import { weightOfDay } from '../utils/visitWeight';
import { isMissing, isPetGone } from '../utils/notFound';
import { confirmWithProgress, readinessChecks } from '../utils/medicalReadiness';
import { formatFileSize } from '../utils/fileSize';
import { Camera, ChevronDown, ChevronUp, FileUp, FileHeart, FileText, X, Bug, Scissors, Stethoscope, Syringe, type LucideIcon } from 'lucide-react';
import { AddTile, AddTiles } from '../components/AddSheet';
import './MedicalRecordForm.css';
// The rows of the card itself: the kind picker and the «От чего» fallback read like the card they belong to.
import './MedicalCard.css';
import { ChoiceChip } from '../components/ChoiceChips';
import { RequiredLabel } from '../components/RequiredLabel';
import { FormPetBadge } from '../components/FormPetBadge';

/** A file added in the form: a photo or a PDF, up to the size the Documents accept. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DOCUMENTS = 10; // the most one record points at
/** The Documents category a file made here is filed under, by the kind of record. */
const UPLOAD_CATEGORY: Record<MedicalKind, DocumentCategory> = {
  vaccination: 'vaccination',
  parasite: 'other',
  visit: 'conclusion',
  procedure: 'other',
};

interface StagedFile {
  key: string;
  file: File;
}

/** A file waiting to be saved with the record: a small picture for a photo, an icon for a PDF. */
function StagedRow({ item, onRemove }: { item: StagedFile; onRemove: () => void }) {
  const isImage = item.file.type.startsWith('image/') || isHeicFile(item.file);
  // A HEIC this browser cannot draw is converted by the server for the thumbnail; until it is, and if it cannot be, the file has an icon.
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!isImage) return;
    let live = true;
    let url: string | null = null;
    drawableImage(item.file)
      .then((picture) => {
        if (!live) return;
        url = URL.createObjectURL(picture);
        setPreview(url);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [isImage, item.file]);
  return (
    <li className="medrec__file">
      {preview ? <img src={preview} alt="" className="medrec__file-thumb" /> : <FileText size={28} strokeWidth={1.6} aria-hidden className="medrec__file-icon" />}
      <span className="medrec__file-name">
        {item.file.name}
        <span className="medrec__file-size">{formatFileSize(item.file.size)}</span>
      </span>
      <button type="button" className="touch-target medrec__file-remove" aria-label={`Убрать файл ${item.file.name}`} onClick={onRemove}>
        <X size={18} strokeWidth={2.2} aria-hidden />
      </button>
    </li>
  );
}

const KINDS: MedicalKind[] = ['vaccination', 'parasite', 'visit', 'procedure'];
const isKind = (v: string | null): v is MedicalKind => !!v && (KINDS as string[]).includes(v);

/** What the empty name asks for, by what is being written down. */
const TITLE_REQUIRED: Record<MedicalKind, string> = {
  vaccination: 'Выберите вакцину',
  parasite: 'Выберите препарат',
  visit: 'Выберите повод визита',
  procedure: 'Выберите процедуру',
};

const buildSchema = (kind: MedicalKind | null) => z
  .object({
    title: z.string().trim().min(1, kind ? TITLE_REQUIRED[kind] : 'Выберите').max(100),
    date: z.string().min(1, 'Укажите дату'),
    next_due: z.string().optional(),
    target: z.string().optional(),
    protects: z.string().optional(),
    batch: z.string().max(50).optional(),
    complaint: z.string().max(500).optional(),
    diagnosis: z.string().max(300).optional(),
    recommendations: z.string().max(500).optional(),
    weight: z
      .string()
      .optional()
      .refine((v) => !v?.trim() || (Number(v.replace(',', '.')) > 0 && Number(v.replace(',', '.')) <= 100), 'Вес от 0 до 100 кг'),
    clinic: z.string().max(100).optional(),
    vet: z.string().max(100).optional(),
    note: z.string().max(500).optional(),
    document_ids: z.array(z.string()),
  })
  .superRefine((data, ctx) => {
    if (data.next_due && data.next_due < data.date) {
      ctx.addIssue({ code: 'custom', path: ['next_due'], message: 'Дата повтора раньше даты записи' });
    }
  });

type FormData = z.infer<ReturnType<typeof buildSchema>>;

/** The date field is named for what it dates: a visit is not «сделано». */
const DATE_LABELS: Partial<Record<MedicalKind, string>> = {
  vaccination: 'Когда сделана прививка',
  parasite: 'Когда обработали',
  visit: 'Дата визита',
  procedure: 'Дата операции',
};

const left = { style: { '--text-align': 'left' } as React.CSSProperties };

/** One medical record: a vaccination, a treatment, a visit or a procedure.
    Made to be quick: the date is today, the title is a tap away, the repeat is a
    button, the clinic is already filled in. «Записать снова» and a certificate kept as a
    document both open it pre-filled. */
type RepeatInterval = { months?: number; years?: number };

/** What the line under «Следующая» says: the reminder it brings, or that there will be none. */
function repeatHint(kind: MedicalKind, hasDate: boolean, putInByForm: boolean): string {
  if (!hasDate) return 'Без даты напоминания не будет';
  const steps = kind === 'parasite' ? 'за неделю, за три дня, в день даты и после неё' : 'за две недели, за три дня, в день даты и после неё';
  if (putInByForm) {
    const what = kind === 'parasite' ? 'через 3 месяца, как у большинства обработок' : 'через год, как у большинства прививок';
    return `Поставили ${what}. Измените или уберите. Напомним ${steps}`;
  }
  return `Напомним ${steps}`;
}

/** A reminder is a push: it is promised only where this phone can receive one. Says so when it cannot, and offers to turn it on. */
function PushNote() {
  const [state, setState] = useState<PushSupportState | null>(null);
  useEffect(() => {
    let live = true;
    getPushSubscriptionState().then((s) => live && setState(s)).catch(() => live && setState(null));
    return () => {
      live = false;
    };
  }, []);
  if (!state || state === 'on') return null;
  const turnOn = async () => {
    try {
      await subscribeToPush();
      setState('on');
      showToast.success('Уведомления включены');
    } catch (err) {
      showToast.failure(err instanceof Error ? err.message : 'Не удалось включить уведомления');
    }
  };
  // A row of its own, under the date: a button inside the row that opens the date picker would be a control in a control.
  return (
    <MdFormItem className="form-item--plain" layout="vertical">
      <span className="record-push-note" role="note">
        {state === 'off' && (
          <>
            Уведомления выключены на этом телефоне, напоминание сюда не придёт{' '}
            <button type="button" className="record-push-note__button" onClick={turnOn}>Включить</button>
          </>
        )}
        {state === 'denied' && 'Уведомления заблокированы в настройках браузера, напоминание сюда не придёт'}
        {state === 'unsupported' && 'На этом устройстве уведомления недоступны, срок виден в медкарте'}
      </span>
    </MdFormItem>
  );
}

/** The pet's courses still going, as one group of the treatment picker (none when there are none). */
function ownCourseGroup(courses: { name: string; is_active: boolean; course_status?: string }[]): ProductGroup[] {
  const names = [...new Set(courses.filter((m) => m.is_active && m.course_status !== 'ended').map((m) => m.name))];
  return names.length > 0 ? [{ key: 'own', label: 'Лекарства питомца', items: names }] : [];
}

export function MedicalRecordForm() {
  const { id: petId, recordId } = useParams<{ id: string; recordId?: string }>();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pets, selectedPetId, selectPet } = usePet();
  const pet = pets.find((p) => p._id === petId);
  // The same as the card: the address of another pet makes that pet the chosen one, so the switcher at the top is not lying.
  useEffect(() => {
    const target = pets.find((p) => p._id === petId);
    if (target && target._id !== selectedPetId) selectPet(target);
  }, [petId, pets, selectedPetId, selectPet]);
  const isEditing = !!recordId;
  const cardPath = `/pets/${petId}/medical-card`;

  const card = useQuery({ queryKey: ['medical-card', petId], queryFn: () => medicalCardService.get(petId!), enabled: !!petId });
  // The medicines the pet is taking now: a parasite treatment is often one of them, so they are offered in its list.
  const courses = useQuery({ ...medicationsListQuery(petId ?? ''), enabled: !!petId });
  const record = useQuery({
    queryKey: ['medical-record', recordId],
    queryFn: () => medicalRecordsService.get(recordId!),
    enabled: isEditing,
    staleTime: 0,
    refetchOnMount: 'always',
    initialData: (): MedicalRecord | undefined => {
      if (!isEditing || !recordId || !petId) return undefined;
      const cachedCard = queryClient.getQueryData<MedicalCard>(['medical-card', petId]);
      if (cachedCard) {
        const fromCard = [
          ...Object.values(cachedCard.records ?? {}).flat(),
          ...(cachedCard.overdue_records ?? []),
        ].find((r) => r._id === recordId);
        if (fromCard) return fromCard;
      }
      const lists = queryClient.getQueriesData<MedicalRecord[]>({ queryKey: ['medical-records', petId] });
      for (const [, list] of lists) {
        const hit = list?.find((r) => r._id === recordId);
        if (hit) return hit;
      }
      return undefined;
    },
    initialDataUpdatedAt: () => {
      if (!petId) return undefined;
      const cardState = queryClient.getQueryState(['medical-card', petId]);
      if (cardState?.data) return cardState.dataUpdatedAt;
      const lists = queryClient.getQueriesData<MedicalRecord[]>({ queryKey: ['medical-records', petId] });
      for (const [key, list] of lists) {
        if (list?.some((r) => r._id === recordId)) return queryClient.getQueryState(key)?.dataUpdatedAt;
      }
      return undefined;
    },
  });
  const documents = useQuery({ ...documentsListQuery(petId ?? ''), select: listedDocuments, enabled: !!petId });

  // The record names its own pet: an address built for another pet (a copied link with the wrong
  // id) must not edit the record under that pet's card, where the name and the way back lie.
  // The address is corrected onto the record's pet as soon as the record answers.
  useEffect(() => {
    const ownPetId = record.data?.pet_id;
    if (isEditing && ownPetId && ownPetId !== petId) {
      navigate(`/pets/${ownPetId}/medical-records/${recordId}`, { replace: true, state: location.state });
    }
  }, [isEditing, record.data?.pet_id, petId, recordId, navigate, location.state]);

  // The kind: from the record being edited, else from the link.
  const kindParam = params.get('kind');
  const kind: MedicalKind | null = record.data?.kind ?? (isKind(kindParam) ? kindParam : null);
  const labels = kind ? MEDICAL_KIND_LABELS[kind] : null;
  const repeating = kind === 'vaccination' || kind === 'parasite';

  const today = getCurrentDate();
  const schema = useMemo(() => buildSchema(kind), [kind]);
  const { control, handleSubmit, reset, setValue, getValues, formState: { isDirty, isSubmitting } } = useForm<FormData>({
    mode: 'onTouched',
    shouldFocusError: false,
    resolver: zodResolver(schema),
    defaultValues: { title: '', date: today, next_due: '', target: '', protects: '', batch: '', complaint: '', diagnosis: '', recommendations: '', weight: '', clinic: '', vet: '', note: '', document_ids: [] },
  });
  // Files added here are uploaded when the record is saved (so a form that is closed leaves nothing behind in
  // «Документы»); the ids of those already uploaded are kept, so a retry after a failure doesn't send them twice.
  const [staged, setStaged] = useState<StagedFile[]>([]);
  const uploaded = useRef(new Map<string, string>());
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { dialog: leaveDialog, release } = useUnsavedChangesGuard(isDirty || staged.length > 0);
  useSessionDraft({
    dirty: isDirty,
    petId: petId ?? null,
    getValues,
    reset,
    ready: !!kind && (isEditing ? !!record.data : !!card.data),
    release,
  });
  const typedDates = useTypedDateProblems();
  const date = useWatch({ control, name: 'date' });
  const dayWeight = kind === 'visit' ? weightOfDay(card.data?.weight?.series, date) : undefined;
  // The weighing this visit names, when it has one and it still exists: its own weight, not a guess among the day's.
  const linkedWeightId = kind === 'visit' && isEditing ? record.data?.weight_event_id ?? undefined : undefined;
  const linkedWeight = useQuery({
    queryKey: ['weight-of-visit', linkedWeightId],
    queryFn: () => healthRecordsService.get(linkedWeightId!),
    enabled: !!linkedWeightId,
    retry: false,
  });
  const linkedValue = Number(linkedWeight.data?.fields?.weight);
  const weightThatDay = linkedWeightId && Number.isFinite(linkedValue) && linkedValue > 0 ? linkedValue : dayWeight?.value;
  const nextDue = useWatch({ control, name: 'next_due' });
  const title = useWatch({ control, name: 'title' });
  const documentIds = useWatch({ control, name: 'document_ids' });
  const [docsOpen, setDocsOpen] = useState(false);
  const [dateEdited, setDateEdited] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  // «От чего» follows a well-known product (Бравекто: блохи и клещи) until the person chooses it themselves.
  const [targetTouched, setTargetTouched] = useState(false);
  // What a vaccination is against follows a name the catalogue knows until the person chooses it themselves (a record being
  // edited keeps what it has).
  const [protectsTouched, setProtectsTouched] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const catalogQuery = useVaccineCatalog();
  const catalog = catalogQuery.data;
  const species = catalogSpecies(pet?.species);
  const protects = useWatch({ control, name: 'protects' });
  const target = useWatch({ control, name: 'target' });
  const guessedTarget = kind === 'parasite' && !isEditing ? parasiteTargetOf(title) : null;
  const targetAuto = !targetTouched && !!guessedTarget && target === guessedTarget;
  const changeTitle = (value: string) => {
    if (kind === 'vaccination' && !isEditing && !protectsTouched) {
      setValue('protects', inferProtects(value, catalog, species) ?? '', { shouldDirty: true });
    }
    setValue('title', value, { shouldDirty: true, shouldValidate: true });
    const guess = kind === 'parasite' && !isEditing && !targetTouched ? parasiteTargetOf(value) : null;
    if (guess) {
      setValue('target', guess, { shouldDirty: true });
      setTargetError(null);
    }
  };
  // The optional fields are closed, except for a record being edited that has something in them.
  const [moreChosen, setMoreChosen] = useState<boolean | null>(null);
  // The repeat date that is still the form's own: put in by the default, or taken from an interval chip (and, in a record
  // being edited, a date that is exactly one of the chips from the record's date). It moves with the date, by the same
  // interval, for as long as it is untouched; a date set by hand, typed or picked, is the person's and stays.
  const autoDue = useRef('');
  const autoRule = useRef<{ interval: RepeatInterval; byDefault: boolean } | null>(null);
  useEffect(() => {
    const rule = autoRule.current;
    if (!rule || !autoDue.current || !date || nextDue !== autoDue.current) return;
    const moved = addInterval(date, rule.interval);
    autoDue.current = moved;
    setValue('next_due', moved);
  }, [date, nextDue, kind, setValue]);
  const followInterval = (interval: RepeatInterval | null, due: string, byDefault = false) => {
    autoRule.current = interval ? { interval, byDefault } : null;
    autoDue.current = interval ? due : '';
  };

  // Filled once, when what it needs has arrived: a record being edited, or the
  // defaults (and, when asked, a record or a certificate to copy from) of a new one.
  const filled = useRef(false);
  const fromId = params.get('from');
  const docId = params.get('doc');
  // A certificate that has run out and a new shot of the same vaccine: only its name is taken, the certificate is not attached to it.
  const renewId = params.get('renew');
  const source: MedicalRecord | undefined = useMemo(
    () => (fromId && kind ? card.data?.records[kind]?.find((r) => r._id === fromId) : undefined),
    [fromId, kind, card.data],
  );
  const sourceDoc = docId || renewId ? documents.data?.find((d) => d._id === (docId ?? renewId)) : undefined;
  useEffect(() => {
    if (filled.current || !kind) return;
    if (isEditing) {
      const r = record.data;
      if (!r) return;
      filled.current = true;
      // A repeat that is exactly one of the usual intervals from the record's date goes on following the date.
      const same = r.next_due ? (REPEAT_CHOICES[kind] ?? []).find((choice) => addInterval(r.date, choice) === r.next_due) : undefined;
      followInterval(same ?? null, r.next_due ?? '');
      reset({
        title: r.title, date: r.date, next_due: r.next_due ?? '', target: r.target ?? '', protects: r.protects ?? '', batch: r.batch ?? '', complaint: r.complaint ?? '', diagnosis: r.diagnosis ?? '',
        recommendations: r.recommendations ?? '', weight: '', clinic: r.clinic ?? '', vet: r.vet ?? '', note: r.note ?? '', document_ids: r.documents.map((d) => d.id),
      });
      return;
    }
    if (!card.data || (fromId && !source) || ((docId || renewId) && !sourceDoc && documents.isPending)) return;
    filled.current = true;
    // The clinic and the doctor are chosen from the list, not carried over from the last record.
    const clinic = '';
    const vet = '';
    // A vaccination or a treatment is nearly always repeated: the usual interval is put in (a year, three months),
    // so that skipping the field does not switch the reminder off. It follows the date until it is touched, and is one tap from gone.
    // «Ещё одну» after a save brings the date and the clinic of the one just saved: a paper passport lists several shots
    // of one day, and the second should not cost the whole form again.
    const linkDate = params.get('date');
    const startDate = linkDate && /^\d{4}-\d{2}-\d{2}$/.test(linkDate) && linkDate <= today ? linkDate : today;
    const startClinic = params.get('clinic') ?? clinic;
    const startVet = params.get('vet') ?? vet;
    const firstDue = repeating && !source && (!sourceDoc || !!renewId) ? addInterval(startDate, DEFAULT_REPEAT[kind] ?? { years: 1 }) : '';
    followInterval(firstDue ? DEFAULT_REPEAT[kind] ?? { years: 1 } : null, firstDue, true);
    const blank: FormData = { title: '', date: startDate, next_due: firstDue, target: '', protects: '', batch: '', complaint: kind === 'visit' ? card.data.visit_prep?.complaint ?? '' : '', diagnosis: '', recommendations: '', weight: '', clinic: startClinic, vet: startVet, note: '', document_ids: [] };
    if (!source && !sourceDoc) {
      reset(blank);
      return;
    }
    // A copy (the same again, or a certificate made a record) is unsaved until
    // «Добавить»: the form starts blank and the copied values are typed into it,
    // so leaving it asks, like any form with typed-in text.
    const copy: Partial<FormData> = {};
    if (source) {
      // The same again, today; the repeat keeps the interval it had.
      copy.title = source.title;
      copy.target = source.target ?? '';
      copy.protects = source.protects ?? '';
      copy.clinic = source.clinic ?? clinic;
      copy.vet = source.vet ?? vet;
      if (source.next_due) copy.next_due = shiftByDays(today, daysBetween(source.date, source.next_due));
    } else if (sourceDoc && renewId) {
      copy.title = sourceDoc.title;
    } else if (sourceDoc) {
      const prefill = buildVaccinationDocPrefill({
        id: sourceDoc._id,
        title: sourceDoc.title,
        document_date: sourceDoc.document_date,
        expires_at: sourceDoc.expires_at,
        // День, под которым числится документ, считается по его собственной зоне, а не по телефону:
        // тот же документ у другого человека должен попасть в тот же день.
        filedDate: documentLocalStamp(sourceDoc).slice(0, 10),
      });
      copy.title = prefill.title;
      copy.document_ids = prefill.document_ids;
      copy.date = prefill.date;
      copy.next_due = prefill.next_due;
    }
    reset(blank);
    (Object.keys(copy) as (keyof FormData)[]).forEach((key) => setValue(key, copy[key] as never, { shouldDirty: true }));
  }, [kind, isEditing, record.data, card.data, source, sourceDoc, documents.isPending, fromId, docId, renewId, repeating, reset, setValue, today, params]);

  const recorded = record.data;
  const moreOpen = moreChosen ?? (isEditing && !!(recorded?.clinic || recorded?.vet || recorded?.note || recorded?.batch));
  // What this pet already has under the kind, newest first: the next shot is the same vaccine, and a reason once written
  // for a visit is one tap the next time.
  const own = useMemo(() => {
    const seen = new Set<string>();
    return (kind && card.data ? card.data.records[kind].map((r) => r.title.trim()) : []).filter((t) => {
      const key = t.toLowerCase();
      if (!t || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [kind, card.data]);
  const groupOptions = catalog ? catalog.groups.filter((g) => g.species.includes(species) || g.key === protects) : [];
  const productGroups: ProductGroup[] =
    kind === 'vaccination' && catalog
      ? catalog.groups
          .filter((g) => g.species.includes(species))
          .map((g) => ({ key: g.key, label: g.label, detail: g.detail || undefined, items: catalog.products.filter((p) => p.protects === g.key && p.species.includes(species)).map((p) => p.name) }))
      : kind === 'parasite'
        ? [
            ...(['fleas_ticks', 'worms', 'both'] as ParasiteTarget[]).map((t) => ({ key: t, label: PARASITE_TARGET_LABELS[t], items: PARASITE_PRODUCTS.filter((p) => p.target === t).map((p) => p.name) })),
            // A course the pet is on now, by its own name: the same product may be given in a treatment.
            ...ownCourseGroup(courses.data ?? []),
          ]
        : kind === 'visit' || kind === 'procedure'
          ? // What the pet already has is in «Ранее у питомца» at the top: not offered a second time below it.
            OCCASION_GROUPS[kind]
              .map((g) => ({ ...g, items: g.items.filter((item) => !own.some((t) => t.trim().toLowerCase() === item.toLowerCase())) }))
              .filter((g) => g.items.length > 0)
          : [];
  // The shot of the same protection that is on the card now: this one will replace it (the card reads a change of brand as the
  // repeat of the same vaccination, and the earlier entry stays in the history).
  const replaced =
    kind === 'vaccination' && protects
      ? card.data?.records.vaccination.find((r) => !r.superseded && r.protects === protects && r._id !== recordId && r.title.trim().toLowerCase() !== title.trim().toLowerCase())
      : undefined;
  // A new name that only contains, or is contained in, a name already there («Чумка» and «Чумка (Эурикан)») is another
  // vaccine to the card: the earlier record stays in the list as it was, overdue or not. Said before it is saved.
  const normalizedTitle = title.trim().toLowerCase().replace(/\s+/g, ' ');
  const similar =
    repeating && !isEditing && normalizedTitle.length >= 4
      ? own.find((t) => {
          const other = t.trim().toLowerCase().replace(/\s+/g, ' ');
          return other !== normalizedTitle && (other.includes(normalizedTitle) || normalizedTitle.includes(other));
        })
      : undefined;
  // The clinics and doctors of the profile, one tap away: a pet may be seen by a general vet, a cardiologist and a
  // dental clinic, each with its own doctors. Offered when there is a choice (two or more).
  const clinicValue = useWatch({ control, name: 'clinic' });
  const vetValue = useWatch({ control, name: 'vet' });
  const profileClinics = card.data?.profile.clinics ?? [];
  const sameText = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const recordList = Object.values(card.data?.records ?? {}).flat();
  // Every clinic and doctor already named for the pets of this person, not only those of the last ten records of this pet.
  const places = useQuery({ queryKey: ['medical-places'], queryFn: () => medicalRecordsService.places(), staleTime: 60_000 });
  const knownClinics = places.data?.clinics ?? [];
  const knownDoctors = places.data?.doctors ?? [];
  const sources = { profileClinics, records: recordList, knownClinics, knownDoctors, clinicValue, vetValue };
  const clinicOptions = clinicNames(sources).map((n) => ({ label: n, value: n }));
  const doctorOptions = doctorNames(sources).map((n) => ({ label: n, value: n }));
  const clinicChosen = !!clinicValue?.trim();
  const clinicOf = (doctor: string) => profileClinics.find((c) => c.doctors.some((d) => sameText(d.name, doctor)));
  // «Другая…» and «Другой…»: a clinic or a doctor that is not in the lists is typed in this row, no detour to the profile.
  const OTHER = '__other__';
  const [clinicOther, setClinicOther] = useState(false);
  const [vetOther, setVetOther] = useState(false);
  const [linkNote, setLinkNote] = useState('');
  const pickClinic = (name: string) => {
    setLinkNote('');
    if (name === OTHER) {
      setClinicOther(true);
      setValue('clinic', '', { shouldDirty: true });
      return;
    }
    setValue('clinic', name, { shouldDirty: true });
    // A doctor of another clinic does not stay next to this one.
    const next = profileClinics.find((c) => sameText(c.name, name));
    if (vetValue && clinicOf(vetValue) && !next?.doctors.some((d) => sameText(d.name, vetValue))) {
      setValue('vet', '', { shouldDirty: true });
      setLinkNote(`Врач «${vetValue}» убран: он из другой клиники`);
    }
  };
  const pickDoctor = (name: string) => {
    setLinkNote('');
    if (name === OTHER) {
      setVetOther(true);
      setValue('vet', '', { shouldDirty: true });
      return;
    }
    setValue('vet', name, { shouldDirty: true });
    // The clinic of the doctor: the profile's, else the one he was seen at for another pet.
    const ownerName = clinicOf(name)?.name ?? knownDoctors.find((d) => sameText(d.name, name))?.clinic;
    if (ownerName && !clinicChosen) {
      setValue('clinic', ownerName, { shouldDirty: true });
      setLinkNote(`Клиника «${ownerName}» поставлена по врачу`);
    }
  };
  const repeatChoices = kind ? REPEAT_CHOICES[kind] ?? [] : [];

  // One key per opening of the form: a retry after a lost answer does not store the record twice.
  const formKey = useRef(newFormKey());
  const weightSaved = useRef(false);
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      weightSaved.current = false;
      const input = {
        date: data.date,
        title: data.title.trim(),
        next_due: repeating && data.next_due ? data.next_due : null,
        clinic: data.clinic?.trim() || null,
        vet: data.vet?.trim() || null,
        note: data.note?.trim() || null,
        batch: kind === 'vaccination' ? data.batch?.trim() || null : null,
        target: kind === 'parasite' ? ((data.target || null) as ParasiteTarget | null) : null,
        protects: kind === 'vaccination' ? data.protects || null : null,
        complaint: kind === 'visit' ? data.complaint?.trim() || null : null,
        diagnosis: kind === 'visit' ? data.diagnosis?.trim() || null : null,
        recommendations: kind === 'visit' ? data.recommendations?.trim() || null : null,
        // An edit sends the link it was opened with again: the save replaces the whole record.
        weight_event_id: kind === 'visit' && isEditing ? recorded?.weight_event_id ?? null : null,
        document_ids: [...data.document_ids],
      };
      // The new files first, each one a document of the pet filed by the kind of record; the record then
      // points at them with the ones chosen from the uploaded.
      for (const [index, item] of staged.entries()) {
        let id = uploaded.current.get(item.key);
        if (!id) {
          const name = staged.length > 1 ? `${input.title.slice(0, 85)}, файл ${index + 1}` : input.title;
          id = await documentsService.create({ pet_id: petId!, category: UPLOAD_CATEGORY[kind!], title: name.slice(0, 100), file: item.file });
          uploaded.current.set(item.key, id);
        }
        input.document_ids.push(id);
      }
      let createdId: string | undefined;
      if (isEditing) await medicalRecordsService.update(recordId!, input);
      else {
        createdId = await medicalRecordsService.create(petId!, kind!, input, formKey.current);
        // Saved: the next record from this same screen («Ещё одну») is a new request, even with the same words.
        formKey.current = newFormKey();
      }
      // The visit is recorded, with what was said before it: «К приёму» starts empty for the next one.
      if (kind === 'visit' && !isEditing && card.data?.visit_prep) {
        try {
          await medicalCardService.clearVisitPrep(petId!);
        } catch {
          /* the visit is saved; an old note staying is not worth failing it */
        }
      }
      // A weight said at the visit goes to the diary too, dated the visit: the graph and the PDF read it
      // from there. The visit is already saved, so a failure here must not make the owner save it twice.
      const weight = kind === 'visit' && !isEditing ? Number((data.weight ?? '').replace(',', '.')) : 0;
      if (weight > 0) {
        try {
          const weighed = await healthRecordsService.create('weight', {
            pet_id: petId!,
            date: data.date,
            time: data.date === today ? getCurrentTime() : '12:00',
            fields: { weight },
          });
          weightSaved.current = true;
          // The visit points at the weighing said at it, so that its row shows this weight and opens it. Best effort: the
          // visit and the weighing are both saved already.
          if (weighed.id && createdId) {
            try {
              await medicalRecordsService.update(createdId, { ...input, weight_event_id: weighed.id });
            } catch {
              /* without the link the row falls back to the weight of that day */
            }
          }
        } catch {
          showToast.failure('Визит сохранён, а вес не записался. Добавьте его в ленте');
        }
      }
      return createdId;
    },
    onSuccess: (createdId, saved) => {
      if (weightSaved.current) {
        queryClient.invalidateQueries({
          predicate: (query) => ['timeline', 'history-timeline', 'stats', 'pet-summary'].includes(query.queryKey[0] as string),
        });
      }
      queryClient.invalidateQueries({ queryKey: ['medical-card', petId] });
      queryClient.invalidateQueries({ queryKey: ['medical-places'] });
      queryClient.invalidateQueries({ queryKey: ['medical-record', recordId] });
      // The Documents list names the record that holds a file («Из записи: …»).
      queryClient.invalidateQueries({ queryKey: ['documents', petId] });
      if (isEditing) showToast.success('Запись сохранена');
      else {
        const again = new URLSearchParams({ kind: kind!, date: saved.date });
        if (saved.clinic?.trim()) again.set('clinic', saved.clinic.trim());
        if (saved.vet?.trim()) again.set('vet', saved.vet.trim());
        // «Отменить» takes the record just added back (a stray tap, the wrong kind); the count of the card is said only when this save moved it.
        const before = card.data ? readinessChecks(card.data).filter((c) => c.done).length : undefined;
        void confirmWithProgress(
          queryClient,
          petId!,
          'Запись добавлена в медкарту',
          repeating ? { label: 'Ещё одну', run: () => navigate(`/pets/${petId}/medical-records/new?${again.toString()}`) } : undefined,
          {
            before,
            undo: createdId
              ? async () => {
                  await medicalRecordsService.delete(createdId);
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ['medical-card', petId] }),
                    queryClient.invalidateQueries({ queryKey: ['documents', petId] }),
                  ]);
                }
              : undefined,
          },
        );
      }
      release();
      goBack(navigate, cardPath);
    },
    onError: (err: unknown) => {
      showToast.failure(getApiErrorMessage(err, 'Не удалось сохранить'));
    },
  });

  const pickFiles = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    const room = MAX_DOCUMENTS - documentIds.length - staged.length;
    const accepted: StagedFile[] = [];
    for (const file of picked) {
      if (!(file.type.startsWith('image/') || file.type === 'application/pdf')) {
        showToast.failure(`«${file.name}»: подходят фото и PDF`);
      } else if (file.size > MAX_FILE_BYTES) {
        showToast.failure(`«${file.name}» больше ${formatFileSize(MAX_FILE_BYTES)}`);
      } else if (accepted.length >= room) {
        showToast.failure(`К записи можно прикрепить не больше ${MAX_DOCUMENTS} документов`);
        break;
      } else {
        accepted.push({ key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`, file });
      }
    }
    if (accepted.length) setStaged((current) => [...current, ...accepted]);
  };

  const submit = () => {
    // A date typed in but not finished (or not a date) is not in the form's value: saving would keep the older one.
    typedDates.refuse();
    void handleSubmit(onSubmit, onInvalidSubmit)();
  };
  const onSubmit = (data: FormData) => {
    if (typedDates.blocked) return;
    if (kind === 'parasite' && !data.target) {
      setTargetError('Выберите, от чего обработка');
      return;
    }
    save.mutate(data);
  };

  if (!petId) {
    return (
      <div className="page-container">
        <div className="max-width-container safe-area-padding">
          <LoadError what="запись" onRetry={() => navigate(cardPath, { replace: true })} />
        </div>
      </div>
    );
  }
  if (card.isError || (isEditing && record.isError)) {
    // A pet that is gone and a screen that did not load are different: one asks the person to go back to the list,
    // the other to try once more. «Повторить» on a deleted pet never helps.
    // The pet and the record are told apart: a record that is not there under a pet that is must not say the pet is gone.
    const petGone = card.isError && isPetGone(card.error);
    const recordGone = !card.isError && record.isError && isMissing(record.error);
    return (
      <div className="page-container">
        <div className="max-width-container safe-area-padding">
          {recordGone ? (
            <EmptyState icon={FileText} title="Запись не найдена" description="Возможно, её удалили или у вас нет к ней доступа" actionLabel="К медкарте" onAction={() => navigate(cardPath, { replace: true })} />
          ) : petGone ? (
            <EmptyState icon={FileHeart} title="Питомец не найден" description="Возможно, его удалили или у вас нет к нему доступа" actionLabel="К питомцам" onAction={() => navigate('/pets', { replace: true })} />
          ) : (
            <LoadError what="запись" onRetry={() => Promise.all([record.refetch(), card.refetch()])} />
          )}
        </div>
      </div>
    );
  }
  if (isEditing ? !record.data : !card.data) return <LoadingSpinner />;

  /* Opened without saying what to write about (an old link, a bookmark): asking which kind of record this is, rather than a
     form that failed to load with a retry that will fail again. */
  if (!kind) {
    return (
      <div className="page-container">
        <div className="max-width-container safe-area-padding">
          <EmptyState icon={FileText} title="Что добавить?" description="Выберите вид записи, и откроется форма" />
          <div style={{ marginTop: 'var(--spacing-md)' }}>
            <AddTiles>
              {KINDS.map((k) => {
                const tileMeta: Record<MedicalKind, { icon: LucideIcon; color: string }> = {
                  vaccination: { icon: Syringe, color: 'green' },
                  parasite: { icon: Bug, color: 'orange' },
                  visit: { icon: Stethoscope, color: 'blue' },
                  procedure: { icon: Scissors, color: 'purple' },
                };
                return (
                  <AddTile
                    key={k}
                    label={MEDICAL_KIND_LABELS[k].one}
                    icon={tileMeta[k].icon}
                    color={tileMeta[k].color}
                    onClick={() => navigate(`/pets/${petId}/medical-records/new?kind=${k}`, { replace: true })}
                  />
                );
              })}
            </AddTiles>
          </div>
        </div>
      </div>
    );
  }

  const chosenDocs = (documents.data ?? []).filter((d) => documentIds.includes(d._id));

  return (
    <div className="page-container">
      <div className="max-width-container">
        <div className="safe-area-padding" style={{ marginBottom: 'var(--spacing-lg)' }}>
          <div className="screen-head">
            <h1 className="screen-title">
              {isEditing ? `Изменить запись: ${labels!.one.toLowerCase()}` : fromId ? (kind === 'parasite' ? 'Повторная обработка' : 'Повторная прививка') : `Новая запись: ${labels!.one.toLowerCase()}`}
            </h1>
          </div>
          {pet && (
            <FormPetBadge
              pet={pet}
              fallbackName={pet.name}
              canSwitch={!isEditing && !fromId && !docId && !renewId}
              className="medrec__pet form-pet-byline"
              onSelect={(p) => {
                selectPet(p);
                navigate(`/pets/${p._id}/medical-records/new${location.search}`, { replace: true });
              }}
            />
          )}
        </div>

        <MdForm layout="vertical" mode="card">
          <Controller
            name="title"
            control={control}
            render={({ field, fieldState: { error } }) => (
                <MdFormItem
                  label={<RequiredLabel>{labels!.titleLabel}</RequiredLabel>}
                  clickable
                  arrow
                  onClick={() => setPickerOpen(true)}
                  description={
                    error?.message ? (
                      <FieldError message={error.message} />
                    ) : similar ? (
                      <span role="note">
                        «{similar}» уже есть в списке и останется там как есть: карта считает записью той же вакцины только название, не марку.{' '}
                        <button
                          type="button"
                          className="record-push-note__button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setValue('title', similar, { shouldDirty: true, shouldValidate: true });
                          }}
                        >
                          Назвать так же
                        </button>
                      </span>
                    ) : (
                      fieldNote({ value: title, max: 100 })
                    )
                  }
                >
                  <PickerValue value={field.value} placeholder={kind === 'vaccination' ? 'Выберите или впишите' : 'Выберите или впишите'} />
                </MdFormItem>
            )}
          />

          {/* The field is always here: it is what makes a change of brand the same vaccine. When the list has not come,
              it says so and offers to fetch it again, instead of the field appearing out of nowhere later. */}
          {kind === 'vaccination' &&
            (groupOptions.length > 0 ? (
              <PickerField
                label="От чего"
                value={protects ?? ''}
                options={groupOptions.map((g) => ({ label: g.label, value: g.key }))}
                placeholder="Не указано"
                empty="Не указано"
                description={
                  replaced
                    ? `Заменит «${replaced.title}»: та же защита. Та запись останется в истории и больше не считается просроченной`
                    : protects
                      ? [groupOptions.find((g) => g.key === protects)?.detail, !protectsTouched && !isEditing ? 'Выбрано по названию. Можно изменить' : null].filter(Boolean).join('. ') || undefined
                      : 'Нужно, чтобы смена марки не считалась новой прививкой. Если не знаете, оставьте пустым'
                }
                onChange={(v) => {
                  setProtectsTouched(true);
                  setValue('protects', v, { shouldDirty: true });
                }}
              />
            ) : (
              <MdFormItem className="form-item--plain" label="От чего" description="Чтобы отметить защиту, укажите её в названии прививки">
                <p className="medrec__add-hint">
                  {catalogQuery.isError ? 'Список защит не загрузился. Можно указать защиту в названии прививки' : 'Загружаем…'}
                </p>
                {catalogQuery.isError && (
                  <MdButton size="small" variant="outlined" onClick={() => void catalogQuery.refetch()}>
                    Повторить
                  </MdButton>
                )}
              </MdFormItem>
            ))}

          {kind === 'parasite' && (
            <Controller
              name="target"
              control={control}
              render={({ field }) => (
                <PickerField
                  label={<RequiredLabel>От чего</RequiredLabel>}
                  value={field.value ?? ''}
                  options={(Object.keys(PARASITE_TARGET_LABELS) as ParasiteTarget[]).map((value) => ({ label: PARASITE_TARGET_LABELS[value], value }))}
                  placeholder="Выберите"
                  description={targetError ? <FieldError message={targetError} /> : targetAuto ? 'Выбрано по препарату. Можно изменить' : undefined}
                  onChange={(v) => {
                    if (!v) return;
                    setTargetTouched(true);
                    setTargetError(null);
                    field.onChange(v);
                  }}
                />
              )}
            />
          )}

          <div className="datepair">
          <Controller
            name="date"
            control={control}
            render={({ field, fieldState: { error } }) => (
              <DatePickerField
                label={DATE_LABELS[kind!] ?? 'Когда сделано'}
                value={field.value}
                onChange={(v) => {
                  setDateEdited(true);
                  field.onChange(v);
                }}
                onBlur={field.onBlur}
                onTypedProblem={typedDates.report('date')}
                refusals={typedDates.refusals}
                yearsBack={30}
                yearsForward={0}
                quick
                description={
                  error?.message ? (
                    <FieldError message={error.message} />
                  ) : !isEditing && !renewId && Boolean(sourceDoc?.document_date) && !dateEdited ? (
                    'Подставлена дата документа. Если прививку делали в другой день, измените'
                  ) : undefined
                }
              />
            )}
          />

          {repeating && (
            <Controller
              name="next_due"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <>
                  <DatePickerField
                    label="Следующая"
                    value={field.value ?? ''}
                    onChange={(v) => {
                      // A date put in by hand is the person's: it stops following the record's date.
                      followInterval(null, '');
                      field.onChange(v);
                    }}
                    onBlur={field.onBlur}
                    onTypedProblem={typedDates.report('next_due')}
                    refusals={typedDates.refusals}
                    yearsBack={0}
                    yearsForward={10}
                    placeholder="Без повтора"
                    chips={<>
                      <ChoiceChip
                        pressed={!nextDue}
                        onClick={() => {
                          followInterval(null, '');
                          setValue('next_due', '', { shouldDirty: true, shouldValidate: true });
                        }}
                      >
                        Без повтора
                      </ChoiceChip>
                      {repeatChoices.map((choice) => {
                        const target = addInterval(date || today, choice);
                        return (
                          <ChoiceChip
                            key={choice.label}
                            pressed={nextDue === target}
                            onClick={() => {
                              // The chip stays the rule: a later change of the record's date moves this one by the same interval.
                              followInterval(choice, target);
                              setValue('next_due', target, { shouldDirty: true, shouldValidate: true });
                            }}
                          >
                            {choice.label}
                          </ChoiceChip>
                        );
                      })}
                    </>}
                    description={
                      error?.message ? (
                        <FieldError message={error.message} />
                      ) : (
                        repeatHint(kind!, !!nextDue, !!autoRule.current?.byDefault && nextDue === autoDue.current)
                      )
                    }
                  />
                </>
              )}
            />
          )}
          </div>
          {repeating && nextDue && <PushNote />}


          {kind === 'visit' && (
            <>
              <Controller
                name="complaint"
                control={control}
                render={({ field }) => (
                  <MdFormItem label="Жалобы" layout="vertical" description={fieldNote({ value: field.value, max: 500 })}>
                    <MdTextArea value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="Необязательно" maxLength={500} rows={2} autoSize={{ minRows: 2, maxRows: 6 }} />
                  </MdFormItem>
                )}
              />
              <Controller
                name="diagnosis"
                control={control}
                render={({ field }) => (
                  <MdFormItem label="Диагноз" description={fieldNote({ value: field.value, max: 300 })}>
                    <MdInput {...left} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="Необязательно" maxLength={300} />
                  </MdFormItem>
                )}
              />
              <Controller
                name="recommendations"
                control={control}
                render={({ field }) => (
                  <MdFormItem label="Рекомендации врача" layout="vertical" description={fieldNote({ value: field.value, max: 500, always: true })}>
                    <MdTextArea value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="Необязательно" maxLength={500} rows={3} autoSize={{ minRows: 3, maxRows: 8 }} />
                  </MdFormItem>
                )}
              />
              {isEditing && weightThatDay !== undefined && (
                // The weight said at the visit lives in the weight diary, not in this record: the row says so and goes there.
                <MdFormItem
                  label="Вес в этот день"
                  clickable
                  arrow
                  description={`Записан отдельно, в дневнике${!linkedWeightId && dayWeight && dayWeight.count > 1 ? `, в этот день замеров: ${dayWeight.count}, показан последний` : ''}. Открыть вес`}
                  extra={`${formatAmount(weightThatDay)} кг`}
                  onClick={() =>
                    navigate(linkedWeightId && linkedWeight.data ? `/form/weight/${linkedWeightId}` : `/pets/${petId}/medical-card/weight`)
                  }
                />
              )}
              {!isEditing && (
                <Controller
                  name="weight"
                  control={control}
                  render={({ field, fieldState }) => (
                    <MdFormItem label="Вес (кг)" description={fieldState.error ? <FieldError message={fieldState.error.message} /> : weightThatDay !== undefined ? `За этот день вес уже записан: ${formatAmount(weightThatDay)} кг. Запишется ещё одно взвешивание` : 'Если взвешивали, запишется и в вес питомца'}>
                      <MdInput {...left} type="text" inputMode="decimal" value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="Необязательно" maxLength={6} />
                    </MdFormItem>
                  )}
                />
              )}
            </>
          )}

          {/* Series, clinic, doctor and a note are optional and chosen from a list: one row says what is there, and opens them. */}
          <MdFormItem
            label={kind === 'vaccination' ? 'Серия, клиника, врач и заметка' : 'Клиника, врач и заметка'}
            clickable
            arrow={moreOpen ? <ChevronUp size={18} strokeWidth={2} aria-hidden /> : <ChevronDown size={18} strokeWidth={2} aria-hidden />}
            onClick={() => setMoreChosen(!moreOpen)}
            description={moreOpen ? undefined : [clinicValue, vetValue].filter((x) => x && x.trim()).join(', ') || 'Необязательно'}
          />
          {moreOpen && (
            <>
              {kind === 'vaccination' && (
                <Controller
                  name="batch"
                  control={control}
                  render={({ field }) => (
                    <MdFormItem label="Серия или лот" description={fieldNote({ value: field.value, max: 50 })}>
                      <MdInput {...left} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="Необязательно" maxLength={50} />
                    </MdFormItem>
                  )}
                />
              )}
              {clinicOptions.length > 0 && !clinicOther ? (
                <PickerField
                  label="Клиника"
                  value={clinicValue ?? ''}
                  options={[...clinicOptions, { label: 'Другая…', value: OTHER }]}
                  placeholder="Необязательно"
                  empty="Не указана"
                  description={linkNote.startsWith('Клиника') ? linkNote : undefined}
                  onChange={pickClinic}
                />
              ) : (
                <Controller
                  name="clinic"
                  control={control}
                  render={({ field }) => (
                    <MdFormItem
                      label="Клиника"
                      description={
                        clinicOptions.length > 0 ? (
                          <button type="button" className="record-push-note__button" onClick={() => setClinicOther(false)}>
                            Выбрать из списка
                          </button>
                        ) : undefined
                      }
                    >
                      <MdInput {...left} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="Название клиники" maxLength={100} autoFocus={clinicOther} />
                    </MdFormItem>
                  )}
                />
              )}
              {doctorOptions.length > 0 && !vetOther ? (
                <PickerField
                  label="Врач"
                  value={vetValue ?? ''}
                  options={[...doctorOptions, { label: 'Другой…', value: OTHER }]}
                  placeholder="Необязательно"
                  empty="Не указан"
                  description={linkNote.startsWith('Врач') ? linkNote : undefined}
                  onChange={pickDoctor}
                />
              ) : (
                <Controller
                  name="vet"
                  control={control}
                  render={({ field }) => (
                    <MdFormItem
                      label="Врач"
                      description={
                        doctorOptions.length > 0 ? (
                          <button type="button" className="record-push-note__button" onClick={() => setVetOther(false)}>
                            Выбрать из списка
                          </button>
                        ) : undefined
                      }
                    >
                      <MdInput {...left} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="ФИО врача" maxLength={100} autoFocus={vetOther} />
                    </MdFormItem>
                  )}
                />
              )}
              <Controller
                name="note"
                control={control}
                render={({ field }) => (
                  <MdFormItem label="Заметка" layout="vertical" description={fieldNote({ value: field.value, max: 500, always: false })}>
                    <MdTextArea value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} placeholder="Необязательно" maxLength={500} rows={2} autoSize={{ minRows: 2, maxRows: 6 }} />
                  </MdFormItem>
                )}
              />

            </>
          )}

        </MdForm>

        {/* The photo of what the clinic gave (a discharge, a sticker, a certificate) is often the quickest way to record a visit:
            the camera is one tap away here, not behind a row that opens a sheet. A file waits to be saved with the record. */}
        <section className="safe-area-padding medrec__docs" aria-labelledby="medrec-docs">
          <h2 id="medrec-docs" className="section-header">Фото и документы</h2>
          <div className="medrec__add-files">
            <MdButton variant="outlined" size="large" icon={<Camera size={18} strokeWidth={2.2} />} disabled={documentIds.length + staged.length >= MAX_DOCUMENTS} onClick={() => cameraInput.current?.click()}>
              Сфотографировать
            </MdButton>
            <MdButton variant="outlined" size="large" icon={<FileUp size={18} strokeWidth={2.2} />} disabled={documentIds.length + staged.length >= MAX_DOCUMENTS} onClick={() => fileInput.current?.click()}>
              Выбрать файл
            </MdButton>
          </div>
          {/* Two inputs: one opens the camera, the other the gallery and files. */}
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden aria-label="Сфотографировать" onChange={(e) => { pickFiles(e.target.files); e.target.value = ''; }} />
          <input ref={fileInput} type="file" accept="image/*,application/pdf" multiple hidden aria-label="Выбрать файл" onChange={(e) => { pickFiles(e.target.files); e.target.value = ''; }} />
          {staged.length === 0 && chosenDocs.length === 0 && (
            <p className="medrec__add-hint">Фото или PDF до {formatFileSize(MAX_FILE_BYTES)}. Файл появится и в разделе «Документы», когда запись сохранится</p>
          )}

          {(staged.length > 0 || chosenDocs.length > 0) && (
            <ul className="medrec__files">
              {staged.map((item) => (
                <StagedRow key={item.key} item={item} onRemove={() => setStaged((current) => current.filter((f) => f.key !== item.key))} />
              ))}
              {chosenDocs.map((d) => (
                <li key={d._id} className="medrec__file">
                  <FileText size={28} strokeWidth={1.6} aria-hidden className="medrec__file-icon" />
                  <span className="medrec__file-name">
                    {d.title}
                    <span className="medrec__file-size">{DOCUMENT_CATEGORY_LABELS[d.category]}</span>
                  </span>
                  <button type="button" className="touch-target medrec__file-remove" aria-label={`Убрать документ ${d.title}`} onClick={() => setValue('document_ids', documentIds.filter((x) => x !== d._id), { shouldDirty: true })}>
                    <X size={18} strokeWidth={2.2} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {(documents.data ?? []).length > 0 && (
            <button type="button" className="medrec__link touch-target" onClick={() => setDocsOpen(true)}>
              Выбрать из загруженных
            </button>
          )}
        </section>

        {/* A long form: the button stays in reach above the tab bar, not three screens down. */}
        <div className="form-sticky-action safe-area-padding">
          <SpinnerButton loading={save.isPending || isSubmitting} onClick={submit}>
            {isEditing ? 'Сохранить' : 'Добавить'}
          </SpinnerButton>
        </div>
        <div className="safe-area-padding form-actions">
          {isEditing && repeating && (
            <MdButton block size="large" variant="outlined" onClick={() => navigate(`/pets/${petId}/medical-records/new?kind=${kind}&from=${recordId}`, { replace: true })}>
              {kind === 'parasite' ? 'Отметить сделанную обработку' : 'Отметить сделанную прививку'}
            </MdButton>
          )}
          <MdButton block variant="outlined" neutral size="large" onClick={() => goBack(navigate, cardPath)}>
            Отмена
          </MdButton>
          {isEditing && (
            <FormDangerButton
              label="Удалить запись"
              confirmTitle="Удаление записи"
              confirmContent={`Запись «${record.data?.title ?? 'запись'}» будет удалена. Сразу после удаления её можно вернуть кнопкой «Отменить»`}
              onConfirm={async () => {
                deleteWithUndo({
                  id: recordId!,
                  path: `/medical-records/${recordId}`,
                  message: 'Запись удалена',
                  onDeleted: () => Promise.all([queryClient.invalidateQueries({ queryKey: ['medical-card', petId] }), queryClient.invalidateQueries({ queryKey: ['documents', petId] })]),
                });
                release();
                goBack(navigate, cardPath);
              }}
            />
          )}
        </div>
      </div>

      <ProductPickerSheet
        visible={pickerOpen}
        title={labels?.titleLabel ?? ''}
        placeholder={
          kind === 'vaccination' ? 'Название или болезнь' : kind === 'parasite' ? 'Название препарата' : kind === 'visit' ? 'Повод или своя причина' : 'Название или своё'
        }
        groups={productGroups}
        earlier={own}
        loading={kind === 'vaccination' && catalogQuery.isPending}
        failed={kind === 'vaccination' && catalogQuery.isError}
        onRetry={() => void catalogQuery.refetch()}
        onClose={() => setPickerOpen(false)}
        onPick={(name, group) => {
          setPickerOpen(false);
          changeTitle(name);
          if (!group) return;
          if (kind === 'vaccination') setValue('protects', group, { shouldDirty: true });
          else if (kind === 'parasite') {
            setValue('target', group, { shouldDirty: true });
            setTargetError(null);
          }
        }}
      />

      <MdBottomSheet visible={docsOpen} onClose={() => setDocsOpen(false)} maxHeight="75vh" label="Уже загруженные документы">
        <h2 className="md-sheet__title">Уже загруженные документы</h2>

          {(documents.data ?? []).length > 0 && (
            <MdList>
              {(documents.data ?? []).map((d) => {
                const selected = documentIds.includes(d._id);
                const toggleDoc = () => {
                  const next = selected ? documentIds.filter((x) => x !== d._id) : [...documentIds, d._id];
                  setValue('document_ids', next, { shouldDirty: true });
                };
                return (
                  <MdListItem key={d._id} type="button" onClick={toggleDoc}>
                    <span
                      slot="start"
                      onClick={(event) => event.stopPropagation()}
                      style={{ display: 'inline-flex', alignItems: 'center' }}
                    >
                      <MdCheckbox
                        checked={selected}
                        aria-label={d.title}
                        onChange={() => toggleDoc()}
                      />
                    </span>
                    <span slot="headline">{d.title}</span>
                    <span slot="supporting-text">{DOCUMENT_CATEGORY_LABELS[d.category]}</span>
                  </MdListItem>
                );
              })}
            </MdList>
          )}
          <MdButton block size="large" style={{ marginTop: 'var(--spacing-md)' }} onClick={() => setDocsOpen(false)}>
            Выбрать
          </MdButton>
      </MdBottomSheet>
      {leaveDialog}
    </div>
  );
}

/** Today moved by a number of days, as YYYY-MM-DD. */
function shiftByDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
