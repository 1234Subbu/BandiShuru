import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  runTransaction,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  encodeCoinMeta,
  encodeReferralMeta,
  extractEscortInfo,
  formatCutoffTimeLabel,
  generateReferralCode,
  getRideExpirationCutoff,
  isRideExpiredByTime,
  isRideUnassignedOpen,
  maskPhoneNumber,
  parseCoinEntryFromNotif,
  parseReferralRecordFromNotif,
  type ActivityLogEntry,
  type Agency,
  AppNotification,
  AppUser,
  type CoinHistoryEntry,
  ComplaintRecord,
  DriverProfile,
  PassengerRecord,
  PaymentRecord,
  PaymentStatus,
  PaymentType,
  PickupStop,
  type ReferralRecord,
  RideAssignment,
  RideRequirement,
  TripRecord,
  TripStatus,
  TripStatusHistoryEntry,
  UserVerificationRequest,
  Vehicle,
  VehicleDocument,
  VehicleOffer,
  VehicleType,
  VerificationStatus,
} from '../types/fleet';
import { DEFAULT_BRAND_CONFIG, type BrandConfig } from '../config/brand';
import { triggerBackgroundPush, type PushSendResult } from '../lib/webPush';

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function cleanObj<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== '') {
      out[k] = v;
    }
  }
  return out;
}

// ------------------------------------------------------------------
// Brand Configuration
// ------------------------------------------------------------------
export async function getBrandConfig(): Promise<BrandConfig> {
  try {
    const snap = await getDoc(doc(db, 'platform_config', 'brand'));
    if (snap.exists()) {
      const data = snap.data();
      const rawName = ((data.brandName as string) || '').trim();
      const rawEmail = ((data.supportEmail as string) || '').trim();
      return {
        brandName:
          !rawName ||
          rawName.toLowerCase() === 'fleetbridge' ||
          rawName.toLowerCase() === 'bandishuru'
            ? DEFAULT_BRAND_CONFIG.brandName
            : rawName,
        supportEmail:
          !rawEmail || rawEmail.toLowerCase() === 'dispatch@fleetbridge.example'
            ? DEFAULT_BRAND_CONFIG.supportEmail
            : rawEmail,
        supportPhone: (data.supportPhone as string) || DEFAULT_BRAND_CONFIG.supportPhone,
      };
    }
    return DEFAULT_BRAND_CONFIG;
  } catch {
    return DEFAULT_BRAND_CONFIG;
  }
}

export async function saveBrandConfig(config: BrandConfig): Promise<void> {
  try {
    await setDoc(doc(db, 'platform_config', 'brand'), {
      brandName: config.brandName.trim(),
      supportEmail: config.supportEmail.trim(),
      supportPhone: config.supportPhone.trim(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_config/brand');
  }
}

// ------------------------------------------------------------------
// Activity Logs & Notifications
// ------------------------------------------------------------------
export async function logActivity(entry: {
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: string;
}): Promise<void> {
  const id = makeId('log');
  try {
    await setDoc(
      doc(db, 'activity_logs', id),
      cleanObj({
        actorUid: entry.actorUid,
        actorName: entry.actorName,
        actorRole: entry.actorRole,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        details: entry.details,
        createdAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `activity_logs/${id}`);
  }
}

export async function createNotification(input: {
  recipientUid: string;
  title: string;
  message: string;
  category: string;
  relatedRideId?: string;
}): Promise<void> {
  const id = makeId('notif');
  try {
    await setDoc(
      doc(db, 'notifications', id),
      cleanObj({
        recipientUid: input.recipientUid,
        title: input.title,
        message: input.message,
        category: input.category,
        relatedRideId: input.relatedRideId,
        read: false,
        createdAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

const CONSOLIDATED_RIDE_NOTIF_CATEGORIES = new Set([
  'ride_approved',
  'trip_status',
  'ride_expired',
]);

function getNotificationTimeMs(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    const t = ts as { seconds?: number; nanoseconds?: number };
    return (t.seconds ?? 0) * 1000 + Math.floor((t.nanoseconds ?? 0) / 1e6);
  }
  return 0;
}

export async function upsertRideNotification(input: {
  recipientUid: string;
  relatedRideId: string;
  title: string;
  message: string;
  category: string;
}): Promise<void> {
  const safeRideId = input.relatedRideId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 72);
  const safeRecipient = input.recipientUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const docId = `notif_ride_${safeRideId}_${safeRecipient}`;

  try {
    await setDoc(
      doc(db, 'notifications', docId),
      cleanObj({
        recipientUid: input.recipientUid,
        title: input.title.slice(0, 140),
        message: input.message.slice(0, 400),
        category: input.category,
        relatedRideId: input.relatedRideId,
        read: false,
        createdAt: serverTimestamp(),
      })
    );
  } catch (error) {
    const errCode = (error as { code?: string })?.code || '';
    const errMsg = error instanceof Error ? error.message : String(error);
    const isPermDenied =
      errCode === 'permission-denied' ||
      errMsg.toLowerCase().includes('missing or insufficient permissions');

    // If legacy Firestore rules block overwriting an existing notification from a driver,
    // emit a fresh milestone doc; the recipient's listener automatically consolidates & removes older duplicates.
    if (isPermDenied) {
      await createNotification({
        recipientUid: input.recipientUid,
        title: input.title.slice(0, 140),
        message: input.message.slice(0, 400),
        category: input.category,
        relatedRideId: input.relatedRideId,
      });
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, `notifications/${docId}`);
  }
}

export function subscribeNotifications(
  uid: string,
  onData: (items: AppNotification[]) => void,
  isAdmin = false
): Unsubscribe {
  const q = isAdmin
    ? query(
        collection(db, 'notifications'),
        where('recipientUid', 'in', [uid, 'admin_alerts']),
        limit(500)
      )
    : query(
        collection(db, 'notifications'),
        where('recipientUid', '==', uid),
        limit(500)
      );
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
        .sort((a, b) => getNotificationTimeMs(b.createdAt) - getNotificationTimeMs(a.createdAt));

      const seenRideIds = new Set<string>();
      const consolidated: AppNotification[] = [];

      for (const item of sorted) {
        const isRideLifecycle =
          Boolean(item.relatedRideId) &&
          CONSOLIDATED_RIDE_NOTIF_CATEGORIES.has(item.category);

        if (isRideLifecycle && item.relatedRideId) {
          if (seenRideIds.has(item.relatedRideId)) {
            if (item.id && item.recipientUid === uid) {
              void deleteDoc(doc(db, 'notifications', item.id)).catch(() => undefined);
            }
            continue;
          }
          seenRideIds.add(item.relatedRideId);
        }
        consolidated.push(item);
      }

      onData(consolidated);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'notifications')
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markNotificationsRead(notificationIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(notificationIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  try {
    for (let i = 0; i < uniqueIds.length; i += 450) {
      const batch = writeBatch(db);
      for (const id of uniqueIds.slice(i, i + 450)) {
        batch.update(doc(db, 'notifications', id), { read: true });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications/batch');
  }
}

// ------------------------------------------------------------------
// User & Registration Profiles
// ------------------------------------------------------------------
export async function getUserProfile(uid: string): Promise<AppUser | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as AppUser) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function registerSupervisorAccount(input: {
  uid: string;
  email: string;
  fullName: string;
  mobile: string;
  agencyName: string;
  agencyAddress: string;
  city: string;
  state: string;
  registrationNumber?: string;
  referralCode?: string;
}): Promise<AppUser> {
  const status: VerificationStatus = 'verified';
  const agencyId = `agency_${input.uid}`;
  const memberId = `${agencyId}_${input.uid}`;

  try {
    await setDoc(
      doc(db, 'users', input.uid),
      cleanObj({
        uid: input.uid,
        fullName: input.fullName.trim(),
        mobile: input.mobile.trim(),
        email: input.email.trim(),
        role: 'supervisor',
        verificationStatus: status,
        agencyId,
        agencyName: input.agencyName.trim(),
        city: input.city.trim(),
        state: input.state.trim(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await setDoc(
      doc(db, 'agencies', agencyId),
      cleanObj({
        id: agencyId,
        name: input.agencyName.trim(),
        address: input.agencyAddress.trim(),
        city: input.city.trim(),
        state: input.state.trim(),
        registrationNumber: input.registrationNumber?.trim(),
        ownerUid: input.uid,
        verificationStatus: status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await setDoc(doc(db, 'agency_members', memberId), {
      agencyId,
      userUid: input.uid,
      roleTitle: 'Agency Supervisor',
      status: 'active',
      createdAt: serverTimestamp(),
    });

    await setDoc(
      doc(db, 'user_verifications', input.uid),
      cleanObj({
        uid: input.uid,
        fullName: input.fullName.trim(),
        email: input.email.trim(),
        role: 'supervisor',
        summary: `${input.agencyName.trim()} (${input.city.trim()}, ${input.state.trim()})`,
        status,
        submittedAt: serverTimestamp(),
      })
    );

    const created = (await getUserProfile(input.uid)) as AppUser;
    await ensureUserReferralCode(created).catch(() => undefined);
    if (input.referralCode?.trim()) {
      await registerReferralOnSignup({
        newUser: created,
        referralCode: input.referralCode.trim(),
      }).catch((err) => {
        console.warn('Referral code could not be applied:', err);
      });
    }
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${input.uid}`);
  }
}

export async function registerDriverAccount(input: {
  uid: string;
  email: string;
  fullName: string;
  mobile: string;
  residentialCity: string;
  licenceNumber?: string;
  experienceYears: number;
  licenceDocumentRef?: string;
  referralCode?: string;
}): Promise<AppUser> {
  const status: VerificationStatus = 'verified';
  const trimmedLicence = input.licenceNumber?.trim() || '';

  try {
    await setDoc(
      doc(db, 'users', input.uid),
      cleanObj({
        uid: input.uid,
        fullName: input.fullName.trim(),
        mobile: input.mobile.trim(),
        email: input.email.trim(),
        role: 'driver',
        verificationStatus: status,
        city: input.residentialCity.trim(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await setDoc(
      doc(db, 'driver_profiles', input.uid),
      cleanObj({
        uid: input.uid,
        fullName: input.fullName.trim(),
        mobile: input.mobile.trim(),
        email: input.email.trim(),
        residentialCity: input.residentialCity.trim(),
        licenceNumber: trimmedLicence,
        experienceYears: Number(input.experienceYears),
        licenceDocumentRef: input.licenceDocumentRef?.trim(),
        verificationStatus: status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await setDoc(
      doc(db, 'user_verifications', input.uid),
      cleanObj({
        uid: input.uid,
        fullName: input.fullName.trim(),
        email: input.email.trim(),
        role: 'driver',
        summary: trimmedLicence
          ? `Licence: ${trimmedLicence} · ${input.experienceYears} yrs exp · ${input.residentialCity.trim()}`
          : `${input.experienceYears} yrs exp · ${input.residentialCity.trim()}`,
        status,
        submittedAt: serverTimestamp(),
      })
    );

    const created = (await getUserProfile(input.uid)) as AppUser;
    await ensureUserReferralCode(created).catch(() => undefined);
    if (input.referralCode?.trim()) {
      await registerReferralOnSignup({
        newUser: created,
        referralCode: input.referralCode.trim(),
      }).catch((err) => {
        console.warn('Referral code could not be applied:', err);
      });
    }
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${input.uid}`);
  }
}

export async function autoVerifyPendingAccount(user: AppUser): Promise<AppUser> {
  if (user.verificationStatus !== 'pending') return user;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      verificationStatus: 'verified',
      updatedAt: serverTimestamp(),
    });
    if (user.role === 'supervisor' && user.agencyId) {
      await updateDoc(doc(db, 'agencies', user.agencyId), {
        verificationStatus: 'verified',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    } else if (user.role === 'driver') {
      await updateDoc(doc(db, 'driver_profiles', user.uid), {
        verificationStatus: 'verified',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    const refreshed = await getUserProfile(user.uid);
    return refreshed || { ...user, verificationStatus: 'verified' };
  } catch {
    return user;
  }
}

export async function updateOwnUserProfile(
  uid: string,
  updates: { fullName: string; mobile: string; city?: string; state?: string; agencyName?: string }
): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'users', uid),
      cleanObj({
        fullName: updates.fullName.trim(),
        mobile: updates.mobile.trim(),
        city: updates.city?.trim(),
        state: updates.state?.trim(),
        agencyName: updates.agencyName?.trim(),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function getDriverProfile(uid: string): Promise<DriverProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'driver_profiles', uid));
    return snap.exists() ? (snap.data() as DriverProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `driver_profiles/${uid}`);
  }
}

export async function updateDriverProfile(
  uid: string,
  updates: {
    fullName: string;
    mobile: string;
    residentialCity: string;
    licenceNumber?: string;
    experienceYears: number;
    licenceDocumentRef?: string;
  }
): Promise<void> {
  try {
    const payload: Record<string, unknown> = cleanObj({
      fullName: updates.fullName.trim(),
      mobile: updates.mobile.trim(),
      residentialCity: updates.residentialCity.trim(),
      experienceYears: Number(updates.experienceYears),
      licenceDocumentRef: updates.licenceDocumentRef?.trim(),
      updatedAt: serverTimestamp(),
    });
    if (updates.licenceNumber !== undefined) {
      payload.licenceNumber = updates.licenceNumber.trim();
    }
    await updateDoc(doc(db, 'driver_profiles', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `driver_profiles/${uid}`);
  }
}

export async function getAgencyById(agencyId: string): Promise<Agency | null> {
  try {
    const snap = await getDoc(doc(db, 'agencies', agencyId));
    return snap.exists() ? (snap.data() as Agency) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `agencies/${agencyId}`);
  }
}

// ------------------------------------------------------------------
// Vehicles & Vehicle Documents
// ------------------------------------------------------------------
export async function getMyVehicles(ownerUid: string): Promise<Vehicle[]> {
  try {
    const q = query(collection(db, 'vehicles'), where('ownerUid', '==', ownerUid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Vehicle);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'vehicles');
  }
}

export async function createVehicle(input: {
  ownerUid: string;
  registrationNumber: string;
  model: string;
  vehicleType: VehicleType;
  seatingCapacity: number;
  availabilityStatus: Vehicle['availabilityStatus'];
  rcNumber?: string;
  insuranceInfo?: string;
  permitInfo?: string;
  photoUrl?: string;
  autoVerify?: boolean;
}): Promise<Vehicle> {
  const id = makeId('veh');
  const payload = cleanObj({
    id,
    ownerUid: input.ownerUid,
    registrationNumber: input.registrationNumber.trim().toUpperCase(),
    model: input.model.trim(),
    vehicleType: input.vehicleType,
    seatingCapacity: Number(input.seatingCapacity),
    availabilityStatus: input.availabilityStatus,
    rcNumber: input.rcNumber?.trim(),
    insuranceInfo: input.insuranceInfo?.trim(),
    permitInfo: input.permitInfo?.trim(),
    photoUrl: input.photoUrl?.trim(),
    verificationStatus: input.autoVerify === false ? 'pending' : 'verified',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'vehicles', id), payload);
    const snap = await getDoc(doc(db, 'vehicles', id));
    return snap.data() as Vehicle;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `vehicles/${id}`);
  }
}

export async function updateVehicle(
  vehicleId: string,
  updates: Partial<
    Pick<
      Vehicle,
      | 'registrationNumber'
      | 'model'
      | 'vehicleType'
      | 'seatingCapacity'
      | 'availabilityStatus'
      | 'rcNumber'
      | 'insuranceInfo'
      | 'permitInfo'
      | 'photoUrl'
    >
  >
): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'vehicles', vehicleId),
      cleanObj({
        ...updates,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vehicles/${vehicleId}`);
  }
}

export async function deleteVehicle(vehicleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'vehicles', vehicleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `vehicles/${vehicleId}`);
  }
}

export async function getMyVehicleDocuments(ownerUid: string): Promise<VehicleDocument[]> {
  try {
    const q = query(
      collection(db, 'vehicle_documents'),
      where('ownerUid', '==', ownerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as VehicleDocument) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'vehicle_documents');
  }
}

export async function addVehicleDocument(input: {
  vehicleId: string;
  ownerUid: string;
  docType: VehicleDocument['docType'];
  docNumber: string;
  expiryDate?: string;
  notes?: string;
}): Promise<void> {
  const id = makeId('vdoc');
  try {
    await setDoc(
      doc(db, 'vehicle_documents', id),
      cleanObj({
        vehicleId: input.vehicleId,
        ownerUid: input.ownerUid,
        docType: input.docType,
        docNumber: input.docNumber.trim(),
        expiryDate: input.expiryDate?.trim(),
        notes: input.notes?.trim(),
        createdAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `vehicle_documents/${id}`);
  }
}

// ------------------------------------------------------------------
// Ride Requirements (Level 1) & Passengers / Pickup Stops (Level 2)
// ------------------------------------------------------------------
export async function listRideRequirements(): Promise<RideRequirement[]> {
  try {
    const q = query(collection(db, 'ride_requirements'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as RideRequirement)
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'ride_requirements');
  }
}

export function subscribeAvailableRides(
  onData: (rides: RideRequirement[]) => void,
  onRemoved?: (removedRides: RideRequirement[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'ride_requirements'),
    where('status', 'in', ['open', 'Pending', 'offers_received']),
    limit(100)
  );
  let initialized = false;
  return onSnapshot(
    q,
    (snap) => {
      if (initialized && onRemoved) {
        const removed = snap
          .docChanges()
          .filter((c) => c.type === 'removed')
          .map((c) => c.doc.data() as RideRequirement);
        if (removed.length > 0) {
          onRemoved(removed);
        }
      }
      initialized = true;
      const items = snap.docs
        .map((d) => d.data() as RideRequirement)
        .filter(
          (r) =>
            ['open', 'Pending', 'offers_received'].includes(r.status) &&
            !r.assignedProviderUid &&
            !r.acceptedOfferId
        )
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'ride_requirements')
  );
}

export function subscribeMyPostedRides(
  posterUid: string,
  onData: (rides: RideRequirement[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'ride_requirements'),
    where('posterUid', '==', posterUid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as RideRequirement)
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'ride_requirements')
  );
}

export async function getRideRequirementById(rideId: string): Promise<RideRequirement | null> {
  try {
    const snap = await getDoc(doc(db, 'ride_requirements', rideId));
    return snap.exists() ? (snap.data() as RideRequirement) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `ride_requirements/${rideId}`);
  }
}

export interface NewPassengerInput {
  name: string;
  mobile: string;
  pickupLocation: string;
  dropLocation: string;
  pickupLandmark?: string;
  instructions?: string;
}

export async function createRideRequirement(input: {
  poster: AppUser;
  startingCity: string;
  destinationCity: string;
  mainPickupLocation: string;
  finalDropLocation: string;
  travelDate: string;
  reportingTime: string;
  expectedArrivalTime?: string;
  passengerCount?: number;
  vehiclesRequired: number;
  vehicleType: VehicleType;
  luggageRequirements?: string;
  specialInstructions?: string;
  paymentType: PaymentType;
  expectedPaymentAmount: number;
  paymentNotes?: string;
  paymentResponsibility?: string;
  consentConfirmed: boolean;
  passengers: NewPassengerInput[];
  onPushResult?: (result: PushSendResult) => void;
}): Promise<RideRequirement> {
  const rideId = makeId('ride');
  const rideCode = `BS-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const passengerCount =
    typeof input.passengerCount === 'number' && input.passengerCount >= 1
      ? Math.min(200, Math.round(input.passengerCount))
      : input.passengers.length;

  const ridePayload = cleanObj({
    id: rideId,
    rideCode,
    posterUid: input.poster.uid,
    agencyId: input.poster.agencyId,
    agencyName: input.poster.agencyName || input.poster.fullName,
    supervisorName: input.poster.fullName,
    supervisorMobile: input.poster.mobile,
    startingCity: input.startingCity.trim(),
    destinationCity: input.destinationCity.trim(),
    mainPickupLocation: input.mainPickupLocation.trim(),
    finalDropLocation: input.finalDropLocation.trim(),
    travelDate: input.travelDate.trim(),
    reportingTime: input.reportingTime.trim(),
    expectedArrivalTime: input.expectedArrivalTime?.trim(),
    passengerCount,
    vehiclesRequired: Number(input.vehiclesRequired),
    vehicleType: input.vehicleType,
    luggageRequirements: input.luggageRequirements?.trim(),
    specialInstructions: input.specialInstructions?.trim(),
    paymentType: input.paymentType,
    expectedPaymentAmount: Number(input.expectedPaymentAmount),
    paymentNotes: input.paymentNotes?.trim(),
    paymentResponsibility: input.paymentResponsibility?.trim(),
    consentConfirmed: input.consentConfirmed,
    status: 'open',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    // Must commit parent doc first so subcollection rules' exists(...) succeeds
    await setDoc(doc(db, 'ride_requirements', rideId), ridePayload);

    const batch = writeBatch(db);

    // Origin stop
    const originId = makeId('stop');
    batch.set(doc(db, 'ride_requirements', rideId, 'pickup_locations', originId), {
      rideId,
      posterUid: input.poster.uid,
      locationName: `${input.mainPickupLocation.trim()} (${input.startingCity.trim()})`,
      stopOrder: 0,
      stopType: 'origin',
      createdAt: serverTimestamp(),
    });

    // Individual passengers & route stops
    const isLogoutShift = /\bShift Type:\s*Logout\b/i.test(input.specialInstructions || '');
    input.passengers.forEach((p, idx) => {
      const passId = makeId('pax');
      const resolvedPickup = (p.pickupLocation || input.mainPickupLocation).trim();
      const resolvedDrop = (p.dropLocation || input.finalDropLocation).trim();
      batch.set(
        doc(db, 'ride_requirements', rideId, 'passengers', passId),
        cleanObj({
          rideId,
          posterUid: input.poster.uid,
          sequenceOrder: idx + 1,
          name: p.name.trim(),
          mobile: p.mobile.trim(),
          pickupLocation: resolvedPickup,
          dropLocation: resolvedDrop,
          pickupLandmark: p.pickupLandmark?.trim(),
          instructions: p.instructions?.trim(),
          createdAt: serverTimestamp(),
        })
      );

      const stopId = makeId('stop');
      batch.set(
        doc(db, 'ride_requirements', rideId, 'pickup_locations', stopId),
        cleanObj({
          rideId,
          posterUid: input.poster.uid,
          passengerName: p.name.trim(),
          locationName: isLogoutShift ? resolvedDrop : resolvedPickup,
          landmark: p.pickupLandmark?.trim(),
          stopOrder: idx + 1,
          stopType: 'pickup',
          createdAt: serverTimestamp(),
        })
      );
    });

    // Destination stop
    const destId = makeId('stop');
    batch.set(doc(db, 'ride_requirements', rideId, 'pickup_locations', destId), {
      rideId,
      posterUid: input.poster.uid,
      locationName: `${input.finalDropLocation.trim()} (${input.destinationCity.trim()})`,
      stopOrder: input.passengers.length + 1,
      stopType: 'destination',
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    const escortInfo = extractEscortInfo(input.specialInstructions, input.paymentNotes);
    const cutoffInfo = getRideExpirationCutoff(ridePayload as unknown as RideRequirement);
    const earliestTimeText =
      cutoffInfo.earliestTimeLabel || formatCutoffTimeLabel(input.reportingTime) || input.reportingTime;
    const fareLabel = `₹${input.expectedPaymentAmount}${
      escortInfo.escortAmount > 0 ? ` + ₹${escortInfo.escortAmount} Escort` : ''
    }`;

    const pushPromise = triggerBackgroundPush({
      title: `🚖 New Ride Available! ${fareLabel}`,
      body: `${input.mainPickupLocation.trim()} → ${input.finalDropLocation.trim()} • ${input.travelDate} at ${earliestTimeText} • Tap to Slide & Accept!`,
      url: `/?section=overview&ride=${encodeURIComponent(rideId)}`,
      tag: `new-ride-${rideId}`,
      targetRole: 'driver',
      excludeUids: [input.poster.uid],
      isNewRide: true,
      requireInteraction: true,
      unreadCount: 1,
    });

    const pushTimeout = new Promise<PushSendResult>((resolve) => {
      window.setTimeout(
        () =>
          resolve({
            sent: 0,
            failed: 0,
            cleanedUp: 0,
            skipped: true,
            reason: 'Push alert timed out after 4s (delivery may still finish in background).',
          }),
        4000
      );
    });

    const pushResult = await Promise.race([pushPromise, pushTimeout]).catch(
      (err): PushSendResult => ({
        sent: 0,
        failed: 0,
        cleanedUp: 0,
        error: err instanceof Error ? err.message : 'Push alert failed.',
      })
    );
    input.onPushResult?.(pushResult);

    await logActivity({
      actorUid: input.poster.uid,
      actorName: input.poster.fullName,
      actorRole: input.poster.role,
      action: 'RIDE_REQUIREMENT_POSTED',
      entityType: 'ride_requirement',
      entityId: rideId,
      details: `${rideCode}: ${input.startingCity} -> ${input.destinationCity} (${passengerCount} ${
        passengerCount === 1 ? 'employee' : 'employees'
      })`,
    });

    const created = await getRideRequirementById(rideId);
    return created as RideRequirement;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ride_requirements/${rideId}`);
  }
}

export async function getRidePassengers(rideId: string): Promise<PassengerRecord[]> {
  try {
    const q = query(
      collection(db, 'ride_requirements', rideId, 'passengers'),
      orderBy('sequenceOrder', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as PassengerRecord) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `ride_requirements/${rideId}/passengers`);
  }
}

export async function getRidePickupStops(rideId: string): Promise<PickupStop[]> {
  try {
    const q = query(
      collection(db, 'ride_requirements', rideId, 'pickup_locations'),
      orderBy('stopOrder', 'asc'),
      limit(250)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as PickupStop) }));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `ride_requirements/${rideId}/pickup_locations`
    );
  }
}

export async function reorderPickupStops(
  rideId: string,
  orderedStops: PickupStop[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    orderedStops.forEach((stop, index) => {
      if (stop.id) {
        batch.update(doc(db, 'ride_requirements', rideId, 'pickup_locations', stop.id), {
          stopOrder: index,
        });
      }
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `ride_requirements/${rideId}/pickup_locations`
    );
  }
}

export async function expireUnassignedRide(ride: RideRequirement): Promise<boolean> {
  if (!isRideUnassignedOpen(ride)) return false;
  if (ride.expiredNotified) return false;

  const { earliestTimeLabel, cutoffMs } = getRideExpirationCutoff(ride);
  if (cutoffMs === null || Date.now() < cutoffMs) return false;

  const timeLabel = earliestTimeLabel || ride.reportingTime || 'scheduled time';
  const expiredMsg =
    `⏰ Ride Expired: Neither Login nor Reporting time (${timeLabel}) was accepted by any driver for ${ride.mainPickupLocation} → ${ride.finalDropLocation}. Tap to re-post.`.slice(
      0,
      400
    );

  let shouldNotify = false;
  try {
    await runTransaction(db, async (tx) => {
      const rideRef = doc(db, 'ride_requirements', ride.id);
      const snap = await tx.get(rideRef);
      if (!snap.exists()) return;
      const latest = snap.data() as RideRequirement;
      if (!isRideUnassignedOpen(latest) || latest.expiredNotified) return;

      const latestCutoff = getRideExpirationCutoff(latest);
      if (latestCutoff.cutoffMs === null || Date.now() < latestCutoff.cutoffMs) return;

      tx.update(rideRef, {
        status: 'expired',
        expiredNotified: true,
        expiredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      shouldNotify = true;
    });
  } catch (err) {
    console.warn('Could not mark ride expired in Firestore (rules may need republish):', err);
    return false;
  }

  if (!shouldNotify) return false;

  try {
    await upsertRideNotification({
      recipientUid: ride.posterUid,
      relatedRideId: ride.id,
      title: `⏰ Ride Expired · ${ride.mainPickupLocation} → ${ride.finalDropLocation}`.slice(
        0,
        140
      ),
      message: expiredMsg,
      category: 'ride_expired',
    });
  } catch (err) {
    console.warn('Could not send ride expired notification:', err);
  }

  void triggerBackgroundPush({
    title: `⏰ Ride Expired · ${ride.mainPickupLocation} → ${ride.finalDropLocation}`,
    body: expiredMsg,
    url: `/?ride=${encodeURIComponent(ride.id)}`,
    tag: `ride-${ride.id}`,
    recipientUids: [ride.posterUid],
  });

  return true;
}

export async function cancelRideRequirement(
  rideId: string,
  actor: AppUser
): Promise<void> {
  try {
    await updateDoc(doc(db, 'ride_requirements', rideId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'RIDE_REQUIREMENT_CANCELLED',
      entityType: 'ride_requirement',
      entityId: rideId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ride_requirements/${rideId}`);
  }
}

// ------------------------------------------------------------------
// Vehicle Offers & Atomic Ride Assignment
// ------------------------------------------------------------------
export async function getOffersForRide(
  rideId: string,
  viewerUid: string,
  posterUid: string,
  isAdmin = false
): Promise<VehicleOffer[]> {
  try {
    if (isAdmin) {
      const q = query(
        collection(db, 'vehicle_offers'),
        where('rideId', '==', rideId),
        limit(50)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as VehicleOffer);
    }

    if (viewerUid === posterUid) {
      const q = query(
        collection(db, 'vehicle_offers'),
        where('rideId', '==', rideId),
        where('posterUid', '==', viewerUid),
        limit(50)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as VehicleOffer);
    }

    const q = query(
      collection(db, 'vehicle_offers'),
      where('rideId', '==', rideId),
      where('providerUid', '==', viewerUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VehicleOffer);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'vehicle_offers');
  }
}

export async function getOffersByPoster(posterUid: string): Promise<VehicleOffer[]> {
  try {
    const q = query(
      collection(db, 'vehicle_offers'),
      where('posterUid', '==', posterUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VehicleOffer);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'vehicle_offers');
  }
}

/** Real-time subscription to vehicle offers/requests received on the poster's rides. */
export function subscribeOffersByPoster(
  posterUid: string,
  onData: (items: VehicleOffer[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'vehicle_offers'),
    where('posterUid', '==', posterUid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as VehicleOffer)
        .sort((a, b) => {
          const ta =
            ((a.createdAt as { seconds?: number; nanoseconds?: number })?.seconds ?? 0) * 1000 +
            Math.floor(((a.createdAt as { nanoseconds?: number })?.nanoseconds ?? 0) / 1e6);
          const tb =
            ((b.createdAt as { seconds?: number; nanoseconds?: number })?.seconds ?? 0) * 1000 +
            Math.floor(((b.createdAt as { nanoseconds?: number })?.nanoseconds ?? 0) / 1e6);
          return ta - tb;
        });
      onData(items);
    },
    (error) => {
      console.error('Received offers subscription error:', error);
    }
  );
}

export async function getOffersByProvider(providerUid: string): Promise<VehicleOffer[]> {
  try {
    const q = query(
      collection(db, 'vehicle_offers'),
      where('providerUid', '==', providerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VehicleOffer);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'vehicle_offers');
  }
}

export async function submitVehicleOffer(input: {
  ride: RideRequirement;
  provider: AppUser;
  accountType: 'Agency' | 'Independent Driver';
  vehicleId?: string;
  vehicleType: string;
  registrationNumber: string;
  vehicleModel: string;
  driverName: string;
  driverContact: string;
  availableSeats: number;
  expectedAmount: number;
  notes?: string;
}): Promise<VehicleOffer> {
  const offerId = makeId('offer');
  const payload = cleanObj({
    id: offerId,
    rideId: input.ride.id,
    rideCode: input.ride.rideCode,
    posterUid: input.ride.posterUid,
    providerUid: input.provider.uid,
    providerName: input.provider.agencyName || input.provider.fullName,
    accountType: input.accountType,
    vehicleId: input.vehicleId,
    vehicleType: input.vehicleType.trim(),
    registrationNumber: input.registrationNumber.trim().toUpperCase(),
    vehicleModel: input.vehicleModel.trim(),
    driverName: input.driverName.trim(),
    driverContact: input.driverContact.trim(),
    availableSeats: Number(input.availableSeats),
    expectedAmount: Number(input.expectedAmount),
    availabilityConfirmed: true,
    notes: input.notes?.trim(),
    status: 'Pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'vehicle_offers', offerId), payload);
    if (input.ride.status === 'open') {
      await updateDoc(doc(db, 'ride_requirements', input.ride.id), {
        status: 'offers_received',
        updatedAt: serverTimestamp(),
      });
    }

    await createNotification({
      recipientUid: input.ride.posterUid,
      title: `New Vehicle Offer for ${input.ride.rideCode}`,
      message: `${input.provider.agencyName || input.provider.fullName} offered ${input.vehicleModel} (${input.registrationNumber.toUpperCase()}) for ₹${input.expectedAmount.toLocaleString()}.`,
      category: 'offer_received',
      relatedRideId: input.ride.id,
    });

    await logActivity({
      actorUid: input.provider.uid,
      actorName: input.provider.fullName,
      actorRole: input.provider.role,
      action: 'VEHICLE_OFFER_SUBMITTED',
      entityType: 'vehicle_offer',
      entityId: offerId,
      details: `Offered ${input.registrationNumber.toUpperCase()} on ${input.ride.rideCode}`,
    });

    const snap = await getDoc(doc(db, 'vehicle_offers', offerId));
    return snap.data() as VehicleOffer;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `vehicle_offers/${offerId}`);
  }
}

export async function rejectVehicleOffer(
  offer: VehicleOffer,
  actor: AppUser
): Promise<void> {
  try {
    await updateDoc(doc(db, 'vehicle_offers', offer.id), {
      status: 'Rejected',
      updatedAt: serverTimestamp(),
    });
    await createNotification({
      recipientUid: offer.providerUid,
      title: `Offer Declined (${offer.rideCode})`,
      message: `Your vehicle offer (${offer.registrationNumber}) for ${offer.rideCode} was declined by the supervisor.`,
      category: 'offer_rejected',
      relatedRideId: offer.rideId,
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'VEHICLE_OFFER_REJECTED',
      entityType: 'vehicle_offer',
      entityId: offer.id,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vehicle_offers/${offer.id}`);
  }
}

export async function withdrawVehicleOffer(offer: VehicleOffer): Promise<void> {
  try {
    await updateDoc(doc(db, 'vehicle_offers', offer.id), {
      status: 'Withdrawn',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vehicle_offers/${offer.id}`);
  }
}

export async function acceptVehicleOffer(input: {
  ride: RideRequirement;
  offer: VehicleOffer;
  allOffersForRide: VehicleOffer[];
  supervisor: AppUser;
}): Promise<{ assignmentId: string; tripId: string }> {
  const { ride, offer, allOffersForRide, supervisor } = input;
  const assignmentId = makeId('assign');
  const tripId = makeId('trip');
  const paymentId = makeId('pay');

  try {
    const rejectedOffers = allOffersForRide.filter(
      (o) => o.id !== offer.id && o.status === 'Pending'
    );

    await runTransaction(db, async (tx) => {
      const rideRef = doc(db, 'ride_requirements', ride.id);
      const offerRef = doc(db, 'vehicle_offers', offer.id);

      const [rideSnap, offerSnap] = await Promise.all([tx.get(rideRef), tx.get(offerRef)]);
      if (!rideSnap.exists()) {
        throw new Error('Ride requirement no longer exists.');
      }
      const rideData = rideSnap.data() as RideRequirement;
      if (!['open', 'offers_received'].includes(rideData.status) || rideData.acceptedOfferId) {
        throw new Error('Another driver has already been assigned to this ride.');
      }
      if (!offerSnap.exists() || (offerSnap.data() as VehicleOffer).status !== 'Pending') {
        throw new Error('This vehicle offer is no longer pending.');
      }

      // 1. Mark ride requirement as assigned (immediately removes from Available Rides)
      tx.update(rideRef, {
        status: 'assigned',
        acceptedOfferId: offer.id,
        assignedProviderUid: offer.providerUid,
        updatedAt: serverTimestamp(),
      });

      // 2. Accept selected offer
      tx.update(offerRef, {
        status: 'Accepted',
        updatedAt: serverTimestamp(),
      });

      // 3. Reject competing pending offers
      for (const comp of rejectedOffers) {
        tx.update(doc(db, 'vehicle_offers', comp.id), {
          status: 'Rejected',
          updatedAt: serverTimestamp(),
        });
      }

      // 4. Create ride_assignment
      tx.set(doc(db, 'ride_assignments', assignmentId), {
        id: assignmentId,
        rideId: ride.id,
        offerId: offer.id,
        posterUid: ride.posterUid,
        providerUid: offer.providerUid,
        vehicleRegistration: offer.registrationNumber,
        driverName: offer.driverName,
        driverContact: offer.driverContact,
        agreedAmount: offer.expectedAmount,
        createdAt: serverTimestamp(),
      });

      // 5. Create payment record
      tx.set(
        doc(db, 'payment_records', paymentId),
        cleanObj({
          id: paymentId,
          rideId: ride.id,
          rideCode: ride.rideCode,
          tripId,
          posterUid: ride.posterUid,
          providerUid: offer.providerUid,
          requestingAgency: ride.agencyName,
          providingEntity: offer.providerName,
          agreedAmount: offer.expectedAmount,
          paymentType: ride.paymentType,
          dueDate: ride.travelDate,
          status: 'Pending',
          notes: ride.paymentNotes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    });

    // 6. Create Trip doc (before subcollection status_history)
    await setDoc(
      doc(db, 'trips', tripId),
      cleanObj({
        id: tripId,
        rideId: ride.id,
        rideCode: ride.rideCode,
        assignmentId,
        posterUid: ride.posterUid,
        providerUid: offer.providerUid,
        agencyName: ride.agencyName,
        providerName: offer.providerName,
        routeSummary: `${ride.startingCity} -> ${ride.destinationCity}`,
        travelDate: ride.travelDate,
        reportingTime: ride.reportingTime,
        vehicleRegistration: offer.registrationNumber,
        driverName: offer.driverName,
        driverContact: offer.driverContact,
        status: 'Trip Confirmed',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // 7. Create status history entries
    const histBatch = writeBatch(db);
    const milestones: Array<{ status: TripStatus; note: string }> = [
      { status: 'Vehicle Assigned', note: `Assigned ${offer.registrationNumber} (${offer.vehicleModel})` },
      { status: 'Driver Assigned', note: `Driver ${offer.driverName} (${offer.driverContact})` },
      { status: 'Trip Confirmed', note: `Confirmed by ${supervisor.fullName}` },
    ];
    for (const m of milestones) {
      const hId = makeId('hist');
      histBatch.set(doc(db, 'trips', tripId, 'status_history', hId), {
        tripId,
        status: m.status,
        note: m.note,
        updatedByUid: supervisor.uid,
        updatedByName: supervisor.fullName,
        createdAt: serverTimestamp(),
      });
    }
    await histBatch.commit();

    // 8. Notify competing rejected providers only (no acceptance notification sent to driver)
    for (const comp of rejectedOffers) {
      await createNotification({
        recipientUid: comp.providerUid,
        title: `Not Assigned · ${ride.mainPickupLocation} → ${ride.finalDropLocation}`,
        message: `You were not assigned for ${ride.mainPickupLocation} → ${ride.finalDropLocation} on ${ride.travelDate}. This ride has been assigned to another vehicle.`,
        category: 'offer_closed',
        relatedRideId: ride.id,
      });
    }

    await logActivity({
      actorUid: supervisor.uid,
      actorName: supervisor.fullName,
      actorRole: supervisor.role,
      action: 'OFFER_ACCEPTED_ASSIGNED',
      entityType: 'ride_assignment',
      entityId: assignmentId,
      details: `${ride.rideCode} assigned to ${offer.providerName} (${offer.registrationNumber})`,
    });

    return { assignmentId, tripId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ride_requirements/${ride.id}`);
  }
}

export async function acceptRideDirectly(input: {
  ride: RideRequirement;
  driver: AppUser;
  vehicles?: Vehicle[];
}): Promise<{ assignmentId: string; tripId: string; offerId: string }> {
  const { ride, driver, vehicles = [] } = input;
  const offerId = makeId('offer');
  const assignmentId = makeId('assign');
  const tripId = makeId('trip');
  const paymentId = makeId('pay');

  const preferredVehicle =
    vehicles.find(
      (v) => v.availabilityStatus === 'Available' && v.vehicleType === ride.vehicleType
    ) ||
    vehicles.find((v) => v.vehicleType === ride.vehicleType) ||
    vehicles.find((v) => v.availabilityStatus === 'Available') ||
    vehicles[0];

  const vehicleType = (preferredVehicle?.vehicleType || ride.vehicleType || 'Sedan').slice(0, 64);
  const vehicleModel = (preferredVehicle?.model || `${vehicleType} Cab`).trim().slice(0, 100);
  const rawReg = (preferredVehicle?.registrationNumber || 'DIRECT-CAB').trim().toUpperCase();
  const registrationNumber = (rawReg.length >= 4 ? rawReg : `${rawReg}-CAB`).slice(0, 32);
  const rawDriverName = (driver.fullName || driver.agencyName || 'Driver').trim();
  const driverName = (rawDriverName.length >= 2 ? rawDriverName : 'Driver').slice(0, 120);
  const rawContact = (driver.mobile || '0000000000').trim();
  const driverContact = (rawContact.length >= 7 ? rawContact : '0000000000').slice(0, 24);
  const rawProviderName = (driver.agencyName || driver.fullName || 'Driver').trim();
  const providerName = (rawProviderName.length >= 2 ? rawProviderName : 'Driver').slice(0, 160);
  const escortInfo = extractEscortInfo(ride.specialInstructions, ride.paymentNotes);
  const totalAgreedAmount = (Number(ride.expectedPaymentAmount) || 0) + escortInfo.escortAmount;
  const safeAgencyName = (ride.agencyName && ride.agencyName.trim().length >= 2
    ? ride.agencyName.trim()
    : 'BandiShuru Agency'
  ).slice(0, 160);
  const safeRideCode = (ride.rideCode && ride.rideCode.trim().length >= 4
    ? ride.rideCode.trim()
    : `BS-${ride.id.slice(-4).toUpperCase()}`
  ).slice(0, 32);
  const safeRouteSummary = `${ride.mainPickupLocation} -> ${ride.finalDropLocation}`.slice(0, 240);

  const runAcceptTx = async (includeDriverMeta: boolean) => {
    await runTransaction(db, async (tx) => {
      const rideRef = doc(db, 'ride_requirements', ride.id);
      const rideSnap = await tx.get(rideRef);
      if (!rideSnap.exists()) {
        throw new Error('This ride requirement no longer exists.');
      }

      const rideData = rideSnap.data() as RideRequirement;
      if (isRideExpiredByTime(rideData)) {
        throw new Error('Sorry, this ride has already expired and is no longer available.');
      }
      if (
        !['open', 'Pending', 'offers_received'].includes(rideData.status) ||
        Boolean(rideData.acceptedOfferId) ||
        Boolean(rideData.assignedProviderUid)
      ) {
        throw new Error('Sorry, this ride was just accepted by another driver.');
      }

      // 1. Atomically lock & approve ride for this driver (immediately hides from Available Rides)
      const rideUpdate: Record<string, unknown> = {
        status: 'assigned',
        acceptedOfferId: offerId,
        assignedProviderUid: driver.uid,
        updatedAt: serverTimestamp(),
      };
      if (includeDriverMeta) {
        rideUpdate.driver_id = driver.uid;
        rideUpdate.driverName = driverName;
        rideUpdate.driverPhone = driverContact;
        rideUpdate.acceptedAt = serverTimestamp();
      }
      tx.update(rideRef, rideUpdate);

      // 2. Create ride assignment
      tx.set(doc(db, 'ride_assignments', assignmentId), {
        id: assignmentId,
        rideId: ride.id,
        offerId,
        posterUid: ride.posterUid,
        providerUid: driver.uid,
        vehicleRegistration: registrationNumber,
        driverName,
        driverContact,
        agreedAmount: totalAgreedAmount,
        createdAt: serverTimestamp(),
      });

      // 3. Create payment record
      tx.set(
        doc(db, 'payment_records', paymentId),
        cleanObj({
          id: paymentId,
          rideId: ride.id,
          rideCode: safeRideCode,
          tripId,
          posterUid: ride.posterUid,
          providerUid: driver.uid,
          requestingAgency: safeAgencyName,
          providingEntity: providerName,
          agreedAmount: totalAgreedAmount,
          paymentType: ride.paymentType,
          dueDate: ride.travelDate,
          status: 'Pending',
          notes: ride.paymentNotes ? ride.paymentNotes.slice(0, 400) : undefined,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      // 4. Create confirmed trip document
      tx.set(
        doc(db, 'trips', tripId),
        cleanObj({
          id: tripId,
          rideId: ride.id,
          rideCode: safeRideCode,
          assignmentId,
          posterUid: ride.posterUid,
          providerUid: driver.uid,
          agencyName: safeAgencyName,
          providerName,
          routeSummary: safeRouteSummary,
          travelDate: ride.travelDate,
          reportingTime: ride.reportingTime,
          vehicleRegistration: registrationNumber,
          driverName,
          driverContact,
          status: 'Trip Confirmed',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    });
  };

  try {
    await runAcceptTx(true);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('accepted by another driver') ||
        error.message.includes('already been approved') ||
        error.message.includes('no longer exists'))
    ) {
      throw error;
    }

    const errCode = (error as { code?: string })?.code || '';
    const errMsg = error instanceof Error ? error.message : String(error);
    if (errCode === 'aborted' || errCode === 'failed-precondition') {
      throw new Error('Sorry, this ride was just accepted by another driver.');
    }
    const isPermOrSchemaError =
      errCode === 'permission-denied' ||
      errMsg.toLowerCase().includes('missing or insufficient permissions');

    if (isPermOrSchemaError) {
      // Retry atomically with core live-rule-compatible fields in case updated firestore.rules
      // adding driver_id/driverName/driverPhone/acceptedAt haven't been published yet.
      try {
        await runAcceptTx(false);
      } catch (retryErr) {
        if (
          retryErr instanceof Error &&
          (retryErr.message.includes('accepted by another driver') ||
            retryErr.message.includes('already been approved') ||
            retryErr.message.includes('no longer exists'))
        ) {
          throw retryErr;
        }
        const retryCode = (retryErr as { code?: string })?.code || '';
        const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
        console.error('acceptRideDirectly failed:', { retryCode, retryMsg, rideId: ride.id, driverUid: driver.uid });
        throw new Error(
          `Ride accept failed (${retryCode || 'firestore-error'}): ${retryMsg}`
        );
      }
    } else {
      console.error('acceptRideDirectly failed:', { errCode, errMsg, rideId: ride.id, driverUid: driver.uid });
      throw new Error(
        `Ride accept failed (${errCode || 'firestore-error'}): ${errMsg}`
      );
    }
  }

  // Post-transaction side effects are non-fatal so a notification/history hiccup NEVER reverts a saved assignment
  try {
    const histBatch = writeBatch(db);
    const milestones: Array<{ status: TripStatus; note: string }> = [
      { status: 'Vehicle Assigned', note: `Assigned ${registrationNumber} (${vehicleModel})` },
      { status: 'Driver Assigned', note: `Driver ${driverName} (${driverContact})` },
      { status: 'Trip Confirmed', note: `Approved directly by ${driverName}` },
    ];
    for (const m of milestones) {
      const hId = makeId('hist');
      histBatch.set(doc(db, 'trips', tripId, 'status_history', hId), {
        tripId,
        status: m.status,
        note: m.note,
        updatedByUid: driver.uid,
        updatedByName: driverName,
        createdAt: serverTimestamp(),
      });
    }
    await histBatch.commit();
  } catch (err) {
    console.warn('Could not write trip status_history after accept:', err);
  }

  try {
    await upsertRideNotification({
      recipientUid: ride.posterUid,
      title: `Ride Accepted · ${ride.mainPickupLocation} → ${ride.finalDropLocation}`.slice(0, 140),
      message: `Driver ${driverName} accepted your ride from ${ride.mainPickupLocation} to ${ride.finalDropLocation}.`.slice(
        0,
        400
      ),
      category: 'ride_approved',
      relatedRideId: ride.id,
    });
  } catch (err) {
    console.warn('Could not notify supervisor after accept:', err);
  }

  void triggerBackgroundPush({
    title: `Ride Accepted · ${ride.mainPickupLocation} → ${ride.finalDropLocation}`,
    body: `Driver ${driverName} accepted your ride.`,
    url: `/?ride=${encodeURIComponent(ride.id)}`,
    tag: `ride-${ride.id}`,
    recipientUids: [ride.posterUid],
  });

  try {
    await logActivity({
      actorUid: driver.uid,
      actorName: driverName,
      actorRole: driver.role,
      action: 'RIDE_DIRECTLY_ACCEPTED',
      entityType: 'ride_assignment',
      entityId: assignmentId,
      details: `${safeRideCode} approved and assigned directly to ${driverName} (${registrationNumber})`,
    });
  } catch (err) {
    console.warn('Could not write activity log after accept:', err);
  }

  return { assignmentId, tripId, offerId };
}

// ------------------------------------------------------------------
// Trips & Status History
// ------------------------------------------------------------------
export async function getTripsForUser(
  uid: string,
  role: 'supervisor' | 'driver' | 'admin'
): Promise<TripRecord[]> {
  try {
    if (role === 'admin') {
      const snap = await getDocs(query(collection(db, 'trips'), limit(100)));
      return snap.docs.map((d) => d.data() as TripRecord);
    }
    const [asPoster, asProvider] = await Promise.all([
      getDocs(query(collection(db, 'trips'), where('posterUid', '==', uid), limit(100))),
      getDocs(query(collection(db, 'trips'), where('providerUid', '==', uid), limit(100))),
    ]);
    const map = new Map<string, TripRecord>();
    asPoster.docs.forEach((d) => map.set(d.id, d.data() as TripRecord));
    asProvider.docs.forEach((d) => map.set(d.id, d.data() as TripRecord));
    return Array.from(map.values());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'trips');
  }
}

export function subscribeTripsForUser(
  uid: string,
  role: 'supervisor' | 'driver' | 'admin',
  onData: (trips: TripRecord[]) => void
): Unsubscribe {
  if (role === 'admin') {
    const q = query(collection(db, 'trips'), limit(100));
    return onSnapshot(
      q,
      (snap) => {
        onData(snap.docs.map((d) => d.data() as TripRecord));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'trips')
    );
  }

  if (role === 'supervisor') {
    const q = query(
      collection(db, 'trips'),
      where('posterUid', '==', uid),
      limit(100)
    );
    return onSnapshot(
      q,
      (snap) => {
        onData(snap.docs.map((d) => d.data() as TripRecord));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'trips')
    );
  }

  let posterRows: TripRecord[] = [];
  let providerRows: TripRecord[] = [];
  const emit = () => {
    const map = new Map<string, TripRecord>();
    posterRows.forEach((t) => map.set(t.id, t));
    providerRows.forEach((t) => map.set(t.id, t));
    onData(Array.from(map.values()));
  };

  const unsubPoster = onSnapshot(
    query(collection(db, 'trips'), where('posterUid', '==', uid), limit(100)),
    (snap) => {
      posterRows = snap.docs.map((d) => d.data() as TripRecord);
      emit();
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'trips')
  );

  const unsubProvider = onSnapshot(
    query(collection(db, 'trips'), where('providerUid', '==', uid), limit(100)),
    (snap) => {
      providerRows = snap.docs.map((d) => d.data() as TripRecord);
      emit();
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'trips')
  );

  return () => {
    unsubPoster();
    unsubProvider();
  };
}

export async function getTripStatusHistory(tripId: string): Promise<TripStatusHistoryEntry[]> {
  try {
    const q = query(
      collection(db, 'trips', tripId, 'status_history'),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as TripStatusHistoryEntry) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `trips/${tripId}/status_history`);
  }
}

export function subscribeTripStatusHistory(
  tripId: string,
  onData: (rows: TripStatusHistoryEntry[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'trips', tripId, 'status_history'),
    orderBy('createdAt', 'asc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as TripStatusHistoryEntry) })));
    },
    (err) => {
      console.warn(`Could not subscribe to trips/${tripId}/status_history:`, err);
    }
  );
}

export async function updateTripProgress(input: {
  trip: TripRecord;
  newStatus: TripStatus;
  note?: string;
  cancellationReason?: string;
  actor: AppUser;
}): Promise<void> {
  const { trip, newStatus, note, cancellationReason, actor } = input;
  try {
    await updateDoc(
      doc(db, 'trips', trip.id),
      cleanObj({
        status: newStatus,
        cancellationReason: cancellationReason?.trim(),
        updatedAt: serverTimestamp(),
      })
    );

    const hId = makeId('hist');
    await setDoc(
      doc(db, 'trips', trip.id, 'status_history', hId),
      cleanObj({
        tripId: trip.id,
        status: newStatus,
        note: note?.trim() || cancellationReason?.trim(),
        updatedByUid: actor.uid,
        updatedByName: actor.fullName,
        createdAt: serverTimestamp(),
      })
    );

    if (
      newStatus === 'Driver Reached Pickup' ||
      newStatus === 'Passengers Picked Up' ||
      newStatus === 'Trip Started'
    ) {
      await updateDoc(doc(db, 'ride_requirements', trip.rideId), {
        status: 'in_progress',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    } else if (newStatus === 'Trip Completed') {
      await updateDoc(doc(db, 'ride_requirements', trip.rideId), {
        status: 'completed',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
      await checkAndCreditReferralOnTripComplete(trip).catch((err) => {
        console.warn('Referral completion check warning:', err);
      });
    } else if (newStatus === 'Cancelled') {
      if (actor.uid === trip.posterUid || actor.role === 'admin') {
        await updateDoc(doc(db, 'ride_requirements', trip.rideId), {
          status: 'cancelled',
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    }

    const routeArrow = trip.routeSummary.replace(/\s*->\s*/g, ' → ');
    const milestoneMessage =
      newStatus === 'Trip Started'
        ? `${actor.fullName} started the ride from ${routeArrow}.`
        : newStatus === 'Driver Reached Pickup'
        ? `${actor.fullName} reached the pickup point for ${routeArrow}.`
        : newStatus === 'Trip Completed'
        ? `${actor.fullName} completed the ride ${routeArrow}.`
        : `${actor.fullName} updated trip ${routeArrow} to "${newStatus}"${
            cancellationReason ? ` (${cancellationReason})` : ''
          }.`;

    await upsertRideNotification({
      recipientUid: trip.posterUid,
      relatedRideId: trip.rideId,
      title: `${newStatus} · ${routeArrow}`.slice(0, 140),
      message: milestoneMessage.slice(0, 400),
      category: 'trip_status',
    });

    void triggerBackgroundPush({
      title: `${newStatus} · ${routeArrow}`,
      body: milestoneMessage,
      url: `/?ride=${encodeURIComponent(trip.rideId)}`,
      tag: `ride-${trip.rideId}`,
      recipientUids: [trip.posterUid],
    });

    await logActivity({
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'TRIP_STATUS_UPDATED',
      entityType: 'trip',
      entityId: trip.id,
      details: `${trip.rideCode} -> ${newStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `trips/${trip.id}`);
  }
}

export async function markPassengerPickedUp(input: {
  trip: TripRecord;
  passenger: PassengerRecord;
  totalPassengers: number;
  currentPickedCount: number;
  actor: AppUser;
}): Promise<void> {
  const { trip, passenger, totalPassengers, currentPickedCount, actor } = input;
  const paxKey = passenger.id || String(passenger.sequenceOrder);
  try {
    const hId = makeId('hist');
    await setDoc(doc(db, 'trips', trip.id, 'status_history', hId), {
      tripId: trip.id,
      status: 'Employee Picked',
      note: `Employee #${passenger.sequenceOrder}: ${passenger.name} [pax:${paxKey}]`.slice(0, 290),
      updatedByUid: actor.uid,
      updatedByName: actor.fullName,
      createdAt: serverTimestamp(),
    });

    const newPickedCount = currentPickedCount + 1;
    if (
      totalPassengers > 0 &&
      newPickedCount >= totalPassengers &&
      trip.status !== 'Trip Started' &&
      trip.status !== 'Trip Completed' &&
      trip.status !== 'Cancelled'
    ) {
      await updateDoc(doc(db, 'trips', trip.id), {
        status: 'Passengers Picked Up',
        updatedAt: serverTimestamp(),
      });
    }

    const routeArrow = trip.routeSummary.replace(/\s*->\s*/g, ' → ');
    await upsertRideNotification({
      recipientUid: trip.posterUid,
      relatedRideId: trip.rideId,
      title: `Employee #${passenger.sequenceOrder} Picked · ${routeArrow}`.slice(0, 140),
      message: `${actor.fullName} picked up Employee #${passenger.sequenceOrder} (${passenger.name}) at ${passenger.pickupLocation}.`.slice(
        0,
        400
      ),
      category: 'trip_status',
    });

    void triggerBackgroundPush({
      title: `Employee #${passenger.sequenceOrder} Picked · ${routeArrow}`,
      body: `${actor.fullName} picked up ${passenger.name} at ${passenger.pickupLocation}.`,
      url: `/?ride=${encodeURIComponent(trip.rideId)}`,
      tag: `ride-${trip.rideId}`,
      recipientUids: [trip.posterUid],
    });

    await logActivity({
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'PASSENGER_PICKED_UP',
      entityType: 'trip',
      entityId: trip.id,
      details: `${trip.rideCode} -> Employee #${passenger.sequenceOrder} (${passenger.name})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `trips/${trip.id}/status_history`);
  }
}

// ------------------------------------------------------------------
// Payment Records
// ------------------------------------------------------------------
export async function getPaymentRecordsForUser(
  uid: string,
  role: 'supervisor' | 'driver' | 'admin'
): Promise<PaymentRecord[]> {
  try {
    if (role === 'admin') {
      const snap = await getDocs(query(collection(db, 'payment_records'), limit(100)));
      return snap.docs.map((d) => d.data() as PaymentRecord);
    }
    const [asPoster, asProvider] = await Promise.all([
      getDocs(query(collection(db, 'payment_records'), where('posterUid', '==', uid), limit(100))),
      getDocs(query(collection(db, 'payment_records'), where('providerUid', '==', uid), limit(100))),
    ]);
    const map = new Map<string, PaymentRecord>();
    asPoster.docs.forEach((d) => map.set(d.id, d.data() as PaymentRecord));
    asProvider.docs.forEach((d) => map.set(d.id, d.data() as PaymentRecord));
    return Array.from(map.values());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payment_records');
  }
}

export async function updatePaymentStatus(input: {
  payment: PaymentRecord;
  status: PaymentStatus;
  settlementDate?: string;
  notes?: string;
  actor: AppUser;
}): Promise<void> {
  const { payment, status, settlementDate, notes, actor } = input;
  try {
    await updateDoc(
      doc(db, 'payment_records', payment.id),
      cleanObj({
        status,
        settlementDate: settlementDate?.trim(),
        notes: notes?.trim(),
        updatedAt: serverTimestamp(),
      })
    );

    const counterpartyUid = actor.uid === payment.posterUid ? payment.providerUid : payment.posterUid;
    await createNotification({
      recipientUid: counterpartyUid,
      title: `Payment Status Updated (${payment.rideCode})`,
      message: `${actor.fullName} marked settlement for ${payment.rideCode} (₹${payment.agreedAmount.toLocaleString()}) as "${status}".`,
      category: 'payment_update',
      relatedRideId: payment.rideId,
    });

    await logActivity({
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'PAYMENT_STATUS_UPDATED',
      entityType: 'payment_record',
      entityId: payment.id,
      details: `${payment.rideCode} -> ${status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payment_records/${payment.id}`);
  }
}

async function findTripPaymentRecord(
  trip: TripRecord,
  actorUid: string,
  provided?: PaymentRecord
): Promise<PaymentRecord | null> {
  if (provided) return provided;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'payment_records'),
        where('tripId', '==', trip.id),
        where('providerUid', '==', actorUid),
        limit(1)
      )
    );
    if (!snap.empty) return snap.docs[0].data() as PaymentRecord;

    const byRide = await getDocs(
      query(
        collection(db, 'payment_records'),
        where('rideId', '==', trip.rideId),
        where('providerUid', '==', actorUid),
        limit(1)
      )
    );
    return byRide.empty ? null : (byRide.docs[0].data() as PaymentRecord);
  } catch {
    return null;
  }
}

export async function confirmTripPaymentReceived(input: {
  trip: TripRecord;
  payment?: PaymentRecord;
  actor: AppUser;
}): Promise<void> {
  const { trip, payment, actor } = input;
  const targetPayment = await findTripPaymentRecord(trip, actor.uid, payment);
  const todayStr = new Date().toISOString().slice(0, 10);

  try {
    if (targetPayment) {
      await updateDoc(doc(db, 'payment_records', targetPayment.id), {
        status: 'Paid',
        settlementDate: todayStr,
        notes: 'Payment received — marked settled complete by driver on ride completion',
        updatedAt: serverTimestamp(),
      });
    }

    const amountText = targetPayment
      ? ` (₹${targetPayment.agreedAmount.toLocaleString()})`
      : '';

    await createNotification({
      recipientUid: trip.posterUid,
      title: `Payment Settled (${trip.rideCode})`,
      message: `${actor.fullName} confirmed payment received${amountText} for ${trip.routeSummary} (${trip.rideCode}). Settlement is marked complete.`,
      category: 'payment_settled',
      relatedRideId: trip.rideId,
    });

    await logActivity({
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'PAYMENT_SETTLED_BY_DRIVER',
      entityType: 'payment_record',
      entityId: targetPayment?.id || trip.id,
      details: `${trip.rideCode} -> Paid (settled directly by driver)`,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `payment_records/${targetPayment?.id || trip.id}`
    );
  }
}

export async function reportTripPaymentNotReceived(input: {
  trip: TripRecord;
  payment?: PaymentRecord;
  actor: AppUser;
}): Promise<void> {
  const { trip, payment, actor } = input;
  const targetPayment = await findTripPaymentRecord(trip, actor.uid, payment);

  try {
    if (targetPayment) {
      await updateDoc(doc(db, 'payment_records', targetPayment.id), {
        status: 'Disputed',
        notes: 'Driver reported payment not received after completing ride',
        updatedAt: serverTimestamp(),
      });
    }

    const amountText = targetPayment
      ? ` (₹${targetPayment.agreedAmount.toLocaleString()})`
      : '';

    await Promise.all([
      createNotification({
        recipientUid: trip.posterUid,
        title: `Payment Not Received (${trip.rideCode})`,
        message: `${actor.fullName} completed ${trip.routeSummary} (${trip.rideCode}) and reported that payment${amountText} has not been received yet.`,
        category: 'payment_not_received',
        relatedRideId: trip.rideId,
      }),
      createNotification({
        recipientUid: 'admin_alerts',
        title: `Payment Alert: Not Received (${trip.rideCode})`,
        message: `Driver ${actor.fullName} reported payment${amountText} not received for ${trip.rideCode} (${trip.agencyName || 'Agency'} — ${trip.routeSummary}).`,
        category: 'payment_not_received',
        relatedRideId: trip.rideId,
      }),
    ]);

    await logActivity({
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'PAYMENT_NOT_RECEIVED_REPORTED',
      entityType: 'payment_record',
      entityId: targetPayment?.id || trip.id,
      details: `${trip.rideCode} -> Payment not received (notified supervisor & admin)`,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `payment_records/${targetPayment?.id || trip.id}`
    );
  }
}

// ------------------------------------------------------------------
// Complaints & Reports
// ------------------------------------------------------------------
export async function submitComplaint(input: {
  reporter: AppUser;
  rideId?: string;
  category: string;
  description: string;
}): Promise<void> {
  const id = makeId('comp');
  try {
    await setDoc(
      doc(db, 'complaints', id),
      cleanObj({
        reporterUid: input.reporter.uid,
        reporterName: input.reporter.fullName,
        rideId: input.rideId,
        category: input.category,
        description: input.description.trim(),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await logActivity({
      actorUid: input.reporter.uid,
      actorName: input.reporter.fullName,
      actorRole: input.reporter.role,
      action: 'COMPLAINT_SUBMITTED',
      entityType: 'complaint',
      entityId: id,
      details: input.category,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `complaints/${id}`);
  }
}

export async function savePushSubscription(
  user: AppUser,
  subscriptionJson: Record<string, unknown>
): Promise<void> {
  const serialized = JSON.stringify(subscriptionJson);
  if (serialized.length > 1995) {
    throw new Error('Push subscription payload exceeds maximum allowed size.');
  }
  const docId = `pushsub_${user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}`;
  await setDoc(doc(db, 'notifications', docId), {
    recipientUid: user.uid,
    title: `Push Subscription · ROLE:${user.role}`.slice(0, 140),
    message: serialized,
    category: 'push_subscription',
    relatedRideId: user.uid,
    read: true,
    createdAt: serverTimestamp(),
  });
}

// ------------------------------------------------------------------
// Refer & Earn Reward Coins System (Rule-Compatible Persistence)
// ------------------------------------------------------------------
const REFERRAL_INDEX_TAG = 'REFERRAL_CODE';

export async function ensureUserReferralCode(user: AppUser): Promise<string> {
  const code = generateReferralCode(user);
  const docId = `ref_${user.uid}`;
  const refDoc = doc(db, 'agencies', docId);
  try {
    const snap = await getDoc(refDoc);
    if (snap.exists()) {
      const data = snap.data() as Agency;
      if (data.city) return data.city.toUpperCase();
    }
    await setDoc(
      refDoc,
      cleanObj({
        id: docId,
        name: (user.fullName || 'User').trim().slice(0, 140),
        address: 'DUTY:ONLINE',
        city: code,
        state: user.role || 'driver',
        registrationNumber: REFERRAL_INDEX_TAG,
        ownerUid: user.uid,
        verificationStatus: 'verified',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return code;
  } catch (error) {
    console.warn('Could not sync referral code directory:', error);
    return code;
  }
}

export async function getDriverDutyStatus(uid: string): Promise<boolean> {
  if (!uid) return true;
  try {
    const snap = await getDoc(doc(db, 'agencies', `ref_${uid}`));
    if (!snap.exists()) return true;
    const data = snap.data() as Agency;
    return data.address !== 'DUTY:OFFLINE';
  } catch {
    return true;
  }
}

export async function setDriverDutyStatus(user: AppUser, isOnline: boolean): Promise<void> {
  await ensureUserReferralCode(user);
  const dutyValue = isOnline ? 'DUTY:ONLINE' : 'DUTY:OFFLINE';
  const refDoc = doc(db, 'agencies', `ref_${user.uid}`);
  await updateDoc(refDoc, {
    address: dutyValue,
    updatedAt: serverTimestamp(),
  });

  // Also sync role/duty tag onto the driver's push subscription doc for fast server filtering
  try {
    const subDocId = `pushsub_${user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}`;
    const subRef = doc(db, 'notifications', subDocId);
    const subSnap = await getDoc(subRef);
    if (subSnap.exists()) {
      const existing = subSnap.data() as AppNotification;
      await setDoc(subRef, {
        recipientUid: user.uid,
        title: `Push Subscription · ${user.role} · ${isOnline ? 'online' : 'offline'}`.slice(0, 140),
        message: existing.message,
        category: 'push_subscription',
        relatedRideId: user.uid,
        read: true,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if push subscription hasn't been created yet
  }
}

export function subscribeOnlineDriversCount(
  onUpdate: (onlineCount: number, totalDrivers: number) => void
): Unsubscribe {
  const q = query(
    collection(db, 'agencies'),
    where('registrationNumber', '==', REFERRAL_INDEX_TAG),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      let total = 0;
      let online = 0;
      snap.docs.forEach((d) => {
        const data = d.data() as Agency;
        if (data.state === 'driver') {
          total += 1;
          if (data.address !== 'DUTY:OFFLINE') online += 1;
        }
      });
      onUpdate(online, total);
    },
    () => {
      onUpdate(0, 0);
    }
  );
}

export async function lookupReferralCode(
  rawCode: string,
  excludeUid?: string
): Promise<{ uid: string; fullName: string; code: string; role: string } | null> {
  const normalized = rawCode.trim().toUpperCase();
  if (normalized.length < 4) return null;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'agencies'),
        where('registrationNumber', '==', REFERRAL_INDEX_TAG),
        where('city', '==', normalized),
        limit(5)
      )
    );
    for (const d of snap.docs) {
      const data = d.data() as Agency;
      if (excludeUid && data.ownerUid === excludeUid) {
        throw new Error('You cannot use your own referral code.');
      }
      return {
        uid: data.ownerUid,
        fullName: data.name || 'BandiShuru Member',
        code: normalized,
        role: data.state || 'driver',
      };
    }
    return null;
  } catch (error) {
    if (error instanceof Error && error.message.includes('own referral code')) throw error;
    return null;
  }
}

function docToReferralRecord(id: string, data: Record<string, unknown>): ReferralRecord {
  const count = Math.max(
    0,
    Math.min(2, Number(data.completedRidesCount ?? data.completedRides ?? 0) || 0)
  );
  const credited = Boolean(data.rewardCredited ?? data.credited);
  return {
    id,
    referrerUid: String(data.referrerUid || ''),
    referrerName: (data.referrerName as string) || 'Referrer',
    referredUid: String(data.referredUid || id),
    referredName: String(data.referredName || 'User'),
    referredRole: String(data.referredRole || 'driver'),
    referredPhoneMasked: (data.referredPhoneMasked as string) || undefined,
    referralCode: String(data.referralCode || ''),
    completedRides: count,
    completedRidesCount: count,
    credited,
    rewardCredited: credited,
    status: credited ? 'Completed • Coins Credited' : 'Pending',
    createdAt: data.createdAt,
  };
}

export function subscribeReferralsByReferrer(
  referrerUid: string,
  onData: (items: ReferralRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'referrals'),
    where('referrerUid', '==', referrerUid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => docToReferralRecord(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => getNotificationTimeMs(b.createdAt) - getNotificationTimeMs(a.createdAt));
      onData(rows);
    },
    (err) => {
      console.warn('Could not subscribe to referrals collection:', err);
      onData([]);
    }
  );
}

export async function registerReferralOnSignup(input: {
  newUser: AppUser;
  referralCode: string;
}): Promise<{ applied: boolean; message: string }> {
  const { newUser, referralCode } = input;
  const referrer = await lookupReferralCode(referralCode, newUser.uid);
  if (!referrer) {
    return { applied: false, message: 'Referral code not found.' };
  }

  const referredRole: 'driver' | 'supervisor' =
    newUser.role === 'supervisor' ? 'supervisor' : 'driver';
  const referredPhoneMasked = maskPhoneNumber(newUser.mobile);

  const boundId = `referral_bound_${newUser.uid}`;
  const [existingRefDoc, existingBound] = await Promise.all([
    getDoc(doc(db, 'referrals', newUser.uid)).catch(() => null),
    getDoc(doc(db, 'notifications', boundId)).catch(() => null),
  ]);
  if (existingRefDoc?.exists() || existingBound?.exists()) {
    return { applied: false, message: 'Referral already recorded for this account.' };
  }

  // 1. Canonical referral record in `referrals/{referredUid}` (referrer can read all where referrerUid == auth.uid)
  await setDoc(doc(db, 'referrals', newUser.uid), {
    referrerUid: referrer.uid,
    referrerName: (referrer.fullName || 'Referrer').slice(0, 120),
    referredUid: newUser.uid,
    referredName: (newUser.fullName || 'User').slice(0, 120),
    referredRole,
    referredPhoneMasked,
    referralCode: referrer.code.slice(0, 32),
    completedRidesCount: 0,
    rewardCredited: false,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    console.warn('Could not write canonical referrals doc (falling back to notification mirror):', err);
  });

  const meta = encodeReferralMeta({
    code: referrer.code,
    referrerUid: referrer.uid,
    referrerName: referrer.fullName,
    referredUid: newUser.uid,
    referredName: newUser.fullName,
    referredRole,
    referredPhoneMasked,
    completedRides: 0,
    credited: false,
  });

  // 2. Referrer's live notification mirror (Pending 0/2)
  await setDoc(doc(db, 'notifications', `refprog_${newUser.uid}`), {
    recipientUid: referrer.uid,
    title: `New Referral Joined · ${newUser.fullName}`.slice(0, 140),
    message: `${newUser.fullName} signed up with your code ${referrer.code}. Coins unlock after 2 completed rides. ${meta}`.slice(
      0,
      400
    ),
    category: 'referral_signup',
    relatedRideId: newUser.uid,
    read: false,
    createdAt: serverTimestamp(),
  }).catch(() => undefined);

  // 3. Referred user's binding record (backward-compatible mirror)
  await setDoc(doc(db, 'notifications', boundId), {
    recipientUid: newUser.uid,
    title: `Referred by ${referrer.fullName}`.slice(0, 140),
    message: `Complete 2 rides to unlock +50 Welcome Coins! ${meta}`.slice(0, 400),
    category: 'referral_bound',
    relatedRideId: newUser.uid,
    read: true,
    createdAt: serverTimestamp(),
  }).catch(() => undefined);

  return {
    applied: true,
    message: `Referral applied! Complete 2 rides to unlock +50 Welcome Coins.`,
  };
}

async function checkAndCreditReferralForUser(targetUid: string): Promise<void> {
  if (!targetUid) return;

  const refDocRef = doc(db, 'referrals', targetUid);
  const boundRef = doc(db, 'notifications', `referral_bound_${targetUid}`);

  let referral: ReferralRecord | null = null;
  let hasCanonicalRefDoc = false;

  // Prefer canonical `referrals/{targetUid}` doc (readable across driver/supervisor on trip completion)
  try {
    const refSnap = await getDoc(refDocRef);
    if (refSnap.exists()) {
      hasCanonicalRefDoc = true;
      referral = docToReferralRecord(refSnap.id, refSnap.data() as Record<string, unknown>);
    }
  } catch (err) {
    console.warn('Could not read referrals doc:', err);
  }

  // Legacy fallback for accounts referred before `referrals` collection existed
  if (!referral) {
    try {
      const boundSnap = await getDoc(boundRef);
      if (boundSnap.exists()) {
        const boundNotif = { id: boundSnap.id, ...(boundSnap.data() as AppNotification) };
        referral = parseReferralRecordFromNotif(boundNotif);
      }
    } catch {
      // Expected if another user tries to read legacy recipient-scoped notification doc
    }
  }

  if (!referral || referral.credited || referral.rewardCredited) return;

  // Deterministic payout doc IDs strictly prevent duplicate credits
  const welcomeDocId = `coin_ref_${targetUid}_welcome`;
  const referrerDocId = `coin_ref_${targetUid}_referrer`;
  const welcomeRef = doc(db, 'notifications', welcomeDocId);
  const referrerCreditRef = doc(db, 'notifications', referrerDocId);

  // Count completed rides WITHOUT requiring a composite Firestore index
  const field = referral.referredRole === 'supervisor' ? 'posterUid' : 'providerUid';
  const tripsSnap = await getDocs(
    query(collection(db, 'trips'), where(field, '==', targetUid), limit(100))
  );
  const completedTripCount = tripsSnap.docs.filter(
    (d) => (d.data() as TripRecord).status === 'Trip Completed'
  ).length;
  const completedCount = Math.min(2, completedTripCount);
  const shouldCredit = completedCount >= 2;

  const updatedMeta = encodeReferralMeta({
    code: referral.referralCode,
    referrerUid: referral.referrerUid,
    referrerName: referral.referrerName || 'Referrer',
    referredUid: targetUid,
    referredName: referral.referredName,
    referredRole: referral.referredRole,
    referredPhoneMasked: referral.referredPhoneMasked,
    completedRides: completedCount,
    credited: shouldCredit,
  });

  if (!shouldCredit) {
    if (hasCanonicalRefDoc) {
      await updateDoc(refDocRef, {
        completedRidesCount: completedCount,
        rewardCredited: false,
        status: completedCount >= 1 ? 'in_progress' : 'pending',
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        console.warn('Could not update referral progress:', err);
      });
    }

    await setDoc(doc(db, 'notifications', `refprog_${targetUid}`), {
      recipientUid: referral.referrerUid,
      title: `Referral Progress · ${referral.referredName} (${completedCount}/2)`.slice(0, 140),
      message: `${referral.referredName} completed ${completedCount}/2 rides. ${updatedMeta}`.slice(
        0,
        400
      ),
      category: 'referral_signup',
      relatedRideId: targetUid,
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => undefined);

    await setDoc(boundRef, {
      recipientUid: targetUid,
      title: `Referral Progress (${completedCount}/2)`,
      message: `Complete ${2 - completedCount} more ride to unlock +50 Welcome Coins! ${updatedMeta}`.slice(
        0,
        400
      ),
      category: 'referral_bound',
      relatedRideId: targetUid,
      read: true,
      createdAt: serverTimestamp(),
    }).catch(() => undefined);
    return;
  }

  // Completed 2/2 rides -> Atomically mark rewardCredited=true & credit BOTH wallets once!
  const referrerMsg = `🪙 ${referral.referredName} completed 2/2 rides! +100 Coins added to your wallet!`;
  const welcomeMsg = `🪙 Congrats! You completed 2/2 rides — +50 Welcome Coins added!`;
  let didCreditNow = false;

  try {
    await runTransaction(db, async (tx) => {
      if (hasCanonicalRefDoc) {
        const latestRef = await tx.get(refDocRef);
        if (!latestRef.exists()) return;
        const latestData = latestRef.data() as Record<string, unknown>;
        if (Boolean(latestData.rewardCredited)) return;
      }

      tx.set(referrerCreditRef, {
        recipientUid: referral!.referrerUid,
        title: '🪙 +100 Referral Coins Added!',
        message: `${referrerMsg} ${encodeCoinMeta({
          amount: 100,
          kind: 'referrer_bonus',
          relatedUserUid: targetUid,
        })}`.slice(0, 400),
        category: 'coins_credit',
        relatedRideId: targetUid,
        read: false,
        createdAt: serverTimestamp(),
      });

      tx.set(welcomeRef, {
        recipientUid: targetUid,
        title: '🪙 +50 Welcome Coins Added!',
        message: `${welcomeMsg} ${encodeCoinMeta({
          amount: 50,
          kind: 'welcome_bonus',
          relatedUserUid: referral!.referrerUid,
        })}`.slice(0, 400),
        category: 'coins_credit',
        relatedRideId: targetUid,
        read: false,
        createdAt: serverTimestamp(),
      });

      if (hasCanonicalRefDoc) {
        tx.update(refDocRef, {
          completedRidesCount: 2,
          rewardCredited: true,
          status: 'completed',
          updatedAt: serverTimestamp(),
        });
      }
      didCreditNow = true;
    });
  } catch (err) {
    console.warn('Atomic referral payout transaction failed:', err);
    return;
  }

  if (!didCreditNow) return;

  // Mirror progress docs for backward compatibility
  await setDoc(doc(db, 'notifications', `refprog_${targetUid}`), {
    recipientUid: referral.referrerUid,
    title: `Referral Completed · ${referral.referredName}`.slice(0, 140),
    message: `${referral.referredName} completed 2/2 rides! +100 Coins Earned. ${updatedMeta}`.slice(
      0,
      400
    ),
    category: 'referral_signup',
    relatedRideId: targetUid,
    read: false,
    createdAt: serverTimestamp(),
  }).catch(() => undefined);

  await setDoc(boundRef, {
    recipientUid: targetUid,
    title: 'Referral Completed · Coins Credited',
    message: `Completed • Coins Credited (+50 Welcome Coins). ${updatedMeta}`.slice(0, 400),
    category: 'referral_bound',
    relatedRideId: targetUid,
    read: true,
    createdAt: serverTimestamp(),
  }).catch(() => undefined);

  // Send background push alerts to BOTH Referrer & Referred User
  void triggerBackgroundPush({
    title: '🪙 +100 Referral Coins Added!',
    body: referrerMsg,
    url: '/?section=refer_earn',
    tag: `ref-credit-${targetUid}-referrer`,
    recipientUids: [referral.referrerUid],
  });
  void triggerBackgroundPush({
    title: '🪙 +50 Welcome Coins Added!',
    body: welcomeMsg,
    url: '/?section=refer_earn',
    tag: `ref-credit-${targetUid}-welcome`,
    recipientUids: [targetUid],
  });
}

export async function checkAndCreditReferralOnTripComplete(trip: TripRecord): Promise<void> {
  const uniqueUids = Array.from(new Set([trip.providerUid, trip.posterUid].filter(Boolean)));
  for (const uid of uniqueUids) {
    await checkAndCreditReferralForUser(uid).catch(() => undefined);
  }
}

// ------------------------------------------------------------------
// Admin Operations
// ------------------------------------------------------------------
export async function fetchAdminOverviewData(): Promise<{
  users: AppUser[];
  agencies: Agency[];
  drivers: DriverProfile[];
  vehicles: Vehicle[];
  rides: RideRequirement[];
  offers: VehicleOffer[];
  trips: TripRecord[];
  verifications: UserVerificationRequest[];
  complaints: ComplaintRecord[];
  logs: ActivityLogEntry[];
  referrals: ReferralRecord[];
  coinCredits: CoinHistoryEntry[];
  payments: PaymentRecord[];
  onlineDriversCount: number;
}> {
  try {
    const [
      usersSnap,
      agenciesSnap,
      driversSnap,
      vehiclesSnap,
      ridesSnap,
      offersSnap,
      tripsSnap,
      verifSnap,
      compSnap,
      logsSnap,
      notifsSnap,
      paymentsSnap,
      referralsSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'agencies'), limit(100))),
      getDocs(query(collection(db, 'driver_profiles'), limit(100))),
      getDocs(query(collection(db, 'vehicles'), limit(100))),
      getDocs(query(collection(db, 'ride_requirements'), limit(100))),
      getDocs(query(collection(db, 'vehicle_offers'), limit(100))),
      getDocs(query(collection(db, 'trips'), limit(100))),
      getDocs(query(collection(db, 'user_verifications'), limit(100))),
      getDocs(query(collection(db, 'complaints'), limit(100))),
      getDocs(query(collection(db, 'activity_logs'), limit(100))),
      getDocs(query(collection(db, 'notifications'), limit(200))),
      getDocs(query(collection(db, 'payment_records'), limit(200))),
      getDocs(query(collection(db, 'referrals'), limit(200))).catch(() => null),
    ]);

    const allNotifs = notifsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as AppNotification),
    }));
    const legacyReferrals = allNotifs
      .filter((n) => n.category === 'referral_signup')
      .map(parseReferralRecordFromNotif)
      .filter((r): r is ReferralRecord => Boolean(r));
    const canonicalReferrals = referralsSnap
      ? referralsSnap.docs.map((d) => docToReferralRecord(d.id, d.data() as Record<string, unknown>))
      : [];
    const referralMap = new Map<string, ReferralRecord>();
    legacyReferrals.forEach((r) => referralMap.set(r.referredUid, r));
    canonicalReferrals.forEach((r) => referralMap.set(r.referredUid, r));
    const referrals = Array.from(referralMap.values());
    const coinCredits = allNotifs
      .filter((n) => n.category === 'coins_credit')
      .map(parseCoinEntryFromNotif)
      .filter((c): c is CoinHistoryEntry => Boolean(c));

    const allAgencies = agenciesSnap.docs.map((d) => d.data() as Agency);
    const onlineDriversCount = allAgencies.filter(
      (a) =>
        a.registrationNumber === REFERRAL_INDEX_TAG &&
        a.state === 'driver' &&
        a.address !== 'DUTY:OFFLINE'
    ).length;

    return {
      users: usersSnap.docs.map((d) => d.data() as AppUser),
      agencies: allAgencies.filter((a) => a.registrationNumber !== REFERRAL_INDEX_TAG),
      drivers: driversSnap.docs.map((d) => d.data() as DriverProfile),
      vehicles: vehiclesSnap.docs.map((d) => d.data() as Vehicle),
      rides: ridesSnap.docs.map((d) => d.data() as RideRequirement),
      offers: offersSnap.docs.map((d) => d.data() as VehicleOffer),
      trips: tripsSnap.docs.map((d) => d.data() as TripRecord),
      verifications: verifSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as UserVerificationRequest),
      })),
      complaints: compSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as ComplaintRecord),
      })),
      logs: logsSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as ActivityLogEntry) }))
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        }),
      referrals,
      coinCredits,
      payments: paymentsSnap.docs.map((d) => ({
        ...(d.data() as PaymentRecord),
        id: d.id,
      })),
      onlineDriversCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_overview');
  }
}

export async function adminUpdateUserVerification(input: {
  targetUid: string;
  role: 'supervisor' | 'driver' | 'admin';
  status: VerificationStatus;
  reviewNotes?: string;
  admin: AppUser;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', input.targetUid), {
      verificationStatus: input.status,
      updatedAt: serverTimestamp(),
    });

    if (input.role === 'supervisor') {
      const agencyRef = doc(db, 'agencies', `agency_${input.targetUid}`);
      const agencySnap = await getDoc(agencyRef);
      if (agencySnap.exists()) {
        await updateDoc(agencyRef, {
          verificationStatus: input.status,
          updatedAt: serverTimestamp(),
        });
      }
    } else if (input.role === 'driver') {
      const driverRef = doc(db, 'driver_profiles', input.targetUid);
      const driverSnap = await getDoc(driverRef);
      if (driverSnap.exists()) {
        await updateDoc(driverRef, {
          verificationStatus: input.status,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const verifRef = doc(db, 'user_verifications', input.targetUid);
    const verifSnap = await getDoc(verifRef);
    if (verifSnap.exists()) {
      await updateDoc(
        verifRef,
        cleanObj({
          status: input.status,
          reviewNotes: input.reviewNotes?.trim(),
          reviewedAt: serverTimestamp(),
        })
      );
    }

    await createNotification({
      recipientUid: input.targetUid,
      title: `Account Verification: ${input.status.toUpperCase()}`,
      message: `Your account verification status was updated to "${input.status}"${input.reviewNotes ? `: ${input.reviewNotes}` : '.'}`,
      category: 'verification',
    });

    await logActivity({
      actorUid: input.admin.uid,
      actorName: input.admin.fullName,
      actorRole: 'admin',
      action: 'USER_VERIFICATION_UPDATED',
      entityType: 'user',
      entityId: input.targetUid,
      details: `Set status to ${input.status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${input.targetUid}`);
  }
}

export async function adminVerifyVehicle(
  vehicleId: string,
  status: 'verified' | 'rejected',
  admin: AppUser
): Promise<void> {
  try {
    await updateDoc(doc(db, 'vehicles', vehicleId), {
      verificationStatus: status,
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: admin.uid,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'VEHICLE_VERIFICATION_UPDATED',
      entityType: 'vehicle',
      entityId: vehicleId,
      details: `Set vehicle verification to ${status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vehicles/${vehicleId}`);
  }
}

export async function adminUpdateComplaint(
  complaintId: string,
  status: ComplaintRecord['status'],
  adminNotes: string,
  admin: AppUser
): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'complaints', complaintId),
      cleanObj({
        status,
        adminNotes: adminNotes.trim(),
        updatedAt: serverTimestamp(),
      })
    );
    await logActivity({
      actorUid: admin.uid,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'COMPLAINT_UPDATED',
      entityType: 'complaint',
      entityId: complaintId,
      details: `Marked complaint ${status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `complaints/${complaintId}`);
  }
}

export async function adminSeedSampleNetworkData(admin: AppUser): Promise<void> {
  const sampleRide1Id = 'ride_sample_hyd_airport_01';
  const sampleRide2Id = 'ride_sample_hyd_wgl_02';
  const sampleVehId = 'veh_sample_innova_01';

  try {
    const existing = await getDoc(doc(db, 'ride_requirements', sampleRide1Id));
    if (existing.exists()) {
      return;
    }

    // 1. Sample Ride 1 (Parent first)
    await setDoc(doc(db, 'ride_requirements', sampleRide1Id), {
      id: sampleRide1Id,
      rideCode: 'BS-2026-1041',
      posterUid: admin.uid,
      agencyName: 'Deccan Corporate Travels',
      supervisorName: 'Rajesh Kulkarni',
      supervisorMobile: '9849011223',
      startingCity: 'Hyderabad',
      destinationCity: 'Shamshabad Airport (RGIA)',
      mainPickupLocation: 'Ameerpet Metro Hub',
      finalDropLocation: 'RGIA Departure Terminal Gate 3',
      travelDate: '2026-12-18',
      reportingTime: '06:00 AM',
      expectedArrivalTime: '07:45 AM',
      passengerCount: 4,
      vehiclesRequired: 1,
      vehicleType: 'SUV',
      luggageRequirements: '4 check-in suitcases + 4 cabin bags',
      specialInstructions: 'Multi-point corporate executive pickup; please arrive 15 mins early.',
      paymentType: 'Online payment',
      expectedPaymentAmount: 3200,
      paymentNotes: 'NEFT / UPI settlement within 24 hours of trip completion',
      paymentResponsibility: 'Deccan Corporate Travels (Requesting Agency)',
      consentConfirmed: true,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const batch1 = writeBatch(db);
    const paxList = [
      { name: 'Ramesh', mobile: '9848011101', pickup: 'Ameerpet', landmark: 'Near Metro Pillar A1042' },
      { name: 'Suresh', mobile: '9848011102', pickup: 'Kukatpally', landmark: 'Forum Mall Main Gate' },
      { name: 'Priya', mobile: '9848011103', pickup: 'Miyapur', landmark: 'Miyapur X Roads Bus Bay' },
      { name: 'Kiran', mobile: '9848011104', pickup: 'Gachibowli', landmark: 'DLF Cyber City Gate 1' },
    ];
    batch1.set(doc(db, 'ride_requirements', sampleRide1Id, 'pickup_locations', 'stop_0'), {
      rideId: sampleRide1Id,
      posterUid: admin.uid,
      locationName: 'Ameerpet Metro Hub (Hyderabad)',
      stopOrder: 0,
      stopType: 'origin',
      createdAt: serverTimestamp(),
    });
    paxList.forEach((p, i) => {
      batch1.set(doc(db, 'ride_requirements', sampleRide1Id, 'passengers', `pax_${i + 1}`), {
        rideId: sampleRide1Id,
        posterUid: admin.uid,
        sequenceOrder: i + 1,
        name: p.name,
        mobile: p.mobile,
        pickupLocation: p.pickup,
        dropLocation: 'Shamshabad Airport (RGIA)',
        pickupLandmark: p.landmark,
        createdAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'ride_requirements', sampleRide1Id, 'pickup_locations', `stop_${i + 1}`), {
        rideId: sampleRide1Id,
        posterUid: admin.uid,
        passengerName: p.name,
        locationName: p.pickup,
        landmark: p.landmark,
        stopOrder: i + 1,
        stopType: 'pickup',
        createdAt: serverTimestamp(),
      });
    });
    batch1.set(doc(db, 'ride_requirements', sampleRide1Id, 'pickup_locations', 'stop_5'), {
      rideId: sampleRide1Id,
      posterUid: admin.uid,
      locationName: 'RGIA Departure Terminal Gate 3',
      stopOrder: 5,
      stopType: 'destination',
      createdAt: serverTimestamp(),
    });
    await batch1.commit();

    // 2. Sample Ride 2
    await setDoc(doc(db, 'ride_requirements', sampleRide2Id), {
      id: sampleRide2Id,
      rideCode: 'BS-2026-1042',
      posterUid: admin.uid,
      agencyName: 'Southern Fleet Solutions',
      supervisorName: 'Ananya Deshmukh',
      supervisorMobile: '9985022441',
      startingCity: 'Hyderabad',
      destinationCity: 'Warangal',
      mainPickupLocation: 'Secunderabad Railway Station',
      finalDropLocation: 'NIT Warangal Main Campus',
      travelDate: '2026-12-19',
      reportingTime: '08:30 AM',
      passengerCount: 2,
      vehiclesRequired: 1,
      vehicleType: 'Sedan',
      luggageRequirements: '2 medium trolley bags',
      specialInstructions: 'Outstation day-return requirement.',
      paymentType: 'Spot payment',
      expectedPaymentAmount: 4800,
      paymentNotes: '50% advance at pickup, 50% on drop',
      paymentResponsibility: 'Southern Fleet Solutions',
      consentConfirmed: true,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'vehicles', sampleVehId), {
      id: sampleVehId,
      ownerUid: admin.uid,
      registrationNumber: 'TS09UB4421',
      model: 'Toyota Innova Crysta',
      vehicleType: 'MUV',
      seatingCapacity: 7,
      availabilityStatus: 'Available',
      rcNumber: 'RC-TS09-884210',
      insuranceInfo: 'Comprehensive valid thru Oct 2027',
      permitInfo: 'All-India Tourist Permit',
      verificationStatus: 'verified',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logActivity({
      actorUid: admin.uid,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'SAMPLE_NETWORK_SEEDED',
      entityType: 'system',
      entityId: sampleRide1Id,
      details: 'Initialized 2 sample ride requirements and 1 verified vehicle.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed_sample_network');
  }
}
