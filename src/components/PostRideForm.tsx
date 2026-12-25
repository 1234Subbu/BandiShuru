import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Clock,
  IndianRupee,
  MapPin,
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
import type { PushSendResult } from '../lib/webPush';

export interface PrefillEmployee {
  name: string;
  mobile: string;
  location?: string;
}

export interface PostRidePrefill {
  shiftType?: TripShiftType;
  mainPickupLocation?: string;
  finalDropLocation?: string;
  reportingTime?: string;
  shiftTime?: string;
  vehicleType?: VehicleType;
  passengerCount?: number;
  escortRequired?: boolean;
  escortAmount?: number;
  expectedPaymentAmount?: number;
  paymentType?: PaymentType;
  travelDate?: string;
  employees?: PrefillEmployee[];
  nonce?: number;
}

interface PostRideFormProps {
  currentUser: AppUser;
  openRidesCount?: number;
  prefill?: PostRidePrefill | null;
  onPrefillConsumed?: () => void;
  onViewAvailableRides?: () => void;
  onSuccess: (created: RideRequirement, pushResult?: PushSendResult) => void;
  onCancel: () => void;
}

interface FormPassengerRow extends NewPassengerInput {
  locationTouched?: boolean;
}

const emptyPassenger = (defaultPickup = '', defaultDrop = ''): FormPassengerRow => ({
  name: '',
  mobile: '',
  pickupLocation: defaultPickup,
  dropLocation: defaultDrop,
  pickupLandmark: '',
  instructions: '',
  locationTouched: false,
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

function getCurrentLocalTime(): string {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export const PostRideForm: React.FC<PostRideFormProps> = ({
  currentUser,
  openRidesCount,
  prefill,
  onPrefillConsumed,
  onViewAvailableRides,
  onSuccess,
  onCancel,
}) => {
  const [mainPickupLocation, setMainPickupLocation] = useState('');
  const [finalDropLocation, setFinalDropLocation] = useState('');
  const [travelDate, setTravelDate] = useState(getTodayLocalDate);
  const [reportingTime, setReportingTime] = useState(getCurrentLocalTime);
  const [vehicleType, setVehicleType] = useState<VehicleType>('Sedan');
  const [shiftType, setShiftType] = useState<TripShiftType>('Login');
  const [shiftTime, setShiftTime] = useState(getCurrentLocalTime);

  const [passengers, setPassengers] = useState<FormPassengerRow[]>([emptyPassenger()]);
  const [passengerCountInput, setPassengerCountInput] = useState('1');

  const [paymentType, setPaymentType] = useState<PaymentType>('Spot payment');
  const [expectedPaymentAmount, setExpectedPaymentAmount] = useState('2500');
  const [escortRequired, setEscortRequired] = useState(false);
  const [escortAmount, setEscortAmount] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentResponsibility, setPaymentResponsibility] = useState(
    currentUser.agencyName || currentUser.fullName
  );

  const [consentConfirmed, setConsentConfirmed] = useState(true);
  const [paymentAgreementConfirmed, setPaymentAgreementConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [aiPrefillBanner, setAiPrefillBanner] = useState(false);
  const reportingTimeRef = useRef<HTMLInputElement | null>(null);
  const shiftTimeRef = useRef<HTMLInputElement | null>(null);
  const appliedPrefillNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!prefill) return;
    if (typeof prefill.nonce === 'number' && appliedPrefillNonceRef.current === prefill.nonce) {
      return;
    }
    if (typeof prefill.nonce === 'number') {
      appliedPrefillNonceRef.current = prefill.nonce;
    }
    const nextShift: TripShiftType = prefill.shiftType || 'Login';
    const nextPickup = prefill.mainPickupLocation ?? '';
    const nextDrop = prefill.finalDropLocation ?? '';
    if (prefill.shiftType) setShiftType(prefill.shiftType);
    if (prefill.mainPickupLocation) setMainPickupLocation(prefill.mainPickupLocation);
    if (prefill.finalDropLocation) setFinalDropLocation(prefill.finalDropLocation);
    if (prefill.travelDate) setTravelDate(prefill.travelDate);
    if (prefill.reportingTime) setReportingTime(prefill.reportingTime);
    if (prefill.shiftTime) setShiftTime(prefill.shiftTime);
    else if (prefill.reportingTime) setShiftTime(prefill.reportingTime);
    if (prefill.vehicleType) setVehicleType(prefill.vehicleType);
    if (prefill.paymentType) setPaymentType(prefill.paymentType);
    if (typeof prefill.expectedPaymentAmount === 'number' && prefill.expectedPaymentAmount >= 0) {
      setExpectedPaymentAmount(String(prefill.expectedPaymentAmount));
    }
    if (typeof prefill.escortRequired === 'boolean') {
      setEscortRequired(prefill.escortRequired);
      if (prefill.escortRequired && prefill.escortAmount && prefill.escortAmount > 0) {
        setEscortAmount(String(prefill.escortAmount));
      } else if (!prefill.escortRequired) {
        setEscortAmount('');
      }
    }
    const parsedEmployees = Array.isArray(prefill.employees) ? prefill.employees : [];
    const nextCount =
      parsedEmployees.length > 0
        ? Math.min(200, Math.max(parsedEmployees.length, prefill.passengerCount || 0))
        : typeof prefill.passengerCount === 'number' && prefill.passengerCount >= 1
        ? Math.min(200, Math.round(prefill.passengerCount))
        : 1;
    setPassengerCountInput(String(nextCount));
    setPassengers(
      Array.from({ length: nextCount }, (_, idx) => {
        const emp = parsedEmployees[idx];
        if (!emp) {
          return emptyPassenger(
            nextShift === 'Login' ? nextPickup : '',
            nextShift === 'Logout' ? nextDrop : ''
          );
        }
        const explicitLoc = emp.location?.trim() || '';
        const resolvedLoc =
          explicitLoc || (nextShift === 'Logout' ? nextDrop : nextPickup);
        return {
          name: emp.name.trim(),
          mobile: emp.mobile.trim(),
          pickupLocation: nextShift === 'Login' ? resolvedLoc : '',
          dropLocation: nextShift === 'Logout' ? resolvedLoc : '',
          pickupLandmark: '',
          instructions: '',
          locationTouched: Boolean(explicitLoc),
        };
      })
    );
    setAiPrefillBanner(true);
    setErrorMsg('');
    onPrefillConsumed?.();
  }, [prefill, onPrefillConsumed]);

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
          ...Array.from({ length: clamped - prev.length }, () =>
            emptyPassenger(
              shiftType === 'Login' ? mainPickupLocation : '',
              shiftType === 'Logout' ? finalDropLocation : ''
            )
          ),
        ];
      }
      return prev.slice(0, clamped);
    });
  };

  const addPassenger = () => {
    setPassengers((prev) => {
      if (prev.length >= 200) return prev;
      const next = [
        ...prev,
        emptyPassenger(
          shiftType === 'Login' ? mainPickupLocation : '',
          shiftType === 'Logout' ? finalDropLocation : ''
        ),
      ];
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
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              [field]: val,
              ...(field === 'pickupLocation' || field === 'dropLocation'
                ? { locationTouched: true }
                : {}),
            }
          : item
      )
    );
  };

  const handleShiftTypeChange = (nextType: TripShiftType) => {
    setShiftType(nextType);
    setPassengers((prev) =>
      prev.map((item) => ({
        ...item,
        locationTouched: false,
        pickupLocation: mainPickupLocation,
        dropLocation: finalDropLocation,
      }))
    );
  };

  const handleMainPickupChange = (nextPickup: string) => {
    setMainPickupLocation(nextPickup);
    if (shiftType === 'Login') {
      setPassengers((prev) =>
        prev.map((item) =>
          item.locationTouched ? item : { ...item, pickupLocation: nextPickup }
        )
      );
    }
  };

  const handleFinalDropChange = (nextDrop: string) => {
    setFinalDropLocation(nextDrop);
    if (shiftType === 'Logout') {
      setPassengers((prev) =>
        prev.map((item) =>
          item.locationTouched ? item : { ...item, dropLocation: nextDrop }
        )
      );
    }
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
          `Employee ${i + 1} requires a valid name and mobile number (7+ digits).`
        );
        return;
      }
      if (shiftType === 'Login' && p.pickupLocation.trim().length === 1) {
        setErrorMsg(
          `Employee ${i + 1} pickup location must be at least 2 characters or left blank.`
        );
        return;
      }
      if (shiftType === 'Logout' && p.dropLocation.trim().length === 1) {
        setErrorMsg(
          `Employee ${i + 1} drop location must be at least 2 characters or left blank.`
        );
        return;
      }
    }

    const totalPax = Number(passengerCountInput);
    if (!Number.isFinite(totalPax) || totalPax < 1 || totalPax > 200) {
      setErrorMsg('Please enter a valid total employee count between 1 and 200.');
      return;
    }

    const amount = Number(expectedPaymentAmount);
    if (Number.isNaN(amount) || amount < 0) {
      setErrorMsg('Please enter a valid expected payment amount.');
      return;
    }

    const parsedEscortAmount = escortRequired ? Number(escortAmount) : 0;
    if (escortRequired && (Number.isNaN(parsedEscortAmount) || parsedEscortAmount <= 0)) {
      setErrorMsg('Please enter a valid Escort Amount (₹) greater than 0.');
      return;
    }

    if (!consentConfirmed) {
      setErrorMsg(
        'Please confirm authorization to share employee coordination details with verified providers.'
      );
      return;
    }

    if (!paymentAgreementConfirmed) {
      setErrorMsg('Please agree to the payment responsibility terms before posting the ride');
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

      const escortMeta =
        escortRequired && parsedEscortAmount > 0
          ? ` · Escort Required: true · Escort Amount: ${Math.round(parsedEscortAmount)}`
          : '';

      let latestPushResult: PushSendResult | undefined;
      const created = await createRideRequirement({
        poster: currentUser,
        startingCity: resolvedStartingCity,
        destinationCity: resolvedDestinationCity,
        mainPickupLocation,
        finalDropLocation,
        travelDate,
        reportingTime,
        passengerCount: Math.round(totalPax),
        vehiclesRequired: 1,
        vehicleType,
        specialInstructions: `Shift Type: ${shiftType} · Shift Time: ${shiftTime}${escortMeta}`,
        paymentType: resolvedPaymentType,
        expectedPaymentAmount: amount,
        paymentNotes: resolvedPaymentNotes,
        paymentResponsibility,
        consentConfirmed,
        passengers: passengers.map((p) =>
          shiftType === 'Logout'
            ? {
                name: p.name,
                mobile: p.mobile,
                pickupLandmark: p.pickupLandmark,
                instructions: p.instructions,
                pickupLocation: mainPickupLocation.trim(),
                dropLocation: p.dropLocation.trim() || finalDropLocation.trim(),
              }
            : {
                name: p.name,
                mobile: p.mobile,
                pickupLandmark: p.pickupLandmark,
                instructions: p.instructions,
                pickupLocation: p.pickupLocation.trim() || mainPickupLocation.trim(),
                dropLocation: finalDropLocation.trim(),
              }
        ),
        onPushResult: (res) => {
          latestPushResult = res;
        },
      });
      onSuccess(created, latestPushResult);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish ride requirement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#0A192F] mb-0.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">
            Post a Ride
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {onViewAvailableRides && (
            <button
              type="button"
              onClick={onViewAvailableRides}
              className="min-h-[34px] px-3 py-1.5 text-xs font-semibold text-[#0A192F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              Available Rides{typeof openRidesCount === 'number' ? ` (${openRidesCount})` : ''}
            </button>
          )}
        </div>
      </div>

      {aiPrefillBanner && (
        <div className="px-3 py-2 text-xs font-semibold text-sky-900 bg-sky-50 border border-sky-200 rounded-xl flex items-center justify-between gap-2">
          <span>✨ AI pre-filled ride details below — please review before publishing.</span>
          <button
            type="button"
            onClick={() => setAiPrefillBanner(false)}
            className="text-[#0284C7] hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="px-3 py-2 text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        {/* 01. GENERAL INFORMATION */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="surface-card rounded-xl overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#0A192F]/[0.03] via-sky-50/40 to-transparent border-b border-slate-100 flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[#0A192F] text-sky-300 flex items-center justify-center shrink-0">
              <MapPin className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-bold text-[#0F172A]">01. General Information</h2>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Trip Type *
              </label>
              <div className="grid grid-cols-2 gap-2">
                {SHIFT_OPTIONS.map((opt) => {
                  const active = shiftType === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleShiftTypeChange(opt)}
                      className={`relative z-10 min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg border text-center transition-colors ${
                        active
                          ? 'text-white border-[#0A192F]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="shiftTypeActive"
                          transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                          className="absolute inset-0 bg-[#0A192F] rounded-lg -z-10"
                        />
                      )}
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {shiftType === 'Logout'
                    ? 'Main Pickup (Common Pickup) *'
                    : 'Main Pickup Location *'}
                </label>
                <input
                  type="text"
                  required
                  value={mainPickupLocation}
                  onChange={(e) => handleMainPickupChange(e.target.value)}
                  placeholder="e.g., Ameerpet Metro Hub"
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {shiftType === 'Login'
                    ? 'Main Destination (Common Drop) *'
                    : 'Main Destination *'}
                </label>
                <input
                  type="text"
                  required
                  value={finalDropLocation}
                  onChange={(e) => handleFinalDropChange(e.target.value)}
                  placeholder="e.g., RGIA Airport Terminal"
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Travel Date *
                </label>
                <input
                  type="date"
                  required
                  value={travelDate}
                  onChange={(e) => setTravelDate(e.target.value)}
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Reporting Time *
                </label>
                <div className="relative">
                  <input
                    ref={reportingTimeRef}
                    type="time"
                    required
                    value={reportingTime}
                    onChange={(e) => setReportingTime(e.target.value)}
                    className="w-full min-h-[36px] pl-2.5 pr-8 py-1.5 text-xs sm:text-sm input-field [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:pointer-events-none"
                  />
                  <button
                    type="button"
                    onClick={() => openTimePicker(reportingTimeRef.current)}
                    aria-label="Select reporting time"
                    title="Select reporting time"
                    className="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-[#0284C7] hover:bg-sky-50"
                  >
                    <Clock className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {shiftType === 'Logout' ? 'Logout Time *' : 'Login Time *'}
                </label>
                <div className="relative">
                  <input
                    ref={shiftTimeRef}
                    type="time"
                    required
                    value={shiftTime}
                    onChange={(e) => setShiftTime(e.target.value)}
                    className="w-full min-h-[36px] pl-2.5 pr-8 py-1.5 text-xs sm:text-sm input-field [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:pointer-events-none"
                  />
                  <button
                    type="button"
                    onClick={() => openTimePicker(shiftTimeRef.current)}
                    aria-label={shiftType === 'Logout' ? 'Select logout time' : 'Select login time'}
                    title={shiftType === 'Logout' ? 'Select logout time' : 'Select login time'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-[#0284C7] hover:bg-sky-50"
                  >
                    <Clock className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Car Type *
                </label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="w-full min-h-[36px] px-2 py-1.5 text-xs sm:text-sm input-field bg-white"
                >
                  {VEHICLE_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {vt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Employees *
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
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm font-mono-num font-semibold text-[#0A192F] input-field"
                />
              </div>
            </div>

            {/* Escort Required Toggle + Conditional Amount */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#0F172A]">👮 Escort Required</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={escortRequired}
                  aria-label="Escort Required"
                  onClick={() => {
                    setEscortRequired((prev) => {
                      const next = !prev;
                      if (!next) setEscortAmount('');
                      return next;
                    });
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
                    escortRequired ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${
                      escortRequired ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {escortRequired && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Escort Amount (₹) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={escortAmount}
                    onChange={(e) => setEscortAmount(e.target.value)}
                    placeholder="500"
                    className="w-full sm:max-w-[220px] min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm font-mono-num input-field"
                  />
                </div>
              )}
            </div>
          </div>
        </motion.section>

        {/* 02. EMPLOYEE DETAILS */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, delay: 0.02 }}
          className="surface-card rounded-xl overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#0A192F]/[0.03] via-sky-50/40 to-transparent border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                <Users className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-sm font-bold text-[#0F172A]">
                02. Employee Details ({passengers.length})
              </h2>
            </div>
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={addPassenger}
              className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#0A192F] rounded-lg hover:bg-[#132C52] shadow-xs whitespace-nowrap"
            >
              + Add Employee
            </motion.button>
          </div>

          <div className="p-3.5 space-y-2.5">
            <AnimatePresence initial={false}>
              {passengers.map((p, idx) => (
                <motion.div
                  key={idx}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.15 }}
                  className="bg-slate-50/75 border border-slate-200/80 rounded-lg p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0A192F]">
                      Employee #{idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePassenger(idx, -1)}
                        title="Move earlier"
                        className="p-1 text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === passengers.length - 1}
                        onClick={() => movePassenger(idx, 1)}
                        title="Move later"
                        className="p-1 text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      {passengers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removePassenger(idx)}
                          title="Remove employee"
                          className="p-1 text-red-600 bg-white border border-slate-200 rounded hover:bg-red-50"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        Employee Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={p.name}
                        onChange={(e) => updatePassenger(idx, 'name', e.target.value)}
                        placeholder="Ramesh Kumar"
                        className="w-full min-h-[34px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        Employee Phone *
                      </label>
                      <input
                        type="tel"
                        required
                        value={p.mobile}
                        onChange={(e) => updatePassenger(idx, 'mobile', e.target.value)}
                        placeholder="9848011101"
                        className="w-full min-h-[34px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        {shiftType === 'Logout'
                          ? 'Employee Drop Location'
                          : 'Employee Pickup Location'}
                      </label>
                      <input
                        type="text"
                        value={shiftType === 'Logout' ? p.dropLocation : p.pickupLocation}
                        onChange={(e) =>
                          updatePassenger(
                            idx,
                            shiftType === 'Logout' ? 'dropLocation' : 'pickupLocation',
                            e.target.value
                          )
                        }
                        placeholder={
                          shiftType === 'Logout'
                            ? finalDropLocation.trim() || 'Defaults to Main Drop'
                            : mainPickupLocation.trim() || 'Defaults to Main Pickup'
                        }
                        className="w-full min-h-[34px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        Landmark
                      </label>
                      <input
                        type="text"
                        value={p.pickupLandmark || ''}
                        onChange={(e) => updatePassenger(idx, 'pickupLandmark', e.target.value)}
                        placeholder="Opposite Metro"
                        className="w-full min-h-[34px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                      />
                    </div>
                    <div className="col-span-2 lg:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        Notes (Optional)
                      </label>
                      <input
                        type="text"
                        value={p.instructions || ''}
                        onChange={(e) => updatePassenger(idx, 'instructions', e.target.value)}
                        placeholder="Call 10 mins prior"
                        className="w-full min-h-[34px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                      />
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </motion.section>

        {/* 03. PAYMENT DETAILS */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, delay: 0.04 }}
          className="surface-card rounded-xl overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-emerald-50/70 via-teal-50/35 to-transparent border-b border-slate-100 flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <IndianRupee className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-bold text-[#0F172A]">03. Payment Details</h2>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_OPTIONS.map((opt) => {
                const active = paymentType === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setPaymentType(opt)}
                    className={`relative z-10 min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg border text-center transition-colors ${
                      active
                        ? 'text-white border-[#0A192F]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="paymentTypeActive"
                        transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                        className="absolute inset-0 bg-[#0A192F] rounded-lg -z-10"
                      />
                    )}
                    {opt}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Amount (INR) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={expectedPaymentAmount}
                  onChange={(e) => setExpectedPaymentAmount(e.target.value)}
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm font-mono-num input-field"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Responsibility
                </label>
                <input
                  type="text"
                  value={paymentResponsibility}
                  onChange={(e) => setPaymentResponsibility(e.target.value)}
                  placeholder="Company / Supervisor"
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Toll/parking extra"
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm input-field"
                />
              </div>
            </div>
          </div>
        </motion.section>

        {/* 04. FINAL REVIEW */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, delay: 0.06 }}
          className="surface-card rounded-xl overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#0A192F]/[0.03] via-sky-50/35 to-transparent border-b border-slate-100 flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[#0A192F] text-sky-300 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-bold text-[#0F172A]">04. Review &amp; Publish</h2>
          </div>

          <div className="p-3.5 space-y-2.5">
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs pb-2.5 border-b border-slate-100">
              <div>
                <dt className="text-[10px] font-medium text-slate-500">Route</dt>
                <dd className="font-bold text-[#0F172A] mt-0.5 truncate">
                  {mainPickupLocation || '—'} → {finalDropLocation || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-medium text-slate-500">Schedule</dt>
                <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5">
                  {travelDate || '—'} · {reportingTime || '—'}
                </dd>
                <dd className="text-[11px] text-slate-600">
                  {shiftType}: {shiftTime || '—'} · {vehicleType}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-medium text-slate-500">Employees</dt>
                <dd className="font-semibold font-mono-num text-[#0F172A] mt-0.5">
                  {resolvedPassengerCount}{' '}
                  {resolvedPassengerCount === 1 ? 'Employee' : 'Employees'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-medium text-emerald-800">Payout</dt>
                <dd className="font-bold font-mono-num text-emerald-700 mt-0.5">
                  {escortRequired && Number(escortAmount) > 0 ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#15803D] font-bold">
                      ₹{Number(expectedPaymentAmount || 0)} + ₹{Math.round(Number(escortAmount))}
                    </span>
                  ) : (
                    <>₹{Number(expectedPaymentAmount || 0).toLocaleString()}</>
                  )}{' '}
                  ({paymentType})
                </dd>
                {escortRequired && Number(escortAmount) > 0 && (
                  <dd className="mt-1">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold">
                      👮 Escort Included (+ ₹{Math.round(Number(escortAmount))})
                    </span>
                  </dd>
                )}
              </div>
            </dl>

            <label className="flex items-start gap-2.5 p-2.5 bg-sky-50/60 border border-sky-200/80 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={consentConfirmed}
                onChange={(e) => setConsentConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0A192F] focus:ring-[#0284C7]"
              />
              <span className="text-xs text-slate-700 leading-snug">
                I confirm authorization on behalf of{' '}
                <strong>{currentUser.agencyName || currentUser.fullName}</strong> to share
                employee coordination details with verified fleet partners.
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-2.5 bg-amber-50/70 border border-amber-200/90 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                required
                checked={paymentAgreementConfirmed}
                onChange={(e) => {
                  setPaymentAgreementConfirmed(e.target.checked);
                  if (
                    e.target.checked &&
                    errorMsg ===
                      'Please agree to the payment responsibility terms before posting the ride'
                  ) {
                    setErrorMsg('');
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0A192F] focus:ring-[#0284C7]"
              />
              <span className="text-xs font-medium text-[#0F172A] leading-snug">
                I agree that I take full responsibility for all payment-related matters and issues
                for this ride.
              </span>
            </label>

            {errorMsg && (
              <div className="p-2.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[38px] px-4 py-1.5 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <motion.button
                whileHover={paymentAgreementConfirmed && !submitting ? { y: -1 } : undefined}
                whileTap={paymentAgreementConfirmed && !submitting ? { scale: 0.985 } : undefined}
                type="submit"
                disabled={submitting || !paymentAgreementConfirmed}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-5 py-1.5 text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-lg hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed shadow-md shadow-sky-950/15 whitespace-nowrap"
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
