import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown } from 'lucide-react';
import { ChoiceSheet } from '../components/ChoiceSheetField';
import { MdDialog, MdForm, MdFormItem, MdInput, mdConfirm } from '../components/md';
import { isAxiosError } from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { petsService, type Pet } from '../services/pets.service';
import { usePet } from '../hooks/usePet';
import { NoPetState } from '../components/NoPetState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { LoadError } from '../components/LoadError';
import { PetPhotoFill } from '../components/PetPhotoFill';
import { FrameCropModal } from '../components/FrameCropModal';
import { PetSummaryCard } from '../components/PetSummaryCard';
import { SpinnerButton } from '../components/SpinnerButton';
import { getSpecies } from '../utils/species';
import {
  PET_ACCENTS,
  PET_BRAND_ACCENT,
  PET_BACKDROPS,
  PET_FONTS,
  PET_FRAMES,
  PET_FRAME_GROUPS,
  PET_SCENES,
  PET_TAGLINE_MAX,
  PET_VIBES,
  loadPetFont,
  petBackdropKey,
  petBackdropStyle,
  petFontStyle,
  petFrameStyle,
  petLookOf,
  petAccentHex,
  type PetCrop,
  type PetLook,
} from '../utils/petLook';
import { setPetLookPreview } from '../utils/petLookPreview';
import { rovingKeyDown, rovingTabIndex } from '../utils/roving';
import { getApiErrorMessage } from '../utils/apiError';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { goBack } from '../utils/navigation';
import { showToast } from '../utils/toast';

/** Columns of option tiles: four on a phone, fewer when the text is large, so a label is never cut. */
const OPTION_GRID = 'repeat(auto-fill, minmax(max(5rem, 22%), 1fr))';


const labelStyle: CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 500, color: 'var(--app-text-primary)', margin: '16px 0 8px' };
const optionBase: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '8px',
  minHeight: 'var(--touch-min)',
  padding: '12px 4px 8px',
  borderRadius: 'var(--radius-md)',
  color: 'var(--app-text-primary)',
  fontFamily: 'inherit',
  fontSize: 'var(--text-xs)',
  cursor: 'pointer',
};
const optionState = (on: boolean): CSSProperties => ({
  border: 'none',
  boxShadow: on
    ? 'inset 0 0 0 2px var(--app-accent-deep)'
    : 'inset 0 0 0 1px var(--md-sys-color-outline-variant)',
  background: on
    ? 'var(--app-accent-soft)'
    : 'var(--md-sys-color-surface-container-lowest)',
});

/** «Оформление питомца»: how the pet shows in the feed, for the selected pet. It is how the family sees the pet, so everyone
 *  with access to it sees (and may change) the same. */
export function PetLookSettings() {
  const { getSelectedPet, pets, isFetched, isError, refetchPets } = usePet();
  if (getSelectedPet) return <PetLookFor key={getSelectedPet._id} pet={getSelectedPet} />;
  if (isError) {
    return (
      <div className="page-container">
        <div className="max-width-container safe-area-padding">
          <LoadError what="оформление питомца" onRetry={refetchPets} />
        </div>
      </div>
    );
  }
  if (!isFetched || pets.length > 0) return <LoadingSpinner />;
  return <NoPetState what="Оформление питомца" />;
}

/** A row of round colour buttons: one radio group, `none` first (the pet's own colour, or the brand's). */
function Swatches({ label, value, onChange, noneLabel }: { label: string; value: string; onChange: (key: string) => void; noneLabel: string }) {
  const id = `sw-${label}`;
  return (
    <>
      <div id={id} style={labelStyle}>
        {label}
      </div>
      <div role="radiogroup" aria-labelledby={id} onKeyDown={rovingKeyDown} style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
        {[{ ...PET_BRAND_ACCENT, label: noneLabel }, ...PET_ACCENTS].map((a, i) => {
          const on = value === a.key;
          return (
            <button
              key={a.key || 'none'}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={rovingTabIndex(on, i === 0, true)}
              aria-label={a.label}
              title={a.label}
              className="tap-feedback"
              onClick={() => onChange(a.key)}
              style={{
                width: 'var(--touch-min)',
                height: 'var(--touch-min)',
                borderRadius: '50%',
                border: on ? '2px solid var(--app-text-primary)' : '2px solid transparent',
                outline: on ? '2px solid var(--app-card-background)' : 'none',
                outlineOffset: -4,
                background: a.swatch,
                color: 'var(--app-text-on-dark)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                cursor: 'pointer',
              }}
            >
              {on && <Check size={20} strokeWidth={3} aria-hidden />}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** A grid of backdrops, each drawn as a small sample of itself in the pet's colour. */
function BackdropGrid({
  label,
  items,
  value,
  onChange,
  hex,
  photoUrl,
}: {
  label: string;
  items: readonly { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
  hex: string;
  photoUrl?: string;
}) {
  const id = `bd-${label}`;
  return (
    <>
      <div id={id} style={labelStyle}>
        {label}
      </div>
      <div role="radiogroup" aria-labelledby={id} onKeyDown={rovingKeyDown} style={{ display: 'grid', gridTemplateColumns: OPTION_GRID, gap: '8px' }}>
        {items.map((b, i) => {
          const on = value === b.key;
          return (
            <button key={b.key} type="button" role="radio" aria-checked={on} tabIndex={rovingTabIndex(on, i === 0, items.some((x) => x.key === value))} className="tap-feedback" onClick={() => onChange(b.key)} style={{ ...optionBase, ...optionState(on) }}>
              <span
                aria-hidden
                style={{
                  position: 'relative',
                  width: '100%',
                  height: '40px',
                  overflow: 'hidden',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--app-border-color)',
                  background: 'var(--app-card-background)',
                  ...petBackdropStyle(b.key, hex, 'swatch'),
                }}
              >
                {b.key === 'photo' && photoUrl && (
                  <span style={{ position: 'absolute', inset: 0, backgroundImage: `url(${photoUrl})`, backgroundSize: 'cover', filter: 'blur(8px) saturate(1.3)', transform: 'scale(1.5)', opacity: 0.7 }} />
                )}
              </span>
              {b.label}
            </button>
          );
        })}
      </div>
    </>
  );
}

const TABS = [
  { key: 'vibes', label: 'Образы' },
  { key: 'color', label: 'Цвет' },
  { key: 'name', label: 'Подпись и шрифт' },
  { key: 'frame', label: 'Рамка' },
  { key: 'card', label: 'Фон карточки' },
  { key: 'scene', label: 'Фон экранов' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const hint: CSSProperties = { margin: '8px 0 0', fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--app-text-secondary)' };

/** What to change, one at a time: the card above stays in view, so each change is seen where it is made. */
function SectionPicker({ value, onChange }: { value: TabKey; onChange: (key: TabKey) => void }) {
  const [open, setOpen] = useState(false);
  const current = TABS.find((t) => t.key === value) ?? TABS[0];
  return (
    <>
      <button
        type="button"
        className="look-section-picker tap-feedback"
        aria-label="Что менять"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className="look-section-picker__label">Раздел</span>
        <span className="look-section-picker__value">
          <span>{current.label}</span>
          <ChevronDown size={18} strokeWidth={2} className="look-section-picker__chevron" aria-hidden />
        </span>
      </button>
      <ChoiceSheet
        visible={open}
        title="Что менять"
        options={TABS.map((t) => ({ value: t.key, label: t.label }))}
        value={value}
        onClose={() => setOpen(false)}
        onSelect={(next) => {
          onChange(next as TabKey);
          setOpen(false);
        }}
      />
    </>
  );
}

function PetLookFor({ pet }: { pet: Pet }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const saved = petLookOf(pet);
  const [tab, setTab] = useState<TabKey>('vibes');
  const [tagline, setTagline] = useState(saved.tagline ?? '');
  const [accent, setAccent] = useState(saved.accent ?? '');
  const [font, setFont] = useState(saved.font ?? '');
  const [frame, setFrame] = useState(saved.frame ?? '');
  const [crops, setCrops] = useState<Record<string, PetCrop>>(saved.crops ?? {});
  // Empty keeps the default (a tint of the pet's colour, none without one); the grid shows what that comes to.
  const [backdrop, setBackdrop] = useState(saved.backdrop ?? '');
  const [scene, setScene] = useState(saved.scene ?? '');
  // The frame being cropped, from the button under the frames: each frame has a window of its own shape and its own crop.
  const [cropping, setCropping] = useState<string | null>(null);
  const SpeciesIcon = getSpecies(pet.species).icon;
  const [saving, setSaving] = useState(false);
  // The copy this form was made from: a save from an older one is refused, and the look as it is now comes back.
  const baseVersion = useRef(saved.version ?? '');
  const mountedRef = useRef(true);
  const pinRef = useRef<HTMLDivElement | null>(null);

  // A crop belongs to the frame it was made for. Frames come and go (an old look, a renamed
  // one), and every crop left behind is stored and sent again for a frame nobody can choose.
  const liveCrops = useMemo(
    () => Object.fromEntries(Object.entries(crops).filter(([key]) => PET_FRAMES.some((f) => f.key === key))),
    [crops],
  );
  const draft: PetLook = { tagline: tagline.trim(), accent, font, frame, crops: liveCrops, backdrop, scene };
  // The counter says what will be saved: the line is stored trimmed, so a space at the end
  // is not a character of the pet's caption.
  const taglineLength = draft.tagline?.length ?? 0;
  const hex = petAccentHex(draft);

  // The options show the name in each face, so they are fetched when that tab is opened and not before (about 320 KB).
  useEffect(() => {
    if (tab === 'name') PET_FONTS.forEach((f) => void loadPetFont(f));
  }, [tab]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // With large text the card and the tabs would fill the screen: then they scroll with the page instead of staying pinned.
  useEffect(() => {
    const el = pinRef.current;
    if (!el) return;
    const check = () => el.setAttribute('data-unpinned', String(el.offsetHeight > window.innerHeight * 0.4));
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    window.addEventListener('resize', check);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', check);
    };
  }, []);

  // The whole app shows the draft while this page is open, and the saved look again when it closes.
  const draftKey = JSON.stringify(draft);
  useEffect(() => {
    setPetLookPreview(JSON.parse(draftKey) as PetLook);
  }, [draftKey]);
  useEffect(() => () => setPetLookPreview(null), []);


  const applyVibe = (v: (typeof PET_VIBES)[number]) => {
    setAccent(v.look.accent);
    setFont(v.look.font);
    setBackdrop(v.look.backdrop);
    setScene(v.look.scene);
    setFrame(v.look.frame);
  };

  // «Сбросить оформление» resets the whole look, the caption and the framing of the photo included: the
  // button said «оформление» and left the two things it had just saved standing.
  const [askReset, setAskReset] = useState(false);
  const reset = () => {
    setTagline('');
    setAccent('');
    setFont('');
    setFrame('');
    setCrops({});
    setBackdrop('');
    setScene('');
  };

  // What has been changed and not saved: the screen asks before it is left, like the app's other forms.
  const snapshot = (l: PetLook) =>
    JSON.stringify([
      l.tagline ?? '',
      l.accent ?? '',
      l.font ?? '',
      l.frame ?? '',
      l.backdrop ?? '',
      l.scene ?? '',
      Object.fromEntries(Object.entries(l.crops ?? {}).filter(([key]) => PET_FRAMES.some((f) => f.key === key))),
    ]);
  const dirty = snapshot(draft) !== snapshot(saved);
  const { dialog: leaveDialog, release } = useUnsavedChangesGuard(dirty);

  // The look as it is now on the server: taken into the form when the person chooses it after a conflict.
  const applyLook = (l: PetLook) => {
    setTagline(l.tagline ?? '');
    setAccent(l.accent ?? '');
    setFont(l.font ?? '');
    setFrame(l.frame ?? '');
    setBackdrop(l.backdrop ?? '');
    setScene(l.scene ?? '');
    setCrops(l.crops ?? {});
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const look = await petsService.saveLook(pet._id, draft, baseVersion.current);
      baseVersion.current = look.version ?? '';
      queryClient.setQueryData<Pet[]>(['pets'], (pets) => pets?.map((p) => (p._id === pet._id ? { ...p, look } : p)));
      showToast.success('Оформление сохранено');
      release();
      // Back the way it was opened, like every other form here: this screen is a step pushed onto Settings,
      // so jumping to /settings left its own address in history and the second «Назад» opened it again.
      goBack(navigate, '/settings');
    } catch (err) {
      // 409: someone else saved the look while this form was open. Saving over it would wipe what they set: say so,
      // and let the person take their copy, or knowingly keep their own (the visit note does the same).
      const current = isAxiosError(err) && err.response?.status === 409 ? (err.response.data as { look?: PetLook } | undefined)?.look : undefined;
      if (current !== undefined) {
        void resolveConflict(current);
        return;
      }
      // The server's own words: «подпись не может быть длиннее» says more than «не удалось».
      showToast.failure(getApiErrorMessage(err, 'Не удалось сохранить оформление'));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const resolveConflict = async (current: PetLook) => {
    const showCurrent = await mdConfirm({
      title: 'Оформление изменили в другом месте',
      'aria-label': 'Оформление изменили в другом месте',
      content: 'Пока вы его правили, его сохранили с другого устройства или другой член семьи. Показать, что там сейчас? Ваши правки в этой форме тогда не сохранятся',
      confirmText: 'Показать актуальное',
      cancelText: 'Сохранить моё',
    });
    baseVersion.current = current.version ?? '';
    queryClient.setQueryData<Pet[]>(['pets'], (pets) => pets?.map((p) => (p._id === pet._id ? { ...p, look: current } : p)));
    if (showCurrent) {
      applyLook(current);
      showToast.info('Показали актуальное оформление. Внесите правки ещё раз');
    } else {
      void save();
    }
  };

  return (
    <div className="page-container page-container--bottom-cta">
      <div className="max-width-container">
        <div className="safe-area-padding" style={{ marginBottom: 'var(--space-screen-head)' }}>
          <div className="screen-head">
            <h1 className="screen-title">Оформление питомца</h1>
          </div>
          <p className="pet-subline">
            Питомец: <strong className="pet-name">{pet.name}</strong>
          </p>
          <p style={{ margin: 'var(--spacing-2xs) 0 0', fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--app-text-secondary)' }}>
            Видно всем, у кого есть доступ к питомцу
          </p>
        </div>

        <div className="safe-area-padding" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          {/* The card and the switch of what to change stay in view while the options scroll beneath them. */}
          <div className="look-sticky" ref={pinRef}>
            <PetSummaryCard pet={pet} look={draft} compact />
            <SectionPicker value={tab} onChange={setTab} />
          </div>

          <section id="look-panel" aria-label={TABS.find((t) => t.key === tab)?.label} style={{ padding: 'var(--spacing-sm) 0 var(--spacing-md)' }}>
            {tab === 'vibes' && (
              <>
                <p style={{ ...hint, margin: 0 }}>Цвет, шрифт, рамка и фон одним нажатием</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(max(6.5rem, 30%), 1fr))', gap: '8px', padding: '12px 0 0' }}>
                  {PET_VIBES.map((v) => {
                    // The set that the look matches exactly is the one marked as chosen; a single change after it un-marks it.
                    const on =
                      (v.look.accent ?? '') === accent &&
                      (v.look.font ?? '') === font &&
                      (v.look.frame ?? '') === frame &&
                      (v.look.backdrop ?? '') === backdrop &&
                      (v.look.scene ?? '') === scene;
                    return (
                    <button
                      key={v.key}
                      type="button"
                      aria-pressed={on}
                      className="tap-feedback"
                      onClick={() => applyVibe(v)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        minHeight: 'var(--touch-min)',
                        minWidth: 0,
                        padding: '0 8px',
                        borderRadius: 'var(--radius-md)',
                        ...optionState(on),
                        color: 'var(--app-text-primary)',
                        fontFamily: 'inherit',
                        fontSize: 'var(--text-sm)',
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      <span aria-hidden style={{ width: '12px', height: '12px', borderRadius: '50%', flexShrink: 0, background: PET_ACCENTS.find((a) => a.key === v.look.accent)?.swatch }} />
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.label}</span>
                    </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="tap-feedback"
                  onClick={() => setAskReset(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'flex-end',
                    marginTop: '4px',
                    minHeight: 'var(--touch-min)',
                    padding: '0 0 6px',
                    border: 'none',
                    background: 'none',
                    font: 'inherit',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 500,
                    color: 'var(--app-accent-deep)',
                    cursor: 'pointer',
                  }}
                >
                  Сбросить оформление
                </button>
                <p style={{ ...hint, margin: 0 }}>Уберёт также подпись и кадрирование фото</p>
              </>
            )}

            {tab === 'color' && (
              <>
                <p style={{ ...hint, margin: 0 }}>Цвет виден на карточке питомца и на его кнопке в переключателе, пока выбран этот питомец</p>
                <Swatches label="Цвет питомца" value={accent} onChange={setAccent} noneLabel="Терракот" />
                <p style={{ ...hint, margin: '8px 0 0' }}>Сейчас: {PET_ACCENTS.find((a) => a.key === accent)?.label ?? PET_BRAND_ACCENT.label}</p>
              </>
            )}

            {tab === 'name' && (
              <>
                <MdForm layout="vertical">
                  <MdFormItem label="Подпись" description={`${taglineLength} из ${PET_TAGLINE_MAX}`} style={{ marginBottom: 0 }}>
                    <MdInput
                      id="pet-tagline"
                      value={tagline}
                      maxLength={PET_TAGLINE_MAX}
                      onChange={setTagline}
                      enterKeyHint="done"
                      onEnterPress={(e) => {
                        // Enter closes the keyboard; saving stays on the button, so a half-made look is not sent by accident.
                        e.preventDefault();
                        e.currentTarget.blur();
                      }}
                      placeholder="Например, хозяин дивана"
                      autoComplete="off"
                    />
                  </MdFormItem>
                </MdForm>

                <div id="pet-font-label" style={labelStyle}>
                  Шрифт имени
                </div>
                <div role="radiogroup" aria-labelledby="pet-font-label" onKeyDown={rovingKeyDown} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(max(9rem, 44%), 1fr))', gap: '8px' }}>
                  {(() => {
                    const fonts = [{ key: '', label: 'Обычный', family: '', weight: 700, scale: 1 }, ...PET_FONTS];
                    return fonts.map((f, i) => {
                      const on = font === f.key;
                      const face = PET_FONTS.find((x) => x.key === f.key);
                      const spanFull = i === 0 && fonts.length % 2 === 1;
                      return (
                        <button
                          key={f.key || 'plain'}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          tabIndex={rovingTabIndex(on, i === 0, font === '' || PET_FONTS.some((x) => x.key === font))}
                          aria-label={`${pet.name}, ${f.label}`}
                          className="tap-feedback"
                          onClick={() => setFont(f.key)}
                          style={{
                            // One height for every face (it also scales with the text size): the name sits in the middle,
                            // and the line of each face is tall enough for its letters (PET_FONTS line).
                            ...(spanFull ? { gridColumn: '1 / -1' } : {}),
                            height: '3rem',
                            padding: '0 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 'var(--radius-md)',
                            color: 'var(--app-text-primary)',
                            fontFamily: 'inherit',
                            fontSize: 'var(--text-lg)',
                            fontWeight: 700,
                            textAlign: 'center',
                            cursor: 'pointer',
                            overflow: 'hidden',
                            ...optionState(on),
                            ...petFontStyle(face, 'var(--text-lg)'),
                          }}
                        >
                          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pet.name}</span>
                        </button>
                      );
                    });
                  })()}
                </div>
              </>
            )}

            {tab === 'frame' && (
              <>
                {PET_FRAME_GROUPS.map((g) => (
                  <div key={g.key} role="radiogroup" aria-label={`Рамка: ${g.label}`} onKeyDown={rovingKeyDown} style={{ marginBottom: '12px' }}>
                    <div aria-hidden style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--app-text-secondary)', margin: 'var(--spacing-xs) var(--spacing-xs) var(--spacing-sm)' }}>
                      {g.label}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: OPTION_GRID, gap: '8px' }}>
                      {[...(g.key === 'style' ? [{ key: '', label: 'Без рамки', group: 'style' }] : []), ...PET_FRAMES.filter((f) => f.group === g.key)].map((f, i, list) => {
                        const on = frame === f.key;
                        const sample = petFrameStyle(f.key, 0.45);
                        return (
                          <button key={f.key || 'plain'} type="button" role="radio" aria-checked={on} tabIndex={rovingTabIndex(on, i === 0, list.some((x) => x.key === frame))} className="tap-feedback" onClick={() => setFrame(f.key)} style={{ ...optionBase, gap: '8px', ...optionState(on) }}>
                            <span
                              aria-hidden
                              style={{
                                width: '44px',
                                height: '44px',
                                overflow: 'hidden',
                                borderRadius: 'var(--radius-sm)',
                                background: 'var(--app-accent-soft)',
                                color: 'var(--app-accent-deep)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                ...sample.box,
                              }}
                            >
                              {pet.photo_url ? (
                                <PetPhotoFill src={pet.photo_url} alt="" size={44} species={pet.species} crop={crops[f.key]} style={sample.image} />
                              ) : (
                                <SpeciesIcon size={24} strokeWidth={1.6} aria-hidden />
                              )}
                            </span>
                            {f.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {frame && pet.photo_url && (
                  <button
                    type="button"
                    className="tap-feedback"
                    onClick={() => setCropping(frame)}
                    style={{
                      width: '100%',
                      minHeight: 'var(--touch-min)',
                      borderRadius: 'var(--radius-pill)',
                      border: '1px solid var(--app-text-secondary)',
                      background: 'var(--app-card-background)',
                      color: 'var(--app-text-primary)',
                      fontFamily: 'inherit',
                      fontSize: 'var(--text-md)',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Выбрать часть фото
                  </button>
                )}
              </>
            )}

            {tab === 'card' && (
              <>
                <BackdropGrid label="Узор" items={PET_BACKDROPS.filter((b) => b.key !== 'photo' || pet.photo_url)} value={petBackdropKey(draft)} onChange={setBackdrop} hex={hex} photoUrl={pet.photo_url} />
              </>
            )}

            {tab === 'scene' && (
              <>
                <p style={{ ...hint, margin: 0 }}>Фон на всех экранах, пока выбран этот питомец, в его цвете</p>
                <BackdropGrid label="Узор фона" items={[{ key: '', label: 'Без фона' }, ...PET_SCENES.filter((b) => b.key !== 'plain')]} value={scene} onChange={setScene} hex={hex} />
              </>
            )}
          </section>

          {/* The list of frames is long: the button that closes the form stays within reach instead of
              being under the last row. The same .form-sticky-action the other forms use. */}
          <div className="form-sticky-action">
            {dirty && <p style={{ ...hint, margin: '0 0 8px', textAlign: 'center' }}>Изменения видны здесь, но ещё не сохранены</p>}
            <SpinnerButton type="button" block loading={saving} onClick={save}>
              Сохранить
            </SpinnerButton>
          </div>
        </div>
      </div>
      {leaveDialog}
      <MdDialog
        visible={askReset}
        title="Сбросить оформление?"
        aria-label="Сбросить оформление?"
        content="Уберутся подпись, цвет, шрифт, рамка, фон и кадрирование фото. Пока не сохранено, закрытие экрана вернёт всё как было"
        onClose={() => setAskReset(false)}
        actions={[
          // Destructive action first, cancel second: the app's dialog order.
          { key: 'reset', text: 'Сбросить', danger: true, onClick: () => { setAskReset(false); reset(); } },
          { key: 'keep', text: 'Отмена', onClick: () => setAskReset(false) },
        ]}
      />
      {cropping && pet.photo_url && (
        <FrameCropModal
          src={pet.photo_url}
          species={pet.species}
          frame={cropping}
          initial={crops[cropping]}
          onCancel={() => setCropping(null)}
          onDone={(crop) => {
            setCrops((prev) => ({ ...prev, [cropping]: crop }));
            setFrame(cropping);
            setCropping(null);
          }}
        />
      )}
    </div>
  );
}
