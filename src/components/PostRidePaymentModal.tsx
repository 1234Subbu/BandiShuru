import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Clock, IndianRupee, X } from 'lucide-react';
import {
  formatPaymentTypeLabel,
  type AppUser,
  type PaymentRecord,
  type RideRequirement,
  type TripRecord,
} from '../types/fleet';
import {
  confirmTripPaymentReceived,
  getRideRequirementById,
  reportTripPaymentNotReceived,
} from '../services/fleetService';

interface PostRidePaymentModalProps {
  trip: TripRecord | null;
  payments: PaymentRecord[];
  currentUser: AppUser;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string) => void;
}

/** Post-completion payment popup: Spot payment asks received/not received; Later payment reminds to collect. */
export const PostRidePaymentModal: React.FC<PostRidePaymentModalProps> = ({
  trip,
  payments,
  currentUser,
  onClose,
  onRefresh,
  onToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [fallbackRide, setFallbackRide] = useState<RideRequirement | null>(null);

  const linkedPayment = trip
    ? payments.find((p) => p.tripId === trip.id || p.rideId === trip.rideId)
    : undefined;

  useEffect(() => {
    if (!trip || linkedPayment) {
      setFallbackRide(null);
      return;
    }
    let active = true;
    void getRideRequirementById(trip.rideId).then((ride) => {
      if (active) setFallbackRide(ride);
    });
    return () => {
      active = false;
    };
  }, [trip, linkedPayment]);

  const resolvedPaymentLabel = linkedPayment
    ? formatPaymentTypeLabel(linkedPayment.paymentType, linkedPayment.notes)
    : fallbackRide
    ? formatPaymentTypeLabel(fallbackRide.paymentType, fallbackRide.paymentNotes)
    : 'Spot payment';

  const isLaterPayment = resolvedPaymentLabel === 'Later payment';
  const agreedAmount =
    linkedPayment?.agreedAmount ?? fallbackRide?.expectedPaymentAmount ?? null;

  const handlePaymentReceived = async () => {
    if (!trip) return;
    setBusy(true);
    try {
      await confirmTripPaymentReceived({
        trip,
        payment: linkedPayment,
        actor: currentUser,
      });
      await onRefresh();
      onClose();
      onToast?.('Payment received. Settlement marked complete.');
    } finally {
      setBusy(false);
    }
  };

  const handlePaymentNotReceived = async () => {
    if (!trip) return;
    setBusy(true);
    try {
      await reportTripPaymentNotReceived({
        trip,
        payment: linkedPayment,
        actor: currentUser,
      });
      await onRefresh();
      onClose();
      onToast?.('Payment not received alert sent to the supervisor and admin.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {trip && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.18 }}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#0A192F] to-[#0C4A6E] text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-sky-200">Ride Completed</p>
                <h3 className="text-base font-bold mt-0.5">
                  {isLaterPayment ? 'Payment Reminder' : 'Confirm Ride Payment'}
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-sky-200 hover:text-white rounded-lg hover:bg-white/10"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
                <p className="font-bold text-sm text-[#0F172A]">{trip.routeSummary}</p>
                <p className="text-slate-600">
                  Agency: {trip.agencyName || 'Requesting Agency'}
                </p>
                {agreedAmount !== null && (
                  <p className="font-mono-num font-bold text-[#0284C7] text-sm pt-1 flex items-center gap-1">
                    <IndianRupee className="w-3.5 h-3.5" />
                    Agreed Amount: ₹{agreedAmount.toLocaleString()} ({resolvedPaymentLabel})
                  </p>
                )}
              </div>

              {isLaterPayment ? (
                <>
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
                    <Clock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-amber-950">
                        Don&apos;t forget to collect payment!
                      </p>
                      <p className="text-xs text-amber-900 leading-relaxed">
                        This ride is scheduled as <strong>Later payment</strong>. Please remember
                        to collect your fare from{' '}
                        <strong>{trip.agencyName || 'the requesting agency'}</strong> as agreed.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0A192F] hover:bg-[#132C52] rounded-xl shadow-sm"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Got It
                  </button>
                </>
              ) : (
                <>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Did you receive the spot payment? All payment responsibility belongs solely to
                    the posting supervisor. Select{' '}
                    <strong className="text-[#0F172A]">Payment Received</strong> to settle now, or{' '}
                    <strong className="text-[#0F172A]">Payment Not Received</strong> to alert the
                    supervisor.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePaymentReceived}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-sm disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Payment Received
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePaymentNotReceived}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl disabled:opacity-50"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      Payment Not Received
                    </button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
