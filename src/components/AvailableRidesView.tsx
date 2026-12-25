import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import {
  ArrowRight,
  Calendar,
  CarFront,
  Clock,
  Phone,
} from 'lucide-react';
import {
  extractEscortInfo,
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  isRideExpiredByTime,
  type RideRequirement,
} from '../types/fleet';
import { SlideToAcceptButton } from './SlideToAcceptButton';

interface AvailableRidesViewProps {
  rides: RideRequirement[];
  loading: boolean;
  onlyMine?: boolean;
  currentUid: string;
  title?: string;
  subtitle?: string;
  onAcceptRide?: (ride: RideRequirement) => Promise<void>;
  onAcceptError?: (message: string) => void;
  onRepeatRide?: (rideId: string) => void;
  highlightRideId?: string | null;
  onHighlightConsumed?: () => void;
}

const PAGE_SIZE = 12;

const rideCardVariants: Variants = {
  hidden: { opacity: 0, y: 18, scale: 0.985 },
  visible: (index: number) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.3,
      delay: Math.min(index * 0.045, 0.25),
      ease: [0.16, 1, 0.3, 1],
    },
  }),
  exit: {
    opacity: 0,
    y: -10,
    scale: 0.985,
    transition: {
      duration: 0.16,
      ease: [0.4, 0, 1, 1],
    },
  },
};

function formatReadableDate(dateStr: string): string {
  if (!dateStr) return '—';
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatReadableTime(timeStr: string): string {
  if (!timeStr) return '—';
  const match = timeStr.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return timeStr;
  const h = Number(match[1]);
  const m = match[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${m} ${suffix}`;
}

export const AvailableRidesView: React.FC<AvailableRidesViewProps> = ({
  rides,
  loading,
  onlyMine = false,
  currentUid,
  title = 'Available Rides',
  subtitle,
  onAcceptRide,
  onAcceptError,
  onRepeatRide,
  highlightRideId,
  onHighlightConsumed,
}) => {
  const [page, setPage] = useState(1);
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [takenRideIds, setTakenRideIds] = useState<Set<string>>(() => new Set());
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const filteredRides = useMemo(() => {
    const nowMs = Date.now();
    const list = onlyMine
      ? rides.filter((r) => r.posterUid === currentUid)
      : rides.filter(
          (r) => !takenRideIds.has(r.id) && !isRideExpiredByTime(r, nowMs)
        );

    return [...list].sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
      const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
      return tb - ta;
    });
  }, [rides, onlyMine, currentUid, takenRideIds]);

  // Auto-jump to the right page and smoothly scroll to a notification-targeted ride card
  useEffect(() => {
    if (!highlightRideId) return;
    const idx = filteredRides.findIndex((r) => r.id === highlightRideId);
    if (idx === -1) return;
    const targetPage = Math.floor(idx / PAGE_SIZE) + 1;
    if (page !== targetPage) {
      setPage(targetPage);
      return;
    }
    const scrollTimer = window.setTimeout(() => {
      const el = cardRefs.current[highlightRideId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
    const clearTimer = window.setTimeout(() => {
      onHighlightConsumed?.();
    }, 5500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightRideId, filteredRides, page, onHighlightConsumed]);

  const totalPages = Math.max(1, Math.ceil(filteredRides.length / PAGE_SIZE));
  const pagedRides = filteredRides.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-[#0F172A]">{title}</h2>
          {subtitle && <p className="text-sm text-slate-600 mt-0.5">{subtitle}</p>}
        </div>

        <span className="text-xs text-slate-500 font-mono-num">
          {filteredRides.length} ride{filteredRides.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="surface-card rounded-2xl p-6 space-y-4 animate-pulse"
            >
              <div className="flex justify-between">
                <div className="h-4 w-28 bg-slate-200 rounded" />
                <div className="h-4 w-16 bg-slate-200 rounded" />
              </div>
              <div className="h-6 w-4/5 bg-slate-200 rounded" />
              <div className="h-4 w-1/2 bg-slate-100 rounded" />
              <div className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100">
                <div className="h-10 bg-slate-100 rounded" />
                <div className="h-10 bg-slate-100 rounded" />
              </div>
              <div className="h-11 bg-slate-200 rounded-xl" />
            </div>
          ))}
        </div>
      ) : pagedRides.length === 0 ? (
        /* Empty State */
        <div className="surface-card rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center mx-auto mb-3">
            <CarFront className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-[#0F172A] mb-1">
            No available rides right now
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            When supervisors or drivers publish a new ride requirement, it will appear here in real
            time.
          </p>
        </div>
      ) : (
        /* Animated Premium Ride Cards */
        <motion.div layout className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          <AnimatePresence mode="popLayout">
            {pagedRides.map((ride, index) => {
              const shiftType = extractTripShiftType(ride.specialInstructions);
              const shiftTime = extractTripShiftTime(
                ride.specialInstructions,
                ride.expectedArrivalTime
              );
              const escortInfo = extractEscortInfo(ride.specialInstructions, ride.paymentNotes);
              const isExpired = isRideExpiredByTime(ride);
              const isHighlighted = Boolean(highlightRideId && highlightRideId === ride.id);
              return (
                <motion.article
                  key={ride.id}
                  ref={(el) => {
                    cardRefs.current[ride.id] = el;
                  }}
                  layout="position"
                  custom={index}
                  variants={rideCardVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  whileHover={{
                    y: -2,
                    transition: { type: 'spring', stiffness: 380, damping: 28 },
                  }}
                  className={`group surface-card rounded-xl overflow-hidden flex flex-col justify-between transition-[border-color,box-shadow] duration-200 ${
                    isHighlighted
                      ? 'ring-2 ring-emerald-500 border-emerald-400 shadow-[0_14px_34px_-10px_rgba(16,185,129,0.38)]'
                      : isExpired
                      ? 'border-red-300 bg-red-50/35 hover:border-red-400 hover:shadow-[0_14px_30px_-12px_rgba(220,38,38,0.18)]'
                      : 'hover:shadow-[0_14px_30px_-12px_rgba(2,132,199,0.22)] hover:border-sky-300/90'
                  }`}
                >
                  <div className="p-3 space-y-1.5">
                    {/* 1. Travel Date & Login/Logout Time */}
                    <div className="pb-1.5 border-b border-slate-100 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-sm font-bold font-mono-num text-[#0A192F]">
                          <Calendar className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                          <span>{formatReadableDate(ride.travelDate)}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {isExpired && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
                              Expired
                            </span>
                          )}
                          {escortInfo.escortRequired && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] text-[10px] font-bold">
                              👮 Escort
                            </span>
                          )}
                        </div>
                      </div>

                      {shiftType && (
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                              shiftType === 'Login'
                                ? 'bg-sky-100 text-[#0284C7]'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {shiftType}
                          </span>
                          <span className="text-[13px] font-bold font-mono-num text-[#0A192F] truncate">
                            {shiftType} Time :-{' '}
                            {shiftTime ? formatReadableTime(shiftTime) : '—'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 2. Reporting Time */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                        <Clock className="w-3 h-3 text-[#0284C7]" />
                        Reporting Time
                      </span>
                      <span className="font-bold font-mono-num text-[13px] text-[#0A192F]">
                        {formatReadableTime(ride.reportingTime)}
                      </span>
                    </div>

                    {/* 3. Route From -> To & Car Type on Right Side */}
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold tracking-tight text-[#0A192F] leading-snug flex flex-wrap items-center gap-1 min-w-0">
                        <span className="truncate">{ride.mainPickupLocation}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#0284C7] shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
                        <span className="truncate">{ride.finalDropLocation}</span>
                      </h3>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-[#0A192F] text-[11px] font-semibold shrink-0">
                        <CarFront className="w-3 h-3 text-[#0284C7]" />
                        {ride.vehicleType || 'Any'}
                      </span>
                    </div>

                    {/* 4. Payment in Bigger & Bold */}
                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      {escortInfo.escortRequired && escortInfo.escortAmount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#DCFCE7] text-[#15803D] font-extrabold font-mono-num text-base sm:text-lg leading-none tracking-tight">
                          <span>₹{ride.expectedPaymentAmount} + ₹{escortInfo.escortAmount}</span>
                          <span className="text-sm leading-none" title="Escort Included" aria-label="Escort Included">
                            👮
                          </span>
                        </span>
                      ) : (
                        <span className="font-black font-mono-num text-xl text-emerald-700 leading-none tracking-tight">
                          ₹{ride.expectedPaymentAmount.toLocaleString()}
                        </span>
                      )}
                      <span className="text-xs font-bold text-slate-800">
                        {formatPaymentTypeLabel(ride.paymentType, ride.paymentNotes)}
                      </span>
                    </div>

                    {/* 5. Supervisor Name & Small Call Option */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] font-medium text-slate-600 truncate">
                        Supervisor:{' '}
                        <span className="font-semibold text-[#0F172A]">
                          {ride.supervisorName}
                        </span>
                      </span>
                      {ride.supervisorMobile && (
                        <a
                          href={`tel:${ride.supervisorMobile}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-[#0284C7] border border-sky-200/80 text-[11px] font-semibold hover:bg-sky-100 transition-colors shrink-0"
                        >
                          <Phone className="w-2.5 h-2.5" />
                          <span>Call</span>
                        </a>
                      )}
                    </div>

                    {cardErrors[ride.id] && (
                      <p className="text-[11px] font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                        {cardErrors[ride.id]}
                      </p>
                    )}
                  </div>

                  {/* Slide to Accept Action / Posted Status */}
                  <div className="px-3 pb-3">
                    {!onlyMine &&
                    ['open', 'Pending', 'offers_received'].includes(ride.status) &&
                    onAcceptRide ? (
                      <SlideToAcceptButton
                        label="Slide to Accept"
                        onAccept={async () => {
                          setCardErrors((prev) => {
                            if (!prev[ride.id]) return prev;
                            const next = { ...prev };
                            delete next[ride.id];
                            return next;
                          });
                          try {
                            await onAcceptRide(ride);
                          } catch (err) {
                            let msg = 'Could not accept this ride. Please try again.';
                            if (err instanceof Error) {
                              try {
                                const parsed = JSON.parse(err.message) as { error?: string };
                                msg = parsed.error || err.message;
                              } catch {
                                msg = err.message;
                              }
                            }
                            const isTakenConflict =
                              /accepted by another driver|already been approved|already assigned|already expired|no longer exists|aborted|failed-precondition/i.test(
                                msg
                              );
                            if (isTakenConflict) {
                              setTakenRideIds((prev) => {
                                const next = new Set(prev);
                                next.add(ride.id);
                                return next;
                              });
                            } else {
                              setCardErrors((prev) => ({ ...prev, [ride.id]: msg }));
                            }
                            onAcceptError?.(msg);
                            throw err;
                          }
                        }}
                      />
                    ) : (
                      <div className="space-y-1.5">
                        <div
                          className={`w-full min-h-[34px] inline-flex items-center justify-center px-3 py-1.5 text-xs font-bold rounded-lg ${
                            isExpired
                              ? 'bg-red-100 text-red-700 border border-red-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {isExpired
                            ? 'Expired — No driver accepted'
                            : ride.status === 'assigned'
                            ? 'Approved & Assigned'
                            : ride.status === 'in_progress'
                            ? 'Trip In Progress'
                            : ride.status === 'completed'
                            ? 'Completed'
                            : ride.status === 'cancelled'
                            ? 'Cancelled'
                            : 'Open for Drivers'}
                        </div>
                        {onlyMine &&
                          onRepeatRide &&
                          (isExpired ||
                            ['completed', 'cancelled', 'open', 'offers_received', 'expired'].includes(
                              ride.status
                            )) && (
                            <button
                              type="button"
                              onClick={() => onRepeatRide(ride.id)}
                              className={`w-full min-h-[34px] inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors ${
                                isExpired
                                  ? 'bg-red-600 text-white border-red-700 hover:bg-red-700'
                                  : 'bg-sky-50 text-[#0284C7] border-sky-200 hover:bg-sky-100'
                              }`}
                            >
                              {isExpired ? '🔄 Re-Post Ride' : '🔄 Repeat Ride'}
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-xl disabled:opacity-40 hover:bg-slate-50"
          >
            Previous
          </button>
          <span className="text-xs text-slate-600 font-mono-num">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-xl disabled:opacity-40 hover:bg-slate-50"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
};
