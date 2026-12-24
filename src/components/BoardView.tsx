import React from 'react';
import {
  Braces,
  Coins,
  Cpu,
  Flag,
  Gem,
  Puzzle,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { BOARD_TILES, getTeamColor, isActiveGameStatus } from '../lib/board';
import type { GameStateRecord, TeamRecord, TileType } from '../types/game';
import { DiceFace } from './DiceFace';
import { SubjectPopup, type SubjectPopupData } from './GamePopups';

interface BoardViewProps {
  teams: TeamRecord[];
  gameState: GameStateRecord | null;
  gameStatus: string;
  myTeamId?: string | null;
  onRollDice?: () => void;
  rolling?: boolean;
  previewMode?: boolean;
  remainingSeconds?: number | null;
  subjectPopup?: SubjectPopupData | null;
}

function TileIcon({ type, className = 'w-4 h-4' }: { type: TileType; className?: string }) {
  switch (type) {
    case 'Start':
      return <Flag className={className} />;
    case 'Java':
      return <Braces className={className} />;
    case 'Python':
      return <Terminal className={className} />;
    case 'C':
      return <Cpu className={className} />;
    case 'Logic Puzzle':
      return <Puzzle className={className} />;
    case 'Treasure Chest':
      return <Gem className={className} />;
    case 'Lucky Wheel':
      return <Sparkles className={className} />;
    case 'Bonus Coins':
      return <Coins className={className} />;
  }
}

export function BoardView({
  teams,
  gameState,
  gameStatus,
  myTeamId = null,
  onRollDice,
  rolling = false,
  previewMode = false,
  remainingSeconds = null,
  subjectPopup = null,
}: BoardViewProps) {
  const approvedTeams = teams.filter((t) => t.status === 'approved');
  const activeTeam = approvedTeams.find((t) => t.id === gameState?.active_team_id) ?? null;
  const isMyTurn = Boolean(myTeamId && activeTeam && activeTeam.id === myTeamId);
  const questionActive = Boolean(gameState?.current_question_id);
  const gameActive = isActiveGameStatus(gameStatus);
  const canRoll =
    Boolean(onRollDice) &&
    gameActive &&
    isMyTurn &&
    !questionActive &&
    !gameState?.has_rolled_this_turn &&
    !rolling;

  // Group teams by board position
  const teamsByPos = new Map<number, { team: TeamRecord; color: string; index: number }[]>();
  approvedTeams.forEach((team, idx) => {
    const pos = ((team.position ?? 0) % 24 + 24) % 24;
    const arr = teamsByPos.get(pos) ?? [];
    arr.push({ team, color: getTeamColor(idx, team.token_color), index: idx });
    teamsByPos.set(pos, arr);
  });

  // Build 7x7 cell lookup
  const gridCells: Array<{ row: number; col: number; tileIndex: number | null }> = [];
  const tileLookup = new Map<string, number>();
  BOARD_TILES.forEach((t) => tileLookup.set(`${t.row}-${t.col}`, t.index));

  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 7; col++) {
      // Leave center 5x5 courtyard open
      if (row >= 1 && row <= 5 && col >= 1 && col <= 5) continue;
      gridCells.push({
        row,
        col,
        tileIndex: tileLookup.get(`${row}-${col}`) ?? null,
      });
    }
  }

  return (
    <div className="w-full overflow-x-auto pb-1">
      <div
        className={`relative grid grid-cols-7 grid-rows-7 gap-1.5 sm:gap-2 p-2 sm:p-3 bg-slate-50 border border-slate-200 rounded-2xl ${
          previewMode ? 'min-w-[300px]' : 'min-w-[560px] lg:min-w-0'
        }`}
        style={{ aspectRatio: '1 / 1' }}
      >
        {gridCells.map(({ row, col, tileIndex }) => {
          if (tileIndex === null) return <div key={`${row}-${col}`} />;
          const tile = BOARD_TILES[tileIndex];
          const occupants = teamsByPos.get(tile.index) ?? [];
          const hasActiveTeam = occupants.some((o) => o.team.id === activeTeam?.id);

          return (
            <div
              key={tile.index}
              style={{ gridRow: row + 1, gridColumn: col + 1 }}
              className={`relative flex flex-col justify-between p-1.5 sm:p-2 rounded-xl border transition-all ${
                tile.type === 'Start'
                  ? 'bg-teal-600 border-teal-700 text-white shadow-sm'
                  : `${tile.accentBg} ${tile.accentBorder} ${tile.accentText}`
              } ${hasActiveTeam ? 'ring-2 ring-teal-500 ring-offset-1' : ''}`}
              title={`${tile.index + 1}. ${tile.label}`}
            >
              <div className="flex items-start justify-between gap-1">
                <span
                  className={`font-mono text-[10px] leading-none tabular-nums ${
                    tile.type === 'Start' ? 'text-teal-100' : 'text-slate-400'
                  }`}
                >
                  {String(tile.index + 1).padStart(2, '0')}
                </span>
                <TileIcon
                  type={tile.type}
                  className={previewMode ? 'w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0' : 'w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0'}
                />
              </div>

              <div
                className={`font-display font-semibold leading-tight tracking-tight ${
                  previewMode ? 'text-[8px] sm:text-[10px]' : 'text-[10px] sm:text-[11px]'
                }`}
              >
                {previewMode ? tile.shortLabel : tile.label}
              </div>

              {occupants.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {occupants.slice(0, 6).map(({ team, color }) => {
                    const active = team.id === activeTeam?.id;
                    return (
                      <span
                        key={team.id}
                        title={`${team.team_name} — ${team.coins} coins`}
                        style={{ backgroundColor: color }}
                        className={`inline-flex items-center justify-center rounded-full text-white font-semibold border-2 border-white shadow-sm ${
                          previewMode
                            ? 'w-3.5 h-3.5 text-[7px]'
                            : 'w-5 h-5 sm:w-6 sm:h-6 text-[9px] sm:text-[10px]'
                        } ${active ? 'animate-aq-token-hop ring-1 ring-slate-900' : ''}`}
                      >
                        {team.team_name.trim().slice(0, 2).toUpperCase()}
                      </span>
                    );
                  })}
                  {occupants.length > 6 && (
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-800 text-white text-[9px] font-semibold">
                      +{occupants.length - 6}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Center courtyard */}
        <div
          style={{ gridRow: '2 / 7', gridColumn: '2 / 7' }}
          className="relative bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 flex flex-col items-center justify-center text-center aq-subtle-grid overflow-hidden"
        >
          {!previewMode && <SubjectPopup popup={subjectPopup} />}
          {previewMode ? (
            <div className="space-y-3 max-w-[220px]">
              <div className="font-mono text-[10px] font-medium text-teal-700 tracking-wider">
                24-TILE BOARD
              </div>
              <div className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight">
                ALGO QUEST
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Roll dice, land on Java, Python, C, or Logic tiles, answer before the timer hits zero, and climb the live leaderboard.
              </p>
              <div className="flex justify-center pt-1">
                <DiceFace value={5} size="sm" />
              </div>
            </div>
          ) : (
            <div className="w-full max-w-sm flex flex-col items-center gap-3 sm:gap-4">
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-slate-500">
                  {gameStatus === 'paused'
                    ? 'Game Paused'
                    : gameStatus === 'completed'
                      ? 'Final Standings Saved'
                      : `Turn ${Math.max(1, gameState?.turn_number ?? 1)}`}
                </div>
                <div className="font-display text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
                  {activeTeam ? activeTeam.team_name : 'ALGO QUEST'}
                </div>
                {activeTeam && gameActive && (
                  <div className="text-xs text-teal-700 font-medium">
                    {isMyTurn
                      ? questionActive
                        ? 'Answer the active question'
                        : 'Your turn — roll the dice'
                      : questionActive
                        ? `Answering now${remainingSeconds !== null ? ` · ${remainingSeconds}s left` : ''}`
                        : 'Rolling next…'}
                  </div>
                )}
              </div>

              <DiceFace value={gameState?.dice_value ?? null} rolling={rolling} size="lg" />

              {onRollDice && gameActive && (
                <button
                  type="button"
                  onClick={onRollDice}
                  disabled={!canRoll}
                  className={`px-6 py-2.5 rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                    canRoll
                      ? 'bg-teal-600 text-white hover:bg-teal-700 shadow-sm cursor-pointer'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {rolling
                    ? 'Rolling…'
                    : questionActive
                      ? 'Question in Progress'
                      : !isMyTurn
                        ? 'Waiting for Turn'
                        : 'Roll Dice'}
                </button>
              )}

              {gameState?.last_event && (
                <div className="w-full bg-teal-50/70 border border-teal-100 rounded-xl px-3.5 py-2.5 text-center">
                  <div className="text-xs font-semibold text-teal-900">
                    {gameState.last_event.title}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    {gameState.last_event.detail}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
