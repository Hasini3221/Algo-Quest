import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, PauseCircle, Trophy, WifiOff, XCircle } from 'lucide-react';
import { AlgoZenithLogo } from '../components/AlgoZenithLogo';
import { BoardView } from '../components/BoardView';
import { CoinResultPopup, useGamePopups } from '../components/GamePopups';
import { LeaderboardPanel } from '../components/LeaderboardPanel';
import { soundFx } from '../components/SoundFX';
import { api } from '../lib/api';
import { formatGameStatus, isActiveGameStatus } from '../lib/board';
import { supabase } from '../lib/supabase';
import type { PublicGameSnapshot, TeamRecord } from '../types/game';

interface PlayGamePageProps {
  roomCode: string;
  onNavigate: (path: string) => void;
}

export function PlayGamePage({ roomCode, onNavigate }: PlayGamePageProps) {
  const code = roomCode.trim().toUpperCase();
  const [snapshot, setSnapshot] = useState<PublicGameSnapshot | null>(null);
  const [myTeam, setMyTeam] = useState<TeamRecord | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [submittedQuestionId, setSubmittedQuestionId] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const timeoutReportedRef = useRef<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    try {
      const [pub, me] = await Promise.all([api.getPublicGame(code), api.getMyTeam(code)]);
      const serverMs = new Date(pub.serverTime).getTime();
      if (Number.isFinite(serverMs)) {
        setServerOffsetMs(serverMs - Date.now());
      }
      setSnapshot(pub);
      setMyTeam(me.team);
      setOffline(false);

      if (pub.game.status === 'registration_open' || pub.game.status === 'waiting_for_approval' || pub.game.status === 'ready') {
        if (me.team?.status === 'approved') {
          onNavigate(`/lobby/${code}`);
        }
      }
    } catch (err) {
      setOffline(true);
      setError(err instanceof Error ? err.message : 'Connection issue. Reconnecting…');
    }
  }, [code, onNavigate]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  // Reset selected option when question changes
  const activeQuestionId = snapshot?.currentQuestion?.id ?? null;
  useEffect(() => {
    if (activeQuestionId && activeQuestionId !== submittedQuestionId) {
      setSelectedOption(null);
    }
  }, [activeQuestionId, submittedQuestionId]);

  // Supabase Realtime subscription
  useEffect(() => {
    if (!supabase || !snapshot?.game.id) return;
    const gameId = snapshot.game.id;

    const channel = supabase
      .channel(`play-${gameId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
        () => loadSnapshot()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'teams', filter: `game_id=eq.${gameId}` },
        () => loadSnapshot()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_state', filter: `game_id=eq.${gameId}` },
        () => loadSnapshot()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_results', filter: `game_id=eq.${gameId}` },
        () => loadSnapshot()
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [snapshot?.game.id, loadSnapshot]);

  // Periodic reconnect safety sync
  useEffect(() => {
    const interval = window.setInterval(loadSnapshot, 6000);
    return () => window.clearInterval(interval);
  }, [loadSnapshot]);

  // Server-authoritative countdown timer
  useEffect(() => {
    const state = snapshot?.gameState;
    const game = snapshot?.game;
    if (!game || !state?.current_question_id || !state.question_started_at) {
      setRemainingSeconds(null);
      return;
    }

    if (game.status === 'paused') {
      setRemainingSeconds(state.paused_remaining_seconds ?? 0);
      return;
    }

    const tick = () => {
      const startedMs = new Date(state.question_started_at!).getTime();
      const approxServerNow = Date.now() + serverOffsetMs;
      const elapsedSec = (approxServerNow - startedMs) / 1000;
      const left = Math.max(0, Math.ceil(game.timer_seconds - elapsedSec));
      setRemainingSeconds(left);

      if (left === 0 && isActiveGameStatus(game.status) && timeoutReportedRef.current !== state.current_question_id) {
        timeoutReportedRef.current = state.current_question_id;
        api
          .reportTimeout(code, state.current_question_id!)
          .then(() => loadSnapshot())
          .catch(() => {
            timeoutReportedRef.current = null;
          });
      }
    };

    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [snapshot, serverOffsetMs, code, loadSnapshot]);

  const handleRollDice = async () => {
    setError(null);
    setRolling(true);
    soundFx.roll();
    try {
      const res = await api.rollDice(code);
      if (res.coins_delta && res.coins_delta > 0 && !res.question_id) {
        soundFx.bonus();
      }
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not roll dice.');
    } finally {
      window.setTimeout(() => setRolling(false), 380);
    }
  };

  const handleSubmitAnswer = async () => {
    if (!snapshot?.currentQuestion || selectedOption === null) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.submitAnswer(code, snapshot.currentQuestion.id, selectedOption);
      setSubmittedQuestionId(snapshot.currentQuestion.id);
      if (res.is_correct) soundFx.correct();
      else soundFx.wrong();
      await loadSnapshot();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit answer.');
    } finally {
      setSubmitting(false);
    }
  };

  const game = snapshot?.game ?? null;
  const gameState = snapshot?.gameState ?? null;
  const currentQuestion = snapshot?.currentQuestion ?? null;
  const teams = snapshot?.teams ?? [];
  const activeTeam = teams.find((t) => t.id === gameState?.active_team_id) ?? null;
  const liveMyTeam = myTeam ? teams.find((t) => t.id === myTeam.id) ?? myTeam : null;
  const isMyTurn = Boolean(liveMyTeam && activeTeam && liveMyTeam.id === activeTeam.id);
  const answerLocked = Boolean(currentQuestion && submittedQuestionId === currentQuestion.id);
  const timerExpired = remainingSeconds !== null && remainingSeconds <= 0;
  const { subjectPopup, coinPopup } = useGamePopups(snapshot);

  return (
    <div className="min-h-screen bg-slate-50/60 flex flex-col">
      <CoinResultPopup popup={coinPopup} />
      {/* Compact Game Header */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <AlgoZenithLogo height={36} />
            <div className="min-w-0 hidden sm:block">
              <div className="font-display text-sm font-bold text-slate-900 leading-none">
                ALGO QUEST
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                Room {code}
                {game ? ` · ${formatGameStatus(game.status)}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {liveMyTeam && (
              <div className="text-right">
                <div className="text-xs font-medium text-slate-900 leading-none">
                  {liveMyTeam.team_name}
                </div>
                <div className="font-mono text-sm font-semibold text-teal-700 tabular-nums mt-0.5">
                  {liveMyTeam.coins} coins
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {offline && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
            <WifiOff className="w-4 h-4 shrink-0" />
            Reconnecting to live game server…
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {game?.status === 'paused' && (
          <div className="flex items-center gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
            <PauseCircle className="w-5 h-5 shrink-0" />
            <div>
              <div className="font-semibold text-sm">Game paused by AlgoZenith</div>
              <div className="text-xs text-amber-800">
                All positions, scores, and question timers are safely preserved. Play resumes shortly.
              </div>
            </div>
          </div>
        )}

        {/* Completed podium */}
        {game?.status === 'completed' && snapshot && (
          <div className="aq-card p-6 sm:p-8 bg-white text-center space-y-6">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-teal-700">Game Completed</div>
              <h1 className="font-display text-3xl font-bold text-slate-900">Final Standings</h1>
            </div>

            {snapshot.results.slice(0, 3).length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl mx-auto">
                {snapshot.results.slice(0, 3).map((r) => (
                  <div
                    key={r.id}
                    className={`p-5 rounded-2xl border ${
                      r.rank === 1
                        ? 'bg-teal-50 border-teal-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-600 flex items-center justify-center gap-1">
                      {r.rank === 1 && <Trophy className="w-4 h-4 text-amber-500" />}
                      {r.rank === 1 ? 'Winner' : r.rank === 2 ? '2nd Place' : '3rd Place'}
                    </div>
                    <div className="font-display text-xl font-bold text-slate-900 mt-1">
                      {r.team_name}
                    </div>
                    <div className="font-mono text-base font-semibold text-teal-800 tabular-nums mt-1">
                      {r.final_coins} coins
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Tile {r.final_position + 1}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Active Board + Leaderboard */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-5">
            <div className="aq-card p-3 sm:p-4 bg-white">
              <BoardView
                teams={teams}
                gameState={gameState}
                gameStatus={game?.status ?? 'draft'}
                myTeamId={liveMyTeam?.id ?? null}
                onRollDice={liveMyTeam ? handleRollDice : undefined}
                rolling={rolling}
                remainingSeconds={remainingSeconds}
                subjectPopup={subjectPopup}
              />
            </div>

            {/* Active Question Card */}
            {currentQuestion && game?.status !== 'completed' && (
              <div className="aq-card p-5 sm:p-6 bg-white space-y-5 animate-aq-fade-up">
                <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-xs font-semibold text-teal-700">
                      {currentQuestion.category} Question
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {activeTeam ? `Active team: ${activeTeam.team_name}` : ''}
                    </div>
                  </div>
                  <div
                    className={`font-mono text-2xl font-semibold tabular-nums ${
                      remainingSeconds !== null && remainingSeconds <= 5
                        ? 'text-rose-600'
                        : 'text-slate-900'
                    }`}
                  >
                    {remainingSeconds !== null ? `${remainingSeconds}s` : '—'}
                  </div>
                </div>

                <p className="font-display text-lg sm:text-xl font-semibold text-slate-900 leading-snug">
                  {currentQuestion.question_text}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentQuestion.options.map((opt, idx) => {
                    const selected = selectedOption === idx;
                    const disabled = !isMyTurn || answerLocked || timerExpired || !isActiveGameStatus(game?.status);
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedOption(idx)}
                        className={`text-left px-4 py-3 rounded-xl border text-sm transition-all ${
                          selected
                            ? 'bg-teal-50 border-teal-500 text-teal-900 font-medium ring-1 ring-teal-500'
                            : 'bg-white border-slate-200 text-slate-800 hover:border-teal-300'
                        } ${disabled ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
                      >
                        <span className="font-mono text-xs text-slate-500 mr-2">
                          {['A', 'B', 'C', 'D'][idx]}.
                        </span>
                        {opt}
                      </button>
                    );
                  })}
                </div>

                {isMyTurn ? (
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-xs text-slate-500">
                      Correct: +100 coins · Wrong: -100 coins · Timeout: 0
                    </span>
                    <button
                      type="button"
                      disabled={
                        selectedOption === null ||
                        submitting ||
                        answerLocked ||
                        timerExpired ||
                        !isActiveGameStatus(game?.status)
                      }
                      onClick={handleSubmitAnswer}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {submitting
                        ? 'Checking…'
                        : answerLocked
                          ? 'Answer Submitted'
                          : timerExpired
                            ? 'Time Expired'
                            : 'Submit Answer'}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Watching {activeTeam?.team_name ?? 'active team'} answer. Your turn updates automatically.
                  </p>
                )}
              </div>
            )}

            {/* Last Answer / Event Feedback Banner */}
            {!currentQuestion && gameState?.last_event && (
              <div className="aq-card p-4 bg-white flex items-start gap-3">
                {gameState.last_event.type === 'answer' ? (
                  gameState.last_event.is_correct ? (
                    <CheckCircle2 className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  )
                ) : null}
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {gameState.last_event.title}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {gameState.last_event.detail}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 space-y-5">
            <LeaderboardPanel
              teams={teams}
              results={snapshot?.results ?? []}
              activeTeamId={gameState?.active_team_id ?? null}
              highlightTeamId={liveMyTeam?.id ?? null}
              title={game?.status === 'completed' ? 'Final Leaderboard' : 'Live Leaderboard'}
            />

            {!liveMyTeam && (
              <div className="aq-card p-5 text-center space-y-3">
                <p className="text-xs text-slate-600">
                  You are viewing this match in spectator mode.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate(`/join/${code}`)}
                  className="px-4 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-xl hover:bg-teal-100 cursor-pointer"
                >
                  Open Join Page
                </button>
              </div>
            )}

            {game && (
              <div className="aq-card-flat p-4 text-xs text-slate-500 flex items-center justify-between">
                <span>Question Progress</span>
                <span className="font-mono font-semibold text-slate-800 tabular-nums">
                  {gameState?.questions_asked_count ?? game.questions_asked_count ?? 0} /{' '}
                  {game.question_limit}
                </span>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
