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
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  stripInternalMeta,
  type AppUser,
  type PassengerRecord,
  type PickupStop,
  type RideRequirement,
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
  isAuthorizedAdminEmail,
  logActivity,
  rejectVehicleOffer,
  reorderPickupStops,
  submitComplaint,
  submitVehicleOffer,
  withdrawVehicleOffer,
} from '../services/fleetService';
import { formatFirestoreTime } from '../lib/firebase';

interface RideDetailsViewProps {
  ride: RideRequirement;
  currentUser: AppUser;
  myVehicles: Vehicle[];
  focusSection?: 'offers';
  onBack: () => void;
  onRefreshAll: () => Promise<void>;
  onOfferAccepted?: (ride: RideRequirement, offer: VehicleOffer) => void;
}

const STATUS_LABELS: Record<RideRequirement['status'], string> = {
  open: 'Open',
  offers_received: 'Offer Received',
  assigned: 'Driver Assigned',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const RideDetailsView: React.FC<RideDetailsViewProps> = ({
  ride,
  currentUser,
  myVehicles,
  focusSection,
  onBack,
  onRefreshAll,
  onOfferAccepted,
}) => {
  const isPoster = ride.posterUid === currentUser.uid;
  const isAdmin =
    currentUser.role === 'admin' && isAuthorizedAdminEmail(currentUser.email);
  const canManageOffers = isPoster || isAdmin;
  const offersSectionRef = useRef<HTMLElement | null>(null);

  const [passengers, setPassengers] = useState<PassengerRecord[]>([]);
  const [stops, setStops] = useState<PickupStop[]>([]);
  const [offers, setOffers] = useState<VehicleOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [showRouteMap, setShowRouteMap] = useState(true);
  const [savingStops, setSavingStops] = useState(false);
  const [busyOfferId, setBusyOfferId] = useState<string | null>(null);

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
  const [reportCategory, setReportCategory] = useState('Incorrect Passenger / Pickup Info');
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
            details: `Viewed manifest for ${ride.rideCode} (${pax.length} passengers)`,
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

  const myExistingOffer = offers.find((o) => o.providerUid === currentUser.uid);
  const canSubmitOffer =
    !isPoster &&
    ['open', 'offers_received'].includes(ride.status) &&
    (!myExistingOffer || myExistingOffer.status === 'Withdrawn');

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#0A192F]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Available Rides
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {canSubmitOffer && (
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => setShowOfferModal(true)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-xl hover:opacity-95 shadow-sm whitespace-nowrap"
            >
              <Truck className="w-3.5 h-3.5 text-sky-200" />
              Offer Your Vehicle
            </motion.button>
          )}
          <a
            href={`tel:${ride.supervisorMobile}`}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0A192F] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5 text-[#0284C7]" />
            Call Supervisor
          </a>
          {canViewPassengersAndRoute && (
            <button
              type="button"
              onClick={() => setShowRouteMap(!showRouteMap)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0A192F] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5 text-[#0284C7]" />
              {showRouteMap ? 'Hide Route Map' : 'Show Route Map'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 whitespace-nowrap"
          >
            <Flag className="w-3.5 h-3.5" />
            Report Issue
          </button>
        </div>
      </div>

      {actionBanner && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-4 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionBanner}</span>
        </motion.div>
      )}

      {/* Executive General Details Card */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="surface-card rounded-2xl overflow-hidden"
      >
        <div className="px-6 py-6 bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-sky-200 mb-2">
              {extractTripShiftType(ride.specialInstructions) && (
                <>
                  <span className="px-2 py-0.5 rounded-md bg-white/15 font-bold text-white">
                    {extractTripShiftType(ride.specialInstructions)} Time :-{' '}
                    {extractTripShiftTime(ride.specialInstructions, ride.expectedArrivalTime) ||
                      '—'}
                  </span>
                  <span>·</span>
                </>
              )}
              <span className="font-semibold text-white">{STATUS_LABELS[ride.status]}</span>
              <span>·</span>
              <span className="font-mono-num">
                {ride.travelDate} · {ride.reportingTime}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white flex flex-wrap items-center gap-2">
              <span>{ride.mainPickupLocation}</span>
              <ArrowRight className="w-5 h-5 text-sky-300" />
              <span>{ride.finalDropLocation}</span>
            </h1>
            <p className="text-xs text-sky-100/80 mt-1.5">{ride.agencyName}</p>
          </div>

          {isPoster && ['open', 'offers_received'].includes(ride.status) && (
            <button
              type="button"
              onClick={async () => {
                await cancelRideRequirement(ride.id, currentUser);
                setActionBanner('Ride requirement closed/cancelled.');
                await onRefreshAll();
              }}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-red-100 bg-red-500/20 border border-red-300/30 rounded-xl hover:bg-red-500/30 whitespace-nowrap"
            >
              Cancel Ride Requirement
            </button>
          )}
        </div>

        <dl className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-sm">
          <div>
            <dt className="text-[11px] font-medium text-slate-500">Posting Supervisor</dt>
            <dd className="font-semibold text-[#0F172A] mt-0.5">
              {ride.supervisorName} ({ride.agencyName})
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-slate-500">Supervisor Contact</dt>
            <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5">
              <a
                href={`tel:${ride.supervisorMobile}`}
                className="inline-flex items-center gap-1.5 text-[#0284C7] hover:underline"
              >
                <Phone className="w-3.5 h-3.5" />
                {ride.supervisorMobile}
              </a>
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-slate-500">Travel Date &amp; Time</dt>
            <dd className="font-bold font-mono-num text-[#0A192F] mt-0.5 text-base sm:text-[17px]">
              {ride.travelDate} · {ride.reportingTime}
              {ride.expectedArrivalTime ? ` (Arr ~${ride.expectedArrivalTime})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-slate-500">Passengers &amp; Vehicle</dt>
            <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5">
              {ride.passengerCount} Passengers · {ride.vehiclesRequired}{' '}
              {ride.vehiclesRequired === 1 ? 'Vehicle' : 'Vehicles'}
              {ride.vehicleType ? ` (${ride.vehicleType})` : ''}
            </dd>
          </div>
          <div className="pt-4 border-t border-slate-100">
            <dt className="text-[11px] font-semibold text-emerald-800">Expected Payment</dt>
            <dd className="font-bold font-mono-num text-base text-emerald-700 mt-0.5">
              ₹{ride.expectedPaymentAmount.toLocaleString()} (
              {formatPaymentTypeLabel(ride.paymentType, ride.paymentNotes)})
            </dd>
          </div>
          <div className="pt-4 border-t border-slate-100">
            <dt className="text-[11px] font-medium text-slate-500">Payment Responsibility</dt>
            <dd className="font-medium text-slate-700 mt-0.5">
              {ride.paymentResponsibility || ride.agencyName}
            </dd>
          </div>
          <div className="sm:col-span-2 pt-4 border-t border-slate-100">
            <dt className="text-[11px] font-medium text-slate-500">Coordination Notes</dt>
            <dd className="text-slate-700 mt-0.5">
              {[
                ride.luggageRequirements,
                stripInternalMeta(ride.specialInstructions),
                stripInternalMeta(ride.paymentNotes),
              ]
                .filter(Boolean)
                .join(' · ') || 'Standard trip coordination'}
            </dd>
          </div>
        </dl>
      </motion.section>

      {/* Route Map & Ordered Pickup Points (Visible only to poster, admin, or accepted driver) */}
      {!loading && !canViewPassengersAndRoute && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="surface-card rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 border-slate-200/90"
        >
          <span className="w-9 h-9 rounded-xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-[#0F172A]">
              Passenger Details &amp; Route Locked
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Passenger details and route unlock once your offer is approved.
            </p>
          </div>
        </motion.section>
      )}

      {canViewPassengersAndRoute && (
        <>
          <AnimatePresence initial={false}>
            {showRouteMap && (
              <motion.section
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="surface-card rounded-2xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <h2 className="text-base font-bold text-[#0F172A]">
                    Route Map &amp; Ordered Pickup Points
                  </h2>
                  <a
                    href={googleMapsDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0A192F] bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap"
                  >
                    Open in Google Maps
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {mapsEmbedUrl && (
                  <div className="rounded-xl overflow-hidden border border-slate-200 h-64 sm:h-80 bg-slate-50">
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
                  <p className="text-sm text-slate-500">
                    {ride.mainPickupLocation} → {ride.finalDropLocation}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {stops.map((stop, idx) => (
                      <div
                        key={stop.id || idx}
                        className="flex items-center justify-between gap-3 p-3.5 bg-slate-50/75 border border-slate-200/80 rounded-xl"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-[#0A192F] text-white text-xs font-mono-num font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#0F172A] truncate">
                              {stop.locationName}
                            </p>
                            <p className="text-xs text-slate-500">
                              {stop.stopType === 'origin'
                                ? 'Main Origin'
                                : stop.stopType === 'destination'
                                ? 'Main Destination'
                                : `Pickup · ${stop.passengerName || 'Passenger'}${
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
                              className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                              title="Move stop earlier"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === stops.length - 1 || savingStops}
                              onClick={() => handleMoveStop(idx, 1)}
                              className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                              title="Move stop later"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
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

          {/* Individual Passenger Cards */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
            className="surface-card rounded-2xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-[#0F172A]">
                  Individual Passenger Details ({passengers.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Common Drop Destination:{' '}
                  <span className="font-semibold text-[#0A192F]">{ride.finalDropLocation}</span>
                </p>
              </div>
              <span className="text-xs text-slate-500">Tap Call to coordinate directly</span>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2].map((n) => (
                  <div key={n} className="h-36 bg-slate-100 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : passengers.length === 0 ? (
              <p className="text-sm text-slate-500">No individual passenger rows attached.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {passengers.map((p, idx) => (
                  <motion.div
                    key={p.id || p.sequenceOrder}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: Math.min(idx * 0.04, 0.2) }}
                    whileHover={{ y: -2 }}
                    className="bg-slate-50/75 border border-slate-200/85 rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-sky-200 hover:bg-white transition-all"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-[#0A192F] text-white text-xs font-mono-num font-bold flex items-center justify-center shrink-0">
                            {p.sequenceOrder}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#0F172A] truncate flex items-center gap-1">
                              <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              {p.name}
                            </p>
                            <p className="text-xs font-mono-num text-slate-600">{p.mobile}</p>
                          </div>
                        </div>

                        <a
                          href={`tel:${p.mobile}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-lg shrink-0"
                        >
                          <Phone className="w-3 h-3" />
                          Call
                        </a>
                      </div>

                      <div className="space-y-1.5 pt-2.5 border-t border-slate-200/80 text-xs">
                        <div className="flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                          <div>
                            <span className="text-slate-500">Pickup:</span>{' '}
                            <span className="font-semibold text-[#0F172A]">{p.pickupLocation}</span>
                            {p.pickupLandmark && (
                              <span className="text-slate-500"> ({p.pickupLandmark})</span>
                            )}
                          </div>
                        </div>
                        {p.instructions && (
                          <p className="text-slate-500 italic pt-1">{p.instructions}</p>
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

      {/* Vehicle Offers Section */}
      <motion.section
        ref={offersSectionRef}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
        className="surface-card rounded-2xl p-6 space-y-4 scroll-mt-24"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <h2 className="text-base font-bold text-[#0F172A]">
            Vehicle Offers ({offers.length})
          </h2>
        </div>

        {offers.length === 0 ? (
          <p className="text-sm text-slate-500 py-3">
            {canManageOffers
              ? 'No vehicle offers received yet.'
              : 'You have not submitted an offer for this ride yet.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {offers.map((offer, idx) => (
              <motion.div
                key={offer.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(idx * 0.05, 0.25) }}
                whileHover={{ y: -2 }}
                className="border border-slate-200/90 rounded-xl p-4 bg-slate-50/70 hover:bg-white hover:border-sky-200 flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#0F172A]">{offer.providerName}</p>
                      <p className="text-xs text-slate-500">
                        {offer.accountType} · {formatFirestoreTime(offer.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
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

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2.5 border-t border-slate-200/80">
                    <div>
                      <span className="text-slate-500">Vehicle:</span>{' '}
                      <span className="font-semibold text-[#0F172A]">
                        {offer.vehicleModel} ({offer.vehicleType})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Reg #:</span>{' '}
                      <span className="font-semibold font-mono-num text-[#0F172A]">
                        {offer.registrationNumber}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Driver:</span>{' '}
                      <span className="font-semibold text-[#0F172A]">
                        {offer.driverName} ({offer.driverContact})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Seats / Quote:</span>{' '}
                      <span className="font-semibold font-mono-num text-[#0F172A]">
                        {offer.availableSeats} seats · ₹{offer.expectedAmount.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  {offer.notes && <p className="text-xs text-slate-600">{offer.notes}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-200/80">
                  <a
                    href={`tel:${offer.driverContact}`}
                    className="px-3 py-1.5 text-xs font-medium text-[#0A192F] bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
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
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {busyOfferId === offer.id ? 'Assigning...' : 'Approve Offer'}
                        </button>
                        <button
                          type="button"
                          disabled={busyOfferId === offer.id}
                          onClick={() => handleRejectOffer(offer)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-xl hover:bg-red-50 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </>
                    )}
                  {offer.providerUid === currentUser.uid && offer.status === 'Pending' && (
                    <button
                      type="button"
                      disabled={busyOfferId === offer.id}
                      onClick={() => handleWithdrawOffer(offer)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
                    >
                      Withdraw Offer
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </motion.section>

      {/* Bottom Action: Offer Your Vehicle */}
      {canSubmitOffer && (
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
      )}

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
                    <option>Incorrect Passenger / Pickup Info</option>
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
