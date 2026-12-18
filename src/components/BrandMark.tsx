import React, { useState } from 'react';
import { Compass } from 'lucide-react';
import { BRAND_LOGO_URL } from '../config/brand';

interface BrandMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  brandName?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  xs: 'w-6 h-6 rounded-lg',
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-9 h-9 rounded-xl',
  lg: 'w-10 h-10 rounded-xl',
  xl: 'w-12 h-12 rounded-2xl',
};

const ICON_SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
  xl: 'w-6 h-6',
};

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  brandName = 'BandiShuru',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span
      className={`${SIZE_CLASSES[size]} relative overflow-hidden bg-[#0F1E2E] text-white inline-flex items-center justify-center shadow-sm shrink-0 ring-1 ring-slate-900/10 ${className}`}
    >
      {!imgFailed ? (
        <img
          src={BRAND_LOGO_URL}
          alt={`${brandName} logo`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover origin-[50%_44%] scale-[2.15] select-none pointer-events-none"
        />
      ) : (
        <Compass className={`${ICON_SIZE_CLASSES[size]} text-sky-300`} />
      )}
    </span>
  );
};

interface BrandWordmarkProps {
  brandName: string;
  tone?: 'dark' | 'light';
  accentClassName?: string;
}

export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  brandName,
  accentClassName,
}) => {
  if (brandName.trim().toLowerCase() === 'bandishuru') {
    const colorClass = accentClassName || 'text-[#099ec3]';
    return (
      <>
        <span>Bandi</span>
        <span className={colorClass}>Shuru</span>
      </>
    );
  }
  return <>{brandName}</>;
};
