import React from 'react';

interface AlgoZenithLogoProps {
  /** Desired height in pixels; width scales automatically to preserve original aspect ratio. */
  height?: number;
  className?: string;
}

export const ALGOZENITH_LOGO_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-12-22_at_1.50.25_PM_20e47cb5.jpeg';

/**
 * Renders the exact original uploaded AlgoZenith logo asset without any modification,
 * cropping, stretching, filters, or color alteration.
 */
export function AlgoZenithLogo({ height = 48, className = '' }: AlgoZenithLogoProps) {
  return (
    <img
      src={ALGOZENITH_LOGO_PATH}
      alt="AlgoZenith VIEW logo"
      referrerPolicy="no-referrer"
      style={{ height: `${height}px`, width: 'auto' }}
      className={`object-contain select-none bg-white ${className}`}
      draggable={false}
    />
  );
}
