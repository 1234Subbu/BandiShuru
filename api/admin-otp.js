import crypto from 'crypto';

const DEFAULT_DATABASE_ID = 'ai-studio-e8708cfa-2e08-44d9-8b7c-10f38e9732d5';
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const usedNoncesMemory = new Set();

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function signPayload(payloadBase64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadBase64).digest('hex');
}

async function getFirebaseAdmin() {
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
    const [{ initializeApp, getApps, cert }, { getAuth }, { getFirestore }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/auth'),
      import('firebase-admin/firestore'),
    ]);
    const app = getApps().length
      ? getApps()[0]
      : initializeApp({ credential: cert(serviceAccount) });
    const databaseId = process.env.FIRESTORE_DATABASE_ID || DEFAULT_DATABASE_ID;
    return {
      auth: getAuth(app),
      db: getFirestore(app, databaseId),
    };
  } catch (err) {
    console.warn('firebase-admin unavailable:', err?.message || err);
    return null;
  }
}

async function verifyCallerIsAdmin(idToken, expectedEmail) {
  const adminSdk = await getFirebaseAdmin();
  if (!adminSdk) {
    return { verifiedBySdk: false, db: null, ok: true };
  }
  if (!idToken || typeof idToken !== 'string') {
    return { verifiedBySdk: true, db: adminSdk.db, ok: false, error: 'Missing Firebase ID token.' };
  }
  try {
    const decoded = await adminSdk.auth.verifyIdToken(idToken);
    const tokenEmail = (decoded.email || '').trim().toLowerCase();
    if (!tokenEmail || tokenEmail !== expectedEmail) {
      return {
        verifiedBySdk: true,
        db: adminSdk.db,
        ok: false,
        error: 'Token email does not match requested admin email.',
      };
    }

    // Verify database role === 'admin' (or admins/{uid} doc) — never hardcoded emails
    const [adminDoc, userDoc] = await Promise.all([
      adminSdk.db.collection('admins').doc(decoded.uid).get(),
      adminSdk.db.collection('users').doc(decoded.uid).get(),
    ]);
    const isAdmin =
      adminDoc.exists || (userDoc.exists && userDoc.data()?.role === 'admin');
    if (!isAdmin) {
      return {
        verifiedBySdk: true,
        db: adminSdk.db,
        ok: false,
        error: 'Admin privileges required.',
      };
    }
    return { verifiedBySdk: true, db: adminSdk.db, ok: true, uid: decoded.uid };
  } catch (err) {
    return {
      verifiedBySdk: true,
      db: adminSdk.db,
      ok: false,
      error: 'Invalid or expired authentication session.',
    };
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const secret = process.env.ADMIN_OTP_SECRET;
  const resendApiKey = process.env.RESEND_API_KEY;
  const fromEmail =
    process.env.ADMIN_OTP_FROM_EMAIL || 'BandiShuru Security <onboarding@resend.dev>';

  const { action, email, otp, token, idToken } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ error: 'A valid registered admin email is required.' });
  }

  if (!secret || secret.length < 16) {
    return res.status(503).json({
      error:
        'Server OTP secret is not configured. Add ADMIN_OTP_SECRET (min 16 characters) in Vercel environment variables.',
    });
  }

  const adminCheck = await verifyCallerIsAdmin(idToken, normalizedEmail);
  if (!adminCheck.ok) {
    return res.status(403).json({ error: adminCheck.error || 'Forbidden.' });
  }

  // ------------------------------------------------------------------
  // STEP 1: Generate & Send 6-Digit Time-Limited OTP
  // ------------------------------------------------------------------
  if (action === 'send') {
    if (!resendApiKey) {
      return res.status(503).json({
        error:
          'Email OTP delivery is not configured yet. Add RESEND_API_KEY and ADMIN_OTP_FROM_EMAIL in Vercel environment variables.',
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const nonce = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + OTP_TTL_MS;
    const otpHash = sha256Hex(`${normalizedEmail}:${nonce}:${expiresAt}:${code}:${secret}`);

    const payload = {
      email: normalizedEmail,
      nonce,
      expiresAt,
      otpHash,
    };
    const payloadBase64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = signPayload(payloadBase64, secret);
    const signedToken = `${payloadBase64}.${signature}`;

    try {
      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [normalizedEmail],
          subject: 'BandiShuru Admin Password Verification Code',
          html: `
            <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;">
              <h2 style="margin:0 0 8px;color:#0A192F;font-size:20px;">Admin Password Update</h2>
              <p style="margin:0 0 16px;color:#475569;font-size:14px;">Use this 6-digit verification code to confirm your password update in BandiShuru:</p>
              <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#0A192F;background:#f1f5f9;padding:16px;border-radius:12px;text-align:center;font-family:monospace;">
                ${code}
              </div>
              <p style="margin:16px 0 0;color:#64748b;font-size:12px;">This code expires in <strong>5 minutes</strong>. If you did not request this change, ignore this email and review your admin account immediately.</p>
            </div>
          `,
          text: `Your BandiShuru admin password verification code is: ${code}. It expires in 5 minutes.`,
        }),
      });

      if (!emailRes.ok) {
        const errText = await emailRes.text().catch(() => '');
        console.error('Resend email send failed:', emailRes.status, errText);
        return res.status(502).json({
          error: 'Could not deliver OTP email. Verify your RESEND_API_KEY and sender domain.',
        });
      }
    } catch (err) {
      console.error('OTP email request error:', err);
      return res.status(502).json({ error: 'Network error while sending verification OTP email.' });
    }

    return res.status(200).json({
      ok: true,
      token: signedToken,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    });
  }

  // ------------------------------------------------------------------
  // STEP 2: Verify OTP & Invalidate Used Token
  // ------------------------------------------------------------------
  if (action === 'verify') {
    const cleanOtp = typeof otp === 'string' ? otp.trim() : '';
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ error: 'Enter a valid 6-digit verification OTP.' });
    }
    if (!token || typeof token !== 'string' || !token.includes('.')) {
      return res.status(400).json({ error: 'Missing verification session. Request a new OTP.' });
    }

    const [payloadBase64, providedSig] = token.split('.');
    const expectedSig = signPayload(payloadBase64, secret);
    if (!safeEqualHex(providedSig, expectedSig)) {
      return res.status(400).json({ error: 'Invalid verification token. Request a new OTP.' });
    }

    let payload;
    try {
      payload = JSON.parse(Buffer.from(payloadBase64, 'base64url').toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Malformed verification token.' });
    }

    if (payload.email !== normalizedEmail) {
      return res.status(400).json({ error: 'Verification OTP does not match this account.' });
    }

    if (typeof payload.expiresAt !== 'number' || Date.now() > payload.expiresAt) {
      return res.status(400).json({ error: 'OTP has expired. Please request a new code.' });
    }

    const nonceKey = sha256Hex(`nonce:${payload.nonce}`);
    if (usedNoncesMemory.has(nonceKey)) {
      return res.status(400).json({ error: 'This OTP has already been used. Request a new code.' });
    }
    if (adminCheck.db) {
      try {
        const usedDoc = await adminCheck.db.collection('admin_otp_used').doc(nonceKey).get();
        if (usedDoc.exists) {
          return res.status(400).json({ error: 'This OTP has already been used. Request a new code.' });
        }
      } catch {
        // Ignore optional persistence lookup failure
      }
    }

    const expectedOtpHash = sha256Hex(
      `${normalizedEmail}:${payload.nonce}:${payload.expiresAt}:${cleanOtp}:${secret}`
    );
    if (!safeEqualHex(expectedOtpHash, payload.otpHash)) {
      return res.status(400).json({ error: 'Incorrect 6-digit OTP. Please try again.' });
    }

    // Invalidate OTP immediately so it cannot be replayed
    usedNoncesMemory.add(nonceKey);
    if (usedNoncesMemory.size > 500) {
      const first = usedNoncesMemory.values().next().value;
      if (first) usedNoncesMemory.delete(first);
    }
    if (adminCheck.db) {
      try {
        await adminCheck.db.collection('admin_otp_used').doc(nonceKey).set({
          usedAt: Date.now(),
          expiresAt: payload.expiresAt,
        });
      } catch {
        // Ignore optional persistence failure
      }
    }

    return res.status(200).json({ ok: true, verified: true });
  }

  return res.status(400).json({ error: 'Unsupported action. Use "send" or "verify".' });
}
