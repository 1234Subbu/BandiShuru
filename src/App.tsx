import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import { auth, testFirestoreConnection } from './lib/firebase';
import { DEFAULT_BRAND_CONFIG, type BrandConfig } from './config/brand';
import {
  autoVerifyPendingAccount,
  demoteUnauthorizedAdminIfNeeded,
  ensureBootstrapAdmin,
  getBrandConfig,
  getUserProfile,
  isAuthorizedAdminEmail,
} from './services/fleetService';
import type { AppUser } from './types/fleet';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPortal } from './components/AuthPortal';
import { DashboardShell } from './components/DashboardShell';
import { BrandMark, BrandWordmark } from './components/BrandMark';

export default function App() {
  const [brand, setBrand] = useState<BrandConfig>(DEFAULT_BRAND_CONFIG);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const loadUserProfile = useCallback(async (fbUser: FirebaseUser | null) => {
    if (!fbUser) {
      setAppUser(null);
      return;
    }
    setLoadingProfile(true);
    try {
      let profile = await getUserProfile(fbUser.uid);
      if (isAuthorizedAdminEmail(fbUser.email)) {
        profile = await ensureBootstrapAdmin(
          fbUser.uid,
          fbUser.email!,
          fbUser.displayName || 'Administrator'
        );
      } else if (profile && profile.role === 'admin') {
        profile = await demoteUnauthorizedAdminIfNeeded(profile);
      }
      if (profile && profile.verificationStatus === 'pending') {
        profile = await autoVerifyPendingAccount(profile);
      }
      setAppUser(profile);
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    void getBrandConfig().then((cfg) => {
      setBrand(cfg);
      document.title = `${cfg.brandName} — B2B Vehicle Sharing & Fleet Coordination`;
    });

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      await loadUserProfile(fbUser);
      setAuthReady(true);
    });
    return unsub;
  }, [loadUserProfile]);

  const isAuthorizedDashboardUser =
    firebaseUser &&
    appUser &&
    appUser.verificationStatus === 'verified';

  const isAdminUser =
    Boolean(isAuthorizedDashboardUser) &&
    appUser?.role === 'admin' &&
    isAuthorizedAdminEmail(appUser?.email);

  useEffect(() => {
    if (!authReady || loadingProfile) return;
    if (typeof window === 'undefined') return;
    const onAdminPath = window.location.pathname.startsWith('/admin');
    if (isAdminUser && !onAdminPath) {
      window.history.replaceState(null, '', '/admin');
    } else if (!isAdminUser && onAdminPath) {
      window.history.replaceState(null, '', '/');
    }
  }, [authReady, loadingProfile, isAdminUser]);

  if (!authReady || loadingProfile) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4">
          <div className="relative flex items-center justify-center">
            <BrandMark size="xl" brandName={brand.brandName} className="shadow-lg shadow-sky-950/15" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-display text-lg font-extrabold tracking-[-0.025em] text-[#0A192F]">
              <BrandWordmark brandName={brand.brandName} tone="light" />
            </p>
            <p className="text-xs text-slate-500">Preparing {brand.brandName} workspace...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        {isAuthorizedDashboardUser ? (
          <DashboardShell
            brand={brand}
            currentUser={appUser}
            initialSection={isAdminUser ? 'admin_console' : 'overview'}
            onBrandUpdated={(b) => {
              setBrand(b);
              document.title = `${b.brandName} — B2B Vehicle Sharing & Fleet Coordination`;
            }}
            onUserUpdated={() => loadUserProfile(firebaseUser)}
          />
        ) : (
          <AuthPortal
            brand={brand}
            firebaseUser={firebaseUser}
            appUser={appUser}
            onProfileCreated={(created) => {
              setAppUser(created);
            }}
          />
        )}
      </ErrorBoundary>
    </MotionConfig>
  );
}
