import React from 'react';

interface DiceFaceProps {
  value: number | null;
  rolling?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const PIP_LAYOUTS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function DiceFace({ value, rolling = false, size = 'md' }: DiceFaceProps) {
  const safeValue = value && value >= 1 && value <= 6 ? value : null;
  const pips = safeValue ? PIP_LAYOUTS[safeValue] : [];

  const dim =
    size === 'lg'
      ? 'w-16 h-16 p-3 rounded-2xl'
      : size === 'sm'
        ? 'w-10 h-10 p-1.5 rounded-lg'
        : 'w-14 h-14 p-2.5 rounded-xl';

  const pipSize = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2.5 h-2.5';

  return (
    <div
      className={`${dim} bg-white border border-slate-200 shadow-sm flex items-center justify-center transition-transform ${
        rolling ? 'animate-aq-dice-tumble border-teal-400' : ''
      }`}
      aria-label={safeValue ? `Dice shows ${safeValue}` : 'Dice ready'}
    >
      {safeValue ? (
        <div className="grid grid-cols-3 grid-rows-3 w-full h-full place-items-center">
          {Array.from({ length: 9 }).map((_, idx) => (
            <span
              key={idx}
              className={`${pipSize} rounded-full transition-opacity ${
                pips.includes(idx) ? 'bg-teal-700 opacity-100' : 'opacity-0'
              }`}
            />
          ))}
        </div>
      ) : (
        <span className="font-mono text-sm font-semibold text-slate-400">—</span>
      )}
    </div>
  );
}
