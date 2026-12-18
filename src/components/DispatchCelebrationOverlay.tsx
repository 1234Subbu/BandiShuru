import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, MapPin, ShieldCheck, X } from 'lucide-react';

export interface DispatchCelebrationData {
  variant: 'ride_posted' | 'driver_accepted';
  rideCode: string;
  title: string;
  subtitle: string;
  origin: string;
  destination: string;
  meta?: string;
}

interface DispatchCelebrationOverlayProps {
  data: DispatchCelebrationData | null;
  onClose: () => void;
}

export const DispatchCelebrationOverlay: React.FC<DispatchCelebrationOverlayProps> = ({
  data,
  onClose,
}) => {
  useEffect(() => {
    if (!data) return;
    const timer = window.setTimeout(onClose, 3200);
    return () => window.clearTimeout(timer);
  }, [data, onClose]);

  const isAccepted = data?.variant === 'driver_accepted';

  return (
    <AnimatePresence>
      {data && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-md w-full rounded-2xl overflow-hidden bg-white border border-slate-200/90 shadow-2xl"
          >
            {/* Executive Navy/Sapphire Animated Road Stage */}
            <div className="relative px-6 pt-6 pb-7 bg-gradient-to-br from-[#071426] via-[#0E2747] to-[#0C4A6E] text-white overflow-hidden">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close celebration"
                className="absolute top-4 right-4 p-1.5 rounded-lg text-sky-200/80 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 text-xs font-semibold text-sky-300 mb-2">
                {isAccepted ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#099ec3]" />
                )}
                <span>{isAccepted ? 'Driver Assigned' : 'Published Live'}</span>
              </div>

              <h3 className="font-display text-xl font-bold tracking-tight text-white">
                {data.title}
              </h3>
              <p className="text-xs sm:text-sm text-sky-100/85 mt-1">{data.subtitle}</p>

              {/* Animated Car Driving Across Highway Corridor */}
              <div className="mt-6 relative pt-4 pb-2">
                {/* Road Track */}
                <div className="relative h-12 flex items-center">
                  {/* Origin Pin */}
                  <motion.div
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.25 }}
                    className="relative z-10 w-8 h-8 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0"
                  >
                    <MapPin className="w-4 h-4 text-sky-300" />
                  </motion.div>

                  {/* Road Line + Progress Glow + Moving Car */}
                  <div className="relative flex-1 mx-2 h-8 flex items-center overflow-hidden">
                    {/* Base Dashed Road */}
                    <div className="w-full h-[3px] rounded-full bg-white/15 overflow-hidden relative">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 1.45, ease: [0.16, 1, 0.3, 1] }}
                        className={`origin-left h-full w-full rounded-full ${
                          isAccepted
                            ? 'bg-gradient-to-r from-sky-400 via-emerald-400 to-emerald-300'
                            : 'bg-gradient-to-r from-sky-400 via-[#099ec3] to-cyan-300'
                        }`}
                      />
                    </div>

                    {/* Speed Streaks */}
                    <motion.div
                      initial={{ x: '-20%', opacity: 0 }}
                      animate={{ x: '85%', opacity: [0, 0.9, 0.9, 0] }}
                      transition={{ duration: 1.45, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center gap-1 pointer-events-none"
                    >
                      <span className="w-6 h-[2px] rounded-full bg-sky-300/70" />
                    </motion.div>

                    {/* Moving Executive Vehicle SVG */}
                    <motion.div
                      initial={{ left: '0%', y: 0 }}
                      animate={{
                        left: ['0%', '78%'],
                        y: [0, -1.5, 0.5, -1, 0],
                      }}
                      transition={{
                        left: { duration: 1.45, ease: [0.16, 1, 0.3, 1] },
                        y: { duration: 0.45, repeat: 3, ease: 'easeInOut' },
                      }}
                      className="absolute top-1/2 -translate-y-1/2 z-20 flex items-center"
                    >
                      <svg
                        viewBox="0 0 64 30"
                        className="w-12 h-6 drop-shadow-[0_4px_10px_rgba(9,158,195,0.55)]"
                        aria-hidden="true"
                      >
                        {/* Headlight Beam */}
                        <polygon
                          points="56,16 64,12 64,22"
                          fill={isAccepted ? 'rgba(110, 231, 183, 0.45)' : 'rgba(125, 211, 252, 0.5)'}
                        />
                        {/* Car Body */}
                        <path
                          d="M6 19 L9 12 C11 8 15 6 21 6 L37 6 C42 6 46 9 49 13 L55 14 C57 15 58 17 58 20 L58 22 C58 23 57 24 55 24 L9 24 C7 24 6 23 6 21 Z"
                          fill={isAccepted ? '#34D399' : '#099EC3'}
                        />
                        {/* Windows */}
                        <path
                          d="M15 13 L18 8.5 L35 8.5 L42 13 Z"
                          fill="#0A192F"
                        />
                        {/* Highlight Roof */}
                        <path
                          d="M19 7.5 L36 7.5"
                          stroke="#E0F2FE"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                        />
                        {/* Wheels */}
                        <circle cx="17" cy="24" r="4.2" fill="#0F172A" stroke="#E2E8F0" strokeWidth="1.5" />
                        <circle cx="45" cy="24" r="4.2" fill="#0F172A" stroke="#E2E8F0" strokeWidth="1.5" />
                      </svg>
                    </motion.div>
                  </div>

                  {/* Destination Confirmed Beacon */}
                  <motion.div
                    initial={{ scale: 0.75, opacity: 0.6 }}
                    animate={{ scale: [0.75, 1.15, 1], opacity: 1 }}
                    transition={{ delay: 1.15, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                    className={`relative z-10 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                      isAccepted
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300'
                        : 'bg-sky-500/25 border-sky-300 text-sky-200'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                  </motion.div>
                </div>

                {/* Route Endpoints */}
                <div className="flex items-center justify-between gap-4 text-[11px] font-medium text-sky-100/90 mt-1">
                  <span className="truncate max-w-[45%]">{data.origin}</span>
                  <span className="truncate max-w-[45%] text-right">{data.destination}</span>
                </div>
              </div>
            </div>

            {/* Footer Details & Quick Dismiss */}
            <div className="px-6 py-4 bg-white flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600 truncate max-w-[70%]">
                {data.meta || (isAccepted ? 'Trip itinerary activated' : 'Live on BandiShuru board')}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C52] rounded-xl"
              >
                Continue
              </button>
            </div>

            {/* Auto-close timer bar */}
            <motion.div
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 3.2, ease: 'linear' }}
              className={`origin-left h-1 w-full ${
                isAccepted ? 'bg-emerald-500' : 'bg-[#099ec3]'
              }`}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
