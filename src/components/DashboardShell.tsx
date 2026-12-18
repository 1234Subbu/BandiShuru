import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Bell,
  Calendar,
  CarFront,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  Inbox,
  LogOut,
  Menu,
  Phone,
  Play,
  Plus,
  Receipt,
  Shield,
  Truck,
  UserCircle,
  X,
} from 'lucide-react';
import { BrandMark, BrandWordmark } from './BrandMark';
import type { BrandConfig } from '../config/brand';
import {
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  type AppNotification,
  type AppUser,
  type PaymentRecord,
  type RideRequirement,
  type TripRecord,
  type Vehicle,
  type VehicleOffer,
} from '../types/fleet';
import {
  acceptRideDirectly,
  acceptVehicleOffer,
  getMyVehicles,
  getOffersByPoster,
  getOffersByProvider,
  getPaymentRecordsForUser,
  getRideRequirementById,
  getTripsForUser,
  isAuthorizedAdminEmail,
  rejectVehicleOffer,
  subscribeAvailableRides,
  subscribeMyPostedRides,
  subscribeNotifications,
  subscribeOffersByPoster,
  subscribeTripsForUser,
  updateTripProgress,
  withdrawVehicleOffer,
} from '../services/fleetService';
import { formatFirestoreTime, logOutUser } from '../lib/firebase';
import { PostRideForm } from './PostRideForm';
import { AvailableRidesView } from './AvailableRidesView';
import { RideDetailsView } from './RideDetailsView';
import { TripManagementView } from './TripManagementView';
import { ActiveRideModal } from './ActiveRideModal';
import { PostRidePaymentModal } from './PostRidePaymentModal';
import { PaymentRecordsView } from './PaymentRecordsView';
import { DriverFleetView } from './DriverFleetView';
import { NotificationsView } from './NotificationsView';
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
  | 'requests'
  | 'profile'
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
  const isAdmin =
    currentUser.role === 'admin' && isAuthorizedAdminEmail(currentUser.email);

  const [section, setSection] = useState<NavSection>(initialSection || 'overview');
  const [myRidesTab, setMyRidesTab] = useState<MyRidesTab>('assigned_trips');
  const [profileTab, setProfileTab] = useState<ProfileTab>('account');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Real-time Firestore subscriptions
  const [availableRides, setAvailableRides] = useState<RideRequirement[]>([]);
  const [myPostedRides, setMyPostedRides] = useState<RideRequirement[]>([]);
  const [ridesLoading, setRidesLoading] = useState(true);

  const [myVehicles, setMyVehicles] = useState<Vehicle[]>([]);
  const [receivedOffers, setReceivedOffers] = useState<VehicleOffer[]>([]);
  const [myOffers, setMyOffers] = useState<VehicleOffer[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [selectedRide, setSelectedRide] = useState<RideRequirement | null>(null);
  const [focusOffersSection, setFocusOffersSection] = useState(false);
  const [initialActiveTripId, setInitialActiveTripId] = useState<string | null>(null);
  const [dashboardActiveTrip, setDashboardActiveTrip] = useState<TripRecord | null>(null);
  const [dashboardCompletedTrip, setDashboardCompletedTrip] = useState<TripRecord | null>(null);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<DispatchCelebrationData | null>(null);
  const availableSectionRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const notifsInitRef = useRef(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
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
    seenNotifIdsRef.current.clear();
    setRidesLoading(true);
    const unsubAvailable = subscribeAvailableRides((items) => {
      setAvailableRides(items);
      setRidesLoading(false);
    });
    const unsubMine = subscribeMyPostedRides(currentUser.uid, (items) => {
      setMyPostedRides(items);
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
    const unsubNotifs = subscribeNotifications(
      currentUser.uid,
      (rows) => {
        setNotifications(rows);
        if (!notifsInitRef.current) {
          notifsInitRef.current = true;
          rows.forEach((n) => {
            if (n.id) seenNotifIdsRef.current.add(n.id);
          });
          return;
        }

        const newlyArrivedAccepted = rows.find(
          (n) =>
            n.id &&
            !seenNotifIdsRef.current.has(n.id) &&
            !n.read &&
            n.category === 'offer_accepted'
        );

        const newlyArrivedRideApproved = rows.find(
          (n) =>
            n.id &&
            !seenNotifIdsRef.current.has(n.id) &&
            !n.read &&
            n.category === 'ride_approved'
        );

        rows.forEach((n) => {
          if (n.id) seenNotifIdsRef.current.add(n.id);
        });

        if (newlyArrivedAccepted) {
          const routeMatch = newlyArrivedAccepted.message.match(/for (.+?) to (.+?) on /);
          const codeMatch = newlyArrivedAccepted.title.match(/([A-Z]+-\d+)/);
          setCelebration({
            variant: 'driver_accepted',
            rideCode: codeMatch?.[1] || 'TRIP',
            title: newlyArrivedAccepted.title || 'Your Vehicle Offer Was Accepted!',
            subtitle: newlyArrivedAccepted.message,
            origin: routeMatch?.[1] || 'Pickup Corridor',
            destination: routeMatch?.[2] || 'Destination Hub',
            meta: 'Trip confirmed in My Rides -> Assigned Trips',
          });
          void refreshRef.current();
        } else if (newlyArrivedRideApproved) {
          setToastMsg(newlyArrivedRideApproved.message);
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(newlyArrivedRideApproved.title, {
              body: newlyArrivedRideApproved.message,
            });
          }
          void refreshRef.current();
        }
      },
      isAdmin
    );

    return () => {
      unsubAvailable();
      unsubMine();
      unsubTrips();
      unsubReceivedOffers();
      unsubNotifs();
    };
  }, [currentUser.uid, currentUser.role, isAdmin]);

  useEffect(() => {
    void refreshSecondaryData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.uid]);

  const getCreatedMs = (ts: unknown): number => {
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
      const t = ts as { seconds?: number; nanoseconds?: number };
      return (t.seconds ?? 0) * 1000 + Math.floor((t.nanoseconds ?? 0) / 1e6);
    }
    return 0;
  };

  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const pendingReceivedOffers = [...receivedOffers]
    .filter((o) => o.status === 'Pending')
    .sort((a, b) => getCreatedMs(a.createdAt) - getCreatedMs(b.createdAt));
  const supervisorAcceptedTrips = [...trips]
    .filter((t) => t.posterUid === currentUser.uid)
    .sort((a, b) => getCreatedMs(b.createdAt) - getCreatedMs(a.createdAt));
  const requestsCount = supervisorAcceptedTrips.length + pendingReceivedOffers.length;
  const activeTripsCount = trips.filter(
    (t) => !['Trip Completed', 'Cancelled'].includes(t.status)
  ).length;
  const startedDriverTrip =
    trips.find(
      (t) =>
        t.providerUid === currentUser.uid &&
        ['Trip Started', 'Passengers Picked Up'].includes(t.status)
    ) || null;
  const acceptedOffersList = [
    ...myOffers.filter((o) => o.status === 'Accepted'),
    ...receivedOffers.filter((o) => o.status === 'Accepted'),
  ];
  const uniqueAcceptedOffers = acceptedOffersList.filter(
    (offer, idx, arr) => arr.findIndex((x) => x.id === offer.id) === idx
  );

  const openRideDetails = async (ride: RideRequirement, focusSection?: 'offers') => {
    setFocusOffersSection(focusSection === 'offers');
    setSelectedRide(ride);
    setSection('ride_details');
    setMobileMenuOpen(false);
    if (focusSection !== 'offers') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openRideById = async (rideId: string, focusSection?: 'offers') => {
    const found =
      availableRides.find((r) => r.id === rideId) ||
      myPostedRides.find((r) => r.id === rideId) ||
      (await getRideRequirementById(rideId));
    if (found) {
      await openRideDetails(found, focusSection);
    }
  };

  const handleDirectAcceptRide = async (ride: RideRequirement) => {
    await acceptRideDirectly({
      ride,
      driver: currentUser,
      vehicles: myVehicles,
    });
    await refreshSecondaryData();
    setCelebration({
      variant: 'driver_accepted',
      rideCode: ride.rideCode,
      title: 'Ride Approved & Assigned!',
      subtitle: `${ride.mainPickupLocation} → ${ride.finalDropLocation} · ₹${ride.expectedPaymentAmount.toLocaleString()}`,
      origin: ride.mainPickupLocation,
      destination: ride.finalDropLocation,
      meta: 'Confirmed directly — check My Rides → Active & Assigned Trips',
    });
    showToast('Ride approved and assigned to you!');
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
              <button
                type="button"
                onClick={() => setSection('overview')}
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

              {(currentUser.role === 'supervisor' || requestsCount > 0 || isAdmin) && (
                <button
                  type="button"
                  onClick={() => setSection('requests')}
                  className={`relative z-10 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 ${
                    section === 'requests'
                      ? 'text-[#0A192F] font-semibold'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {section === 'requests' && (
                    <motion.span
                      layoutId="topNavIndicator"
                      transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/70 -z-10"
                    />
                  )}
                  <span>Requests</span>
                  <span className="text-xs font-mono-num font-bold text-[#0284C7]">
                    ({requestsCount})
                  </span>
                </button>
              )}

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

            {pendingReceivedOffers.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSection('requests');
                  setMobileMenuOpen(false);
                }}
                aria-label="Offers"
                className={`md:hidden relative inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold rounded-xl border whitespace-nowrap shrink-0 ${
                  section === 'requests'
                    ? 'bg-sky-50 border-sky-200 text-[#0284C7]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Inbox className="w-3.5 h-3.5 text-[#0284C7]" />
                <span>Offers</span>
                <span className="font-mono-num font-bold text-[#0284C7]">
                  ({pendingReceivedOffers.length})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSection('notifications');
                setMobileMenuOpen(false);
              }}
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
              <button
                type="button"
                onClick={() => {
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
              {(currentUser.role === 'supervisor' || requestsCount > 0 || isAdmin) && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('requests');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl flex items-center justify-between"
                >
                  <span>Requests</span>
                  <span className="font-mono-num text-xs font-bold text-[#0284C7]">
                    {requestsCount}
                  </span>
                </button>
              )}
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

      {/* Success Toast */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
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
        )}
      </AnimatePresence>

      {/* Main Content Viewport */}
      <main className="flex-1 w-full max-w-[1320px] mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-5 pb-20 sm:pb-8">
        {/* Top Active Ride Banner Popup */}
        <AnimatePresence>
          {startedDriverTrip && !dashboardActiveTrip && (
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
              className="space-y-6"
            >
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
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-tight truncate">
                    {currentUser.agencyName || currentUser.fullName}
                  </h1>

                  <div className="grid grid-cols-2 sm:flex sm:flex-row items-center gap-2 sm:gap-3 w-full sm:w-auto shrink-0">
                    <motion.button
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      onClick={scrollToAvailableRides}
                      className="min-h-[40px] sm:min-h-[42px] min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-5 py-2 text-[11px] sm:text-sm font-semibold text-[#0A192F] bg-white rounded-xl hover:bg-sky-50 shadow-sm whitespace-nowrap"
                    >
                      <ClipboardList className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#0284C7] shrink-0" />
                      <span className="truncate">Available Rides ({availableRides.length})</span>
                    </motion.button>

                    <motion.button
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      onClick={() => setSection('post_ride')}
                      className="min-h-[40px] sm:min-h-[42px] min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-5 py-2 text-[11px] sm:text-sm font-semibold text-white bg-gradient-to-r from-[#0284C7] to-[#0EA5E9] rounded-xl hover:brightness-105 shadow-md shadow-sky-950/25 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span className="truncate">Post a Ride</span>
                    </motion.button>
                  </div>
                </div>
              </motion.section>

              {/* Incoming Driver Requests on Dashboard (oldest first -> latest at bottom) */}
              {pendingReceivedOffers.length > 0 && (
                <section className="surface-card rounded-2xl p-5 space-y-3 border-sky-200/90 bg-gradient-to-r from-sky-50/50 via-white to-white">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                      <Inbox className="w-4 h-4 text-[#0284C7]" />
                      Requests ({pendingReceivedOffers.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('requests')}
                      className="text-xs font-semibold text-[#0284C7] hover:underline"
                    >
                      Open Requests
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {pendingReceivedOffers.map((o, idx) => renderPendingRequestRow(o, idx))}
                  </div>
                </section>
              )}

              {/* Primary Focus: Live Available Rides */}
              <div ref={availableSectionRef}>
                <AvailableRidesView
                  rides={availableRides}
                  loading={ridesLoading}
                  currentUid={currentUser.uid}
                  title="Available Rides"
                  onAcceptRide={handleDirectAcceptRide}
                  onAcceptError={(msg) => showToast(msg)}
                />
              </div>
            </motion.div>
          )}

          {section === 'post_ride' && (
            <motion.div
              key="post_ride"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              <PostRideForm
                currentUser={currentUser}
                openRidesCount={availableRides.length}
                onViewAvailableRides={() => setSection('overview')}
                onSuccess={async (created) => {
                  showToast('Ride published! It is now visible in Available Rides.');
                  setCelebration({
                    variant: 'ride_posted',
                    rideCode: created.rideCode,
                    title: 'Ride Posted Live!',
                    subtitle:
                      'Your passenger requirement is now visible to verified drivers & fleet partners.',
                    origin: created.mainPickupLocation,
                    destination: created.finalDropLocation,
                    meta: `${created.passengerCount} pax · ₹${created.expectedPaymentAmount.toLocaleString()}`,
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
                  <p className="text-sm text-slate-600 mt-0.5">
                    Track your posted requirements, submitted vehicle offers, and active trips.
                  </p>
                </div>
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
              </div>

              {/* Interactive Operations Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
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
                  onRefresh={refreshSecondaryData}
                  onToast={showToast}
                />
              )}
            </motion.div>
          )}

          {section === 'requests' && (
            <motion.div
              key="requests"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-[#0F172A]">Requests</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Driver-accepted rides with assigned driver and trip details.
                  </p>
                </div>
                <span className="text-xs font-mono-num font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                  {supervisorAcceptedTrips.length} accepted
                </span>
              </div>

              {supervisorAcceptedTrips.length === 0 && pendingReceivedOffers.length === 0 ? (
                <div className="surface-card rounded-2xl p-12 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center mx-auto mb-3">
                    <Inbox className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-[#0F172A] mb-1">
                    No driver-accepted rides yet
                  </h3>
                  <p className="text-sm text-slate-500">
                    As soon as a driver slides to accept one of your posted rides, their driver and
                    trip details will appear here automatically.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {supervisorAcceptedTrips.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {supervisorAcceptedTrips.map((trip) => {
                        const linkedRide = myPostedRides.find((r) => r.id === trip.rideId);
                        const linkedPayment = payments.find(
                          (p) => p.tripId === trip.id || p.rideId === trip.rideId
                        );
                        const shiftType = extractTripShiftType(linkedRide?.specialInstructions);
                        const shiftTime = extractTripShiftTime(
                          linkedRide?.specialInstructions,
                          linkedRide?.expectedArrivalTime
                        );
                        const payoutAmount =
                          linkedPayment?.agreedAmount ?? linkedRide?.expectedPaymentAmount ?? 0;

                        return (
                          <div
                            key={trip.id}
                            className="surface-card rounded-xl p-3 space-y-2 border-emerald-200/70"
                          >
                            {/* Top Status & Date */}
                            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 shrink-0">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Approved
                                </span>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-[#0284C7] border border-sky-200/70 truncate">
                                  {trip.status}
                                </span>
                              </div>
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold font-mono-num text-[#0A192F] shrink-0">
                                <Calendar className="w-3 h-3 text-[#0284C7]" />
                                {trip.travelDate}
                              </span>
                            </div>

                            {/* Trip Route & Times */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="font-display text-sm font-bold text-[#0A192F] truncate">
                                  {linkedRide
                                    ? `${linkedRide.mainPickupLocation} → ${linkedRide.finalDropLocation}`
                                    : trip.routeSummary}
                                </h3>
                                {linkedRide?.vehicleType && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-[#0A192F] text-[11px] font-semibold shrink-0">
                                    <CarFront className="w-3 h-3 text-[#0284C7]" />
                                    {linkedRide.vehicleType}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600 font-mono-num">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-[#0284C7]" />
                                  Reporting: <strong className="text-[#0A192F]">{trip.reportingTime}</strong>
                                </span>
                                {shiftType && shiftTime && (
                                  <span>
                                    {shiftType}: <strong className="text-[#0A192F]">{shiftTime}</strong>
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Driver Details Compact Strip */}
                            <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#0A192F] truncate">
                                  {trip.driverName || trip.providerName || 'Assigned Driver'}
                                </p>
                                <p className="text-[11px] text-slate-600 font-mono-num truncate">
                                  {trip.vehicleRegistration || 'Vehicle Assigned'}
                                  {trip.driverContact ? ` · ${trip.driverContact}` : ''}
                                </p>
                              </div>
                              {trip.driverContact && (
                                <a
                                  href={`tel:${trip.driverContact}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-50 text-[#0284C7] border border-sky-200 text-[11px] font-bold hover:bg-sky-100 shrink-0"
                                >
                                  <Phone className="w-3 h-3" />
                                  Call
                                </a>
                              )}
                            </div>

                            {/* Payout Footer */}
                            <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2">
                              <span className="text-base font-black font-mono-num text-emerald-700 leading-none">
                                ₹{payoutAmount.toLocaleString()}
                              </span>
                              <span className="text-[11px] font-semibold text-slate-700 truncate">
                                {linkedPayment
                                  ? `${formatPaymentTypeLabel(
                                      linkedPayment.paymentType,
                                      linkedPayment.notes
                                    )} · ${linkedPayment.status}`
                                  : linkedRide
                                  ? formatPaymentTypeLabel(
                                      linkedRide.paymentType,
                                      linkedRide.paymentNotes
                                    )
                                  : 'Approved'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {pendingReceivedOffers.length > 0 && (
                    <div className="surface-card rounded-2xl divide-y divide-slate-100 overflow-hidden">
                      <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 text-xs font-bold text-slate-700">
                        Pending Vehicle Offers ({pendingReceivedOffers.length})
                      </div>
                      {pendingReceivedOffers.map((o, idx) => renderPendingRequestRow(o, idx, true))}
                    </div>
                  )}
                </div>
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
                onOpenRideId={openRideById}
                onStartRideByRideId={handleStartOrOpenActiveTrip}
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
                currentUser={currentUser}
                myVehicles={myVehicles}
                focusSection={focusOffersSection ? 'offers' : undefined}
                onBack={() => {
                  setFocusOffersSection(false);
                  setSection('overview');
                }}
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

      {/* Mobile Floating Post a Ride Button */}
      {section !== 'post_ride' && (
        <motion.button
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={() => setSection('post_ride')}
          className="sm:hidden fixed bottom-5 right-5 z-40 min-h-[48px] inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-full shadow-lg shadow-sky-950/25"
        >
          <Plus className="w-4 h-4" />
          Post a Ride
        </motion.button>
      )}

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
