import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, ChevronsRight, Loader2 } from 'lucide-react';

interface SlideToAcceptButtonProps {
  onAccept: () => Promise<void>;
  disabled?: boolean;
  label?: string;
}

const HANDLE_WIDTH = 40;
const TRACK_PADDING = 4;
const ACCEPT_THRESHOLD = 0.8;

/**
 * Interactive left-to-right slide confirmation control.
 * Plays idle shimmer, chevron flow, and subtle handle nudge until dragged,
 * and springs back smoothly if released before reaching the right end.
 */
export const SlideToAcceptButton: React.FC<SlideToAcceptButtonProps> = ({
  onAccept,
  disabled = false,
  label = 'Slide to Accept',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const committedRef = useRef(false);
  const startXRef = useRef(0);
  const maxTravelRef = useRef(0);
  const currentXRef = useRef(0);

  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isApproved, setIsApproved] = useState(false);

  const measureMaxTravel = useCallback(() => {
    const el = trackRef.current;
    if (!el) return 0;
    const travel = Math.max(0, el.clientWidth - HANDLE_WIDTH - TRACK_PADDING * 2);
    maxTravelRef.current = travel;
    return travel;
  }, []);

  useEffect(() => {
    measureMaxTravel();
    const handleResize = () => {
      const nextMax = measureMaxTravel();
      if (!draggingRef.current && !isSubmitting && !isApproved) {
        setDragX(0);
        currentXRef.current = 0;
      } else if (isSubmitting || isApproved) {
        setDragX(nextMax);
        currentXRef.current = nextMax;
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [measureMaxTravel, isSubmitting, isApproved]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || isSubmitting || isApproved) return;
    e.stopPropagation();
    const maxTravel = measureMaxTravel();
    if (maxTravel <= 0) return;

    draggingRef.current = true;
    startXRef.current = e.clientX - currentXRef.current;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const triggerAccepted = useCallback(
    async (maxTravel: number) => {
      if (committedRef.current || isApproved || isSubmitting) return;
      committedRef.current = true;
      draggingRef.current = false;
      setIsDragging(false);
      currentXRef.current = maxTravel;
      setDragX(maxTravel);
      // Crisp haptic feedback + instant 0ms emerald-green accepted state
      try {
        navigator.vibrate?.(50);
      } catch {
        // Ignore unsupported vibration API
      }
      setIsApproved(true);
      setIsSubmitting(true);
      try {
        await onAccept();
      } catch {
        committedRef.current = false;
        setIsApproved(false);
        currentXRef.current = 0;
        setDragX(0);
      } finally {
        setIsSubmitting(false);
      }
    },
    [isApproved, isSubmitting, onAccept]
  );

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    const maxTravel = maxTravelRef.current || measureMaxTravel();
    const rawX = e.clientX - startXRef.current;
    const clamped = Math.max(0, Math.min(maxTravel, rawX));
    currentXRef.current = clamped;
    setDragX(clamped);

    // Fire instantaneously on fast swipe crossing 80% threshold
    if (maxTravel > 0 && clamped / maxTravel >= ACCEPT_THRESHOLD) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      void triggerAccepted(maxTravel);
    }
  };

  const resetHandle = () => {
    currentXRef.current = 0;
    setDragX(0);
  };

  const finishDrag = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    draggingRef.current = false;
    setIsDragging(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const maxTravel = maxTravelRef.current || measureMaxTravel();
    const ratio = maxTravel > 0 ? currentXRef.current / maxTravel : 0;

    if (ratio < ACCEPT_THRESHOLD) {
      resetHandle();
      return;
    }

    await triggerAccepted(maxTravel);
  };

  const maxTravel = maxTravelRef.current || 1;
  const progressRatio = Math.min(1, Math.max(0, dragX / maxTravel));
  const fillWidth = dragX + HANDLE_WIDTH + TRACK_PADDING;
  const isIdle = !disabled && !isDragging && !isSubmitting && !isApproved;

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progressRatio * 100)}
      aria-disabled={disabled || isSubmitting || isApproved}
      style={{ touchAction: 'pan-y' }}
      className={`relative h-10 w-full rounded-xl overflow-hidden select-none border transition-colors duration-150 ${
        isApproved
          ? 'bg-emerald-600 border-emerald-500'
          : 'bg-[#0A192F] border-slate-800/80 shadow-inner'
      } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
    >
      {/* Dynamic Fill Track */}
      <div
        className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-600 via-teal-500 to-[#0284C7] pointer-events-none"
        style={{
          width: `${Math.max(0, fillWidth)}px`,
          opacity: isApproved ? 1 : 0.25 + progressRatio * 0.75,
          willChange: 'width, opacity',
          transition: isDragging
            ? 'none'
            : 'width 220ms cubic-bezier(0.22, 1.35, 0.36, 1), opacity 150ms ease',
        }}
      />

      {/* Full-Track Idle Light Glint Sweep */}
      {isIdle && (
        <div
          aria-hidden="true"
          className="slide-track-beam absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none"
        />
      )}

      {/* Centered Label with Shimmer Sweep & Flowing >>> Chevrons */}
      <div
        className="absolute inset-0 flex items-center justify-center pointer-events-none pl-12 pr-3"
        style={{
          opacity: isSubmitting || isApproved ? 1 : Math.max(0.15, 1 - progressRatio * 1.15),
          transition: isDragging ? 'none' : 'opacity 200ms ease',
        }}
      >
        <span className="text-xs font-bold tracking-wide text-white flex items-center gap-1.5 whitespace-nowrap">
          {isApproved ? (
            <>
              <Check className="w-3.5 h-3.5" />
              Ride Accepted!
            </>
          ) : isSubmitting ? (
            'Approving Ride...'
          ) : (
            <>
              <span className={isIdle ? 'slide-shimmer-text' : 'text-white'}>{label}</span>
              <span className="inline-flex items-center -space-x-1.5 text-sky-300" aria-hidden="true">
                <ChevronRight
                  className={`w-3.5 h-3.5 ${isIdle ? 'slide-chevron-flow' : ''}`}
                  style={isIdle ? { animationDelay: '0ms' } : undefined}
                />
                <ChevronRight
                  className={`w-3.5 h-3.5 ${isIdle ? 'slide-chevron-flow' : ''}`}
                  style={isIdle ? { animationDelay: '160ms' } : undefined}
                />
                <ChevronRight
                  className={`w-3.5 h-3.5 ${isIdle ? 'slide-chevron-flow' : ''}`}
                  style={isIdle ? { animationDelay: '320ms' } : undefined}
                />
              </span>
            </>
          )}
        </span>
      </div>

      {/* Draggable Handle Wrapper (handles pointer drag position) */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => void finishDrag(e)}
        onPointerCancel={(e) => void finishDrag(e)}
        style={{
          width: `${HANDLE_WIDTH}px`,
          transform: `translate3d(${dragX}px, 0, 0)`,
          willChange: 'transform',
          touchAction: 'pan-y',
          transition: isDragging
            ? 'none'
            : 'transform 220ms cubic-bezier(0.22, 1.35, 0.36, 1)',
        }}
        className="absolute top-1 left-1 h-8"
      >
        {/* Inner Thumb (nudges gently right when idle; stops immediately while dragging) */}
        <div
          className={`w-full h-full rounded-lg flex items-center justify-center shadow-md ${
            isIdle ? 'slide-handle-nudge' : ''
          } ${
            isSubmitting || isApproved
              ? 'bg-white text-emerald-700 cursor-default'
              : 'bg-white text-[#0A192F] cursor-grab active:cursor-grabbing hover:bg-sky-50'
          }`}
        >
          {isSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
          ) : isApproved ? (
            <Check className="w-4 h-4 text-emerald-600" />
          ) : (
            <ChevronsRight
              className={`w-4 h-4 text-[#0284C7] ${isIdle ? 'slide-chevron-flow' : ''}`}
            />
          )}
        </div>
      </div>
    </div>
  );
};
