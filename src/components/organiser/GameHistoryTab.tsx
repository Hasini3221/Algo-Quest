import React, { useState } from 'react';
import { ChevronRight, Trophy, X } from 'lucide-react';
import { formatGameStatus, formatStatusClasses } from '../../lib/board';
import type { GameHistoryItem } from '../../types/game';

interface GameHistoryTabProps {
  games: GameHistoryItem[];
  onOpenGame: (gameId: string) => void;
}

export function GameHistoryTab({ games, onOpenGame }: GameHistoryTabProps) {
  const [selected, setSelected] = useState<GameHistoryItem | null>(null);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900">
          Game History & Results
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Review previous rooms, winners, and final saved leaderboards.
        </p>
      </div>

      {games.length === 0 ? (
        <div className="aq-card-flat p-10 text-center text-sm text-slate-500">
          No games have been created yet. Create a game to generate a room code and QR link.
        </div>
      ) : (
        <div className="aq-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Room Code</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Teams</th>
                <th className="py-3 px-4">Winner</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {games.map((item) => (
                <tr key={item.game.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono font-semibold text-teal-800 whitespace-nowrap">
                    {item.game.room_code}
                  </td>
                  <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                    {new Date(item.game.created_at).toLocaleDateString(undefined, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </td>
                  <td className={`py-3 px-4 font-medium whitespace-nowrap ${formatStatusClasses(item.game.status)}`}>
                    {formatGameStatus(item.game.status)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {item.team_count}
                  </td>
                  <td className="py-3 px-4 text-slate-900">
                    {item.winner_name ? (
                      <span>
                        {item.winner_name}
                        <span className="text-xs font-mono text-slate-500 tabular-nums">
                          {' '}
                          ({item.winner_coins} coins)
                        </span>
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        item.results.length > 0 ? setSelected(item) : onOpenGame(item.game.id)
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      {item.results.length > 0 ? 'View Results' : 'Manage Room'}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="aq-card p-6 bg-white w-full max-w-xl space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500">
                  Saved Results · Room{' '}
                  <span className="font-mono font-semibold text-teal-700">
                    {selected.game.room_code}
                  </span>
                </div>
                <h3 className="font-display text-xl font-bold text-slate-900 mt-0.5">
                  Final Leaderboard
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close results"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selected.results.slice(0, 3).length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {selected.results.slice(0, 3).map((r) => (
                  <div
                    key={r.id}
                    className={`p-4 rounded-xl border text-center ${
                      r.rank === 1
                        ? 'bg-teal-50 border-teal-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="text-xs font-medium text-slate-500 flex items-center justify-center gap-1">
                      {r.rank === 1 && <Trophy className="w-3.5 h-3.5 text-amber-500" />}
                      {r.rank === 1 ? 'Winner' : r.rank === 2 ? '2nd Place' : '3rd Place'}
                    </div>
                    <div className="font-display text-base font-bold text-slate-900 mt-1 truncate">
                      {r.team_name}
                    </div>
                    <div className="font-mono text-sm font-semibold text-teal-800 tabular-nums mt-0.5">
                      {r.final_coins} coins
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {selected.results.map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div className="flex items-center gap-3">
                    <span className="w-6 font-mono text-xs text-slate-500 tabular-nums">
                      #{r.rank}
                    </span>
                    <span className="font-medium text-slate-900">{r.team_name}</span>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    Tile {r.final_position + 1} ·{' '}
                    <span className="font-mono text-sm font-semibold text-teal-800">
                      {r.final_coins} coins
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
