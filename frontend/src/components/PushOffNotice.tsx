import { useEffect, useState } from 'react';
import { BellOff, ChevronDown, X } from 'lucide-react';
import { MdButton } from './md';
import { getPushSubscriptionState, initialPushState, needsHomeScreenForPush, rememberPushState, subscribeToPush, type PushSupportState } from '../utils/pushNotifications';
import { pushPlatformHelp } from '../utils/pushPlatformHelp';
import { showToast } from '../utils/toast';

const DISMISSED_KEY = 'petzy:push-notice-dismissed';

function readDismissed(): boolean {
  try {
    return sessionStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * «Напоминания выключены на этом телефоне»: said on the screen where doses are, with the way to turn them on. A person
 * invited by the family has no onboarding that asks, and a course that promises «Petzy напомнит» on a phone that cannot
 * hear it is a missed dose. Nothing is shown when push works here.
 */
export function PushOffNotice() {
  // What this browser answered last time, so the notice is on screen with the list instead of
  // arriving under it: the answer costs `await navigator.serviceWorker.ready`, which is seconds
  // while the worker installs or activates, and every card below would move down at once.
  const [state, setState] = useState<PushSupportState | null>(initialPushState);
  const [busy, setBusy] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const [otherPlatformsOpen, setOtherPlatformsOpen] = useState(false);
  const [dismissed, setDismissed] = useState(readDismissed);
  const platformHelp = pushPlatformHelp();
  useEffect(() => {
    let live = true;
    getPushSubscriptionState().then((s) => live && setState(s)).catch(() => live && setState(null));
    return () => {
      live = false;
    };
  }, []);
  if (!state || state === 'on') return null;
  const homeScreen = state === 'unsupported' && needsHomeScreenForPush();
  if (state === 'unsupported' && !homeScreen) return null;
  if (state === 'denied' && dismissed) return null;

  const turnOn = async () => {
    setBusy(true);
    try {
      await subscribeToPush();
      rememberPushState('on');
      setState('on');
      showToast.success('Напоминания включены на этом телефоне');
    } catch (err) {
      showToast.failure(err instanceof Error ? err.message : 'Не удалось включить напоминания');
    } finally {
      setBusy(false);
    }
  };

  const recheck = async () => {
    setBusy(true);
    try {
      const next = await getPushSubscriptionState();
      setState(next);
      if (next === 'on') showToast.success('Напоминания включены');
      else if (next === 'off') showToast.info('Разрешение есть. Теперь можно включить напоминания');
      else showToast.info('Напоминания пока отключены в настройках браузера');
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      /* ignore storage errors */
    }
  };

  return (
    <div className="tonal-notice" role="note" style={{ display: 'grid', gap: state === 'denied' ? '2px' : 'var(--spacing-xs)', padding: state === 'denied' ? '6px var(--spacing-sm)' : undefined }}>
      <div style={{ display: 'flex', gap: 'var(--spacing-sm)', alignItems: 'flex-start', color: 'var(--app-text-primary)', fontSize: state === 'denied' ? 'var(--text-sm)' : undefined, lineHeight: state === 'denied' ? 1.35 : undefined }}>
        <BellOff size={18} strokeWidth={2} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
        <span style={{ flex: 1, minWidth: 0 }}>
          {state === 'off' && 'Напоминания о приёмах выключены на этом телефоне: лекарство не напомнит о себе'}
          {state === 'denied' && 'Напоминания отключены в браузере'}
          {homeScreen && 'На iPhone напоминания работают, когда Petzy добавлен на экран «Домой». Добавьте его оттуда и включите напоминания в Настройках'}
        </span>
        {state === 'denied' && (
          <button
            type="button"
            className="touch-target tap-feedback"
            aria-label="Скрыть подсказку"
            onClick={dismiss}
            style={{
              margin: '-10px -8px -10px 0',
              width: 36,
              height: 36,
              minWidth: 36,
              minHeight: 36,
              border: 'none',
              borderRadius: 'var(--radius-round)',
              background: 'transparent',
              color: 'var(--app-text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} strokeWidth={2.2} aria-hidden />
          </button>
        )}
      </div>
      {state === 'off' && (
        <MdButton size="small" variant="outlined" loading={busy} onClick={turnOn}>
          Включить напоминания
        </MdButton>
      )}
      {state === 'denied' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="form-disclosure tap-feedback touch-target"
              aria-expanded={howOpen}
              onClick={() => setHowOpen((v) => !v)}
              style={{ width: 'auto', minHeight: 'var(--touch-min)', padding: 0, fontSize: 'var(--text-sm)' }}
            >
              <span>Как включить</span>
              <ChevronDown size={15} strokeWidth={2} className="form-disclosure__chevron" aria-hidden />
            </button>
            <button
              type="button"
              className="tap-feedback touch-target"
              disabled={busy}
              onClick={recheck}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--app-accent-deep)',
                font: 'inherit',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                padding: '0 var(--spacing-xs)',
                minHeight: 'var(--touch-min)',
                cursor: 'pointer',
              }}
            >
              Проверить снова
            </button>
          </div>
          {howOpen && (
            <div style={{ marginTop: 'var(--spacing-2xs)', display: 'grid', gap: 'var(--spacing-xs)' }}>
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--app-text-primary)' }}>
                {platformHelp.current.title}
              </div>
              <ol style={{ margin: 0, paddingLeft: '20px', fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--app-text-primary)' }}>
                {platformHelp.current.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <button
                type="button"
                className="form-disclosure tap-feedback touch-target"
                aria-expanded={otherPlatformsOpen}
                onClick={() => setOtherPlatformsOpen((v) => !v)}
                style={{ width: 'auto', minHeight: 'var(--touch-min)', padding: 0, fontSize: 'var(--text-xs)' }}
              >
                <span>Для других устройств</span>
                <ChevronDown size={14} strokeWidth={2} className="form-disclosure__chevron" aria-hidden />
              </button>
              {otherPlatformsOpen && (
                <div style={{ display: 'grid', gap: 'var(--spacing-xs)' }}>
                  {platformHelp.others.map((guide) => (
                    <div key={guide.id}>
                      <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--app-text-secondary)' }}>{guide.title}</div>
                      <ol style={{ margin: '2px 0 0', paddingLeft: '18px', fontSize: 'var(--text-xs)', lineHeight: 1.45, color: 'var(--app-text-secondary)' }}>
                        {guide.steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
