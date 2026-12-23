import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Users } from 'lucide-react';
import { AlgoZenithLogo } from '../components/AlgoZenithLogo';
import { api } from '../lib/api';
import { formatGameStatus, getTeamColor, isActiveGameStatus } from '../lib/board';
import { supabase } from '../lib/supabase';
import type { PublicGameSnapshot, TeamRecord } from '../types/game';

interface LobbyPageProps {
  roomCode: string;
  onNavigate: (path: string) => void;
}

export function LobbyPage({ roomCode, onNavigate }: LobbyPageProps) {
  const code = roomCode.trim().toUpperCase();
  const [snapshot, setSnapshot] = useState<PublicGameSnapshot | null>(null);
  const [myTeam, setMyTeam] = useState<TeamRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLobby = useCallback(async () => {
    try {
      const [pub, me] = await Promise.all([api.getPublicGame(code), api.getMyTeam(code)]);
      setSnapshot(pub);
      setMyTeam(me.team);

      if (!me.team || me.team.status !== 'approved') {
        onNavigate(`/join/${code}`);
        return;
      }

      if (isActiveGameStatus(pub.game.status) || pub.game.status === 'paused' || pub.game.status === 'completed') {
        onNavigate(`/play/${code}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load lobby.');
    }
  }, [code, onNavigate]);

  useEffect(() => {
    loadLobby();
  }, [loadLobby]);

  useEffect(() => {
    if (!supabase || !snapshot?.game.id) return;
    const gameId = snapshot.game.id;
    const channel = supabase
      .channel(`lobby-${gameId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
        () => loadLobby()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'teams', filter: `game_id=eq.${gameId}` },
        () => loadLobby()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_state', filter: `game_id=eq.${gameId}` },
        () => loadLobby()
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [snapshot?.game.id, loadLobby]);

  // Fallback sync check in case realtime disconnects
  useEffect(() => {
    const interval = window.setInterval(loadLobby, 5000);
    return () => window.clearInterval(interval);
  }, [loadLobby]);

  const approvedTeams = snapshot?.teams.filter((t) => t.status === 'approved') ?? [];

  return (
    <div className="min-h-screen bg-teal-50/30 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <span className="font-display text-lg font-bold text-slate-900">ALGO QUEST</span>
          <span className="font-mono text-sm font-semibold text-teal-800">Room {code}</span>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10 space-y-6">
        {error && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="aq-card p-6 sm:p-8 bg-white text-center space-y-4">
          <div className="flex justify-center">
            <AlgoZenithLogo height={72} />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold text-teal-700">ALGO QUEST · Think. Code. Compete.</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              {myTeam ? myTeam.team_name : 'Game Lobby'}
            </h1>
            <p className="text-sm text-slate-600">
              You are approved for room{' '}
              <span className="font-mono font-semibold text-teal-800">{code}</span>. Waiting for
              AlgoZenith to start the game.
            </p>
          </div>

          <div className="pt-2 text-xs text-slate-500">
            <span>Status: {snapshot ? formatGameStatus(snapshot.game.status) : 'Loading…'}</span>
            {snapshot && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">{snapshot.game.question_limit} questions</span>
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">{snapshot.game.timer_seconds}s timer</span>
              </>
            )}
          </div>
        </div>

        <div className="aq-card p-6 bg-white space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-700" />
              Approved Teams
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">{approvedTeams.length} ready</span>
          </div>

          {approvedTeams.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">Loading team roster…</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {approvedTeams.map((team, idx) => (
                <div
                  key={team.id}
                  className={`flex items-center gap-3 p-3 rounded-xl border ${
                    team.id === myTeam?.id
                      ? 'bg-teal-50 border-teal-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <span
                    className="w-7 h-7 rounded-full text-white text-xs font-semibold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: getTeamColor(idx, team.token_color) }}
                  >
                    {team.team_name.trim().slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {team.team_name}
                    </div>
                    {team.id === myTeam?.id && (
                      <div className="text-[11px] font-medium text-teal-700">Your team</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
