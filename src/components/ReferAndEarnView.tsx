import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, Gift, Phone, Share2, Sparkles, Users } from 'lucide-react';
import {
  generateReferralCode,
  type AppNotification,
  type AppUser,
  parseCoinEntryFromNotif,
  parseReferralRecordFromNotif,
  type ReferralRecord,
} from '../types/fleet';
import {
  ensureUserReferralCode,
  subscribeReferralsByReferrer,
} from '../services/fleetService';
import { formatFirestoreTime } from '../lib/firebase';

interface ReferAndEarnViewProps {
  currentUser: AppUser;
  notifications: AppNotification[];
  coinsBalance: number;
}

export const ReferAndEarnView: React.FC<ReferAndEarnViewProps> = ({
  currentUser,
  notifications,
  coinsBalance,
}) => {
  const [referralCode, setReferralCode] = useState<string>(() =>
    generateReferralCode(currentUser)
  );
  const [copied, setCopied] = useState(false);
  const [redeemNotice, setRedeemNotice] = useState(false);
  const [liveReferrals, setLiveReferrals] = useState<ReferralRecord[]>([]);

  useEffect(() => {
    let active = true;
    void ensureUserReferralCode(currentUser)
      .then((code) => {
        if (active && code) setReferralCode(code);
      })
      .catch(() => {
        // Fallback deterministic code already displayed
      });
    return () => {
      active = false;
    };
  }, [currentUser]);

  useEffect(() => {
    const unsub = subscribeReferralsByReferrer(currentUser.uid, (rows) => {
      setLiveReferrals(rows);
    });
    return unsub;
  }, [currentUser.uid]);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${encodeURIComponent(referralCode)}`
      : `https://bandishuru.app/?ref=${encodeURIComponent(referralCode)}`;

  const shareText = `Join me on BandiShuru using my referral code ${referralCode}! Complete 2 rides to unlock +50 Welcome Coins (and I earn +100 Coins too) 🪙\n${inviteUrl}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  // Merge canonical `referrals` docs with legacy `notifications` referral records (deduped by referredUid)
  const referrals = useMemo(() => {
    const legacy = notifications
      .filter((n) => n.category === 'referral_signup')
      .map(parseReferralRecordFromNotif)
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
    const map = new Map<string, ReferralRecord>();
    legacy.forEach((r) => map.set(r.referredUid, r));
    liveReferrals.forEach((r) => map.set(r.referredUid, r));
    return Array.from(map.values());
  }, [liveReferrals, notifications]);

  const coinHistory = notifications
    .filter((n) => n.category === 'coins_credit')
    .map(parseCoinEntryFromNotif)
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(referralCode);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = referralCode;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A] flex items-center gap-2">
          <Gift className="w-5 h-5 text-[#0284C7]" />
          Refer &amp; Earn
        </h1>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300/80 text-amber-900 font-mono-num text-sm font-extrabold">
          🪙 {coinsBalance} Coins
        </span>
      </div>

      {/* Wallet & Referral Code Card */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="surface-card rounded-2xl overflow-hidden"
      >
        <div className="p-4 sm:p-5 bg-gradient-to-r from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-200">
                Reward Coins Wallet
              </p>
              <p className="text-3xl font-black font-mono-num mt-0.5 flex items-center gap-2">
                <span>🪙 {coinsBalance}</span>
                <span className="text-sm font-semibold text-sky-200">Coins</span>
              </p>
            </div>
            <div className="text-right text-xs text-sky-100/90 space-y-0.5">
              <p className="font-bold text-white">+100 Coins for you</p>
              <p>+50 Welcome Coins for friend</p>
              <p className="text-[11px] text-sky-200">Unlocks after 2 completed rides</p>
            </div>
          </div>

          <div className="pt-3 border-t border-white/15 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="flex-1 flex items-center justify-between gap-2 bg-white/10 border border-white/20 rounded-xl px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-sky-200">
                  Your Referral Code
                </p>
                <p className="font-mono-num font-black text-base sm:text-lg tracking-wider text-white">
                  {referralCode}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-[#0A192F] text-xs font-bold hover:bg-sky-50 shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm whitespace-nowrap shrink-0"
            >
              <Share2 className="w-4 h-4" />
              📲 Share on WhatsApp
            </a>
          </div>
        </div>

        {/* Redeem Coins — Coming Soon */}
        <div className="p-3.5 sm:p-4 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-[#0F172A]">Redeem Coins</h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[10px] font-bold">
                🚀 Coming Soon
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRedeemNotice(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0A192F] text-xs font-bold border border-slate-200 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-violet-600" />
            Redeem Coins
          </button>
        </div>

        {redeemNotice && (
          <div className="mx-3.5 mb-3.5 px-3.5 py-2.5 rounded-xl bg-violet-50 border border-violet-200 text-xs font-semibold text-violet-900">
            Coin redemption rewards are coming soon! Keep referring and collecting coins.
          </div>
        )}
      </motion.section>

      {/* Referred Persons & Live Ride Progress (0/2, 1/2, 2/2) */}
      <section className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
            <Users className="w-4 h-4 text-[#0284C7]" />
            Referred Persons ({referrals.length})
          </h2>
          <span className="text-[11px] font-medium text-slate-500">
            Live progress · 2 rides unlock coins
          </span>
        </div>

        {referrals.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No referred persons yet. Share your code on WhatsApp to start earning 🪙 Coins.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {referrals.map((r) => {
              const count = Math.max(
                0,
                Math.min(2, Number(r.completedRidesCount ?? r.completedRides ?? 0))
              );
              const isCredited = Boolean(r.rewardCredited ?? r.credited) || count >= 2;
              const isInProgress = !isCredited && count === 1;
              const roleLabel =
                r.referredRole === 'supervisor' ? 'Supervisor' : 'Driver';
              const progressPct = isCredited ? 100 : isInProgress ? 50 : 0;

              return (
                <div
                  key={r.referredUid || r.id}
                  className="py-3 space-y-2 text-xs sm:text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-bold text-[#0F172A] truncate">
                          {r.referredName}
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            roleLabel === 'Supervisor'
                              ? 'bg-violet-100 text-violet-800'
                              : 'bg-sky-100 text-[#0284C7]'
                          }`}
                        >
                          {roleLabel}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 flex items-center gap-1 font-mono-num">
                        <Phone className="w-3 h-3 shrink-0" />
                        <span>{r.referredPhoneMasked || '••••••'}</span>
                        <span>·</span>
                        <span>Code: {r.referralCode}</span>
                      </p>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 border ${
                        isCredited
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                          : isInProgress
                          ? 'bg-sky-100 text-[#0284C7] border-sky-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {isCredited
                        ? '2/2 Rides Completed • +100 Coins Earned'
                        : isInProgress
                        ? '1/2 Rides Completed · In Progress'
                        : '0/2 Rides Completed · Pending'}
                    </span>
                  </div>

                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isCredited
                          ? 'bg-emerald-500'
                          : isInProgress
                          ? 'bg-[#0284C7]'
                          : 'bg-amber-400'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Coins History */}
      <section className="surface-card rounded-2xl p-4 space-y-3">
        <h2 className="text-sm font-bold text-[#0F172A]">Coins History ({coinHistory.length})</h2>
        {coinHistory.length === 0 ? (
          <p className="text-xs text-slate-500 py-3 text-center">
            No coin transactions yet. Coins credit automatically after 2 completed rides.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Reward</th>
                  <th className="py-2 px-2 font-semibold">Date</th>
                  <th className="py-2 pl-3 font-semibold text-right">Coins</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {coinHistory.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3">
                      <p className="font-semibold text-[#0F172A]">{c.title}</p>
                      <p className="text-[11px] text-slate-500">{c.description}</p>
                    </td>
                    <td className="py-2 px-2 font-mono-num text-[11px] text-slate-500 whitespace-nowrap">
                      {formatFirestoreTime(c.createdAt)}
                    </td>
                    <td className="py-2 pl-3 font-mono-num font-extrabold text-emerald-700 text-right whitespace-nowrap">
                      +{c.amount} 🪙
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
