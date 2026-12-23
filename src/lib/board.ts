import type { SpecialTileConfig, TileType } from '../types/game.js';

export interface BoardTile {
  index: number;
  type: TileType;
  label: string;
  shortLabel: string;
  row: number; // 0..6 perimeter of 7x7 grid
  col: number; // 0..6 perimeter of 7x7 grid
  accentBg: string;
  accentText: string;
  accentBorder: string;
}

export const BOARD_LENGTH = 24;

export const TIMER_PRESETS = [15, 20, 30, 45, 60] as const;

export const QUESTION_CATEGORIES = ['Java', 'Python', 'C', 'Logic Puzzle'] as const;

export const DEFAULT_SPECIAL_TILE_CONFIG: SpecialTileConfig = {
  treasure_min_coins: 50,
  treasure_max_coins: 150,
  bonus_coins: 75,
  start_bonus_coins: 50,
  lucky_wheel_outcomes: [-50, 50, 100, 150, 200, 0],
};

export const TEAM_TOKEN_COLORS = [
  '#0D9488', // Teal
  '#1D4ED8', // Royal Blue (echoing AlgoZenith mark)
  '#D97706', // Amber
  '#BE123C', // Rose Crimson
  '#047857', // Emerald
  '#7C3AED', // Violet
  '#EA580C', // Burnt Orange
  '#0284C7', // Sky Blue
  '#4F46E5', // Indigo
  '#0F766E', // Deep Teal
  '#B45309', // Ochre
  '#9333EA', // Purple
] as const;

export function getTeamColor(index: number, storedColor?: string): string {
  if (storedColor) return storedColor;
  return TEAM_TOKEN_COLORS[index % TEAM_TOKEN_COLORS.length];
}

const TILE_STYLES: Record<
  TileType,
  { shortLabel: string; accentBg: string; accentText: string; accentBorder: string }
> = {
  Start: {
    shortLabel: 'START',
    accentBg: 'bg-teal-600',
    accentText: 'text-white',
    accentBorder: 'border-teal-700',
  },
  Java: {
    shortLabel: 'JAVA',
    accentBg: 'bg-amber-50',
    accentText: 'text-amber-800',
    accentBorder: 'border-amber-200',
  },
  Python: {
    shortLabel: 'PY',
    accentBg: 'bg-sky-50',
    accentText: 'text-sky-800',
    accentBorder: 'border-sky-200',
  },
  C: {
    shortLabel: 'C',
    accentBg: 'bg-indigo-50',
    accentText: 'text-indigo-800',
    accentBorder: 'border-indigo-200',
  },
  'Logic Puzzle': {
    shortLabel: 'LOGIC',
    accentBg: 'bg-teal-50',
    accentText: 'text-teal-800',
    accentBorder: 'border-teal-200',
  },
  'Treasure Chest': {
    shortLabel: 'CHEST',
    accentBg: 'bg-emerald-50',
    accentText: 'text-emerald-800',
    accentBorder: 'border-emerald-200',
  },
  'Lucky Wheel': {
    shortLabel: 'WHEEL',
    accentBg: 'bg-orange-50',
    accentText: 'text-orange-800',
    accentBorder: 'border-orange-200',
  },
  'Bonus Coins': {
    shortLabel: 'BONUS',
    accentBg: 'bg-cyan-50',
    accentText: 'text-cyan-800',
    accentBorder: 'border-cyan-200',
  },
};

// 24-tile clockwise loop around a 7x7 board
const PERIMETER_SEQUENCE: TileType[] = [
  'Start',          // 0  (6, 0) bottom-left corner
  'Java',           // 1  (5, 0)
  'Python',         // 2  (4, 0)
  'Treasure Chest', // 3  (3, 0)
  'C',              // 4  (2, 0)
  'Logic Puzzle',   // 5  (1, 0)
  'Lucky Wheel',    // 6  (0, 0) top-left corner
  'Python',         // 7  (0, 1)
  'Bonus Coins',    // 8  (0, 2)
  'Java',           // 9  (0, 3)
  'Logic Puzzle',   // 10 (0, 4)
  'C',              // 11 (0, 5)
  'Treasure Chest', // 12 (0, 6) top-right corner
  'Java',           // 13 (1, 6)
  'Logic Puzzle',   // 14 (2, 6)
  'Lucky Wheel',    // 15 (3, 6)
  'Python',         // 16 (4, 6)
  'C',              // 17 (5, 6)
  'Bonus Coins',    // 18 (6, 6) bottom-right corner
  'Logic Puzzle',   // 19 (6, 5)
  'Java',           // 20 (6, 4)
  'Treasure Chest', // 21 (6, 3)
  'C',              // 22 (6, 2)
  'Python',         // 23 (6, 1)
];

function getPerimeterCoords(index: number): { row: number; col: number } {
  if (index <= 6) {
    return { row: 6 - index, col: 0 };
  }
  if (index <= 12) {
    return { row: 0, col: index - 6 };
  }
  if (index <= 18) {
    return { row: index - 12, col: 6 };
  }
  return { row: 6, col: 24 - index };
}

export const BOARD_TILES: BoardTile[] = PERIMETER_SEQUENCE.map((type, index) => {
  const { row, col } = getPerimeterCoords(index);
  const style = TILE_STYLES[type];
  return {
    index,
    type,
    label: type,
    shortLabel: style.shortLabel,
    row,
    col,
    accentBg: style.accentBg,
    accentText: style.accentText,
    accentBorder: style.accentBorder,
  };
});

export function isQuestionTile(type: TileType): boolean {
  return type === 'Java' || type === 'Python' || type === 'C' || type === 'Logic Puzzle';
}

export function isActiveGameStatus(status: string | null | undefined): boolean {
  return status === 'running' || status === 'in_progress';
}

export function formatGameStatus(status: string): string {
  switch (status) {
    case 'draft':
      return 'Not started';
    case 'registration_open':
      return 'Registration open';
    case 'waiting_for_approval':
      return 'Waiting for approval';
    case 'ready':
      return 'Ready';
    case 'in_progress':
    case 'running':
      return 'In progress';
    case 'paused':
      return 'Paused';
    case 'completed':
      return 'Completed';
    default:
      return status;
  }
}

export function formatStatusClasses(status: string): string {
  switch (status) {
    case 'in_progress':
    case 'running':
      return 'text-teal-700';
    case 'registration_open':
      return 'text-sky-700';
    case 'waiting_for_approval':
      return 'text-amber-700';
    case 'ready':
      return 'text-emerald-700';
    case 'paused':
      return 'text-orange-700';
    case 'completed':
      return 'text-slate-600';
    default:
      return 'text-slate-500';
  }
}
