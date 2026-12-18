import React, { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Bell, Play, Truck } from 'lucide-react';
import type { AppNotification } from '../types/fleet';
import { markNotificationsRead } from '../services/fleetService';
import { formatFirestoreTime } from '../lib/firebase';

interface NotificationsViewProps {
  notifications: AppNotification[];
  onOpenRideId?: (rideId: string, focusSection?: 'offers') => void;
  onStartRideByRideId?: (rideId: string) => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  onOpenRideId,
  onStartRideByRideId,
}) => {
  const markedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unreadIds = notifications
      .filter((n) => !n.read && n.id && !markedIdsRef.current.has(n.id))
      .map((n) => n.id!);

    if (unreadIds.length === 0) return;

    unreadIds.forEach((id) => markedIdsRef.current.add(id));
    void markNotificationsRead(unreadIds).catch((err) => {
      unreadIds.forEach((id) => markedIdsRef.current.delete(id));
      console.error('Failed to mark notifications as read:', err);
    });
  }, [notifications]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-[#0F172A]">Notifications</h1>
        <span className="text-xs font-mono-num font-semibold text-[#0284C7]">
          {notifications.filter((n) => !n.read).length} unread
        </span>
      </div>

      {notifications.length === 0 ? (
        <div className="surface-card rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center mx-auto mb-3">
            <Bell className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-[#0F172A] mb-1">No notifications yet</h3>
          <p className="text-sm text-slate-500">
            Activity on your ride requirements, offers, and trips will appear here in real time.
          </p>
        </div>
      ) : (
        <div className="surface-card rounded-2xl divide-y divide-slate-100 overflow-hidden">
          {notifications.map((n, idx) => {
            const isOfferNotification =
              n.category === 'offer_received' ||
              n.title.toLowerCase().includes('new vehicle offer');
            const isOfferAccepted =
              n.category === 'offer_accepted' ||
              n.title.toLowerCase().includes('offer accepted');

            return (
              <motion.div
                key={n.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.18) }}
                className={`p-4 sm:p-5 flex items-start justify-between gap-4 transition-colors ${
                  n.read
                    ? 'bg-white hover:bg-slate-50/70'
                    : 'bg-gradient-to-r from-sky-50/80 via-sky-50/30 to-transparent'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-[#0F172A]">{n.title}</h3>
                    {!n.read && (
                      <span className="text-xs font-semibold text-[#0284C7]">· Unread</span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600">{n.message}</p>
                  <p className="text-xs text-slate-400 font-mono-num">
                    {formatFirestoreTime(n.createdAt)}
                  </p>
                </div>

                {n.relatedRideId && (onOpenRideId || onStartRideByRideId) && (
                  <div className="flex items-center gap-2 shrink-0">
                    {isOfferNotification && onOpenRideId ? (
                      <motion.button
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => onOpenRideId(n.relatedRideId!, 'offers')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-[#0A192F] via-[#133563] to-[#099EC3] rounded-xl shadow-sm shadow-sky-950/15 hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
                      >
                        <Truck className="w-3.5 h-3.5 text-sky-200" />
                        <span>Check Offer</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </motion.button>
                    ) : isOfferAccepted ? (
                      <motion.button
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() =>
                          onStartRideByRideId
                            ? onStartRideByRideId(n.relatedRideId!)
                            : onOpenRideId?.(n.relatedRideId!)
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 via-teal-600 to-[#099EC3] rounded-xl shadow-sm shadow-emerald-950/15 hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Start Ride</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </motion.button>
                    ) : onOpenRideId ? (
                      <button
                        type="button"
                        onClick={() => onOpenRideId(n.relatedRideId!)}
                        className="px-3.5 py-2 text-xs font-semibold text-[#0A192F] bg-slate-100 hover:bg-sky-100/80 hover:text-[#0284C7] border border-slate-200/70 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Open Ride
                      </button>
                    ) : null}
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};
