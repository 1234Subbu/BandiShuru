import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Database,
  Download,
  IndianRupee,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import type { BrandConfig } from '../config/brand';
import {
  extractEscortInfo,
  formatPaymentTypeLabel,
  formatTripStatusLabel,
  type ActivityLogEntry,
  type Agency,
  type AppUser,
  type CoinHistoryEntry,
  type ComplaintRecord,
  type DriverProfile,
  type PaymentRecord,
  type ReferralRecord,
  type RideRequirement,
  type TripRecord,
  type UserVerificationRequest,
  type Vehicle,
  type VehicleOffer,
} from '../types/fleet';
import {
  adminSeedSampleNetworkData,
  adminUpdateComplaint,
  adminUpdateUserVerification,
  adminVerifyVehicle,
  fetchAdminOverviewData,
  saveBrandConfig,
  updatePaymentStatus,
} from '../services/fleetService';
import { formatFirestoreTime } from '../lib/firebase';
import { AdminPasswordSecurityCard } from './AdminPasswordSecurityCard';

interface AdminDashboardProps {
  currentUser: AppUser;
  brand: BrandConfig;
  onBrandUpdated: (b: BrandConfig) => void;
  onRefreshParent: () => Promise<void>;
  onOpenRide: (ride: RideRequirement) => void;
}

type AdminTab =
  | 'users'
  | 'rides'
  | 'payments'
  | 'complaints'
  | 'referrals'
  | 'vehicles'
  | 'logs'
  | 'settings'
  | 'security';

type RideFilter = 'all' | 'live' | 'completed' | 'cancelled' | 'expired';

function isRideExpired(ride: RideRequirement): boolean {
  if (!['open', 'offers_received'].includes(ride.status)) return false;
  if (!ride.travelDate) return false;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;
  return ride.travelDate < todayStr;
}

function getTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  brand,
  onBrandUpdated,
  onRefreshParent,
  onOpenRide,
}) => {
  const [tab, setTab] = useState<AdminTab>('users');
  const [searchQuery, setSearchQuery] = useState('');
  const [rideFilter, setRideFilter] = useState<RideFilter>('all');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');
  const [complaintNotes, setComplaintNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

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
    referrals: ReferralRecord[];
    coinCredits: CoinHistoryEntry[];
    payments: PaymentRecord[];
    onlineDriversCount: number;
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
    referrals: [],
    coinCredits: [],
    payments: [],
    onlineDriversCount: 0,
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

  const q = searchQuery.trim().toLowerCase();
  const todayStr = getTodayStr();

  // Derived metrics
  const coinsByUser = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of data.coinCredits) {
      map[c.recipientUid] = (map[c.recipientUid] || 0) + c.amount;
    }
    return map;
  }, [data.coinCredits]);

  const rideStats = useMemo(() => {
    const pending = data.rides.filter(
      (r) => ['open', 'offers_received'].includes(r.status) && !isRideExpired(r)
    ).length;
    const active = data.rides.filter((r) => ['assigned', 'in_progress'].includes(r.status)).length;
    const completed = data.rides.filter((r) => r.status === 'completed').length;
    const expired = data.rides.filter(isRideExpired).length;
    const today = data.rides.filter((r) => r.travelDate === todayStr).length;
    return { pending, active, completed, expired, today, total: data.rides.length };
  }, [data.rides, todayStr]);

  const userStats = useMemo(() => {
    const drivers = data.users.filter((u) => u.role === 'driver').length;
    const supervisors = data.users.filter((u) => u.role === 'supervisor').length;
    const pending = data.users.filter((u) => u.verificationStatus === 'pending').length;
    return { total: data.users.length, drivers, supervisors, pending };
  }, [data.users]);

  const paymentStats = useMemo(() => {
    const totalVolume = data.payments.reduce((sum, p) => sum + (Number(p.agreedAmount) || 0), 0);
    const unsettledSpot = data.payments
      .filter(
        (p) =>
          p.status !== 'Paid' &&
          formatPaymentTypeLabel(p.paymentType, p.notes).toLowerCase().includes('spot')
      )
      .reduce((sum, p) => sum + (Number(p.agreedAmount) || 0), 0);
    const disputedCount = data.payments.filter((p) => p.status === 'Disputed').length;
    return { totalVolume, unsettledSpot, disputedCount };
  }, [data.payments]);

  const openComplaintsCount = useMemo(
    () =>
      data.complaints.filter((c) => c.status === 'open' || c.status === 'investigating').length +
      paymentStats.disputedCount,
    [data.complaints, paymentStats.disputedCount]
  );

  const totalCoinsIssued = useMemo(
    () => data.coinCredits.reduce((sum, c) => sum + c.amount, 0),
    [data.coinCredits]
  );

  // Driver cancel counts for today (flagging 2/day emergency cancel limit)
  const cancelsByActorToday = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of data.trips) {
      if (t.status === 'Cancelled' && t.travelDate === todayStr) {
        if (t.providerUid) map[t.providerUid] = (map[t.providerUid] || 0) + 1;
      }
    }
    return map;
  }, [data.trips, todayStr]);

  // Filtered lists
  const filteredUsers = useMemo(() => {
    if (!q) return data.users;
    return data.users.filter(
      (u) =>
        u.fullName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.mobile?.toLowerCase().includes(q) ||
        u.role?.toLowerCase().includes(q) ||
        u.agencyName?.toLowerCase().includes(q) ||
        u.city?.toLowerCase().includes(q)
    );
  }, [data.users, q]);

  const filteredRides = useMemo(() => {
    return data.rides.filter((r) => {
      const expired = isRideExpired(r);
      if (rideFilter === 'live' && !(['open', 'offers_received', 'assigned', 'in_progress'].includes(r.status) && !expired)) {
        return false;
      }
      if (rideFilter === 'completed' && r.status !== 'completed') return false;
      if (rideFilter === 'cancelled' && r.status !== 'cancelled') return false;
      if (rideFilter === 'expired' && !expired) return false;
      if (!q) return true;
      return (
        r.mainPickupLocation?.toLowerCase().includes(q) ||
        r.finalDropLocation?.toLowerCase().includes(q) ||
        r.supervisorName?.toLowerCase().includes(q) ||
        r.agencyName?.toLowerCase().includes(q) ||
        r.vehicleType?.toLowerCase().includes(q)
      );
    });
  }, [data.rides, rideFilter, q]);

  const filteredPayments = useMemo(() => {
    if (!q) return data.payments;
    return data.payments.filter(
      (p) =>
        p.requestingAgency?.toLowerCase().includes(q) ||
        p.providingEntity?.toLowerCase().includes(q) ||
        p.status?.toLowerCase().includes(q) ||
        p.rideCode?.toLowerCase().includes(q)
    );
  }, [data.payments, q]);

  const filteredReferrals = useMemo(() => {
    if (!q) return data.referrals;
    return data.referrals.filter(
      (r) =>
        r.referrerName?.toLowerCase().includes(q) ||
        r.referredName?.toLowerCase().includes(q) ||
        r.referralCode?.toLowerCase().includes(q)
    );
  }, [data.referrals, q]);

  // Actions
  const handleUserStatus = async (
    user: AppUser,
    status: AppUser['verificationStatus'],
    notes?: string
  ) => {
    setBusyId(user.uid);
    try {
      await adminUpdateUserVerification({
        targetUid: user.uid,
        role: user.role,
        status,
        reviewNotes: notes,
        admin: currentUser,
      });
      setBanner(`Updated ${user.fullName} to ${status}.`);
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleSettlePayment = async (p: PaymentRecord) => {
    if (!p.id) return;
    setBusyId(p.id);
    try {
      await updatePaymentStatus({
        payment: p,
        status: 'Paid',
        settlementDate: todayStr,
        notes: p.notes ? `${p.notes} · Resolved by Admin` : 'Resolved & settled by Admin',
        actor: currentUser,
      });
      setBanner(`Payment for ${p.providingEntity} marked as Settled.`);
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleExportPaymentsCsv = () => {
    const headers = [
      'Ride',
      'Company',
      'Provider',
      'Base Fare',
      'Escort Bonus',
      'Total Agreed',
      'Method',
      'Status',
      'Due Date',
    ];
    const rows = data.payments.map((p) => {
      const ride = data.rides.find((r) => r.id === p.rideId);
      const escort = extractEscortInfo(ride?.specialInstructions, ride?.paymentNotes);
      const base = ride ? ride.expectedPaymentAmount : p.agreedAmount;
      return [
        p.rideCode || p.rideId,
        p.requestingAgency,
        p.providingEntity,
        base,
        escort.escortAmount,
        p.agreedAmount,
        formatPaymentTypeLabel(p.paymentType, p.notes),
        p.status,
        p.dueDate || '',
      ]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bandishuru-payments-${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">Admin Dashboard</h1>
          <p className="text-xs text-slate-500">
            Real-time control center · {brand.brandName}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#0A192F] to-[#0284C7] rounded-xl hover:opacity-95 disabled:opacity-60"
          >
            <Database className="w-3.5 h-3.5" />
            {seeding ? 'Seeding...' : 'Seed Data'}
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div className="px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {/* Top Real-Time Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Rides Breakdown */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Active / Today&apos;s Rides
            </span>
            <span className="text-xs font-mono-num font-bold text-[#0284C7]">
              {rideStats.today} today
            </span>
          </div>
          <p className="text-2xl font-black font-mono-num text-[#0A192F]">
            {rideStats.active + rideStats.pending}
          </p>
          <div className="grid grid-cols-2 gap-1 text-[11px] font-mono-num text-slate-600 pt-1 border-t border-slate-100">
            <span>Pending: <strong className="text-amber-700">{rideStats.pending}</strong></span>
            <span>Active: <strong className="text-[#0284C7]">{rideStats.active}</strong></span>
            <span>Done: <strong className="text-emerald-700">{rideStats.completed}</strong></span>
            <span>Expired: <strong className="text-slate-500">{rideStats.expired}</strong></span>
          </div>
        </div>

        {/* 2. Users Breakdown */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Users
            </span>
            {userStats.pending > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                {userStats.pending} Pending
              </span>
            )}
          </div>
          <p className="text-2xl font-black font-mono-num text-[#0A192F] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#0284C7]" />
            {userStats.total}
          </p>
          <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-600 pt-1 border-t border-slate-100">
            <span>Drivers: <strong className="text-[#0A192F]">{userStats.drivers}</strong></span>
            <span className="text-emerald-700 font-bold">🟢 {data.onlineDriversCount} Online</span>
            <span>Sup: <strong className="text-[#0A192F]">{userStats.supervisors}</strong></span>
          </div>
        </div>

        {/* 3. Payment Volume & Unsettled Spot */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Payment Volume
            </span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-black font-mono-num text-emerald-700">
            ₹{paymentStats.totalVolume.toLocaleString()}
          </p>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
            <span className="text-amber-800 font-semibold">
              Unsettled Spot: ₹{paymentStats.unsettledSpot.toLocaleString()}
            </span>
          </div>
        </div>

        {/* 4. Issues & Referral Coins */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Issues &amp; Coins
            </span>
            <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <p className="text-2xl font-black font-mono-num text-red-700">
                {openComplaintsCount}
              </p>
              <p className="text-[10px] text-slate-500">Open Complaints/Disputes</p>
            </div>
            <div className="text-right">
              <p className="text-xl font-black font-mono-num text-amber-700">
                {totalCoinsIssued} 🪙
              </p>
              <p className="text-[10px] text-slate-500">Coins Issued</p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs + Search Bar */}
      <div className="surface-card rounded-2xl p-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {(
            [
              ['users', 'Users'],
              ['rides', 'All Rides'],
              ['payments', 'Payments'],
              ['complaints', 'Complaints'],
              ['referrals', 'Referrals & Coins'],
              ['vehicles', 'Vehicles'],
              ['logs', 'Logs'],
              ['settings', 'Brand'],
              ...(currentUser.role === 'admin'
                ? ([['security', '🔒 Security']] as Array<[AdminTab, string]>)
                : []),
            ] as Array<[AdminTab, string]>
          ).map(([key, label]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`relative z-10 px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap ${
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

        <div className="relative w-full lg:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search users, rides, codes..."
            className="w-full pl-8 pr-3 py-1.5 text-xs input-field"
          />
        </div>
      </div>

      {loading ? (
        <div className="surface-card rounded-2xl p-8 h-48 animate-pulse" />
      ) : (
        <>
          {/* 1. USERS (DRIVERS & SUPERVISORS) */}
          {tab === 'users' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] text-slate-600">
                      <th className="py-2.5 px-3 font-semibold">User &amp; Contact</th>
                      <th className="py-2.5 px-3 font-semibold">Role / Details</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Completed</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Coins</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => {
                      const completedCount = data.trips.filter(
                        (t) =>
                          t.status === 'Trip Completed' &&
                          (u.role === 'supervisor'
                            ? t.posterUid === u.uid
                            : t.providerUid === u.uid)
                      ).length;
                      const userVehicles = data.vehicles.filter((v) => v.ownerUid === u.uid);
                      const coins = coinsByUser[u.uid] || 0;
                      return (
                        <tr key={u.uid} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-[#0F172A]">{u.fullName}</p>
                            <p className="text-[11px] text-slate-500">
                              {u.email} · {u.mobile}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600">
                            <span className="capitalize font-semibold text-[#0A192F]">{u.role}</span>
                            {u.agencyName ? ` · ${u.agencyName}` : ''}
                            {u.city ? ` · ${u.city}` : ''}
                            {userVehicles.length > 0 && (
                              <p className="text-[11px] font-mono-num text-slate-500">
                                {userVehicles.map((v) => v.registrationNumber).join(', ')}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num font-bold text-[#0A192F]">
                            {completedCount}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num font-bold text-amber-800 whitespace-nowrap">
                            {coins} 🪙
                          </td>
                          <td className="py-2.5 px-3">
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
                          <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                            {u.role !== 'admin' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === u.uid}
                                  onClick={() => handleUserStatus(u, 'verified')}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === u.uid}
                                  onClick={() => handleUserStatus(u, 'suspended')}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"
                                >
                                  <Ban className="w-3 h-3" />
                                  Block
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 2. ALL RIDES & LIVE MONITOR */}
          {tab === 'rides' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['live', 'Live / Active'],
                    ['completed', 'Completed'],
                    ['cancelled', 'Cancelled'],
                    ['expired', 'Expired'],
                  ] as Array<[RideFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRideFilter(key)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                      rideFilter === key
                        ? 'bg-[#0A192F] text-white border-[#0A192F]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="surface-card rounded-2xl divide-y divide-slate-100">
                {filteredRides.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 text-center">No rides match this filter.</p>
                ) : (
                  filteredRides.map((r) => {
                    const trip = data.trips.find((t) => t.rideId === r.id);
                    const escort = extractEscortInfo(r.specialInstructions, r.paymentNotes);
                    const expired = isRideExpired(r);
                    return (
                      <div
                        key={r.id}
                        className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-sm text-[#0F172A]">
                              {r.mainPickupLocation} → {r.finalDropLocation}
                            </p>
                            {expired && (
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                                Expired
                              </span>
                            )}
                            {escort.escortRequired && (
                              <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] text-[10px] font-bold">
                                👮 Escort + ₹{escort.escortAmount}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-600">
                            Supervisor: <strong>{r.supervisorName}</strong> ({r.agencyName}) ·{' '}
                            {r.travelDate} {r.reportingTime} · {r.passengerCount}{' '}
                            {r.passengerCount === 1 ? 'Employee' : 'Employees'} · {r.vehicleType}
                          </p>
                          <p className="text-slate-500">
                            Status:{' '}
                            <strong className="capitalize text-[#0284C7]">
                              {trip ? formatTripStatusLabel(trip.status) : r.status}
                            </strong>
                            {trip?.driverName && (
                              <>
                                {' '}
                                · Driver: <strong>{trip.driverName}</strong> (
                                {trip.vehicleRegistration})
                              </>
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenRide(r)}
                          className="px-3.5 py-1.5 text-xs font-semibold text-[#0A192F] bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap"
                        >
                          Inspect Ride
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* 3. PAYMENTS & DISPATCH DETAILS */}
          {tab === 'payments' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-600">
                  {filteredPayments.length} payment record(s)
                </p>
                <button
                  type="button"
                  onClick={handleExportPaymentsCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0A192F] rounded-xl hover:opacity-95"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3 font-semibold">Company / Provider</th>
                        <th className="py-2.5 px-3 font-semibold">Fare Breakdown</th>
                        <th className="py-2.5 px-3 font-semibold">Method</th>
                        <th className="py-2.5 px-3 font-semibold">Status</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPayments.map((p) => {
                        const ride = data.rides.find((r) => r.id === p.rideId);
                        const escort = extractEscortInfo(
                          ride?.specialInstructions,
                          ride?.paymentNotes
                        );
                        return (
                          <tr key={p.id}>
                            <td className="py-2.5 px-3">
                              <p className="font-semibold text-[#0F172A]">{p.requestingAgency}</p>
                              <p className="text-[11px] text-slate-500">→ {p.providingEntity}</p>
                            </td>
                            <td className="py-2.5 px-3 font-mono-num font-bold text-[#0A192F]">
                              {escort.escortRequired && ride ? (
                                <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#15803D]">
                                  ₹{ride.expectedPaymentAmount} + ₹{escort.escortAmount}
                                </span>
                              ) : (
                                <>₹{p.agreedAmount.toLocaleString()}</>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">
                              {formatPaymentTypeLabel(p.paymentType, p.notes)}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  p.status === 'Paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : p.status === 'Disputed'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {p.status === 'Paid'
                                  ? 'Payment Received'
                                  : p.status === 'Disputed'
                                  ? 'Payment Not Received'
                                  : p.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {p.status !== 'Paid' && (
                                <button
                                  type="button"
                                  disabled={busyId === p.id}
                                  onClick={() => handleSettlePayment(p)}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  Mark Settled
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. COMPLAINTS, DISPUTES & CANCELLATIONS */}
          {tab === 'complaints' && (
            <div className="space-y-4">
              <div className="surface-card rounded-2xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#0F172A]">
                  Complaints &amp; Support Issues ({data.complaints.length})
                </h3>
                {data.complaints.length === 0 ? (
                  <p className="text-xs text-slate-500">No open complaints.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {data.complaints.map((c) => (
                      <div key={c.id} className="py-3 space-y-2">
                        <div className="flex flex-wrap justify-between gap-2">
                          <div>
                            <p className="font-bold text-sm text-[#0F172A]">
                              {c.category}{' '}
                              <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                {c.status}
                              </span>
                            </p>
                            <p className="text-slate-600 mt-0.5">{c.description}</p>
                            <p className="text-[11px] text-slate-400">
                              By {c.reporterName} · {formatFirestoreTime(c.createdAt)}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={complaintNotes[c.id || ''] ?? c.adminNotes ?? ''}
                            onChange={(e) =>
                              setComplaintNotes((prev) => ({
                                ...prev,
                                [c.id || '']: e.target.value,
                              }))
                            }
                            placeholder="Admin resolution note..."
                            className="flex-1 min-w-[180px] px-2.5 py-1 text-xs input-field"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (c.id) {
                                await adminUpdateComplaint(
                                  c.id,
                                  'investigating',
                                  complaintNotes[c.id] || 'In review',
                                  currentUser
                                );
                                await loadAll();
                              }
                            }}
                            className="px-2.5 py-1 font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg"
                          >
                            In Review
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (c.id) {
                                await adminUpdateComplaint(
                                  c.id,
                                  'resolved',
                                  complaintNotes[c.id] || 'Resolved by admin',
                                  currentUser
                                );
                                await loadAll();
                              }
                            }}
                            className="px-2.5 py-1 font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg"
                          >
                            Resolve
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="surface-card rounded-2xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-[#0F172A]">
                  Cancellation Logs (2/day Emergency Limit)
                </h3>
                {data.trips.filter((t) => t.status === 'Cancelled').length === 0 ? (
                  <p className="text-xs text-slate-500">No cancelled trips recorded.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {data.trips
                      .filter((t) => t.status === 'Cancelled')
                      .map((t) => {
                        const hitLimit = (cancelsByActorToday[t.providerUid] || 0) >= 2;
                        return (
                          <div key={t.id} className="py-2 flex flex-wrap justify-between gap-2">
                            <div>
                              <p className="font-semibold text-[#0F172A]">
                                {t.routeSummary} · {t.driverName}
                              </p>
                              <p className="text-slate-500">
                                {t.travelDate} · Reason: {t.cancellationReason || 'Not specified'}
                              </p>
                            </div>
                            {hitLimit && (
                              <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-bold text-[10px]">
                                2/2 Daily Limit Hit
                              </span>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. REFERRALS & COINS TRACKER */}
          {tab === 'referrals' && (
            <div className="space-y-4">
              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    Referrals &amp; Ride Progress ({filteredReferrals.length})
                  </h3>
                  <span className="text-xs font-mono-num font-semibold text-amber-800">
                    Total Issued: {totalCoinsIssued} 🪙
                  </span>
                </div>
                {filteredReferrals.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 text-center">No referrals recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2.5 px-4 font-semibold">Referrer</th>
                          <th className="py-2.5 px-4 font-semibold">Referred User</th>
                          <th className="py-2.5 px-4 font-semibold">Code</th>
                          <th className="py-2.5 px-4 font-semibold">Progress</th>
                          <th className="py-2.5 px-4 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredReferrals.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2.5 px-4 font-semibold text-[#0F172A]">
                              {r.referrerName || r.referrerUid}
                            </td>
                            <td className="py-2.5 px-4 text-[#0F172A]">
                              {r.referredName}{' '}
                              <span className="text-slate-500 capitalize">({r.referredRole})</span>
                            </td>
                            <td className="py-2.5 px-4 font-mono-num text-slate-600">
                              {r.referralCode}
                            </td>
                            <td className="py-2.5 px-4 font-mono-num font-bold text-[#0284C7]">
                              {r.completedRides}/2
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  r.credited
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    Total Coins Earned Per User
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[10px] font-bold">
                    🚀 Redeem: Coming Soon
                  </span>
                </div>
                {data.coinCredits.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 text-center">No coins credited yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2.5 px-4 font-semibold">User</th>
                          <th className="py-2.5 px-4 font-semibold">Role</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Total Coins</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {Object.entries(coinsByUser)
                          .sort((a, b) => b[1] - a[1])
                          .map(([uid, total]) => {
                            const matchedUser = data.users.find((u) => u.uid === uid);
                            return (
                              <tr key={uid}>
                                <td className="py-2.5 px-4 font-semibold text-[#0F172A]">
                                  {matchedUser?.fullName || uid}
                                </td>
                                <td className="py-2.5 px-4 capitalize text-slate-500">
                                  {matchedUser?.role || '—'}
                                </td>
                                <td className="py-2.5 px-4 font-mono-num font-extrabold text-amber-800 text-right">
                                  {total} 🪙
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 6. VEHICLES */}
          {tab === 'vehicles' && (
            <div className="surface-card rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] text-slate-600">
                      <th className="py-2.5 px-3 font-semibold">Reg #</th>
                      <th className="py-2.5 px-3 font-semibold">Model &amp; Type</th>
                      <th className="py-2.5 px-3 font-semibold">Seats</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.vehicles.map((v) => (
                      <tr key={v.id}>
                        <td className="py-2.5 px-3 font-mono-num font-semibold">
                          {v.registrationNumber}
                        </td>
                        <td className="py-2.5 px-3">
                          {v.model} ({v.vehicleType})
                        </td>
                        <td className="py-2.5 px-3 font-mono-num">{v.seatingCapacity}</td>
                        <td className="py-2.5 px-3 capitalize font-semibold">
                          {v.verificationStatus}
                        </td>
                        <td className="py-2.5 px-3 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await adminVerifyVehicle(v.id, 'verified', currentUser);
                              await loadAll();
                            }}
                            className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await adminVerifyVehicle(v.id, 'rejected', currentUser);
                              await loadAll();
                            }}
                            className="px-2 py-1 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg"
                          >
                            <XCircle className="w-3 h-3 inline mr-0.5" />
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

          {/* 7. LOGS */}
          {tab === 'logs' && (
            <div className="surface-card rounded-2xl p-4 divide-y divide-slate-100 text-xs">
              {data.logs.map((l) => (
                <div key={l.id} className="py-2 flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-mono-num font-bold text-[#0A192F]">{l.action}</span> ·{' '}
                    <span className="text-slate-600">{l.details}</span>
                  </div>
                  <span className="text-slate-400 font-mono-num">
                    {l.actorName} · {formatFirestoreTime(l.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* 8. BRAND SETTINGS */}
          {tab === 'settings' && (
            <form
              onSubmit={handleSaveBrand}
              className="surface-card rounded-2xl p-5 max-w-xl space-y-3"
            >
              <h3 className="text-sm font-bold text-[#0F172A]">Configurable Brand Settings</h3>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Platform Brand Name
                </label>
                <input
                  type="text"
                  required
                  value={brandDraft.brandName}
                  onChange={(e) => setBrandDraft({ ...brandDraft, brandName: e.target.value })}
                  className="w-full px-3 py-2 text-sm input-field"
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
                  onChange={(e) => setBrandDraft({ ...brandDraft, supportEmail: e.target.value })}
                  className="w-full px-3 py-2 text-sm input-field"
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
                  onChange={(e) => setBrandDraft({ ...brandDraft, supportPhone: e.target.value })}
                  className="w-full px-3 py-2 text-sm input-field"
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

          {/* 9. ADMIN SECURITY (STRICTLY ADMIN-ONLY EMAIL OTP PASSWORD UPDATE) */}
          {tab === 'security' && currentUser.role === 'admin' && (
            <AdminPasswordSecurityCard
              currentUser={currentUser}
              onSuccessToast={(msg) => setBanner(msg)}
            />
          )}
        </>
      )}
    </div>
  );
};
