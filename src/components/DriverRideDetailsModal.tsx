import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Calendar,
  CarFront,
  Clock,
  MapPin,
  Phone,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  extractEscortInfo,
  extractTripShiftTime,
  extractTripShiftType,
  formatPaymentTypeLabel,
  type PassengerRecord,
  type RideRequirement,
  type TripRecord,
} from '../types/fleet';
import { getRidePassengers, getRideRequirementById } from '../services/fleetService';

interface DriverRideDetailsModalProps {
  trip: TripRecord | null;
  onClose: () => void;
}

export const DriverRideDetailsModal: React.FC<DriverRideDetailsModalProps> = ({
  trip,
  onClose,
}) => {
  const [ride, setRide] = useState<RideRequirement | null>(null);
  const [passengers, setPassengers] = useState<PassengerRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!trip) return;
    let active = true;
    setLoading(true);
    Promise.all([
      getRideRequirementById(trip.rideId),
      getRidePassengers(trip.rideId).catch(() => []),
    ])
      .then(([rideRow, paxRows]) => {
        if (!active) return;
        setRide(rideRow);
        setPassengers(paxRows);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trip]);

  const shiftType = extractTripShiftType(ride?.specialInstructions);
  const shiftTime = extractTripShiftTime(
    ride?.specialInstructions,
    ride?.expectedArrivalTime
  );
  const isLogoutRide = shiftType === 'Logout';
  const formattedRoute = ride
    ? `${ride.mainPickupLocation} → ${ride.finalDropLocation}`
    : trip?.routeSummary.replace(/\s*->\s*/g, ' → ') || '';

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
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl my-auto"
          >
            {/* Header */}
            <div className="px-4 py-3.5 bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-sky-200 mb-1">
                  {shiftType && (
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        shiftType === 'Login'
                          ? 'bg-sky-400/25 text-sky-100'
                          : 'bg-amber-400/25 text-amber-100'
                      }`}
                    >
                      {shiftType}
                    </span>
                  )}
                  {ride?.vehicleType && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 text-white font-semibold">
                      <CarFront className="w-3 h-3" />
                      {ride.vehicleType}
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-1.5 leading-snug">
                  {ride ? (
                    <>
                      <span>{ride.mainPickupLocation}</span>
                      <ArrowRight className="w-4 h-4 text-sky-300 shrink-0" />
                      <span>{ride.finalDropLocation}</span>
                    </>
                  ) : (
                    <span>{formattedRoute}</span>
                  )}
                </h3>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close full ride details"
                className="p-1.5 text-sky-200 hover:text-white rounded-lg hover:bg-white/10 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-3.5 max-h-[68vh] overflow-y-auto">
              {/* Date & Time + Trip Type + Payout */}
              <dl className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                <div>
                  <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#0284C7]" />
                    Date &amp; Time
                  </dt>
                  <dd className="font-bold font-mono-num text-[#0A192F] mt-0.5">
                    {ride?.travelDate || trip.travelDate} ·{' '}
                    {ride?.reportingTime || trip.reportingTime}
                  </dd>
                </div>

                <div>
                  <dt className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#0284C7]" />
                    Trip Type
                  </dt>
                  <dd className="font-bold text-[#0A192F] mt-0.5">
                    {shiftType || 'Standard'}
                    {shiftTime ? (
                      <span className="font-mono-num font-semibold text-slate-600 ml-1">
                        ({shiftTime})
                      </span>
                    ) : null}
                  </dd>
                </div>

                {ride && (
                  <>
                    <div>
                      <dt className="text-[10px] font-medium text-slate-500">Supervisor</dt>
                      <dd className="font-semibold text-[#0F172A] mt-0.5 truncate">
                        {ride.supervisorName}
                        {ride.agencyName ? ` · ${ride.agencyName}` : ''}
                      </dd>
                      {ride.supervisorMobile && (
                        <a
                          href={`tel:${ride.supervisorMobile}`}
                          className="inline-flex items-center gap-1 text-[11px] font-mono-num font-bold text-[#0284C7] hover:underline mt-0.5"
                        >
                          <Phone className="w-3 h-3" />
                          {ride.supervisorMobile} · Call
                        </a>
                      )}
                    </div>

                    <div>
                      <dt className="text-[10px] font-semibold text-emerald-800">Payment</dt>
                      <dd className="font-extrabold font-mono-num text-sm text-emerald-700 mt-0.5">
                        ₹{ride.expectedPaymentAmount.toLocaleString()}
                      </dd>
                      <dd className="text-[11px] font-semibold text-slate-600">
                        {formatPaymentTypeLabel(ride.paymentType, ride.paymentNotes)}
                      </dd>
                      {(() => {
                        const escort = extractEscortInfo(
                          ride.specialInstructions,
                          ride.paymentNotes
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
                  </>
                )}
              </dl>

              {/* Full Employees List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#0284C7]" />
                    Employees List ({passengers.length})
                  </h4>
                  {ride && (
                    <span className="text-[11px] text-slate-500">
                      {isLogoutRide ? 'Pickup:' : 'Drop:'}{' '}
                      <strong className="text-[#0A192F]">
                        {isLogoutRide ? ride.mainPickupLocation : ride.finalDropLocation}
                      </strong>
                    </span>
                  )}
                </div>

                {loading ? (
                  <div className="space-y-2">
                    {[1, 2].map((n) => (
                      <div key={n} className="h-16 bg-slate-100 rounded-xl animate-pulse" />
                    ))}
                  </div>
                ) : passengers.length === 0 ? (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                    No employee details found for this ride.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {passengers.map((p) => (
                      <div
                        key={p.id || p.sequenceOrder}
                        className="p-2.5 rounded-xl bg-slate-50/75 border border-slate-200/85 space-y-1.5"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-lg shrink-0"
                          >
                            <Phone className="w-3 h-3" />
                            Call
                          </a>
                        </div>

                        <div className="pt-1.5 border-t border-slate-200/80 text-[11px] flex items-start gap-1">
                          <MapPin className="w-3 h-3 text-emerald-600 mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <span className="text-slate-500 mr-1">
                              {isLogoutRide ? 'Drop Location:' : 'Pickup Location:'}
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
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
