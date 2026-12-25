import * as webpushModule from 'web-push';
const webpush = webpushModule.default ?? webpushModule;

const DEFAULT_DATABASE_ID = 'ai-studio-e8708cfa-2e08-44d9-8b7c-10f38e9732d5';

async function getAdminFirestore() {
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawServiceAccount) return null;

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawServiceAccount);
  } catch {
    console.warn('Invalid FIREBASE_SERVICE_ACCOUNT_JSON env var.');
    return null;
  }

  try {
    const [{ initializeApp, getApps, cert }, { getFirestore }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/firestore'),
    ]);
    const app = getApps().length
      ? getApps()[0]
      : initializeApp({ credential: cert(serviceAccount) });
    const databaseId = process.env.FIRESTORE_DATABASE_ID || DEFAULT_DATABASE_ID;
    return getFirestore(app, databaseId);
  } catch (err) {
    console.warn('firebase-admin unavailable for server-side lookup:', err?.message || err);
    return null;
  }
}

function parseSubscriptionJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object' && raw.endpoint) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && parsed.endpoint ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:support@bandishuru.example';

  if (!publicKey || !privateKey) {
    return res.status(200).json({
      sent: 0,
      failed: 0,
      cleanedUp: 0,
      skipped: true,
      reason: 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not configured on server.',
    });
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  } catch (err) {
    return res.status(500).json({
      sent: 0,
      failed: 0,
      cleanedUp: 0,
      error: 'Invalid VAPID configuration on server.',
      errorDetail: err?.message || String(err),
    });
  }

  const {
    userIds,
    recipientUids,
    excludeUids,
    targetRole,
    role,
    title,
    body,
    url,
    tag,
    unreadCount,
    isNewRide,
    requireInteraction,
    subscriptions = [],
  } = req.body || {};

  const targetUids = Array.from(
    new Set([
      ...(Array.isArray(userIds) ? userIds : []),
      ...(Array.isArray(recipientUids) ? recipientUids : []),
    ].filter((id) => typeof id === 'string' && id.trim().length > 0))
  );
  const excludeUidSet = new Set(
    (Array.isArray(excludeUids) ? excludeUids : []).filter(
      (id) => typeof id === 'string' && id.trim().length > 0
    )
  );
  const resolvedRole =
    typeof targetRole === 'string'
      ? targetRole
      : typeof role === 'string'
      ? role
      : null;

  /** @type {Array<{ docId?: string; subscription: Record<string, unknown> }>} */
  const targets = [];

  // 1. Include any directly passed subscription objects
  if (Array.isArray(subscriptions)) {
    for (const item of subscriptions) {
      const sub = parseSubscriptionJson(item);
      if (sub) targets.push({ subscription: sub });
    }
  }

  // 2. Look up matching pushsub_* documents in Firestore when Admin SDK is configured
  const db = await getAdminFirestore();
  if (db) {
    try {
      let uidSet = new Set(targetUids.filter((id) => !excludeUidSet.has(id)));
      const driverOnly = resolvedRole === 'driver';

      if (uidSet.size === 0 && resolvedRole && resolvedRole !== 'all') {
        const usersSnap = await db
          .collection('users')
          .where('role', '==', resolvedRole)
          .limit(200)
          .get();
        usersSnap.forEach((docSnap) => {
          if (!excludeUidSet.has(docSnap.id)) {
            uidSet.add(docSnap.id);
          }
        });
      } else if (driverOnly && uidSet.size > 0) {
        // Strictly verify explicit userIds also belong to role === 'driver'
        const usersSnap = await db
          .collection('users')
          .where('role', '==', 'driver')
          .limit(200)
          .get();
        const allowedDriverUids = new Set();
        usersSnap.forEach((docSnap) => allowedDriverUids.add(docSnap.id));
        uidSet = new Set([...uidSet].filter((id) => allowedDriverUids.has(id)));
      }

      // Exclude drivers who are currently Off Duty (DUTY:OFFLINE)
      const offlineDriverUids = new Set();
      if (driverOnly) {
        const dutySnap = await db
          .collection('agencies')
          .where('registrationNumber', '==', 'REFERRAL_CODE')
          .limit(500)
          .get();
        dutySnap.forEach((docSnap) => {
          const d = docSnap.data() || {};
          if (d.state === 'driver' && d.address === 'DUTY:OFFLINE') {
            offlineDriverUids.add(d.ownerUid);
          }
        });
        uidSet = new Set([...uidSet].filter((id) => !offlineDriverUids.has(id)));
      }

      if (uidSet.size > 0) {
        const subSnap = await db
          .collection('notifications')
          .where('category', '==', 'push_subscription')
          .limit(500)
          .get();
        subSnap.forEach((docSnap) => {
          const data = docSnap.data() || {};
          if (excludeUidSet.has(data.recipientUid)) return;
          if (!uidSet.has(data.recipientUid)) return;
          // Double-check embedded role & duty tags so supervisors/admins and offline drivers never receive alerts
          if (driverOnly && typeof data.title === 'string') {
            if (/supervisor|admin|offline/i.test(data.title)) return;
          }
          const sub = parseSubscriptionJson(data.message);
          if (sub) targets.push({ docId: docSnap.id, subscription: sub });
        });
      } else if (resolvedRole === 'all') {
        const subSnap = await db
          .collection('notifications')
          .where('category', '==', 'push_subscription')
          .limit(500)
          .get();
        subSnap.forEach((docSnap) => {
          const data = docSnap.data() || {};
          if (excludeUidSet.has(data.recipientUid)) return;
          const sub = parseSubscriptionJson(data.message);
          if (sub) targets.push({ docId: docSnap.id, subscription: sub });
        });
      }
    } catch (err) {
      console.error('Failed to query push subscriptions from Firestore:', err);
    }
  }

  // Deduplicate by endpoint so a device never gets duplicate alerts
  const seenEndpoints = new Set();
  const uniqueTargets = targets.filter((t) => {
    const ep = String(t.subscription.endpoint || '');
    if (!ep || seenEndpoints.has(ep)) return false;
    seenEndpoints.add(ep);
    return true;
  });

  if (uniqueTargets.length === 0) {
    return res.status(200).json({
      sent: 0,
      failed: 0,
      cleanedUp: 0,
      skipped: true,
      reason: 'No matching push subscriptions found.',
    });
  }

  const newRideFlag =
    Boolean(isNewRide) ||
    (typeof tag === 'string' && tag.startsWith('new-ride-')) ||
    /new ride available/i.test(title || '');

  const payload = JSON.stringify({
    title: title || 'BandiShuru',
    body: body || 'You have a new ride update.',
    url: url || '/?section=notifications',
    tag: tag || 'bandishuru-alert',
    unreadCount: typeof unreadCount === 'number' ? unreadCount : 1,
    isNewRide: newRideFlag,
    requireInteraction: Boolean(requireInteraction || newRideFlag),
  });

  const pushOptions = {
    urgency: 'high',
    TTL: 300,
  };

  const results = await Promise.allSettled(
    uniqueTargets.map((entry) =>
      webpush.sendNotification(entry.subscription, payload, pushOptions)
    )
  );

  let sent = 0;
  let failed = 0;
  let cleanedUp = 0;
  const expiredDocIds = [];
  const errorDetails = [];

  results.forEach((result, idx) => {
    if (result.status === 'fulfilled') {
      sent += 1;
    } else {
      failed += 1;
      const err = result.reason || {};
      const statusCode = err.statusCode;
      const detailBody =
        typeof err.body === 'string' && err.body.trim()
          ? err.body.trim()
          : err.message || String(err);
      errorDetails.push(
        statusCode ? `HTTP ${statusCode}: ${detailBody}` : detailBody
      );
      if ((statusCode === 410 || statusCode === 404) && uniqueTargets[idx]?.docId) {
        expiredDocIds.push(uniqueTargets[idx].docId);
      }
    }
  });

  // Automatically delete expired/invalid subscriptions (410 Gone / 404 Not Found)
  if (db && expiredDocIds.length > 0) {
    const deletions = await Promise.allSettled(
      expiredDocIds.map((docId) => db.collection('notifications').doc(docId).delete())
    );
    cleanedUp = deletions.filter((d) => d.status === 'fulfilled').length;
  }

  return res.status(200).json({
    sent,
    failed,
    cleanedUp,
    ...(errorDetails.length > 0 ? { errorDetail: errorDetails.join(' | ') } : {}),
  });
}
