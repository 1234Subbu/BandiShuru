import type { AppUser } from '../types/fleet';

export type PushPermissionState = 'unsupported' | 'default' | 'granted' | 'denied';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  unreadCount?: number;
  recipientUids?: string[];
  excludeUids?: string[];
  targetRole?: 'driver' | 'supervisor' | 'all';
}

export function getPushPermissionState(): PushPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as PushPermissionState;
}

export function setAppBadgeCount(count: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(count).catch(() => undefined);
    } else if (count <= 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // App Badging API not supported on this browser
  }
}

export function clearAppBadgeCount(): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // Ignore unsupported browsers
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeUserToPush(
  user: AppUser,
  saveSubscription: (user: AppUser, subscriptionJson: Record<string, unknown>) => Promise<void>
): Promise<{
  status: 'subscribed' | 'granted_no_vapid' | 'denied' | 'unsupported';
  message: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      status: 'unsupported',
      message: 'Notifications are not supported in this browser.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      status: 'denied',
      message: 'Notification permission was blocked. Enable it in browser settings.',
    };
  }

  const vapidKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() || '';
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      status: 'granted_no_vapid',
      message: 'Alerts enabled! Install the app on Android/Chrome for lock-screen push.',
    };
  }

  if (!vapidKey) {
    // Still ensure service worker is registered where available so badges & local alerts work
    try {
      await navigator.serviceWorker.register('/sw.js');
    } catch {
      // Ignore in dev/restricted environments
    }
    return {
      status: 'granted_no_vapid',
      message:
        'Browser alerts enabled! Set VITE_VAPID_PUBLIC_KEY in Vercel to activate closed-app push.',
    };
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    const sub =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey) as unknown as BufferSource,
      }));
    await saveSubscription(user, sub.toJSON() as unknown as Record<string, unknown>);
    return {
      status: 'subscribed',
      message: 'Push alerts enabled! You will receive lock-screen notifications.',
    };
  } catch (err) {
    console.warn('Push subscription failed:', err);
    return {
      status: 'granted_no_vapid',
      message: 'Alerts enabled in-app. Could not register device push subscription yet.',
    };
  }
}

export async function triggerBackgroundPush(payload: PushPayload): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await fetch('/api/send-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Silent fail in local Vite dev server (endpoint runs on Vercel production)
  }
}
