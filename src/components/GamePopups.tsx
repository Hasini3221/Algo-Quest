import { useEffect, useRef, useState } from 'react';
import { Braces, CheckCircle2, Clock, Cpu, Puzzle, Terminal, XCircle } from 'lucide-react';
import type { AnswerResultEvent, PublicGameSnapshot, QuestionCategory } from '../types/game';

export interface SubjectPopupData {
  id: string;
  category: QuestionCategory;
  label: string;
  teamName?: string;
}

const SUBJECT_DISPLAY_LABEL: Record<QuestionCategory, string> = {
  Java: 'JAVA QUESTION!',
  Python: 'PYTHON QUESTION!',
  C: 'C QUESTION!',
  'Logic Puzzle': 'LOGIC QUESTION!',
};

function SubjectIcon({ category }: { category: QuestionCategory }) {
  switch (category) {
    case 'Java':
      return <Braces className="w-5 h-5 text-sky-700" />;
    case 'Python':
      return <Terminal className="w-5 h-5 text-emerald-700" />;
    case 'C':
      return <Cpu className="w-5 h-5 text-indigo-700" />;
    case 'Logic Puzzle':
      return <Puzzle className="w-5 h-5 text-amber-700" />;
  }
}

export function SubjectPopup({ popup }: { popup: SubjectPopupData | null }) {
  if (!popup) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-3"
    >
      <div className="animate-aq-popup-in bg-white/95 backdrop-blur-sm border-2 border-teal-500 rounded-2xl shadow-lg px-4 py-3 sm:px-5 sm:py-3.5 text-center max-w-[240px] w-full">
        <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center mx-auto mb-1.5">
          <SubjectIcon category={popup.category} />
        </div>
        <div className="font-display text-sm sm:text-base font-bold text-slate-900 tracking-wide">
          {popup.label}
        </div>
        {popup.teamName && (
          <div className="text-[11px] font-medium text-teal-700 mt-0.5 truncate">
            {popup.teamName}
          </div>
        )}
      </div>
    </div>
  );
}

export function CoinResultPopup({ popup }: { popup: AnswerResultEvent | null }) {
  if (!popup) return null;

  const isPositive = popup.coins_awarded > 0;
  const isNegative = popup.coins_awarded < 0;

  const teamLabel = popup.team_name.trim().toUpperCase();
  const coinText = isPositive
    ? `+${popup.coins_awarded} COINS`
    : isNegative
      ? `${popup.coins_awarded} COINS`
      : 'NO COINS RECEIVED';

  const borderClass = isPositive
    ? 'border-teal-400'
    : isNegative
      ? 'border-rose-300'
      : 'border-slate-300';

  const iconBgClass = isPositive
    ? 'bg-teal-50 border-teal-200'
    : isNegative
      ? 'bg-rose-50 border-rose-200'
      : 'bg-slate-100 border-slate-200';

  const deltaClass = isPositive
    ? 'text-teal-700'
    : isNegative
      ? 'text-rose-700'
      : 'text-slate-700';

  return (
    <div
      role="status"
      aria-live="assertive"
      className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-2rem)] max-w-sm flex justify-center"
    >
      <div
        className={`animate-aq-popup-in bg-white border-2 ${borderClass} rounded-2xl shadow-lg px-4 py-3 sm:px-5 sm:py-3.5 flex items-center gap-3 w-full`}
      >
        <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${iconBgClass}`}>
          {isPositive ? (
            <CheckCircle2 className="w-5 h-5 text-teal-600" />
          ) : isNegative ? (
            <XCircle className="w-5 h-5 text-rose-600" />
          ) : (
            <Clock className="w-5 h-5 text-slate-600" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-sm font-bold text-slate-900 leading-snug break-words">
            {teamLabel} <span className="text-slate-400 font-normal">—</span>{' '}
            <span className={`font-mono tabular-nums ${deltaClass}`}>{coinText}</span>
          </div>
          <div className="text-xs font-medium text-slate-600 mt-0.5">{popup.reason}</div>
        </div>
      </div>
    </div>
  );
}

const SUBJECT_POPUP_MS = 1500;
const COIN_POPUP_MS = 2000;
const INITIAL_RECENT_WINDOW_MS = 4500;

export function useGamePopups(snapshot: PublicGameSnapshot | null) {
  const [subjectPopup, setSubjectPopup] = useState<SubjectPopupData | null>(null);
  const [coinPopup, setCoinPopup] = useState<AnswerResultEvent | null>(null);

  const gameIdRef = useRef<string | null>(null);
  const seenSubjectIdsRef = useRef<Set<string>>(new Set());
  const seenAnswerIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const subjectTimerRef = useRef<number | null>(null);
  const coinTimerRef = useRef<number | null>(null);

  // Clear timers cleanly on unmount
  useEffect(() => {
    return () => {
      if (subjectTimerRef.current !== null) window.clearTimeout(subjectTimerRef.current);
      if (coinTimerRef.current !== null) window.clearTimeout(coinTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!snapshot) return;

    const currentGameId = snapshot.game.id;
    if (gameIdRef.current !== currentGameId) {
      gameIdRef.current = currentGameId;
      seenSubjectIdsRef.current.clear();
      seenAnswerIdsRef.current.clear();
      initializedRef.current = false;
      setSubjectPopup(null);
      setCoinPopup(null);
      if (subjectTimerRef.current !== null) {
        window.clearTimeout(subjectTimerRef.current);
        subjectTimerRef.current = null;
      }
      if (coinTimerRef.current !== null) {
        window.clearTimeout(coinTimerRef.current);
        coinTimerRef.current = null;
      }
    }

    const serverNowMs = new Date(snapshot.serverTime).getTime();
    const isInitialLoad = !initializedRef.current;
    initializedRef.current = true;

    // 1. Subject popup when a team lands on a question tile
    const q = snapshot.currentQuestion;
    const startedAt = snapshot.gameState?.question_started_at ?? '';
    if (q) {
      const subjectKey = `subject:${q.id}:${startedAt}`;
      if (!seenSubjectIdsRef.current.has(subjectKey)) {
        seenSubjectIdsRef.current.add(subjectKey);

        const startedMs = startedAt ? new Date(startedAt).getTime() : NaN;
        const isFresh =
          !Number.isFinite(startedMs) ||
          !Number.isFinite(serverNowMs) ||
          serverNowMs - startedMs <= INITIAL_RECENT_WINDOW_MS;

        if (!isInitialLoad || isFresh) {
          const activeTeam = snapshot.teams.find(
            (t) => t.id === snapshot.gameState?.active_team_id
          );
          setSubjectPopup({
            id: subjectKey,
            category: q.category,
            label: SUBJECT_DISPLAY_LABEL[q.category] ?? 'QUESTION!',
            teamName: activeTeam?.team_name,
          });
          if (subjectTimerRef.current !== null) window.clearTimeout(subjectTimerRef.current);
          subjectTimerRef.current = window.setTimeout(() => {
            setSubjectPopup((prev) => (prev?.id === subjectKey ? null : prev));
            subjectTimerRef.current = null;
          }, SUBJECT_POPUP_MS);
        }
      }
    }

    // 2. Coin result popup when any team answers or times out
    const lastAns = snapshot.lastAnswerResult ?? null;
    if (lastAns && lastAns.id && !seenAnswerIdsRef.current.has(lastAns.id)) {
      seenAnswerIdsRef.current.add(lastAns.id);

      const answeredMs = lastAns.answered_at ? new Date(lastAns.answered_at).getTime() : NaN;
      const isFresh =
        !Number.isFinite(answeredMs) ||
        !Number.isFinite(serverNowMs) ||
        serverNowMs - answeredMs <= INITIAL_RECENT_WINDOW_MS;

      if (!isInitialLoad || isFresh) {
        const answerId = lastAns.id;
        setCoinPopup(lastAns);
        if (coinTimerRef.current !== null) window.clearTimeout(coinTimerRef.current);
        coinTimerRef.current = window.setTimeout(() => {
          setCoinPopup((prev) => (prev?.id === answerId ? null : prev));
          coinTimerRef.current = null;
        }, COIN_POPUP_MS);
      }
    }
  }, [snapshot]);

  return { subjectPopup, coinPopup };
}
