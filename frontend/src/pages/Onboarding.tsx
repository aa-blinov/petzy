import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { drawableImage } from '../utils/drawableImage';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { MdButton, MdDatePicker, MdInput, MdPicker, mdConfirm } from '../components/md';
import {
  Bell,
  Bird,
  Cake,
  Camera,
  Cat,
  ChevronLeft,
  Dog,
  FileHeart,
  FileText,
  Fish,
  PawPrint,
  Pill,
  Scale,
  Share,
  SquarePlus,
  Users,
  Utensils,
  type LucideIcon,
} from 'lucide-react';

import { usePet } from '../hooks/usePet';
import { useSession } from '../hooks/useSession';
import { petsService, type Pet } from '../services/pets.service';
import { getPushSubscriptionState, isPushSupported, needsHomeScreenForPush, subscribeToPush } from '../utils/pushNotifications';
import { computePetAge, MONTHS_GENITIVE } from '../utils/relativeTime';
import { dismissOnboarding, resumeIndex } from '../utils/onboarding';
import { goBack } from '../utils/navigation';
import { getApiErrorMessage } from '../utils/apiError';
import { newFormKey } from '../utils/idempotency';
import { hapticFeedback } from '../utils/haptic';
import { showToast } from '../utils/toast';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { LoadError } from '../components/LoadError';
import { PhotoCropModal } from '../components/PhotoCropModal';
import { MORE_SPECIES, TILE_SPECIES, defaultTilesFor, getSpecies, type SpeciesKey } from '../utils/species';
import './Onboarding.css';

type StepId = 'welcome' | 'diary' | 'family' | 'species' | 'name' | 'notify' | 'install' | 'done';

/** Three slides, no more: the app is shown in the time it takes to read the strongest line of each. */
const INTRO_STEPS: StepId[] = ['welcome', 'diary', 'family'];
/** The steps a reload may come back to. After the name the pet exists, and the steps that follow are not asked again. */
const RESUMABLE_STEPS: StepId[] = [...INTRO_STEPS, 'species', 'name'];
const STEP_KEY = 'petzy:onboardingStep';


const MONTHS_NOMINATIVE = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

const speciesGradient = (key: SpeciesKey | null) => getSpecies(key).gradient;

const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const floatDelay = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties;

/** What the name step was given, kept across a reload so the typed name is not typed twice. */
function readStepDraft(): { name: string; birthDate: string; species: SpeciesKey | null } {
  try {
    const saved = JSON.parse(sessionStorage.getItem('petzy:onboardingName') ?? '{}');
    return {
      name: typeof saved.name === 'string' ? saved.name : '',
      birthDate: typeof saved.birthDate === 'string' ? saved.birthDate : '',
      species: typeof saved.species === 'string' ? (saved.species as SpeciesKey) : null,
    };
  } catch {
    return { name: '', birthDate: '', species: null };
  }
}

/** Waits for the pet roster before deciding which flow this is: a user who
 *  already has pets only gets the intro slides (a replay), a brand-new one
 *  goes on to add their first pet. Decided once, up front — the roster
 *  changes mid-flow the moment that first pet is created. A roster that did
 *  not load is not «no pets»: the first-pet flow waits until it has. */
export function Onboarding() {
  const { pets, isFetched, isError, refetchPets } = usePet();
  const [searchParams] = useSearchParams();
  if (isError) {
    return (
      <div className="page-container">
        <div className="max-width-container">
          <LoadError what="питомцев" onRetry={refetchPets} />
        </div>
      </div>
    );
  }
  if (!isFetched) return <LoadingSpinner />;
  return <OnboardingFlow initialReplay={searchParams.get('replay') === '1' || pets.length > 0} />;
}

function OnboardingFlow({ initialReplay }: { initialReplay: boolean }) {
  // Frozen on mount: the parent re-renders with pets.length === 1 as soon
  // as the first pet is created, which would otherwise flip this into a
  // replay mid-flow and yank the user back to the intro slides.
  const [replay] = useState(initialReplay);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectPet } = usePet();
  const { username } = useSession();

  // 'install': Safari on iPhone, where push only works once Petzy is on
  // the Home Screen; the step says how instead of silently skipping.
  const [pushState, setPushState] = useState<'unknown' | 'offerable' | 'install' | 'skip'>(
    () => (isPushSupported() ? 'unknown' : needsHomeScreenForPush() ? 'install' : 'skip'),
  );
  useEffect(() => {
    if (pushState !== 'unknown') return;
    let cancelled = false;
    getPushSubscriptionState()
      .then((s) => { if (!cancelled) setPushState(s === 'off' ? 'offerable' : 'skip'); })
      .catch(() => { if (!cancelled) setPushState('skip'); });
    return () => { cancelled = true; };
  }, [pushState]);

  const steps: StepId[] = replay
    ? INTRO_STEPS
    : [
        ...INTRO_STEPS,
        'species',
        'name',
        ...(pushState === 'offerable' ? (['notify'] as StepId[]) : pushState === 'install' ? (['install'] as StepId[]) : []),
        'done',
      ];

  // A reload goes back to the step the person was on (a slide, the species or the name), not to the first slide.
  const [index, setIndex] = useState(() => {
    if (replay) return 0;
    try {
      return resumeIndex(steps, sessionStorage.getItem(STEP_KEY), RESUMABLE_STEPS);
    } catch {
      return 0;
    }
  });
  const step = steps[Math.min(index, steps.length - 1)];
  useEffect(() => {
    if (replay) return;
    try {
      if (index > 0 && RESUMABLE_STEPS.includes(step)) sessionStorage.setItem(STEP_KEY, step);
      else sessionStorage.removeItem(STEP_KEY);
    } catch {
      /* the step is not remembered: back to the first slide on a reload */
    }
  }, [index, step, replay]);

  const [species, setSpecies] = useState<SpeciesKey | null>(() => readStepDraft().species);
  const [morePickerVisible, setMorePickerVisible] = useState(false);
  // The name step's own answers come back after a reload, as the slide the person was on does.
  // The photo does not: a picked file cannot be written to storage, so it is asked again.
  const [name, setName] = useState(() => readStepDraft().name);
  const [birthDate, setBirthDate] = useState(() => readStepDraft().birthDate);
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<{ src: string; filename: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  // One key per opening of the screen: a retry after a lost answer does not add the pet twice.
  const createKey = useRef(newFormKey());
  const [createdPet, setCreatedPet] = useState<Pet | null>(null);
  const [enablingPush, setEnablingPush] = useState(false);

  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  // The name and the day of birth are kept while they are typed, and forgotten the moment
  // the pet exists: a draft that outlives its purpose puts the next pet's name in the field.
  useEffect(() => {
    if (!name && !birthDate && !species) return;
    try {
      sessionStorage.setItem('petzy:onboardingName', JSON.stringify({ name, birthDate, species }));
    } catch {
      /* the draft is not remembered: the name is asked again */
    }
  }, [name, birthDate, species]);
  const forgetStepDraft = () => {
    try {
      sessionStorage.removeItem('petzy:onboardingName');
    } catch {
      /* nothing stored to forget */
    }
  };

  const go = (target: number) => {
    const clamped = Math.max(0, Math.min(target, steps.length - 1));
    if (clamped === index) return;
    setIndex(clamped);
    hapticFeedback('light');
  };
  const next = () => go(index + 1);
  const back = () => go(index - 1);
  const finishIntro = () => {
    if (!replay) {
      go(steps.indexOf('species'));
      return;
    }
    // Replays are opened from Settings; a direct link has nowhere to go
    // back to, so land on the dashboard instead of leaving the app.
    goBack(navigate, '/');
  };

  const isIntro = INTRO_STEPS.includes(step);
  // Once the pet exists there is no going back: every step before the one the pet was created on ends in
  // «Добавить питомца», and the person lands on the name step again and creates a second pet. This used to
  // be blocked on the notifications step only, so «Назад» on the iPhone step did exactly that.
  const canGoBack = index > 0 && step !== 'done' && !createdPet;

  // Horizontal swipe between intro slides, like every carousel onboarding.
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || !isIntro) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
    if (dx < 0) {
      if (step === INTRO_STEPS[INTRO_STEPS.length - 1]) finishIntro();
      else next();
    } else {
      back();
    }
  };

  const pickSpecies = (key: SpeciesKey) => {
    setSpecies(key);
    hapticFeedback('medium');
    window.setTimeout(() => go(steps.indexOf('name')), 260);
  };

  const onPhotoChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    drawableImage(file, () => showToast.info('Готовим фото'))
      .then((picture) => setCropTarget({ src: URL.createObjectURL(picture), filename: file.name }))
      .catch(() => showToast.failure('Не удалось открыть фото. Попробуйте другой снимок'));
  };

  const createPet = async () => {
    const trimmed = name.trim();
    // Enter on an empty field used to do nothing at all, which reads as a key that is broken.
    // The same words the pet's own form uses under its name field.
    if (!trimmed) {
      showToast.info('Введите имя питомца');
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const pet = await petsService.createPet({
        name: trimmed,
        species: species ?? undefined,
        birth_date: birthDate || undefined,
        photo_file: photoFile ?? undefined,
        // Only the events that make sense for this species start on.
        tiles_settings: defaultTilesFor(species),
      }, createKey.current);
      createKey.current = newFormKey();
      await queryClient.invalidateQueries({ queryKey: ['pets'] });
      selectPet(pet);
      setName('');
      setBirthDate('');
      forgetStepDraft();
      setCreatedPet(pet);
      hapticFeedback('medium');
      next();
    } catch (err) {
      showToast.failure(getApiErrorMessage(err, 'Не удалось добавить питомца'));
    } finally {
      setSaving(false);
    }
  };

  const enablePush = async () => {
    setEnablingPush(true);
    try {
      await subscribeToPush();
      showToast.success('Напоминания включены');
      next();
    } catch (err) {
      showToast.failure(getApiErrorMessage(err, 'Не удалось включить напоминания'));
    } finally {
      setEnablingPush(false);
    }
  };

  const waitForShare = async () => {
    const confirmed = await mdConfirm({
      title: 'С вами поделятся питомцем?',
      'aria-label': 'С вами поделятся питомцем?',
      content: (
        <div style={{ textAlign: 'center', lineHeight: 1.5 }}>
          Попросите владельца открыть питомца и нажать «Поделиться» на карточке питомца
          Ваш логин: <strong>{username}</strong>. Питомец появится у вас сам
        </div>
      ),
      confirmText: 'Понятно',
      cancelText: 'Добавлю своего',
    });
    if (!confirmed) return;
    dismissOnboarding(username, 'share');
    navigate('/', { replace: true });
  };

  const browseFirst = () => {
    dismissOnboarding(username, 'browse');
    navigate('/', { replace: true });
  };

  const speciesMeta = getSpecies(species);
  const SpeciesIcon = speciesMeta.icon;
  const displayName = (createdPet?.name ?? name.trim()) || 'Питомец';
  const avatarPhoto = createdPet?.photo_url ?? photoPreview;

  // ── Per-step content ───────────────────────────────────────────────
  let art: ReactNode = null;
  let title: ReactNode = '';
  let lead: ReactNode = '';
  let body: ReactNode = null;
  let cta: ReactNode = null;
  let secondary: ReactNode = null;

  const ctaButton = (label: string, onClick: () => void, opts: { loading?: boolean; disabled?: boolean } = {}) => (
    <MdButton
      block
      size="large"
      className="onb__cta"
      onClick={onClick}
      loading={opts.loading}
      disabled={opts.disabled || opts.loading}
    >
      {label}
    </MdButton>
  );

  switch (step) {
    case 'welcome':
      art = <WelcomeArt />;
      title = 'Дневник здоровья питомца';
      lead = 'Кормления, вес, лекарства и медкарта в одном месте';
      cta = ctaButton('Далее', next);
      break;
    case 'diary':
      art = <DiaryArt />;
      title = 'Вся жизнь питомца в одной ленте';
      lead = 'Кормление, вес и уход записываются в пару касаний, а лекарство отмечается одним нажатием «Отметить приём». Напомним о лекарствах и прививках';
      cta = ctaButton('Далее', next);
      break;
    case 'family':
      art = <FamilyArt />;
      title = 'Медкарта для врача и семья рядом';
      lead = 'Медкарта собирается сама из записей: покажите её на приёме или отдайте PDF. Близкие тоже видят записи';
      cta = ctaButton(replay ? 'Понятно' : 'Добавить питомца', finishIntro);
      break;
    case 'species':
      title = 'Кто живёт у вас?';
      lead = 'Начнём знакомство. Остальное можно заполнить позже';
      body = (
        <div className="onb__species-grid" role="group" aria-label="Вид питомца">
          {TILE_SPECIES.map((key, i) => {
            const s = getSpecies(key);
            const Icon = s.icon;
            return (
              <button
                key={key}
                type="button"
                className="onb__species tap-feedback"
                style={floatDelay(80 + i * 60)}
                aria-pressed={species === key}
                onClick={() => pickSpecies(key)}
              >
                <span className="onb__species-icon" style={{ background: s.gradient }}>
                  <Icon size={30} strokeWidth={2} />
                </span>
                {s.label}
              </button>
            );
          })}
          {(() => {
            // Picked from the list: the button names it instead.
            const picked = species && !TILE_SPECIES.includes(species) ? getSpecies(species) : null;
            const Icon = picked?.icon ?? PawPrint;
            return (
              <button
                type="button"
                className="onb__species onb__species--more tap-feedback"
                style={floatDelay(80 + TILE_SPECIES.length * 60)}
                aria-pressed={!!picked}
                aria-haspopup="dialog"
                onClick={() => setMorePickerVisible(true)}
              >
                <span className="onb__species-icon" style={{ background: speciesGradient(picked?.key ?? 'other') }}>
                  <Icon size={30} strokeWidth={2} />
                </span>
                <span>{picked ? picked.label : 'Другой'}</span>
              </button>
            );
          })()}
          <MdPicker
            columns={[MORE_SPECIES]}
            visible={morePickerVisible}
            value={species && !TILE_SPECIES.includes(species) ? [species] : []}
            onClose={() => setMorePickerVisible(false)}
            onConfirm={(val) => {
              setMorePickerVisible(false);
              if (val[0]) pickSpecies(val[0] as SpeciesKey);
            }}
            title="Кто у вас?"
            cancelText="Отмена"
            confirmText="Готово"
          />
        </div>
      );
      // Looking around first is a way out too: the feed then says it is empty and offers to add a pet, so nothing is
      // stuck behind the pet's form. Without it the only exit was the claim that a pet is coming, which is not true of
      // someone who just wants to look.
      secondary = (
        <>
          <button type="button" className="onb__secondary tap-feedback" onClick={waitForShare}>
            Со мной поделятся питомцем
          </button>
          <button type="button" className="onb__secondary tap-feedback" onClick={browseFirst}>
            Посмотреть сначала
          </button>
        </>
      );
      break;
    case 'name': {
      const age = birthDate ? computePetAge(birthDate) : '';
      const [y, m, d] = birthDate.split('-').map(Number);
      art = (
        <button
          type="button"
          className="onb__avatar-btn onb-float tap-feedback"
          style={{ background: speciesGradient(species) }}
          onClick={() => fileInputRef.current?.click()}
          aria-label={photoPreview ? 'Сменить фото' : 'Добавить фото'}
        >
          {photoPreview ? <img src={photoPreview} alt="" /> : <SpeciesIcon size={56} strokeWidth={1.75} />}
          <span className="onb__avatar-badge" aria-hidden>
            <Camera size={18} strokeWidth={2.2} />
          </span>
        </button>
      );
      title = speciesMeta.question;
      lead = 'Добавьте фото: так питомца легче узнать в ленте';
      body = (
        <>
          <MdInput
            className="onb__name-input"
            value={name}
            onChange={setName}
            placeholder="Имя"
            maxLength={100}
            autoFocus
            enterKeyHint="done"
            onEnterPress={createPet}
            aria-label="Имя питомца"
          />
          <button
            type="button"
            className="onb__chip tap-feedback"
            data-filled={!!birthDate}
            onClick={() => setDatePickerVisible(true)}
          >
            <Cake size={16} strokeWidth={2} />
            {birthDate ? `${d} ${MONTHS_GENITIVE[m - 1]} ${y}${age ? `, ${age}` : ''}` : 'Добавить день рождения'}
          </button>
          <MdDatePicker
            visible={datePickerVisible}
            onClose={() => setDatePickerVisible(false)}
            // The same 50 years the pet's own form offers, so the two wheels of the same date have one bound.
            min={new Date(new Date().getFullYear() - 50, 0, 1)}
            max={new Date()}
            defaultValue={new Date(new Date().getFullYear() - 1, new Date().getMonth(), new Date().getDate())}
            renderLabel={(type, value) => (type === 'month' ? MONTHS_NOMINATIVE[value - 1] : String(value))}
            onConfirm={(date) => setBirthDate(toIsoDate(date))}
            title="День рождения"
            cancelText="Отмена"
            confirmText="Готово"
          />
          <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={onPhotoChosen} />
        </>
      );
      cta = ctaButton('Добавить питомца', createPet, { loading: saving, disabled: !name.trim() });
      break;
    }
    case 'notify':
      art = (
        <div className="onb-stack">
          <div className="onb-bell onb-float" style={floatDelay(0)}>
            <Bell size={52} strokeWidth={1.75} />
          </div>
          <NotificationMock
            delay={220}
            title="Пора дать лекарство"
            body="Синулокс, 08:00"
          />
        </div>
      );
      title = 'Включить напоминания?';
      lead = 'Напомним о лекарствах, прививках и истекающих документах, сообщим о необычных показателях';
      cta = ctaButton('Включить', enablePush, { loading: enablingPush });
      secondary = (
        <button type="button" className="onb__secondary tap-feedback" onClick={next}>
          Не сейчас
        </button>
      );
      break;
    case 'install':
      art = (
        <div className="onb-stack">
          <div className="onb-bell onb-float" style={floatDelay(0)}>
            <Bell size={52} strokeWidth={1.75} />
          </div>
          <NotificationMock
            delay={220}
            title="Пора дать лекарство"
            body="Синулокс, 08:00"
          />
        </div>
      );
      title = 'Напоминания на iPhone';
      lead = 'Safari присылает напоминания только приложениям с экрана «Домой». Добавьте туда Petzy, и напоминания заработают';
      body = (
        <ol className="onb-howto">
          <li>
            <Share size={20} strokeWidth={2} aria-hidden />
            <span>Нажмите «Поделиться» в панели Safari</span>
          </li>
          <li>
            <SquarePlus size={20} strokeWidth={2} aria-hidden />
            <span>Выберите «На экран „Домой“» и откройте Petzy оттуда</span>
          </li>
        </ol>
      );
      cta = ctaButton('Понятно', next);
      break;
    case 'done':
      art = (
        <div className="onb-done">
          {[0, 600, 1200].map((delay) => (
            <span key={delay} className="onb-done__ring" style={floatDelay(delay)} />
          ))}
          <Confetti />
          <div className="onb-done__avatar" style={{ background: speciesGradient(species) }}>
            {avatarPhoto ? <img src={avatarPhoto} alt="" /> : <SpeciesIcon size={60} strokeWidth={1.75} />}
          </div>
        </div>
      );
      title = `${displayName} теперь в Petzy`;
      lead = 'Начните с первой записи, например сегодняшнего кормления, а породу и оформление укажите позже';
      // Straight into the first real record: the feed underneath, so
      // saving the form lands there rather than back in onboarding.
      cta = ctaButton('Записать кормление', () => {
        navigate('/', { replace: true });
        navigate('/form/feeding');
      });
      secondary = (
        <>
          <button
            type="button"
            className="onb__secondary tap-feedback"
            onClick={() => {
              navigate('/', { replace: true });
              navigate('/medications/new');
            }}
          >
            Добавить лекарство
          </button>
          {createdPet && (
            <button
              type="button"
              className="onb__secondary tap-feedback"
              onClick={() => {
                navigate('/', { replace: true });
                navigate(`/pets/${createdPet._id}/edit`);
              }}
            >
              Указать породу и пол
            </button>
          )}
          <button
            type="button"
            className="onb__secondary tap-feedback"
            onClick={() => {
              navigate('/', { replace: true });
              navigate('/pet-look');
            }}
          >
            Настроить оформление
          </button>
          <button type="button" className="onb__secondary tap-feedback" onClick={() => navigate('/', { replace: true })}>
            Открыть ленту
          </button>
        </>
      );
      break;
  }

  // The bar counts the steps up to the name, and no further: what follows the pet's creation (reminders, the iPhone hint)
  // is an epilogue that may or may not exist, and a bar that grows a segment once the push check answers lies about its length.
  const progressSteps = steps.filter((s) => RESUMABLE_STEPS.includes(s));

  return (
    <div className="onb" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="onb__glow" aria-hidden />

      {step !== 'done' && (
        <div className="onb__top">
          {canGoBack ? (
            <button type="button" className="onb__icon-btn tap-feedback" onClick={back} aria-label="Назад">
              <ChevronLeft size={24} strokeWidth={2.2} />
            </button>
          ) : (
            <span />
          )}
          <div
            className="onb__progress"
            role="progressbar"
            aria-label="Знакомство с Petzy"
            aria-valuetext={`Шаг ${Math.min(index + 1, progressSteps.length)} из ${progressSteps.length}`}
            aria-valuemin={1}
            aria-valuemax={progressSteps.length}
            aria-valuenow={Math.min(index + 1, progressSteps.length)}
          >
            {progressSteps.map((s, i) => (
              <div
                key={s}
                className="onb__progress-seg"
                data-state={i < index ? 'done' : i === index ? 'current' : 'todo'}
              >
                <span />
              </div>
            ))}
          </div>
          {isIntro ? (
            <button type="button" className="onb__text-btn tap-feedback touch-target" onClick={finishIntro}>
              {replay ? 'Закрыть' : 'Пропустить'}
            </button>
          ) : (
            <span />
          )}
        </div>
      )}

      <div className="onb__stage" key={step}>
        {art && <div className="onb__art">{art}</div>}
        <div className="onb__copy">
          <h1 className="onb__title">{title}</h1>
          <p className="onb__lead">{lead}</p>
        </div>
        {body}
      </div>

      <div className="onb__actions">
        {cta}
        {secondary}
      </div>

      {cropTarget && (
        <PhotoCropModal
          imageSrc={cropTarget.src}
          filename={cropTarget.filename}
          onCancel={() => {
            URL.revokeObjectURL(cropTarget.src);
            setCropTarget(null);
          }}
          onCropped={(file) => {
            URL.revokeObjectURL(cropTarget.src);
            setCropTarget(null);
            setPhotoFile(file);
            setPhotoPreview(URL.createObjectURL(file));
          }}
        />
      )}
    </div>
  );
}

// ── Illustrations: small, real-looking slices of the product rather than
// abstract art — the user sees what they're about to get. ──────────────

function WelcomeArt() {
  const bubbles: { icon: LucideIcon; species: SpeciesKey; pos: CSSProperties; small?: boolean; d: number }[] = [
    { icon: Cat, species: 'cat', pos: { top: '6%', left: '8%' }, d: 120 },
    { icon: Dog, species: 'dog', pos: { top: '2%', right: '10%' }, small: true, d: 220 },
    { icon: Bird, species: 'bird', pos: { bottom: '8%', left: '16%' }, small: true, d: 320 },
    { icon: Fish, species: 'fish', pos: { bottom: '4%', right: '6%' }, d: 420 },
  ];
  return (
    <>
      {bubbles.map(({ icon: Icon, species, pos, small, d }) => (
        <span
          key={species}
          className={`onb-bubble onb-float${small ? ' onb-bubble--sm' : ''}`}
          style={{ ...pos, ...floatDelay(d), background: speciesGradient(species) }}
          aria-hidden
        >
          <Icon size={small ? 22 : 28} strokeWidth={2} />
        </span>
      ))}
      <span className="onb-wordmark onb-float" style={floatDelay(0)}>Petzy</span>
    </>
  );
}

function EventCard({
  icon: Icon, tile, title, meta, time, delay,
}: { icon: LucideIcon; tile: string; title: string; meta: string; time: string; delay: number }) {
  return (
    <div className="onb-card onb-float" style={floatDelay(delay)}>
      <span className="onb-card__tile" style={{ background: `var(--tile-${tile})` }}>
        <Icon size={20} strokeWidth={2.2} />
      </span>
      <span className="onb-card__body">
        <span className="onb-card__title">{title}</span>
        <span className="onb-card__meta">{meta}</span>
      </span>
      <span className="onb-card__time">{time}</span>
    </div>
  );
}

function DiaryArt() {
  return (
    <div className="onb-stack" aria-hidden>
      <EventCard icon={Utensils} tile="brown" title="Кормление" meta="280 г корма" time="08:00" delay={0} />
      <EventCard icon={Scale} tile="orange" title="Вес" meta="4,6 кг" time="вчера" delay={140} />
      <EventCard icon={Pill} tile="purple" title="Лекарство" meta="Синулокс, 1 таб" time="08:00" delay={280} />
    </div>
  );
}

function NotificationMock({ title, body, delay, extra }: { title: string; body: string; delay: number; extra?: ReactNode }) {
  return (
    <div className="onb-notif onb-float" style={floatDelay(delay)}>
      <div className="onb-notif__head">
        <img className="onb-notif__app" src="/icon-192.png" alt="" />
        Petzy
        <time>сейчас</time>
      </div>
      <div className="onb-notif__title">{title}</div>
      <div className="onb-notif__body">{body}</div>
      {extra}
    </div>
  );
}

function FamilyArt() {
  return (
    <div className="onb-stack" aria-hidden>
      <div className="onb-card onb-float" style={floatDelay(0)}>
        <span className="onb-card__tile" style={{ background: 'var(--tile-blue)' }}>
          <FileText size={20} strokeWidth={2.2} />
        </span>
        <span className="onb-card__body">
          <span className="onb-card__title">Прививка от бешенства</span>
          <span className="onb-card__meta">Ветклиника «Айболит»</span>
        </span>
        <span className="onb-chip onb-chip--warn">до 16 янв</span>
      </div>
      <div className="onb-card onb-float" style={floatDelay(150)}>
        <span className="onb-card__tile" style={{ background: 'var(--tile-orange)' }}>
          <FileHeart size={20} strokeWidth={2.2} />
        </span>
        <span className="onb-card__body">
          <span className="onb-card__title">Медкарта Рекса</span>
          <span className="onb-card__meta">Собрана из записей</span>
        </span>
        <span className="onb-chip">PDF</span>
      </div>
      <div className="onb-card onb-float" style={floatDelay(300)}>
        <span className="onb-card__tile" style={{ background: 'var(--tile-pink)' }}>
          <Users size={20} strokeWidth={2.2} />
        </span>
        <span className="onb-card__body">
          <span className="onb-card__title">Общий доступ</span>
          <span className="onb-card__meta">Мама и Аня тоже видят записи</span>
        </span>
        <span className="onb-avatars">
          <span style={{ background: 'var(--tile-yellow)' }}>М</span>
          <span style={{ background: 'var(--tile-teal)' }}>А</span>
        </span>
      </div>
    </div>
  );
}

function Confetti() {
  const colors = ['var(--app-accent)', 'var(--tile-yellow)', 'var(--tile-green)', 'var(--tile-pink)', 'var(--tile-blue)', 'var(--species-dog-light)'];
  const pieces = Array.from({ length: 18 }, (_, i) => {
    const angle = (i / 18) * Math.PI * 2;
    const dist = 110 + (i % 3) * 28;
    return {
      '--x': `${Math.round(Math.cos(angle) * dist)}px`,
      '--y': `${Math.round(Math.sin(angle) * dist)}px`,
      '--r': `${(i % 2 ? 1 : -1) * (160 + i * 12)}deg`,
      '--d': `${(i % 4) * 40}ms`,
      '--c': colors[i % colors.length],
    } as CSSProperties;
  });
  return (
    <>
      {pieces.map((style, i) => (
        <span key={i} className="onb-confetti" style={style} aria-hidden />
      ))}
    </>
  );
}
