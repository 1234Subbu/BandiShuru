import React, { useEffect, useMemo, useState } from 'react';
import { updatePassword } from 'firebase/auth';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MailCheck,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import type { AppUser } from '../types/fleet';

interface AdminPasswordSecurityCardProps {
  currentUser: AppUser;
  onSuccessToast?: (msg: string) => void;
}

export const AdminPasswordSecurityCard: React.FC<AdminPasswordSecurityCardProps> = ({
  currentUser,
  onSuccessToast,
}) => {
  const [step, setStep] = useState<'send' | 'verify'>('send');
  const [otpToken, setOtpToken] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);

  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!expiresAtMs) {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setRemainingSec(diff);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAtMs]);

  const rules = useMemo(
    () => [
      { label: 'At least 10 characters', ok: newPassword.length >= 10 },
      { label: 'Uppercase letter (A-Z)', ok: /[A-Z]/.test(newPassword) },
      { label: 'Lowercase letter (a-z)', ok: /[a-z]/.test(newPassword) },
      { label: 'Number (0-9)', ok: /\d/.test(newPassword) },
      { label: 'Special character (!@#$%...)', ok: /[^A-Za-z0-9]/.test(newPassword) },
    ],
    [newPassword]
  );

  // Strictly hidden for Drivers and Supervisors
  if (currentUser.role !== 'admin') return null;

  const isPasswordStrong = rules.every((r) => r.ok);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleSendOtp = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const res = await fetch('/api/admin-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          email: currentUser.email,
          idToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        setErrorMsg(data?.error || 'Could not send verification OTP. Please try again.');
        return;
      }
      setOtpToken(data.token);
      setExpiresAtMs(Date.now() + (Number(data.expiresInSeconds) || 300) * 1000);
      setOtpCode('');
      setStep('verify');
      setSuccessMsg(`A 6-digit verification OTP has been sent to ${currentUser.email}.`);
    } catch {
      setErrorMsg('Unable to reach the OTP verification endpoint. Check your deployment.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg('Please enter the 6-digit Email OTP.');
      return;
    }
    if (!otpToken || remainingSec <= 0) {
      setErrorMsg('This OTP has expired. Request a new verification code.');
      return;
    }
    if (!isPasswordStrong) {
      setErrorMsg('New password does not meet all strength requirements.');
      return;
    }
    if (!passwordsMatch) {
      setErrorMsg('New Password and Confirm Password must match.');
      return;
    }
    if (!auth.currentUser) {
      setErrorMsg('Your session has expired. Sign in again and retry.');
      return;
    }

    setBusy(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const verifyRes = await fetch('/api/admin-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          email: currentUser.email,
          otp: cleanOtp,
          token: otpToken,
          idToken,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || !verifyData?.verified) {
        setErrorMsg(verifyData?.error || 'OTP verification failed. Please check the code.');
        return;
      }

      await updatePassword(auth.currentUser, newPassword);

      // Invalidate used OTP and clear sensitive inputs immediately
      setOtpToken(null);
      setExpiresAtMs(null);
      setOtpCode('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('send');

      const msg = 'Admin password updated securely with Email OTP verification.';
      setSuccessMsg(msg);
      onSuccessToast?.(msg);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/requires-recent-login') {
        setErrorMsg(
          'For security, Firebase requires a fresh sign-in before changing your password. Please sign out, sign back in, and retry.'
        );
      } else if (code === 'auth/weak-password') {
        setErrorMsg('Firebase rejected the password as too weak. Choose a stronger password.');
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not update admin password. Please try again.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const mins = Math.floor(remainingSec / 60);
  const secs = String(remainingSec % 60).padStart(2, '0');

  return (
    <div className="surface-card rounded-2xl p-5 max-w-xl space-y-4 border border-slate-200">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0A192F] text-emerald-400 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">🔒 Update Admin Password</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Protected by 2-step Email OTP verification sent to your registered admin email.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold whitespace-nowrap">
          <ShieldCheck className="w-3 h-3" />
          Admin Only
        </span>
      </div>

      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-500">Registered Admin Email</span>
        <span className="font-mono-num font-semibold text-[#0F172A]">{currentUser.email}</span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {step === 'send' ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            <strong>Step 1:</strong> Request a time-limited 6-digit verification code (valid for 5
            minutes) before entering a new password.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleSendOtp}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-[#0A192F] hover:bg-[#132C52] disabled:opacity-60 rounded-xl transition-colors"
          >
            <MailCheck className="w-4 h-4" />
            {busy ? 'Sending OTP...' : 'Send Verification OTP'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleVerifyAndUpdate} className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#0F172A]">Step 2: Verify OTP &amp; Set Password</span>
            <span
              className={`font-mono-num font-bold ${
                remainingSec > 60 ? 'text-emerald-700' : 'text-red-600'
              }`}
            >
              {remainingSec > 0 ? `Expires in ${mins}:${secs}` : 'OTP Expired'}
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              6-Digit Email OTP
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit code"
              className="w-full px-3 py-2 text-sm font-mono-num tracking-[0.3em] input-field"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700">
                New Strong Password
              </label>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#0F172A]"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPasswords ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 10 characters"
              className="w-full px-3 py-2 text-sm input-field"
            />
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
              {rules.map((r) => (
                <div
                  key={r.label}
                  className={`flex items-center gap-1.5 text-[11px] ${
                    r.ok ? 'text-emerald-700 font-medium' : 'text-slate-400'
                  }`}
                >
                  <CheckCircle2 className={`w-3 h-3 ${r.ok ? 'text-emerald-600' : 'text-slate-300'}`} />
                  {r.label}
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Confirm New Password
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="w-full px-3 py-2 text-sm input-field"
            />
            {confirmPassword.length > 0 && !passwordsMatch && (
              <p className="text-[11px] text-red-600 mt-1">Passwords do not match.</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={busy || remainingSec <= 0 || !isPasswordStrong || !passwordsMatch}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              {busy ? 'Verifying & Updating...' : 'Verify & Update Password'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSendOtp}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              Resend OTP
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
