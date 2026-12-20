import React, { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  CarFront,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { BrandConfig } from '../config/brand';
import { BrandMark, BrandWordmark } from './BrandMark';
import { UserManualVideos } from './UserManualVideos';
import type { AppUser } from '../types/fleet';
import {
  signInWithGooglePopup,
  signInEmail,
  registerEmail,
  resetEmailPassword,
  logOutUser,
} from '../lib/firebase';
import {
  registerDriverAccount,
  registerSupervisorAccount,
} from '../services/fleetService';

interface AuthPortalProps {
  brand: BrandConfig;
  firebaseUser: FirebaseUser | null;
  appUser: AppUser | null;
  onProfileCreated: (user: AppUser) => void;
}

const HERO_IMG = '/src/assets/images/hero_fleet_operations_1797336256696.jpg';
const SUPERVISOR_IMG = '/src/assets/images/supervisor_dispatch_1797336259887.jpg';
const DRIVER_IMG = '/src/assets/images/driver_executive_van_1797336258593.jpg';

const GoogleLogo = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z"
    />
  </svg>
);

export const AuthPortal: React.FC<AuthPortalProps> = ({
  brand,
  firebaseUser,
  appUser,
  onProfileCreated,
}) => {
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [selectedRole, setSelectedRole] = useState<'supervisor' | 'driver'>('supervisor');
  const [forgotMode, setForgotMode] = useState(false);
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [supImgFailed, setSupImgFailed] = useState(false);
  const [drvImgFailed, setDrvImgFailed] = useState(false);

  const [referralCode, setReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('ref')?.toUpperCase() || '';
  });

  const [supForm, setSupForm] = useState({
    fullName: firebaseUser?.displayName || '',
    mobile: '',
    email: firebaseUser?.email || '',
    agencyName: '',
    agencyAddress: '',
    city: '',
    state: '',
    registrationNumber: '',
  });

  const [drvForm, setDrvForm] = useState({
    fullName: firebaseUser?.displayName || '',
    mobile: '',
    email: firebaseUser?.email || '',
    residentialCity: '',
    licenceNumber: '',
    experienceYears: '3',
    licenceDocumentRef: '',
  });

  useEffect(() => {
    if (!firebaseUser) return;
    setSupForm((prev) => ({
      ...prev,
      fullName: prev.fullName || firebaseUser.displayName || '',
      email: prev.email || firebaseUser.email || '',
    }));
    setDrvForm((prev) => ({
      ...prev,
      fullName: prev.fullName || firebaseUser.displayName || '',
      email: prev.email || firebaseUser.email || '',
    }));
  }, [firebaseUser]);

  const handleGoogleAuth = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const raw = err instanceof Error ? err.message : '';
      if (code === 'auth/unauthorized-domain' || raw.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setErrorMsg(
          `Google Sign-In is blocked for "${host}". Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, or sign in with Email & Password below.`
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Google sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('Your browser blocked the Google sign-in popup. Please allow popups and try again.');
      } else {
        setErrorMsg(raw || 'Google sign-in failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (forgotMode) {
      if (!emailInput.includes('@')) {
        setErrorMsg('Enter your registered email address to receive a password reset link.');
        return;
      }
      setLoading(true);
      try {
        await resetEmailPassword(emailInput.trim());
        setInfoMsg('Password reset link sent if this email is registered.');
        setForgotMode(false);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not send password reset email.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!emailInput.includes('@') || passwordInput.length < 6) {
      setErrorMsg('Enter a valid email address and a password of at least 6 characters.');
      return;
    }

    if (authTab === 'signup' && passwordInput !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (authTab === 'signin') {
        await signInEmail(emailInput.trim(), passwordInput);
      } else {
        await registerEmail(emailInput.trim(), passwordInput);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setErrorMsg(
          'Email/Password login is not enabled in the Firebase Console Authentication settings. Enable Email/Password in Firebase Console or use "Continue with Google" above.'
        );
      } else if (
        msg.includes('invalid-credential') ||
        msg.includes('user-not-found') ||
        msg.includes('wrong-password')
      ) {
        setErrorMsg(
          'Invalid email or password. If you have not registered this email yet, switch to the Sign Up tab first.'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSupervisorOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setErrorMsg('');
    if (
      supForm.fullName.trim().length < 2 ||
      supForm.mobile.trim().length < 7 ||
      supForm.agencyName.trim().length < 2 ||
      supForm.city.trim().length < 2 ||
      supForm.state.trim().length < 2
    ) {
      setErrorMsg(
        'Complete all required fields (2+ chars for name, company name, city, state; 7+ digits for mobile).'
      );
      return;
    }
    setLoading(true);
    try {
      const user = await registerSupervisorAccount({
        uid: firebaseUser.uid,
        email: firebaseUser.email || supForm.email,
        fullName: supForm.fullName,
        mobile: supForm.mobile,
        agencyName: supForm.agencyName,
        agencyAddress: supForm.agencyAddress,
        city: supForm.city,
        state: supForm.state,
        registrationNumber: supForm.registrationNumber,
        referralCode: referralCode.trim() || undefined,
      });
      onProfileCreated(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDriverOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setErrorMsg('');
    if (
      drvForm.fullName.trim().length < 2 ||
      drvForm.mobile.trim().length < 7 ||
      drvForm.residentialCity.trim().length < 2
    ) {
      setErrorMsg(
        'Complete all required fields (2+ characters for name & city, and 7+ digit mobile).'
      );
      return;
    }
    setLoading(true);
    try {
      const user = await registerDriverAccount({
        uid: firebaseUser.uid,
        email: firebaseUser.email || drvForm.email,
        fullName: drvForm.fullName,
        mobile: drvForm.mobile,
        residentialCity: drvForm.residentialCity,
        licenceNumber: drvForm.licenceNumber,
        experienceYears: Number(drvForm.experienceYears) || 0,
        licenceDocumentRef: drvForm.licenceDocumentRef,
        referralCode: referralCode.trim() || undefined,
      });
      onProfileCreated(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Driver registration failed.');
    } finally {
      setLoading(false);
    }
  };

  // Case 1: Account Restricted by Admin
  if (firebaseUser && appUser && appUser.verificationStatus !== 'verified') {
    const statusMap = {
      pending: {
        title: 'Account Activation Pending',
        desc: 'Your account is awaiting activation.',
        icon: Clock,
        tone: 'bg-amber-50 text-amber-800 border-amber-200',
      },
      rejected: {
        title: 'Account Access Declined',
        desc: 'Your account access was declined by an administrator.',
        icon: ShieldAlert,
        tone: 'bg-red-50 text-red-800 border-red-200',
      },
      suspended: {
        title: 'Account Suspended',
        desc: 'This account has been suspended by an administrator and cannot access ride matching.',
        icon: Lock,
        tone: 'bg-red-50 text-red-800 border-red-200',
      },
    }[appUser.verificationStatus];

    const Icon = statusMap.icon;

    return (
      <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-lg w-full surface-card rounded-2xl p-8"
        >
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold mb-4 ${statusMap.tone}`}
          >
            <Icon className="w-4 h-4" />
            <span className="capitalize">Status: {appUser.verificationStatus}</span>
          </div>
          <h1 className="text-2xl font-bold text-[#0F172A] mb-2">{statusMap.title}</h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">{statusMap.desc}</p>

          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 text-sm space-y-2 mb-6">
            <p className="flex justify-between gap-4">
              <span className="text-slate-500">Name</span>
              <span className="font-semibold text-[#0F172A]">{appUser.fullName}</span>
            </p>
            <p className="flex justify-between gap-4">
              <span className="text-slate-500">Email</span>
              <span className="font-medium text-[#0F172A]">{appUser.email}</span>
            </p>
            <p className="flex justify-between gap-4">
              <span className="text-slate-500">Role</span>
              <span className="font-medium capitalize text-[#0F172A]">{appUser.role}</span>
            </p>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => logOutUser()}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0A192F] hover:bg-[#132C52] rounded-xl shadow-sm"
            >
              Sign out
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  // Case 2: Authenticated Firebase user completing initial Supervisor or Driver profile
  if (firebaseUser && !appUser) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 sm:p-8">
        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-2xl w-full surface-card rounded-2xl overflow-hidden"
        >
          <div className="bg-gradient-to-r from-[#081529] via-[#0F2747] to-[#0C4A6E] text-white px-6 sm:px-8 py-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandMark size="lg" brandName={brand.brandName} className="ring-white/20" />
              <div>
                <span className="font-display text-lg font-extrabold tracking-[-0.025em] block">
                  <BrandWordmark brandName={brand.brandName} tone="dark" />
                </span>
                <p className="text-xs text-sky-200/85">{firebaseUser.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => logOutUser()}
              className="px-3.5 py-1.5 text-xs font-semibold text-white/90 bg-white/10 hover:bg-white/20 rounded-xl border border-white/15"
            >
              Sign out
            </button>
          </div>

          <div className="p-6 sm:p-8">
            <h1 className="text-2xl font-bold text-[#0F172A]">Complete Your Account Setup</h1>
            <p className="text-sm text-slate-600 mt-1 mb-6">
              Select your workspace role to activate immediately and open the live dispatch board.
            </p>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-4 mb-5">
              <motion.button
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                type="button"
                onClick={() => setSelectedRole('supervisor')}
                className={`group rounded-xl border text-left overflow-hidden transition-all flex flex-col ${
                  selectedRole === 'supervisor'
                    ? 'border-[#0284C7] bg-sky-50/50 ring-2 ring-[#0284C7]/20 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="h-20 sm:h-24 w-full relative overflow-hidden bg-slate-900">
                  {!supImgFailed ? (
                    <img
                      src={SUPERVISOR_IMG}
                      alt="Travel agency dispatch coordination"
                      referrerPolicy="no-referrer"
                      onError={() => setSupImgFailed(true)}
                      className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#0A192F] to-[#0284C7]" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0A192F]/85 via-[#0A192F]/35 to-transparent" />
                  <div className="absolute bottom-2 left-2.5 flex items-center gap-1.5 text-white">
                    <Building2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                    <span className="text-[11px] sm:text-xs font-semibold truncate">Agency</span>
                  </div>
                </div>
                <div className="p-2.5 sm:p-4 flex-1">
                  <p className="text-xs sm:text-sm font-bold text-[#0F172A] leading-snug">
                    Travel Agency / Supervisor
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 mt-1 leading-snug hidden sm:block">
                    Post ride requirements, view available rides, and approve vehicle offers.
                  </p>
                </div>
              </motion.button>

              <motion.button
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                type="button"
                onClick={() => setSelectedRole('driver')}
                className={`group rounded-xl border text-left overflow-hidden transition-all flex flex-col ${
                  selectedRole === 'driver'
                    ? 'border-[#0284C7] bg-sky-50/50 ring-2 ring-[#0284C7]/20 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="h-20 sm:h-24 w-full relative overflow-hidden bg-slate-900">
                  {!drvImgFailed ? (
                    <img
                      src={DRIVER_IMG}
                      alt="Executive employee transport vehicle"
                      referrerPolicy="no-referrer"
                      onError={() => setDrvImgFailed(true)}
                      className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#0A192F] to-[#0284C7]" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0A192F]/85 via-[#0A192F]/35 to-transparent" />
                  <div className="absolute bottom-2 left-2.5 flex items-center gap-1.5 text-white">
                    <CarFront className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                    <span className="text-[11px] sm:text-xs font-semibold truncate">Driver</span>
                  </div>
                </div>
                <div className="p-2.5 sm:p-4 flex-1">
                  <p className="text-xs sm:text-sm font-bold text-[#0F172A] leading-snug">
                    Independent Driver / Fleet Owner
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 mt-1 leading-snug hidden sm:block">
                    View available rides, submit vehicle offers, and complete trips.
                  </p>
                </div>
              </motion.button>
            </div>

            {errorMsg && (
              <div className="p-3.5 mb-4 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl">
                {errorMsg}
              </div>
            )}

            <AnimatePresence mode="wait">
              {selectedRole === 'supervisor' ? (
                <motion.form
                  key="sup-form"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.17 }}
                  onSubmit={handleSupervisorOnboarding}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={supForm.fullName}
                        onChange={(e) => setSupForm({ ...supForm, fullName: e.target.value })}
                        placeholder="Full name"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Mobile Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={supForm.mobile}
                        onChange={(e) => setSupForm({ ...supForm, mobile: e.target.value })}
                        placeholder="9849011223"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Company Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={supForm.agencyName}
                        onChange={(e) => setSupForm({ ...supForm, agencyName: e.target.value })}
                        placeholder="e.g., Deccan Corporate Mobility"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Registration / GST #
                      </label>
                      <input
                        type="text"
                        value={supForm.registrationNumber}
                        onChange={(e) =>
                          setSupForm({ ...supForm, registrationNumber: e.target.value })
                        }
                        placeholder="Optional"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Office Address *
                    </label>
                    <input
                      type="text"
                      required
                      value={supForm.agencyAddress}
                      onChange={(e) => setSupForm({ ...supForm, agencyAddress: e.target.value })}
                      placeholder="Street address, landmark"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        City *
                      </label>
                      <input
                        type="text"
                        required
                        value={supForm.city}
                        onChange={(e) => setSupForm({ ...supForm, city: e.target.value })}
                        placeholder="Hyderabad"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        State *
                      </label>
                      <input
                        type="text"
                        required
                        value={supForm.state}
                        onChange={(e) => setSupForm({ ...supForm, state: e.target.value })}
                        placeholder="Telangana"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Referral Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="e.g., RAMESH482"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-num uppercase input-field"
                    />
                  </div>

                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.99 }}
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[46px] py-3 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#12305A] to-[#0284C7] rounded-xl hover:opacity-95 shadow-md shadow-sky-950/15 disabled:opacity-60"
                  >
                    <span>{loading ? 'Activating Account...' : 'Continue to Dashboard'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </motion.form>
              ) : (
                <motion.form
                  key="drv-form"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.17 }}
                  onSubmit={handleDriverOnboarding}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={drvForm.fullName}
                        onChange={(e) => setDrvForm({ ...drvForm, fullName: e.target.value })}
                        placeholder="Full name"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Mobile Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={drvForm.mobile}
                        onChange={(e) => setDrvForm({ ...drvForm, mobile: e.target.value })}
                        placeholder="9849022334"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Residential City *
                      </label>
                      <input
                        type="text"
                        required
                        value={drvForm.residentialCity}
                        onChange={(e) =>
                          setDrvForm({ ...drvForm, residentialCity: e.target.value })
                        }
                        placeholder="Hyderabad"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Driving Experience (Years) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        required
                        value={drvForm.experienceYears}
                        onChange={(e) =>
                          setDrvForm({ ...drvForm, experienceYears: e.target.value })
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-num input-field"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Driving Licence Number (Optional)
                      </label>
                      <input
                        type="text"
                        value={drvForm.licenceNumber}
                        onChange={(e) => setDrvForm({ ...drvForm, licenceNumber: e.target.value })}
                        placeholder="Optional — e.g., TS09 20180045210"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Licence Reference / Badge
                      </label>
                      <input
                        type="text"
                        value={drvForm.licenceDocumentRef}
                        onChange={(e) =>
                          setDrvForm({ ...drvForm, licenceDocumentRef: e.target.value })
                        }
                        placeholder="Optional badge / ref"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Referral Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="e.g., RAMESH482"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-num uppercase input-field"
                    />
                  </div>

                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.99 }}
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[46px] py-3 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#12305A] to-[#0284C7] rounded-xl hover:opacity-95 shadow-md shadow-sky-950/15 disabled:opacity-60"
                  >
                    <span>{loading ? 'Activating Account...' : 'Continue to Dashboard'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    );
  }

  // Case 3: Sign In / Sign Up Landing Split
  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Left Brand & Executive Showcase (below auth card on stacked screens) */}
      <aside className="order-2 lg:order-1 lg:w-[48%] relative bg-[#071426] text-white flex flex-col justify-between p-8 sm:p-12 lg:p-14 overflow-hidden">
        {!heroImgFailed && (
          <img
            src={HERO_IMG}
            alt="Commercial fleet operations staging bay"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-30 scale-[1.03]"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-br from-[#061222]/92 via-[#0B2242]/82 to-[#093257]/90"
          aria-hidden="true"
        />
        <div
          className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-sky-500/15 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 hidden lg:flex items-center gap-3"
        >
          <BrandMark size="lg" brandName={brand.brandName} className="ring-white/20 shadow-md" />
          <p className="font-display text-2xl font-extrabold tracking-[-0.025em] text-white">
            <BrandWordmark brandName={brand.brandName} tone="dark" />
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 my-10 lg:my-0 space-y-6 max-w-lg"
        >
          <p className="text-xs font-semibold text-sky-300 tracking-wide">
            B2B Fleet Dispatch &amp; Route Coordination
          </p>

          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-[1.14]">
            Connect agencies and fleet drivers in real time.
          </h1>
          <p className="text-sm sm:text-base text-slate-200/90 leading-relaxed">
            Publish employee ride requirements, inspect live route demand, compare vehicle quotes,
            and assign drivers cleanly from one unified operations desk.
          </p>

          <div className="space-y-3.5 pt-6 border-t border-white/15 text-sm text-slate-100">
            <div className="flex items-start gap-3">
              <span className="font-mono-num text-xs font-bold text-sky-300 mt-0.5">01.</span>
              <p>Sign in or create an account with Google or Email.</p>
            </div>
            <div className="flex items-start gap-3">
              <span className="font-mono-num text-xs font-bold text-sky-300 mt-0.5">02.</span>
              <p>Inspect live available rides and employee pickup routes immediately.</p>
            </div>
            <div className="flex items-start gap-3">
              <span className="font-mono-num text-xs font-bold text-sky-300 mt-0.5">03.</span>
              <p>Post requirements, submit vehicle quotes, and track trip milestones.</p>
            </div>
          </div>
        </motion.div>

        <div className="relative z-10 text-xs text-slate-300/85 pt-5 border-t border-white/15 flex items-center justify-between gap-4">
          <span>{brand.brandName} · B2B Vehicle Sharing &amp; Employee Mobility</span>
          <span className="font-mono-num text-sky-300/90">Real-Time Dispatch</span>
        </div>
      </aside>

      {/* Right Authentication Card (above showcase on stacked screens) */}
      <main className="order-1 lg:order-2 flex-1 flex flex-col items-center justify-center p-5 sm:p-10 lg:p-14">
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="lg:hidden flex items-center justify-center gap-3 mb-6"
        >
          <BrandMark size="lg" brandName={brand.brandName} className="shadow-md" />
          <p className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#0A192F]">
            <BrandWordmark brandName={brand.brandName} tone="light" />
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-md w-full surface-card rounded-2xl p-6 sm:p-8"
        >
          {/* Segmented Switch: Sign In | Sign Up */}
          <div className="relative flex p-1 bg-slate-100 rounded-xl mb-6 border border-slate-200/70">
            {(['signin', 'signup'] as const).map((tabKey) => {
              const active = authTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => {
                    setAuthTab(tabKey);
                    setForgotMode(false);
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className={`relative z-10 flex-1 py-2.5 text-sm font-semibold rounded-lg whitespace-nowrap transition-colors ${
                    active ? 'text-[#0A192F]' : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="authTabIndicator"
                      transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-sm border border-slate-200/70 -z-10"
                    />
                  )}
                  {tabKey === 'signin' ? 'Sign In' : 'Sign Up'}
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={`${authTab}-${forgotMode}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              <div className="mb-5">
                <h2 className="text-2xl font-bold text-[#0F172A]">
                  {forgotMode
                    ? 'Reset Password'
                    : authTab === 'signin'
                    ? 'Welcome back'
                    : 'Create your account'}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  {forgotMode
                    ? 'Enter your email address to receive a password reset link.'
                    : authTab === 'signin'
                    ? 'Sign in to view available rides and manage your fleet.'
                    : 'Register directly with Google or email to start dispatching immediately.'}
                </p>
              </div>

              {errorMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-3.5 mb-4 text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl"
                >
                  {errorMsg}
                </motion.div>
              )}
              {infoMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-3.5 mb-4 text-xs sm:text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </motion.div>
              )}

              {!forgotMode && (
                <>
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.99 }}
                    type="button"
                    disabled={loading}
                    onClick={handleGoogleAuth}
                    className="w-full min-h-[46px] py-2.5 px-4 flex items-center justify-center gap-2.5 text-sm font-semibold text-[#0F172A] bg-white border border-slate-300 rounded-xl hover:border-sky-300 hover:bg-slate-50/70 shadow-xs disabled:opacity-60"
                  >
                    <GoogleLogo />
                    <span>
                      {loading
                        ? 'Connecting...'
                        : authTab === 'signin'
                        ? 'Continue with Google'
                        : 'Sign up with Google'}
                    </span>
                  </motion.button>

                  <div className="my-5 flex items-center gap-3">
                    <div className="flex-1 h-px bg-slate-200" />
                    <span className="text-xs font-medium text-slate-400">or with email</span>
                    <div className="flex-1 h-px bg-slate-200" />
                  </div>
                </>
              )}

              <form onSubmit={handleEmailAuth} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                  />
                </div>

                {!forgotMode && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        Password
                      </label>
                      {authTab === 'signin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setForgotMode(true);
                            setErrorMsg('');
                            setInfoMsg('');
                          }}
                          className="text-xs font-semibold text-[#0284C7] hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm input-field"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        title={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-[#0284C7] hover:bg-slate-100"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {authTab === 'signup' && !forgotMode && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm input-field"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-[#0284C7] hover:bg-slate-100"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <motion.button
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.99 }}
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] py-2.5 px-4 flex items-center justify-center gap-2 text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#13335D] to-[#0284C7] rounded-xl hover:opacity-95 shadow-md shadow-sky-950/15 disabled:opacity-60"
                >
                  <span>
                    {forgotMode
                      ? 'Send Reset Link'
                      : authTab === 'signin'
                      ? 'Sign In'
                      : 'Create Account'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </motion.button>

                {forgotMode && (
                  <button
                    type="button"
                    onClick={() => setForgotMode(false)}
                    className="w-full py-1.5 text-xs font-medium text-slate-600 hover:text-[#0F172A]"
                  >
                    Back to Sign In
                  </button>
                )}
              </form>
            </motion.div>
          </AnimatePresence>

          <p className="text-xs text-slate-500 text-center mt-6 leading-relaxed">
            By continuing, you agree to {brand.brandName}&apos;s{' '}
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              className="font-semibold text-[#0A192F] underline underline-offset-2 hover:text-[#0284C7]"
            >
              Terms of Service
            </button>{' '}
            and{' '}
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              className="font-semibold text-[#0A192F] underline underline-offset-2 hover:text-[#0284C7]"
            >
              Privacy Policy
            </button>
            .
          </p>
        </motion.div>
        <div className="mt-5 w-full max-w-md">
          <UserManualVideos />
        </div>
      </main>

      {/* Terms / Privacy Modal */}
      <AnimatePresence>
        {legalDoc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setLegalDoc(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl"
            >
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-lg font-bold text-[#0F172A]">
                  {legalDoc === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
                </h3>
                <button
                  type="button"
                  onClick={() => setLegalDoc(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 text-sm text-slate-600 space-y-3 leading-relaxed max-h-[60vh] overflow-y-auto">
                {legalDoc === 'terms' ? (
                  <>
                    <p>
                      {brand.brandName} operates as a B2B vehicle coordination platform connecting
                      authorized travel agency supervisors, fleet operators, and commercial drivers.
                    </p>
                    <p>
                      Supervisors confirm they have employee authorization before publishing contact
                      and pickup records. Drivers and operators must hold valid commercial permits,
                      licences, and insurance for offered vehicles.
                    </p>
                    <p>
                      Once a supervisor confirms a vehicle assignment, both parties commit to
                      executing the trip schedule and payment terms transparently.
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      {brand.brandName} protects employee personal information using two-tier access
                      controls. Individual employee names and phone numbers are never displayed on
                      public or marketplace summary cards.
                    </p>
                    <p>
                      Employee contact details are accessible only to authenticated, verified
                      platform partners opening a requirement for fulfillment, and all manifest views
                      are recorded in platform audit logs.
                    </p>
                  </>
                )}
              </div>
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end">
                <button
                  type="button"
                  onClick={() => setLegalDoc(null)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-lg hover:bg-[#132C52]"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
