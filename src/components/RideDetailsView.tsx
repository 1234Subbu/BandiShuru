import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  Flag,
  Lock,
  MapPin,
  Navigation,
  Phone,
  ShieldCheck,
  Truck,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  VEHICLE_TYPES,
  extractEscortInfo,
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  formatTripStatusLabel,
  stripInternalMeta,
  type AppUser,
  type PassengerRecord,
  type PickupStop,
  type RideRequirement,
  type TripRecord,
  type TripStatusHistoryEntry,
  type Vehicle,
  type VehicleOffer,
  type VehicleType,
} from '../types/fleet';
import {
  acceptVehicleOffer,
  cancelRideRequirement,
  getOffersForRide,
  getRidePassengers,
  getRidePickupStops,
  getTripStatusHistory,
  logActivity,
  rejectVehicleOffer,
  reorderPickupStops,
  submitComplaint,
  submitVehicleOffer,
  withdrawVehicleOffer,
} from '../services/fleetService';
import { formatFirestoreTime } from '../lib/firebase';
import { SlideToAcceptButton } from './SlideToAcceptButton';

interface RideDetailsViewProps {
  ride: RideRequirement;
  assignedTrip?: TripRecord;
  currentUser: AppUser;
  myVehicles: Vehicle[];
  focusSection?: 'offers';
  onBack: () => void;
  onRefreshAll: () => Promise<void>;
  onRepeatRide?: (rideId: string) => void;
  onAcceptRide?: (ride: RideRequirement) => Promise<void>;
  onOfferAccepted?: (ride: RideRequirement, offer: VehicleOffer) => void;
}

const STATUS_LABELS: Record<RideRequirement['status'], string> = {
  open: 'Open',
  Pending: 'Open',
  offers_received: 'Offer Received',
  assigned: 'Driver Assigned',
  accepted: 'Accepted',
  approved: 'Approved',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export const RideDetailsView: React.FC<RideDetailsViewProps> = ({
  ride,
  assignedTrip,
  currentUser,
  myVehicles,
  focusSection,
  onBack,
  onRefreshAll,
  onRepeatRide,
  onAcceptRide,
  onOfferAccepted,
}) => {
  const isPoster = ride.posterUid === currentUser.uid;
  const isAdmin = currentUser.role === 'admin';
  const canManageOffers = isPoster || isAdmin;
  const offersSectionRef = useRef<HTMLElement | null>(null);

  const [passengers, setPassengers] = useState<PassengerRecord[]>([]);
  const [stops, setStops] = useState<PickupStop[]>([]);
  const [offers, setOffers] = useState<VehicleOffer[]>([]);
  const [tripHistory, setTripHistory] = useState<TripStatusHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showRouteMap, setShowRouteMap] = useState(false);
  const [savingStops, setSavingStops] = useState(false);
  const [busyOfferId, setBusyOfferId] = useState<string | null>(null);

  const rideShiftType = extractTripShiftType(ride.specialInstructions);
  const isLogoutRide = rideShiftType === 'Logout';

  const isAssignedDriver =
    Boolean(ride.assignedProviderUid && ride.assignedProviderUid === currentUser.uid) ||
    offers.some((o) => o.status === 'Accepted' && o.providerUid === currentUser.uid);
  const canViewPassengersAndRoute = isPoster || isAdmin || isAssignedDriver;

  const [showOfferModal, setShowOfferModal] = useState(false);
  const eligibleVehicles = myVehicles.filter(
    (v) =>
      v.verificationStatus === 'verified' &&
      v.availabilityStatus === 'Available' &&
      v.seatingCapacity >= Math.ceil(ride.passengerCount / Math.max(1, ride.vehiclesRequired))
  );

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    eligibleVehicles[0]?.id || ''
  );
  const [offerForm, setOfferForm] = useState({
    accountType: (currentUser.role === 'supervisor' ? 'Agency' : 'Independent Driver') as
      | 'Agency'
      | 'Independent Driver',
    vehicleType: eligibleVehicles[0]?.vehicleType || ride.vehicleType,
    registrationNumber: eligibleVehicles[0]?.registrationNumber || '',
    vehicleModel: eligibleVehicles[0]?.model || '',
    driverName: currentUser.role === 'driver' ? currentUser.fullName : '',
    driverContact: currentUser.mobile || '',
    availableSeats: String(
      eligibleVehicles[0]?.seatingCapacity || Math.max(4, ride.passengerCount)
    ),
    expectedAmount: String(ride.expectedPaymentAmount || 0),
    availabilityConfirmed: true,
    notes: '',
  });
  const [offerError, setOfferError] = useState('');
  const [offerSubmitting, setOfferSubmitting] = useState(false);
  const [actionBanner, setActionBanner] = useState('');

  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] = useState('Incorrect Employee / Pickup Info');
  const [reportDesc, setReportDesc] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const loadDetails = async () => {
    setLoading(true);
    try {
      const offerRows = await getOffersForRide(ride.id, currentUser.uid, ride.posterUid, isAdmin);
      setOffers(offerRows);

      const assignedToCurrentUser =
        Boolean(ride.assignedProviderUid && ride.assignedProviderUid === currentUser.uid) ||
        offerRows.some((o) => o.status === 'Accepted' && o.providerUid === currentUser.uid);
      const canAccessManifest = isPoster || isAdmin || assignedToCurrentUser;

      if (canAccessManifest) {
        const [pax, stopRows] = await Promise.all([
          getRidePassengers(ride.id),
          getRidePickupStops(ride.id),
        ]);
        setPassengers(pax);
        setStops(stopRows);

        if (!isPoster) {
          await logActivity({
            actorUid: currentUser.uid,
            actorName: currentUser.fullName,
            actorRole: currentUser.role,
            action: 'PASSENGER_CONTACT_ACCESSED',
            entityType: 'ride_requirement',
            entityId: ride.id,
            details: `Viewed manifest for ${ride.rideCode} (${pax.length} employees)`,
          });
        }
      } else {
        setPassengers([]);
        setStops([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride.id]);

  useEffect(() => {
    if (!assignedTrip?.id) {
      setTripHistory([]);
      return;
    }
    let active = true;
    void getTripStatusHistory(assignedTrip.id)
      .then((rows) => {
        if (active) setTripHistory(rows);
      })
      .catch(() => {
        if (active) setTripHistory([]);
      });
    return () => {
      active = false;
    };
  }, [assignedTrip?.id, assignedTrip?.status]);

  useEffect(() => {
    if (focusSection === 'offers' && !loading) {
      const timer = window.setTimeout(() => {
        offersSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 140);
      return () => window.clearTimeout(timer);
    }
  }, [focusSection, loading]);

  const handleVehicleSelect = (vehId: string) => {
    setSelectedVehicleId(vehId);
    const found = myVehicles.find((v) => v.id === vehId);
    if (found) {
      setOfferForm((prev) => ({
        ...prev,
        vehicleType: found.vehicleType,
        registrationNumber: found.registrationNumber,
        vehicleModel: found.model,
        availableSeats: String(found.seatingCapacity),
      }));
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setOfferError('');
    const modelResolved = offerForm.vehicleModel.trim() || offerForm.vehicleType;
    if (
      offerForm.registrationNumber.trim().length < 4 ||
      offerForm.driverName.trim().length < 2 ||
      offerForm.driverContact.trim().length < 7
    ) {
      setOfferError(
        'Please complete vehicle registration number (4+ chars), driver name, and mobile number (7+ digits).'
      );
      return;
    }
    if (!offerForm.availabilityConfirmed) {
      setOfferError('Please confirm vehicle and driver availability for this schedule.');
      return;
    }

    setOfferSubmitting(true);
    try {
      await submitVehicleOffer({
        ride,
        provider: currentUser,
        accountType: offerForm.accountType,
        vehicleId: selectedVehicleId || undefined,
        vehicleType: offerForm.vehicleType,
        registrationNumber: offerForm.registrationNumber,
        vehicleModel: modelResolved,
        driverName: offerForm.driverName,
        driverContact: offerForm.driverContact,
        availableSeats: Number(offerForm.availableSeats),
        expectedAmount: Number(offerForm.expectedAmount),
        notes: offerForm.notes,
      });
      setShowOfferModal(false);
      setActionBanner('Vehicle offer submitted! The posting supervisor has been notified.');
      await loadDetails();
      await onRefreshAll();
    } catch (err) {
      setOfferError(err instanceof Error ? err.message : 'Failed to submit vehicle offer.');
    } finally {
      setOfferSubmitting(false);
    }
  };

  const handleAcceptOffer = async (offer: VehicleOffer) => {
    setActionBanner('');
    setBusyOfferId(offer.id);
    try {
      await acceptVehicleOffer({
        ride,
        offer,
        allOffersForRide: offers,
        supervisor: currentUser,
      });
      setActionBanner(
        `Assigned ${offer.registrationNumber} (${offer.providerName}). This ride has been removed from Available Rides.`
      );
      onOfferAccepted?.(ride, offer);
      await loadDetails();
      await onRefreshAll();
    } catch (err) {
      setActionBanner(err instanceof Error ? err.message : 'Could not accept offer.');
    } finally {
      setBusyOfferId(null);
    }
  };

  const handleRejectOffer = async (offer: VehicleOffer) => {
    setBusyOfferId(offer.id);
    try {
      await rejectVehicleOffer(offer, currentUser);
      setActionBanner(`Offer from ${offer.providerName} marked as rejected.`);
      await loadDetails();
    } finally {
      setBusyOfferId(null);
    }
  };

  const handleWithdrawOffer = async (offer: VehicleOffer) => {
    setBusyOfferId(offer.id);
    try {
      await withdrawVehicleOffer(offer);
      setActionBanner('Your offer was withdrawn.');
      await loadDetails();
    } finally {
      setBusyOfferId(null);
    }
  };

  const handleMoveStop = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= stops.length) return;
    const updated = [...stops];
    const tmp = updated[index];
    updated[index] = updated[target];
    updated[target] = tmp;
    const reindexed = updated.map((s, idx) => ({ ...s, stopOrder: idx }));
    setStops(reindexed);
    setSavingStops(true);
    try {
      await reorderPickupStops(ride.id, reindexed);
      setActionBanner('Pickup stop order updated.');
    } finally {
      setSavingStops(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportDesc.trim()) return;
    setReportSubmitting(true);
    try {
      await submitComplaint({
        reporter: currentUser,
        rideId: ride.id,
        category: reportCategory,
        description: reportDesc,
      });
      setShowReportModal(false);
      setReportDesc('');
      setActionBanner('Report submitted to platform administrators for review.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const waypointStops = stops.filter((s) => s.stopType === 'pickup');
  const mapsEmbedUrl = mapsApiKey
    ? `https://www.google.com/maps/embed/v1/directions?key=${encodeURIComponent(
        mapsApiKey
      )}&origin=${encodeURIComponent(ride.mainPickupLocation)}&destination=${encodeURIComponent(
        ride.finalDropLocation
      )}${
        waypointStops.length > 0
          ? `&waypoints=${waypointStops.map((s) => encodeURIComponent(s.locationName)).join('|')}`
          : ''
      }`
    : null;

  const googleMapsDirectionsUrl =
    stops.length >= 2
      ? `https://www.google.com/maps/dir/${stops
          .map((s) => encodeURIComponent(s.locationName))
          .join('/')}`
      : `https://www.google.com/maps/dir/${encodeURIComponent(
          ride.mainPickupLocation
        )}/${encodeURIComponent(ride.finalDropLocation)}`;

  const isDriverUser = currentUser.role === 'driver';
  const myExistingOffer = offers.find((o) => o.providerUid === currentUser.uid);
  const canDirectAccept =
    !isPoster &&
    isDriverUser &&
    ['open', 'Pending', 'offers_received'].includes(ride.status) &&
    !ride.assignedProviderUid &&
    !ride.acceptedOfferId &&
    Boolean(onAcceptRide);
  // Drivers never use the legacy "Offer Vehicle" flow — they always use "Slide to Accept"
  const canSubmitOffer =
    !isPoster &&
    !isDriverUser &&
    ['open', 'offers_received'].includes(ride.status) &&
    (!myExistingOffer || myExistingOffer.status === 'Withdrawn');

  return (
    <div className="max-w-5xl mx-auto space-y-3">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-slate-600 hover:text-[#0A192F]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {canSubmitOffer && (
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => setShowOfferModal(true)}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-lg hover:opacity-95 shadow-sm whitespace-nowrap"
            >
              <Truck className="w-3.5 h-3.5 text-sky-200" />
              Offer Vehicle
            </motion.button>
          )}
          {(currentUser.role === 'driver' || currentUser.role === 'admin') &&
            ride.supervisorMobile && (
              <a
                href={`tel:${ride.supervisorMobile}`}
                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0A192F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Phone className="w-3 h-3 text-[#0284C7]" />
                📞 Call Supervisor
              </a>
            )}
          {(currentUser.role === 'supervisor' || currentUser.role === 'admin') &&
            (assignedTrip?.driverContact || ride.driverPhone) && (
              <a
                href={`tel:${assignedTrip?.driverContact || ride.driverPhone}`}
                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 border border-emerald-700 rounded-lg hover:bg-emerald-700 whitespace-nowrap"
              >
                <Phone className="w-3 h-3" />
                📞 Call Driver
              </a>
            )}
          {canViewPassengersAndRoute && (
            <button
              type="button"
              onClick={() => setShowRouteMap(!showRouteMap)}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0A192F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Navigation className="w-3 h-3 text-[#0284C7]" />
              {showRouteMap ? 'Hide Map' : 'Route Map'}
            </button>
          )}
          {canManageOffers && onRepeatRide && (
            <button
              type="button"
              onClick={() => onRepeatRide(ride.id)}
              className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#0284C7] bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100 whitespace-nowrap"
            >
              🔄 Repeat Ride
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Flag className="w-3 h-3" />
            Report
          </button>
        </div>
      </div>

      {actionBanner && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-3 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{actionBanner}</span>
        </motion.div>
      )}

      {/* Compact Ride Summary Card */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="surface-card rounded-xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-sky-200 mb-1">
              {extractTripShiftType(ride.specialInstructions) && (
                <span className="px-1.5 py-0.5 rounded bg-white/15 font-bold text-white">
                  {extractTripShiftType(ride.specialInstructions)}:{' '}
                  {extractTripShiftTime(ride.specialInstructions, ride.expectedArrivalTime) || '—'}
                </span>
              )}
              <span className="font-semibold text-white">{STATUS_LABELS[ride.status]}</span>
            </div>
            <h1 className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-1.5 leading-snug">
              <span>{ride.mainPickupLocation}</span>
              <ArrowRight className="w-4 h-4 text-sky-300 shrink-0" />
              <span>{ride.finalDropLocation}</span>
            </h1>
          </div>

          {isPoster && ['open', 'offers_received'].includes(ride.status) && (
            <button
              type="button"
              onClick={async () => {
                await cancelRideRequirement(ride.id, currentUser);
                setActionBanner('Ride cancelled.');
                await onRefreshAll();
              }}
              className="min-h-[32px] px-3 py-1 text-xs font-semibold text-red-100 bg-red-500/20 border border-red-300/30 rounded-lg hover:bg-red-500/30 whitespace-nowrap"
            >
              Cancel Ride
            </button>
          )}
        </div>

        <dl className="p-3.5 grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <dt className="text-[10px] font-medium text-slate-500">Supervisor</dt>
            <dd className="font-semibold text-[#0F172A] mt-0.5 truncate">
              {ride.supervisorName}
              {ride.agencyName ? ` · ${ride.agencyName}` : ''}
            </dd>
            <a
              href={`tel:${ride.supervisorMobile}`}
              className="inline-flex items-center gap-1 text-[11px] font-mono-num font-semibold text-[#0284C7] hover:underline mt-0.5"
            >
              <Phone className="w-3 h-3" />
              {ride.supervisorMobile}
            </a>
          </div>
          <div>
            <dt className="text-[10px] font-medium text-slate-500">Travel Date &amp; Time</dt>
            <dd className="font-bold font-mono-num text-[#0A192F] mt-0.5 text-sm">
              {ride.travelDate} · {ride.reportingTime}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-medium text-slate-500">Employees &amp; Vehicle</dt>
            <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5">
              {ride.passengerCount} {ride.passengerCount === 1 ? 'Employee' : 'Employees'} ·{' '}
              {ride.vehiclesRequired} {ride.vehiclesRequired === 1 ? 'Vehicle' : 'Vehicles'}
              {ride.vehicleType ? ` (${ride.vehicleType})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold text-emerald-800">Payment</dt>
            <dd className="font-extrabold font-mono-num text-sm text-emerald-700 mt-0.5">
              ₹{ride.expectedPaymentAmount.toLocaleString()}
              <span className="font-sans font-semibold text-[11px] text-slate-600 ml-1">
                · {formatPaymentTypeLabel(ride.paymentType, ride.paymentNotes)}
              </span>
            </dd>
            {(() => {
              const escort = extractEscortInfo(ride.specialInstructions, ride.paymentNotes);
              if (!escort.escortRequired) return null;
              return (
                <dd className="mt-1">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold">
                    👮 Escort Included (+ ₹{escort.escortAmount})
                  </span>
                </dd>
              );
            })()}
          </div>
          {[
            ride.luggageRequirements,
            stripInternalMeta(ride.specialInstructions),
            stripInternalMeta(ride.paymentNotes),
          ].filter(Boolean).length > 0 && (
            <div className="col-span-2 lg:col-span-4 pt-2 border-t border-slate-100">
              <dt className="text-[10px] font-medium text-slate-500">Notes</dt>
              <dd className="text-slate-700 mt-0.5">
                {[
                  ride.luggageRequirements,
                  stripInternalMeta(ride.specialInstructions),
                  stripInternalMeta(ride.paymentNotes),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </dd>
            </div>
          )}
        </dl>
      </motion.section>

      {assignedTrip && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="surface-card rounded-xl p-3.5 space-y-3 border-emerald-200/80 bg-emerald-50/35"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">
                  <CheckCircle2 className="w-3 h-3" />
                  {assignedTrip.status}
                </span>
                <span className="text-xs font-bold text-[#0A192F] truncate">
                  Driver: {assignedTrip.driverName || assignedTrip.providerName || 'Assigned Driver'}
                </span>
                {assignedTrip.vehicleRegistration && (
                  <span className="text-[11px] font-mono-num text-slate-600">
                    · {assignedTrip.vehicleRegistration}
                  </span>
                )}
              </div>
            </div>

            {assignedTrip.driverContact && (
              <a
                href={`tel:${assignedTrip.driverContact}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-[#0284C7] border border-sky-200 text-xs font-bold hover:bg-sky-50 shrink-0"
              >
                <Phone className="w-3 h-3" />
                {assignedTrip.driverContact} · Call
              </a>
            )}
          </div>

          {tripHistory.length > 0 && (
            <div className="pt-2.5 border-t border-emerald-200/70 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900/80">
                Ride Timeline ({tripHistory.length})
              </p>
              <ol className="space-y-1.5 border-l-2 border-emerald-300 ml-1.5 pl-3">
                {tripHistory.map((step, idx) => (
                  <li key={step.id || idx} className="relative flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <span className="absolute -left-[17px] top-1.5 w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-white" />
                    <div className="min-w-0">
                      <span className="font-bold text-[#0A192F]">
                        {formatTripStatusLabel(step.status)}
                      </span>
                      {step.note && (
                        <span className="text-slate-600 ml-1.5">
                          ·{' '}
                          {formatTripStatusLabel(
                            step.note.replace(/\s*\[pax:[^\]]+\]/gi, '').trim()
                          )}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono-num text-slate-500 shrink-0">
                      {formatFirestoreTime(step.createdAt)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </motion.section>
      )}

      {/* Route Map & Ordered Pickup Points (Visible only to poster, admin, or accepted driver) */}
      {!loading && !canViewPassengersAndRoute && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="surface-card rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 border-slate-200/90"
        >
          <Lock className="w-4 h-4 text-[#0284C7] shrink-0" />
          <p className="text-xs font-semibold text-[#0F172A]">
            Employee details &amp; route unlock after ride approval.
          </p>
        </motion.section>
      )}

      {canViewPassengersAndRoute && (
        <>
          <AnimatePresence initial={false}>
            {showRouteMap && (
              <motion.section
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="surface-card rounded-xl p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h2 className="text-sm font-bold text-[#0F172A]">
                    {isLogoutRide ? 'Route & Drop Points' : 'Route & Pickup Points'}
                  </h2>
                  <a
                    href={googleMapsDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0A192F] bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                  >
                    Google Maps
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {mapsEmbedUrl && (
                  <div className="rounded-lg overflow-hidden border border-slate-200 h-48 sm:h-60 bg-slate-50">
                    <iframe
                      title="Route Map"
                      src={mapsEmbedUrl}
                      className="w-full h-full border-0"
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  </div>
                )}

                {stops.length === 0 ? (
                  <p className="text-xs text-slate-600">
                    {ride.mainPickupLocation} → {ride.finalDropLocation}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {stops.map((stop, idx) => (
                      <div
                        key={stop.id || idx}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 bg-slate-50/75 border border-slate-200/80 rounded-lg"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded bg-[#0A192F] text-white text-[10px] font-mono-num font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0F172A] truncate">
                              {stop.locationName}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {stop.stopType === 'origin'
                                ? 'Origin'
                                : stop.stopType === 'destination'
                                ? 'Destination'
                                : `${isLogoutRide ? 'Drop' : 'Pickup'} · ${stop.passengerName || 'Employee'}${
                                    stop.landmark ? ` · ${stop.landmark}` : ''
                                  }`}
                            </p>
                          </div>
                        </div>
                        {(isPoster || isAdmin) && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0 || savingStops}
                              onClick={() => handleMoveStop(idx, -1)}
                              className="p-1 bg-white border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-40"
                              title="Move stop earlier"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === stops.length - 1 || savingStops}
                              onClick={() => handleMoveStop(idx, 1)}
                              className="p-1 bg-white border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-40"
                              title="Move stop later"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </motion.section>
            )}
          </AnimatePresence>

          {/* Individual Employee Cards */}
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: 0.03, ease: [0.16, 1, 0.3, 1] }}
            className="surface-card rounded-xl p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-[#0F172A]">
                Employees List ({passengers.length})
              </h2>
              <span className="text-[11px] font-medium text-slate-500">
                {isLogoutRide ? 'Pickup:' : 'Drop:'}{' '}
                <strong className="text-[#0A192F]">
                  {isLogoutRide ? ride.mainPickupLocation : ride.finalDropLocation}
                </strong>
              </span>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {[1, 2].map((n) => (
                  <div key={n} className="h-24 bg-slate-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : passengers.length === 0 ? (
              <p className="text-xs text-slate-500">No employee details attached.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {passengers.map((p, idx) => (
                  <motion.div
                    key={p.id || p.sequenceOrder}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.15) }}
                    className="bg-slate-50/75 border border-slate-200/85 rounded-lg p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-[#0A192F] text-white text-[11px] font-mono-num font-bold flex items-center justify-center shrink-0">
                          {p.sequenceOrder}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0F172A] truncate flex items-center gap-1">
                            <User className="w-3 h-3 text-slate-400 shrink-0" />
                            {p.name}
                          </p>
                          <p className="text-[11px] font-mono-num text-slate-600">{p.mobile}</p>
                        </div>
                      </div>

                      <a
                        href={`tel:${p.mobile}`}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md shrink-0"
                      >
                        <Phone className="w-2.5 h-2.5" />
                        Call
                      </a>
                    </div>

                    <div className="pt-1.5 border-t border-slate-200/80 text-[11px] flex items-start gap-1">
                      <MapPin className="w-3 h-3 text-emerald-600 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-slate-500 mr-1">
                          {isLogoutRide ? 'Drop:' : 'Pickup:'}
                        </span>
                        <span className="font-semibold text-[#0F172A]">
                          {isLogoutRide ? p.dropLocation : p.pickupLocation}
                        </span>
                        {p.pickupLandmark && (
                          <span className="text-slate-500"> ({p.pickupLandmark})</span>
                        )}
                        {p.instructions && (
                          <p className="text-slate-500 italic mt-0.5">{p.instructions}</p>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </motion.section>
        </>
      )}

      {/* Vehicle Offers Section (shown only when offers exist or offer submission is enabled) */}
      {(offers.length > 0 || canSubmitOffer) && (
        <motion.section
          ref={offersSectionRef}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
          className="surface-card rounded-xl p-3.5 space-y-2.5 scroll-mt-20"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-[#0F172A]">
              Vehicle Offers ({offers.length})
            </h2>
          </div>

          {offers.length === 0 ? (
            <p className="text-xs text-slate-500">No vehicle offers yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {offers.map((offer, idx) => (
                <motion.div
                  key={offer.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(idx * 0.04, 0.2) }}
                  className="border border-slate-200/90 rounded-lg p-3 bg-slate-50/70 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#0F172A]">{offer.providerName}</p>
                        <p className="text-[11px] text-slate-500">
                          {offer.vehicleModel} ({offer.registrationNumber}) · {offer.driverName}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-bold ${
                          offer.status === 'Accepted'
                            ? 'text-emerald-700'
                            : offer.status === 'Rejected'
                            ? 'text-red-700'
                            : offer.status === 'Withdrawn'
                            ? 'text-slate-500'
                            : 'text-amber-700'
                        }`}
                      >
                        {offer.status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-slate-200/80 font-mono-num">
                      <span className="text-slate-600">{offer.driverContact}</span>
                      <span className="font-bold text-[#0A192F]">
                        ₹{offer.expectedAmount.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/80">
                    <a
                      href={`tel:${offer.driverContact}`}
                      className="px-2.5 py-1 text-[11px] font-medium text-[#0A192F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      Call Driver
                    </a>
                    {canManageOffers &&
                      offer.status === 'Pending' &&
                      ['open', 'offers_received'].includes(ride.status) && (
                        <>
                          <button
                            type="button"
                            disabled={busyOfferId === offer.id}
                            onClick={() => handleAcceptOffer(offer)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            {busyOfferId === offer.id ? 'Assigning...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={busyOfferId === offer.id}
                            onClick={() => handleRejectOffer(offer)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50"
                          >
                            <XCircle className="w-3 h-3" />
                            Reject
                          </button>
                        </>
                      )}
                    {offer.providerUid === currentUser.uid && offer.status === 'Pending' && (
                      <button
                        type="button"
                        disabled={busyOfferId === offer.id}
                        onClick={() => handleWithdrawOffer(offer)}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        Withdraw
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </motion.section>
      )}

      {/* Bottom Action: Instant Slide to Accept (Drivers) or Legacy Offer (Non-drivers) */}
      {canDirectAccept && onAcceptRide ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface-card rounded-2xl p-4 sm:p-5 space-y-3 border-emerald-200 bg-gradient-to-r from-emerald-50/60 via-white to-sky-50/40"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-[#0F172A]">
                Ready to take this ride?
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Slide left to right to accept instantly — no waiting for manual approval.
              </p>
            </div>
            <span className="font-black font-mono-num text-xl text-emerald-700">
              ₹{ride.expectedPaymentAmount.toLocaleString()}
            </span>
          </div>
          <SlideToAcceptButton
            label="Slide to Accept"
            onAccept={async () => {
              await onAcceptRide(ride);
              onBack();
            }}
          />
        </motion.div>
      ) : canSubmitOffer ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] rounded-2xl p-6 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-lg shadow-slate-900/15"
        >
          <div className="relative z-10">
            <h3 className="text-lg font-bold">Ready to take this trip?</h3>
            <p className="text-xs sm:text-sm text-slate-200 mt-0.5">
              Submit your vehicle and driver details directly to {ride.supervisorName}.
            </p>
          </div>
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => setShowOfferModal(true)}
            className="relative z-10 min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-bold text-[#0A192F] bg-white rounded-xl hover:bg-sky-50 shadow-sm whitespace-nowrap shrink-0"
          >
            <Truck className="w-4 h-4 text-[#0284C7]" />
            Offer Your Vehicle
          </motion.button>
        </motion.div>
      ) : null}

      {/* Offer Vehicle Modal */}
      <AnimatePresence>
        {showOfferModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18 }}
              className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-4 sm:p-5 shadow-2xl space-y-3 my-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">Offer Your Vehicle</h3>
                  <p className="text-[11px] text-slate-500">
                    {ride.mainPickupLocation} → {ride.finalDropLocation}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOfferModal(false)}
                  className="p-1 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {offerError && (
                <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl">
                  {offerError}
                </div>
              )}

              <form onSubmit={handleSubmitOffer} className="space-y-2">
                {eligibleVehicles.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Select from My Vehicles
                    </label>
                    <select
                      value={selectedVehicleId}
                      onChange={(e) => handleVehicleSelect(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs input-field"
                    >
                      <option value="">Manual entry</option>
                      {eligibleVehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.registrationNumber} · {v.model} ({v.seatingCapacity} seats)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Vehicle Type *
                    </label>
                    <select
                      value={offerForm.vehicleType}
                      onChange={(e) =>
                        setOfferForm({ ...offerForm, vehicleType: e.target.value as VehicleType })
                      }
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs input-field"
                    >
                      {VEHICLE_TYPES.map((vt) => (
                        <option key={vt} value={vt}>
                          {vt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Vehicle Registration Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={offerForm.registrationNumber}
                      onChange={(e) =>
                        setOfferForm({ ...offerForm, registrationNumber: e.target.value })
                      }
                      placeholder="TS09UB4421"
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs input-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Vehicle Model
                    </label>
                    <input
                      type="text"
                      value={offerForm.vehicleModel}
                      onChange={(e) => setOfferForm({ ...offerForm, vehicleModel: e.target.value })}
                      placeholder="e.g., Toyota Innova Crysta"
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Available Seating Capacity *
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={offerForm.availableSeats}
                      onChange={(e) =>
                        setOfferForm({ ...offerForm, availableSeats: e.target.value })
                      }
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-mono-num input-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Driver Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={offerForm.driverName}
                      onChange={(e) => setOfferForm({ ...offerForm, driverName: e.target.value })}
                      placeholder="Driver full name"
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Driver Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={offerForm.driverContact}
                      onChange={(e) =>
                        setOfferForm({ ...offerForm, driverContact: e.target.value })
                      }
                      placeholder="9849055667"
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs input-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Expected Payment (INR) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={offerForm.expectedAmount}
                      onChange={(e) =>
                        setOfferForm({ ...offerForm, expectedAmount: e.target.value })
                      }
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-mono-num input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      Additional Notes
                    </label>
                    <input
                      type="text"
                      value={offerForm.notes}
                      onChange={(e) => setOfferForm({ ...offerForm, notes: e.target.value })}
                      placeholder="Optional notes"
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs input-field"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={offerForm.availabilityConfirmed}
                    onChange={(e) =>
                      setOfferForm({ ...offerForm, availabilityConfirmed: e.target.checked })
                    }
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-[#0A192F]"
                  />
                  <span>
                    I confirm this vehicle and driver are available on {ride.travelDate} at{' '}
                    {ride.reportingTime}.
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-1.5">
                  <button
                    type="button"
                    onClick={() => setShowOfferModal(false)}
                    className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-xl hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={offerSubmitting}
                    className="min-h-[36px] px-4 py-1.5 text-xs font-bold text-white bg-[#0A192F] rounded-xl hover:bg-[#132C52] disabled:opacity-60"
                  >
                    {offerSubmitting ? 'Submitting...' : 'Submit Vehicle Offer'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Report Modal */}
      <AnimatePresence>
        {showReportModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18 }}
              className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-[#0F172A]">Report Incorrect Information</h3>
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="p-1 text-slate-500 hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleReportSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm input-field"
                  >
                    <option>Incorrect Employee / Pickup Info</option>
                    <option>Unreachable Supervisor Contact</option>
                    <option>Suspicious or Duplicate Listing</option>
                    <option>Payment Term Discrepancy</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Description *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={reportDesc}
                    onChange={(e) => setReportDesc(e.target.value)}
                    placeholder="Describe the issue clearly for admin review..."
                    className="w-full px-3 py-2 text-sm input-field"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowReportModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-xl"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={reportSubmitting}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-xl"
                  >
                    {reportSubmitting ? 'Submitting...' : 'Submit Report'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
