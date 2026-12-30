export interface PushClientStatus {
  supported: boolean;
  isIosDevice: boolean;
  isStandalonePwa: boolean;
  permission: NotificationPermission | 'unsupported';
  isSubscribed: boolean;
  endpoint: string | null;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function detectPushEnvironment(): {
  supported: boolean;
  isIosDevice: boolean;
  isStandalonePwa: boolean;
  permission: NotificationPermission | 'unsupported';
} {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      isIosDevice: false,
      isStandalonePwa: false,
      permission: 'unsupported',
    };
  }

  const nav = window.navigator as Navigator & { standalone?: boolean };
  const ua = nav.userAgent || '';
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const isStandalonePwa =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true;

  const supported =
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  const permission =
    'Notification' in window ? Notification.permission : 'unsupported';

  return { supported, isIosDevice, isStandalonePwa, permission };
}

export async function getPushClientStatus(): Promise<PushClientStatus> {
  const env = detectPushEnvironment();
  if (!env.supported) {
    return { ...env, isSubscribed: false, endpoint: null };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return {
      ...env,
      isSubscribed: Boolean(sub),
      endpoint: sub?.endpoint ?? null,
    };
  } catch {
    return { ...env, isSubscribed: false, endpoint: null };
  }
}

/**
 * Must be called directly from a user click handler so iOS Safari grants notification permission.
 */
export async function subscribeToPush(
  vapidPublicKey: string,
  authToken?: string | null
): Promise<{ ok: boolean; error?: string; endpoint?: string }> {
  const env = detectPushEnvironment();
  if (!env.supported) {
    return { ok: false, error: 'Push notifications are not supported on this browser.' };
  }
  if (env.isIosDevice && !env.isStandalonePwa) {
    return { ok: false, error: 'Install Cadence to your iPhone Home Screen to enable Web Push.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, error: 'Notification permission was denied.' };
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const json = sub.toJSON();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  await fetch('/api/push/subscribe', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      endpoint: sub.endpoint,
      keys: json.keys,
      userAgent: navigator.userAgent,
    }),
  }).catch(() => undefined);

  return { ok: true, endpoint: sub.endpoint };
}

export async function unsubscribeFromPush(
  authToken?: string | null
): Promise<{ ok: boolean }> {
  try {
    if (!('serviceWorker' in navigator)) return { ok: true };
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return { ok: true };

    const endpoint = sub.endpoint;
    await sub.unsubscribe();

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;

    await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ endpoint }),
    }).catch(() => undefined);

    return { ok: true };
  } catch {
    return { ok: false };
  }
}
