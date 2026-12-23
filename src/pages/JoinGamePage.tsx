import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Clock, XCircle } from 'lucide-react';
import { AlgoZenithLogo } from '../components/AlgoZenithLogo';
import { api } from '../lib/api';
import { formatGameStatus, isActiveGameStatus } from '../lib/board';
import { supabase } from '../lib/supabase';
import type { GameRecord, PublicGameSnapshot, TeamRecord } from '../types/game';

interface JoinGamePageProps {
  initialRoomCode?: string;
  onNavigate: (path: string) => void;
}

export function JoinGamePage({ initialRoomCode = '', onNavigate }: JoinGamePageProps) {
  const normalizedInitialCode = initialRoomCode.trim().toUpperCase();
  const [roomCode, setRoomCode] = useState(normalizedInitialCode);
  const [activeCode, setActiveCode] = useState(normalizedInitialCode);
  const [snapshot, setSnapshot] = useState<PublicGameSnapshot | null>(null);
  const [myTeam, setMyTeam] = useState<TeamRecord | null>(null);
  const [teamName, setTeamName] = useState('');
  const [loading, setLoading] = useState(Boolean(initialRoomCode));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRoom = useCallback(
    async (enteredRoomCode: string) => {
      const normalized = enteredRoomCode.trim().toUpperCase();
      if (!normalized) return;
      setLoading(true);
      setError(null);
      try {
        let resolvedSnapshot: PublicGameSnapshot;

        if (supabase) {
          const { data, error: rpcError } = await supabase.rpc('lookup_game_by_room_code', {
            p_room_code: normalized,
          });

          if (rpcError) {
            throw new Error(
              rpcError.message
                ? `Could not verify room code: ${rpcError.message}`
                : 'Unable to look up this room right now. Please try again.'
            );
          }

          const gameRecord = (Array.isArray(data) ? data[0] : data) as GameRecord | null | undefined;
          if (!gameRecord || !gameRecord.id) {
            setSnapshot(null);
            setError(
              `Room code "${normalized}" was not found. Check the code on the screen or scan the QR code again.`
            );
            return;
          }

          resolvedSnapshot = {
            game: gameRecord,
            teams: [],
            gameState: null,
            currentQuestion: null,
            results: [],
            serverTime: new Date().toISOString(),
            totalConfiguredQuestions: 0,
          };
        } else {
          resolvedSnapshot = await api.getPublicGame(normalized);
        }

        const me = await api.getMyTeam(normalized).catch(() => ({ team: null }));
        setSnapshot(resolvedSnapshot);
        setActiveCode(normalized);
        if (me.team) {
          setMyTeam(me.team);
          if (me.team.status === 'approved') {
            if (
              isActiveGameStatus(resolvedSnapshot.game.status) ||
              resolvedSnapshot.game.status === 'paused' ||
              resolvedSnapshot.game.status === 'completed'
            ) {
              onNavigate(`/play/${normalized}`);
            } else {
              onNavigate(`/lobby/${normalized}`);
            }
          }
        }
      } catch (err) {
        setSnapshot(null);
        setError(err instanceof Error ? err.message : 'Unable to look up this room. Please try again.');
      } finally {
        setLoading(false);
      }
    },
    [onNavigate]
  );

  useEffect(() => {
    if (initialRoomCode) {
      loadRoom(initialRoomCode);
    }
  }, [initialRoomCode, loadRoom]);

  // Real-time watch for approval/rejection and game status changes
  useEffect(() => {
    if (!supabase || !snapshot?.game.id || !myTeam?.id) return;
    const gameId = snapshot.game.id;
    const teamId = myTeam.id;

    const channel = supabase
      .channel(`join-team-${teamId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'teams', filter: `id=eq.${teamId}` },
        (payload) => {
          const updated = payload.new as TeamRecord;
          setMyTeam(updated);
          if (updated.status === 'approved') {
            onNavigate(`/lobby/${activeCode}`);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
        () => {
          loadRoom(activeCode);
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [snapshot?.game.id, myTeam?.id, activeCode, loadRoom, onNavigate]);

  // Polling fallback when waiting for approval without Realtime
  useEffect(() => {
    if (!myTeam || myTeam.status !== 'pending' || !activeCode) return;
    const interval = window.setInterval(() => {
      api
        .getMyTeam(activeCode)
        .then((res) => {
          if (res.team) {
            setMyTeam(res.team);
            if (res.team.status === 'approved') {
              onNavigate(`/lobby/${activeCode}`);
            }
          }
        })
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(interval);
  }, [myTeam, activeCode, onNavigate]);

  const handleLookupRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomCode.trim()) {
      setError('Enter the room code shown on the event screen.');
      return;
    }
    const clean = roomCode.trim().toUpperCase();
    onNavigate(`/join/${clean}`);
    loadRoom(clean);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!activeCode) return;
    if (teamName.trim().length < 2) {
      setError('Enter a team name (at least 2 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.joinGame(activeCode, teamName.trim());
      setMyTeam(res.team);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join this room.');
    } finally {
      setSubmitting(false);
    }
  };

  const canRegister =
    snapshot &&
    snapshot.game.status === 'registration_open' &&
    snapshot.game.registration_open === true;

  return (
    <div className="min-h-screen bg-teal-50/30 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-teal-700 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            ALGO QUEST
          </button>
          {activeCode && (
            <span className="font-mono text-sm font-semibold text-teal-800 whitespace-nowrap">
              {activeCode}
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md aq-card p-6 sm:p-8 bg-white space-y-6">
          <div className="flex flex-col items-center text-center gap-3">
            <AlgoZenithLogo height={68} />
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">Team Registration</h1>
              <p className="text-sm text-slate-600 mt-1">Think. Code. Compete.</p>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-6 text-center text-sm text-slate-500">Checking room status…</div>
          ) : !snapshot ? (
            <form onSubmit={handleLookupRoom} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="room-code-input" className="block text-sm font-medium text-slate-700">
                  Room Code
                </label>
                <input
                  id="room-code-input"
                  type="text"
                  maxLength={10}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="Enter 6-character code"
                  className="w-full px-3.5 py-2.5 font-mono text-lg text-center tracking-widest uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 transition-colors cursor-pointer"
              >
                Continue to Room
              </button>
            </form>
          ) : myTeam?.status === 'pending' ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
                <Clock className="w-6 h-6 text-amber-600" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Waiting for Approval
                </h2>
                <p className="text-sm text-slate-600">
                  Your team <span className="font-semibold text-slate-900">{myTeam.team_name}</span>{' '}
                  has submitted a request for room{' '}
                  <span className="font-mono font-semibold text-teal-800">{activeCode}</span>.
                </p>
              </div>
              <p className="text-xs text-slate-500">
                Stay on this screen. You will enter the lobby automatically once AlgoZenith approves your team.
              </p>
            </div>
          ) : myTeam?.status === 'rejected' ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
                <XCircle className="w-6 h-6 text-rose-600" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-slate-900">Request Declined</h2>
                <p className="text-sm text-slate-600">
                  Your join request for <span className="font-semibold">{myTeam.team_name}</span> was not approved by the organiser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                Return Home
              </button>
            </div>
          ) : !canRegister ? (
            <div className="text-center space-y-3 py-2">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Registration Closed
              </h2>
              <p className="text-sm text-slate-600">
                Room <span className="font-mono font-semibold text-teal-800">{activeCode}</span> is
                currently <span className="font-medium">{formatGameStatus(snapshot.game.status)}</span>.
                New teams cannot join at this stage.
              </p>
            </div>
          ) : (
            <form onSubmit={handleJoin} className="space-y-4">
              <div className="text-center text-xs text-slate-500">
                Joining room{' '}
                <span className="font-mono font-semibold text-teal-800">{activeCode}</span>
                <span aria-hidden="true"> · </span>
                <span>{snapshot.game.question_limit} questions</span>
                <span aria-hidden="true"> · </span>
                <span>{snapshot.game.timer_seconds}s timer</span>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="team-name-input" className="block text-sm font-medium text-slate-700">
                  Team Name
                </label>
                <input
                  id="team-name-input"
                  type="text"
                  maxLength={40}
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Enter your unique team name"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <p className="text-xs text-slate-500">
                  Enter only your team name. No personal details are collected.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? 'Submitting Request…' : 'Request to Join'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
