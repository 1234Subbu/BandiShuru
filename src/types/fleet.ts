export type UserRole = 'supervisor' | 'driver' | 'admin';
export type VerificationStatus = 'pending' | 'verified' | 'rejected' | 'suspended';

export type VehicleType =
  | 'Hatchback'
  | 'Sedan'
  | 'SUV'
  | 'MUV'
  | 'Tempo Traveller'
  | 'Bus'
  | 'Other';

export const VEHICLE_TYPES: VehicleType[] = [
  'Hatchback',
  'Sedan',
  'SUV',
  'MUV',
  'Tempo Traveller',
  'Bus',
  'Other',
];

export type VehicleAvailabilityStatus =
  | 'Available'
  | 'On Trip'
  | 'Unavailable'
  | 'Under Maintenance';

export type PaymentType = 'Spot payment' | 'Later payment' | 'Online payment' | 'Negotiable';
export type TripShiftType = 'Login' | 'Logout';

/** Extracts the Login/Logout shift type stored inside ride specialInstructions. */
export function extractTripShiftType(specialInstructions?: string): TripShiftType | null {
  if (!specialInstructions) return null;
  const match = specialInstructions.match(/\bShift Type:\s*(Login|Logout)\b/i);
  if (!match) return null;
  return match[1].toLowerCase() === 'logout' ? 'Logout' : 'Login';
}

/** Extracts the Login/Logout shift time stored inside ride specialInstructions. */
export function extractTripShiftTime(
  specialInstructions?: string,
  fallbackTime?: string
): string | null {
  if (specialInstructions) {
    const match = specialInstructions.match(/\bShift Time:\s*([0-9]{1,2}:[0-9]{2}(?:\s*[AP]M)?)/i);
    if (match?.[1]) return match[1].trim();
  }
  return fallbackTime?.trim() || null;
}

/** Resolves the user-facing payment type label, handling Later payment metadata. */
export function formatPaymentTypeLabel(paymentType: PaymentType, notes?: string): string {
  if (paymentType === 'Later payment') return 'Later payment';
  if (notes && /\bPayment Mode:\s*Later payment\b/i.test(notes)) return 'Later payment';
  return paymentType;
}

/** Extracts Escort requirement and amount encoded in ride coordination/payment notes. */
export function extractEscortInfo(
  specialInstructions?: string,
  paymentNotes?: string
): { escortRequired: boolean; escortAmount: number } {
  const combined = `${specialInstructions || ''} ${paymentNotes || ''}`;
  const reqMatch = combined.match(/\bEscort Required:\s*(true|yes)\b/i);
  const amtMatch = combined.match(/\bEscort Amount:\s*([0-9]+(?:\.[0-9]+)?)\b/i);
  const escortAmount = amtMatch ? Number(amtMatch[1]) : 0;
  const escortRequired = Boolean(reqMatch) && Number.isFinite(escortAmount) && escortAmount > 0;
  return {
    escortRequired,
    escortAmount: escortRequired ? escortAmount : 0,
  };
}

/** Formats internal TripStatus / milestone strings with corporate Employee terminology. */
export function formatTripStatusLabel(status: string): string {
  return status
    .replace(/\bPassengers Picked Up\b/gi, 'Employees Picked Up')
    .replace(/\bPassenger Picked\b/gi, 'Employee Picked')
    .replace(/\bPassenger Dropped\b/gi, 'Employee Dropped')
    .replace(/\bPassenger\b/g, 'Employee')
    .replace(/\bpassenger\b/g, 'employee')
    .replace(/\bPassengers\b/g, 'Employees')
    .replace(/\bpassengers\b/g, 'employees');
}

/** Removes internal metadata tags from user-visible coordination/payment notes. */
export function stripInternalMeta(text?: string): string {
  if (!text) return '';
  return text
    .replace(/\bShift Type:\s*(Login|Logout)\b\s*·?\s*/gi, '')
    .replace(/\bShift Time:\s*[0-9]{1,2}:[0-9]{2}(?:\s*[AP]M)?\s*·?\s*/gi, '')
    .replace(/\bPayment Mode:\s*Later payment\b\s*·?\s*/gi, '')
    .replace(/\bEscort Required:\s*(?:true|false|yes|no)\b\s*·?\s*/gi, '')
    .replace(/\bEscort Amount:\s*[0-9]+(?:\.[0-9]+)?\s*·?\s*/gi, '')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .trim();
}

/** Parses a date (YYYY-MM-DD) and time (24h "HH:mm" or 12h "h:mm AM/PM") into a local timestamp. */
export function parseTimeOnDateToMs(dateStr?: string, timeStr?: string | null): number | null {
  if (!dateStr || !timeStr) return null;
  const dm = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm) return null;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);

  const clean = timeStr.trim();
  const tm12 = clean.match(/^(\d{1,2}):(\d{2})\s*([AP]M)$/i);
  const tm24 = clean.match(/^(\d{1,2}):(\d{2})$/);
  let hour = -1;
  let minute = -1;
  if (tm12) {
    hour = Number(tm12[1]);
    minute = Number(tm12[2]);
    const isPm = tm12[3].toUpperCase() === 'PM';
    if (hour === 12) hour = isPm ? 12 : 0;
    else if (isPm) hour += 12;
  } else if (tm24) {
    hour = Number(tm24[1]);
    minute = Number(tm24[2]);
  } else {
    return null;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

export function formatCutoffTimeLabel(timeStr?: string | null): string {
  if (!timeStr) return '';
  const clean = timeStr.trim();
  const tm24 = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!tm24) return clean;
  const h = Number(tm24[1]);
  const m = tm24[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${m} ${suffix}`;
}

export function isRideUnassignedOpen(ride: RideRequirement): boolean {
  return (
    ['open', 'Pending', 'offers_received'].includes(ride.status) &&
    !ride.assignedProviderUid &&
    !ride.acceptedOfferId
  );
}

/**
 * Returns the earliest scheduled cutoff timestamp between Shift/Login Time and Reporting Time
 * on the ride's travelDate (in local / Asia/Kolkata time).
 */
export function getRideExpirationCutoff(ride: RideRequirement): {
  cutoffMs: number | null;
  earliestTimeLabel: string | null;
  source: 'login' | 'reporting' | null;
} {
  const shiftTime = extractTripShiftTime(ride.specialInstructions, ride.expectedArrivalTime);
  const loginMs = parseTimeOnDateToMs(ride.travelDate, shiftTime);
  const reportingMs = parseTimeOnDateToMs(ride.travelDate, ride.reportingTime);

  if (loginMs !== null && reportingMs !== null) {
    if (loginMs <= reportingMs) {
      return {
        cutoffMs: loginMs,
        earliestTimeLabel: formatCutoffTimeLabel(shiftTime),
        source: 'login',
      };
    }
    return {
      cutoffMs: reportingMs,
      earliestTimeLabel: formatCutoffTimeLabel(ride.reportingTime),
      source: 'reporting',
    };
  }
  if (loginMs !== null) {
    return {
      cutoffMs: loginMs,
      earliestTimeLabel: formatCutoffTimeLabel(shiftTime),
      source: 'login',
    };
  }
  if (reportingMs !== null) {
    return {
      cutoffMs: reportingMs,
      earliestTimeLabel: formatCutoffTimeLabel(ride.reportingTime),
      source: 'reporting',
    };
  }
  return { cutoffMs: null, earliestTimeLabel: null, source: null };
}

export function isRideExpiredByTime(ride: RideRequirement, nowMs = Date.now()): boolean {
  if (ride.status === 'expired') return true;
  if (!isRideUnassignedOpen(ride)) return false;
  const { cutoffMs } = getRideExpirationCutoff(ride);
  return cutoffMs !== null && nowMs >= cutoffMs;
}

/**
 * Dynamic employee-based ride progress percentage shared across Supervisor Dashboard
 * Active Rides cards and Track Ride / Active Ride modals:
 * - Cancelled: 0%
 * - Trip Completed / completed: 100%
 * - Before Start (Pending): 0% (5% when Driver Assigned / Accepted / Trip Confirmed)
 * - In Progress with 0 employees picked yet: strictly 10%
 * - 1 Employee picked (1/1): 60%
 * - 2+ Employees picked: Math.round(10 + (completed / total) * 85) capped at 95%
 */
export function calculateDynamicRideProgress(input: {
  tripStatus?: string;
  history?: TripStatusHistoryEntry[];
  totalEmployees?: number;
  completedEmployees?: number;
}): number {
  const status = String(input.tripStatus || '');
  const history = input.history || [];

  if (status === 'Cancelled' || status === 'cancelled') return 0;
  if (status === 'Trip Completed' || status === 'completed') return 100;

  let completed = typeof input.completedEmployees === 'number' ? input.completedEmployees : 0;
  if (typeof input.completedEmployees !== 'number') {
    const pickedKeys = new Set<string>();
    for (const entry of history) {
      if (
        (entry.status === 'Employee Picked' || entry.status === 'Passenger Picked') &&
        entry.note
      ) {
        const paxTag = entry.note.match(/\[pax:(.+?)\]/);
        const seqMatch = entry.note.match(/(?:Employee|Passenger)\s*#(\d+)/i);
        if (paxTag?.[1]) pickedKeys.add(paxTag[1]);
        else if (seqMatch?.[1]) pickedKeys.add(`seq:${seqMatch[1]}`);
        else pickedKeys.add(entry.note);
      }
    }
    completed = pickedKeys.size;
  }

  const total = Math.max(0, Number(input.totalEmployees) || 0);
  const started =
    status === 'Trip Started' ||
    status === 'Passengers Picked Up' ||
    status === 'in_progress' ||
    completed > 0 ||
    history.some(
      (h) =>
        h.status === 'Trip Started' ||
        h.status === 'Passengers Picked Up' ||
        h.status === 'Employee Picked' ||
        h.status === 'Passenger Picked'
    );

  if (!started) {
    if (
      status === 'Driver Assigned' ||
      status === 'Vehicle Assigned' ||
      status === 'Trip Confirmed' ||
      status === 'Driver Reached Pickup' ||
      status === 'assigned' ||
      status === 'accepted' ||
      status === 'approved'
    ) {
      return 5;
    }
    return 0;
  }

  if (completed <= 0 || total <= 0) {
    return 10;
  }

  const clampedCompleted = Math.min(completed, total);
  if (total === 1) {
    return clampedCompleted >= 1 ? 60 : 10;
  }

  return Math.min(95, Math.round(10 + (clampedCompleted / total) * 85));
}
export type PaymentStatus = 'Pending' | 'Partially Paid' | 'Paid' | 'Disputed';

export type RideRequirementStatus =
  | 'open'
  | 'Pending'
  | 'offers_received'
  | 'assigned'
  | 'accepted'
  | 'approved'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type OfferStatus = 'Pending' | 'Accepted' | 'Rejected' | 'Withdrawn';

export type TripStatus =
  | 'Requirement Posted'
  | 'Waiting for Vehicle'
  | 'Offers Received'
  | 'Vehicle Assigned'
  | 'Driver Assigned'
  | 'Trip Confirmed'
  | 'Driver Reached Pickup'
  | 'Passengers Picked Up'
  | 'Trip Started'
  | 'Trip Completed'
  | 'Cancelled';

export const TRIP_STATUS_FLOW: TripStatus[] = [
  'Requirement Posted',
  'Waiting for Vehicle',
  'Offers Received',
  'Vehicle Assigned',
  'Driver Assigned',
  'Trip Confirmed',
  'Driver Reached Pickup',
  'Passengers Picked Up',
  'Trip Started',
  'Trip Completed',
];

export interface AppUser {
  uid: string;
  fullName: string;
  mobile: string;
  email: string;
  role: UserRole;
  verificationStatus: VerificationStatus;
  agencyId?: string;
  agencyName?: string;
  city?: string;
  state?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Agency {
  id: string;
  name: string;
  address?: string;
  city: string;
  state: string;
  registrationNumber?: string;
  ownerUid: string;
  verificationStatus: VerificationStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AgencyMember {
  id?: string;
  agencyId: string;
  userUid: string;
  roleTitle: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
}

export interface DriverProfile {
  uid: string;
  fullName: string;
  mobile: string;
  email?: string;
  residentialCity: string;
  licenceNumber?: string;
  experienceYears: number;
  licenceDocumentRef?: string;
  verificationStatus: VerificationStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Vehicle {
  id: string;
  ownerUid: string;
  registrationNumber: string;
  model: string;
  vehicleType: VehicleType;
  seatingCapacity: number;
  availabilityStatus: VehicleAvailabilityStatus;
  rcNumber?: string;
  insuranceInfo?: string;
  permitInfo?: string;
  photoUrl?: string;
  verificationStatus: 'pending' | 'verified' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VehicleDocument {
  id?: string;
  vehicleId: string;
  ownerUid: string;
  docType: 'RC' | 'Insurance' | 'Permit' | 'Fitness' | 'Licence';
  docNumber: string;
  expiryDate?: string;
  notes?: string;
  createdAt?: unknown;
}

export interface RideRequirement {
  id: string;
  rideCode: string;
  posterUid: string;
  agencyId?: string;
  agencyName: string;
  supervisorName: string;
  supervisorMobile: string;
  startingCity: string;
  destinationCity: string;
  mainPickupLocation: string;
  finalDropLocation: string;
  travelDate: string;
  reportingTime: string;
  expectedArrivalTime?: string;
  passengerCount: number;
  vehiclesRequired: number;
  vehicleType: VehicleType;
  luggageRequirements?: string;
  specialInstructions?: string;
  paymentType: PaymentType;
  expectedPaymentAmount: number;
  paymentNotes?: string;
  paymentResponsibility?: string;
  consentConfirmed: boolean;
  status: RideRequirementStatus;
  acceptedOfferId?: string;
  assignedProviderUid?: string;
  driver_id?: string;
  driverName?: string;
  driverPhone?: string;
  acceptedAt?: unknown;
  expiredNotified?: boolean;
  expiredAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PassengerRecord {
  id?: string;
  rideId: string;
  posterUid: string;
  sequenceOrder: number;
  name: string;
  mobile: string;
  pickupLocation: string;
  dropLocation: string;
  pickupLandmark?: string;
  instructions?: string;
  createdAt?: unknown;
}

export interface PickupStop {
  id?: string;
  rideId: string;
  posterUid: string;
  passengerName?: string;
  locationName: string;
  landmark?: string;
  stopOrder: number;
  stopType: 'origin' | 'pickup' | 'destination';
  createdAt?: unknown;
}

export interface VehicleOffer {
  id: string;
  rideId: string;
  rideCode: string;
  posterUid: string;
  providerUid: string;
  providerName: string;
  accountType: 'Agency' | 'Independent Driver';
  vehicleId?: string;
  vehicleType: string;
  registrationNumber: string;
  vehicleModel: string;
  driverName: string;
  driverContact: string;
  availableSeats: number;
  expectedAmount: number;
  availabilityConfirmed: boolean;
  notes?: string;
  status: OfferStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RideAssignment {
  id: string;
  rideId: string;
  offerId: string;
  posterUid: string;
  providerUid: string;
  vehicleRegistration: string;
  driverName: string;
  driverContact: string;
  agreedAmount: number;
  createdAt?: unknown;
}

export interface TripRecord {
  id: string;
  rideId: string;
  rideCode: string;
  assignmentId: string;
  posterUid: string;
  providerUid: string;
  agencyName?: string;
  providerName?: string;
  routeSummary: string;
  travelDate: string;
  reportingTime: string;
  vehicleRegistration?: string;
  driverName?: string;
  driverContact?: string;
  status: TripStatus;
  cancellationReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TripStatusHistoryEntry {
  id?: string;
  tripId: string;
  status: string;
  note?: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  rideId: string;
  rideCode: string;
  tripId?: string;
  posterUid: string;
  providerUid: string;
  requestingAgency: string;
  providingEntity: string;
  agreedAmount: number;
  paymentType: PaymentType;
  dueDate?: string;
  status: PaymentStatus;
  settlementDate?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id?: string;
  recipientUid: string;
  title: string;
  message: string;
  category: string;
  relatedRideId?: string;
  read: boolean;
  createdAt?: unknown;
}

export interface ReferralRecord {
  id: string;
  referrerUid: string;
  referrerName?: string;
  referredUid: string;
  referredName: string;
  referredRole: string;
  referredPhoneMasked?: string;
  referralCode: string;
  completedRides: number;
  completedRidesCount?: number;
  credited: boolean;
  rewardCredited?: boolean;
  status: 'Pending' | 'Completed • Coins Credited';
  createdAt?: unknown;
}

/** Masks a phone number for privacy while keeping the last 4 digits visible. */
export function maskPhoneNumber(phone?: string): string {
  if (!phone) return '••••••';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '••••••';
  const last4 = digits.slice(-4);
  return `••••••${last4}`;
}

export interface CoinHistoryEntry {
  id: string;
  recipientUid: string;
  amount: number;
  kind: 'referrer_bonus' | 'welcome_bonus';
  title: string;
  description: string;
  relatedUserUid?: string;
  createdAt?: unknown;
}

/** Generates a deterministic, unique-feeling referral code (e.g., RAMESH482). */
export function generateReferralCode(user: { uid: string; fullName: string }): string {
  const letters = (user.fullName || 'USER')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 6) || 'USER';
  let hash = 0;
  for (let i = 0; i < user.uid.length; i++) {
    hash = (hash * 31 + user.uid.charCodeAt(i)) % 900;
  }
  const num = 100 + Math.abs(hash);
  return `${letters}${num}`;
}

export function encodeReferralMeta(data: {
  code: string;
  referrerUid: string;
  referrerName: string;
  referredUid: string;
  referredName: string;
  referredRole: string;
  referredPhoneMasked?: string;
  completedRides: number;
  credited: boolean;
}): string {
  const safe = (v: string) => v.replace(/[|\]]/g, '').trim();
  return `[ref:${safe(data.code)}|ru:${safe(data.referrerUid)}|rn:${safe(
    data.referrerName
  )}|du:${safe(data.referredUid)}|dn:${safe(data.referredName)}|dr:${safe(
    data.referredRole
  )}${data.referredPhoneMasked ? `|ph:${safe(data.referredPhoneMasked)}` : ''}|c:${
    data.completedRides
  }|cr:${data.credited ? 1 : 0}]`;
}

export function parseReferralRecordFromNotif(n: AppNotification): ReferralRecord | null {
  if (n.category !== 'referral_signup' && n.category !== 'referral_bound') return null;
  const m = n.message.match(/\[ref:([^\]]+)\]/);
  if (!m) return null;
  const parts: Record<string, string> = {};
  for (const pair of m[1].split('|')) {
    const idx = pair.indexOf(':');
    if (idx > 0) parts[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
  if (!parts.ru || !parts.du) return null;
  const completedRides = Math.max(0, Math.min(2, Number(parts.c) || 0));
  const credited = parts.cr === '1';
  return {
    id: n.id || n.relatedRideId || parts.du,
    referrerUid: parts.ru,
    referrerName: parts.rn || 'Referrer',
    referredUid: parts.du,
    referredName: parts.dn || 'User',
    referredRole: parts.dr || 'driver',
    referredPhoneMasked: parts.ph || undefined,
    referralCode: parts.ref || m[1].split('|')[0] || '',
    completedRides,
    completedRidesCount: completedRides,
    credited,
    rewardCredited: credited,
    status: credited ? 'Completed • Coins Credited' : 'Pending',
    createdAt: n.createdAt,
  };
}

export function encodeCoinMeta(data: {
  amount: number;
  kind: 'referrer_bonus' | 'welcome_bonus';
  relatedUserUid?: string;
}): string {
  return `[coin:${data.amount}|k:${data.kind}${
    data.relatedUserUid ? `|u:${data.relatedUserUid.replace(/[|\]]/g, '')}` : ''
  }]`;
}

export function parseCoinEntryFromNotif(n: AppNotification): CoinHistoryEntry | null {
  if (n.category !== 'coins_credit') return null;
  const m = n.message.match(/\[coin:([^\]]+)\]/);
  if (!m) return null;
  const segs = m[1].split('|');
  const amount = Number(segs[0]) || 0;
  let kind: 'referrer_bonus' | 'welcome_bonus' = 'referrer_bonus';
  let relatedUserUid: string | undefined;
  for (const s of segs.slice(1)) {
    if (s.startsWith('k:') && s.slice(2) === 'welcome_bonus') kind = 'welcome_bonus';
    if (s.startsWith('u:')) relatedUserUid = s.slice(2);
  }
  return {
    id: n.id || `${n.recipientUid}_${Math.random()}`,
    recipientUid: n.recipientUid,
    amount,
    kind,
    title: n.title,
    description: stripInternalNotifTags(n.message),
    relatedUserUid,
    createdAt: n.createdAt,
  };
}

export function stripInternalNotifTags(message?: string): string {
  if (!message) return '';
  return message
    .replace(/\s*\[ref:[^\]]+\]/g, '')
    .replace(/\s*\[coin:[^\]]+\]/g, '')
    .trim();
}

export interface ComplaintRecord {
  id?: string;
  reporterUid: string;
  reporterName: string;
  rideId?: string;
  category: string;
  description: string;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  adminNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserVerificationRequest {
  id?: string;
  uid: string;
  fullName: string;
  email: string;
  role: 'supervisor' | 'driver';
  summary?: string;
  status: VerificationStatus;
  reviewNotes?: string;
  submittedAt?: unknown;
  reviewedAt?: unknown;
}

export interface ActivityLogEntry {
  id?: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: string;
  createdAt?: unknown;
}
