import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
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
  subscriptions?: Record<string, unknown>[];
  isNewRide?: boolean;
  requireInteraction?: boolean;
}

export interface PushSendResult {
  sent: number;
  failed: number;
  cleanedUp: number;
  skipped?: boolean;
  reason?: string;
  error?: string;
  errorDetail?: string;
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

function parseSubscriptionString(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && 'endpoint' in (raw as Record<string, unknown>)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return parsed && typeof parsed.endpoint === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function makePushSubDocId(uid: string): string {
  return `pushsub_${uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}`;
}

async function resolveTargetPushSubscriptions(
  payload: PushPayload
): Promise<Record<string, unknown>[]> {
  if (Array.isArray(payload.subscriptions) && payload.subscriptions.length > 0) {
    return payload.subscriptions;
  }

  const excludeSet = new Set((payload.excludeUids || []).filter(Boolean));
  const targetUids = Array.from(
    new Set((payload.recipientUids || []).filter((id) => Boolean(id) && !excludeSet.has(id)))
  );
  const results: Record<string, unknown>[] = [];
  const seenEndpoints = new Set<string>();

  const pushUnique = (sub: Record<string, unknown> | null) => {
    if (!sub) return;
    const ep = String(sub.endpoint || '');
    if (!ep || seenEndpoints.has(ep)) return;
    seenEndpoints.add(ep);
    results.push(sub);
  };

  try {
    // 1. Direct lookup for explicit recipient UIDs (fast, works without Admin SDK)
    if (targetUids.length > 0) {
      const snaps = await Promise.all(
        targetUids.slice(0, 50).map((uid) =>
          getDoc(doc(db, 'notifications', makePushSubDocId(uid))).catch(() => null)
        )
      );
      for (const snap of snaps) {
        if (!snap || !snap.exists()) continue;
        const data = snap.data() || {};
        if (payload.targetRole === 'driver' && typeof data.title === 'string') {
          if (/supervisor|admin|offline/i.test(data.title)) continue;
        }
        pushUnique(parseSubscriptionString(data.message));
      }
      if (results.length > 0) return results;
    }

    // 2. Role/broadcast lookup via client Firestore query (no FIREBASE_SERVICE_ACCOUNT_JSON needed)
    if (payload.targetRole || targetUids.length === 0) {
      const targetUidSet = new Set(targetUids);
      const driverOnly = payload.targetRole === 'driver';
      const offlineDriverUids = new Set<string>();

      if (driverOnly) {
        // 1. Primary source: notifications where category == 'push_subscription'
        // (readable by all authenticated users, never blocked by users query restrictions)
        const offlineDriverUids = new Set<string>();
        try {
          const dutySnap = await getDocs(
            query(
              collection(db, 'agencies'),
              where('registrationNumber', '==', 'REFERRAL_CODE'),
              limit(200)
            )
          );
          dutySnap.forEach((d) => {
            const data = d.data() || {};
            if (data.state === 'driver' && data.address === 'DUTY:OFFLINE' && data.ownerUid) {
              offlineDriverUids.add(String(data.ownerUid));
            }
          });
        } catch {
          // Non-fatal: continue resolving push subscriptions
        }

        // 2. Optional enrichment from users collection to also catch is_online === false
        // NEVER returns empty if users query hits permission-denied or missing index.
        const driverRoleFromUsers = new Map<string, boolean>();
        try {
          const usersSnap = await getDocs(
            query(collection(db, 'users'), where('role', '==', 'driver'), limit(200))
          );
          usersSnap.forEach((d) => {
            const u = d.data() || {};
            const isOnline = u.is_online !== false;
            driverRoleFromUsers.set(d.id, isOnline);
            if (!isOnline) {
              offlineDriverUids.add(d.id);
            }
          });
        } catch {
          // Graceful fallback: rely on ROLE:driver / driver title tag + DUTY:OFFLINE exclusion
        }

        const subSnap = await getDocs(
          query(
            collection(db, 'notifications'),
            where('category', '==', 'push_subscription'),
            limit(200)
          )
        );
        subSnap.forEach((d) => {
          const data = d.data() || {};
          const recUid = String(data.recipientUid || '');
          if (!recUid || excludeSet.has(recUid)) return;
          if (targetUidSet.size > 0 && !targetUidSet.has(recUid)) return;
          if (offlineDriverUids.has(recUid)) return;

          const titleStr = typeof data.title === 'string' ? data.title : '';
          // Strictly exclude supervisors, admins, and offline markers
          if (/ROLE:(supervisor|admin)|supervisor|admin|offline/i.test(titleStr)) {
            return;
          }
          // Match explicit ROLE:driver tag, legacy "Push Subscription · driver", or verified users.role == 'driver'
          const taggedDriver = /ROLE:driver|\bdriver\b/i.test(titleStr);
          const verifiedDriverOnline = driverRoleFromUsers.get(recUid) === true;
          if (!taggedDriver && !verifiedDriverOnline) {
            return;
          }
          pushUnique(parseSubscriptionString(data.message));
        });
        return results;
      }

      const subSnap = await getDocs(
        query(
          collection(db, 'notifications'),
          where('category', '==', 'push_subscription'),
          limit(200)
        )
      );
      subSnap.forEach((d) => {
        const data = d.data() || {};
        const recUid = String(data.recipientUid || '');
        if (!recUid || excludeSet.has(recUid)) return;
        if (targetUidSet.size > 0 && !targetUidSet.has(recUid)) return;
        pushUnique(parseSubscriptionString(data.message));
      });
    }
  } catch (err) {
    console.warn('Could not fetch target push subscriptions from Firestore:', err);
  }

  return results;
}

function keysMatch(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const bytesA = new Uint8Array(a);
  if (bytesA.length !== b.length) return false;
  for (let i = 0; i < bytesA.length; i += 1) {
    if (bytesA[i] !== b[i]) return false;
  }
  return true;
}

export async function subscribeUserToPush(
  user: AppUser,
  saveSubscription: (user: AppUser, subscriptionJson: Record<string, unknown>) => Promise<void>,
  options?: { forceResubscribe?: boolean }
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

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : Notification.permission === 'denied'
      ? 'denied'
      : await Notification.requestPermission();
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
    const appServerKey = urlBase64ToUint8Array(vapidKey.trim());
    const oldSub = await registration.pushManager.getSubscription();
    const shouldResubscribe =
      Boolean(options?.forceResubscribe) ||
      !oldSub ||
      !keysMatch(oldSub.options?.applicationServerKey, appServerKey);

    let sub = oldSub;
    if (shouldResubscribe) {
      if (oldSub) {
        await oldSub.unsubscribe().catch(() => undefined);
      }
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey as unknown as BufferSource,
      });
    }
    if (sub) {
      await saveSubscription(user, sub.toJSON() as unknown as Record<string, unknown>);
    }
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

export async function triggerBackgroundPush(payload: PushPayload): Promise<PushSendResult> {
  if (typeof window === 'undefined') {
    return { sent: 0, failed: 0, cleanedUp: 0, skipped: true };
  }
  try {
    const subscriptions = await resolveTargetPushSubscriptions(payload);
    const body = {
      title: payload.title,
      body: payload.body,
      url: payload.url || '/?section=notifications',
      tag: payload.tag || 'bandishuru-alert',
      unreadCount:
        typeof payload.unreadCount === 'number' && payload.unreadCount > 0
          ? payload.unreadCount
          : 1,
      recipientUids: payload.recipientUids,
      excludeUids: payload.excludeUids,
      targetRole: payload.targetRole,
      isNewRide: Boolean(payload.isNewRide),
      requireInteraction: Boolean(payload.requireInteraction || payload.isNewRide),
      subscriptions,
    };

    const res = await fetch('/api/send-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as PushSendResult;
    return {
      sent: Number(data.sent) || 0,
      failed: Number(data.failed) || 0,
      cleanedUp: Number(data.cleanedUp) || 0,
      skipped: Boolean(data.skipped),
      reason: data.reason,
      error: data.error,
      errorDetail: data.errorDetail,
    };
  } catch (err) {
    return {
      sent: 0,
      failed: 0,
      cleanedUp: 0,
      skipped: true,
      error: err instanceof Error ? err.message : 'Push endpoint unreachable.',
    };
  }
}

export async function sendTestPushNotification(user: AppUser): Promise<{
  ok: boolean;
  message: string;
}> {
  let ownSub: Record<string, unknown> | null = null;

  // Prefer live browser PushManager subscription on this device
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const activeSub = await reg?.pushManager?.getSubscription();
      if (activeSub) {
        ownSub = activeSub.toJSON() as unknown as Record<string, unknown>;
      }
    } catch {
      // Fallback to Firestore stored subscription
    }
  }

  if (!ownSub) {
    try {
      const snap = await getDoc(doc(db, 'notifications', makePushSubDocId(user.uid)));
      if (snap.exists()) {
        ownSub = parseSubscriptionString(snap.data()?.message);
      }
    } catch {
      // Ignore read failure
    }
  }

  if (!ownSub) {
    return {
      ok: false,
      message: 'No push subscription found yet. Tap "Enable Push Alerts" first on this device.',
    };
  }

  const result = await triggerBackgroundPush({
    title: 'BandiShuru Test Alert',
    body: 'Background notifications & app icon badges are working!',
    url: '/?section=notifications',
    tag: 'bandishuru-test-push',
    unreadCount: 1,
    recipientUids: [user.uid],
    subscriptions: [ownSub],
  });

  if (result.sent > 0) {
    setAppBadgeCount(1);
    return {
      ok: true,
      message: '📲 Test push sent! Check your notification tray & app icon badge.',
    };
  }

  return {
    ok: false,
    message:
      result.errorDetail ||
      result.reason ||
      result.error ||
      'Push endpoint did not deliver (verify VAPID keys on your live Vercel deployment).',
  };
}
