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

/** Removes internal metadata tags from user-visible coordination/payment notes. */
export function stripInternalMeta(text?: string): string {
  if (!text) return '';
  return text
    .replace(/\bShift Type:\s*(Login|Logout)\b\s*·?\s*/gi, '')
    .replace(/\bShift Time:\s*[0-9]{1,2}:[0-9]{2}(?:\s*[AP]M)?\s*·?\s*/gi, '')
    .replace(/\bPayment Mode:\s*Later payment\b\s*·?\s*/gi, '')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .trim();
}
export type PaymentStatus = 'Pending' | 'Partially Paid' | 'Paid' | 'Disputed';

export type RideRequirementStatus =
  | 'open'
  | 'offers_received'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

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
