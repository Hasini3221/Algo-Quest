import React from 'react';
import { Trophy } from 'lucide-react';
import { getTeamColor } from '../lib/board';
import type { GameResultRecord, TeamRecord } from '../types/game';

interface LeaderboardPanelProps {
  teams: TeamRecord[];
  results?: GameResultRecord[];
  activeTeamId?: string | null;
  highlightTeamId?: string | null;
  title?: string;
}

export function LeaderboardPanel({
  teams,
  results = [],
  activeTeamId = null,
  highlightTeamId = null,
  title = 'Live Leaderboard',
}: LeaderboardPanelProps) {
  const approvedTeams = teams.filter((t) => t.status === 'approved');
  const colorMap = new Map<string, string>();
  approvedTeams.forEach((team, idx) => {
    colorMap.set(team.id, getTeamColor(idx, team.token_color));
  });

  const rows =
    results.length > 0
      ? results.map((r) => ({
          id: r.team_id,
          name: r.team_name ?? teams.find((t) => t.id === r.team_id)?.team_name ?? 'Team',
          coins: r.final_coins,
          position: r.final_position,
          rank: r.rank,
          color: colorMap.get(r.team_id) ?? '#0D9488',
        }))
      : [...approvedTeams]
          .sort((a, b) => {
            if (b.coins !== a.coins) return b.coins - a.coins;
            if (b.position !== a.position) return b.position - a.position;
            return a.team_name.localeCompare(b.team_name);
          })
          .map((t, idx) => ({
            id: t.id,
            name: t.team_name,
            coins: t.coins ?? 0,
            position: t.position ?? 0,
            rank: idx + 1,
            color: colorMap.get(t.id) ?? '#0D9488',
          }));

  return (
    <div className="aq-card p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h3 className="font-display text-base font-semibold text-slate-900">{title}</h3>
        <span className="text-xs text-slate-500 tabular-nums">
          {rows.length} {rows.length === 1 ? 'team' : 'teams'}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-slate-500 py-4 text-center">
          Approved teams will appear here once registered.
        </p>
      ) : (
        <div className="divide-y divide-slate-100">
          {rows.map((row) => {
            const isActive = row.id === activeTeamId;
            const isMine = row.id === highlightTeamId;
            return (
              <div
                key={row.id}
                className={`flex items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-lg transition-colors ${
                  isMine ? 'bg-teal-50/70' : isActive ? 'bg-slate-50' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 text-center font-mono text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                    {row.rank === 1 ? (
                      <Trophy className="w-4 h-4 text-amber-500 mx-auto" />
                    ) : (
                      row.rank
                    )}
                  </span>
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-white shadow-xs"
                    style={{ backgroundColor: row.color }}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {row.name}
                      {isMine ? (
                        <span className="text-xs text-teal-700 font-normal"> · You</span>
                      ) : null}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      Tile {String(row.position + 1).padStart(2, '0')}
                      {isActive ? ' · Current turn' : ''}
                    </div>
                  </div>
                </div>

                <div className="font-mono text-sm font-semibold text-teal-800 tabular-nums shrink-0">
                  {row.coins}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
