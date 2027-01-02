import { useNavigate } from 'react-router-dom';
import { MdBottomSheet, MdButton } from './md';
import { formatScheduleDays } from '../utils/medicationSchedule';
import { formatAmount, stockSummary, strengthIncludedInName } from '../utils/stock';
import { toDeviceClock } from '../utils/timezone';
import { memberDisplayName } from '../utils/memberDisplay';
import type { Medication } from '../services/medications.service';
import type { Pet } from '../services/pets.service';

const ruDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('ru-RU');

function coursePeriod(med: Medication): string | null {
  if (med.started_on && med.ended_on) return `С ${ruDate(med.started_on)} по ${ruDate(med.ended_on)} включительно`;
  if (med.ended_on) return `До ${ruDate(med.ended_on)} включительно`;
  if (med.started_on && med.course_status !== 'planned') return `С ${ruDate(med.started_on)}`;
  return null;
}

function formatLastIntake(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const datePart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const timeStr = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (datePart.getTime() === today.getTime()) return `Сегодня в ${timeStr}`;
  if (datePart.getTime() === yesterday.getTime()) return `Вчера в ${timeStr}`;
  return `${date.toLocaleDateString('ru-RU')} в ${timeStr}`;
}

function isAsNeeded(med: { as_needed?: boolean; schedule: { times: string[] } }): boolean {
  return med.as_needed ?? med.schedule.times.length === 0;
}

export function MedicationDetailSheet({
  medication,
  pet,
  currentUsername,
  onClose,
}: {
  medication: Medication | null;
  pet: Pet | null | undefined;
  currentUsername: string | null | undefined;
  onClose: () => void;
}) {
  const navigate = useNavigate();

  return (
    <MdBottomSheet
      visible={Boolean(medication)}
      onClose={onClose}
      maxHeight="85vh"
      label={medication?.name ?? 'О лекарстве'}
    >
      {medication && (() => {
        const stock = stockSummary(medication);
        const period = coursePeriod(medication);
        const isSharedPet = (pet?.shared_with?.length ?? 0) > 0 || pet?.current_user_is_owner === false;
        const whoMarked =
          medication.last_taken_by === currentUsername && isSharedPet
            ? ' (вы)'
            : medication.last_taken_by && medication.last_taken_by !== currentUsername
              ? ` (${memberDisplayName(medication.last_taken_by, pet?.member_names)})`
              : '';
        return (
          <>
            <h2 className="md-sheet__title">{medication.name}</h2>
            <p className="md-sheet__subtitle">Просмотр назначения. Чтобы поменять дозу или расписание, нажмите «Изменить курс»</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)', fontSize: 'var(--text-sm)', color: 'var(--app-text-primary)', marginBottom: 'var(--spacing-lg)' }}>
              <div>
                <span style={{ color: 'var(--app-text-secondary)' }}>Доза: </span>
                {`${medication.strength && !strengthIncludedInName(medication.name, medication.strength) ? `${medication.strength}, ` : ''}по ${formatAmount(medication.default_dose || 1)}\u00A0${medication.dose_unit || 'шт.'}`}
              </div>
              <div>
                <span style={{ color: 'var(--app-text-secondary)' }}>Расписание: </span>
                {isAsNeeded(medication)
                  ? 'По необходимости'
                  : `${formatScheduleDays(medication.schedule.days)}${medication.schedule.times.length > 0 ? ` в ${medication.schedule.times.join(', ')}` : ''}`}
              </div>
              {medication.purpose && (
                <div>
                  <span style={{ color: 'var(--app-text-secondary)' }}>От чего: </span>
                  {medication.purpose}
                </div>
              )}
              {medication.prescribed_by && (
                <div>
                  <span style={{ color: 'var(--app-text-secondary)' }}>Назначил: </span>
                  {medication.prescribed_by}
                </div>
              )}
              {period && (
                <div>
                  <span style={{ color: 'var(--app-text-secondary)' }}>Срок курса: </span>
                  {period}
                </div>
              )}
              {medication.comment && (
                <div>
                  <span style={{ color: 'var(--app-text-secondary)' }}>Заметка: </span>
                  {medication.comment}
                </div>
              )}
              {stock && (
                <div>
                  <span style={{ color: 'var(--app-text-secondary)' }}>Остаток по дневнику: </span>
                  {`${formatAmount(Math.max(0, medication.inventory_current ?? 0))}\u00A0${medication.dose_unit || 'доз'}`}
                </div>
              )}
              {medication.last_taken_at && (
                <div>
                  <span style={{ color: 'var(--app-text-secondary)' }}>Последний приём: </span>
                  {formatLastIntake(toDeviceClock(medication.last_taken_at, medication.last_taken_tz).replace(' ', 'T'))}
                  {whoMarked}
                </div>
              )}
              {medication.username && medication.username !== currentUsername && (
                <div>
                  <span style={{ color: 'var(--app-text-secondary)' }}>Кто добавил курс: </span>
                  {memberDisplayName(medication.username, pet?.member_names)}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)' }}>
              <MdButton block variant="tonal" size="large" onClick={onClose}>
                Закрыть
              </MdButton>
              <MdButton
                block
                variant="outlined"
                size="large"
                onClick={() => {
                  const id = medication._id;
                  onClose();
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
  );
}
