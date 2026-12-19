import React, { useEffect, useState } from 'react';
import { Repeat, X } from 'lucide-react';
import type { DurationUnit, RepeatFrequency, TodoItem, TodoTreeNode, WeekdayCode } from '../types/taskman.ts';
import { daysInMonthUtc, MONTH_OPTIONS, WEEKDAY_OPTIONS } from '../utils/recurrence.ts';
import { flattenTodoTreeOptions } from '../utils/taskTree.ts';

export interface TaskSavePayload {
  title: string;
  notes: string;
  parentId: string | null;
  startDate: string | null;
  startTime: string | null;
  durationValue: number | null;
  durationUnit: DurationUnit;
  repeatFrequency: RepeatFrequency;
  repeatWeekdays: WeekdayCode[];
  repeatMonthDays: number[];
  repeatYearMonth: number | null;
  repeatYearDay: number | null;
  repeatEndCount: number | null;
}

interface TaskModalProps {
  open: boolean;
  editingTodo: TodoItem | null;
  defaultParentId: string | null;
  treeNodes: TodoTreeNode[];
  onClose: () => void;
  onSave: (payload: TaskSavePayload) => Promise<void>;
}

function deriveDefaultFromStartDate(startDate: string): {
  weekday: WeekdayCode;
  monthDay: number;
  month: number;
} {
  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const [y, m, d] = startDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const wd = WEEKDAY_OPTIONS.find((w) => w.dayIndex === dt.getUTCDay())?.code || 'MO';
    return { weekday: wd, monthDay: d, month: m };
  }
  const now = new Date();
  const wd = WEEKDAY_OPTIONS.find((w) => w.dayIndex === now.getDay())?.code || 'MO';
  return { weekday: wd, monthDay: now.getDate(), month: now.getMonth() + 1 };
}

export const TaskModal: React.FC<TaskModalProps> = ({
  open,
  editingTodo,
  defaultParentId,
  treeNodes,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [parentId, setParentId] = useState<string>('');
  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [durationValue, setDurationValue] = useState('');
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('hours');

  const [repeatFrequency, setRepeatFrequency] = useState<RepeatFrequency>('none');
  const [repeatWeekdays, setRepeatWeekdays] = useState<WeekdayCode[]>([]);
  const [repeatMonthDays, setRepeatMonthDays] = useState<number[]>([]);
  const [repeatYearMonth, setRepeatYearMonth] = useState<number>(1);
  const [repeatYearDay, setRepeatYearDay] = useState<number>(1);
  const [repeatEndMode, setRepeatEndMode] = useState<'forever' | 'count'>('forever');
  const [repeatEndCountInput, setRepeatEndCountInput] = useState<string>('5');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingTodo) {
      const defaults = deriveDefaultFromStartDate(editingTodo.startDate || '');
      setTitle(editingTodo.title);
      setNotes(editingTodo.notes || '');
      setParentId(editingTodo.parentId || '');
      setStartDate(editingTodo.startDate || '');
      setStartTime(editingTodo.startTime || '');
      setDurationValue(editingTodo.durationValue !== null ? String(editingTodo.durationValue) : '');
      setDurationUnit(editingTodo.durationUnit || 'hours');
      setRepeatFrequency(editingTodo.repeatFrequency || 'none');
      setRepeatWeekdays(editingTodo.repeatWeekdays || []);
      setRepeatMonthDays(editingTodo.repeatMonthDays || []);
      setRepeatYearMonth(editingTodo.repeatYearMonth || defaults.month);
      setRepeatYearDay(editingTodo.repeatYearDay || defaults.monthDay);
      setRepeatEndMode(editingTodo.repeatEndCount !== null ? 'count' : 'forever');
      setRepeatEndCountInput(
        editingTodo.repeatEndCount !== null ? String(editingTodo.repeatEndCount) : '5'
      );
    } else {
      const defaults = deriveDefaultFromStartDate('');
      setTitle('');
      setNotes('');
      setParentId(defaultParentId || '');
      setStartDate('');
      setStartTime('');
      setDurationValue('');
      setDurationUnit('hours');
      setRepeatFrequency('none');
      setRepeatWeekdays([]);
      setRepeatMonthDays([]);
      setRepeatYearMonth(defaults.month);
      setRepeatYearDay(defaults.monthDay);
      setRepeatEndMode('forever');
      setRepeatEndCountInput('5');
    }
  }, [open, editingTodo, defaultParentId]);

  if (!open) return null;

  const parentOptions = flattenTodoTreeOptions(treeNodes, editingTodo?.id);

  const handleFrequencyChange = (nextFreq: RepeatFrequency) => {
    setRepeatFrequency(nextFreq);
    const defaults = deriveDefaultFromStartDate(startDate);
    if (nextFreq === 'weekly' && repeatWeekdays.length === 0) {
      setRepeatWeekdays([defaults.weekday]);
    } else if (nextFreq === 'monthly' && repeatMonthDays.length === 0) {
      setRepeatMonthDays([defaults.monthDay]);
    } else if (nextFreq === 'yearly') {
      if (!editingTodo?.repeatYearMonth) setRepeatYearMonth(defaults.month);
      if (!editingTodo?.repeatYearDay) setRepeatYearDay(defaults.monthDay);
    }
  };

  const toggleWeekday = (code: WeekdayCode) => {
    setRepeatWeekdays((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const toggleMonthDay = (day: number) => {
    setRepeatMonthDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const maxDayForSelectedYearMonth = daysInMonthUtc(2024, repeatYearMonth || 1);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Task title is required.');
      return;
    }

    let parsedEndCount: number | null = null;
    if (repeatFrequency !== 'none' && repeatEndMode === 'count') {
      const n = Number(repeatEndCountInput);
      if (!Number.isInteger(n) || n < 1) {
        setError('Repeat count must be a whole number of 1 or more.');
        return;
      }
      parsedEndCount = Math.min(9999, n);
    }

    if (repeatFrequency === 'weekly' && repeatWeekdays.length === 0) {
      setError('Select at least one day of the week for a weekly repeating task.');
      return;
    }

    if (repeatFrequency === 'monthly' && repeatMonthDays.length === 0) {
      setError('Select at least one day of the month for a monthly repeating task.');
      return;
    }

    if (repeatFrequency === 'yearly') {
      if (repeatYearDay < 1 || repeatYearDay > maxDayForSelectedYearMonth) {
        setError(`Day of month must be between 1 and ${maxDayForSelectedYearMonth}.`);
        return;
      }
    }

    setBusy(true);
    setError(null);
    try {
      const parsedDur = durationValue.trim() ? Number(durationValue) : null;
      await onSave({
        title: title.trim(),
        notes: notes.trim(),
        parentId: parentId || null,
        startDate: startDate || null,
        startTime: startDate && startTime ? startTime : null,
        durationValue: parsedDur !== null && Number.isFinite(parsedDur) && parsedDur > 0 ? parsedDur : null,
        durationUnit,
        repeatFrequency,
        repeatWeekdays: repeatFrequency === 'weekly' ? repeatWeekdays : [],
        repeatMonthDays: repeatFrequency === 'monthly' ? repeatMonthDays : [],
        repeatYearMonth: repeatFrequency === 'yearly' ? repeatYearMonth : null,
        repeatYearDay: repeatFrequency === 'yearly' ? repeatYearDay : null,
        repeatEndCount: repeatFrequency !== 'none' ? parsedEndCount : null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save task.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm sm:p-4"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-lg font-bold text-slate-900">
            {editingTodo ? 'Edit Task' : defaultParentId ? 'New Sub-Task' : 'New Task'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="task-title" className="block text-xs font-semibold text-slate-700">
              Task Title
            </label>
            <input
              id="task-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Deploy database migration"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="task-parent" className="block text-xs font-semibold text-slate-700">
              Parent Task (optional)
            </label>
            <select
              id="task-parent"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Top-level task (no parent)</option>
              {parentOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {'— '.repeat(opt.depth)}
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-start-date" className="block text-xs font-semibold text-slate-700">
                Start Date (optional)
              </label>
              <input
                id="task-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="task-start-time" className="block text-xs font-semibold text-slate-700">
                Start Time (optional)
              </label>
              <input
                id="task-start-time"
                type="time"
                disabled={!startDate}
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-duration" className="block text-xs font-semibold text-slate-700">
                Duration (optional)
              </label>
              <input
                id="task-duration"
                type="number"
                min="0.25"
                step="0.25"
                value={durationValue}
                onChange={(e) => setDurationValue(e.target.value)}
                placeholder="2"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="task-duration-unit" className="block text-xs font-semibold text-slate-700">
                Unit
              </label>
              <select
                id="task-duration-unit"
                value={durationUnit}
                onChange={(e) => setDurationUnit(e.target.value as DurationUnit)}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </select>
            </div>
          </div>

          {/* Repeat Schedule Section */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="task-repeat-freq" className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <Repeat className="h-3.5 w-3.5 text-slate-500" />
                <span>Repeat Schedule</span>
              </label>
              {editingTodo && editingTodo.repeatOccurrence > 1 && (
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  Occurrence #{editingTodo.repeatOccurrence}
                </span>
              )}
            </div>

            <select
              id="task-repeat-freq"
              value={repeatFrequency}
              onChange={(e) => handleFrequencyChange(e.target.value as RepeatFrequency)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly (select days of week)</option>
              <option value="monthly">Monthly (select days of month)</option>
              <option value="yearly">Yearly (select day in the year)</option>
            </select>

            {repeatFrequency === 'weekly' && (
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">Days of the week</p>
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAY_OPTIONS.map((wd) => {
                    const active = repeatWeekdays.includes(wd.code);
                    return (
                      <button
                        key={wd.code}
                        type="button"
                        onClick={() => toggleWeekday(wd.code)}
                        aria-pressed={active}
                        className={`min-h-[40px] rounded-lg border text-xs font-semibold transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {wd.short}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {repeatFrequency === 'monthly' && (
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">Days of the month</p>
                <div className="grid grid-cols-7 gap-1.5">
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                    const active = repeatMonthDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleMonthDay(day)}
                        aria-pressed={active}
                        className={`min-h-[36px] rounded-lg border font-mono text-xs font-semibold tabular-nums transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Shorter months use the last available day when a higher date is selected.
                </p>
              </div>
            )}

            {repeatFrequency === 'yearly' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="task-repeat-year-month" className="block text-xs font-semibold text-slate-700">
                    Month
                  </label>
                  <select
                    id="task-repeat-year-month"
                    value={repeatYearMonth}
                    onChange={(e) => {
                      const nextMonth = Number(e.target.value);
                      setRepeatYearMonth(nextMonth);
                      const maxD = daysInMonthUtc(2024, nextMonth);
                      if (repeatYearDay > maxD) setRepeatYearDay(maxD);
                    }}
                    className="mt-1.5 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="task-repeat-year-day" className="block text-xs font-semibold text-slate-700">
                    Day of month
                  </label>
                  <input
                    id="task-repeat-year-day"
                    type="number"
                    min={1}
                    max={maxDayForSelectedYearMonth}
                    value={repeatYearDay}
                    onChange={(e) => setRepeatYearDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                    className="mt-1.5 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {repeatFrequency !== 'none' && (
              <div className="pt-2 border-t border-slate-200/80 space-y-2.5">
                <p className="text-xs font-semibold text-slate-700">Ends</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRepeatEndMode('forever')}
                    aria-pressed={repeatEndMode === 'forever'}
                    className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      repeatEndMode === 'forever'
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Repeat forever
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepeatEndMode('count')}
                    aria-pressed={repeatEndMode === 'count'}
                    className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      repeatEndMode === 'count'
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    End after count
                  </button>
                </div>

                {repeatEndMode === 'count' && (
                  <div className="flex items-center gap-2.5">
                    <label htmlFor="task-repeat-count" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                      Total occurrences:
                    </label>
                    <input
                      id="task-repeat-count"
                      type="number"
                      min={1}
                      max={9999}
                      value={repeatEndCountInput}
                      onChange={(e) => setRepeatEndCountInput(e.target.value)}
                      className="w-24 min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                )}

                <p className="text-[11px] text-slate-500">
                  Completing this task records who finished it and schedules the next occurrence automatically.
                </p>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="task-notes" className="block text-xs font-semibold text-slate-700">
              Notes (optional)
            </label>
            <textarea
              id="task-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Implementation details or acceptance notes..."
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {busy ? 'Saving...' : editingTodo ? 'Save Changes' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
