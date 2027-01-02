import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from '../utils/dateUtils';
import { pluralRu } from '../utils/relativeTime';
import { toDeviceClock } from '../utils/timezone';
import { deleteMedicationWithUndo, medicationDeleteText } from '../utils/medicationDelete';
import { useHiddenRecords } from '../utils/deferredDelete';
import { PendingIntakesNotice } from '../components/PendingIntakesNotice';
import { usePendingIntakes } from '../utils/offlineIntakes';
import { showToast } from '../utils/toast';
import { getApiErrorMessage } from '../utils/apiError';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { MdBottomSheet, MdButton, MdDialog, MdInput, MdSearchBar } from '../components/md';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Clock, Pill, Droplets, Syringe, Pencil, Plus, SkipForward, Trash2, TriangleAlert } from 'lucide-react';
import { formatScheduleDays } from '../utils/medicationSchedule';
import { medicationsListQuery, medicationsService, type IntakeInput, type Medication } from '../services/medications.service';
import { IntakeDeclined, logIntakeAsking } from '../utils/duplicateIntake';
import { AppPullToRefresh } from '../components/AppPullToRefresh';
import './MedicationsList.css';
import { usePet } from '../hooks/usePet';
import { useAuth } from '../hooks/useAuth';
import { useSession } from '../hooks/useSession';
import { MedicationCardSkeleton, SkeletonList } from '../components/Skeletons';
import { EmptyState } from '../components/EmptyState';
import { NoPetState } from '../components/NoPetState';
import { PushOffNotice } from '../components/PushOffNotice';
import { LoadError } from '../components/LoadError';
import { UserAvatar } from '../components/UserAvatar';
import { memberDisplayName } from '../utils/memberDisplay';
import { hapticFeedback } from '../utils/haptic';
import { INTAKE_UNDO_MS, formatAmount, isAmountDraft, parseAmount, stockSummary } from '../utils/stock';
import { confirmZeroStockIntake } from '../utils/zeroStockConfirm';
import { refreshAfterIntake, refreshMedicationViews } from '../utils/intakeViews';
import { showUndo } from '../utils/undo';
import { closeSnackbar, getSnackbar } from '../utils/snackbar';
import { SwipeableRow } from '../components/SwipeableRow';
import { IntakeTimePicker } from '../components/IntakeTimePicker';
import { minutesAgo, nowWhen, whenLabel, whenPhrase, yesterdayEvening, type IntakeWhen } from '../utils/intakeWhen';
import { ChoiceChip, ChoiceChips } from '../components/ChoiceChips';
import { loadMedicationForm } from '../utils/routePrefetch';
import { getCurrentDate } from '../utils/dateUtils';

/** Today's next unhandled slot of a course, once its time has come: a
 *  dose marked late was most likely given then. */
function pastSlotToday(med: Medication): string | null {
    const now = new Date();
    if (!med.schedule.days.includes((now.getDay() + 6) % 7)) return null;
    const slot = med.open_slots_today ? med.open_slots_today[0] : [...med.schedule.times].sort()[med.intakes_today || 0];
    return slot && slot <= formatTime(now) ? slot : null;
}

/** «Сегодня 1 из 3, не отмечено в 06:00, дальше в 23:30»: what is done, what was missed (its time has gone and nothing closed it),
 *  and what is still to come. The earliest open slot is not «дальше» when its hour is already behind. */
function todayProgress(med: Medication): string {
    const open = med.open_slots_today ?? [];
    const total = med.schedule.times.length;
    const now = formatTime(new Date());
    const missed = open.filter((t) => t <= now);
    const next = open.find((t) => t > now);
    // More doses than the schedule has (a vet said so, a missed one made up): said, not hidden behind «1 из 1».
    const extra = open.length === 0 ? (med.intakes_today ?? 0) - total : 0;
    const doneCount = total - open.length;
    if (doneCount === 0 && total <= 1 && missed.length === 0 && next) {
        return `Сегодня в ${next}, ещё не отмечено`;
    }
    if (doneCount === 0 && total <= 1 && missed.length > 0) {
        return [
            `Сегодня не отмечено в ${missed.join(', ')}`,
            next ? `дальше в ${next}` : '',
        ]
            .filter(Boolean)
            .join(', ');
    }
    return [
        doneCount === 0 && total <= 1 ? 'Сегодня не отмечено' : `Сегодня ${doneCount} из ${total}`,
        extra > 0 ? `ещё приёмов: ${extra}` : '',
        missed.length > 0 ? `не отмечено в ${missed.join(', ')}` : '',
        next ? `дальше в ${next}` : '',
    ]
        .filter(Boolean)
        .join(', ');
}

/** Every dose of today's schedule is handled. A course with nothing scheduled today (a dose when needed) is never done. */
function doneToday(med: Medication): boolean {
    if (med.open_slots_today) return !!med.scheduled_today && med.open_slots_today.length === 0;
    return (med.intakes_today || 0) >= med.schedule.times.length;
}

/** «Когда дали» in the intake dialog: now, at the slot, or a picked time. */
type WhenChoice = 'now' | 'slot' | 'other';

const ruDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('ru-RU');

/** The badge by the name: «Архив» for a course that is over, when it starts for one still to come. */
function courseTag(med: Medication): string | null {
    if (med.course_status === 'planned' && med.started_on) return `Начнётся ${ruDate(med.started_on)}`;
    if (med.course_status === 'ended' || (!med.course_status && !med.is_active)) return 'Архив';
    return null;
}

/** «С 12.05.2026 по 26.05.2026», from the dates the course has. */
function coursePeriod(med: Medication): string | null {
    if (med.started_on && med.ended_on) return `С ${ruDate(med.started_on)} по ${ruDate(med.ended_on)} включительно`;
    if (med.ended_on) return `До ${ruDate(med.ended_on)} включительно`;
    if (med.started_on && med.course_status !== 'planned') return `С ${ruDate(med.started_on)}`;
    return null;
}

/** «По необходимости» как он хранится, а для курсов до признака как он записывался: пустое расписание. */
function isAsNeeded(med: { as_needed?: boolean; schedule: { times: string[] } }): boolean {
  return med.as_needed ?? med.schedule.times.length === 0;
}

/** Today's last dose was marked by someone else: who, in the same line as when.
 *  Hidden for one's own mark and for a mark from an earlier day (that one has a
 *  line of its own), the same convention as the course's author chip below. */
function markedTodayByOther(med: Medication, currentUsername?: string | null): boolean {
  if (!med.last_taken_by || !currentUsername || med.last_taken_by === currentUsername || !med.last_taken_at) return false;
  return toDeviceClock(med.last_taken_at, med.last_taken_tz).slice(0, 10) === getCurrentDate();
}

function FormFactorIcon({ factor }: { factor?: string }) {
    if (factor === 'liquid') return <Droplets size={20} strokeWidth={2} style={{ display: 'block' }} />;
    if (factor === 'injection') return <Syringe size={20} strokeWidth={2} style={{ display: 'block' }} />;
    return <Pill size={20} strokeWidth={2} style={{ display: 'block' }} />;
}

export function MedicationsList() {
    const { selectedPetId, selectedPetName, getSelectedPet, selectPet, pets, isFetched: petsFetched, isError: petsError, refetchPets } = usePet();
    const { username: currentUsername } = useAuth();
    // A dose marked with no connection is kept under the login the server says is signed in.
    const { username: owner } = useSession();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const { data: medications = [], isLoading, isError, refetch } = useQuery({
        ...medicationsListQuery(selectedPetId ?? ''),
        enabled: !!selectedPetId,
    });

    useEffect(() => {
        const warm = () => void loadMedicationForm().catch(() => undefined);
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(warm, { timeout: 2000 });
            return () => window.cancelIdleCallback(id);
        }
        const timer = window.setTimeout(warm, 400);
        return () => window.clearTimeout(timer);
    }, []);

    // What is to be given first comes first: the course whose next unmarked dose is the earliest, then the ones done for
    // today, then those still to begin, and the finished ones last (the order of creation put the oldest, often the most
    // overdue, at the bottom).
    // A course deleted a moment ago, «Отменить» still on offer, is already out of the list.
    const hiddenMedications = useHiddenRecords();
    const pinnedOrderRef = useRef<{ petId: string | null; order: string[] }>({ petId: null, order: [] });
    const orderedMedications = useMemo(() => {
        const rank = (m: Medication): [number, string] => {
            const status = m.course_status ?? (m.is_active ? 'active' : 'ended');
            if (status === 'ended') return [3, ''];
            if (status === 'planned') return [2, m.started_on ?? ''];
            const next = m.open_slots_today?.[0];
            return next ? [0, next] : [1, ''];
        };
        const visible = medications.filter((m) => !hiddenMedications.has(m._id));
        const byUrgency = [...visible].sort((a, b) => {
            const [ra, ta] = rank(a);
            const [rb, tb] = rank(b);
            return ra - rb || ta.localeCompare(tb);
        });
        // Pin card order for the current pet during this mount so logging a dose does not make cards jump away.
        if (visible.length > 0 && pinnedOrderRef.current.petId !== selectedPetId) {
            pinnedOrderRef.current = { petId: selectedPetId, order: byUrgency.map((m) => m._id) };
        }
        const pinned = pinnedOrderRef.current.petId === selectedPetId ? pinnedOrderRef.current.order : [];
        if (pinned.length === 0) return byUrgency;
        const pos = new Map(pinned.map((medId, idx) => [medId, idx]));
        return byUrgency.sort((a, b) => {
            const pa = pos.get(a._id);
            const pb = pos.get(b._id);
            if (pa !== undefined && pb !== undefined) return pa - pb;
            if (pa !== undefined) return 1;
            if (pb !== undefined) return -1;
            const [ra, ta] = rank(a);
            const [rb, tb] = rank(b);
            return ra - rb || ta.localeCompare(tb);
        });
    }, [medications, hiddenMedications, selectedPetId]);

    // Finished courses are folded under one line, and a long list can be searched.
    const isEnded = (m: Medication) => (m.course_status ? m.course_status === 'ended' : !m.is_active);
    const endedCount = orderedMedications.filter(isEnded).length;
    const [showEnded, setShowEnded] = useState(false);
    const [detailMed, setDetailMed] = useState<Medication | null>(null);
    const [search, setSearch] = useState('');
    const needle = search.trim().toLowerCase();
    const shownMedications = useMemo(
        () =>
            orderedMedications.filter((m) => {
                if (needle) return m.name.toLowerCase().includes(needle);
                return showEnded || endedCount === orderedMedications.length || !isEnded(m);
            }),
        [orderedMedications, needle, showEnded, endedCount],
    );

    const [logIntakeDialog, setLogIntakeDialog] = useState<{
        visible: boolean;
        medication: Medication | null;
        // Typed text, not a number: «0,» mid-typing must survive.
        dose: string;
        choice: WhenChoice;
        slot: string | null;
        other: IntakeWhen | null;
        // Which of the «a little while ago» chips was taken, so that it can be shown as chosen.
        ago: string | null;
    }>({
        visible: false,
        medication: null,
        dose: '1',
        choice: 'now',
        slot: null,
        other: null,
        ago: null,
    });
    const [whenPickerVisible, setWhenPickerVisible] = useState(false);
    const [justGiven, setJustGiven] = useState<string[]>([]);
    // A dose marked with no connection waits in the phone's queue: the card says so next to the
    // course it belongs to, so the person sees that it was written down, and the buttons wait
    // instead of offering a second mark of the same dose.
    const pendingIntakes = usePendingIntakes();
    const pendingMedicationIds = useMemo(() => new Set(pendingIntakes.map((i) => i.medicationId)), [pendingIntakes]);
    const awaitingSend = (med: Medication) => pendingMedicationIds.has(med._id);

    const [deleteDialog, setDeleteDialog] = useState<{
        visible: boolean;
        medication: Medication | null;
    }>({
        visible: false,
        medication: null
    });

    const intakeMutation = useMutation({
        mutationFn: ({ id, dose, when, skipped, slot }: { id: string; dose?: number; when: IntakeWhen; skipped?: boolean; slot?: string | null }) => {
            // «По расписанию»: the slot picked is the one that closes, however late the dose is marked.
            const input: IntakeInput = { ...when, dose_taken: dose, skipped, ...(slot ? { slot_date: nowWhen().date, slot_time: slot } : {}) };
            return logIntakeAsking(
              id,
              medications.find((m) => m._id === id)?.name ?? 'Лекарство',
              input,
              selectedPetName ?? undefined,
              owner,
            );
        },
        onSuccess: ({ id, ran_out, queued }, { id: medId, skipped, when }) => {
            if (queued) {
                showToast.info('Нет связи. Отметка сохранена на телефоне и отправится сама');
                return;
            }
            refreshAfterIntake(queryClient);
            const name = medications.find((m) => m._id === medId)?.name ?? 'Приём';
            const now = nowWhen();
            const atNow = when.date === now.date && when.time === now.time;
            // A tap by mistake is undone from the bar, as on the feed.
            showUndo({
                duration: INTAKE_UNDO_MS,
                message: skipped
                    ? `${name}: приём пропущен`
                    : ran_out
                        ? `${name}: принято, лекарство закончилось. Обновите остаток`
                        : atNow
                            ? `${name}: приём отмечен`
                            : `${name}: отмечено, дали ${whenPhrase(when)}`,
                onUndo: async () => {
                    await medicationsService.deleteIntake(id);
                    await refreshAfterIntake(queryClient);
                },
            });
        },
        onError: (err: unknown) => {
            if (err instanceof IntakeDeclined) return;
            showToast.failure(getApiErrorMessage(err, 'Не удалось сохранить'));
        }
    });

    // «Завершить курс» and «Возобновить» from the list: the course is switched off as of today, or on again, and the bar takes it back.
    const toggleCourse = async (med: Medication) => {
        const ended = med.course_status ? med.course_status === 'ended' : !med.is_active;
        const refresh = () => refreshMedicationViews(queryClient);
        try {
            if (ended) {
                await medicationsService.update(med._id, { is_active: true, ended_on: '' });
            } else {
                await medicationsService.update(med._id, { is_active: false, ended_on: getCurrentDate() });
            }
            await refresh();
            showUndo({
                message: ended ? `${med.name}: курс возобновлён` : `${med.name}: курс завершён`,
                onUndo: async () => {
                    await medicationsService.update(med._id, ended ? { is_active: false, ended_on: med.ended_on ?? getCurrentDate() } : { is_active: true, ended_on: med.ended_on ?? '' });
                    await refresh();
                },
            });
        } catch (err) {
            showToast.failure(getApiErrorMessage(err, ended ? 'Не удалось возобновить курс' : 'Не удалось завершить курс'));
        }
    };

    const handleDelete = (med: Medication) => {
        hapticFeedback('light');
        setDeleteDialog({ visible: true, medication: med });
    };

    const handleLogIntake = (med: Medication) => {
        hapticFeedback('light');
        const openBar = getSnackbar();
        if (openBar && openBar.tone !== 'error' && !openBar.onDismiss) {
            closeSnackbar(openBar.id);
        }
        setLogIntakeDialog({
            visible: true,
            medication: med,
            dose: formatAmount(med.default_dose || 1),
            choice: 'now',
            slot: pastSlotToday(med),
            other: null,
            ago: null,
        });
    };

    // Both from the local wall clock, not toISOString(): that emits the
    // UTC date, which disagrees with the local date for several hours
    // around midnight (5 at UTC+5) — the intake landed under yesterday's
    // date paired with today's time, so it fell outside every "today"
    // query (intakes_today, the upcoming-dose widget).
    const chosenWhen = (): IntakeWhen => {
        const { choice, slot, other } = logIntakeDialog;
        if (choice === 'slot' && slot) return { date: nowWhen().date, time: slot };
        if (choice === 'other' && other) return other;
        return nowWhen();
    };

    // «Дали сейчас»: written at once with the course's own dose, the bar takes it back; the dialog is for the rest.
    const logNow = async (med: Medication) => {
        // The same tap twice (a finger that lands twice) must not write two doses: the button waits a moment, and a dose given
        // on purpose again is a few seconds away (or goes through «Другое время или доза»).
        if (justGiven.includes(med._id)) return;
        if (med.inventory_enabled && (med.inventory_current ?? 0) <= 0) {
            const doseText = `${formatAmount(med.default_dose || 1)}${med.dose_unit ? ` ${med.dose_unit}` : ''}`;
            const confirmed = await confirmZeroStockIntake({
                petName: selectedPetName,
                medName: med.name,
                doseText,
                timeText: formatTime(new Date()),
                unit: med.dose_unit,
            });
            if (!confirmed) return;
        }
        setJustGiven((ids) => [...ids, med._id]);
        window.setTimeout(() => setJustGiven((ids) => ids.filter((id) => id !== med._id)), 3000);
        hapticFeedback('light');
        // The dose closes the slot whose time has come and nothing closed (as the dose widget on the feed does), not the one that is
        // nearest in time: given late for the morning, it must not close the evening one and silence its reminder.
        intakeMutation.mutate({ id: med._id, dose: med.default_dose || 1, when: nowWhen(), slot: pastSlotToday(med) });
    };

    const confirmLogIntake = () => {
        if (!logIntakeDialog.medication) return;
        const dose = parseAmount(logIntakeDialog.dose);
        if (!dose || dose <= 0) {
            showToast.failure('Укажите, сколько дали');
            return;
        }
        intakeMutation.mutate({ id: logIntakeDialog.medication._id, dose, when: chosenWhen(), slot: logIntakeDialog.choice === 'slot' ? logIntakeDialog.slot : null });
        setLogIntakeDialog(prev => ({ ...prev, visible: false }));
    };

    // On purpose, not by accident: nothing leaves the stock, the slot
    // counts as handled. It sits at the slot when there is one.
    const skipIntake = () => {
        if (!logIntakeDialog.medication) return;
        const { slot } = logIntakeDialog;
        intakeMutation.mutate({
            id: logIntakeDialog.medication._id,
            when: slot ? { date: nowWhen().date, time: slot } : nowWhen(),
            skipped: true,
            slot,
        });
        setLogIntakeDialog(prev => ({ ...prev, visible: false }));
    };

    // «Пополнить»: add a bought pack without doing the sum in the edit form.
    const [restock, setRestock] = useState<{ medication: Medication | null; amount: string; error?: string }>({
        medication: null,
        amount: '',
    });
    const restockMutation = useMutation({
        mutationFn: ({ id, amount }: { id: string; amount: number }) => medicationsService.restock(id, amount),
        onSuccess: (current, { id }) => {
            queryClient.invalidateQueries({ queryKey: ['medications'] });
            const med = medications.find((m) => m._id === id);
            showToast.success(`Остаток обновлён: ${formatAmount(current)} ${med?.dose_unit || 'доз'}`);
        },
        onError: (err: unknown) => {
            showToast.failure(getApiErrorMessage(err, 'Не удалось обновить остаток'));
        },
    });
    const openRestock = (med: Medication) => {
        hapticFeedback('light');
        // A pack size saved on the course is the likely amount.
        setRestock({ medication: med, amount: med.inventory_total ? formatAmount(med.inventory_total) : '', error: undefined });
    };
    // The dose card's «Пополнить» arrives here with the course in the address. The list shows only the chosen pet's courses,
    // so a course of another pet is fetched by its id: its dialog opens, and its pet is chosen, so the list agrees with it.
    const [searchParams, setSearchParams] = useSearchParams();
    const restockId = searchParams.get('restock');
    const clearRestockLink = () => {
        setSearchParams((params) => {
            params.delete('restock');
            return params;
        }, { replace: true });
    };
    const logId = searchParams.get('log');
    useEffect(() => {
        if (!logId || isLoading) return;
        const med = medications.find((m) => m._id === logId);
        if (!med) return;
        handleLogIntake(med);
        setSearchParams((params) => {
            params.delete('log');
            return params;
        }, { replace: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [logId, isLoading, medications]);

    const onChosenPet = !!restockId && medications.some((m) => m._id === restockId);
    useEffect(() => {
        if (!restockId) return;
        const med = medications.find((m) => m._id === restockId);
        if (!med) return;
        openRestock(med);
        clearRestockLink();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restockId, medications]);
    const otherPetCourse = useQuery({
        queryKey: ['medication', restockId ?? ''],
        queryFn: () => medicationsService.getById(restockId ?? ''),
        enabled: !!restockId && !isLoading && !onChosenPet,
        retry: false,
    });
    useEffect(() => {
        if (!restockId || !otherPetCourse.data) return;
        const course = otherPetCourse.data;
        openRestock(course);
        const pet = pets.find((p) => p._id === course.pet_id);
        if (pet && pet._id !== selectedPetId) selectPet(pet);
        clearRestockLink();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restockId, otherPetCourse.data]);
    useEffect(() => {
        if (!restockId || !otherPetCourse.isError) return;
        showToast.failure(getApiErrorMessage(otherPetCourse.error, 'Не удалось открыть лекарство'));
        clearRestockLink();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restockId, otherPetCourse.isError]);
    const confirmRestock = () => {
        if (!restock.medication) return;
        const amount = parseAmount(restock.amount);
        // Said under the field, in the dialog where the amount is typed: a toast after
        // the press put the message away from the field it was about, and the dialog
        // stayed open with nothing to explain why.
        if (!amount || amount <= 0) {
            setRestock((prev) => ({ ...prev, error: 'Укажите, сколько добавили' }));
            return;
        }
        restockMutation.mutate({ id: restock.medication._id, amount });
        setRestock((prev) => ({ ...prev, medication: null }));
    };

    // Without a pet there is nothing to show and nothing to add: the list says
    // so, instead of the empty «Здесь будут лекарства питомца», which reads as
    // if the pet already had none.
    if (!selectedPetId) {
        if (petsError) {
            return (
                <div className="page-container">
                    <div className="max-width-container safe-area-padding">
                        <LoadError what="лекарства" onRetry={refetchPets} />
                    </div>
                </div>
            );
        }
        if (!petsFetched || pets.length > 0) {
            return (
                <div className="page-container fab-page">
                    <div className="max-width-container">
                        <div className="safe-area-padding" style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: 'var(--space-screen-head)',
                        }}>
                            <div className="screen-head">
                                <h1 className="screen-title screen-title--display display-headline">
                                    Лекарства
                                </h1>
                            </div>
                        </div>
                        <SkeletonList
                            count={3}
                            gap={undefined}
                            render={() => <MedicationCardSkeleton />}
                        />
                    </div>
                </div>
            );
        }
        return <NoPetState what="Лекарства" />;
    }

    const formatRelativeTime = (dateStr?: string) => {
        if (!dateStr) return null;
        const date = new Date(dateStr);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        const datePart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const timeStr = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

        if (datePart.getTime() === today.getTime()) {
            return `Сегодня в ${timeStr}`;
        } else if (datePart.getTime() === yesterday.getTime()) {
            return `Вчера в ${timeStr}`;
        } else {
            return `${date.toLocaleDateString('ru-RU')} в ${timeStr}`;
        }
    };

    return (
        <div className="page-container">
            <div className="max-width-container">
                <div className="safe-area-padding" style={{ marginBottom: 'var(--space-screen-head)' }}>
                    <div className="screen-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--spacing-sm)' }}>
                      <h1 className="screen-title screen-title--display display-headline">
                          Лекарства
                      </h1>
                      {medications.length > 0 && (
                        <button
                          type="button"
                          className="screen-head__action tap-feedback touch-target"
                          aria-label="Добавить лекарство"
                          onPointerEnter={() => void loadMedicationForm().catch(() => undefined)}
                          onPointerDown={() => void loadMedicationForm().catch(() => undefined)}
                          onClick={() => navigate('/medications/new')}
                        >
                          <Plus size={16} strokeWidth={2.4} aria-hidden />
                          <span>Лекарство</span>
                        </button>
                      )}
                    </div>
                </div>

                <AppPullToRefresh onRefresh={() => refetch()}>
                {isLoading ? (
                    <SkeletonList
                        count={3}
                        gap={undefined /* use default token gap */}
                        render={() => <MedicationCardSkeleton />}
                    />
                ) : isError && medications.length === 0 ? (
                    <LoadError what="лекарства" onRetry={refetch} />
                ) : medications.length === 0 ? (
                    <EmptyState
                        icon={Pill}
                        title="Здесь будут лекарства питомца"
                        description="Добавьте лекарство, и Petzy напомнит о приёме и покажет остаток"
                        actionLabel="Добавить лекарство"
                        onAction={() => navigate('/medications/new')}
                    />
                ) : (
                    <>
                    <div className="safe-area-padding" style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--spacing-md)',
                    }}>
                        <PendingIntakesNotice />
                        {orderedMedications.some((m) => (m.course_status ? m.course_status === 'active' : m.is_active) && m.schedule.times.length > 0) && <PushOffNotice />}
                        {orderedMedications.length >= 6 && (
                            <MdSearchBar placeholder="Найти лекарство" value={search} onChange={setSearch} onClear={() => setSearch('')} />
                        )}
                        {needle && shownMedications.length === 0 && (
                            <div style={{ textAlign: 'center', color: 'var(--app-text-secondary)', padding: 'var(--spacing-lg)' }}>
                                Ничего не нашлось по «{search.trim()}»
                            </div>
                        )}
                        <div className="flat-list">
                        {shownMedications.map((med) => (
                            <SwipeableRow
                                key={med._id}
                                itemLabel={med.name}
                                // The kebab is on every touch screen: ending a course lives in this menu, not on the card.
                                menuVisible
                                menuTop
                                moreActions={
                                    (med.course_status ? med.course_status !== 'planned' : true)
                                        ? [{ label: isEnded(med) ? 'Возобновить курс' : 'Завершить курс', onTrigger: () => void toggleCourse(med) }]
                                        : []
                                }
                                leftAction={{
                                    icon: <Pencil size={20} strokeWidth={2.4} />,
                                    label: 'Изменить',
                                    color: 'var(--app-accent)',
                                    onTrigger: () => navigate(`/medications/${med._id}/edit`),
                                }}
                                rightAction={{
                                    icon: <Trash2 size={20} strokeWidth={2.4} />,
                                    label: 'Удалить',
                                    color: 'var(--app-danger-color)',
                                    onTrigger: () => handleDelete(med),
                                }}
                            >
                            {/* Tap opens the read-only course view; swipe or menu edits or deletes. */}
                            <div
                                className="card-soft card-soft--interactive"
                                onClick={() => setDetailMed(med)}
                                style={{
                                    padding: 0,
                                    cursor: 'pointer',
                                }}
                            >
                                <div
                                    style={{ padding: 'var(--spacing-sm) 0' }}
                                    onPointerEnter={() => void loadMedicationForm().catch(() => undefined)}
                                    onPointerDown={() => void loadMedicationForm().catch(() => undefined)}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-md)' }}>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                        <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)', marginBottom: 'var(--spacing-xs)', flexWrap: 'wrap' }}>
                                                <span
                                                    aria-hidden
                                                    style={{
                                                        color: 'var(--app-text-secondary)',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    <FormFactorIcon factor={med.form_factor} />
                                                </span>
                                                <h2 style={{ margin: 0, fontSize: 'var(--text-card-title)', lineHeight: 1.3, fontWeight: 500 }}>{med.name}</h2>
                                                {courseTag(med) && <span className="course-tag">{courseTag(med)}</span>}
                                            </div>
                                            {/* The strength and the dose stand side by side with a gap. The pipe that was here
                                                joined two facts with a glyph, which is what a gap is for. */}
                                            <p style={{
                                                margin: 0,
                                                display: 'flex',
                                                alignItems: 'baseline',
                                                gap: 'var(--spacing-sm)',
                                                fontSize: 'var(--text-sm)',
                                                color: 'var(--app-text-secondary)',
                                            }}>
                                                <span>{med.strength ? `${med.strength}` : med.type}</span>
                                                <span>По {formatAmount(med.default_dose || 1)} {med.dose_unit || 'шт.'}</span>
                                            </p>
                                        </div>
                                    </div>

                                    <div style={{ marginTop: 'var(--spacing-sm)', fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)', lineHeight: 'var(--line-height-normal)' }}>
                                        {med.scheduled_today && med.open_slots_today && (
                                            <div style={{ marginBottom: '4px', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--app-text-primary)' }}>
                                                <span>
                                                    {todayProgress(med)}
                                                </span>
                                            </div>
                                        )}

                                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-xs)', marginBottom: 'var(--spacing-xs)' }}>
                                            <Clock size={14} strokeWidth={2} aria-hidden />
                                            <span>
                                                {isAsNeeded(med)
                                                    ? 'По необходимости'
                                                    : `${formatScheduleDays(med.schedule.days)} в ${med.schedule.times.join(', ')}`}
                                            </span>
                                        </div>

                                        {coursePeriod(med) && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-xs)', marginBottom: '2px' }}>
                                                <span>{coursePeriod(med)}</span>
                                            </div>
                                        )}
                                        {med.purpose && (
                                            <div style={{ marginBottom: '2px' }}>
                                                <span>От чего: {med.purpose}</span>
                                            </div>
                                        )}

                                        {isAsNeeded(med) && (med.intakes_today ?? 0) > 0 && (
                                            <div style={{ marginBottom: '2px' }}>
                                                <span>
                                                    Сегодня давали: {med.intakes_today} {pluralRu(med.intakes_today ?? 0, 'раз', 'раза', 'раз')}
                                                    {markedTodayByOther(med, currentUsername) && `, ${memberDisplayName(med.last_taken_by, getSelectedPet?.member_names)}`}
                                                </span>
                                            </div>
                                        )}

                                        {awaitingSend(med) && (
                                            <div style={{ marginBottom: '2px' }}>
                                                <span>Приём отмечен, но не отправлен. Отправим, когда появится связь</span>
                                            </div>
                                        )}

                                        {med.last_taken_at && (() => {
                                            const isSharedPet = (getSelectedPet?.shared_with?.length ?? 0) > 0 || getSelectedPet?.current_user_is_owner === false;
                                            const whoMarked =
                                                med.last_taken_by === currentUsername && isSharedPet
                                                    ? ' (вы)'
                                                    : med.last_taken_by && med.last_taken_by !== currentUsername
                                                        ? ` (${memberDisplayName(med.last_taken_by, getSelectedPet?.member_names)})`
                                                        : '';
                                            return (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-xs)', marginBottom: '4px', fontSize: 'var(--text-sm)', fontWeight: 500, color: 'var(--app-text-primary)' }}>
                                                    <span>
                                                        Последний приём: {formatRelativeTime(toDeviceClock(med.last_taken_at, med.last_taken_tz).replace(' ', 'T'))}
                                                        {whoMarked}
                                                    </span>
                                                </div>
                                            );
                                        })()}

                                        {med.comment && (
                                            <div style={{ marginTop: 'var(--spacing-2xs)', marginBottom: '2px', color: 'var(--app-text-primary)', fontWeight: 500 }}>
                                                <span>{med.comment}</span>
                                            </div>
                                        )}

                                        {/* Who added this course — hidden when it's the
                                            current user, same convention as HistoryItem's
                                            author chip (single-owner households shouldn't
                                            see their own name everywhere). */}
                                        {med.username && med.username !== currentUsername && (
                                            <button
                                                type="button"
                                                className="touch-target"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    navigate(`/users/${med.username}`, { state: { fromLabel: 'Лекарства', fromTab: 'medications' } });
                                                }}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 'var(--spacing-sm)',
                                                    minHeight: 'var(--touch-min)',
                                                    margin: '-10px 0 0',
                                                    background: 'none',
                                                    border: 'none',
                                                    padding: 0,
                                                    cursor: 'pointer',
                                                    font: 'inherit',
                                                    color: 'var(--app-text-secondary)',
                                                }}
                                            >
                                                <UserAvatar username={med.username} fullName={memberDisplayName(med.username, getSelectedPet?.member_names)} size={16} />
                                                Кто добавил курс: {memberDisplayName(med.username, getSelectedPet?.member_names)}
                                            </button>
                                        )}

                                    </div>

                                    </div>
                                    {/* Centred on the details, not the whole card: beside the
                                        «Отметить приём» button it would read as the button's. */}
                                    {/* The room of the actions button in the corner, where the chevron stood */}
                                    <span aria-hidden style={{ width: 32, flexShrink: 0, alignSelf: 'stretch' }} />
                                    </div>
                                    {/* The stock is the width of the whole card, like the buttons below it: «Пополнить» ends where «Дали сейчас» does,
                                        not at the chevron's column. */}
                                        {(() => {
                                            const stock = stockSummary(med);
                                            if (!stock) return null;
                                            const toneColor = stock.tone === 'out' || stock.tone === 'low'
                                                ? 'var(--app-warning-text)' : 'var(--app-text-primary)';
                                            return (
                                                // Its own controls: a tap here isn't a tap on the card.
                                                <div
                                                    onClick={(e) => e.stopPropagation()}
                                                    style={{
                                                        marginTop: 'var(--spacing-xs)',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'space-between',
                                                        gap: 'var(--spacing-md)',
                                                    }}
                                                >
                                                    <div style={{ minWidth: 0 }}>
                                                        {stock.tone === 'out' ? (
                                                            <>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-xs)', fontSize: 'var(--text-sm)', fontWeight: 600, color: toneColor }}>
                                                                    <TriangleAlert size={15} strokeWidth={2} aria-hidden style={{ color: 'var(--app-warning-text)', flexShrink: 0 }} />
                                                                    <span>{stock.amount}</span>
                                                                </div>
                                                                {stock.flag && (
                                                                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)', marginTop: 'var(--spacing-2xs)' }}>
                                                                        {stock.flag.charAt(0).toUpperCase() + stock.flag.slice(1)}
                                                                    </div>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <>
                                                                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 500, color: toneColor }}>
                                                                    {stock.amount}{stock.flag ? `, ${stock.flag}` : ''}
                                                                </div>
                                                                {stock.lasts && (
                                                                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)', marginTop: 'var(--spacing-2xs)' }}>
                                                                        {stock.lasts}
                                                                    </div>
                                                                )}
                                                            </>
                                                        )}
                                                    </div>
                                                    <MdButton
                                                        variant="text"
                                                        size="small"
                                                        onClick={() => openRestock(med)}
                                                        style={{ flexShrink: 0, minHeight: 'var(--touch-min)' }}
                                                    >
                                                        Обновить остаток
                                                    </MdButton>
                                                </div>
                                            );
                                        })()}
                                    {(med.course_status ? med.course_status === 'active' : med.is_active) && (
                                        // Logging a dose is its own action, not a tap on the card
                                        // (a disabled button's click must not open the form either).
                                        <div style={{ marginTop: 'var(--spacing-xs)' }} onClick={(e) => e.stopPropagation()}>
                                            <MdButton
                                                block
                                                variant={doneToday(med) || awaitingSend(med) ? 'outlined' : pastSlotToday(med) ? 'filled' : 'tonal'}
                                                neutral={doneToday(med) || awaitingSend(med)}
                                                onClick={() => void logNow(med)}
                                                loading={intakeMutation.isPending && intakeMutation.variables?.id === med._id}
                                                disabled={doneToday(med) || justGiven.includes(med._id) || awaitingSend(med)}
                                                aria-label={
                                                    awaitingSend(med)
                                                        ? `${med.name}: приём отмечен, но не отправлен`
                                                        : doneToday(med)
                                                            ? `${med.name}: на сегодня всё`
                                                            : `Отметить приём: ${med.name}`
                                                }
                                            >
                                                {awaitingSend(med) ? 'Не отправлено' : doneToday(med) ? 'На сегодня всё' : `Отметить приём сейчас (${formatAmount(med.default_dose || 1)} ${med.dose_unit || ''})`}
                                            </MdButton>
                                            <div className="med-card__aside-row" onClick={(e) => e.stopPropagation()}>
                                                {!doneToday(med) && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="med-card__aside tap-feedback touch-target"
                                                            onClick={() => handleLogIntake(med)}
                                                            disabled={awaitingSend(med)}
                                                            aria-label={`Другое время или доза: ${med.name}`}
                                                        >
                                                            <Clock size={14} strokeWidth={2} aria-hidden />
                                                            Другое время или доза
                                                        </button>
                                                        {med.schedule.times.length > 0 && (
                                                            <button
                                                                type="button"
                                                                className="med-card__aside med-card__aside--muted tap-feedback touch-target"
                                                                disabled={awaitingSend(med) || intakeMutation.isPending}
                                                                aria-label={`Пропустить приём: ${med.name}`}
                                                                onClick={() => {
                                                                    const slot = pastSlotToday(med);
                                                                    intakeMutation.mutate({
                                                                        id: med._id,
                                                                        when: slot ? { date: nowWhen().date, time: slot } : nowWhen(),
                                                                        skipped: true,
                                                                        slot,
                                                                    });
                                                                }}
                                                            >
                                                                <SkipForward size={14} strokeWidth={2} aria-hidden />
                                                                Пропустить приём
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                                {doneToday(med) && (
                                                    <button
                                                        type="button"
                                                        className="med-card__aside tap-feedback touch-target"
                                                        onClick={() => handleLogIntake(med)}
                                                        aria-label={`Записать дополнительный приём: ${med.name}`}
                                                    >
                                                        Ещё приём
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            </SwipeableRow>
                        ))}
                        </div>
                        {!needle && endedCount > 0 && endedCount < orderedMedications.length && (
                            <MdButton block variant="outlined" neutral onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}>
                                {showEnded ? 'Скрыть завершённые' : `Завершённые: ${endedCount}`}
                            </MdButton>
                        )}
                    </div>
                    </>
                )}
                </AppPullToRefresh>
            </div>

            {/* A sheet from the bottom, as every other form of the app: the thumb reaches the one button that writes. */}
            <MdBottomSheet
                visible={logIntakeDialog.visible}
                maxHeight="90vh"
                label="Отметить приём"
                onClose={() => setLogIntakeDialog(prev => ({ ...prev, visible: false }))}
                afterClose={() => setLogIntakeDialog({ visible: false, medication: null, dose: '1', choice: 'now', slot: null, other: null, ago: null })}
            >
                    {logIntakeDialog.medication && (
                        <div className="intake">
                            <h2 className="intake__title">Отметить приём</h2>
                            <p className="intake__med">
                                {logIntakeDialog.medication.name}
                                {logIntakeDialog.medication.strength ? `, ${logIntakeDialog.medication.strength}` : ''}
                            </p>
                            {doneToday(logIntakeDialog.medication) && (() => {
                                const lastTime = logIntakeDialog.medication.last_taken_at
                                    ? toDeviceClock(logIntakeDialog.medication.last_taken_at, logIntakeDialog.medication.last_taken_tz).slice(11, 16)
                                    : '';
                                const who =
                                    logIntakeDialog.medication.last_taken_by === currentUsername
                                        ? 'вы'
                                        : logIntakeDialog.medication.last_taken_by
                                            ? memberDisplayName(logIntakeDialog.medication.last_taken_by, getSelectedPet?.member_names)
                                            : '';
                                return (
                                    <div className="med-repeat-notice" role="note">
                                        <TriangleAlert size={18} strokeWidth={2} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
                                        <span>
                                            {`Сегодня приём уже отмечен${lastTime ? ` в ${lastTime}` : ''}${who ? ` (${who})` : ''}. Запишите, только если дали дополнительно`}
                                        </span>
                                    </div>
                                );
                            })()}

                            <h3 className="intake__label">Сколько дали?</h3>
                            <div className="intake__dose">
                                <MdInput
                                    value={logIntakeDialog.dose}
                                    type="text"
                                    inputMode="decimal"
                                    aria-label="Сколько дали"
                                    onChange={val => {
                                        if (isAmountDraft(val)) setLogIntakeDialog(prev => ({ ...prev, dose: val }));
                                    }}
                                    className="intake__dose-input"
                                />
                                <span className="intake__unit">{logIntakeDialog.medication.dose_unit || 'шт.'}</span>
                            </div>

                            <h3 className="intake__label">Когда дали?</h3>
                            {/* One question, one row of answers: now, the slot's time, a little while ago, or a time of one's own. */}
                            <ChoiceChips label="Когда дали" flush columns={2}>
                                <ChoiceChip pressed={logIntakeDialog.choice === 'now'} onClick={() => setLogIntakeDialog(prev => ({ ...prev, choice: 'now', ago: null }))}>
                                    Сейчас
                                </ChoiceChip>
                                {logIntakeDialog.slot && (
                                    <ChoiceChip pressed={logIntakeDialog.choice === 'slot'} onClick={() => setLogIntakeDialog(prev => ({ ...prev, choice: 'slot', ago: null }))}>
                                        {`В ${logIntakeDialog.slot}`}
                                    </ChoiceChip>
                                )}
                                {[
                                    { label: 'Час назад', when: () => minutesAgo(60) },
                                    { label: 'Вчера вечером', when: yesterdayEvening },
                                ].map((ago) => (
                                    <ChoiceChip
                                        key={ago.label}
                                        pressed={logIntakeDialog.choice === 'other' && logIntakeDialog.ago === ago.label}
                                        onClick={() => setLogIntakeDialog((prev) => ({ ...prev, choice: 'other', other: ago.when(), ago: ago.label }))}
                                    >
                                        {ago.label}
                                    </ChoiceChip>
                                ))}
                                <ChoiceChip pressed={logIntakeDialog.choice === 'other' && !logIntakeDialog.ago} onClick={() => setWhenPickerVisible(true)}>
                                    {logIntakeDialog.choice === 'other' && !logIntakeDialog.ago && logIntakeDialog.other ? whenLabel(logIntakeDialog.other) : 'Выбрать время'}
                                </ChoiceChip>
                            </ChoiceChips>

                            <div className="intake__actions">
                                <MdButton
                                    block
                                    size="large"
                                    variant={doneToday(logIntakeDialog.medication) ? 'outlined' : 'filled'}
                                    onClick={confirmLogIntake}
                                >
                                    Записать
                                </MdButton>
                                <MdButton
                                    block
                                    size="large"
                                    variant={doneToday(logIntakeDialog.medication) ? 'tonal' : 'outlined'}
                                    neutral={!doneToday(logIntakeDialog.medication)}
                                    onClick={() => setLogIntakeDialog(prev => ({ ...prev, visible: false }))}
                                >
                                    Отмена
                                </MdButton>
                                {/* Last, and apart from «Записать»: a skip closes the dose and stops its reminder.
                                    A course taken when needed has no dose to skip. */}
                                {logIntakeDialog.medication.schedule.times.length > 0 && !doneToday(logIntakeDialog.medication) && (
                                    <div className="intake__skip">
                                        <MdButton block variant="text" neutral onClick={skipIntake}>
                                            Пропустить приём
                                        </MdButton>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
            </MdBottomSheet>

            <MdBottomSheet
                visible={Boolean(detailMed)}
                onClose={() => setDetailMed(null)}
                maxHeight="85vh"
                label={detailMed?.name ?? 'О лекарстве'}
            >
                {detailMed && (() => {
                    const stock = stockSummary(detailMed);
                    const period = coursePeriod(detailMed);
                    const isSharedPet = (getSelectedPet?.shared_with?.length ?? 0) > 0 || getSelectedPet?.current_user_is_owner === false;
                    const whoMarked =
                        detailMed.last_taken_by === currentUsername && isSharedPet
                            ? ' (вы)'
                            : detailMed.last_taken_by && detailMed.last_taken_by !== currentUsername
                                ? ` (${memberDisplayName(detailMed.last_taken_by, getSelectedPet?.member_names)})`
                                : '';
                    return (
                        <>
                            <h2 className="md-sheet__title">{detailMed.name}</h2>
                            <p className="md-sheet__subtitle">Просмотр назначения. Чтобы поменять дозу или расписание, нажмите «Изменить курс»</p>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)', fontSize: 'var(--text-sm)', color: 'var(--app-text-primary)', marginBottom: 'var(--spacing-lg)' }}>
                                <div>
                                    <span style={{ color: 'var(--app-text-secondary)' }}>Доза: </span>
                                    {detailMed.strength ? `${detailMed.strength}, ` : ''}по {formatAmount(detailMed.default_dose || 1)} {detailMed.dose_unit || 'шт.'}
                                </div>
                                <div>
                                    <span style={{ color: 'var(--app-text-secondary)' }}>Расписание: </span>
                                    {isAsNeeded(detailMed)
                                        ? 'По необходимости'
                                        : `${formatScheduleDays(detailMed.schedule.days)}${detailMed.schedule.times.length > 0 ? ` в ${detailMed.schedule.times.join(', ')}` : ''}`}
                                </div>
                                {detailMed.purpose && (
                                    <div>
                                        <span style={{ color: 'var(--app-text-secondary)' }}>От чего: </span>
                                        {detailMed.purpose}
                                    </div>
                                )}
                                {detailMed.prescribed_by && (
                                    <div>
                                        <span style={{ color: 'var(--app-text-secondary)' }}>Назначил: </span>
                                        {detailMed.prescribed_by}
                                    </div>
                                )}
                                {period && (
                                    <div>
                                        <span style={{ color: 'var(--app-text-secondary)' }}>Срок курса: </span>
                                        {period}
                                    </div>
                                )}
                                {detailMed.comment && (
                                    <div>
                                        <span style={{ color: 'var(--app-text-secondary)' }}>Заметка: </span>
                                        {detailMed.comment}
                                    </div>
                                )}
                                {stock && (
                                    <div>
                                        <span style={{ color: 'var(--app-text-secondary)' }}>Остаток: </span>
                                        {stock.amount}
                                    </div>
                                )}
                                {detailMed.last_taken_at && (
                                    <div>
                                        <span style={{ color: 'var(--app-text-secondary)' }}>Последний приём: </span>
                                        {formatRelativeTime(toDeviceClock(detailMed.last_taken_at, detailMed.last_taken_tz).replace(' ', 'T'))}
                                        {whoMarked}
                                    </div>
                                )}
                                {detailMed.username && detailMed.username !== currentUsername && (
                                    <div>
                                        <span style={{ color: 'var(--app-text-secondary)' }}>Кто добавил курс: </span>
                                        {memberDisplayName(detailMed.username, getSelectedPet?.member_names)}
                                    </div>
                                )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)' }}>
                                <MdButton block variant="tonal" size="large" onClick={() => setDetailMed(null)}>
                                    Закрыть
                                </MdButton>
                                <MdButton
                                    block
                                    variant="outlined"
                                    size="large"
                                    onClick={() => {
                                        const id = detailMed._id;
                                        setDetailMed(null);
                                        navigate(`/medications/${id}/edit`);
                                    }}
                                >
                                    Изменить курс
                                </MdButton>
                            </div>
                        </>
                    );
                })()}
            </MdBottomSheet>

            <IntakeTimePicker
                visible={whenPickerVisible}
                value={logIntakeDialog.other ?? nowWhen()}
                onClose={() => setWhenPickerVisible(false)}
                onConfirm={(when) => setLogIntakeDialog(prev => ({ ...prev, choice: 'other', other: when, ago: null }))}
            />

            <MdDialog
                visible={!!restock.medication}
                title="Обновить остаток"
                aria-label="Обновить остаток"
                content={
                    restock.medication && (
                        <div style={{ textAlign: 'center' }}>
                            <div style={{ marginBottom: 'var(--spacing-lg)', fontSize: 'var(--text-sm)', color: 'var(--app-text-secondary)' }}>
                                {restock.medication.name}: сейчас {formatAmount(Math.max(0, restock.medication.inventory_current ?? 0))} {restock.medication.dose_unit || 'доз'}
                            </div>
                            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 500, marginBottom: 'var(--spacing-lg)' }}>
                                Сколько добавили?
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}>
                                <MdInput
                                    value={restock.amount}
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="0"
                                    autoFocus
                                    aria-label="Сколько добавили"
                                    aria-invalid={!!restock.error}
                                    aria-describedby={restock.error ? 'restock-amount-error' : undefined}
                                    onChange={(val) => {
                                        // A number being typed clears the message: it is about what was there a moment ago.
                                        if (isAmountDraft(val)) setRestock((prev) => ({ ...prev, amount: val, error: undefined }));
                                    }}
                                    className={restock.error ? 'input-row input-row--error' : 'input-row'}
                                    style={{
                                        '--text-align': 'center',
                                        width: '96px',
                                        fontSize: 'var(--text-lg)',
                                    }}
                                />
                                <span style={{ fontSize: 'var(--text-md)', fontWeight: 500 }}>
                                    {restock.medication.dose_unit || 'доз'}
                                </span>
                            </div>
                            {restock.error && (
                                <div id="restock-amount-error" role="alert" style={{ marginTop: 'var(--spacing-xs)', fontSize: 'var(--text-sm)', color: 'var(--app-danger-text)' }}>
                                    {restock.error}
                                </div>
                            )}
                        </div>
                    )
                }
                onClose={() => setRestock((prev) => ({ ...prev, medication: null }))}
                actions={[
                    { key: 'confirm', text: 'Добавить', bold: true, onClick: confirmRestock },
                    { key: 'cancel', text: 'Отмена', onClick: () => setRestock((prev) => ({ ...prev, medication: null })) },
                ]}
            />

            <MdDialog
                visible={deleteDialog.visible}
                title="Удалить лекарство?"
                aria-label="Удалить лекарство?"
                content={
                    deleteDialog.medication && (
                        <span>{medicationDeleteText(deleteDialog.medication.name)}</span>
                    )
                }
                onClose={() => setDeleteDialog(prev => ({ ...prev, visible: false }))}
                afterClose={() => setDeleteDialog({ visible: false, medication: null })}
                actions={[
                    {
                        key: 'delete',
                        text: 'Удалить',
                        danger: true,
                        onClick: () => {
                            if (deleteDialog.medication) {
                                deleteMedicationWithUndo(deleteDialog.medication, queryClient);
                            }
                            setDeleteDialog(prev => ({ ...prev, visible: false }));
                        }
                    },
                    {
                        key: 'cancel',
                        text: 'Отмена',
                        onClick: () => setDeleteDialog(prev => ({ ...prev, visible: false }))
                    },
                ]}
            />
        </div>
    );
}
