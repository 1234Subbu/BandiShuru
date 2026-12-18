import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Ban,
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { BrandConfig } from '../config/brand';
import type {
  ActivityLogEntry,
  Agency,
  AppUser,
  ComplaintRecord,
  DriverProfile,
  RideRequirement,
  TripRecord,
  UserVerificationRequest,
  Vehicle,
  VehicleOffer,
} from '../types/fleet';
import {
  adminSeedSampleNetworkData,
  adminUpdateComplaint,
  adminUpdateUserVerification,
  adminVerifyVehicle,
  fetchAdminOverviewData,
  saveBrandConfig,
} from '../services/fleetService';
import { formatFirestoreTime } from '../lib/firebase';

interface AdminDashboardProps {
  currentUser: AppUser;
  brand: BrandConfig;
  onBrandUpdated: (b: BrandConfig) => void;
  onRefreshParent: () => Promise<void>;
  onOpenRide: (ride: RideRequirement) => void;
}

type AdminTab =
  | 'verifications'
  | 'users_agencies'
  | 'vehicles'
  | 'rides_offers'
  | 'complaints'
  | 'logs'
  | 'settings';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  brand,
  onBrandUpdated,
  onRefreshParent,
  onOpenRide,
}) => {
  const [tab, setTab] = useState<AdminTab>('verifications');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');
  const [data, setData] = useState<{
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
  }>({
    users: [],
    agencies: [],
    drivers: [],
    vehicles: [],
    rides: [],
    offers: [],
    trips: [],
    verifications: [],
    complaints: [],
    logs: [],
  });

  const [brandDraft, setBrandDraft] = useState<BrandConfig>(brand);
  const [seeding, setSeeding] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const res = await fetchAdminOverviewData();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const openRidesCount = data.rides.filter((r) =>
    ['open', 'offers_received'].includes(r.status)
  ).length;
  const acceptedRidesCount = data.rides.filter((r) => r.status === 'assigned').length;
  const completedRidesCount = data.rides.filter((r) => r.status === 'completed').length;
  const cancelledRidesCount = data.rides.filter((r) => r.status === 'cancelled').length;
  const pendingVerifCount = data.users.filter((u) => u.verificationStatus === 'pending').length;

  const handleUserStatus = async (
    user: AppUser,
    status: AppUser['verificationStatus'],
    notes?: string
  ) => {
    await adminUpdateUserVerification({
      targetUid: user.uid,
      role: user.role,
      status,
      reviewNotes: notes,
      admin: currentUser,
    });
    setBanner(`Updated ${user.fullName} to ${status}.`);
    await loadAll();
  };

  const handleSeed = async () => {
    setSeeding(true);
    setBanner('');
    try {
      await adminSeedSampleNetworkData(currentUser);
      setBanner('Sample network rides and verified vehicle seeded.');
      await loadAll();
      await onRefreshParent();
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveBrandConfig(brandDraft);
    onBrandUpdated(brandDraft);
    setBanner('Platform brand configuration saved.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Platform Administration Console</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Verify partner accounts, audit passenger contact access, monitor offers, and manage
            disputes.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeed}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0A192F] bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
          >
            <Database className="w-3.5 h-3.5" />
            {seeding ? 'Seeding...' : 'Seed Sample Rides'}
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-xl hover:bg-[#132C52]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div className="p-3.5 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{banner}</span>
        </div>
      )}

      {/* Executive KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Users</p>
          <p className="text-xl font-bold font-mono-num text-[#0A192F] mt-1">
            {data.users.length}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Agencies</p>
          <p className="text-xl font-bold font-mono-num text-[#0A192F] mt-1">
            {data.agencies.length}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Registered Drivers</p>
          <p className="text-xl font-bold font-mono-num text-[#0A192F] mt-1">
            {data.drivers.length}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Vehicles</p>
          <p className="text-xl font-bold font-mono-num text-[#0A192F] mt-1">
            {data.vehicles.length}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-amber-800">Pending Verifications</p>
          <p className="text-xl font-bold font-mono-num text-amber-700 mt-1">
            {pendingVerifCount}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Rides</p>
          <p className="text-xl font-bold font-mono-num text-[#0A192F] mt-1">
            {data.rides.length}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-emerald-800">Open Rides</p>
          <p className="text-xl font-bold font-mono-num text-emerald-700 mt-1">
            {openRidesCount}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-[#0284C7]">Accepted Rides</p>
          <p className="text-xl font-bold font-mono-num text-[#0284C7] mt-1">
            {acceptedRidesCount}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-600">Completed Rides</p>
          <p className="text-xl font-bold font-mono-num text-[#0A192F] mt-1">
            {completedRidesCount}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium text-red-700">Cancelled Rides</p>
          <p className="text-xl font-bold font-mono-num text-red-700 mt-1">
            {cancelledRidesCount}
          </p>
        </div>
      </div>

      {/* Segmented Navigation */}
      <div className="surface-card flex flex-wrap gap-1 p-1.5 rounded-2xl">
        {(
          [
            ['verifications', 'Verifications & Users'],
            ['users_agencies', 'Agencies & Drivers'],
            ['vehicles', 'Vehicles'],
            ['rides_offers', 'Rides & Offers'],
            ['complaints', 'Complaints'],
            ['logs', 'Activity & Audit Logs'],
            ['settings', 'Brand Settings'],
          ] as Array<[AdminTab, string]>
        ).map(([key, label]) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`relative z-10 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap ${
                active ? 'text-white' : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="adminTabIndicator"
                  transition={{ type: 'spring', stiffness: 440, damping: 35 }}
                  className="absolute inset-0 bg-[#0A192F] rounded-xl shadow-xs -z-10"
                />
              )}
              {label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="surface-card rounded-2xl p-8 h-48 animate-pulse" />
      ) : (
        <>
          {tab === 'verifications' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-xs text-slate-600">
                      <th className="py-3.5 px-4 font-semibold">User</th>
                      <th className="py-3.5 px-4 font-semibold">Role</th>
                      <th className="py-3.5 px-4 font-semibold">Organization / City</th>
                      <th className="py-3.5 px-4 font-semibold">Status</th>
                      <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.users.map((u) => (
                      <tr key={u.uid} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[#0F172A]">{u.fullName}</p>
                          <p className="text-xs text-slate-500">
                            {u.email} · {u.mobile}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 capitalize text-xs font-medium">{u.role}</td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          {u.agencyName || 'Independent'} · {u.city || '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`text-xs font-semibold capitalize ${
                              u.verificationStatus === 'verified'
                                ? 'text-emerald-700'
                                : u.verificationStatus === 'pending'
                                ? 'text-amber-700'
                                : 'text-red-700'
                            }`}
                          >
                            {u.verificationStatus}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                          {u.role !== 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleUserStatus(u, 'verified')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Verify
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUserStatus(u, 'rejected')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Reject
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUserStatus(u, 'suspended')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                Suspend
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'users_agencies' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="surface-card rounded-2xl p-5">
                <h3 className="text-base font-semibold text-[#0F172A] mb-3">
                  Registered Agencies ({data.agencies.length})
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {data.agencies.map((a) => (
                    <div key={a.id} className="py-3 flex justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm text-[#0F172A]">{a.name}</p>
                        <p className="text-slate-500">
                          {a.city}, {a.state} · Reg: {a.registrationNumber || 'N/A'}
                        </p>
                      </div>
                      <span className="font-semibold capitalize">{a.verificationStatus}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="surface-card rounded-2xl p-5">
                <h3 className="text-base font-semibold text-[#0F172A] mb-3">
                  Registered Drivers ({data.drivers.length})
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {data.drivers.map((d) => (
                    <div key={d.uid} className="py-3 flex justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm text-[#0F172A]">{d.fullName}</p>
                        <p className="text-slate-500">
                          {d.residentialCity} · DL: {d.licenceNumber || 'Not provided'} ·{' '}
                          {d.experienceYears} yrs
                        </p>
                      </div>
                      <span className="font-semibold capitalize">{d.verificationStatus}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'vehicles' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-xs text-slate-600">
                      <th className="py-3.5 px-4 font-semibold">Reg #</th>
                      <th className="py-3.5 px-4 font-semibold">Model &amp; Type</th>
                      <th className="py-3.5 px-4 font-semibold">Seats</th>
                      <th className="py-3.5 px-4 font-semibold">Compliance</th>
                      <th className="py-3.5 px-4 font-semibold">Status</th>
                      <th className="py-3.5 px-4 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.vehicles.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-3.5 px-4 font-mono-num font-semibold">
                          {v.registrationNumber}
                        </td>
                        <td className="py-3.5 px-4">
                          {v.model} ({v.vehicleType})
                        </td>
                        <td className="py-3.5 px-4 font-mono-num">{v.seatingCapacity}</td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          RC: {v.rcNumber || '—'} · Ins: {v.insuranceInfo || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold capitalize">
                          {v.verificationStatus}
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await adminVerifyVehicle(v.id, 'verified', currentUser);
                              await loadAll();
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await adminVerifyVehicle(v.id, 'rejected', currentUser);
                              await loadAll();
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg"
                          >
                            Reject
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'rides_offers' && (
            <div className="space-y-6">
              <div className="surface-card rounded-2xl p-5">
                <h3 className="text-base font-semibold text-[#0F172A] mb-3">
                  Ride Requirements ({data.rides.length})
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {data.rides.map((r) => (
                    <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-[#0F172A]">
                          {r.mainPickupLocation} → {r.finalDropLocation}
                        </p>
                        <p className="text-slate-500">
                          {r.agencyName} · {r.travelDate} {r.reportingTime} · {r.passengerCount} pax ·{' '}
                          {r.status}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenRide(r)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-[#0A192F] bg-slate-100 hover:bg-slate-200 rounded-xl"
                      >
                        Inspect Ride
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="surface-card rounded-2xl p-5">
                <h3 className="text-base font-semibold text-[#0F172A] mb-3">
                  Monitored Vehicle Offers ({data.offers.length})
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {data.offers.map((o) => (
                    <div key={o.id} className="py-3 flex justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm text-[#0F172A]">
                          {o.providerName} ({o.registrationNumber})
                        </p>
                        <p className="text-slate-500">
                          Driver: {o.driverName} ({o.driverContact}) · Quote: ₹
                          {o.expectedAmount.toLocaleString()}
                        </p>
                      </div>
                      <span className="font-semibold">{o.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'complaints' && (
            <div className="surface-card rounded-2xl p-5 space-y-3">
              <h3 className="text-base font-semibold text-[#0F172A]">
                Complaints &amp; Accuracy Reports ({data.complaints.length})
              </h3>
              {data.complaints.length === 0 ? (
                <p className="text-sm text-slate-500">No open complaints.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-sm">
                  {data.complaints.map((c) => (
                    <div key={c.id} className="py-3.5 flex flex-wrap justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#0F172A]">
                          {c.category} · <span className="text-xs text-slate-500">{c.status}</span>
                        </p>
                        <p className="text-xs text-slate-600 mt-1">{c.description}</p>
                        <p className="text-xs text-slate-400 mt-1">
                          Reported by {c.reporterName} · {formatFirestoreTime(c.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (c.id) {
                              await adminUpdateComplaint(c.id, 'resolved', 'Reviewed by admin', currentUser);
                              await loadAll();
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (c.id) {
                              await adminUpdateComplaint(c.id, 'dismissed', 'Dismissed by admin', currentUser);
                              await loadAll();
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'logs' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-600">
                      <th className="py-3 px-4 font-semibold">Timestamp</th>
                      <th className="py-3 px-4 font-semibold">Actor</th>
                      <th className="py-3 px-4 font-semibold">Action</th>
                      <th className="py-3 px-4 font-semibold">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.logs.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-2.5 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                          {formatFirestoreTime(l.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-[#0F172A]">
                          {l.actorName} ({l.actorRole})
                        </td>
                        <td className="py-2.5 px-4 font-mono-num text-[#0284C7]">{l.action}</td>
                        <td className="py-2.5 px-4 text-slate-600">{l.details || l.entityId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <form
              onSubmit={handleSaveBrand}
              className="surface-card rounded-2xl p-6 max-w-xl space-y-4"
            >
              <h3 className="text-base font-semibold text-[#0F172A]">
                Configurable Brand Settings
              </h3>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Platform Brand Name
                </label>
                <input
                  type="text"
                  required
                  value={brandDraft.brandName}
                  onChange={(e) => setBrandDraft({ ...brandDraft, brandName: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Support Email
                </label>
                <input
                  type="email"
                  required
                  value={brandDraft.supportEmail}
                  onChange={(e) =>
                    setBrandDraft({ ...brandDraft, supportEmail: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Support Phone
                </label>
                <input
                  type="text"
                  required
                  value={brandDraft.supportPhone}
                  onChange={(e) =>
                    setBrandDraft({ ...brandDraft, supportPhone: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm input-field"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C52] rounded-xl"
              >
                Save Brand Settings
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
};
