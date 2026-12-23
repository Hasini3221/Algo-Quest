import React, { useMemo, useState } from 'react';
import { Check, Eye, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { QUESTION_CATEGORIES } from '../../lib/board';
import { api } from '../../lib/api';
import type { QuestionCategory, QuestionRecord } from '../../types/game';

interface QuestionBankTabProps {
  questions: QuestionRecord[];
  selectedQuestionIds: string[];
  onToggleSelect: (id: string) => void;
  onQuestionsChange: (questions: QuestionRecord[]) => void;
}

const EMPTY_FORM = {
  category: 'Java' as QuestionCategory,
  question_text: '',
  options: ['', '', '', ''] as [string, string, string, string],
  correct_option: 0,
};

export function QuestionBankTab({
  questions,
  selectedQuestionIds,
  onToggleSelect,
  onQuestionsChange,
}: QuestionBankTabProps) {
  const [filterCategory, setFilterCategory] = useState<'All' | QuestionCategory>('All');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewQuestion, setPreviewQuestion] = useState<QuestionRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (filterCategory !== 'All' && item.category !== filterCategory) return false;
      if (q && !item.question_text.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [questions, filterCategory, search]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setShowForm(true);
  };

  const openEdit = (q: QuestionRecord) => {
    setEditingId(q.id);
    setForm({
      category: q.category,
      question_text: q.question_text,
      options: [
        q.options[0] ?? '',
        q.options[1] ?? '',
        q.options[2] ?? '',
        q.options[3] ?? '',
      ],
      correct_option: q.correct_option ?? 0,
    });
    setError(null);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!form.question_text.trim()) {
      setError('Enter the question text.');
      return;
    }
    if (form.options.some((opt) => !opt.trim())) {
      setError('Fill in all four answer options.');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const res = await api.updateQuestion(editingId, {
          category: form.category,
          question_text: form.question_text.trim(),
          options: form.options.map((o) => o.trim()) as [string, string, string, string],
          correct_option: form.correct_option,
        });
        onQuestionsChange(questions.map((q) => (q.id === editingId ? res.question : q)));
      } else {
        const res = await api.createQuestion({
          category: form.category,
          question_text: form.question_text.trim(),
          options: form.options.map((o) => o.trim()) as [string, string, string, string],
          correct_option: form.correct_option,
        });
        onQuestionsChange([res.question, ...questions]);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save question.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await api.deleteQuestion(id);
      onQuestionsChange(questions.filter((q) => q.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete question.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Question Bank</h2>
          <p className="text-sm text-slate-600 mt-0.5 tabular-nums">
            {questions.length} saved · {selectedQuestionIds.length} selected for next game
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Question
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
          {(['All', ...QUESTION_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                filterCategory === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
      </div>

      {/* Create/Edit drawer */}
      {showForm && (
        <form onSubmit={handleSave} className="aq-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              {editingId ? 'Edit Question' : 'New Multiple-Choice Question'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as QuestionCategory })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {QUESTION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">Correct Answer</label>
              <select
                value={form.correct_option}
                onChange={(e) => setForm({ ...form, correct_option: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value={0}>Option A</option>
                <option value={1}>Option B</option>
                <option value={2}>Option C</option>
                <option value={3}>Option D</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700">Question Text</label>
            <textarea
              rows={3}
              value={form.question_text}
              onChange={(e) => setForm({ ...form, question_text: e.target.value })}
              placeholder="Write a clear programming or logic question…"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(['A', 'B', 'C', 'D'] as const).map((label, idx) => (
              <div key={label} className="space-y-1">
                <label className="text-xs font-medium text-slate-600">
                  Option {label}
                  {form.correct_option === idx ? ' (Correct)' : ''}
                </label>
                <input
                  type="text"
                  value={form.options[idx]}
                  onChange={(e) => {
                    const next = [...form.options] as [string, string, string, string];
                    next[idx] = e.target.value;
                    setForm({ ...form, options: next });
                  }}
                  placeholder={`Enter option ${label}`}
                  className={`w-full px-3 py-2 text-sm bg-white border rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                    form.correct_option === idx ? 'border-teal-400' : 'border-slate-300'
                  }`}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : editingId ? 'Update Question' : 'Save Question'}
            </button>
          </div>
        </form>
      )}

      {/* Question list */}
      {filtered.length === 0 ? (
        <div className="aq-card-flat p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">No questions match this filter yet.</p>
          <p className="text-xs text-slate-500">
            Add MCQs in Java, Python, C, or Logic Puzzle to populate your event question pool.
          </p>
        </div>
      ) : (
        <div className="aq-card overflow-hidden">
          <div className="divide-y divide-slate-100">
            {filtered.map((q) => {
              const selected = selectedQuestionIds.includes(q.id);
              return (
                <div
                  key={q.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleSelect(q.id)}
                      aria-label={selected ? 'Deselect question' : 'Select question for game'}
                      className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'bg-white border-slate-300 hover:border-teal-500'
                      }`}
                    >
                      {selected && <Check className="w-3.5 h-3.5" />}
                    </button>
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs text-slate-500">
                        <span className="font-medium text-teal-700">{q.category}</span>
                        <span aria-hidden="true"> · </span>
                        <span>Answer: {['A', 'B', 'C', 'D'][q.correct_option] ?? 'A'}</span>
                      </div>
                      <p className="text-sm font-medium text-slate-900 leading-snug">
                        {q.question_text}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 pl-8 sm:pl-0">
                    <button
                      type="button"
                      onClick={() => setPreviewQuestion(q)}
                      className="p-2 text-slate-500 hover:text-teal-700 rounded-lg hover:bg-teal-50 transition-colors cursor-pointer"
                      aria-label="Preview question"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(q)}
                      className="p-2 text-slate-500 hover:text-teal-700 rounded-lg hover:bg-teal-50 transition-colors cursor-pointer"
                      aria-label="Edit question"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(q.id)}
                      className="p-2 text-slate-500 hover:text-rose-700 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                      aria-label="Delete question"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewQuestion && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="aq-card p-6 bg-white w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-teal-700">{previewQuestion.category}</div>
              <button
                type="button"
                onClick={() => setPreviewQuestion(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="font-display text-lg font-semibold text-slate-900 leading-snug">
              {previewQuestion.question_text}
            </p>
            <div className="space-y-2">
              {previewQuestion.options.map((opt, idx) => (
                <div
                  key={idx}
                  className={`px-3.5 py-2.5 rounded-xl border text-sm flex items-center justify-between ${
                    idx === previewQuestion.correct_option
                      ? 'bg-teal-50 border-teal-300 text-teal-900 font-medium'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  <span>
                    <span className="font-mono text-xs mr-2 text-slate-500">
                      {['A', 'B', 'C', 'D'][idx]}.
                    </span>
                    {opt}
                  </span>
                  {idx === previewQuestion.correct_option && (
                    <span className="text-xs font-semibold text-teal-700">Correct</span>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setPreviewQuestion(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
