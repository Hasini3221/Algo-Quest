import React, { useState } from 'react';
import { DEFAULT_SPECIAL_TILE_CONFIG, QUESTION_CATEGORIES, TIMER_PRESETS } from '../../lib/board';
import { api } from '../../lib/api';
import type { GameRecord, QuestionRecord, SpecialTileConfig } from '../../types/game';

interface GameConfigTabProps {
  questions: QuestionRecord[];
  selectedQuestionIds: string[];
  onSelectedQuestionsChange: (ids: string[]) => void;
  onGameCreated: (game: GameRecord) => void;
}

export function GameConfigTab({
  questions,
  selectedQuestionIds,
  onSelectedQuestionsChange,
  onGameCreated,
}: GameConfigTabProps) {
  const [questionLimit, setQuestionLimit] = useState(Math.min(10, Math.max(1, questions.length || 10)));
  const [timerSeconds, setTimerSeconds] = useState<number>(30);
  const [customTimer, setCustomTimer] = useState('');
  const [openRegistration, setOpenRegistration] = useState(true);
  const [specialConfig, setSpecialConfig] = useState<SpecialTileConfig>(DEFAULT_SPECIAL_TILE_CONFIG);
  const [wheelText, setWheelText] = useState(
    DEFAULT_SPECIAL_TILE_CONFIG.lucky_wheel_outcomes.join(', ')
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const countByCategory = QUESTION_CATEGORIES.map((cat) => ({
    cat,
    total: questions.filter((q) => q.category === cat).length,
    selected: questions.filter(
      (q) => q.category === cat && selectedQuestionIds.includes(q.id)
    ).length,
  }));

  const selectAllQuestions = () => {
    onSelectedQuestionsChange(questions.map((q) => q.id));
  };

  const clearSelection = () => {
    onSelectedQuestionsChange([]);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const effectiveTimer = customTimer.trim() ? Number(customTimer.trim()) : timerSeconds;
    if (!Number.isFinite(effectiveTimer) || effectiveTimer < 5 || effectiveTimer > 300) {
      setError('Timer must be between 5 and 300 seconds.');
      return;
    }

    if (selectedQuestionIds.length < questionLimit) {
      setError(
        `Select at least ${questionLimit} questions from the Question Bank (${selectedQuestionIds.length} currently selected).`
      );
      return;
    }

    const parsedOutcomes = wheelText
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (parsedOutcomes.length < 2) {
      setError('Enter at least two Lucky Wheel coin values separated by commas.');
      return;
    }

    setCreating(true);
    try {
      const res = await api.createGame({
        question_limit: questionLimit,
        timer_seconds: Math.round(effectiveTimer),
        selected_question_ids: selectedQuestionIds,
        special_tile_config: {
          ...specialConfig,
          lucky_wheel_outcomes: parsedOutcomes,
        },
        open_registration: openRegistration,
      });
      onGameCreated(res.game);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create game.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <form onSubmit={handleCreate} className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900">Create New Game</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Configure questions, timer duration, registration, and special tile rewards. Questions are shuffled randomly and never repeat within a game.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Core settings */}
        <div className="aq-card p-6 space-y-5">
          <h3 className="font-display text-base font-semibold text-slate-900">Core Settings</h3>

          <div className="space-y-1.5">
            <label htmlFor="question-limit" className="block text-sm font-medium text-slate-700">
              Question Limit
            </label>
            <input
              id="question-limit"
              type="number"
              min={1}
              max={200}
              value={questionLimit}
              onChange={(e) => setQuestionLimit(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <p className="text-xs text-slate-500">
              The game ends automatically when this many questions have been completed.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium text-slate-700">Question Timer</label>
            <div className="flex flex-wrap gap-2">
              {TIMER_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setTimerSeconds(preset);
                    setCustomTimer('');
                  }}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded-lg border transition-colors cursor-pointer ${
                    !customTimer && timerSeconds === preset
                      ? 'bg-teal-600 border-teal-600 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {preset}s
                </button>
              ))}
            </div>
            <div className="pt-1">
              <input
                type="number"
                min={5}
                max={300}
                value={customTimer}
                onChange={(e) => setCustomTimer(e.target.value)}
                placeholder="Or enter custom seconds (5–300)"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={openRegistration}
              onChange={(e) => setOpenRegistration(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
            Open team registration immediately upon creation
          </label>
        </div>

        {/* Special tiles */}
        <div className="aq-card p-6 space-y-5">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Special Tile Rewards
          </h3>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                Treasure Chest Min
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                value={specialConfig.treasure_min_coins}
                onChange={(e) =>
                  setSpecialConfig({
                    ...specialConfig,
                    treasure_min_coins: Number(e.target.value) || 0,
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                Treasure Chest Max
              </label>
              <input
                type="number"
                min={0}
                max={2000}
                value={specialConfig.treasure_max_coins}
                onChange={(e) =>
                  setSpecialConfig({
                    ...specialConfig,
                    treasure_max_coins: Number(e.target.value) || 0,
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">Bonus Coins Tile</label>
              <input
                type="number"
                min={0}
                max={1000}
                value={specialConfig.bonus_coins}
                onChange={(e) =>
                  setSpecialConfig({ ...specialConfig, bonus_coins: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">Start Pass Bonus</label>
              <input
                type="number"
                min={0}
                max={1000}
                value={specialConfig.start_bonus_coins}
                onChange={(e) =>
                  setSpecialConfig({
                    ...specialConfig,
                    start_bonus_coins: Number(e.target.value) || 0,
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Lucky Wheel Outcomes (comma-separated coins)
            </label>
            <input
              type="text"
              value={wheelText}
              onChange={(e) => setWheelText(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-xl"
            />
          </div>
        </div>
      </div>

      {/* Selected Questions Pool */}
      <div className="aq-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Selected Questions ({selectedQuestionIds.length} selected)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select at least {questionLimit} questions. You can toggle individual questions in the Question Bank tab.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={selectAllQuestions}
              className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer whitespace-nowrap"
            >
              Select All ({questions.length})
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {countByCategory.map(({ cat, total, selected }) => (
            <div key={cat} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs font-medium text-slate-600">{cat}</div>
              <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {selected}
                <span className="text-xs font-normal text-slate-500"> / {total}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={creating}
          className="px-6 py-3 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:opacity-60 shadow-sm transition-colors cursor-pointer"
        >
          {creating ? 'Creating Game Room…' : 'Create Game & Generate QR Code'}
        </button>
      </div>
    </form>
  );
}
