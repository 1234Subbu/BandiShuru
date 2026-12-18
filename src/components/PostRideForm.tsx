import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Clock,
  IndianRupee,
  MapPin,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  VEHICLE_TYPES,
  type AppUser,
  type PaymentType,
  type RideRequirement,
  type TripShiftType,
  type VehicleType,
} from '../types/fleet';
import { createRideRequirement, type NewPassengerInput } from '../services/fleetService';

interface PostRideFormProps {
  currentUser: AppUser;
  openRidesCount?: number;
  onViewAvailableRides?: () => void;
  onSuccess: (created: RideRequirement) => void;
  onCancel: () => void;
}

const emptyPassenger = (): NewPassengerInput => ({
  name: '',
  mobile: '',
  pickupLocation: '',
  dropLocation: '',
  pickupLandmark: '',
  instructions: '',
});

const PAYMENT_OPTIONS: PaymentType[] = ['Spot payment', 'Later payment'];
const SHIFT_OPTIONS: TripShiftType[] = ['Login', 'Logout'];

function getTodayLocalDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const PostRideForm: React.FC<PostRideFormProps> = ({
  currentUser,
  openRidesCount,
  onViewAvailableRides,
  onSuccess,
  onCancel,
}) => {
  const [mainPickupLocation, setMainPickupLocation] = useState('');
  const [finalDropLocation, setFinalDropLocation] = useState('');
  const [travelDate, setTravelDate] = useState(getTodayLocalDate);
  const [reportingTime, setReportingTime] = useState('06:00');
  const [vehiclesRequired, setVehiclesRequired] = useState(1);
  const [vehicleType, setVehicleType] = useState<VehicleType>('Sedan');
  const [shiftType, setShiftType] = useState<TripShiftType>('Login');
  const [shiftTime, setShiftTime] = useState('');

  const [passengers, setPassengers] = useState<NewPassengerInput[]>([emptyPassenger()]);
  const [passengerCountInput, setPassengerCountInput] = useState('1');

  const [paymentType, setPaymentType] = useState<PaymentType>('Spot payment');
  const [expectedPaymentAmount, setExpectedPaymentAmount] = useState('2500');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentResponsibility, setPaymentResponsibility] = useState(
    currentUser.agencyName || currentUser.fullName
  );

  const [consentConfirmed, setConsentConfirmed] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const reportingTimeRef = useRef<HTMLInputElement | null>(null);
  const shiftTimeRef = useRef<HTMLInputElement | null>(null);

  const openTimePicker = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.focus();
    const pickerInput = input as HTMLInputElement & { showPicker?: () => void };
    if (typeof pickerInput.showPicker === 'function') {
      try {
        pickerInput.showPicker();
      } catch {
        // Fallback already handled via focus()
      }
    }
  };

  const resolvedPassengerCount = Math.max(
    1,
    Math.min(200, Math.round(Number(passengerCountInput) || passengers.length || 1))
  );

  const syncPassengerListLength = (targetCount: number) => {
    const clamped = Math.max(1, Math.min(200, Math.round(targetCount)));
    setPassengers((prev) => {
      if (prev.length === clamped) return prev;
      if (prev.length < clamped) {
        return [
          ...prev,
          ...Array.from({ length: clamped - prev.length }, () => emptyPassenger()),
        ];
      }
      return prev.slice(0, clamped);
    });
  };

  const addPassenger = () => {
    setPassengers((prev) => {
      if (prev.length >= 200) return prev;
      const next = [...prev, emptyPassenger()];
      setPassengerCountInput(String(next.length));
      return next;
    });
  };

  const removePassenger = (index: number) => {
    if (passengers.length <= 1) return;
    setPassengers((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      setPassengerCountInput(String(next.length));
      return next;
    });
  };

  const movePassenger = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= passengers.length) return;
    setPassengers((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[nextIdx];
      copy[nextIdx] = temp;
      return copy;
    });
  };

  const updatePassenger = (index: number, field: keyof NewPassengerInput, val: string) => {
    setPassengers((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: val } : item))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const resolvedStartingCity = mainPickupLocation.trim().slice(0, 100);
    const resolvedDestinationCity = finalDropLocation.trim().slice(0, 100);

    if (
      resolvedStartingCity.length < 2 ||
      resolvedDestinationCity.length < 2 ||
      mainPickupLocation.trim().length < 2 ||
      finalDropLocation.trim().length < 2 ||
      !travelDate ||
      !reportingTime ||
      !shiftTime
    ) {
      setErrorMsg(
        `Please complete Main Pickup, Main Destination, Travel Date, Reporting Time, and ${shiftType} Time.`
      );
      return;
    }

    for (let i = 0; i < passengers.length; i++) {
      const p = passengers[i];
      if (!p.name.trim() || p.mobile.trim().length < 7) {
        setErrorMsg(
          `Passenger ${i + 1} requires a valid name and mobile number (7+ digits).`
        );
        return;
      }
      if (p.pickupLocation.trim().length === 1) {
        setErrorMsg(
          `Passenger ${i + 1} pickup location must be at least 2 characters or left blank.`
        );
        return;
      }
    }

    const totalPax = Number(passengerCountInput);
    if (!Number.isFinite(totalPax) || totalPax < 1 || totalPax > 200) {
      setErrorMsg('Please enter a valid total passenger count between 1 and 200.');
      return;
    }

    const amount = Number(expectedPaymentAmount);
    if (Number.isNaN(amount) || amount < 0) {
      setErrorMsg('Please enter a valid expected payment amount.');
      return;
    }

    if (!consentConfirmed) {
      setErrorMsg(
        'Please confirm authorization to share passenger coordination details with verified providers.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const resolvedPaymentType: PaymentType =
        paymentType === 'Later payment' ? 'Negotiable' : paymentType;
      const resolvedPaymentNotes =
        paymentType === 'Later payment'
          ? ['Payment Mode: Later payment', paymentNotes.trim()]
              .filter(Boolean)
              .join(' · ')
              .slice(0, 400)
          : paymentNotes.trim();

      const created = await createRideRequirement({
        poster: currentUser,
        startingCity: resolvedStartingCity,
        destinationCity: resolvedDestinationCity,
        mainPickupLocation,
        finalDropLocation,
        travelDate,
        reportingTime,
        passengerCount: Math.round(totalPax),
        vehiclesRequired,
        vehicleType,
        specialInstructions: `Shift Type: ${shiftType} · Shift Time: ${shiftTime}`,
        paymentType: resolvedPaymentType,
        expectedPaymentAmount: amount,
        paymentNotes: resolvedPaymentNotes,
        paymentResponsibility,
        consentConfirmed,
        passengers: passengers.map((p) => ({
          ...p,
          pickupLocation: p.pickupLocation.trim() || mainPickupLocation.trim(),
          dropLocation: finalDropLocation.trim(),
        })),
      });
      onSuccess(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish ride requirement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#0A192F] mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0F172A]">
            Post a Ride Requirement
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Specify the common route, individual passenger pickups, and payout terms to publish live.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {onViewAvailableRides && (
            <button
              type="button"
              onClick={onViewAvailableRides}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#0A192F] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap"
            >
              Available Rides{typeof openRidesCount === 'number' ? ` (${openRidesCount})` : ''}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* 01. GENERAL INFORMATION */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="surface-card rounded-2xl overflow-hidden"
        >
          <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-[#0A192F]/[0.03] via-sky-50/40 to-transparent border-b border-slate-100 flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-[#0A192F] text-sky-300 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">01. General Information</h2>
              <p className="text-xs text-slate-500">Main route, travel schedule, and capacity</p>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Trip Type *
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {SHIFT_OPTIONS.map((opt) => {
                  const active = shiftType === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setShiftType(opt)}
                      className={`relative z-10 min-h-[44px] px-3 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border text-center transition-colors ${
                        active
                          ? 'text-white border-[#0A192F]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="shiftTypeActive"
                          transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                          className="absolute inset-0 bg-[#0A192F] rounded-xl -z-10"
                        />
                      )}
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {shiftType === 'Logout'
                    ? 'Main Pickup (Common Pickup) *'
                    : 'Main Pickup Location *'}
                </label>
                <input
                  type="text"
                  required
                  value={mainPickupLocation}
                  onChange={(e) => setMainPickupLocation(e.target.value)}
                  placeholder="e.g., Hyderabad / Ameerpet Metro Hub"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {shiftType === 'Login'
                    ? 'Main Destination (Common Drop) *'
                    : 'Main Destination *'}
                </label>
                <input
                  type="text"
                  required
                  value={finalDropLocation}
                  onChange={(e) => setFinalDropLocation(e.target.value)}
                  placeholder="e.g., RGIA Airport Terminal"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Travel Date *
                </label>
                <input
                  type="date"
                  required
                  value={travelDate}
                  onChange={(e) => setTravelDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Reporting Time *
                </label>
                <div className="relative">
                  <input
                    ref={reportingTimeRef}
                    type="time"
                    required
                    value={reportingTime}
                    onChange={(e) => setReportingTime(e.target.value)}
                    className="w-full min-h-[44px] pl-3.5 pr-10 py-2.5 text-sm input-field [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:pointer-events-none"
                  />
                  <button
                    type="button"
                    onClick={() => openTimePicker(reportingTimeRef.current)}
                    aria-label="Select reporting time"
                    title="Select reporting time"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-[#0284C7] hover:bg-sky-50"
                  >
                    <Clock className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {shiftType === 'Logout' ? 'Logout Time *' : 'Login Time *'}
                </label>
                <div className="relative">
                  <input
                    ref={shiftTimeRef}
                    type="time"
                    required
                    value={shiftTime}
                    onChange={(e) => setShiftTime(e.target.value)}
                    className="w-full min-h-[44px] pl-3.5 pr-10 py-2.5 text-sm input-field [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:pointer-events-none"
                  />
                  <button
                    type="button"
                    onClick={() => openTimePicker(shiftTimeRef.current)}
                    aria-label={shiftType === 'Logout' ? 'Select logout time' : 'Select login time'}
                    title={shiftType === 'Logout' ? 'Select logout time' : 'Select login time'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-[#0284C7] hover:bg-sky-50"
                  >
                    <Clock className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Car Type *
                </label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field bg-white"
                >
                  {VEHICLE_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {vt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Number of Vehicles Required *
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={vehiclesRequired}
                  onChange={(e) => setVehiclesRequired(Math.max(1, Number(e.target.value)))}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-num input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Total Passengers *
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  required
                  value={passengerCountInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setPassengerCountInput(raw);
                    if (raw.trim() !== '') {
                      const parsed = Number(raw);
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        syncPassengerListLength(parsed);
                      }
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.max(
                      1,
                      Math.min(200, Math.round(Number(passengerCountInput) || 1))
                    );
                    setPassengerCountInput(String(clamped));
                    syncPassengerListLength(clamped);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-num font-semibold text-[#0A192F] input-field"
                />
              </div>
            </div>
          </div>
        </motion.section>

        {/* 02. PASSENGER DETAILS */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04 }}
          className="surface-card rounded-2xl overflow-hidden"
        >
          <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-[#0A192F]/[0.03] via-sky-50/40 to-transparent border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#0F172A]">02. Passenger Details</h2>
                <p className="text-xs text-slate-500">
                  {shiftType === 'Logout'
                    ? 'All passengers board at the single Main Pickup above; add passenger details below.'
                    : 'Add individual pickup locations below; all passengers drop at the single Main Destination above.'}
                </p>
              </div>
            </div>
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={addPassenger}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-xl hover:bg-[#132C52] shadow-xs whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Passenger
            </motion.button>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            <AnimatePresence initial={false}>
              {passengers.map((p, idx) => (
                <motion.div
                  key={idx}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.18 }}
                  className="bg-slate-50/75 border border-slate-200/80 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-bold text-[#0A192F]">
                      Passenger #{idx + 1} · Pickup Stop #{idx + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePassenger(idx, -1)}
                        title="Move earlier in pickup order"
                        className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === passengers.length - 1}
                        onClick={() => movePassenger(idx, 1)}
                        title="Move later in pickup order"
                        className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {passengers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removePassenger(idx)}
                          title="Remove passenger"
                          className="p-1.5 text-red-600 bg-white border border-slate-200 rounded-lg hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Passenger Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={p.name}
                        onChange={(e) => updatePassenger(idx, 'name', e.target.value)}
                        placeholder="e.g., Ramesh Kumar"
                        className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mobile Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={p.mobile}
                        onChange={(e) => updatePassenger(idx, 'mobile', e.target.value)}
                        placeholder="9848011101"
                        className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Individual Pickup Location (Optional)
                      </label>
                      <input
                        type="text"
                        value={p.pickupLocation}
                        onChange={(e) => updatePassenger(idx, 'pickupLocation', e.target.value)}
                        placeholder="Defaults to Main Pickup Location"
                        className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Landmark
                      </label>
                      <input
                        type="text"
                        value={p.pickupLandmark || ''}
                        onChange={(e) => updatePassenger(idx, 'pickupLandmark', e.target.value)}
                        placeholder="e.g., Opposite Mythrivanam"
                        className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Notes (Optional)
                      </label>
                      <input
                        type="text"
                        value={p.instructions || ''}
                        onChange={(e) => updatePassenger(idx, 'instructions', e.target.value)}
                        placeholder="Call 10 mins prior"
                        className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                      />
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>

            <button
              type="button"
              onClick={addPassenger}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0284C7] hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              Add another passenger
            </button>
          </div>
        </motion.section>

        {/* 03. PAYMENT DETAILS */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08 }}
          className="surface-card rounded-2xl overflow-hidden"
        >
          <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-emerald-50/70 via-teal-50/35 to-transparent border-b border-slate-100 flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <IndianRupee className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">03. Payment Details</h2>
              <p className="text-xs text-slate-500">Settlement method and expected payout</p>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              {PAYMENT_OPTIONS.map((opt) => {
                const active = paymentType === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setPaymentType(opt)}
                    className={`relative z-10 min-h-[44px] px-3 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border text-center transition-colors ${
                      active
                        ? 'text-white border-[#0A192F]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="paymentTypeActive"
                        transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                        className="absolute inset-0 bg-[#0A192F] rounded-xl -z-10"
                      />
                    )}
                    {opt}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Expected Payment Amount (INR) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={expectedPaymentAmount}
                  onChange={(e) => setExpectedPaymentAmount(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-num input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Payment Responsibility
                </label>
                <input
                  type="text"
                  value={paymentResponsibility}
                  onChange={(e) => setPaymentResponsibility(e.target.value)}
                  placeholder="Agency / Direct Passenger"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Additional Notes
              </label>
              <input
                type="text"
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
                placeholder="e.g., Toll and parking reimbursed on actual receipt"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm input-field"
              />
            </div>
          </div>
        </motion.section>

        {/* 04. FINAL REVIEW */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12 }}
          className="surface-card rounded-2xl overflow-hidden"
        >
          <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-[#0A192F]/[0.03] via-sky-50/35 to-transparent border-b border-slate-100 flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-[#0A192F] text-sky-300 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">04. Final Review</h2>
              <p className="text-xs text-slate-500">Confirm details before publishing live</p>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm pb-5 border-b border-slate-100">
              <div>
                <dt className="text-[11px] font-medium text-slate-500">Main Route</dt>
                <dd className="font-bold text-[#0F172A] mt-0.5">
                  {mainPickupLocation || '—'} → {finalDropLocation || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-slate-500">Schedule &amp; Vehicles</dt>
                <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5">
                  {travelDate || '—'} · {reportingTime || '—'}
                </dd>
                <dd className="text-xs text-slate-600 mt-0.5">
                  {shiftType} Time: {shiftTime || '—'} · {vehiclesRequired}{' '}
                  Vehicle{vehiclesRequired === 1 ? '' : 's'} · {vehicleType}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-slate-500">Passengers</dt>
                <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5">
                  {resolvedPassengerCount} Total Passenger{resolvedPassengerCount === 1 ? '' : 's'}
                </dd>
                <dd className="text-xs text-slate-600 mt-0.5 truncate">
                  {passengers
                    .map((p) => p.pickupLocation.trim() || mainPickupLocation.trim() || 'Main Pickup')
                    .join(' → ')}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-emerald-800">Expected Payout</dt>
                <dd className="font-bold font-mono-num text-emerald-700 mt-0.5">
                  ₹{Number(expectedPaymentAmount || 0).toLocaleString()} ({paymentType})
                </dd>
                <dd className="text-xs text-slate-600 mt-0.5 truncate">
                  {paymentResponsibility || currentUser.fullName}
                </dd>
              </div>
            </dl>

            <label className="flex items-start gap-3 p-4 bg-sky-50/60 border border-sky-200/80 rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={consentConfirmed}
                onChange={(e) => setConsentConfirmed(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0A192F] focus:ring-[#0284C7]"
              />
              <span className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                I confirm that I am authorized on behalf of{' '}
                <strong>{currentUser.agencyName || currentUser.fullName}</strong> to share these
                passenger coordination details with verified fleet partners.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
              >
                Cancel
              </button>
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={submitting}
                className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-xl hover:opacity-95 disabled:opacity-60 shadow-md shadow-sky-950/15 whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submitting ? 'Publishing Ride...' : 'Publish Ride'}</span>
              </motion.button>
            </div>
          </div>
        </motion.section>
      </form>
    </div>
  );
};
