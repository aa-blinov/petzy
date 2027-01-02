import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDate, formatTime } from '../utils/dateUtils';
import { refreshAfterIntake } from '../utils/intakeViews';
import { showUndo } from '../utils/undo';
import { INTAKE_UNDO_MS, formatAmount } from '../utils/stock';
import { confirmZeroStockIntake } from '../utils/zeroStockConfirm';
import { showToast } from '../utils/toast';
import { getApiErrorMessage } from '../utils/apiError';
import { useNavigate } from 'react-router-dom';
import { MdButton } from './md';
import './NextDoseWidget.css';
import { Check, ChevronRight, Droplets, Pill, Syringe, TriangleAlert } from 'lucide-react';
import { medicationsListQuery, medicationsService, upcomingDosesQuery, type Medication, type UpcomingDose } from '../services/medications.service';
import { useAuth } from '../hooks/useAuth';
import { useSession } from '../hooks/useSession';
import { IntakeDeclined, logIntakeAsking } from '../utils/duplicateIntake';
import { usePet } from '../hooks/usePet';
import { toDeviceClock } from '../utils/timezone';
import { useHiddenRecords } from '../utils/deferredDelete';
import { usePendingIntakes } from '../utils/offlineIntakes';
import { memberDisplayName } from '../utils/memberDisplay';
import { MedicationDetailSheet } from './MedicationDetailSheet';

/**
 * Today's next dose and active medications on the feed. Only today's doses
 * can be marked here (never tomorrow's ahead of time). Once today's scheduled
 * doses are done, the active courses stay visible in a compact «Препараты»
 * block so the owner always sees what the pet is currently taking. When the
 * pet has no active courses at all, the widget renders null so `.feed-widgets`
 * stays empty and takes no space.
 */
const DUE_WINDOW_MINUTES = 30;
const MAX_VISIBLE_ACTIVE_MEDS = 3;

/** Minutes from now to the dose's own moment; negative once it has passed (a dose of last evening, long). */
function minutesUntilDose(dose: UpcomingDose, now = new Date()): number {
    return Math.round((new Date(`${dose.date}T${dose.time}:00`).getTime() - now.getTime()) / 60000);
}

/** «Отметить приём» now, «Дали вовремя» at the slot, or «Пропустить приём». */
type IntakeKind = 'now' | 'scheduled' | 'skip';

function formatLastDoseStatus(
    course: Medication | undefined,
    currentUsername: string | null | undefined,
    due: boolean,
    memberNames?: Record<string, string>,
): string {
    if (!course?.last_taken_at) return due ? 'Сегодня ещё не отмечено' : 'Приёмов ещё не было';
    const local = toDeviceClock(course.last_taken_at, course.last_taken_tz);
    const datePart = local.slice(0, 10);
    const timePart = local.slice(11, 16);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !timePart) return due ? 'Сегодня ещё не отмечено' : 'Приёмов ещё не было';
    if ((course.intakes_today ?? 0) > 0) {
        const byOther = course.last_taken_by && course.last_taken_by !== currentUsername ? ` (${memberDisplayName(course.last_taken_by, memberNames)})` : '';
        return `Сегодня отмечено в ${timePart}${byOther}`;
    }
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = formatDate(yesterdayDate);
    const currentYear = String(new Date().getFullYear());
    const dateLabel =
        datePart.slice(0, 4) !== currentYear
            ? `${datePart.slice(8, 10)}.${datePart.slice(5, 7)}.${datePart.slice(0, 4)}`
            : `${datePart.slice(8, 10)}.${datePart.slice(5, 7)}`;
    const when = datePart === yesterday ? `вчера в ${timePart}` : `${dateLabel} в ${timePart}`;
    return due ? `Сегодня не отмечено, прошлый раз ${when}` : `Прошлый раз: ${when}`;
}

function formatOtherMedToday(med: Medication, currentUsername: string | null | undefined, memberNames?: Record<string, string>): string {
    if ((med.intakes_today ?? 0) > 0 && med.last_taken_at) {
        const local = toDeviceClock(med.last_taken_at, med.last_taken_tz);
        const timePart = local.slice(11, 16);
        if (timePart) {
            const byOther = med.last_taken_by && med.last_taken_by !== currentUsername ? `, ${memberDisplayName(med.last_taken_by, memberNames)}` : '';
            return `${med.name} (сегодня в ${timePart}${byOther})`;
        }
    }
    const asNeeded = med.as_needed ?? med.schedule.times.length === 0;
    if (asNeeded) {
        return `${med.name}, по необходимости`;
    }
    return `${med.name} (сегодня не отмечено)`;
}

function MedFormIcon({ factor }: { factor?: Medication['form_factor'] }) {
    if (factor === 'liquid') return <Droplets size={18} strokeWidth={2} style={{ display: 'block' }} aria-hidden />;
    if (factor === 'injection') return <Syringe size={18} strokeWidth={2} style={{ display: 'block' }} aria-hidden />;
    return <Pill size={18} strokeWidth={2} style={{ display: 'block' }} aria-hidden />;
}

function activeMedMeta(med: Medication, allDone = false): { text: string; tone: 'normal' | 'warning' | 'danger' } {
    const dose = med.default_dose
        ? `По ${formatAmount(med.default_dose)}${med.dose_unit ? `\u00A0${med.dose_unit}` : ''}`
        : med.dosage?.trim() || '';
    if (med.inventory_enabled && (med.inventory_current ?? 0) <= 0) {
        return { text: [dose, 'остаток\u00A00'].filter(Boolean).join(', '), tone: 'warning' };
    }
    if (med.inventory_low) {
        return { text: [dose, 'заканчивается'].filter(Boolean).join(', '), tone: 'warning' };
    }
    const asNeeded = med.as_needed ?? med.schedule.times.length === 0;
    if (asNeeded) {
        return { text: [dose, allDone ? 'по необходимости (если нужно)' : 'по необходимости'].filter(Boolean).join(', '), tone: 'normal' };
    }
    if (med.open_slots_today?.length) {
        return { text: [dose, `сегодня в ${med.open_slots_today[0]}`].filter(Boolean).join(', '), tone: 'normal' };
    }
    if (med.scheduled_today) {
        return { text: [dose, 'дано сегодня'].filter(Boolean).join(', '), tone: 'normal' };
    }
    if (med.schedule.times.length > 0) {
        return { text: [dose, `в ${med.schedule.times[0]}`].filter(Boolean).join(', '), tone: 'normal' };
    }
    return { text: dose || 'Активный курс', tone: 'normal' };
}

function ActiveMedicationsCard({
    title,
    meds,
    allDone,
    pendingIds,
    busyMedId,
    onOpenList,
    onRestock,
    onQuickGive,
    embedded = false,
}: {
    title: string;
    meds: Medication[];
    allDone: boolean;
    pendingIds: Set<string>;
    busyMedId: string | null;
    onOpenList: () => void;
    onRestock: (medId: string) => void;
    onQuickGive: (med: Medication) => void;
    embedded?: boolean;
}) {
    const shown = meds.slice(0, MAX_VISIBLE_ACTIVE_MEDS);
    const Container = embedded ? 'div' : 'section';
    return (
        <Container className={embedded ? 'feed-meds feed-meds--embedded' : 'card-soft feed-meds'} aria-label={title}>
            <div className="feed-meds__head">
                <h2 className="feed-meds__title">{title}</h2>
                <button type="button" className="feed-meds__all touch-target" onClick={onOpenList}>
                    Все
                </button>
            </div>
            {allDone && (
                <div className="feed-meds__done" role="status">
                    <Check size={16} strokeWidth={2.4} aria-hidden style={{ flexShrink: 0 }} />
                    <span>Все приёмы на сегодня отмечены</span>
                </div>
            )}
            <div className="feed-meds__list">
                {shown.map((med) => {
                    const meta = activeMedMeta(med, allDone);
                    const isAsNeededMed = med.as_needed ?? med.schedule.times.length === 0;
                    const isPending = pendingIds.has(med._id);
                    const isEmpty = med.inventory_enabled && (med.inventory_current ?? 0) <= 0;
                    const busy = busyMedId === med._id;
                    return (
                        <div key={med._id} className="feed-meds__row">
                            <button type="button" className="feed-meds__main" onClick={onOpenList}>
                                <span className="feed-meds__icon">
                                    <MedFormIcon factor={med.form_factor} />
                                </span>
                                <span className="feed-meds__info">
                                    <span className="feed-meds__name clamp-2">{med.name}</span>
                                    <span
                                        className={`feed-meds__meta${meta.tone === 'danger' ? ' feed-meds__meta--danger' : meta.tone === 'warning' ? ' feed-meds__meta--warning' : ''}`}
                                    >
                                        {meta.text}
                                    </span>
                                </span>
                            </button>
                            {isPending ? (
                                <button type="button" className="feed-meds__action feed-meds__action--muted touch-target" disabled>
                                    Ожидает
                                </button>
                            ) : isEmpty ? (
                                <button
                                    type="button"
                                    className="feed-meds__action feed-meds__action--outlined touch-target"
                                    onClick={() => onRestock(med._id)}
                                >
                                    Обновить остаток
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className={`feed-meds__action${allDone && isAsNeededMed ? ' feed-meds__action--outlined' : ''} touch-target`}
                                    aria-label={`Отметить приём: ${med.name}`}
                                    disabled={busy}
                                    onClick={() => onQuickGive(med)}
                                >
                                    {busy ? '…' : 'Отметить приём'}
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>
            {meds.length > MAX_VISIBLE_ACTIVE_MEDS && (
                <button type="button" className="feed-meds__more touch-target" onClick={onOpenList}>
                    {`Все препараты (${meds.length})`}
                </button>
            )}
        </Container>
    );
}

export function NextDoseWidget() {
    const { selectedPetId, selectedPetName, getSelectedPet } = usePet();
    const memberNames = getSelectedPet?.member_names;
    // A dose marked with no connection is kept under the login the server says is signed in.
    const { username: owner } = useSession();
    const queryClient = useQueryClient();
    const navigate = useNavigate();

    const hiddenMedications = useHiddenRecords();
    const pendingIntakes = usePendingIntakes();
    const pendingIds = useMemo(() => new Set(pendingIntakes.map((i) => i.medicationId)), [pendingIntakes]);
    const [syncingAfterMark, setSyncingAfterMark] = useState(false);
    const [detailMed, setDetailMed] = useState<Medication | null>(null);
    const { data: allUpcoming = [], isLoading } = useQuery({
        ...upcomingDosesQuery(selectedPetId ?? ''),
        enabled: !!selectedPetId,
    });
    // A course deleted a moment ago, «Отменить» still on offer, has no dose on the card.
    const upcoming = useMemo(() => allUpcoming.filter((d) => !hiddenMedications.has(d.medication_id)), [allUpcoming, hiddenMedications]);

    const intakeMutation = useMutation({
        onMutate: () => { lastOwnMark.current = Date.now(); },
        mutationFn: ({ dose, kind }: { dose: UpcomingDose; kind: IntakeKind; wasOut?: boolean }) => {
            const now = new Date();
            const nowDate = formatDate(now);
            const nowTime = formatTime(now);
            const slot = { slot_date: dose.date, slot_time: dose.time };
            if (kind === 'now')
              return logIntakeAsking(dose.medication_id, dose.name, { date: nowDate, time: nowTime, ...slot }, selectedPetName ?? undefined, owner);
            const slotIsPast = `${dose.date} ${dose.time}` <= `${nowDate} ${nowTime}`;
            const at = slotIsPast ? { date: dose.date, time: dose.time } : { date: nowDate, time: nowTime };
            return logIntakeAsking(dose.medication_id, dose.name, { ...at, ...slot, skipped: kind === 'skip' }, selectedPetName ?? undefined, owner);
        },
        onSuccess: ({ id, ran_out, queued }, { dose, kind, wasOut }) => {
            if (queued) {
                showToast.info('Нет связи. Отметка сохранена на телефоне и отправится сама');
                return;
            }
            setSyncingAfterMark(true);
            void refreshAfterIntake(queryClient).finally(() => setSyncingAfterMark(false));
            const message =
                kind === 'skip'
                    ? `${dose.name}: приём пропущен`
                    : ran_out
                        ? wasOut
                            ? `${dose.name}: приём отмечен, по дневнику остаток\u00A00`
                            : `${dose.name}: принято, лекарство закончилось. Обновите остаток`
                        : kind === 'scheduled'
                            ? `${dose.name}: отмечено, дали в ${dose.time}${dose.carried_over ? ' вчера' : ''}`
                            : -minutesUntilDose(dose) > DUE_WINDOW_MINUTES
                                ? `${dose.name}: принято, закрыт приём в ${dose.time}${dose.carried_over ? ' вчера' : ''}`
                                : `${dose.name}: приём отмечен`;
            showUndo({
                duration: INTAKE_UNDO_MS,
                message,
                onUndo: async () => {
                    await medicationsService.deleteIntake(id);
                    await refreshAfterIntake(queryClient);
                },
            });
        },
        onError: (err: unknown, { kind }) => {
            if (err instanceof IntakeDeclined) return;
            showToast.failure(getApiErrorMessage(err, kind === 'skip' ? 'Не удалось пропустить приём' : 'Не удалось отметить приём'));
        }
    });

    const quickGiveMutation = useMutation({
        onMutate: () => { lastOwnMark.current = Date.now(); },
        mutationFn: (med: Medication) => {
            const now = new Date();
            const nowDate = formatDate(now);
            const nowTime = formatTime(now);
            const slotTime = med.open_slots_today?.[0];
            return logIntakeAsking(
                med._id,
                med.name,
                { date: nowDate, time: nowTime, ...(slotTime ? { slot_date: nowDate, slot_time: slotTime } : {}) },
                selectedPetName ?? undefined,
                owner,
            );
        },
        onSuccess: ({ id, ran_out, queued }, med) => {
            if (queued) {
                showToast.info('Нет связи. Отметка сохранена на телефоне и отправится сама');
                return;
            }
            void refreshAfterIntake(queryClient);
            const wasOut = Boolean(med.inventory_enabled && (med.inventory_current ?? 0) <= 0);
            showUndo({
                duration: INTAKE_UNDO_MS,
                message: ran_out
                    ? wasOut
                        ? `${med.name}: приём отмечен, по дневнику остаток\u00A00`
                        : `${med.name}: принято, лекарство закончилось. Обновите остаток`
                    : `${med.name}: приём отмечен`,
                onUndo: async () => {
                    await medicationsService.deleteIntake(id);
                    await refreshAfterIntake(queryClient);
                },
            });
        },
        onError: (err: unknown) => {
            if (err instanceof IntakeDeclined) return;
            showToast.failure(getApiErrorMessage(err, 'Не удалось отметить приём'));
        },
    });

    // The dose on the card was marked by someone else while it was open: it goes away, and the person is told who and
    // when, instead of watching a card vanish. (A dose marked from this phone says so itself, in its own bar.)
    const shown = useRef<UpcomingDose | null>(null);
    const lastOwnMark = useRef(0);
    const { username } = useAuth();
    useEffect(() => {
        const was = shown.current;
        const stillThere = upcoming.some((d) => d.medication_id === was?.medication_id && d.date === was?.date && d.time === was?.time);
        const next = upcoming.filter((d) => d.date === formatDate(new Date()) || d.carried_over)[0] ?? null;
        if (was && !stillThere && Date.now() - lastOwnMark.current > 20_000 && selectedPetId) {
            void queryClient.fetchQuery({ ...medicationsListQuery(selectedPetId), staleTime: 0 }).then((meds) => {
                const med = meds.find((m) => m._id === was.medication_id);
                if (med?.last_taken_by && med.last_taken_by !== username && med.last_taken_at) {
                    showToast.info(`${was.name}: приём в ${toDeviceClock(med.last_taken_at, med.last_taken_tz).slice(11, 16)} уже отмечен (${memberDisplayName(med.last_taken_by, memberNames)})`);
                }
            }).catch(() => undefined);
        }
        shown.current = next;
    }, [upcoming, queryClient, selectedPetId, username, memberNames]);

    // Active courses: always visible when the pet has any, even if today's scheduled doses are already marked.
    const courses = useQuery({ ...medicationsListQuery(selectedPetId ?? ''), enabled: !!selectedPetId });
    const activeCourses = useMemo(() => {
        const rank = (m: Medication): [number, string] => {
            if (m.open_slots_today?.length) return [0, m.open_slots_today[0]];
            if (m.scheduled_today) return [1, ''];
            return [2, m.name.toLowerCase()];
        };
        return (courses.data ?? [])
            .filter((m) => !hiddenMedications.has(m._id) && (m.course_status ? m.course_status === 'active' : m.is_active))
            .sort((a, b) => {
                const [ra, ta] = rank(a);
                const [rb, tb] = rank(b);
                return ra - rb || ta.localeCompare(tb);
            });
    }, [courses.data, hiddenMedications]);

    const today = formatDate(new Date());
    // Today's, and last evening's that nobody marked: a dose forgotten at 23:30 is still there at 00:10.
    const todays = upcoming.filter((dose) => dose.date === today || dose.carried_over);
    if (isLoading || courses.isLoading) return null;

    const busyMedId = quickGiveMutation.isPending ? (quickGiveMutation.variables?._id ?? null) : null;
    if (todays.length === 0) {
        if (activeCourses.length === 0) return null;
        const scheduled = activeCourses.filter((m) => m.scheduled_today);
        const allScheduledDoneToday = scheduled.length > 0 && scheduled.every((m) => (m.open_slots_today?.length ?? 0) === 0);
        return (
            <ActiveMedicationsCard
                title="Препараты"
                meds={activeCourses}
                allDone={allScheduledDoneToday}
                pendingIds={pendingIds}
                busyMedId={busyMedId}
                onOpenList={() => navigate('/medications')}
                onRestock={(id) => navigate(`/medications?restock=${id}`)}
                onQuickGive={(med) => quickGiveMutation.mutate(med)}
            />
        );
    }

    // The next of today's doses: an overdue one first (the list is in time order).
    const nextDose = todays[0];
    const nextCourse = activeCourses.find((m) => m._id === nextDose.medication_id);
    const nextDoseOut = Boolean(nextCourse?.inventory_enabled && (nextCourse.inventory_current ?? 0) <= 0);
    const nextDoseText = nextCourse?.default_dose
        ? `${formatAmount(nextCourse.default_dose)}${nextCourse.dose_unit ? `\u00A0${nextCourse.dose_unit}` : ''}`
        : nextCourse?.dosage?.trim() || '';
    const sameTimeAsNext = todays.filter((d) => d !== nextDose && d.date === nextDose.date && d.time === nextDose.time).length;
    const minutesUntil = minutesUntilDose(nextDose);
    const slotReached = nextDose.is_overdue || minutesUntil <= 0;
    const due = nextDose.is_overdue || minutesUntil <= DUE_WINDOW_MINUTES;
    const headline = nextDoseOut
        ? 'Приём по расписанию'
        : slotReached
            ? 'Пора дать лекарство'
            : due
                ? 'Скоро приём'
                : 'Следующий приём';
    const urgentHeadline = slotReached && !nextDoseOut;
    const busy = intakeMutation.isPending || syncingAfterMark;
    const pendingKind = intakeMutation.isPending ? intakeMutation.variables?.kind : undefined;
    const otherActive = activeCourses.filter((m) => m._id !== nextDose.medication_id);
    const handleMarkDose = async (dose: UpcomingDose, kind: IntakeKind) => {
        if (kind !== 'skip' && nextDoseOut) {
            const timeText = kind === 'scheduled' ? dose.time : formatTime(new Date());
            const confirmed = await confirmZeroStockIntake({
                petName: selectedPetName,
                medName: dose.name,
                doseText: nextDoseText || undefined,
                timeText,
                unit: nextCourse?.dose_unit,
            });
            if (!confirmed) return;
        }
        intakeMutation.mutate({ dose, kind, wasOut: nextDoseOut });
    };

    return (
        <div className="card-soft" style={{ padding: otherActive.length > 0 ? 'var(--spacing-xs) var(--spacing-md) 0' : 'var(--spacing-xs) var(--spacing-md) var(--spacing-2xs)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--spacing-md)' }}>
                    <div style={{ display: 'flex', gap: 'var(--spacing-md)', minWidth: 0, flex: 1 }}>
                        <div
                            aria-hidden
                            style={{
                                width: 36,
                                height: 36,
                                borderRadius: 'var(--radius-md)',
                                background: 'var(--app-accent-soft)',
                                color: 'var(--app-accent-deep)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                            }}
                        >
                            <Pill size={18} strokeWidth={2} style={{ display: 'block' }} />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 'var(--text-sm)', color: urgentHeadline ? 'var(--app-accent-deep)' : 'var(--app-text-secondary)', fontWeight: urgentHeadline ? 600 : 500 }}>
                                {headline},{' '}
                                {nextDose.carried_over
                                    ? `вчера в ${nextDose.time}`
                                    : slotReached ? `в ${nextDose.time}` : `сегодня в ${nextDose.time}`}
                                {nextDoseText ? `, ${nextDoseText}` : ''}
                            </div>
                            {nextCourse ? (
                                <button
                                    type="button"
                                    onClick={() => setDetailMed(nextCourse)}
                                    aria-label={`Подробнее о лекарстве ${nextDose.name}`}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 'var(--spacing-xs)',
                                        width: '100%',
                                        minHeight: 'var(--touch-min)',
                                        padding: '2px 0',
                                        margin: '-2px 0',
                                        background: 'none',
                                        border: 'none',
                                        textAlign: 'left',
                                        cursor: 'pointer',
                                        font: 'inherit',
                                    }}
                                >
                                    <h2
                                        className="clamp-2"
                                        style={{
                                            margin: 0,
                                            flex: 1,
                                            minWidth: 0,
                                            fontSize: 'var(--text-lg)',
                                            fontWeight: 700,
                                            color: 'var(--app-text-primary)',
                                            overflowWrap: 'anywhere',
                                        }}
                                    >
                                        {nextDose.name}
                                    </h2>
                                    <span
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '2px',
                                            flexShrink: 0,
                                            fontSize: 'var(--text-sm)',
                                            fontWeight: 600,
                                            color: 'var(--app-accent-deep)',
                                            whiteSpace: 'nowrap',
                                        }}
                                    >
                                        О курсе
                                        <ChevronRight size={16} strokeWidth={2.2} aria-hidden />
                                    </span>
                                </button>
                            ) : (
                                <h2
                                    className="clamp-2"
                                    style={{
                                        margin: '2px 0 0',
                                        fontSize: 'var(--text-lg)',
                                        fontWeight: 700,
                                        color: 'var(--app-text-primary)',
                                        overflowWrap: 'anywhere',
                                    }}
                                >
                                    {nextDose.name}
                                </h2>
                            )}
                            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--app-text-secondary)', marginTop: '2px' }}>
                                {formatLastDoseStatus(nextCourse, username, due, getSelectedPet?.member_names)}
                                {todays.length > 1 && sameTimeAsNext === 0 ? `, осталось приёмов: ${todays.length}` : ''}
                            </div>
                            {todays.length > 1 && sameTimeAsNext > 0 && (
                                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--app-text-secondary)', marginTop: 'var(--spacing-2xs)' }}>
                                    {`Ещё ${sameTimeAsNext} ${sameTimeAsNext === 1 ? 'лекарство' : 'лекарства'} в это же время, всего сегодня осталось ${todays.length}`}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {nextDose.inventory_warning && (
                    <div style={{
                        marginTop: 'var(--spacing-2xs)',
                        padding: 0,
                        background: 'transparent',
                        color: 'var(--app-text-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 'var(--spacing-xs)',
                        fontSize: 'var(--text-sm)',
                    }}>
                        <TriangleAlert size={15} strokeWidth={2} style={{ display: 'block', flexShrink: 0, color: 'var(--app-warning-text)' }} />
                        <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
                            {nextDoseOut ? (
                                <div style={{ fontWeight: 600, color: 'var(--app-warning-text)' }}>
                                    {nextCourse?.dose_unit ? `По дневнику осталось 0\u00A0${nextCourse.dose_unit}` : 'По дневнику осталось\u00A00'}
                                </div>
                            ) : (
                                <span>Заканчивается, пора купить</span>
                            )}
                        </div>
                        <button
                            type="button"
                            className="touch-target"
                            onClick={() => navigate(`/medications?restock=${nextDose.medication_id}`)}
                            style={{ border: 'none', background: 'transparent', color: 'var(--app-accent-deep)', font: 'inherit', fontWeight: 600, textDecoration: 'underline', padding: 0, whiteSpace: 'nowrap', flexShrink: 0, minHeight: 'var(--touch-min)' }}
                        >
                            Обновить остаток
                        </button>
                    </div>
                )}

                <div style={{ marginTop: 'var(--spacing-sm)', display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)' }}>
                    <MdButton
                        block
                        variant={urgentHeadline ? 'filled' : 'tonal'}
                        size="normal"
                        onClick={() => void handleMarkDose(nextDose, 'now')}
                        loading={pendingKind === 'now'}
                        disabled={busy}
                    >
                        {nextDoseText ? `Отметить приём сейчас (${nextDoseText})` : 'Отметить приём сейчас'}
                    </MdButton>
                    <div className="dose-card__links">
                        {minutesUntil < 0 && !nextDoseOut && (
                            <button
                                type="button"
                                className="dose-card__link touch-target"
                                onClick={() => void handleMarkDose(nextDose, 'scheduled')}
                                disabled={busy}
                            >
                                {pendingKind === 'scheduled' ? 'Отмечаем…' : `Дали вовремя, в ${nextDose.time}${nextDose.carried_over ? ' вчера' : ''}`}
                            </button>
                        )}
                        <button
                            type="button"
                            className="dose-card__link touch-target"
                            onClick={() => navigate(`/medications?log=${nextDose.medication_id}`)}
                            disabled={busy}
                        >
                            Другое время или доза
                        </button>
                        {due && (
                            <button
                                type="button"
                                className="dose-card__link dose-card__link--muted touch-target"
                                onClick={() => intakeMutation.mutate({ dose: nextDose, kind: 'skip' })}
                                disabled={busy}
                            >
                                {pendingKind === 'skip' ? 'Пропускаем…' : 'Пропустить приём'}
                            </button>
                        )}
                    </div>
                </div>
            {otherActive.length > 0 && (
                <button
                    type="button"
                    className="feed-meds__compact-row tap-feedback"
                    onClick={() => navigate('/medications')}
                >
                    <span className="feed-meds__compact-text">
                        {otherActive.length === 1
                            ? formatOtherMedToday(otherActive[0], username, getSelectedPet?.member_names)
                            : `Ещё лекарства: ${otherActive.map((m) => m.name).join(', ')}`}
                    </span>
                    <span className="feed-meds__compact-all">
                        {`Все лекарства (${activeCourses.length})`}
                        <ChevronRight size={15} strokeWidth={2.2} aria-hidden />
                    </span>
                </button>
            )}
            <MedicationDetailSheet
                medication={detailMed}
                pet={getSelectedPet}
                currentUsername={username}
                onClose={() => setDetailMed(null)}
            />
        </div>
    );
}
