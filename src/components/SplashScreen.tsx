import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { BrandMark, BrandWordmark } from './BrandMark';

interface SplashScreenProps {
  brandName: string;
  hold?: boolean;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ brandName, hold = false }) => {
  const [minTimeDone, setMinTimeDone] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const minTimer = window.setTimeout(() => {
      setMinTimeDone(true);
    }, 1700);
    return () => window.clearTimeout(minTimer);
  }, []);

  useEffect(() => {
    if (!minTimeDone || hold) return;
    setFadingOut(true);
    const removeTimer = window.setTimeout(() => {
      setVisible(false);
    }, 520);
    return () => window.clearTimeout(removeTimer);
  }, [minTimeDone, hold]);

  if (!visible) return null;

  return (
    <div
      aria-hidden={fadingOut}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between bg-[#0A192F] text-white px-6 py-12 overflow-hidden transition-opacity duration-500 ease-out ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle Ambient Emerald & Sky Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full bg-emerald-500/15 blur-[110px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 right-1/4 w-[420px] h-[420px] rounded-full bg-[#0284C7]/15 blur-[100px]"
      />

      <div className="h-6" />

      {/* Center Logo + Brand Wordmark + Tagline */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.78 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 20 }}
          className="relative"
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 -m-3 rounded-3xl bg-gradient-to-tr from-emerald-400/35 via-teal-400/25 to-sky-400/35 blur-xl animate-pulse"
          />
          <div className="relative rounded-2xl p-1 bg-gradient-to-br from-emerald-400/60 via-white/10 to-sky-400/60 shadow-2xl shadow-emerald-950/60">
            <BrandMark
              size="xl"
              brandName={brandName}
              className="rounded-xl shadow-inner"
            />
          </div>
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="mt-6 font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.03em]"
        >
          <BrandWordmark brandName={brandName} tone="dark" />
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="mt-2 text-xs sm:text-sm font-medium tracking-wide text-emerald-200/85"
        >
          Corporate Cab &amp; Fleet Management
        </motion.p>
      </div>

      {/* Minimal Bottom Loading Bar & Dots */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.35, delay: 0.4 }}
        className="relative z-10 flex flex-col items-center gap-3 w-full max-w-[180px]"
      >
        <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '0%' }}
            transition={{ duration: 1.55, ease: [0.22, 1, 0.36, 1] }}
            className="h-full w-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-300 to-sky-400"
          />
        </div>
        <div className="flex items-center gap-1.5" aria-label="Loading">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              animate={{ opacity: [0.3, 1, 0.3], scale: [0.85, 1.15, 0.85] }}
              transition={{
                duration: 1.0,
                repeat: Infinity,
                delay: i * 0.16,
                ease: 'easeInOut',
              }}
              className="w-1.5 h-1.5 rounded-full bg-emerald-400"
            />
          ))}
        </div>
      </motion.div>
    </div>
  );
};
