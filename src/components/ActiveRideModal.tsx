import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CarFront,
  CheckCircle2,
  Clock,
  ExternalLink,
  IndianRupee,
  MapPin,
  Navigation,
  Phone,
  Play,
  UserCheck,
  X,
} from 'lucide-react';
import {
  calculateDynamicRideProgress,
  extractEscortInfo,
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  type AppUser,
  type PassengerRecord,
  type RideRequirement,
  type TripRecord,
  type TripStatusHistoryEntry,
} from '../types/fleet';
import {
  getRidePassengers,
  getRideRequirementById,
  getTripStatusHistory,
  markPassengerPickedUp,
  updateTripProgress,
} from '../services/fleetService';

interface ActiveRideModalProps {
  trip: TripRecord | null;
  currentUser: AppUser;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onTripUpdated?: (updatedTrip: TripRecord) => void;
  onTripCompleted?: (completedTrip: TripRecord) => void;
  onOpenRideDetails?: (rideId: string) => void;
  onToast?: (msg: string) => void;
}

export const ActiveRideModal: React.FC<ActiveRideModalProps> = ({
  trip,
  currentUser,
  onClose,
  onRefresh,
  onTripUpdated,
  onTripCompleted,
  onOpenRideDetails,
  onToast,
}) => {
  const [passengers, setPassengers] = useState<PassengerRecord[]>([]);
  const [history, setHistory] = useState<TripStatusHistoryEntry[]>([]);
  const [rideDetails, setRideDetails] = useState<RideRequirement | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<TripRecord['status'] | null>(null);

  const effectiveStatus = localStatus ?? trip?.status ?? 'Trip Confirmed';

  const loadChecklist = useCallback(async () => {
    if (!trip) return;
    setLoading(true);
    try {
      const [paxRows, histRows, rideDoc] = await Promise.all([
        getRidePassengers(trip.rideId),
        getTripStatusHistory(trip.id),
        getRideRequirementById(trip.rideId),
      ]);
      setPassengers(paxRows);
      setHistory(histRows);
      setRideDetails(rideDoc);
    } finally {
      setLoading(false);
    }
  }, [trip]);

  useEffect(() => {
    if (!trip) {
      setLocalStatus(null);
      setPassengers([]);
      setHistory([]);
      setRideDetails(null);
      return;
    }
    setLocalStatus(trip.status);
    void loadChecklist();
  }, [trip, loadChecklist]);

  const pickedSet = useMemo(() => {
    const keys = new Set<string>();
    for (const entry of history) {
      if (
        (entry.status === 'Employee Picked' || entry.status === 'Passenger Picked') &&
        entry.note
      ) {
        const paxTag = entry.note.match(/\[pax:(.+?)\]/);
        if (paxTag?.[1]) keys.add(paxTag[1]);
        const seqMatch = entry.note.match(/(?:Employee|Passenger) #(\d+):/);
        if (seqMatch?.[1]) keys.add(`seq:${seqMatch[1]}`);
      }
    }
    return keys;
  }, [history]);

  const isPassengerPicked = (p: PassengerRecord): boolean => {
    const paxId = p.id || String(p.sequenceOrder);
    return pickedSet.has(paxId) || pickedSet.has(`seq:${p.sequenceOrder}`);
  };

  const tripStarted =
    effectiveStatus === 'Trip Started' ||
    effectiveStatus === 'Trip Completed' ||
    history.some((h) => h.status === 'Trip Started');

  const pickedCount = passengers.filter(isPassengerPicked).length;
  const totalEmployees = passengers.length || rideDetails?.passengerCount || 0;
  const progressPct = calculateDynamicRideProgress({
    tripStatus: effectiveStatus,
    history,
    totalEmployees,
    completedEmployees: pickedCount,
  });
  const totalCheckpoints = 1 + passengers.length;
  const completedCheckpoints = (tripStarted ? 1 : 0) + pickedCount;

  const isProvider = Boolean(trip && trip.providerUid === currentUser.uid);
  const isTerminal =
    effectiveStatus === 'Trip Completed' || effectiveStatus === 'Cancelled';

  const handleMarkTripStarted = async () => {
    if (!trip) return;
    setBusyAction('start_trip');
    try {
      await updateTripProgress({
        trip,
        newStatus: 'Trip Started',
        note: 'Driver marked Trip Started',
        actor: currentUser,
      });
      const updated = { ...trip, status: 'Trip Started' as const };
      setLocalStatus('Trip Started');
      onTripUpdated?.(updated);
      await loadChecklist();
      await onRefresh();
      onToast?.('Trip marked as Trip Started.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMarkPassengerPicked = async (p: PassengerRecord) => {
    if (!trip || isPassengerPicked(p)) return;
    const key = `pax_${p.id || p.sequenceOrder}`;
    setBusyAction(key);
    try {
      await markPassengerPickedUp({
        trip: { ...trip, status: effectiveStatus },
        passenger: p,
        totalPassengers: passengers.length,
        currentPickedCount: pickedCount,
        actor: currentUser,
      });
      await loadChecklist();
      await onRefresh();
      onToast?.(`Employee #${p.sequenceOrder} (${p.name}) marked as picked up.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteRide = async () => {
    if (!trip) return;
    setBusyAction('complete_ride');
    try {
      await updateTripProgress({
        trip: { ...trip, status: effectiveStatus },
        newStatus: 'Trip Completed',
        note: 'Driver completed ride from Active Ride panel',
        actor: currentUser,
      });
      const completed = { ...trip, status: 'Trip Completed' as const };
      setLocalStatus('Trip Completed');
      await onRefresh();
      onClose();
      onTripCompleted?.(completed);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <AnimatePresence>
      {trip && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl my-auto"
          >
            {/* Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono-num text-sky-300">
                    <Navigation className="w-3.5 h-3.5 text-[#099ec3]" />
                    <span>Active Ride</span>
                  </div>
                  <h3 className="text-lg font-bold text-white mt-1 leading-snug">
                    {trip.routeSummary}
                  </h3>
                  <p className="text-xs text-sky-100/80 mt-1">
                    {trip.travelDate} · {trip.reportingTime} ·{' '}
                    <span className="font-mono-num">{trip.vehicleRegistration || 'Vehicle'}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close active ride popup"
                  className="p-1.5 text-sky-200 hover:text-white rounded-lg hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Checkpoint Progress Bar */}
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-sky-100/90">
                  <span>Dispatch Checklist</span>
                  <span className="font-mono-num font-semibold">
                    {completedCheckpoints}/{totalCheckpoints} marked ({progressPct}%)
                  </span>
                </div>
                <div className="h-2 w-full bg-white/15 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${progressPct}%` }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full rounded-full bg-gradient-to-r from-[#099ec3] via-teal-400 to-emerald-400"
                  />
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 space-y-4 max-h-[65vh] overflow-y-auto">
              {/* Ride Summary Details */}
              {rideDetails && (
                <div className="p-4 rounded-xl bg-sky-50/60 border border-sky-200/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#0284C7]">
                      Ride Details
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {(currentUser.role === 'driver' || currentUser.role === 'admin') &&
                        rideDetails.supervisorMobile && (
                          <a
                            href={`tel:${rideDetails.supervisorMobile}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-lg"
                          >
                            <Phone className="w-3 h-3" />
                            📞 Call Supervisor
                          </a>
                        )}
                      {(currentUser.role === 'supervisor' || currentUser.role === 'admin') &&
                        trip?.driverContact && (
                          <a
                            href={`tel:${trip.driverContact}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                          >
                            <Phone className="w-3 h-3" />
                            📞 Call Driver
                          </a>
                        )}
                      {onOpenRideDetails && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenRideDetails(rideDetails.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0A192F] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                        >
                          <span>Full Details</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <dt className="text-[10px] font-medium text-slate-500">Supervisor</dt>
                      <dd className="font-semibold text-[#0F172A] truncate">
                        {rideDetails.supervisorName} · {rideDetails.supervisorMobile}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                        <CarFront className="w-3 h-3 text-[#0284C7]" />
                        Car &amp; Company
                      </dt>
                      <dd className="font-semibold text-[#0F172A] truncate">
                        {rideDetails.vehicleType} · {rideDetails.agencyName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-medium text-slate-500">Schedule</dt>
                      <dd className="font-semibold font-mono-num text-[#0F172A]">
                        {rideDetails.travelDate} · {rideDetails.reportingTime}
                        {extractTripShiftType(rideDetails.specialInstructions) && (
                          <span className="text-[#0284C7] ml-1">
                            ({extractTripShiftType(rideDetails.specialInstructions)}{' '}
                            {extractTripShiftTime(
                              rideDetails.specialInstructions,
                              rideDetails.expectedArrivalTime
                            ) || ''}
                            )
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                        <IndianRupee className="w-3 h-3 text-emerald-600" />
                        Payout
                      </dt>
                      <dd className="font-bold font-mono-num text-emerald-700">
                        ₹{rideDetails.expectedPaymentAmount.toLocaleString()} ·{' '}
                        {formatPaymentTypeLabel(rideDetails.paymentType, rideDetails.paymentNotes)}
                      </dd>
                      {(() => {
                        const escort = extractEscortInfo(
                          rideDetails.specialInstructions,
                          rideDetails.paymentNotes
                        );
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
                  </dl>
                </div>
              )}

              {/* 1. Trip Started Milestone */}
              <div
                className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 transition-colors ${
                  tripStarted
                    ? 'bg-emerald-50/80 border-emerald-200'
                    : 'bg-slate-50/90 border-slate-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      tripStarted
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#0A192F] text-sky-300'
                    }`}
                  >
                    {tripStarted ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-[#0F172A]">Trip Started</p>
                    <p className="text-xs text-slate-500">
                      {tripStarted
                        ? 'Vehicle is on route and supervisor has been notified.'
                        : 'Mark when you start driving toward pickups.'}
                    </p>
                  </div>
                </div>

                {tripStarted ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-xl">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Trip Started
                  </span>
                ) : isProvider && !isTerminal ? (
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    disabled={busyAction === 'start_trip'}
                    onClick={handleMarkTripStarted}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 via-teal-600 to-[#099EC3] rounded-xl shadow-sm hover:brightness-110 disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {busyAction === 'start_trip' ? 'Starting...' : 'Mark Trip Started'}
                  </motion.button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                    <Clock className="w-3.5 h-3.5" />
                    Not Started
                  </span>
                )}
              </div>

              {/* 2. Individual Employee Pickup Markers */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Employees List ({pickedCount}/{passengers.length})
                  </h4>
                </div>

                {loading ? (
                  <div className="space-y-2">
                    {[1, 2].map((n) => (
                      <div key={n} className="h-16 bg-slate-100 rounded-xl animate-pulse" />
                    ))}
                  </div>
                ) : passengers.length === 0 ? (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                    No employee details found for this ride.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {passengers.map((p) => {
                      const picked = isPassengerPicked(p);
                      const busyKey = `pax_${p.id || p.sequenceOrder}`;
                      return (
                        <div
                          key={p.id || p.sequenceOrder}
                          className={`p-3 rounded-xl border space-y-2 transition-colors ${
                            picked
                              ? 'bg-emerald-50/75 border-emerald-200'
                              : 'bg-white border-slate-200 hover:border-sky-200'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-md text-xs font-mono-num font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                                picked
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#0A192F] text-white'
                              }`}
                            >
                              {picked ? <CheckCircle2 className="w-3.5 h-3.5" /> : p.sequenceOrder}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-[#0F172A] break-words">
                                {p.name}
                              </p>
                              <p className="text-xs text-slate-600 flex items-start gap-1 mt-0.5">
                                <MapPin className="w-3.5 h-3.5 text-[#0284C7] shrink-0 mt-0.5" />
                                <span className="break-words">
                                  {extractTripShiftType(rideDetails?.specialInstructions) === 'Logout'
                                    ? `Drop: ${p.dropLocation}`
                                    : p.pickupLocation}
                                  {p.pickupLandmark ? ` (${p.pickupLandmark})` : ''}
                                </span>
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                            <a
                              href={`tel:${p.mobile}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-50 text-[#0284C7] border border-sky-200/80 text-xs font-mono-num font-semibold hover:bg-sky-100 transition-colors"
                            >
                              <Phone className="w-3.5 h-3.5 shrink-0" />
                              <span>{p.mobile}</span>
                              <span className="font-sans font-bold">· Call</span>
                            </a>

                            <div className="shrink-0">
                              {picked ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-lg">
                                  <UserCheck className="w-3.5 h-3.5" />
                                  Picked
                                </span>
                              ) : isProvider && !isTerminal ? (
                                <motion.button
                                  whileHover={{ y: -1 }}
                                  whileTap={{ scale: 0.97 }}
                                  type="button"
                                  disabled={busyAction === busyKey}
                                  onClick={() => handleMarkPassengerPicked(p)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-lg shadow-xs hover:brightness-110 disabled:opacity-50 whitespace-nowrap"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  {busyAction === busyKey ? 'Marking...' : 'Mark Picked'}
                                </motion.button>
                              ) : (
                                <span className="text-xs font-medium text-slate-500">
                                  Pending Pickup
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl"
              >
                Close
              </button>

              {isProvider && !isTerminal && (
                <motion.button
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  disabled={busyAction === 'complete_ride'}
                  onClick={handleCompleteRide}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 rounded-xl shadow-sm disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {busyAction === 'complete_ride' ? 'Completing...' : 'Complete Ride'}
                </motion.button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
