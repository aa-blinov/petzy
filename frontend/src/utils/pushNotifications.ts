import { pushService } from '../services/push.service';

export type PushSupportState = 'unsupported' | 'denied' | 'off' | 'on';

/** Web Push's own applicationServerKey wants the VAPID public key as a
 *  Uint8Array, not the base64url string the backend hands out — the
 *  standard conversion every Web Push tutorial reaches for. */
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
}

/** iPhone/iPad Safari (iOS 16.4+) only gives Web Push to a site added to
 *  the Home Screen; in a plain Safari tab PushManager is simply missing,
 *  so push looks "unsupported" when one step would enable it. */
export function needsHomeScreenForPush(): boolean {
  if (typeof navigator === 'undefined' || isPushSupported()) return false;
  const ua = navigator.userAgent;
  const isIos = /iP(hone|od|ad)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return false;
  const version = ua.match(/OS (\d+)_(\d+)/);
  // Desktop-class iPad Safari reports a Mac UA without an OS version;
  // those run iPadOS 13+, so assume a current one.
  if (!version) return true;
  const [major, minor] = [Number(version[1]), Number(version[2])];
  return major > 16 || (major === 16 && minor >= 4);
}

/** Current state for the Settings toggle — doesn't touch the network
 *  beyond what the browser itself already knows (no VAPID-key fetch),
 *  so it's cheap enough to call on every mount.
 *
 *  It is remembered as it is read. Asking is not free: the `off` state
 *  costs `await navigator.serviceWorker.ready`, which takes seconds
 *  while the worker installs or activates, and every deploy makes a new
 *  one. A screen that drew nothing until this answered had put its
 *  banner under a list that was already on screen, and every card below
 *  it moved down at once. The answer changes only when the person
 *  changes it, in browser settings or in ours. */
export async function getPushSubscriptionState(): Promise<PushSupportState> {
  const state = await readPushState();
  rememberPushState(state);
  return state;
}

function withTimeout<T>(promise: Promise<T>, waitMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), waitMs);
  });
  return Promise.race([
    promise.finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    }),
    timeout,
  ]);
}

async function activeRegistration(waitMs: number): Promise<ServiceWorkerRegistration | undefined> {
  if (!isPushSupported()) return undefined;
  try {
    if (typeof navigator.serviceWorker.getRegistration === 'function') {
      const existing = await withTimeout(navigator.serviceWorker.getRegistration(), waitMs, undefined);
      if (existing?.active) return existing;
    }
    return await withTimeout(navigator.serviceWorker.ready, waitMs, undefined);
  } catch {
    return undefined;
  }
}

async function readPushState(): Promise<PushSupportState> {
  if (!isPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';

  const registration = await activeRegistration(1500);
  if (!registration) return 'off';
  const subscription = await registration.pushManager.getSubscription();
  return subscription ? 'on' : 'off';
}

const PUSH_STATE_KEY = 'petzy:push-state';

/** What this browser last answered, read synchronously so a screen can draw the right thing
 *  on its first frame instead of waiting for the worker. Null when nothing is known yet. */
export function rememberedPushState(): PushSupportState | null {
  try {
    const stored = localStorage.getItem(PUSH_STATE_KEY);
    return stored === 'on' || stored === 'off' || stored === 'denied' || stored === 'unsupported' ? stored : null;
  } catch {
    return null; // private mode: nothing is remembered, the check still runs
  }
}

/** Synchronous initial push state using browser permissions before falling back to stored state. */
export function initialPushState(): PushSupportState | null {
  if (!isPushSupported()) return 'unsupported';
  if (typeof Notification !== 'undefined') {
    if (Notification.permission === 'denied') return 'denied';
    if (Notification.permission === 'default') return 'off';
  }
  return rememberedPushState();
}

/** Keep it for the next screen and the next time the app is opened. */
export function rememberPushState(state: PushSupportState): void {
  try {
    localStorage.setItem(PUSH_STATE_KEY, state);
  } catch {
    /* private mode or full storage: the state is read fresh every time */
  }
}

/** Requests permission (if not already decided), subscribes this
 *  browser to push, and registers the subscription with the backend.
 *  Throws with a message suitable for a toast on any failure —
 *  including the server having no VAPID keys configured, which the
 *  caller can't distinguish from a transient error without this. */
export async function subscribeToPush(): Promise<void> {
  if (!isPushSupported()) {
    throw new Error('Этот браузер не поддерживает напоминания');
  }

  if (Notification.permission === 'denied') {
    throw new Error('Напоминания заблокированы в настройках браузера');
  }

  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Напоминания не разрешены');
  }

  const publicKey = await pushService.getVapidPublicKey();

  const registration = await activeRegistration(4000);
  if (!registration) {
    throw new Error('Сервис уведомлений ещё запускается. Попробуйте через пару секунд');
  }
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    // TS's DOM lib types Uint8Array's .buffer as ArrayBufferLike (which
    // includes SharedArrayBuffer), while BufferSource wants a concrete
    // ArrayBuffer — a real Uint8Array satisfies the browser's actual
    // API just fine, this is purely a lib-types mismatch.
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  });

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Браузер вернул неполные данные подписки');
  }

  await pushService.subscribe({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  rememberPushState('on');
}

/** Unsubscribes this browser and removes the subscription from the
 *  backend. A no-op (not an error) when there was nothing to remove —
 *  the end state is identical either way. */
export async function unsubscribeFromPush(): Promise<void> {
  if (!isPushSupported()) return;

  const registration = await activeRegistration(2000);
  if (!registration) return;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;

  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  // The browser is off push now, whatever the server call below does: remember it for the next screen that reads it.
  rememberPushState('off');
  await pushService.unsubscribe(endpoint);
}

/** The address of this browser's reminders subscription, or undefined: none, push unsupported, or no answer within the
 *  wait (a service worker still installing). It never throws and never holds the sign-out up. */
export async function currentPushEndpoint(waitMs = 400): Promise<string | undefined> {
  if (!isPushSupported()) return undefined;
  if (typeof navigator.serviceWorker.getRegistration !== 'function') return undefined;
  const read = (async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    return subscription?.endpoint;
  })().catch(() => undefined);
  return withTimeout(read, waitMs, undefined);
}

/** Takes this browser off push as part of signing out, without waiting on `navigator.serviceWorker.ready` when no
 *  service worker or subscription is registered. Best effort: never throws and drops the server copy fire-and-forget,
 *  since `/auth/logout` also deletes `push_endpoint` synchronously. */
export async function unsubscribeBeforeSignOut(waitMs = 600): Promise<void> {
  if (!isPushSupported()) return;
  const run = (async () => {
    const registration =
      typeof navigator.serviceWorker.getRegistration === 'function'
        ? await navigator.serviceWorker.getRegistration()
        : await activeRegistration(waitMs);
    if (!registration) return;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;

    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    rememberPushState('off');
    void pushService.unsubscribe(endpoint).catch(() => undefined);
  })().catch(() => undefined);
  await withTimeout(run, waitMs, undefined);
}
