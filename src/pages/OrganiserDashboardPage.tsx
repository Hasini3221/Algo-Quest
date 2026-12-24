import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  History,
  LayoutGrid,
  LogOut,
  Pause,
  Play,
  PlusCircle,
  SkipForward,
  Square,
  Users,
  X,
} from 'lucide-react';
import { AlgoZenithLogo } from '../components/AlgoZenithLogo';
import { BoardView } from '../components/BoardView';
import { CoinResultPopup, useGamePopups } from '../components/GamePopups';
import { LeaderboardPanel } from '../components/LeaderboardPanel';
import { QrCodePanel } from '../components/QrCodePanel';
import { GameConfigTab } from '../components/organiser/GameConfigTab';
import { GameHistoryTab } from '../components/organiser/GameHistoryTab';
import { QuestionBankTab } from '../components/organiser/QuestionBankTab';
import { api } from '../lib/api';
import { formatGameStatus, formatStatusClasses, isActiveGameStatus } from '../lib/board';
import { supabase } from '../lib/supabase';
import type {
  GameHistoryItem,
  GameRecord,
  PublicGameSnapshot,
  QuestionRecord,
} from '../types/game';

interface OrganiserDashboardPageProps {
  organiser: { id: string; name: string; user_id: string };
  onNavigate: (path: string) => void;
  onSignOut: () => void;
}

type DashboardTab = 'live' | 'create' | 'questions' | 'history';

export function OrganiserDashboardPage({
  organiser,
  onNavigate,
  onSignOut,
}: OrganiserDashboardPageProps) {
  const [tab, setTab] = useState<DashboardTab>('live');
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [games, setGames] = useState<GameHistoryItem[]>([]);
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<PublicGameSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, gRes] = await Promise.all([api.listQuestions(), api.listGames()]);
      setQuestions(qRes.questions);
      setGames(gRes.games);
      if (!activeGameId && gRes.games.length > 0) {
        const preferred =
          gRes.games.find((g) => g.game.status !== 'completed') ?? gRes.games[0];
        setActiveGameId(preferred.game.id);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load organiser data.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeGameId]);

  const loadActiveGame = useCallback(async (gameId: string) => {
    try {
      const detail = await api.getGameDetail(gameId);
      setSnapshot(detail.snapshot);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not load room state.',
      });
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeGameId) {
      loadActiveGame(activeGameId);
    }
  }, [activeGameId, loadActiveGame]);

  // Real-time subscriptions for live game updates
  useEffect(() => {
    if (!supabase || !activeGameId) return;
    const channel = supabase
      .channel(`organiser-game-${activeGameId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'games', filter: `id=eq.${activeGameId}` },
        () => loadActiveGame(activeGameId)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'teams', filter: `game_id=eq.${activeGameId}` },
        () => loadActiveGame(activeGameId)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_state', filter: `game_id=eq.${activeGameId}` },
        () => loadActiveGame(activeGameId)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_results', filter: `game_id=eq.${activeGameId}` },
        () => loadActiveGame(activeGameId)
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [activeGameId, loadActiveGame]);

  // Live countdown ticker matching server timestamp
  useEffect(() => {
    if (!snapshot?.gameState?.current_question_id || !snapshot.gameState.question_started_at) {
      setRemainingSeconds(null);
      return;
    }
    if (snapshot.game.status === 'paused') {
      setRemainingSeconds(snapshot.gameState.paused_remaining_seconds ?? 0);
      return;
    }
    const tick = () => {
      const start = new Date(snapshot.gameState!.question_started_at!).getTime();
      const elapsed = (Date.now() - start) / 1000;
      const left = Math.max(0, Math.ceil(snapshot.game.timer_seconds - elapsed));
      setRemainingSeconds(left);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [snapshot]);

  const handleToggleSelectQuestion = (id: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleGameCreated = async (game: GameRecord) => {
    setFeedback({ type: 'ok', text: `Room ${game.room_code} created with QR code ready.` });
    setActiveGameId(game.id);
    setTab('live');
    await loadAll();
    await loadActiveGame(game.id);
  };

  const runStatusAction = async (
    action: 'open_registration' | 'close_registration' | 'ready' | 'start' | 'pause' | 'resume' | 'end'
  ) => {
    if (!activeGameId) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await api.setGameStatus(activeGameId, action);
      setFeedback({ type: 'ok', text: res.message });
      setConfirmEndOpen(false);
      await loadActiveGame(activeGameId);
      const gRes = await api.listGames();
      setGames(gRes.games);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Action could not be completed.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReviewTeam = async (teamId: string, decision: 'approved' | 'rejected') => {
    setFeedback(null);
    try {
      const res = await api.reviewTeam(teamId, decision, activeGameId ?? undefined);
      setFeedback({
        type: 'ok',
        text: `${res.team.team_name} has been ${decision === 'approved' ? 'approved' : 'rejected'}.`,
      });
      if (activeGameId) await loadActiveGame(activeGameId);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update team status.',
      });
    }
  };

  const handleAdvanceTurn = async () => {
    if (!activeGameId) return;
    setActionBusy(true);
    try {
      await api.advanceTurn(activeGameId);
      await loadActiveGame(activeGameId);
      setFeedback({ type: 'ok', text: 'Turn advanced to next approved team.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not advance turn.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    onSignOut();
    onNavigate('/');
  };

  const pendingTeams = snapshot?.teams.filter((t) => t.status === 'pending') ?? [];
  const approvedTeams = snapshot?.teams.filter((t) => t.status === 'approved') ?? [];
  const rejectedTeams = snapshot?.teams.filter((t) => t.status === 'rejected') ?? [];
  const game = snapshot?.game ?? null;
  const { subjectPopup, coinPopup } = useGamePopups(snapshot);

  return (
    <div className="min-h-screen bg-slate-50/70 flex flex-col lg:flex-row">
      <CoinResultPopup popup={coinPopup} />
      {/* Sidebar */}
      <aside className="lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col shrink-0">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between lg:block">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex flex-col items-start gap-2 cursor-pointer"
          >
            <AlgoZenithLogo height={48} />
            <div>
              <div className="font-display text-sm font-bold text-slate-900 leading-none">
                ALGO QUEST
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{organiser.name} Organiser</div>
            </div>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="lg:hidden inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-rose-700 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {[
            { id: 'live' as const, label: 'Live Control', icon: LayoutGrid },
            { id: 'create' as const, label: 'New Game', icon: PlusCircle },
            { id: 'questions' as const, label: 'Question Bank', icon: BookOpen },
            { id: 'history' as const, label: 'Game History', icon: History },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block mt-auto p-4 border-t border-slate-100">
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6">
        {feedback && (
          <div
            className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
              feedback.type === 'ok'
                ? 'bg-teal-50 border-teal-200 text-teal-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span className="flex items-center gap-2">
              {feedback.type === 'err' && <AlertCircle className="w-4 h-4 shrink-0" />}
              {feedback.text}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading && !snapshot ? (
          <div className="aq-card p-10 text-center text-sm text-slate-500">
            Loading organiser workspace…
          </div>
        ) : tab === 'questions' ? (
          <QuestionBankTab
            questions={questions}
            selectedQuestionIds={selectedQuestionIds}
            onToggleSelect={handleToggleSelectQuestion}
            onQuestionsChange={setQuestions}
          />
        ) : tab === 'create' ? (
          <GameConfigTab
            questions={questions}
            selectedQuestionIds={selectedQuestionIds}
            onSelectedQuestionsChange={setSelectedQuestionIds}
            onGameCreated={handleGameCreated}
          />
        ) : tab === 'history' ? (
          <GameHistoryTab
            games={games}
            onOpenGame={(gameId) => {
              setActiveGameId(gameId);
              setTab('live');
            }}
          />
        ) : !game ? (
          <div className="aq-card p-10 text-center space-y-4">
            <h2 className="font-display text-2xl font-bold text-slate-900">
              No active game room yet
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Add questions to your Question Bank and create a new game room to generate a unique
              QR code for player teams.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setTab('questions')}
                className="px-4 py-2.5 text-sm font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-xl hover:bg-teal-100 cursor-pointer"
              >
                Manage Questions ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('create')}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 cursor-pointer"
              >
                Create New Game
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Header & controls */}
            <div className="aq-card p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                  <span>Room</span>
                  <span className="font-mono font-semibold text-teal-800">{game.room_code}</span>
                  <span aria-hidden="true">·</span>
                  <span className={`font-semibold ${formatStatusClasses(game.status)}`}>
                    {formatGameStatus(game.status)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {snapshot?.gameState?.questions_asked_count ?? game.questions_asked_count ?? 0}{' '}
                    / {game.question_limit} questions
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{game.timer_seconds}s timer</span>
                </div>
                <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
                  Organiser Control Room
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isActiveGameStatus(game.status) &&
                  game.status !== 'paused' &&
                  game.status !== 'completed' && (
                    <>
                      {game.registration_open ? (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => runStatusAction('close_registration')}
                          className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          Close Registration
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => runStatusAction('open_registration')}
                          className="px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-xl hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                        >
                          Open Registration
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => runStatusAction('start')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Start Game
                      </button>
                    </>
                  )}

                {isActiveGameStatus(game.status) && (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => runStatusAction('pause')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause Game
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleAdvanceTurn}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      Skip Turn
                    </button>
                  </>
                )}

                {game.status === 'paused' && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => runStatusAction('resume')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume Game
                  </button>
                )}

                {game.status !== 'completed' && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setConfirmEndOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    End Game
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Board & Current Question */}
              <div className="xl:col-span-8 space-y-6">
                <div className="aq-card p-3 sm:p-4">
                  <BoardView
                    teams={snapshot?.teams ?? []}
                    gameState={snapshot?.gameState ?? null}
                    gameStatus={game.status}
                    remainingSeconds={remainingSeconds}
                    subjectPopup={subjectPopup}
                  />
                </div>

                {snapshot?.currentQuestion && (
                  <div className="aq-card p-5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-teal-700">
                        Active Question · {snapshot.currentQuestion.category}
                      </span>
                      <span className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                        {remainingSeconds !== null ? `${remainingSeconds}s` : '—'}
                      </span>
                    </div>
                    <p className="font-display text-lg font-semibold text-slate-900">
                      {snapshot.currentQuestion.question_text}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {snapshot.currentQuestion.options.map((opt, idx) => (
                        <div
                          key={idx}
                          className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
                        >
                          <span className="font-mono text-xs text-slate-500 mr-2">
                            {['A', 'B', 'C', 'D'][idx]}.
                          </span>
                          {opt}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: QR, Team Approval, Live Leaderboard */}
              <div className="xl:col-span-4 space-y-6">
                <div className="aq-card p-5">
                  <h3 className="font-display text-base font-semibold text-slate-900 mb-4 text-center">
                    Team Join QR Code
                  </h3>
                  <QrCodePanel roomCode={game.room_code} compact />
                </div>

                <div className="aq-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-teal-700" />
                      Teams
                    </h3>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {pendingTeams.length} pending · {approvedTeams.length} approved
                    </span>
                  </div>

                  {pendingTeams.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-amber-700">Waiting Approval</div>
                      {pendingTeams.map((team) => (
                        <div
                          key={team.id}
                          className="flex items-center justify-between gap-2 p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl"
                        >
                          <span className="text-sm font-medium text-slate-900 truncate">
                            {team.team_name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleReviewTeam(team.id, 'approved')}
                              className="p-1.5 rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
                              aria-label={`Approve ${team.team_name}`}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewTeam(team.id, 'rejected')}
                              className="p-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                              aria-label={`Reject ${team.team_name}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {approvedTeams.length === 0 && pendingTeams.length === 0 && (
                    <p className="text-xs text-slate-500 py-2">
                      No teams have requested to join yet. Share the QR code or room code above.
                    </p>
                  )}

                  {rejectedTeams.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 text-xs text-slate-500">
                      Rejected: {rejectedTeams.map((t) => t.team_name).join(', ')}
                    </div>
                  )}
                </div>

                <LeaderboardPanel
                  teams={snapshot?.teams ?? []}
                  results={snapshot?.results ?? []}
                  activeTeamId={snapshot?.gameState?.active_team_id ?? null}
                  title={game.status === 'completed' ? 'Final Results' : 'Live Leaderboard'}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* End Game Confirmation Modal */}
      {confirmEndOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="aq-card p-6 bg-white w-full max-w-md space-y-4">
            <h3 className="font-display text-xl font-bold text-slate-900">End this game?</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ending the game will lock all scores, save final rankings into{' '}
              <code className="font-mono text-xs">game_results</code>, and display the winner podium
              to all connected teams.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => runStatusAction('end')}
                className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 rounded-xl hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                Confirm End Game
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
