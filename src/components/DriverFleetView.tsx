import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CarFront, CheckCircle2, FileText, Plus, Trash2, UserCircle } from 'lucide-react';
import {
  getPushPermissionState,
  sendTestPushNotification,
  subscribeUserToPush,
} from '../lib/webPush';
import {
  VEHICLE_TYPES,
  type AppUser,
  type DriverProfile,
  type Vehicle,
  type VehicleAvailabilityStatus,
  type VehicleDocument,
  type VehicleType,
} from '../types/fleet';
import {
  addVehicleDocument,
  createVehicle,
  deleteVehicle,
  getDriverProfile,
  getMyVehicleDocuments,
  savePushSubscription,
  updateDriverProfile,
  updateOwnUserProfile,
  updateVehicle,
} from '../services/fleetService';

interface DriverFleetViewProps {
  currentUser: AppUser;
  vehicles: Vehicle[];
  mode: 'vehicles' | 'profile';
  onRefresh: () => Promise<void>;
}

const AVAILABILITY_STATES: VehicleAvailabilityStatus[] = [
  'Available',
  'On Trip',
  'Unavailable',
  'Under Maintenance',
];

export const DriverFleetView: React.FC<DriverFleetViewProps> = ({
  currentUser,
  vehicles,
  mode,
  onRefresh,
}) => {
  const [docs, setDocs] = useState<VehicleDocument[]>([]);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [vehForm, setVehForm] = useState({
    registrationNumber: '',
    model: '',
    vehicleType: 'SUV' as VehicleType,
    seatingCapacity: '6',
    availabilityStatus: 'Available' as VehicleAvailabilityStatus,
    rcNumber: '',
    insuranceInfo: '',
    permitInfo: '',
    photoUrl: '',
  });
  const [docForm, setDocForm] = useState({
    vehicleId: '',
    docType: 'RC' as VehicleDocument['docType'],
    docNumber: '',
    expiryDate: '',
    notes: '',
  });

  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [profileForm, setProfileForm] = useState({
    fullName: currentUser.fullName,
    mobile: currentUser.mobile,
    city: currentUser.city || '',
    state: currentUser.state || '',
    agencyName: currentUser.agencyName || '',
    licenceNumber: '',
    experienceYears: '3',
    licenceDocumentRef: '',
  });
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const loadExtras = async () => {
      const [myDocs, drv] = await Promise.all([
        getMyVehicleDocuments(currentUser.uid),
        currentUser.role === 'driver' ? getDriverProfile(currentUser.uid) : Promise.resolve(null),
      ]);
      setDocs(myDocs);
      if (drv) {
        setDriverProfile(drv);
        setProfileForm((prev) => ({
          ...prev,
          city: drv.residentialCity,
          licenceNumber: drv.licenceNumber || '',
          experienceYears: String(drv.experienceYears),
          licenceDocumentRef: drv.licenceDocumentRef || '',
        }));
      }
    };
    void loadExtras();
  }, [currentUser]);

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner('');
    try {
      await createVehicle({
        ownerUid: currentUser.uid,
        registrationNumber: vehForm.registrationNumber,
        model: vehForm.model,
        vehicleType: vehForm.vehicleType,
        seatingCapacity: Number(vehForm.seatingCapacity),
        availabilityStatus: vehForm.availabilityStatus,
        rcNumber: vehForm.rcNumber,
        insuranceInfo: vehForm.insuranceInfo,
        permitInfo: vehForm.permitInfo,
        photoUrl: vehForm.photoUrl,
        autoVerify: true,
      });
      setShowAddVehicle(false);
      setVehForm({
        registrationNumber: '',
        model: '',
        vehicleType: 'SUV',
        seatingCapacity: '6',
        availabilityStatus: 'Available',
        rcNumber: '',
        insuranceInfo: '',
        permitInfo: '',
        photoUrl: '',
      });
      setBanner('Vehicle added and ready for ride offers.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAvailabilityChange = async (
    vehicleId: string,
    availabilityStatus: VehicleAvailabilityStatus
  ) => {
    await updateVehicle(vehicleId, { availabilityStatus });
    await onRefresh();
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docForm.vehicleId || !docForm.docNumber.trim()) return;
    setBusy(true);
    try {
      await addVehicleDocument({
        vehicleId: docForm.vehicleId,
        ownerUid: currentUser.uid,
        docType: docForm.docType,
        docNumber: docForm.docNumber,
        expiryDate: docForm.expiryDate,
        notes: docForm.notes,
      });
      setDocForm({
        vehicleId: '',
        docType: 'RC',
        docNumber: '',
        expiryDate: '',
        notes: '',
      });
      setDocs(await getMyVehicleDocuments(currentUser.uid));
      setBanner('Vehicle compliance document recorded.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner('');
    try {
      await updateOwnUserProfile(currentUser.uid, {
        fullName: profileForm.fullName,
        mobile: profileForm.mobile,
        city: profileForm.city,
        state: profileForm.state,
        agencyName: profileForm.agencyName,
      });
      if (currentUser.role === 'driver' && driverProfile) {
        await updateDriverProfile(currentUser.uid, {
          fullName: profileForm.fullName,
          mobile: profileForm.mobile,
          residentialCity: profileForm.city,
          licenceNumber: profileForm.licenceNumber,
          experienceYears: Number(profileForm.experienceYears) || 0,
          licenceDocumentRef: profileForm.licenceDocumentRef,
        });
      }
      setBanner('Profile updated successfully.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'profile') {
    return (
      <div className="max-w-3xl space-y-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">
            {currentUser.role === 'driver' ? 'My Driver Profile' : 'Supervisor & Company Profile'}
          </h1>
        </div>

        {banner && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-2.5 text-xs sm:text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{banner}</span>
          </motion.div>
        )}

        <motion.form
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          onSubmit={handleSaveProfile}
          className="surface-card rounded-xl overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#0A192F]/[0.035] via-sky-50/40 to-transparent border-b border-slate-100 flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#0A192F] to-[#0284C7] text-white flex items-center justify-center shrink-0">
              <UserCircle className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0F172A] truncate">{currentUser.fullName}</p>
              <p className="text-[11px] text-slate-500 capitalize truncate">
                {currentUser.role} · {currentUser.email}
              </p>
            </div>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={profileForm.fullName}
                  onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                  className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  required
                  value={profileForm.mobile}
                  onChange={(e) => setProfileForm({ ...profileForm, mobile: e.target.value })}
                  className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-0.5">Email</label>
                <input
                  type="email"
                  readOnly
                  value={currentUser.email}
                  className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-0.5">City</label>
                <input
                  type="text"
                  value={profileForm.city}
                  onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                  className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm input-field"
                />
              </div>
            </div>

            {currentUser.role !== 'driver' ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                    Company Name
                  </label>
                  <input
                    type="text"
                    value={profileForm.agencyName}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, agencyName: e.target.value })
                    }
                    placeholder="Enter your Company Name"
                    className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm input-field"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-0.5">State</label>
                  <input
                    type="text"
                    value={profileForm.state}
                    onChange={(e) => setProfileForm({ ...profileForm, state: e.target.value })}
                    className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm input-field"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                    Driving Licence # (Optional)
                  </label>
                  <input
                    type="text"
                    value={profileForm.licenceNumber}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, licenceNumber: e.target.value })
                    }
                    placeholder="Optional"
                    className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm input-field"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                    Experience (Years)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={profileForm.experienceYears}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, experienceYears: e.target.value })
                    }
                    className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm font-mono-num input-field"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                    Licence Doc Ref
                  </label>
                  <input
                    type="text"
                    value={profileForm.licenceDocumentRef}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, licenceDocumentRef: e.target.value })
                    }
                    className="w-full min-h-[34px] px-2.5 py-1 text-xs sm:text-sm input-field"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <p className="font-semibold text-[#0F172A]">🔔 Background Push Alerts</p>
                  <p className="text-[11px] text-slate-500">
                    {getPushPermissionState() === 'granted'
                      ? 'Notifications enabled on this device.'
                      : 'Get lock-screen ride alerts with sound.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await subscribeUserToPush(currentUser, savePushSubscription);
                      setBanner(res.message);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-[#0284C7] bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100 whitespace-nowrap"
                  >
                    {getPushPermissionState() === 'granted'
                      ? '🔔 Push Alerts Active · Re-sync'
                      : '🔔 Enable Push Alerts'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await sendTestPushNotification(currentUser);
                      setBanner(res.message);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
                  >
                    📲 Send Test Push
                  </button>
                </div>
              </div>
              {getPushPermissionState() !== 'granted' && (
                <p className="text-[11px] leading-snug text-slate-600">
                  For lock-screen alerts, install BandiShuru to your Home Screen first, then tap{' '}
                  <strong>Enable Push Alerts</strong>.
                </p>
              )}
            </div>

            <div className="pt-1">
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-lg hover:opacity-95 shadow-sm"
              >
                {busy ? 'Saving...' : 'Save Profile'}
              </motion.button>
            </div>
          </div>
        </motion.form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">My Registered Vehicles</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Register multiple vehicles, attach RC/Insurance/Permit records, and manage availability.
          </p>
        </div>
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => setShowAddVehicle(!showAddVehicle)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#0284C7] rounded-xl hover:opacity-95 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Register Vehicle
        </motion.button>
      </div>

      {banner && (
        <div className="p-3.5 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{banner}</span>
        </div>
      )}

      <AnimatePresence>
        {showAddVehicle && (
          <motion.form
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            onSubmit={handleAddVehicle}
            className="surface-card rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-[#0F172A]">Add Vehicle to Fleet</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Registration Number *
                </label>
                <input
                  type="text"
                  required
                  value={vehForm.registrationNumber}
                  onChange={(e) =>
                    setVehForm({ ...vehForm, registrationNumber: e.target.value })
                  }
                  placeholder="TS09UB4421"
                  className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Model *
                </label>
                <input
                  type="text"
                  required
                  value={vehForm.model}
                  onChange={(e) => setVehForm({ ...vehForm, model: e.target.value })}
                  placeholder="Toyota Innova Crysta"
                  className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Type *
                </label>
                <select
                  value={vehForm.vehicleType}
                  onChange={(e) =>
                    setVehForm({ ...vehForm, vehicleType: e.target.value as VehicleType })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                >
                  {VEHICLE_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {vt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Seating Capacity *
                </label>
                <input
                  type="number"
                  min={1}
                  max={80}
                  required
                  value={vehForm.seatingCapacity}
                  onChange={(e) => setVehForm({ ...vehForm, seatingCapacity: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">RC Number</label>
                <input
                  type="text"
                  value={vehForm.rcNumber}
                  onChange={(e) => setVehForm({ ...vehForm, rcNumber: e.target.value })}
                  placeholder="RC document number"
                  className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Insurance Details
                </label>
                <input
                  type="text"
                  value={vehForm.insuranceInfo}
                  onChange={(e) => setVehForm({ ...vehForm, insuranceInfo: e.target.value })}
                  placeholder="Policy # / Expiry"
                  className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Permit Details
                </label>
                <input
                  type="text"
                  value={vehForm.permitInfo}
                  onChange={(e) => setVehForm({ ...vehForm, permitInfo: e.target.value })}
                  placeholder="All-India / State Permit"
                  className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Photo Link (Optional)
                </label>
                <input
                  type="text"
                  value={vehForm.photoUrl}
                  onChange={(e) => setVehForm({ ...vehForm, photoUrl: e.target.value })}
                  placeholder="Document / photo reference URL"
                  className="w-full min-h-[42px] px-3 py-2 text-sm input-field"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddVehicle(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-xl hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#0A192F] to-[#0284C7] rounded-xl shadow-sm"
              >
                {busy ? 'Saving...' : 'Save Vehicle'}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {vehicles.length === 0 ? (
        <div className="surface-card rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center mx-auto mb-3">
            <CarFront className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-[#0F172A] mb-1">No vehicles registered yet</h3>
          <p className="text-sm text-slate-500">
            Add your vehicle details and compliance numbers to start submitting verified offers.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {vehicles.map((v, idx) => (
            <motion.div
              key={v.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: Math.min(idx * 0.04, 0.2) }}
              whileHover={{ y: -2 }}
              className="surface-card rounded-2xl overflow-hidden flex flex-col justify-between hover:border-sky-300/80 transition-all"
            >
              <div>
                <div className="px-5 py-4 bg-gradient-to-r from-[#0A192F]/[0.03] via-sky-50/40 to-transparent border-b border-slate-100 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#0A192F]">
                      {v.model} ·{' '}
                      <span className="font-mono-num text-[#0284C7]">
                        {v.registrationNumber}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {v.vehicleType} · {v.seatingCapacity} Seats
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize ${
                      v.verificationStatus === 'verified'
                        ? 'text-emerald-700'
                        : v.verificationStatus === 'rejected'
                        ? 'text-red-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {v.verificationStatus}
                  </span>
                </div>

                <div className="p-5 text-xs text-slate-600 space-y-1.5">
                  <p>
                    <span className="text-slate-400 font-medium">RC:</span>{' '}
                    {v.rcNumber || 'Not listed'}
                  </p>
                  <p>
                    <span className="text-slate-400 font-medium">Insurance:</span>{' '}
                    {v.insuranceInfo || 'Not listed'}
                  </p>
                  <p>
                    <span className="text-slate-400 font-medium">Permit:</span>{' '}
                    {v.permitInfo || 'Not listed'}
                  </p>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50/75 border-t border-slate-100 flex items-center justify-between gap-3">
                <select
                  value={v.availabilityStatus}
                  onChange={(e) =>
                    handleAvailabilityChange(
                      v.id,
                      e.target.value as VehicleAvailabilityStatus
                    )
                  }
                  className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-xl"
                >
                  {AVAILABILITY_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteVehicle(v.id);
                    await onRefresh();
                  }}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-xl"
                  title="Remove vehicle"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Vehicle Compliance Documents */}
      {vehicles.length > 0 && (
        <section className="surface-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <FileText className="w-4 h-4 text-[#0A192F]" />
            <h2 className="text-base font-semibold text-[#0F172A]">
              Vehicle Compliance Documents
            </h2>
          </div>

          <form onSubmit={handleAddDocument} className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <select
              required
              value={docForm.vehicleId}
              onChange={(e) => setDocForm({ ...docForm, vehicleId: e.target.value })}
              className="px-3 py-2 text-sm input-field"
            >
              <option value="">Select vehicle</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNumber}
                </option>
              ))}
            </select>
            <select
              value={docForm.docType}
              onChange={(e) =>
                setDocForm({
                  ...docForm,
                  docType: e.target.value as VehicleDocument['docType'],
                })
              }
              className="px-3 py-2 text-sm input-field"
            >
              <option value="RC">RC</option>
              <option value="Insurance">Insurance</option>
              <option value="Permit">Permit</option>
              <option value="Fitness">Fitness</option>
              <option value="Licence">Licence</option>
            </select>
            <input
              type="text"
              required
              value={docForm.docNumber}
              onChange={(e) => setDocForm({ ...docForm, docNumber: e.target.value })}
              placeholder="Document # *"
              className="px-3 py-2 text-sm input-field"
            />
            <input
              type="date"
              value={docForm.expiryDate}
              onChange={(e) => setDocForm({ ...docForm, expiryDate: e.target.value })}
              className="px-3 py-2 text-sm input-field"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C52] rounded-xl"
            >
              Add Document
            </button>
          </form>

          {docs.length > 0 && (
            <div className="divide-y divide-slate-100 text-xs">
              {docs.map((d) => (
                <div key={d.id} className="py-2.5 flex items-center justify-between">
                  <span>
                    <strong>{d.docType}</strong> · {d.docNumber}
                  </span>
                  <span className="font-mono-num text-slate-500">
                    Expires: {d.expiryDate || '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
