import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  IndianRupee,
  Navigation,
  Play,
  X,
  XCircle,
} from 'lucide-react';
import {
  TRIP_STATUS_FLOW,
  calculateDynamicRideProgress,
  formatCutoffTimeLabel,
  formatPaymentTypeLabel,
  formatTripStatusLabel,
  type AppUser,
  type PaymentRecord,
  type TripRecord,
  type TripStatus,
  type TripStatusHistoryEntry,
} from '../types/fleet';
import {
  confirmTripPaymentReceived,
  getRideRequirementById,
  getTripStatusHistory,
  reportTripPaymentNotReceived,
  subscribeTripStatusHistory,
  updateTripProgress,
} from '../services/fleetService';
import { formatFirestoreTime } from '../lib/firebase';
import { ActiveRideModal } from './ActiveRideModal';
import { PostRidePaymentModal } from './PostRidePaymentModal';

interface TripManagementViewProps {
  trips: TripRecord[];
  payments: PaymentRecord[];
  currentUser: AppUser;
  filterTab: 'active' | 'completed' | 'cancelled' | 'all';
  initialActiveTripId?: string | null;
  onClearInitialActiveTrip?: () => void;
  onOpenRideDetails?: (rideId: string) => void;
  onRepeatRide?: (rideId: string) => void;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string) => void;
}

const NEXT_STATUS_OPTIONS: TripStatus[] = [
  'Trip Confirmed',
  'Driver Reached Pickup',
  'Passengers Picked Up',
  'Trip Started',
  'Trip Completed',
];

export const TripManagementView: React.FC<TripManagementViewProps> = ({
  trips,
  payments,
  currentUser,
  filterTab,
  initialActiveTripId,
  onClearInitialActiveTrip,
  onOpenRideDetails,
  onRepeatRide,
  onRefresh,
  onToast,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [histories, setHistories] = useState<Record<string, TripStatusHistoryEntry[]>>({});
  const [noteInput, setNoteInput] = useState<Record<string, string>>({});
  const [cancelTripId, setCancelTripId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [paymentPromptTrip, setPaymentPromptTrip] = useState<TripRecord | null>(null);
  const [paymentBusyId, setPaymentBusyId] = useState<string | null>(null);
  const [activeModalTrip, setActiveModalTrip] = useState<TripRecord | null>(null);
  const [rideEmployeeCounts, setRideEmployeeCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!initialActiveTripId) return;
    const match = trips.find((t) => t.id === initialActiveTripId);
    if (match) {
      setActiveModalTrip(match);
      onClearInitialActiveTrip?.();
    }
  }, [initialActiveTripId, trips, onClearInitialActiveTrip]);

  const findLinkedPayment = (trip: TripRecord): PaymentRecord | undefined =>
    payments.find((p) => p.tripId === trip.id || p.rideId === trip.rideId);

  const filtered = trips.filter((t) => {
    if (filterTab === 'completed') return t.status === 'Trip Completed';
    if (filterTab === 'cancelled') return t.status === 'Cancelled';
    if (filterTab === 'active') {
      return !['Trip Completed', 'Cancelled'].includes(t.status);
    }
    return true;
  });

  // Live subscribe to status_history for visible trips so pickup/start/complete updates show immediately on the card
  const visibleTripIdsKey = filtered
    .map((t) => t.id)
    .filter((id) => Boolean(id) && !id.startsWith('opt_'))
    .sort()
    .join(',');

  useEffect(() => {
    if (!visibleTripIdsKey) return;
    const ids = visibleTripIdsKey.split(',');
    const unsubs = ids.map((tripId) =>
      subscribeTripStatusHistory(tripId, (rows) => {
        setHistories((prev) => ({ ...prev, [tripId]: rows }));
      })
    );
    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [visibleTripIdsKey]);

  // Fetch total employee count for each visible trip so progress % scales accurately
  const visibleRideIdsKey = Array.from(
    new Set(filtered.map((t) => t.rideId).filter(Boolean))
  )
    .sort()
    .join(',');

  useEffect(() => {
    if (!visibleRideIdsKey) return;
    const missing = visibleRideIdsKey
      .split(',')
      .filter((rid) => rideEmployeeCounts[rid] === undefined);
    if (missing.length === 0) return;
    let cancelled = false;
    void Promise.all(
      missing.map((rid) => getRideRequirementById(rid).catch(() => null))
    ).then((rows) => {
      if (cancelled) return;
      setRideEmployeeCounts((prev) => {
        const next = { ...prev };
        let changed = false;
        rows.forEach((r) => {
          if (r && next[r.id] !== r.passengerCount) {
            next[r.id] = Math.max(1, Number(r.passengerCount) || 1);
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [visibleRideIdsKey, rideEmployeeCounts]);

  const formatShortDate = (dateStr: string): string => {
    if (!dateStr) return '—';
    const parsed = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return parsed.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const getLiveUpdateChips = (trip: TripRecord): string[] => {
    const entries = histories[trip.id] || [];
    const chips: string[] = [];
    const pushUnique = (label: string) => {
      const clean = label.trim();
      if (clean && !chips.includes(clean)) chips.push(clean);
    };

    for (const h of entries) {
      const statusStr = String(h.status || '');
      const cleanNote = String(h.note || '').replace(/\s*\[pax:[^\]]+\]/g, '').trim();
      if (/employee picked|passenger picked/i.test(statusStr)) {
        const match = cleanNote.match(/^(?:Employee|Passenger)\s*#\d+[^:]*/i);
        const namePart = cleanNote.split(':')[1]?.trim();
        pushUnique(
          match
            ? `${match[0].trim()} Picked${namePart ? ` (${namePart})` : ''}`
            : 'Employee Picked'
        );
      } else if (statusStr === 'Trip Started') {
        pushUnique('Trip Started');
      } else if (statusStr === 'Driver Reached Pickup') {
        pushUnique('Reached Pickup');
      } else if (statusStr === 'Passengers Picked Up') {
        pushUnique('All Employees Picked');
      } else if (statusStr === 'Trip Completed') {
        pushUnique('Ride Completed');
      } else if (statusStr === 'Cancelled') {
        pushUnique('Cancelled');
      }
    }

    if (chips.length === 0) {
      if (
        ['Trip Confirmed', 'Driver Assigned', 'Vehicle Assigned'].includes(trip.status) &&
        trip.posterUid === currentUser.uid
      ) {
        pushUnique(`Accepted by ${trip.driverName || 'Driver'}`);
      } else {
        pushUnique(formatTripStatusLabel(trip.status));
      }
    } else if (
      trip.status === 'Trip Completed' &&
      !chips.includes('Ride Completed')
    ) {
      pushUnique('Ride Completed');
    }

    return chips;
  };

  const toggleExpand = async (tripId: string) => {
    if (expandedId === tripId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(tripId);
    const rows = await getTripStatusHistory(tripId);
    setHistories((prev) => ({ ...prev, [tripId]: rows }));
  };

  const handleUpdateStatus = async (trip: TripRecord, nextStatus: TripStatus) => {
    setBusyId(trip.id);
    try {
      await updateTripProgress({
        trip,
        newStatus: nextStatus,
        note: noteInput[trip.id],
        actor: currentUser,
      });
      const rows = await getTripStatusHistory(trip.id);
      setHistories((prev) => ({ ...prev, [trip.id]: rows }));
      setNoteInput((prev) => ({ ...prev, [trip.id]: '' }));
      await onRefresh();

      if (nextStatus === 'Trip Completed' && trip.providerUid === currentUser.uid) {
        setPaymentPromptTrip({ ...trip, status: 'Trip Completed' });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePaymentReceived = async (trip: TripRecord) => {
    setPaymentBusyId(trip.id);
    try {
      await confirmTripPaymentReceived({
        trip,
        payment: findLinkedPayment(trip),
        actor: currentUser,
      });
      setPaymentPromptTrip(null);
      await onRefresh();
      onToast?.('Payment received. Settlement marked complete.');
    } finally {
      setPaymentBusyId(null);
    }
  };

  const handlePaymentNotReceived = async (trip: TripRecord) => {
    setPaymentBusyId(trip.id);
    try {
      await reportTripPaymentNotReceived({
        trip,
        payment: findLinkedPayment(trip),
        actor: currentUser,
      });
      setPaymentPromptTrip(null);
      await onRefresh();
      onToast?.('Payment not received alert sent to the supervisor and admin.');
    } finally {
      setPaymentBusyId(null);
    }
  };

  const handleCancelSubmit = async (trip: TripRecord) => {
    if (!cancelReason.trim()) return;
    setBusyId(trip.id);
    try {
      await updateTripProgress({
        trip,
        newStatus: 'Cancelled',
        cancellationReason: cancelReason,
        actor: currentUser,
      });
      setCancelTripId(null);
      setCancelReason('');
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const titleMap = {
    active: 'Active & Assigned Trips',
    completed: 'Completed Trips',
    cancelled: 'Cancelled Trips',
    all: 'All Trips',
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">{titleMap[filterTab]}</h1>
        </div>
        <span className="text-xs font-mono-num text-slate-500">
          {filtered.length} trip{filtered.length === 1 ? '' : 's'}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="surface-card rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center mx-auto mb-3">
            <Navigation className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-[#0F172A] mb-1">No trips in this view</h3>
          <p className="text-sm text-slate-500">
            Assigned trips appear here once a supervisor accepts a vehicle offer.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((trip, idx) => {
            const isTerminal = ['Trip Completed', 'Cancelled'].includes(trip.status);
            const isProvider = trip.providerUid === currentUser.uid;
            const isAuthorized =
              currentUser.role === 'admin' ||
              trip.posterUid === currentUser.uid ||
              isProvider;
            const currentIdx = TRIP_STATUS_FLOW.indexOf(trip.status);
            const nextMilestone =
              currentIdx >= 0 && currentIdx < TRIP_STATUS_FLOW.length - 1
                ? TRIP_STATUS_FLOW[currentIdx + 1]
                : null;
            const progressPct = calculateDynamicRideProgress({
              tripStatus: trip.status,
              history: histories[trip.id] || [],
              totalEmployees: rideEmployeeCounts[trip.rideId],
            });
            const linkedPayment = findLinkedPayment(trip);

            return (
              <motion.div
                key={trip.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(idx * 0.04, 0.2) }}
                className="surface-card rounded-2xl overflow-hidden hover:border-sky-300/80 transition-colors"
              >
                <div className="p-5 sm:p-6 bg-gradient-to-r from-[#0A192F]/[0.025] via-sky-50/35 to-transparent space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                        <span className="font-mono-num">
                          {formatShortDate(trip.travelDate)} · Reporting:{' '}
                          {formatCutoffTimeLabel(trip.reportingTime)}
                        </span>
                      </div>
                      <h2 className="text-lg font-bold text-[#0A192F]">
                        {trip.routeSummary.replace(/\s*->\s*/g, ' → ')}
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        Provider: {trip.providerName || '—'} · Vehicle:{' '}
                        <span className="font-mono-num font-semibold text-[#0F172A]">
                          {trip.vehicleRegistration || '—'}
                        </span>{' '}
                        · Driver: {trip.driverName || '—'} ({trip.driverContact || '—'})
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {getLiveUpdateChips(trip).map((chip, chipIdx, allChips) => {
                          const isDone = chip === 'Ride Completed';
                          const isCancel = chip === 'Cancelled';
                          const isPicked = /Picked/i.test(chip);
                          const isLatest = chipIdx === allChips.length - 1;
                          return (
                            <span
                              key={`${trip.id}-${chip}`}
                              className={`text-[11px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${
                                isDone
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : isCancel
                                  ? 'bg-red-50 text-red-700 border-red-200'
                                  : isPicked
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : isLatest
                                  ? 'bg-sky-50 text-[#0284C7] border-sky-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {isPicked ? '✓ ' : isDone ? '✓ ' : ''}
                              {chip}
                            </span>
                          );
                        })}
                      </div>
                      {!isTerminal && (
                        <button
                          type="button"
                          disabled={busyId === trip.id}
                          onClick={async () => {
                            if (
                              isProvider &&
                              !['Trip Started', 'Passengers Picked Up'].includes(trip.status)
                            ) {
                              setBusyId(trip.id);
                              try {
                                await updateTripProgress({
                                  trip,
                                  newStatus: 'Trip Started',
                                  note: 'Driver clicked Start Ride',
                                  actor: currentUser,
                                });
                                await onRefresh();
                                onToast?.('Ride started! Active Ride popup is live on your dashboard.');
                                setActiveModalTrip({ ...trip, status: 'Trip Started' });
                              } finally {
                                setBusyId(null);
                              }
                            } else {
                              setActiveModalTrip(trip);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50 ${
                            isProvider
                              ? 'text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#099EC3] hover:brightness-110'
                              : 'text-[#0A192F] bg-sky-50 border border-sky-200 hover:bg-sky-100'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {isProvider &&
                          !['Trip Started', 'Passengers Picked Up'].includes(trip.status)
                            ? busyId === trip.id
                              ? 'Starting...'
                              : 'Start Ride'
                            : 'Active Ride'}
                        </button>
                      )}
                      {!isTerminal && isProvider && (
                        <button
                          type="button"
                          disabled={busyId === trip.id}
                          onClick={() => handleUpdateStatus(trip, 'Trip Completed')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-105 rounded-xl shadow-xs disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {busyId === trip.id ? 'Completing...' : 'Complete Ride'}
                        </button>
                      )}
                      {onRepeatRide &&
                        trip.posterUid === currentUser.uid &&
                        (isTerminal || filterTab === 'completed' || filterTab === 'cancelled') && (
                          <button
                            type="button"
                            onClick={() => onRepeatRide(trip.rideId)}
                            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-[#0284C7] bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-xl shadow-xs whitespace-nowrap"
                          >
                            <span>🔄 Repeat Ride</span>
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => toggleExpand(trip.id)}
                        className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-[#0A192F] bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-xs"
                      >
                        {expandedId === trip.id ? (
                          <>
                            Hide History <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            History &amp; Controls <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Operational Milestone Progress Bar */}
                  {trip.status !== 'Cancelled' && (
                    <div className="space-y-1.5">
                      <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${progressPct}%` }}
                          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                          className={`h-full rounded-full ${
                            trip.status === 'Trip Completed'
                              ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                              : 'bg-gradient-to-r from-[#0A192F] via-[#0284C7] to-sky-400'
                          }`}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Trip Milestone Progress</span>
                        <span className="font-mono-num font-semibold text-[#0A192F]">
                          {progressPct}%
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Driver Post-Completion Payment Confirmation Bar */}
                  {trip.status === 'Trip Completed' && (
                    <div className="pt-2">
                      {linkedPayment?.status === 'Paid' ? (
                        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 text-emerald-900 font-semibold">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>
                              Payment Received · Settled Complete
                              {linkedPayment.agreedAmount
                                ? ` (₹${linkedPayment.agreedAmount.toLocaleString()})`
                                : ''}
                            </span>
                          </div>
                          {linkedPayment.settlementDate && (
                            <span className="font-mono-num text-emerald-700">
                              Settled {linkedPayment.settlementDate}
                            </span>
                          )}
                        </div>
                      ) : isProvider ? (
                        <div
                          className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                            linkedPayment?.status === 'Disputed'
                              ? 'bg-amber-50/90 border-amber-200'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="space-y-0.5 text-xs">
                            <p className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                              {linkedPayment?.status === 'Disputed' ? (
                                <>
                                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                  <span>
                                    Payment Not Received — Supervisor &amp; Admin notified
                                  </span>
                                </>
                              ) : (
                                <>
                                  <IndianRupee className="w-4 h-4 text-[#0284C7] shrink-0" />
                                  <span>
                                    Confirm Ride Payment
                                    {linkedPayment?.agreedAmount
                                      ? ` (₹${linkedPayment.agreedAmount.toLocaleString()} · ${formatPaymentTypeLabel(
                                          linkedPayment.paymentType,
                                          linkedPayment.notes
                                        )})`
                                      : ''}
                                  </span>
                                </>
                              )}
                            </p>
                            <p className="text-slate-500">
                              {linkedPayment?.status === 'Disputed'
                                ? 'Once the company settles the fare, click Payment Received to close this settlement.'
                                : 'Select whether you received the payment to settle directly or notify the supervisor and admin.'}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={paymentBusyId === trip.id}
                              onClick={() => handlePaymentReceived(trip)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Payment Received
                            </button>
                            {linkedPayment?.status !== 'Disputed' && (
                              <button
                                type="button"
                                disabled={paymentBusyId === trip.id}
                                onClick={() => handlePaymentNotReceived(trip)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl disabled:opacity-50"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Payment Not Received
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs text-slate-600">
                          <span>
                            {linkedPayment?.status === 'Disputed'
                              ? 'Driver reported payment not received. Please settle and confirm.'
                              : 'Awaiting driver confirmation of payment receipt.'}
                          </span>
                          <span className="font-mono-num font-semibold text-[#0F172A]">
                            {linkedPayment?.status || 'Pending'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {trip.status === 'Cancelled' && trip.cancellationReason && (
                    <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl">
                      <strong>Cancellation Reason:</strong> {trip.cancellationReason}
                    </div>
                  )}
                </div>

                <AnimatePresence initial={false}>
                  {expandedId === trip.id && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden border-t border-slate-100 bg-white"
                    >
                      <div className="p-5 sm:p-6 space-y-5">
                        {!isTerminal && isAuthorized && (
                          <div className="bg-slate-50/75 border border-slate-200/80 rounded-xl p-4 space-y-3">
                            <p className="text-xs font-bold text-[#0F172A]">
                              Update Trip Progress
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <input
                                type="text"
                                value={noteInput[trip.id] || ''}
                                onChange={(e) =>
                                  setNoteInput((prev) => ({ ...prev, [trip.id]: e.target.value }))
                                }
                                placeholder="Optional milestone note (e.g. reached Ameerpet)"
                                className="sm:col-span-2 px-3 py-2 text-sm input-field"
                              />
                              {nextMilestone && (
                                <button
                                  type="button"
                                  disabled={busyId === trip.id}
                                  onClick={() => handleUpdateStatus(trip, nextMilestone)}
                                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#0A192F] to-[#0284C7] rounded-xl hover:opacity-95 shadow-xs disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {nextMilestone === 'Trip Completed'
                                    ? 'Complete Ride'
                                    : `Mark: ${nextMilestone}`}
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {NEXT_STATUS_OPTIONS.filter((s) => s !== trip.status).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={busyId === trip.id}
                                  onClick={() => handleUpdateStatus(trip, st)}
                                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                                >
                                  {st === 'Trip Completed' ? 'Complete Ride' : st}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => setCancelTripId(trip.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 ml-auto"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Cancel Trip
                              </button>
                            </div>

                            {cancelTripId === trip.id && (
                              <div className="p-3 bg-white border border-red-200 rounded-xl space-y-2">
                                <label className="block text-xs font-semibold text-red-900">
                                  Cancellation Reason (Required)
                                </label>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={cancelReason}
                                    onChange={(e) => setCancelReason(e.target.value)}
                                    placeholder="e.g., Vehicle breakdown prior to pickup"
                                    className="flex-1 px-3 py-1.5 text-sm border border-red-200 rounded-lg"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleCancelSubmit(trip)}
                                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800"
                                  >
                                    Confirm Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Status History Timeline */}
                        <div>
                          <h3 className="text-xs font-bold text-slate-500 mb-3">Status History</h3>
                          <div className="space-y-2.5">
                            {(histories[trip.id] || []).length === 0 ? (
                              <p className="text-xs text-slate-500">Loading status timeline...</p>
                            ) : (
                              (histories[trip.id] || []).map((entry) => (
                                <div
                                  key={entry.id}
                                  className="flex items-start justify-between gap-3 text-xs border-b border-slate-100 pb-2.5"
                                >
                                  <div>
                                    <p className="font-semibold text-[#0F172A]">{entry.status}</p>
                                    {entry.note && <p className="text-slate-600">{entry.note}</p>}
                                    <p className="text-slate-400 mt-0.5">
                                      Updated by {entry.updatedByName}
                                    </p>
                                  </div>
                                  <span className="font-mono-num text-slate-500 inline-flex items-center gap-1 shrink-0">
                                    <Clock className="w-3 h-3" />
                                    {formatFirestoreTime(entry.createdAt)}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Immediate Post-Ride Payment Settlement / Reminder Modal */}
      <PostRidePaymentModal
        trip={paymentPromptTrip}
        payments={payments}
        currentUser={currentUser}
        onClose={() => setPaymentPromptTrip(null)}
        onRefresh={onRefresh}
        onToast={onToast}
      />

      {/* Active Ride Popup with Trip Started & Passenger Pickups */}
      <ActiveRideModal
        trip={activeModalTrip}
        currentUser={currentUser}
        onClose={() => setActiveModalTrip(null)}
        onRefresh={onRefresh}
        onTripUpdated={(updated) => setActiveModalTrip(updated)}
        onTripCompleted={(completed) => setPaymentPromptTrip(completed)}
        onOpenRideDetails={onOpenRideDetails}
        onToast={onToast}
      />
    </div>
  );
};
