import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import {
  ArrowRight,
  Calendar,
  CarFront,
  CheckCircle2,
  Clock,
  Eye,
  IndianRupee,
  Phone,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  type RideRequirement,
} from '../types/fleet';

interface AvailableRidesViewProps {
  rides: RideRequirement[];
  loading: boolean;
  onlyMine?: boolean;
  currentUid: string;
  title?: string;
  subtitle?: string;
  onViewDetails: (ride: RideRequirement) => void;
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
  onViewDetails,
}) => {
  const [page, setPage] = useState(1);

  const filteredRides = useMemo(() => {
    const list = onlyMine ? rides.filter((r) => r.posterUid === currentUid) : rides;

    return [...list].sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
      const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
      return tb - ta;
    });
  }, [rides, onlyMine, currentUid]);

  const totalPages = Math.max(1, Math.ceil(filteredRides.length / PAGE_SIZE));
  const pagedRides = filteredRides.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const statusMeta = (s: RideRequirement['status']) => {
    switch (s) {
      case 'open':
        return {
          text: 'Open',
          tone: 'text-emerald-700',
          Icon: Clock,
        };
      case 'offers_received':
        return {
          text: 'Offer Received',
          tone: 'text-[#0284C7]',
          Icon: Truck,
        };
      case 'assigned':
        return {
          text: 'Driver Assigned',
          tone: 'text-[#0A192F]',
          Icon: CheckCircle2,
        };
      case 'in_progress':
        return {
          text: 'In Progress',
          tone: 'text-amber-700',
          Icon: Truck,
        };
      case 'completed':
        return {
          text: 'Completed',
          tone: 'text-slate-600',
          Icon: CheckCircle2,
        };
      case 'cancelled':
        return {
          text: 'Cancelled',
          tone: 'text-red-700',
          Icon: XCircle,
        };
    }
  };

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
              const st = statusMeta(ride.status);
              const StatusIcon = st.Icon;
              const shiftType = extractTripShiftType(ride.specialInstructions);
              const shiftTime = extractTripShiftTime(
                ride.specialInstructions,
                ride.expectedArrivalTime
              );
              return (
                <motion.article
                  key={ride.id}
                  layout="position"
                  custom={index}
                  variants={rideCardVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  whileHover={{
                    y: -3,
                    transition: { type: 'spring', stiffness: 380, damping: 28 },
                  }}
                  whileTap={{
                    scale: 0.992,
                    transition: { duration: 0.1 },
                  }}
                  onClick={() => onViewDetails(ride)}
                  className="group surface-card rounded-xl overflow-hidden flex flex-col justify-between cursor-pointer hover:shadow-[0_14px_30px_-12px_rgba(2,132,199,0.22)] hover:border-sky-300/90 transition-[border-color,box-shadow] duration-200"
                >
                  <div>
                    {/* Card Header */}
                    <div className="px-4 pt-3.5 pb-3 bg-gradient-to-br from-[#0A192F]/[0.03] via-sky-50/35 to-transparent border-b border-slate-100">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="font-mono-num font-bold text-sm text-[#0A192F] truncate">
                          {formatReadableDate(ride.travelDate)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${st.tone}`}
                        >
                          <StatusIcon className="w-3 h-3" />
                          {st.text}
                        </span>
                      </div>

                      {shiftType && (
                        <div className="flex flex-wrap items-center gap-2 mb-2.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                              shiftType === 'Login'
                                ? 'bg-sky-100 text-[#0284C7]'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {shiftType}
                          </span>
                          <span className="text-sm sm:text-[15px] font-bold font-mono-num text-[#0A192F]">
                            {shiftType} Time :-{' '}
                            {shiftTime ? formatReadableTime(shiftTime) : '—'}
                          </span>
                        </div>
                      )}

                      {/* Route Visual Transit Corridor */}
                      <h3 className="font-display text-[15px] font-bold tracking-tight text-[#0A192F] leading-snug flex flex-wrap items-center gap-1">
                        <span>{ride.mainPickupLocation}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#0284C7] shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
                        <span>{ride.finalDropLocation}</span>
                      </h3>

                      <p className="text-[11px] text-slate-500 font-medium mt-1 truncate">
                        {ride.agencyName}
                      </p>
                    </div>

                    {/* Structured Operational Ledger */}
                    <div className="p-4 space-y-2.5">
                      <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
                        <div>
                          <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                            <Users className="w-3 h-3 text-[#0284C7]" />
                            Passengers
                          </dt>
                          <dd className="font-bold font-mono-num text-[#0A192F] mt-0.5 text-xs">
                            {ride.passengerCount}{' '}
                            <span className="font-sans font-medium text-slate-600 text-[11px]">
                              Pax
                            </span>
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                            <CarFront className="w-3 h-3 text-[#0284C7]" />
                            Car Type
                          </dt>
                          <dd className="font-semibold text-[#0A192F] mt-0.5 text-xs truncate">
                            {ride.vehicleType || 'Any'}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-[#0284C7]" />
                            Travel Date
                          </dt>
                          <dd className="font-bold font-mono-num text-[#0A192F] mt-0.5 text-sm leading-tight">
                            {formatReadableDate(ride.travelDate)}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-[#0284C7]" />
                            Reporting Time
                          </dt>
                          <dd className="font-bold font-mono-num text-[#0A192F] mt-0.5 text-sm leading-tight">
                            {formatReadableTime(ride.reportingTime)}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                            <Phone className="w-3 h-3 text-[#0284C7]" />
                            Supervisor
                          </dt>
                          <dd className="font-semibold text-[#0F172A] mt-0.5 text-xs truncate">
                            {ride.supervisorName}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                            <Truck className="w-3 h-3 text-slate-400" />
                            Vehicles
                          </dt>
                          <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5 text-xs">
                            {ride.vehiclesRequired || 1}{' '}
                            <span className="font-sans font-medium text-slate-600 text-[11px]">
                              {(ride.vehiclesRequired || 1) === 1 ? 'Vehicle' : 'Vehicles'}
                            </span>
                          </dd>
                        </div>
                      </dl>

                      {/* Payout Row */}
                      <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                          <IndianRupee className="w-3 h-3 text-emerald-600" />
                          <span>Payout</span>
                        </div>
                        <div className="text-right">
                          <span className="font-bold font-mono-num text-sm text-emerald-700">
                            ₹{ride.expectedPaymentAmount.toLocaleString()}
                          </span>
                          <span className="text-[10px] font-medium text-slate-500 ml-1">
                            · {formatPaymentTypeLabel(ride.paymentType, ride.paymentNotes)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Primary Action */}
                  <div className="px-4 pb-3.5">
                    <motion.button
                      type="button"
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.985 }}
                      transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onViewDetails(ride);
                      }}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133059] to-[#0284C7] rounded-lg shadow-sm hover:opacity-95 whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Ride Details</span>
                      <ArrowRight className="w-3.5 h-3.5 opacity-80 group-hover:translate-x-0.5 transition-transform" />
                    </motion.button>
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
