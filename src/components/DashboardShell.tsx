import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Bell,
  CarFront,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  LogOut,
  Menu,
  Play,
  Plus,
  Receipt,
  Shield,
  Truck,
  UserCircle,
  X,
} from 'lucide-react';
import { BrandMark, BrandWordmark } from './BrandMark';
import { UserManualVideos } from './UserManualVideos';
import type { BrandConfig } from '../config/brand';
import {
  extractEscortInfo,
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  isRideExpiredByTime,
  parseCoinEntryFromNotif,
  type AppNotification,
  type AppUser,
  type PaymentRecord,
  type PaymentType,
  type RideRequirement,
  type TripRecord,
  type Vehicle,
  type VehicleOffer,
} from '../types/fleet';
import {
  acceptRideDirectly,
  acceptVehicleOffer,
  expireUnassignedRide,
  getMyVehicles,
  ensureUserReferralCode,
  getDriverDutyStatus,
  getOffersByPoster,
  getOffersByProvider,
  getPaymentRecordsForUser,
  getRidePassengers,
  getRideRequirementById,
  getTripsForUser,
  markNotificationsRead,
  rejectVehicleOffer,
  savePushSubscription,
  setDriverDutyStatus,
  subscribeAvailableRides,
  subscribeMyPostedRides,
  subscribeNotifications,
  subscribeOffersByPoster,
  subscribeOnlineDriversCount,
  subscribeTripsForUser,
  updateTripProgress,
  withdrawVehicleOffer,
} from '../services/fleetService';
import { formatFirestoreTime, logOutUser } from '../lib/firebase';
import {
  initNotificationAudioUnlock,
  playNotificationChime,
} from '../lib/notificationSound';
import { usePwaInstall } from '../lib/usePwaInstall';
import {
  clearAppBadgeCount,
  getPushPermissionState,
  sendTestPushNotification,
  setAppBadgeCount,
  subscribeUserToPush,
} from '../lib/webPush';
import { PostRideForm, type PostRidePrefill } from './PostRideForm';
import { AICoPilotAssistant } from './AICoPilotAssistant';
import { AvailableRidesView } from './AvailableRidesView';
import { RideDetailsView } from './RideDetailsView';
import { TripManagementView } from './TripManagementView';
import { ActiveRideModal } from './ActiveRideModal';
import { DriverRideDetailsModal } from './DriverRideDetailsModal';
import { PostRidePaymentModal } from './PostRidePaymentModal';
import { PaymentRecordsView } from './PaymentRecordsView';
import { DriverFleetView } from './DriverFleetView';
import { NotificationsView } from './NotificationsView';
import { ReferAndEarnView } from './ReferAndEarnView';
import { AdminDashboard } from './AdminDashboard';
import {
  DispatchCelebrationOverlay,
  type DispatchCelebrationData,
} from './DispatchCelebrationOverlay';

interface DashboardShellProps {
  brand: BrandConfig;
  currentUser: AppUser;
  initialSection?: NavSection;
  onBrandUpdated: (b: BrandConfig) => void;
  onUserUpdated: () => Promise<void>;
}

export type NavSection =
  | 'overview'
  | 'post_ride'
  | 'my_rides'
  | 'profile'
  | 'refer_earn'
  | 'notifications'
  | 'admin_console'
  | 'ride_details';

type MyRidesTab =
  | 'posted'
  | 'my_offers'
  | 'accepted'
  | 'assigned_trips'
  | 'completed_trips'
  | 'cancelled_trips';

type ProfileTab = 'account' | 'vehicles' | 'payments';

const HERO_BACKDROP_IMG = '/src/assets/images/hero_fleet_operations_1797336256696.jpg';

export const DashboardShell: React.FC<DashboardShellProps> = ({
  brand,
  currentUser,
  initialSection,
  onBrandUpdated,
  onUserUpdated,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const isSupervisor = currentUser.role === 'supervisor';
  const canPostRide = isSupervisor || isAdmin;

  const [section, setSection] = useState<NavSection>(() => {
    if (isAdmin) return 'admin_console';
    if (initialSection === 'admin_console' && !isAdmin) return 'overview';
    if (initialSection === 'post_ride' && !canPostRide) return 'overview';
    return initialSection || 'overview';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (section === 'admin_console' && !isAdmin) {
      setSection('overview');
      if (window.location.pathname.startsWith('/admin')) {
        window.history.replaceState(null, '', '/');
      }
      return;
    }
    if (section === 'post_ride' && !canPostRide) {
      setSection('overview');
      return;
    }
    if (isAdmin && section === 'admin_console' && window.location.pathname !== '/admin') {
      window.history.replaceState(null, '', '/admin');
    } else if (isAdmin && section !== 'admin_console' && window.location.pathname === '/admin') {
      window.history.replaceState(null, '', '/');
    }
  }, [section, isAdmin, canPostRide]);
  const [dashboardBoardTab, setDashboardBoardTab] = useState<'available' | 'active'>(() =>
    currentUser.role === 'supervisor' ? 'active' : 'available'
  );
  const [myRidesTab, setMyRidesTab] = useState<MyRidesTab>('assigned_trips');
  const [profileTab, setProfileTab] = useState<ProfileTab>('account');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Real-time Firestore subscriptions
  const [availableRides, setAvailableRides] = useState<RideRequirement[]>([]);
  const [myPostedRides, setMyPostedRides] = useState<RideRequirement[]>([]);
  const [ridesLoading, setRidesLoading] = useState(true);
  const [highlightRideId, setHighlightRideId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const expiringRideIdsRef = useRef<Set<string>>(new Set());
  const locallyAcceptedRideIdsRef = useRef<Set<string>>(new Set());
  const [dismissedOrTakenRideIds, setDismissedOrTakenRideIds] = useState<Set<string>>(
    () => new Set()
  );

  const [myVehicles, setMyVehicles] = useState<Vehicle[]>([]);
  const [receivedOffers, setReceivedOffers] = useState<VehicleOffer[]>([]);
  const [myOffers, setMyOffers] = useState<VehicleOffer[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [selectedRide, setSelectedRide] = useState<RideRequirement | null>(null);
  const [assignedRidesById, setAssignedRidesById] = useState<Record<string, RideRequirement>>({});
  const [focusOffersSection, setFocusOffersSection] = useState(false);
  const [initialActiveTripId, setInitialActiveTripId] = useState<string | null>(null);
  const [dashboardActiveTrip, setDashboardActiveTrip] = useState<TripRecord | null>(null);
  const [driverDetailsTrip, setDriverDetailsTrip] = useState<TripRecord | null>(null);
  const [startingTripId, setStartingTripId] = useState<string | null>(null);
  const [dashboardCompletedTrip, setDashboardCompletedTrip] = useState<TripRecord | null>(null);
  const [postRidePrefill, setPostRidePrefill] = useState<PostRidePrefill | null>(null);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [pushPerm, setPushPerm] = useState(() => getPushPermissionState());
  const [pushSubSynced, setPushSubSynced] = useState(false);
  const autoPromptedPushRef = useRef<string | null>(null);
  const [isDriverOnline, setIsDriverOnline] = useState(true);
  const isDriverOnlineRef = useRef(true);
  isDriverOnlineRef.current = isDriverOnline;
  const [dutyBusy, setDutyBusy] = useState(false);
  const [onlineDriversCount, setOnlineDriversCount] = useState(0);
  const pwa = usePwaInstall();
  const lastBackPressRef = useRef<number>(0);
  const historyPushedForOverlayRef = useRef<boolean>(false);
  const navStateRef = useRef<{
    section: NavSection;
    homeSection: NavSection;
    hasModal: boolean;
    aiDrawerOpen: boolean;
    dashboardActiveTrip: TripRecord | null;
    driverDetailsTrip: TripRecord | null;
    dashboardCompletedTrip: TripRecord | null;
    mobileMenuOpen: boolean;
    profileMenuOpen: boolean;
    showIosTip: boolean;
  }>({
    section: 'overview',
    homeSection: isAdmin ? 'admin_console' : 'overview',
    hasModal: false,
    aiDrawerOpen: false,
    dashboardActiveTrip: null,
    driverDetailsTrip: null,
    dashboardCompletedTrip: null,
    mobileMenuOpen: false,
    profileMenuOpen: false,
    showIosTip: false,
  });

  // Keep latest nav/modal state in ref for popstate hardware back button handling
  const homeSection: NavSection = isAdmin ? 'admin_console' : 'overview';
  const hasAnyModalOpen = Boolean(
    aiDrawerOpen ||
      dashboardActiveTrip ||
      driverDetailsTrip ||
      dashboardCompletedTrip ||
      mobileMenuOpen ||
      profileMenuOpen ||
      pwa.showIosTip
  );
  navStateRef.current = {
    section,
    homeSection,
    hasModal: hasAnyModalOpen,
    aiDrawerOpen,
    dashboardActiveTrip,
    driverDetailsTrip,
    dashboardCompletedTrip,
    mobileMenuOpen,
    profileMenuOpen,
    showIosTip: pwa.showIosTip,
  };

  // Push a clean history entry when opening secondary screens or modals/drawers
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isSecondary = section !== homeSection;
    if (isSecondary || hasAnyModalOpen) {
      if (!historyPushedForOverlayRef.current) {
        window.history.pushState(
          { bsNav: true, section, modal: hasAnyModalOpen },
          '',
          window.location.pathname + window.location.search
        );
        historyPushedForOverlayRef.current = true;
      }
    } else {
      historyPushedForOverlayRef.current = false;
    }
  }, [section, homeSection, hasAnyModalOpen]);

  // Hardware/browser Back button handler with Priority 1 (close modal/drawer), Priority 2 (return home), Priority 3 (double-back exit guard)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.history.state || !window.history.state.bsGuard) {
      window.history.replaceState({ bsGuard: true }, '', window.location.pathname + window.location.search);
      window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
    }

    const handlePopState = () => {
      const s = navStateRef.current;

      // Priority 1: Close topmost modal / popup / drawer
      if (s.showIosTip) {
        pwa.setShowIosTip(false);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }
      if (s.aiDrawerOpen) {
        setAiDrawerOpen(false);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }
      if (s.dashboardActiveTrip) {
        setDashboardActiveTrip(null);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }
      if (s.driverDetailsTrip) {
        setDriverDetailsTrip(null);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }
      if (s.dashboardCompletedTrip) {
        setDashboardCompletedTrip(null);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }
      if (s.mobileMenuOpen) {
        setMobileMenuOpen(false);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }
      if (s.profileMenuOpen) {
        setProfileMenuOpen(false);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }

      // Priority 2: Return from secondary tab/screen back to main Dashboard
      if (s.section !== s.homeSection) {
        setSection(s.homeSection);
        historyPushedForOverlayRef.current = false;
        window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
        return;
      }

      // Priority 3: Double-back protection on Main Dashboard
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        return;
      }
      lastBackPressRef.current = now;
      window.history.pushState({ bsReady: true }, '', window.location.pathname + window.location.search);
      setToastMsg('Press back again to exit BandiShuru');
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<DispatchCelebrationData | null>(null);
  const availableSectionRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const notifsInitRef = useRef(false);
  const seenNotifSignaturesRef = useRef<Map<string, string>>(new Map());
  const autoClaimedOfferIdsRef = useRef<Set<string>>(new Set());
  const myPostedRidesRef = useRef<RideRequirement[]>([]);
  myPostedRidesRef.current = myPostedRides;

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const refreshSecondaryData = useCallback(async () => {
    const [vehs, myProviderOffers, posterOffers, tripRows, payRows] = await Promise.all([
      getMyVehicles(currentUser.uid),
      getOffersByProvider(currentUser.uid),
      getOffersByPoster(currentUser.uid),
      getTripsForUser(currentUser.uid, currentUser.role),
      getPaymentRecordsForUser(currentUser.uid, currentUser.role),
    ]);
    setMyVehicles(vehs);
    setMyOffers(myProviderOffers);
    setReceivedOffers(posterOffers);
    setTrips(tripRows);
    setPayments(payRows);

    if (selectedRide) {
      const updated = await getRideRequirementById(selectedRide.id);
      if (updated) setSelectedRide(updated);
    }
  }, [currentUser.uid, currentUser.role, selectedRide]);

  const refreshRef = useRef(refreshSecondaryData);
  refreshRef.current = refreshSecondaryData;

  useEffect(() => {
    notifsInitRef.current = false;
    seenNotifSignaturesRef.current.clear();
    const cleanupAudioUnlock = initNotificationAudioUnlock();
    setRidesLoading(true);
    let unsubAvailable: (() => void) | undefined;
    if (currentUser.role === 'supervisor') {
      // Supervisors never see other supervisors' open rides (Drivers/Admin only)
      setAvailableRides([]);
      setRidesLoading(false);
    } else {
      unsubAvailable = subscribeAvailableRides(
        (items) => {
          setAvailableRides(items);
          setRidesLoading(false);
        },
        (removedRides) => {
          if (removedRides.length > 0) {
            setDismissedOrTakenRideIds((prev) => {
              const next = new Set(prev);
              removedRides.forEach((r) => next.add(r.id));
              return next;
            });
          }
          const otherDriverTaken = removedRides.find(
            (r) =>
              !locallyAcceptedRideIdsRef.current.has(r.id) &&
              !expiringRideIdsRef.current.has(r.id) &&
              !isRideExpiredByTime(r, Date.now())
          );
          if (otherDriverTaken && currentUser.role === 'driver') {
            showToast(
              `Just taken: ${otherDriverTaken.mainPickupLocation} → ${otherDriverTaken.finalDropLocation} was accepted by another driver.`
            );
          }
        }
      );
    }
    const unsubMine = subscribeMyPostedRides(currentUser.uid, (items) => {
      setMyPostedRides(items.filter((r) => r.posterUid === currentUser.uid));
    });
    const unsubTrips = subscribeTripsForUser(currentUser.uid, currentUser.role, (rows) => {
      setTrips(rows);
    });
    const unsubReceivedOffers = subscribeOffersByPoster(currentUser.uid, (items) => {
      setReceivedOffers(items);
      const directClaims = items.filter(
        (o) =>
          o.status === 'Pending' &&
          o.notes === 'DIRECT_SLIDE_ACCEPT' &&
          !autoClaimedOfferIdsRef.current.has(o.id)
      );
      for (const claim of directClaims) {
        autoClaimedOfferIdsRef.current.add(claim.id);
        void (async () => {
          const parentRide =
            myPostedRidesRef.current.find((r) => r.id === claim.rideId) ||
            (await getRideRequirementById(claim.rideId));
          if (
            !parentRide ||
            !['open', 'offers_received'].includes(parentRide.status) ||
            parentRide.acceptedOfferId
          ) {
            return;
          }
          await acceptVehicleOffer({
            ride: parentRide,
            offer: claim,
            allOffersForRide: items.filter((x) => x.rideId === claim.rideId),
            supervisor: currentUser,
          });
          await refreshRef.current();
        })().catch(() => {
          autoClaimedOfferIdsRef.current.delete(claim.id);
        });
      }
    });
    const getNotifTrackKey = (n: AppNotification): string =>
      (n.category === 'ride_approved' ||
        n.category === 'trip_status' ||
        n.category === 'ride_expired') &&
      n.relatedRideId
        ? `ride:${n.relatedRideId}`
        : n.id || '';

    const getNotifSignature = (n: AppNotification): string => {
      const ts = n.createdAt as { seconds?: number; nanoseconds?: number } | undefined;
      const sec = ts?.seconds ?? 0;
      return `${n.title}|${n.message}|${sec}`;
    };

    const unsubNotifs = subscribeNotifications(
      currentUser.uid,
      (rows) => {
        setNotifications(rows);
        if (!notifsInitRef.current) {
          notifsInitRef.current = true;
          rows.forEach((n) => {
            const key = getNotifTrackKey(n);
            if (key) seenNotifSignaturesRef.current.set(key, getNotifSignature(n));
          });
          return;
        }

        const newlyArrivedUnread = rows.filter((n) => {
          const key = getNotifTrackKey(n);
          if (!key || n.read) return false;
          if (n.category === 'referral_bound' || n.category === 'push_subscription') return false;
          const isNewRideAlert =
            n.category === 'new_ride' || /\bnew ride posted\b/i.test(n.title || '');
          if (isNewRideAlert && (currentUser.role !== 'driver' || !isDriverOnlineRef.current)) {
            return false;
          }
          return seenNotifSignaturesRef.current.get(key) !== getNotifSignature(n);
        });

        const latestRideNotification = newlyArrivedUnread.find(
          (n) =>
            n.category === 'ride_approved' ||
            n.category === 'trip_status' ||
            n.category === 'ride_expired'
        );

        rows.forEach((n) => {
          const key = getNotifTrackKey(n);
          if (key) seenNotifSignaturesRef.current.set(key, getNotifSignature(n));
        });

        if (newlyArrivedUnread.length > 0) {
          void playNotificationChime();
        }

        if (latestRideNotification) {
          setToastMsg(latestRideNotification.message);
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(latestRideNotification.title, {
              body: latestRideNotification.message,
            });
          }
          void refreshRef.current();
        }
      },
      isAdmin
    );

    return () => {
      cleanupAudioUnlock();
      unsubAvailable?.();
      unsubMine();
      unsubTrips();
      unsubReceivedOffers();
      unsubNotifs();
    };
  }, [currentUser.uid, currentUser.role, isAdmin]);

  useEffect(() => {
    void refreshSecondaryData();
    void ensureUserReferralCode(currentUser).catch(() => undefined);
    if (currentUser.role === 'driver') {
      void getDriverDutyStatus(currentUser.uid).then((online) => setIsDriverOnline(online));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.uid]);

  // Automatic Push Permission & Background Subscription Sync on Login / App Open
  useEffect(() => {
    const state = getPushPermissionState();
    setPushPerm(state);
    if (state === 'unsupported' || state === 'denied') return;

    const runSync = async () => {
      try {
        const res = await subscribeUserToPush(currentUser, savePushSubscription, {
          forceResubscribe: false,
        });
        const nextState = getPushPermissionState();
        setPushPerm(nextState);
        if (res.status === 'subscribed') {
          setPushSubSynced(true);
        }
      } catch {
        // Silent failure in restricted browsers; banner remains visible
      }
    };

    if (state === 'granted') {
      // Silently keep the push subscription token fresh in Firestore on every app load/login
      void runSync();
      return;
    }

    // state === 'default': auto-prompt once 1.5s after dashboard load
    if (autoPromptedPushRef.current === currentUser.uid) return;
    autoPromptedPushRef.current = currentUser.uid;
    const timer = window.setTimeout(() => {
      void runSync();
    }, 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.uid]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsub = subscribeOnlineDriversCount((online) => {
      setOnlineDriversCount(online);
    });
    return unsub;
  }, [isAdmin]);

  const handleToggleDriverDuty = async () => {
    if (dutyBusy) return;
    const next = !isDriverOnline;
    setDutyBusy(true);
    setIsDriverOnline(next);
    try {
      await setDriverDutyStatus(currentUser, next);
      showToast(
        next
          ? '🟢 You are now On Duty and receiving ride alerts.'
          : '🔴 You are now Off Duty. New ride alerts are paused.'
      );
    } catch {
      setIsDriverOnline(!next);
      showToast('Could not update duty status. Please try again.');
    } finally {
      setDutyBusy(false);
    }
  };

  const getCreatedMs = (ts: unknown): number => {
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
      const t = ts as { seconds?: number; nanoseconds?: number };
      return (t.seconds ?? 0) * 1000 + Math.floor((t.nanoseconds ?? 0) / 1e6);
    }
    return 0;
  };

  const coinsBalance = notifications
    .filter((n) => n.category === 'coins_credit')
    .reduce((sum, n) => sum + (parseCoinEntryFromNotif(n)?.amount || 0), 0);
  const unreadNotifs = notifications.filter((n) => {
    if (n.read || n.category === 'referral_bound' || n.category === 'push_subscription') {
      return false;
    }
    const isNewRideAlert =
      n.category === 'new_ride' || /\bnew ride posted\b/i.test(n.title || '');
    if (isNewRideAlert && currentUser.role !== 'driver') return false;
    return true;
  }).length;

  // Sync Home Screen App Icon Unread Count Badge (App Badging API)
  useEffect(() => {
    setAppBadgeCount(unreadNotifs);
  }, [unreadNotifs]);

  // Handle deep links when user taps a Web Push notification (/?section=notifications, /?section=overview&ride=<id>)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rideParam = params.get('ride');
    const secParam = params.get('section');
    if (rideParam) {
      if (currentUser.role === 'driver') {
        // Route drivers directly to Available Rides & highlight the Slide-to-Accept card
        // (never open the legacy RideDetailsView "Offer Vehicle" screen)
        setSection('overview');
        setDashboardBoardTab('available');
        setHighlightRideId(rideParam);
        if (window.location.search) {
          window.history.replaceState(window.history.state, '', '/');
        }
      } else {
        void openRideById(rideParam);
      }
    } else if (secParam === 'notifications') {
      setSection('notifications');
    } else if (secParam === 'my_rides') {
      setSection('my_rides');
    } else if (secParam === 'overview') {
      setSection('overview');
      if (currentUser.role === 'driver') {
        setDashboardBoardTab('available');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pendingReceivedOffers = [...receivedOffers]
    .filter((o) => o.status === 'Pending')
    .sort((a, b) => getCreatedMs(a.createdAt) - getCreatedMs(b.createdAt));
  const activeTripsCount = trips.filter(
    (t) => !['Trip Completed', 'Cancelled'].includes(t.status)
  ).length;
  const postedActiveTrips = trips.filter(
    (t) =>
      t.posterUid === currentUser.uid &&
      !['Trip Completed', 'Cancelled'].includes(t.status)
  );
  const showPostedActiveRidesOption =
    currentUser.role === 'supervisor' ||
    postedActiveTrips.length > 0 ||
    myPostedRides.length > 0;
  const effectiveDashboardBoardTab = isSupervisor
    ? 'active'
    : showPostedActiveRidesOption
    ? dashboardBoardTab
    : 'available';
  // Live 15s clock tick for real-time ride auto-expiration
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  // Real-time auto-expiration sweep (idempotent — marks expired & alerts posting supervisor once)
  useEffect(() => {
    const candidates = [...availableRides, ...myPostedRides];
    const seen = new Set<string>();
    for (const ride of candidates) {
      if (seen.has(ride.id)) continue;
      seen.add(ride.id);
      if (ride.status === 'expired' || ride.expiredNotified) continue;
      if (ride.assignedProviderUid || ride.acceptedOfferId) continue;
      if (!isRideExpiredByTime(ride, nowMs)) continue;
      if (expiringRideIdsRef.current.has(ride.id)) continue;

      expiringRideIdsRef.current.add(ride.id);
      void expireUnassignedRide(ride).catch(() => {
        expiringRideIdsRef.current.delete(ride.id);
      });
    }
  }, [availableRides, myPostedRides, nowMs]);

  const liveAvailableRides = availableRides.filter(
    (r) =>
      !dismissedOrTakenRideIds.has(r.id) &&
      !isRideExpiredByTime(r, nowMs) &&
      !r.assignedProviderUid &&
      !r.acceptedOfferId
  );

  const myPendingPostedRides = myPostedRides.filter(
    (r) =>
      r.posterUid === currentUser.uid &&
      ['open', 'Pending', 'offers_received'].includes(r.status) &&
      !r.assignedProviderUid &&
      !r.acceptedOfferId &&
      !isRideExpiredByTime(r, nowMs)
  );
  const myExpiredPostedRides = myPostedRides.filter(
    (r) =>
      r.posterUid === currentUser.uid &&
      !r.assignedProviderUid &&
      !r.acceptedOfferId &&
      r.status !== 'cancelled' &&
      r.status !== 'completed' &&
      isRideExpiredByTime(r, nowMs)
  );
  const startedDriverTrip =
    trips.find(
      (t) =>
        t.providerUid === currentUser.uid &&
        ['Trip Started', 'Passengers Picked Up'].includes(t.status)
    ) || null;
  const driverAssignedTrips = [...trips]
    .filter(
      (t) =>
        t.providerUid === currentUser.uid &&
        !['Trip Completed', 'Cancelled'].includes(t.status)
    )
    .sort((a, b) => getCreatedMs(b.createdAt) - getCreatedMs(a.createdAt));
  const hasActiveDriverRide =
    currentUser.role === 'driver' && driverAssignedTrips.length > 0;

  useEffect(() => {
    if (driverAssignedTrips.length === 0) return;
    const missingIds = Array.from(
      new Set(
        driverAssignedTrips
          .map((t) => t.rideId)
          .filter((rideId) => rideId && !assignedRidesById[rideId])
      )
    );
    if (missingIds.length === 0) return;
    let cancelled = false;
    void Promise.all(
      missingIds.map((id) => getRideRequirementById(id).catch(() => null))
    ).then((rows) => {
      if (cancelled) return;
      setAssignedRidesById((prev) => {
        let changed = false;
        const next = { ...prev };
        rows.forEach((r) => {
          if (r && !next[r.id]) {
            next[r.id] = r;
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [driverAssignedTrips, assignedRidesById]);
  const acceptedOffersList = [
    ...myOffers.filter((o) => o.status === 'Accepted'),
    ...receivedOffers.filter((o) => o.status === 'Accepted'),
  ];
  const uniqueAcceptedOffers = acceptedOffersList.filter(
    (offer, idx, arr) => arr.findIndex((x) => x.id === offer.id) === idx
  );

  const handleOpenNotifications = () => {
    setSection('notifications');
    clearAppBadgeCount();
    setMobileMenuOpen(false);
    const unreadIds = notifications.filter((n) => !n.read && n.id).map((n) => n.id!);
    if (unreadIds.length > 0) {
      void markNotificationsRead(unreadIds).catch((err) => {
        console.error('Failed to mark notifications as read:', err);
      });
    }
  };

  const openRideDetails = async (ride: RideRequirement, focusSection?: 'offers') => {
    if (isSupervisor && ride.posterUid !== currentUser.uid) {
      showToast('You can only view rides posted by your own account.');
      return;
    }
    setFocusOffersSection(focusSection === 'offers');
    setSelectedRide(ride);
    setSection('ride_details');
    setMobileMenuOpen(false);
    if (focusSection !== 'offers') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openRideById = async (rideId: string, focusSection?: 'offers') => {
    const found = isSupervisor
      ? myPostedRides.find((r) => r.id === rideId) || (await getRideRequirementById(rideId))
      : availableRides.find((r) => r.id === rideId) ||
        myPostedRides.find((r) => r.id === rideId) ||
        (await getRideRequirementById(rideId));
    if (found) {
      await openRideDetails(found, focusSection);
    }
  };

  const handleRepeatRide = async (rideId: string) => {
    if (!canPostRide) return;
    try {
      const [ride, paxRows] = await Promise.all([
        getRideRequirementById(rideId),
        getRidePassengers(rideId).catch(() => []),
      ]);
      if (!ride) {
        showToast('Could not load ride details to repeat.');
        return;
      }
      const shiftType = extractTripShiftType(ride.specialInstructions) || 'Login';
      const shiftTime =
        extractTripShiftTime(ride.specialInstructions, ride.expectedArrivalTime) ||
        ride.reportingTime;
      const escort = extractEscortInfo(ride.specialInstructions, ride.paymentNotes);
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;
      const paymentLabel = formatPaymentTypeLabel(ride.paymentType, ride.paymentNotes);
      const resolvedPaymentType: PaymentType =
        paymentLabel === 'Later payment' ? 'Later payment' : 'Spot payment';

      setPostRidePrefill({
        shiftType,
        mainPickupLocation: ride.mainPickupLocation,
        finalDropLocation: ride.finalDropLocation,
        travelDate: todayStr,
        reportingTime: ride.reportingTime,
        shiftTime,
        vehicleType: ride.vehicleType,
        expectedPaymentAmount: ride.expectedPaymentAmount,
        paymentType: resolvedPaymentType,
        escortRequired: escort.escortRequired,
        escortAmount: escort.escortAmount,
        passengerCount: Math.max(ride.passengerCount || 1, paxRows.length || 1),
        employees: paxRows.map((p) => ({
          name: p.name,
          mobile: p.mobile,
          location: shiftType === 'Logout' ? p.dropLocation : p.pickupLocation,
        })),
        nonce: Date.now(),
      });
      setSection('post_ride');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast('🔄 Ride details copied with today’s date — review and publish!');
    } catch {
      showToast('Could not repeat this ride. Please try again.');
    }
  };

  const handleDirectAcceptRide = async (ride: RideRequirement) => {
    const optimisticTripId = `opt_${ride.id}`;
    const optimisticTrip: TripRecord = {
      id: optimisticTripId,
      rideId: ride.id,
      rideCode: ride.rideCode,
      assignmentId: `opt_assign_${ride.id}`,
      posterUid: ride.posterUid,
      providerUid: currentUser.uid,
      agencyName: ride.agencyName,
      providerName: currentUser.agencyName || currentUser.fullName,
      routeSummary: `${ride.mainPickupLocation} -> ${ride.finalDropLocation}`,
      travelDate: ride.travelDate,
      reportingTime: ride.reportingTime,
      vehicleRegistration: myVehicles[0]?.registrationNumber || 'DIRECT-CAB',
      driverName: currentUser.fullName,
      driverContact: currentUser.mobile,
      status: 'Trip Confirmed',
    };

    if (dismissedOrTakenRideIds.has(ride.id)) {
      const takenMsg = '⚠️ Sorry, this ride was just accepted by another driver.';
      showToast(takenMsg);
      throw new Error(takenMsg);
    }

    // 1. Instant 0ms optimistic UI update: remove from Available Rides & show on Driver Dashboard immediately
    locallyAcceptedRideIdsRef.current.add(ride.id);
    setAssignedRidesById((prev) => ({ ...prev, [ride.id]: ride }));
    setAvailableRides((prev) => prev.filter((r) => r.id !== ride.id));
    setTrips((prev) => [
      optimisticTrip,
      ...prev.filter((t) => t.rideId !== ride.id && t.id !== optimisticTripId),
    ]);
    showToast('✓ Ride Accepted! Tap Full Details or Start Ride on your dashboard.');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // 2. Run atomic Firestore transaction asynchronously in background (hard double-book lock)
    try {
      const saved = await acceptRideDirectly({
        ride,
        driver: currentUser,
        vehicles: myVehicles,
      });
      // Replace optimistic ID with real tripId immediately so Start Ride works right away
      setTrips((prev) =>
        prev.map((t) =>
          t.id === optimisticTripId
            ? { ...t, id: saved.tripId, assignmentId: saved.assignmentId }
            : t
        )
      );
      void refreshSecondaryData();
    } catch (err) {
      locallyAcceptedRideIdsRef.current.delete(ride.id);
      // Always remove the optimistic assigned trip on failure
      setTrips((prev) => prev.filter((t) => t.id !== optimisticTripId));
      setAssignedRidesById((prev) => {
        if (!prev[ride.id]) return prev;
        const next = { ...prev };
        delete next[ride.id];
        return next;
      });
      setHighlightRideId((prev) => (prev === ride.id ? null : prev));

      let rawErrMsg = 'Could not accept this ride. Please try again.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          rawErrMsg = parsed.error || err.message;
        } catch {
          rawErrMsg = err.message;
        }
      }
      const isAlreadyClaimed =
        /accepted by another driver|already been approved|already assigned|already expired|no longer exists|aborted|failed-precondition/i.test(
          rawErrMsg
        );

      if (isAlreadyClaimed) {
        // Immediately hide the ride permanently from this driver's local feed
        // (even if a stale snapshot arrives milliseconds later)
        setDismissedOrTakenRideIds((prev) => {
          const next = new Set(prev);
          next.add(ride.id);
          return next;
        });
        setAvailableRides((prev) => prev.filter((r) => r.id !== ride.id));
      } else {
        // Transient/permission error: restore card so driver can retry once resolved
        setAvailableRides((prev) =>
          prev.some((r) => r.id === ride.id) ? prev : [ride, ...prev]
        );
      }

      console.error('handleDirectAcceptRide failed:', err);
      const errMsg = /accepted by another driver|already been approved|already assigned|aborted|failed-precondition/i.test(
        rawErrMsg
      )
        ? '⚠️ Sorry, this ride was just accepted by another driver.'
        : rawErrMsg;
      showToast(errMsg);
      throw new Error(errMsg);
    }
  };

  const handleDashboardStartOrOpenTrip = async (trip: TripRecord) => {
    const alreadyStarted = ['Trip Started', 'Passengers Picked Up'].includes(trip.status);
    if (alreadyStarted) {
      setDashboardActiveTrip(trip);
      return;
    }
    if (trip.id.startsWith('opt_')) {
      showToast('Syncing ride acceptance with server — tap Start Ride again in a moment.');
      return;
    }
    setStartingTripId(trip.id);
    try {
      await updateTripProgress({
        trip,
        newStatus: 'Trip Started',
        note: 'Driver clicked Start Ride',
        actor: currentUser,
      });
      const updatedTrip: TripRecord = { ...trip, status: 'Trip Started' };
      await refreshSecondaryData();
      setDashboardActiveTrip(updatedTrip);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not start ride. Please try again.';
      showToast(msg);
    } finally {
      setStartingTripId(null);
    }
  };

  const handleStartOrOpenActiveTrip = async (rideId: string) => {
    let matchedTrip = trips.find((t) => t.rideId === rideId);
    if (!matchedTrip) {
      const freshTrips = await getTripsForUser(currentUser.uid, currentUser.role);
      setTrips(freshTrips);
      matchedTrip = freshTrips.find((t) => t.rideId === rideId);
    }
    if (matchedTrip) {
      if (matchedTrip.status === 'Trip Completed') {
        setMyRidesTab('completed_trips');
        setSection('my_rides');
      } else if (matchedTrip.status === 'Cancelled') {
        setMyRidesTab('cancelled_trips');
        setSection('my_rides');
      } else if (matchedTrip.providerUid === currentUser.uid) {
        let activeTrip = matchedTrip;
        if (!['Trip Started', 'Passengers Picked Up'].includes(matchedTrip.status)) {
          await updateTripProgress({
            trip: matchedTrip,
            newStatus: 'Trip Started',
            note: 'Driver clicked Start Ride',
            actor: currentUser,
          });
          activeTrip = { ...matchedTrip, status: 'Trip Started' };
          await refreshSecondaryData();
          showToast('Ride started! Active Ride popup is now live on your dashboard.');
        }
        setSection('overview');
        setDashboardActiveTrip(activeTrip);
      } else {
        setMyRidesTab('assigned_trips');
        setInitialActiveTripId(matchedTrip.id);
        setSection('my_rides');
      }
      setMobileMenuOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    await openRideById(rideId);
  };

  const handleApproveRequest = async (offer: VehicleOffer, parentRide: RideRequirement) => {
    try {
      await acceptVehicleOffer({
        ride: parentRide,
        offer,
        allOffersForRide: receivedOffers.filter((x) => x.rideId === offer.rideId),
        supervisor: currentUser,
      });
      showToast(
        `Assigned ${offer.registrationNumber} to the ride. Ride removed from Available Rides.`
      );
      setCelebration({
        variant: 'driver_accepted',
        rideCode: parentRide.rideCode,
        title: 'Driver & Vehicle Assigned!',
        subtitle: `${offer.providerName} · ${offer.vehicleModel} (${offer.registrationNumber})`,
        origin: parentRide.mainPickupLocation,
        destination: parentRide.finalDropLocation,
        meta: `Driver: ${offer.driverName} · ₹${offer.expectedAmount.toLocaleString()}`,
      });
      await refreshSecondaryData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not approve offer.');
    }
  };

  const handleRejectRequest = async (offer: VehicleOffer) => {
    await rejectVehicleOffer(offer, currentUser);
    await refreshSecondaryData();
  };

  const renderPendingRequestRow = (
    offer: VehicleOffer,
    idx: number,
    padded = false
  ) => {
    const parentRide = myPostedRides.find((r) => r.id === offer.rideId);
    return (
      <div
        key={offer.id}
        className={`${
          padded
            ? 'p-4 sm:p-5 hover:bg-slate-50/60 transition-colors'
            : 'py-3.5'
        } flex flex-wrap items-center justify-between gap-3`}
      >
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#0F172A]">
            <span className="font-mono-num text-xs text-slate-400 mr-2">#{idx + 1}</span>
            <button
              type="button"
              onClick={() => void openRideById(offer.rideId)}
              className="text-[#0284C7] hover:underline mr-2"
            >
              {parentRide
                ? `${parentRide.mainPickupLocation} → ${parentRide.finalDropLocation}`
                : 'View Ride'}
            </button>
            · {offer.providerName} · {offer.vehicleModel} ({offer.registrationNumber})
          </p>
          <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
            Driver: {offer.driverName} ({offer.driverContact}) · {offer.availableSeats} seats ·
            Quote: ₹{offer.expectedAmount.toLocaleString()} · {formatFirestoreTime(offer.createdAt)}
          </p>
          {padded && offer.notes && (
            <p className="text-xs text-slate-600 mt-1">{offer.notes}</p>
          )}
        </div>
        {parentRide && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleApproveRequest(offer, parentRide)}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800"
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() => void handleRejectRequest(offer)}
              className="px-3.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100"
            >
              Reject
            </button>
          </div>
        )}
      </div>
    );
  };

  const initials = currentUser.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const scrollToAvailableRides = () => {
    if (section !== 'overview') {
      setSection('overview');
      window.setTimeout(() => {
        availableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } else {
      availableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Frosted Executive Top Navigation */}
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-xl border-b border-slate-200/80 shadow-[0_1px_16px_-10px_rgba(10,25,47,0.12)]">
        <div className="max-w-[1320px] mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
          {/* Brand + Primary Segmented Nav */}
          <div className="flex items-center gap-8 min-w-0">
            <button
              type="button"
              onClick={() => {
                setDashboardBoardTab(isSupervisor ? 'active' : 'available');
                setSection('overview');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 shrink-0 text-left group"
            >
              <BrandMark
                size="md"
                brandName={brand.brandName}
                className="group-hover:scale-105 transition-transform"
              />
              <span className="font-display font-extrabold text-[19px] tracking-[-0.025em] text-[#0A192F] whitespace-nowrap">
                <BrandWordmark brandName={brand.brandName} tone="light" />
              </span>
            </button>

            <nav className="hidden md:flex items-center gap-1 p-1 bg-slate-100/90 rounded-xl border border-slate-200/70">
              {!isSupervisor ? (
                <button
                  type="button"
                  onClick={() => {
                    setDashboardBoardTab('available');
                    setSection('overview');
                  }}
                  className={`relative z-10 px-3.5 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 ${
                    section === 'overview'
                      ? 'text-[#0A192F] font-semibold'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {section === 'overview' && (
                    <motion.span
                      layoutId="topNavIndicator"
                      transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/70 -z-10"
                    />
                  )}
                  Available Rides{' '}
                  <span className="ml-1 text-xs font-mono-num text-[#0284C7] font-semibold">
                    ({availableRides.length})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDashboardBoardTab('active');
                    setSection('overview');
                  }}
                  className={`relative z-10 px-3.5 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 ${
                    section === 'overview'
                      ? 'text-[#0A192F] font-semibold'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {section === 'overview' && (
                    <motion.span
                      layoutId="topNavIndicator"
                      transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/70 -z-10"
                    />
                  )}
                  Active Rides{' '}
                  <span className="ml-1 text-xs font-mono-num text-emerald-700 font-semibold">
                    ({postedActiveTrips.length + myPendingPostedRides.length})
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMyRidesTab('assigned_trips');
                  setSection('my_rides');
                }}
                className={`relative z-10 px-3.5 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 ${
                  section === 'my_rides'
                    ? 'text-[#0A192F] font-semibold'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {section === 'my_rides' && (
                  <motion.span
                    layoutId="topNavIndicator"
                    transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                    className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/70 -z-10"
                  />
                )}
                My Rides
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setSection('admin_console')}
                  className={`relative z-10 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 ${
                    section === 'admin_console'
                      ? 'text-[#0A192F] font-semibold'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {section === 'admin_console' && (
                    <motion.span
                      layoutId="topNavIndicator"
                      transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/70 -z-10"
                    />
                  )}
                  <Shield className="w-3.5 h-3.5 text-[#0284C7]" />
                  Admin
                </button>
              )}
            </nav>
          </div>

          {/* Action Cluster */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {canPostRide && (
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                type="button"
                onClick={() => {
                  setSection('post_ride');
                  setMobileMenuOpen(false);
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-xl hover:opacity-95 shadow-sm whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Post a Ride
              </motion.button>
            )}

            <button
              type="button"
              onClick={() => {
                setSection('refer_earn');
                setMobileMenuOpen(false);
                setProfileMenuOpen(false);
              }}
              aria-label="Reward Coins Balance"
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border text-xs font-mono-num font-bold whitespace-nowrap shrink-0 ${
                section === 'refer_earn'
                  ? 'bg-amber-100 border-amber-300 text-amber-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <span>🪙</span>
              <span>{coinsBalance}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenNotifications}
              aria-label="Notifications"
              className={`relative p-2.5 rounded-xl border whitespace-nowrap shrink-0 ${
                section === 'notifications'
                  ? 'bg-sky-50 border-sky-200 text-[#0284C7]'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300'
              }`}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifs > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0284C7] text-white text-[10px] font-mono-num font-bold flex items-center justify-center shadow-xs">
                  {unreadNotifs}
                </span>
              )}
            </button>

            <div ref={profileMenuRef} className="relative hidden sm:block shrink-0">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((open) => !open);
                  setMobileMenuOpen(false);
                }}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                className={`inline-flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-xl border text-left transition-colors ${
                  section === 'profile' || profileMenuOpen
                    ? 'bg-sky-50/80 border-sky-200 text-[#0A192F]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                }`}
              >
                <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#0A192F] to-[#0284C7] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {initials || 'BS'}
                </span>
                <span className="text-xs font-semibold max-w-[120px] truncate">
                  {currentUser.fullName}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-150 ${
                    profileMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {profileMenuOpen && (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-60 bg-white rounded-2xl border border-slate-200/90 shadow-xl shadow-slate-900/10 py-1.5 z-40"
                  >
                    <div className="px-3.5 py-2.5 border-b border-slate-100">
                      <p className="text-xs font-bold text-[#0F172A] truncate">
                        {currentUser.fullName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {currentUser.email}
                      </p>
                    </div>

                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileTab('account');
                          setSection('profile');
                          setProfileMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0A192F] rounded-xl flex items-center gap-2.5"
                      >
                        <UserCircle className="w-4 h-4 text-[#0284C7]" />
                        <span>My Profile</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileTab('vehicles');
                          setSection('profile');
                          setProfileMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0A192F] rounded-xl flex items-center gap-2.5"
                      >
                        <CarFront className="w-4 h-4 text-[#0284C7]" />
                        <span>My Vehicles ({myVehicles.length})</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileTab('payments');
                          setSection('profile');
                          setProfileMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0A192F] rounded-xl flex items-center gap-2.5"
                      >
                        <Receipt className="w-4 h-4 text-[#0284C7]" />
                        <span>Payment Records ({payments.length})</span>
                      </button>
                    </div>

                    <div className="border-t border-slate-100 p-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSection('refer_earn');
                          setProfileMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-semibold text-amber-900 hover:bg-amber-50 rounded-xl flex items-center justify-between gap-2"
                      >
                        <span className="flex items-center gap-2">
                          <span>🪙</span>
                          <span>Refer &amp; Earn</span>
                        </span>
                        <span className="font-mono-num text-[11px] font-bold">
                          {coinsBalance}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          setProfileMenuOpen(false);
                          const res = await subscribeUserToPush(currentUser, savePushSubscription);
                          setPushPerm(getPushPermissionState());
                          showToast(res.message);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-semibold text-emerald-800 hover:bg-emerald-50 rounded-xl flex items-center gap-2"
                      >
                        <span>🔔</span>
                        <span>
                          {pushPerm === 'granted' ? 'Push Alerts Active' : 'Enable Push Alerts'}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          setProfileMenuOpen(false);
                          const res = await sendTestPushNotification(currentUser);
                          showToast(res.message);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-semibold text-sky-800 hover:bg-sky-50 rounded-xl flex items-center gap-2"
                      >
                        <span>📲</span>
                        <span>Send Test Push</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void pwa.triggerInstall();
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-semibold text-[#0284C7] hover:bg-sky-50 rounded-xl flex items-center gap-2"
                      >
                        <span>📲</span>
                        <span>Install BandiShuru App</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void logOutUser();
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-semibold text-red-700 hover:bg-red-50 rounded-xl flex items-center gap-2.5"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Logout</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="md:hidden p-2.5 text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-2 overflow-hidden"
            >
              {!isSupervisor && (
                <button
                  type="button"
                  onClick={() => {
                    setDashboardBoardTab('available');
                    setSection('overview');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-semibold text-[#0F172A] bg-slate-50 rounded-xl flex items-center justify-between"
                >
                  <span>Available Rides</span>
                  <span className="font-mono-num text-xs text-[#0284C7]">
                    {availableRides.length}
                  </span>
                </button>
              )}
              {showPostedActiveRidesOption && (
                <button
                  type="button"
                  onClick={() => {
                    setDashboardBoardTab('active');
                    setSection('overview');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-semibold text-[#0F172A] bg-emerald-50/70 rounded-xl flex items-center justify-between"
                >
                  <span>Active Rides</span>
                  <span className="font-mono-num text-xs font-bold text-emerald-700">
                    {postedActiveTrips.length}
                  </span>
                </button>
              )}
              {canPostRide && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('post_ride');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-semibold text-white bg-[#0A192F] rounded-xl flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Post a Ride
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMyRidesTab('assigned_trips');
                  setSection('my_rides');
                  setMobileMenuOpen(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl"
              >
                My Rides &amp; Trips
              </button>
              <button
                type="button"
                onClick={() => {
                  setSection('refer_earn');
                  setMobileMenuOpen(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200/80 rounded-xl flex items-center justify-between"
              >
                <span>🪙 Refer &amp; Earn</span>
                <span className="font-mono-num text-xs font-bold">{coinsBalance} Coins</span>
              </button>
              {!pwa.isInstalled && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void pwa.triggerInstall();
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-semibold text-[#0284C7] bg-sky-50 border border-sky-200/80 rounded-xl flex items-center gap-2"
                >
                  <span>📲 Install BandiShuru App</span>
                </button>
              )}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    setMobileMenuOpen(false);
                    const res = await subscribeUserToPush(currentUser, savePushSubscription);
                    setPushPerm(getPushPermissionState());
                    showToast(res.message);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-xl flex items-center justify-between gap-2"
                >
                  <span>
                    {pushPerm === 'granted' ? '🔔 Push Alerts Active' : '🔔 Enable Push Alerts'}
                  </span>
                  {pushPerm === 'granted' && (
                    <span className="text-[11px] font-bold text-emerald-700 underline">Re-sync</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setMobileMenuOpen(false);
                    const res = await sendTestPushNotification(currentUser);
                    showToast(res.message);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-semibold text-sky-800 bg-sky-50/70 border border-sky-200/80 rounded-xl flex items-center gap-2"
                >
                  <span>📲 Send Test Push</span>
                </button>
                {(!pwa.isInstalled || pushPerm === 'unsupported' || pushPerm === 'denied') && (
                  <p className="px-2 text-[11px] leading-snug text-slate-600">
                    For lock-screen alerts, install BandiShuru to your Home Screen first, then tap{' '}
                    <strong>Enable Push Alerts</strong>.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileTab('account');
                  setSection('profile');
                  setMobileMenuOpen(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl flex items-center gap-2.5"
              >
                <UserCircle className="w-4 h-4 text-[#0284C7]" />
                <span>My Profile ({currentUser.fullName})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setProfileTab('vehicles');
                  setSection('profile');
                  setMobileMenuOpen(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  <CarFront className="w-4 h-4 text-[#0284C7]" />
                  <span>My Vehicles</span>
                </span>
                <span className="font-mono-num text-xs text-[#0284C7]">{myVehicles.length}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setProfileTab('payments');
                  setSection('profile');
                  setMobileMenuOpen(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  <Receipt className="w-4 h-4 text-[#0284C7]" />
                  <span>Payment Records</span>
                </span>
                <span className="font-mono-num text-xs text-[#0284C7]">{payments.length}</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('admin_console');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl"
                >
                  Admin Console
                </button>
              )}
              <button
                type="button"
                onClick={() => void logOutUser()}
                className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-medium text-red-700 hover:bg-red-50 rounded-xl flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Toast Notification (bottom-center Android-style for exit guard, top-right for regular alerts) */}
      <AnimatePresence>
        {toastMsg && toastMsg === 'Press back again to exit BandiShuru' ? (
          <motion.div
            key="exit-toast"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed bottom-20 sm:bottom-8 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] bg-[#0A192F]/95 text-white px-4 py-2.5 rounded-full shadow-2xl border border-white/15 backdrop-blur-sm flex items-center gap-2 whitespace-nowrap"
          >
            <p className="text-xs sm:text-sm font-medium">{toastMsg}</p>
          </motion.div>
        ) : toastMsg ? (
          <motion.div
            key="app-toast"
            initial={{ opacity: 0, y: -18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed top-20 right-4 sm:right-6 z-50 max-w-md bg-[#0A192F] text-white px-4 py-3.5 rounded-xl shadow-xl border border-white/10 flex items-center gap-3"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <p className="text-xs sm:text-sm font-medium flex-1">{toastMsg}</p>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="text-slate-300 hover:text-white"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Main Content Viewport */}
      <main className="flex-1 w-full max-w-[1320px] mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-5 pb-20 sm:pb-8">
        {/* Prominent Push Alerts Banner (zero menu hunting until enabled) */}
        <AnimatePresence>
          {pushPerm === 'denied' ? (
            <motion.div
              key="push-denied-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="mb-3 rounded-xl px-3.5 py-2.5 bg-red-50 border border-red-200 text-red-900"
            >
              <p className="text-xs font-semibold leading-snug">
                Notifications are blocked in browser settings — tap the 🔒 icon in the address bar →
                Permissions → Allow Notifications.
              </p>
            </motion.div>
          ) : pushPerm !== 'unsupported' && (pushPerm !== 'granted' || !pushSubSynced) ? (
            <motion.div
              key="push-enable-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="mb-3 rounded-xl px-3.5 py-2.5 bg-gradient-to-r from-amber-50 via-amber-50 to-emerald-50 border border-amber-300/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shadow-xs"
            >
              <p className="text-xs sm:text-sm font-bold text-[#0A192F] leading-snug">
                {currentUser.role === 'driver'
                  ? '🔔 Turn on Ride Alerts so you never miss instant corporate trips!'
                  : '🔔 Turn on Alerts to get notified the second a driver accepts your ride!'}
              </p>
              <button
                type="button"
                onClick={async () => {
                  const res = await subscribeUserToPush(currentUser, savePushSubscription, {
                    forceResubscribe: true,
                  });
                  const nextPerm = getPushPermissionState();
                  setPushPerm(nextPerm);
                  if (res.status === 'subscribed') {
                    setPushSubSynced(true);
                  }
                  showToast(res.message);
                }}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shadow-xs shrink-0"
              >
                Allow Alerts
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Subtle Dismissible PWA Install Banner */}
        <AnimatePresence>
          {pwa.showBanner && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="mb-3 rounded-xl px-3.5 py-2.5 bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0C4A6E] text-white border border-emerald-400/35 flex items-center justify-between gap-2.5 shadow-sm"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  📲 Install BandiShuru App
                </p>
                <p className="text-[11px] text-sky-200/90 truncate">
                  Full-screen access from your home screen.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void pwa.triggerInstall()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold whitespace-nowrap"
                >
                  Install
                </button>
                <button
                  type="button"
                  onClick={pwa.dismissBanner}
                  aria-label="Dismiss install banner"
                  className="p-1 text-sky-200 hover:text-white rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Active Ride Banner Popup (shown on secondary pages; Dashboard shows minimal cards below) */}
        <AnimatePresence>
          {section !== 'overview' && startedDriverTrip && !dashboardActiveTrip && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              className="mb-3 bg-[#0A192F] text-white rounded-xl px-3.5 py-2.5 shadow-md border border-sky-400/25 flex items-center justify-between gap-2.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  <span>Active Ride</span>
                </div>
                <p className="text-xs sm:text-sm font-bold text-white truncate">
                  {startedDriverTrip.routeSummary}
                </p>
                <p className="text-[11px] text-sky-200/85 font-mono-num truncate">
                  {startedDriverTrip.travelDate} · {startedDriverTrip.reportingTime}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setDashboardActiveTrip(startedDriverTrip)}
                className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#0A192F] bg-white hover:bg-sky-50 rounded-lg shadow-sm whitespace-nowrap"
              >
                <Play className="w-3 h-3 text-[#0284C7] fill-current" />
                Active Ride
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {section === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              {/* Active / Assigned Ride Cards on Driver Dashboard */}
              {driverAssignedTrips.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-[#0F172A]">
                      {startedDriverTrip ? 'Active Ride' : 'Assigned Ride'}
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      {driverAssignedTrips.length} Active
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {driverAssignedTrips.map((trip) => {
                      const isStarted = ['Trip Started', 'Passengers Picked Up'].includes(
                        trip.status
                      );
                      const isBusy = startingTripId === trip.id;
                      const linkedRide = assignedRidesById[trip.rideId];
                      const escort = linkedRide
                        ? extractEscortInfo(
                            linkedRide.specialInstructions,
                            linkedRide.paymentNotes
                          )
                        : { escortRequired: false, escortAmount: 0 };
                      const paxCount = linkedRide?.passengerCount;
                      return (
                        <motion.div
                          key={trip.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="surface-card rounded-2xl p-4 space-y-3 border-emerald-200/90 bg-gradient-to-br from-white via-white to-emerald-50/35 shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-display text-sm sm:text-base font-bold text-[#0A192F] leading-snug">
                              {trip.routeSummary.replace(/\s*->\s*/g, ' → ')}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap shrink-0 ${
                                isStarted
                                  ? 'bg-sky-100 text-[#0284C7]'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {isStarted ? 'In Progress' : 'Accepted'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-[#0F172A] font-semibold">
                              {typeof paxCount === 'number'
                                ? `${paxCount} ${paxCount === 1 ? 'Employee' : 'Employees'}`
                                : 'Assigned Trip'}
                            </span>
                            {linkedRide ? (
                              escort.escortRequired && escort.escortAmount > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#DCFCE7] text-[#15803D] font-extrabold font-mono-num text-sm">
                                  ₹{linkedRide.expectedPaymentAmount} + ₹{escort.escortAmount} 👮
                                </span>
                              ) : (
                                <span className="font-black font-mono-num text-base text-emerald-700">
                                  ₹{linkedRide.expectedPaymentAmount.toLocaleString()}
                                </span>
                              )
                            ) : (
                              <span className="text-[11px] font-mono-num text-slate-500">
                                {trip.travelDate} · {trip.reportingTime}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setDriverDetailsTrip(trip)}
                              className="min-h-[40px] px-3 py-2 text-xs font-semibold text-[#0A192F] bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap"
                            >
                              Full Details
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDashboardStartOrOpenTrip(trip)}
                              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 via-teal-600 to-[#0284C7] rounded-xl hover:brightness-110 shadow-xs disabled:opacity-60 whitespace-nowrap"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>
                                {isBusy ? 'Starting...' : isStarted ? 'Active Ride' : 'Start Ride'}
                              </span>
                            </button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Executive Operations Hero */}
              <motion.section
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                className="relative overflow-hidden rounded-2xl bg-[#071426] text-white p-5 sm:p-6 shadow-lg shadow-slate-900/10"
              >
                {!heroImgFailed && (
                  <img
                    src={HERO_BACKDROP_IMG}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="absolute inset-0 w-full h-full object-cover opacity-20 scale-105 pointer-events-none"
                  />
                )}
                <div
                  className="absolute inset-0 bg-gradient-to-r from-[#071426]/95 via-[#0B2242]/88 to-[#0B3960]/80 pointer-events-none"
                  aria-hidden="true"
                />
                <div
                  className="absolute -top-24 -right-16 w-80 h-80 rounded-full bg-sky-400/15 blur-3xl pointer-events-none"
                  aria-hidden="true"
                />

                <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="min-w-0 space-y-1.5">
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-tight truncate">
                      {currentUser.agencyName || currentUser.fullName}
                    </h1>
                    {currentUser.role === 'driver' ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isDriverOnline}
                        disabled={dutyBusy}
                        onClick={() => void handleToggleDriverDuty()}
                        className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                          isDriverOnline
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/30'
                            : 'bg-red-500/20 border-red-400/60 text-red-200 hover:bg-red-500/30'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isDriverOnline ? 'bg-emerald-400 animate-pulse' : 'bg-red-400'
                          }`}
                        />
                        <span>{isDriverOnline ? '🟢 On Duty' : '🔴 Off Duty'}</span>
                      </button>
                    ) : isAdmin ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>{onlineDriversCount} Online Driver{onlineDriversCount === 1 ? '' : 's'}</span>
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto shrink-0">
                    {!isSupervisor && !hasActiveDriverRide && (
                      <motion.button
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => {
                          setDashboardBoardTab('available');
                          scrollToAvailableRides();
                        }}
                        className={`min-h-[40px] sm:min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 text-[11px] sm:text-sm font-semibold rounded-xl shadow-sm whitespace-nowrap transition-colors ${
                          effectiveDashboardBoardTab === 'available'
                            ? 'text-[#0A192F] bg-white hover:bg-sky-50'
                            : 'text-white bg-white/15 border border-white/25 hover:bg-white/25'
                        }`}
                      >
                        <ClipboardList
                          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                            effectiveDashboardBoardTab === 'available' ? 'text-[#0284C7]' : 'text-sky-200'
                          }`}
                        />
                        <span>Available Rides ({liveAvailableRides.length})</span>
                      </motion.button>
                    )}

                    {showPostedActiveRidesOption && (
                      <motion.button
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => {
                          setDashboardBoardTab('active');
                          scrollToAvailableRides();
                        }}
                        className={`min-h-[40px] sm:min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 text-[11px] sm:text-sm font-semibold rounded-xl shadow-sm whitespace-nowrap transition-colors ${
                          effectiveDashboardBoardTab === 'active'
                            ? 'text-[#0A192F] bg-white hover:bg-emerald-50'
                            : 'text-white bg-white/15 border border-white/25 hover:bg-white/25'
                        }`}
                      >
                        {postedActiveTrips.length + myPendingPostedRides.length > 0 ? (
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        ) : (
                          <Truck
                            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                              effectiveDashboardBoardTab === 'active'
                                ? 'text-emerald-600'
                                : 'text-emerald-300'
                            }`}
                          />
                        )}
                        <span>
                          Active Rides (
                          {postedActiveTrips.length +
                            myPendingPostedRides.length +
                            myExpiredPostedRides.length}
                          )
                        </span>
                      </motion.button>
                    )}

                    {canPostRide && (
                      <motion.button
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => setSection('post_ride')}
                        className="min-h-[40px] sm:min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-5 py-2 text-[11px] sm:text-sm font-semibold text-white bg-gradient-to-r from-[#0284C7] to-[#0EA5E9] rounded-xl hover:brightness-105 shadow-md shadow-sky-950/25 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span>Post a Ride</span>
                      </motion.button>
                    )}
                  </div>
                </div>
              </motion.section>

              {/* Primary Focus: Live Available Rides or Posted Active Rides Updates */}
              <div ref={availableSectionRef}>
                {effectiveDashboardBoardTab === 'active' ? (
                  <div className="space-y-6">
                    <TripManagementView
                      trips={postedActiveTrips}
                      payments={payments}
                      currentUser={currentUser}
                      filterTab="active"
                      initialActiveTripId={initialActiveTripId}
                      onClearInitialActiveTrip={() => setInitialActiveTripId(null)}
                      onOpenRideDetails={(rideId) => void openRideById(rideId)}
                      onRepeatRide={canPostRide ? (id) => void handleRepeatRide(id) : undefined}
                      onRefresh={refreshSecondaryData}
                      onToast={showToast}
                    />
                    {myPendingPostedRides.length > 0 && (
                      <AvailableRidesView
                        rides={myPendingPostedRides}
                        loading={false}
                        onlyMine
                        currentUid={currentUser.uid}
                        title="Pending Rides (Waiting for Driver)"
                        onRepeatRide={canPostRide ? (id) => void handleRepeatRide(id) : undefined}
                      />
                    )}
                    {myExpiredPostedRides.length > 0 && (
                      <AvailableRidesView
                        rides={myExpiredPostedRides}
                        loading={false}
                        onlyMine
                        currentUid={currentUser.uid}
                        title="Expired Rides (Unaccepted)"
                        onRepeatRide={canPostRide ? (id) => void handleRepeatRide(id) : undefined}
                      />
                    )}
                  </div>
                ) : hasActiveDriverRide ? (
                  <div className="surface-card rounded-2xl p-4 text-center border-emerald-200 bg-emerald-50/40">
                    <p className="text-xs sm:text-sm font-semibold text-emerald-900">
                      Complete your current ride to see new available rides.
                    </p>
                  </div>
                ) : currentUser.role === 'driver' && !isDriverOnline ? (
                  <div className="surface-card rounded-2xl p-6 text-center space-y-3 border-red-200 bg-red-50/40">
                    <p className="text-sm font-bold text-[#0F172A]">
                      You are currently Off Duty. Switch to On Duty to receive and accept new rides.
                    </p>
                    <button
                      type="button"
                      disabled={dutyBusy}
                      onClick={() => void handleToggleDriverDuty()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50"
                    >
                      <span>🟢 Switch to On Duty</span>
                    </button>
                  </div>
                ) : (
                  <AvailableRidesView
                    rides={liveAvailableRides}
                    loading={ridesLoading}
                    currentUid={currentUser.uid}
                    title="Available Rides"
                    onAcceptRide={handleDirectAcceptRide}
                    onAcceptError={(msg) => showToast(msg)}
                    highlightRideId={highlightRideId}
                    onHighlightConsumed={() => setHighlightRideId(null)}
                  />
                )}
              </div>

              <UserManualVideos />
            </motion.div>
          )}

          {section === 'post_ride' && canPostRide && (
            <motion.div
              key="post_ride"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <PostRideForm
                currentUser={currentUser}
                openRidesCount={!isSupervisor ? availableRides.length : undefined}
                prefill={postRidePrefill}
                onPrefillConsumed={() => setPostRidePrefill(null)}
                onViewAvailableRides={!isSupervisor ? () => setSection('overview') : undefined}
                onSuccess={async (created, pushResult) => {
                  if (pushResult && pushResult.sent > 0) {
                    showToast(
                      `🚖 Ride posted! Instant alert sent to ${pushResult.sent} On-Duty driver${
                        pushResult.sent === 1 ? '' : 's'
                      }.`
                    );
                  } else {
                    const detail =
                      pushResult?.errorDetail || pushResult?.error || pushResult?.reason || '';
                    showToast(
                      `⚠️ Ride posted, but 0 On-Duty drivers have Push Alerts enabled (ask drivers to tap 'Enable Push Alerts').${
                        detail ? ` [${detail}]` : ''
                      }`
                    );
                  }
                  setCelebration({
                    variant: 'ride_posted',
                    rideCode: created.rideCode,
                    title: 'Ride Posted Live!',
                    subtitle:
                      'Your employee requirement is now visible to verified drivers & fleet partners.',
                    origin: created.mainPickupLocation,
                    destination: created.finalDropLocation,
                    meta: `${created.passengerCount} ${
                      created.passengerCount === 1 ? 'Employee' : 'Employees'
                    } · ₹${created.expectedPaymentAmount.toLocaleString()}`,
                  });
                  setSection('overview');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  await refreshSecondaryData();
                }}
                onCancel={() => setSection('overview')}
              />
            </motion.div>
          )}

          {section === 'my_rides' && (
            <motion.div
              key="my_rides"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-[#0F172A]">My Rides &amp; Trips</h1>
                </div>
                {canPostRide && (
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    onClick={() => setSection('post_ride')}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-xl hover:opacity-95 shadow-sm whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    Post a Ride
                  </motion.button>
                )}
              </div>

              {/* Interactive Operations Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {!isSupervisor && (
                  <motion.button
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.24, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
                    whileHover={{ y: -3 }}
                    whileTap={{ scale: 0.99 }}
                    type="button"
                    onClick={scrollToAvailableRides}
                    className="surface-card rounded-2xl p-4 text-left hover:border-sky-300/80 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Open Dispatch Board</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#0284C7]" />
                    </div>
                    <p className="font-mono-num text-2xl font-bold text-[#0A192F] mt-1.5">
                      {availableRides.length}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">Live available rides</p>
                  </motion.button>
                )}

                <motion.button
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.99 }}
                  type="button"
                  onClick={() => setMyRidesTab('posted')}
                  className="surface-card rounded-2xl p-4 text-left hover:border-sky-300/80 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>My Posted Rides</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#0284C7]" />
                  </div>
                  <p className="font-mono-num text-2xl font-bold text-[#0A192F] mt-1.5">
                    {myPostedRides.length}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Requirements published</p>
                </motion.button>

                <motion.button
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.99 }}
                  type="button"
                  onClick={() => setMyRidesTab('posted')}
                  className="surface-card rounded-2xl p-4 text-left hover:border-sky-300/80 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Pending Offers</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#0284C7]" />
                  </div>
                  <p className="font-mono-num text-2xl font-bold text-[#0284C7] mt-1.5">
                    {pendingReceivedOffers.length}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Awaiting your decision</p>
                </motion.button>

                <motion.button
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.99 }}
                  type="button"
                  onClick={() => {
                    const firstActiveTrip = trips.find(
                      (t) => !['Trip Completed', 'Cancelled'].includes(t.status)
                    );
                    setMyRidesTab('assigned_trips');
                    if (firstActiveTrip) {
                      setInitialActiveTripId(firstActiveTrip.id);
                    }
                  }}
                  className="surface-card rounded-2xl p-4 text-left hover:border-sky-300/80 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Active Trips</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600" />
                  </div>
                  <p className="font-mono-num text-2xl font-bold text-emerald-700 mt-1.5">
                    {activeTripsCount}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Assigned &amp; in progress</p>
                </motion.button>
              </div>

              {/* Segmented Tab Bar */}
              <div className="surface-card rounded-2xl p-1.5 flex items-center gap-1 overflow-x-auto">
                {(
                  [
                    {
                      id: 'assigned_trips',
                      label: `Assigned Trips (${activeTripsCount})`,
                    },
                    { id: 'posted', label: `My Posted Rides (${myPostedRides.length})` },
                    { id: 'my_offers', label: `My Offers (${myOffers.length})` },
                    {
                      id: 'accepted',
                      label: `Accepted Offers (${uniqueAcceptedOffers.length})`,
                    },
                    {
                      id: 'completed_trips',
                      label: `Completed Trips (${
                        trips.filter((t) => t.status === 'Trip Completed').length
                      })`,
                    },
                    {
                      id: 'cancelled_trips',
                      label: `Cancelled Trips (${
                        trips.filter((t) => t.status === 'Cancelled').length
                      })`,
                    },
                  ] as Array<{ id: MyRidesTab; label: string }>
                ).map((tab) => {
                  const active = myRidesTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMyRidesTab(tab.id)}
                      className={`relative z-10 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 ${
                        active ? 'text-white' : 'text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="myRidesTabIndicator"
                          transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                          className="absolute inset-0 bg-[#0A192F] rounded-xl shadow-xs -z-10"
                        />
                      )}
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {myRidesTab === 'posted' && (
                <div className="space-y-6">
                  {pendingReceivedOffers.length > 0 && (
                    <section className="surface-card rounded-2xl p-5 space-y-3 border-sky-200/90 bg-gradient-to-r from-sky-50/50 via-white to-white">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                          <Truck className="w-4 h-4 text-[#0284C7]" />
                          Pending Offers on Your Rides ({pendingReceivedOffers.length})
                        </h2>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {pendingReceivedOffers.map((o, idx) => renderPendingRequestRow(o, idx))}
                      </div>
                    </section>
                  )}

                  <AvailableRidesView
                    rides={myPostedRides}
                    loading={false}
                    onlyMine
                    currentUid={currentUser.uid}
                    title="My Posted Rides"
                    subtitle="Requirements published by your account across all statuses."
                    onRepeatRide={canPostRide ? (id) => void handleRepeatRide(id) : undefined}
                  />
                </div>
              )}

              {myRidesTab === 'my_offers' && (
                <div className="surface-card rounded-2xl divide-y divide-slate-100 overflow-hidden">
                  {myOffers.length === 0 ? (
                    <div className="p-12 text-center text-sm text-slate-500">
                      You have not submitted any vehicle offers yet. Open any ride from Available
                      Rides to place an offer.
                    </div>
                  ) : (
                    myOffers.map((o) => (
                      <div
                        key={o.id}
                        className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                      >
                        <div>
                          <p className="text-sm font-bold text-[#0F172A]">
                            {o.vehicleModel} ({o.registrationNumber})
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
                            Quote: ₹{o.expectedAmount.toLocaleString()} · Submitted{' '}
                            {formatFirestoreTime(o.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span
                            className={`text-xs font-semibold ${
                              o.status === 'Accepted'
                                ? 'text-emerald-700'
                                : o.status === 'Rejected'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {o.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => void openRideById(o.rideId)}
                            className="px-3.5 py-1.5 text-xs font-semibold text-[#0A192F] bg-slate-100 hover:bg-slate-200 rounded-xl"
                          >
                            View Ride
                          </button>
                          {o.status === 'Pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await withdrawVehicleOffer(o);
                                await refreshSecondaryData();
                              }}
                              className="px-3.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-xl"
                            >
                              Withdraw
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {myRidesTab === 'accepted' && (
                <div className="surface-card rounded-2xl divide-y divide-slate-100 overflow-hidden">
                  {uniqueAcceptedOffers.length === 0 ? (
                    <div className="p-12 text-center text-sm text-slate-500">
                      No accepted vehicle offers yet.
                    </div>
                  ) : (
                    uniqueAcceptedOffers.map((o) => {
                      const linkedTrip = trips.find((t) => t.rideId === o.rideId);
                      const isTripDone =
                        linkedTrip &&
                        ['Trip Completed', 'Cancelled'].includes(linkedTrip.status);
                      const isAlreadyStarted =
                        linkedTrip?.status === 'Trip Started' ||
                        linkedTrip?.status === 'Passengers Picked Up';

                      return (
                        <div
                          key={o.id}
                          className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                        >
                          <div>
                            <p className="text-sm font-bold text-[#0F172A]">
                              {o.providerName}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
                              {o.vehicleModel} ({o.registrationNumber}) · Driver: {o.driverName} (
                              {o.driverContact}) · ₹{o.expectedAmount.toLocaleString()}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {o.providerUid === currentUser.uid && !isTripDone && (
                              <button
                                type="button"
                                onClick={() => void handleStartOrOpenActiveTrip(o.rideId)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 via-teal-600 to-[#099EC3] rounded-xl hover:brightness-110 shadow-xs"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                {isAlreadyStarted ? 'Active Ride' : 'Start Ride'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void openRideById(o.rideId)}
                              className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-xl hover:bg-[#132C52]"
                            >
                              View Ride Details
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {myRidesTab === 'assigned_trips' && (
                <TripManagementView
                  trips={trips}
                  payments={payments}
                  currentUser={currentUser}
                  filterTab="active"
                  initialActiveTripId={initialActiveTripId}
                  onClearInitialActiveTrip={() => setInitialActiveTripId(null)}
                  onOpenRideDetails={(rideId) => void openRideById(rideId)}
                  onRefresh={refreshSecondaryData}
                  onToast={showToast}
                />
              )}

              {myRidesTab === 'completed_trips' && (
                <TripManagementView
                  trips={trips}
                  payments={payments}
                  currentUser={currentUser}
                  filterTab="completed"
                  onRepeatRide={canPostRide ? (id) => void handleRepeatRide(id) : undefined}
                  onRefresh={refreshSecondaryData}
                  onToast={showToast}
                />
              )}

              {myRidesTab === 'cancelled_trips' && (
                <TripManagementView
                  trips={trips}
                  payments={payments}
                  currentUser={currentUser}
                  filterTab="cancelled"
                  onRepeatRide={canPostRide ? (id) => void handleRepeatRide(id) : undefined}
                  onRefresh={refreshSecondaryData}
                  onToast={showToast}
                />
              )}
            </motion.div>
          )}

          {section === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="surface-card rounded-2xl p-1.5 inline-flex flex-wrap gap-1">
                  {(
                    [
                      { id: 'account', label: 'My Profile', Icon: UserCircle },
                      { id: 'vehicles', label: `My Vehicles (${myVehicles.length})`, Icon: CarFront },
                      { id: 'payments', label: `Payment Records (${payments.length})`, Icon: Receipt },
                    ] as Array<{ id: ProfileTab; label: string; Icon: React.FC<{ className?: string }> }>
                  ).map(({ id, label, Icon }) => {
                    const active = profileTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setProfileTab(id)}
                        className={`relative z-10 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap ${
                          active ? 'text-white' : 'text-slate-600 hover:text-[#0F172A]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="profileTabIndicator"
                            transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                            className="absolute inset-0 bg-[#0A192F] rounded-xl shadow-xs -z-10"
                          />
                        )}
                        <Icon className="w-4 h-4" />
                        {label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => void logOutUser()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-xl hover:bg-red-50 whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout</span>
                </button>
              </div>

              {profileTab === 'account' && (
                <DriverFleetView
                  currentUser={currentUser}
                  vehicles={myVehicles}
                  mode="profile"
                  onRefresh={async () => {
                    await onUserUpdated();
                    await refreshSecondaryData();
                  }}
                />
              )}

              {profileTab === 'vehicles' && (
                <DriverFleetView
                  currentUser={currentUser}
                  vehicles={myVehicles}
                  mode="vehicles"
                  onRefresh={refreshSecondaryData}
                />
              )}

              {profileTab === 'payments' && (
                <PaymentRecordsView
                  payments={payments}
                  currentUser={currentUser}
                  onRefresh={refreshSecondaryData}
                />
              )}
            </motion.div>
          )}

          {section === 'refer_earn' && (
            <motion.div
              key="refer_earn"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <ReferAndEarnView
                currentUser={currentUser}
                notifications={notifications}
                coinsBalance={coinsBalance}
              />
            </motion.div>
          )}

          {section === 'notifications' && (
            <motion.div
              key="notifications"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <NotificationsView
                notifications={notifications}
                trips={trips}
                currentUserRole={currentUser.role}
                onOpenRideId={openRideById}
                onOpenRefer={() => setSection('refer_earn')}
                onRepostRide={canPostRide ? (rideId) => void handleRepeatRide(rideId) : undefined}
              />
            </motion.div>
          )}

          {section === 'admin_console' && isAdmin && (
            <motion.div
              key="admin_console"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <AdminDashboard
                currentUser={currentUser}
                brand={brand}
                onBrandUpdated={onBrandUpdated}
                onRefreshParent={refreshSecondaryData}
                onOpenRide={openRideDetails}
              />
            </motion.div>
          )}

          {section === 'ride_details' && selectedRide && (
            <motion.div
              key={`ride_details_${selectedRide.id}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <RideDetailsView
                ride={selectedRide}
                assignedTrip={trips.find((t) => t.rideId === selectedRide.id)}
                currentUser={currentUser}
                myVehicles={myVehicles}
                focusSection={focusOffersSection ? 'offers' : undefined}
                onBack={() => {
                  setFocusOffersSection(false);
                  setSection('overview');
                }}
                onRepeatRide={canPostRide ? (id) => void handleRepeatRide(id) : undefined}
                onAcceptRide={currentUser.role === 'driver' ? handleDirectAcceptRide : undefined}
                onRefreshAll={refreshSecondaryData}
                onOfferAccepted={(acceptedRide, acceptedOffer) => {
                  setCelebration({
                    variant: 'driver_accepted',
                    rideCode: acceptedRide.rideCode,
                    title: 'Driver & Vehicle Assigned!',
                    subtitle: `${acceptedOffer.providerName} · ${acceptedOffer.vehicleModel} (${acceptedOffer.registrationNumber})`,
                    origin: acceptedRide.mainPickupLocation,
                    destination: acceptedRide.finalDropLocation,
                    meta: `Driver: ${acceptedOffer.driverName} · ₹${acceptedOffer.expectedAmount.toLocaleString()}`,
                  });
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-slate-200/80 bg-white/70">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-4 pb-20 sm:pb-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <BrandMark size="xs" brandName={brand.brandName} />
            <span className="font-display font-extrabold tracking-[-0.02em] text-[#0A192F]">
              <BrandWordmark brandName={brand.brandName} tone="light" />
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono-num">
            <span>{brand.supportEmail}</span>
            <span aria-hidden="true">·</span>
            <a href="tel:+919876543210" className="hover:text-[#0284C7] transition-colors">
              +91 9876543210
            </a>
          </div>
        </div>
      </footer>

      {/* Floating AI Co-Pilot Assistant (English & Telugu Voice + Text) */}
      <AICoPilotAssistant
        currentUser={currentUser}
        trips={trips}
        payments={payments}
        notifications={notifications}
        coinsBalance={coinsBalance}
        isAdmin={isAdmin}
        aboveMobilePostButton={false}
        open={aiDrawerOpen}
        onOpenChange={setAiDrawerOpen}
        onNavigateActiveRides={() => {
          setMyRidesTab('assigned_trips');
          setSection('my_rides');
        }}
        onNavigatePendingPayments={() => {
          setProfileTab('payments');
          setSection('profile');
        }}
        onNavigateReferAndEarn={() => {
          setSection('refer_earn');
        }}
        onPrefillPostRide={(prefill) => {
          if (!canPostRide) {
            setSection('overview');
            return;
          }
          setPostRidePrefill(prefill);
          setSection('post_ride');
        }}
      />

      {/* Driver Full Ride Details Modal */}
      <DriverRideDetailsModal
        trip={driverDetailsTrip}
        onClose={() => setDriverDetailsTrip(null)}
      />

      {/* iPhone Safari / Manual Add to Home Screen Tooltip Modal */}
      <AnimatePresence>
        {pwa.showIosTip && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => pwa.setShowIosTip(false)}
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0A192F]">
                  📲 Install BandiShuru App
                </h3>
                <button
                  type="button"
                  onClick={() => pwa.setShowIosTip(false)}
                  aria-label="Close install instructions"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                {pwa.isIos
                  ? "Tap the Share icon at the bottom of Safari, then select 'Add to Home Screen'."
                  : "Open your browser menu (⋮) and tap 'Install app' or 'Add to Home screen'."}
              </p>
              <button
                type="button"
                onClick={() => pwa.setShowIosTip(false)}
                className="w-full py-2 rounded-xl bg-[#0A192F] text-white text-xs font-bold hover:opacity-95"
              >
                Got it
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Ride Details Modal opened from Dashboard Popup or Start Ride */}
      <ActiveRideModal
        trip={dashboardActiveTrip}
        currentUser={currentUser}
        onClose={() => setDashboardActiveTrip(null)}
        onRefresh={refreshSecondaryData}
        onTripUpdated={(updated) => setDashboardActiveTrip(updated)}
        onTripCompleted={(completed) => {
          setDashboardActiveTrip(null);
          setDashboardCompletedTrip(completed);
        }}
        onOpenRideDetails={(rideId) => void openRideById(rideId)}
        onToast={showToast}
      />

      {/* Post-Ride Payment Settlement / Reminder Modal */}
      <PostRidePaymentModal
        trip={dashboardCompletedTrip}
        payments={payments}
        currentUser={currentUser}
        onClose={() => setDashboardCompletedTrip(null)}
        onRefresh={refreshSecondaryData}
        onToast={showToast}
      />

      {/* Moving-Car Dispatch Celebration Overlay */}
      <DispatchCelebrationOverlay data={celebration} onClose={() => setCelebration(null)} />
    </div>
  );
};
