import React, { useEffect, useState } from 'react';
import { Plus, Repeat, X } from 'lucide-react';
import type {
  DurationUnit,
  RepeatFrequency,
  TaskPriority,
  TodoItem,
  TodoTreeNode,
  WeekdayCode,
} from '../types/taskman.ts';
import {
  daysInMonthUtc,
  formatOrdinalWeekdayToken,
  formatYearDateLabel,
  MONTH_OPTIONS,
  normalizeRepeatInterval,
  normalizeYearDates,
  ORDINAL_OPTIONS,
  parseMonthDaysInput,
  parseYearScheduleEntries,
  WEEKDAY_OPTIONS,
} from '../utils/recurrence.ts';
import type { OrdinalPosition } from '../utils/recurrence.ts';
import { flattenTodoTreeOptions, normalizePriority, PRIORITY_OPTIONS } from '../utils/taskTree.ts';

export interface TaskSavePayload {
  title: string;
  notes: string;
  parentId: string | null;
  priority: TaskPriority;
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
  durationValue: number | null;
  durationUnit: DurationUnit;
  repeatFrequency: RepeatFrequency;
  repeatInterval: number;
  repeatWeekdays: WeekdayCode[];
  repeatMonthDays: number[];
  repeatYearMonth: number | null;
  repeatYearDay: number | null;
  repeatYearDates: string[];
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
  mmdd: string;
} {
  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const [y, m, d] = startDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const wd = WEEKDAY_OPTIONS.find((w) => w.dayIndex === dt.getUTCDay())?.code || 'MO';
    return {
      weekday: wd,
      monthDay: d,
      month: m,
      mmdd: `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    };
  }
  const now = new Date();
  const wd = WEEKDAY_OPTIONS.find((w) => w.dayIndex === now.getDay())?.code || 'MO';
  const m = now.getMonth() + 1;
  const d = now.getDate();
  return {
    weekday: wd,
    monthDay: d,
    month: m,
    mmdd: `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  };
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
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [durationValue, setDurationValue] = useState('');
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('hours');

  const [repeatFrequency, setRepeatFrequency] = useState<RepeatFrequency>('none');
  const [repeatIntervalInput, setRepeatIntervalInput] = useState<string>('1');
  const [repeatWeekdays, setRepeatWeekdays] = useState<WeekdayCode[]>([]);
  const [repeatMonthDays, setRepeatMonthDays] = useState<number[]>([]);
  const [monthlyDaysInput, setMonthlyDaysInput] = useState<string>('');
  const [repeatYearMonth, setRepeatYearMonth] = useState<number>(1);
  const [repeatYearDay, setRepeatYearDay] = useState<number>(1);
  const [yearlyAddMode, setYearlyAddMode] = useState<'date' | 'weekday'>('date');
  const [repeatYearOrdinal, setRepeatYearOrdinal] = useState<OrdinalPosition>(1);
  const [repeatYearWeekday, setRepeatYearWeekday] = useState<WeekdayCode>('FR');
  const [repeatYearDates, setRepeatYearDates] = useState<string[]>([]);
  const [repeatEndMode, setRepeatEndMode] = useState<'forever' | 'count'>('forever');
  const [repeatEndCountInput, setRepeatEndCountInput] = useState<string>('5');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingTodo) {
      const defaults = deriveDefaultFromStartDate(editingTodo.startDate || '');
      const monthDays = editingTodo.repeatMonthDays || [];
      const yearDates = normalizeYearDates(
        editingTodo.repeatYearDates || [],
        editingTodo.repeatYearMonth,
        editingTodo.repeatYearDay
      );
      setTitle(editingTodo.title);
      setNotes(editingTodo.notes || '');
      setParentId(editingTodo.parentId || '');
      setPriority(normalizePriority(editingTodo.priority));
      setStartDate(editingTodo.startDate || '');
      setStartTime(editingTodo.startTime || '');
      setDueDate(editingTodo.dueDate || '');
      setDueTime(editingTodo.dueTime || '');
      setDurationValue(editingTodo.durationValue !== null ? String(editingTodo.durationValue) : '');
      setDurationUnit(editingTodo.durationUnit || 'hours');
      setRepeatFrequency(editingTodo.repeatFrequency || 'none');
      setRepeatIntervalInput(String(normalizeRepeatInterval(editingTodo.repeatInterval)));
      setRepeatWeekdays(editingTodo.repeatWeekdays || []);
      setRepeatMonthDays(monthDays);
      setMonthlyDaysInput(monthDays.join(', '));
      setRepeatYearDates(yearDates);
      setRepeatYearMonth(editingTodo.repeatYearMonth || defaults.month);
      setRepeatYearDay(editingTodo.repeatYearDay || defaults.monthDay);
      const parsedEntries = parseYearScheduleEntries(yearDates);
      const firstEntry = parsedEntries[0];
      if (firstEntry?.kind === 'weekday') {
        setYearlyAddMode('weekday');
        setRepeatYearOrdinal(firstEntry.ordinal);
        setRepeatYearWeekday(firstEntry.weekday);
      } else {
        setYearlyAddMode('date');
        setRepeatYearOrdinal(1);
        setRepeatYearWeekday(defaults.weekday);
      }
      setRepeatEndMode(editingTodo.repeatEndCount !== null ? 'count' : 'forever');
      setRepeatEndCountInput(
        editingTodo.repeatEndCount !== null ? String(editingTodo.repeatEndCount) : '5'
      );
    } else {
      const defaults = deriveDefaultFromStartDate('');
      setTitle('');
      setNotes('');
      setParentId(defaultParentId || '');
      setPriority('medium');
      setStartDate('');
      setStartTime('');
      setDueDate('');
      setDueTime('');
      setDurationValue('');
      setDurationUnit('hours');
      setRepeatFrequency('none');
      setRepeatIntervalInput('1');
      setRepeatWeekdays([]);
      setRepeatMonthDays([]);
      setMonthlyDaysInput('');
      setRepeatYearDates([]);
      setRepeatYearMonth(defaults.month);
      setRepeatYearDay(defaults.monthDay);
      setYearlyAddMode('date');
      setRepeatYearOrdinal(1);
      setRepeatYearWeekday(defaults.weekday);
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
      const initial = [defaults.monthDay];
      setRepeatMonthDays(initial);
      setMonthlyDaysInput(initial.join(', '));
    } else if (nextFreq === 'yearly') {
      if (repeatYearDates.length === 0) {
        setRepeatYearDates([defaults.mmdd]);
      }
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
    setRepeatMonthDays((prev) => {
      const next = prev.includes(day)
        ? prev.filter((d) => d !== day)
        : [...prev, day].sort((a, b) => a - b);
      setMonthlyDaysInput(next.join(', '));
      return next;
    });
  };

  const handleMonthlyDaysInputChange = (val: string) => {
    setMonthlyDaysInput(val);
    setRepeatMonthDays(parseMonthDaysInput(val));
  };

  const handleMonthlyDaysInputBlur = () => {
    const parsed = parseMonthDaysInput(monthlyDaysInput);
    setRepeatMonthDays(parsed);
    setMonthlyDaysInput(parsed.join(', '));
  };

  const maxDayForSelectedYearMonth = daysInMonthUtc(2024, repeatYearMonth || 1);

  const handleAddYearDate = () => {
    const clampedDay = Math.max(1, Math.min(maxDayForSelectedYearMonth, repeatYearDay || 1));
    const mmdd = `${String(repeatYearMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
    setRepeatYearDates((prev) => normalizeYearDates([...prev, mmdd]));
  };

  const handleAddYearWeekday = () => {
    const token = formatOrdinalWeekdayToken(repeatYearMonth, repeatYearOrdinal, repeatYearWeekday);
    setRepeatYearDates((prev) => normalizeYearDates([...prev, token]));
  };

  const handleRemoveYearDate = (token: string) => {
    setRepeatYearDates((prev) => prev.filter((d) => d !== token));
  };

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
      setError('Select or enter at least one day of the month for a monthly repeating task.');
      return;
    }

    if (repeatFrequency === 'yearly' && repeatYearDates.length === 0) {
      setError('Add at least one date for a yearly repeating task.');
      return;
    }

    let parsedInterval = 1;
    if (repeatFrequency !== 'none') {
      const intervalNum = Number(repeatIntervalInput);
      if (!Number.isInteger(intervalNum) || intervalNum < 1 || intervalNum > 999) {
        setError('Repeat interval must be a whole number between 1 and 999.');
        return;
      }
      parsedInterval = intervalNum;
    }

    const normalizedYearDates = repeatFrequency === 'yearly' ? normalizeYearDates(repeatYearDates) : [];
    const firstYearEntry = normalizedYearDates.length > 0
      ? parseYearScheduleEntries(normalizedYearDates)[0]
      : null;

    setBusy(true);
    setError(null);
    try {
      const parsedDur = durationValue.trim() ? Number(durationValue) : null;
      await onSave({
        title: title.trim(),
        notes: notes.trim(),
        parentId: parentId || null,
        priority,
        startDate: startDate || null,
        startTime: startDate && startTime ? startTime : null,
        dueDate: dueDate || null,
        dueTime: dueDate && dueTime ? dueTime : null,
        durationValue: parsedDur !== null && Number.isFinite(parsedDur) && parsedDur > 0 ? parsedDur : null,
        durationUnit,
        repeatFrequency,
        repeatInterval: repeatFrequency !== 'none' ? parsedInterval : 1,
        repeatWeekdays: repeatFrequency === 'weekly' ? repeatWeekdays : [],
        repeatMonthDays: repeatFrequency === 'monthly' ? repeatMonthDays : [],
        repeatYearMonth: firstYearEntry ? firstYearEntry.month : null,
        repeatYearDay: firstYearEntry && firstYearEntry.kind === 'date' ? firstYearEntry.day : null,
        repeatYearDates: normalizedYearDates,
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

          <div>
            <span className="block text-xs font-semibold text-slate-700">Priority</span>
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {PRIORITY_OPTIONS.map((opt) => {
                const active = priority === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPriority(opt.value)}
                    className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${active ? 'bg-white' : opt.dotClass}`} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-due-date" className="block text-xs font-semibold text-slate-700">
                Completion Deadline (optional)
              </label>
              <input
                id="task-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  if (!e.target.value) setDueTime('');
                }}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="task-due-time" className="block text-xs font-semibold text-slate-700">
                Deadline Time (optional)
              </label>
              <input
                id="task-due-time"
                type="time"
                disabled={!dueDate}
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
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
              <option value="yearly">Yearly (select dates in the year)</option>
            </select>

            {repeatFrequency !== 'none' && (
              <div className="flex items-center gap-2.5">
                <label htmlFor="task-repeat-interval" className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                  Repeat every
                </label>
                <input
                  id="task-repeat-interval"
                  type="number"
                  min={1}
                  max={999}
                  value={repeatIntervalInput}
                  onChange={(e) => setRepeatIntervalInput(e.target.value)}
                  className="w-20 min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <span className="text-xs font-medium text-slate-600">
                  {repeatFrequency === 'daily'
                    ? Number(repeatIntervalInput) === 1 ? 'day' : 'days'
                    : repeatFrequency === 'weekly'
                      ? Number(repeatIntervalInput) === 1 ? 'week' : 'weeks'
                      : repeatFrequency === 'monthly'
                        ? Number(repeatIntervalInput) === 1 ? 'month' : 'months'
                        : Number(repeatIntervalInput) === 1 ? 'year' : 'years'}
                </span>
              </div>
            )}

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
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Days of the month
                    {repeatMonthDays.length > 0 && (
                      <span className="ml-1.5 font-mono font-normal text-slate-500 tabular-nums">
                        ({repeatMonthDays.length} selected)
                      </span>
                    )}
                  </p>
                  {repeatMonthDays.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRepeatMonthDays([]);
                        setMonthlyDaysInput('');
                      }}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="task-repeat-month-days-input" className="sr-only">
                    Enter day numbers separated by commas
                  </label>
                  <input
                    id="task-repeat-month-days-input"
                    type="text"
                    value={monthlyDaysInput}
                    onChange={(e) => handleMonthlyDaysInputChange(e.target.value)}
                    onBlur={handleMonthlyDaysInputBlur}
                    placeholder="Type day numbers, e.g. 1, 15, 28"
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>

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
                <p className="text-[11px] text-slate-500">
                  Select multiple day numbers above or type them separated by commas. Shorter months use the last available day.
                </p>
              </div>
            )}

            {repeatFrequency === 'yearly' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Yearly schedule rules
                    {repeatYearDates.length > 0 && (
                      <span className="ml-1.5 font-mono font-normal text-slate-500 tabular-nums">
                        ({repeatYearDates.length} selected)
                      </span>
                    )}
                  </p>
                  {repeatYearDates.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRepeatYearDates([])}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-200/70 p-1">
                  <button
                    type="button"
                    onClick={() => setYearlyAddMode('date')}
                    aria-pressed={yearlyAddMode === 'date'}
                    className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                      yearlyAddMode === 'date'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Specific date
                  </button>
                  <button
                    type="button"
                    onClick={() => setYearlyAddMode('weekday')}
                    aria-pressed={yearlyAddMode === 'weekday'}
                    className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                      yearlyAddMode === 'weekday'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Weekday of month
                  </button>
                </div>

                {yearlyAddMode === 'date' ? (
                  <div className="grid grid-cols-[1fr_5.5rem_auto] gap-2 items-end">
                    <div>
                      <label htmlFor="task-repeat-year-month" className="block text-[11px] font-semibold text-slate-600">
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
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                      >
                        {MONTH_OPTIONS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="task-repeat-year-day" className="block text-[11px] font-semibold text-slate-600">
                        Day
                      </label>
                      <input
                        id="task-repeat-year-day"
                        type="number"
                        min={1}
                        max={maxDayForSelectedYearMonth}
                        value={repeatYearDay}
                        onChange={(e) => setRepeatYearDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddYearDate();
                          }
                        }}
                        className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleAddYearDate}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="task-repeat-year-ordinal" className="block text-[11px] font-semibold text-slate-600">
                          Which
                        </label>
                        <select
                          id="task-repeat-year-ordinal"
                          value={repeatYearOrdinal}
                          onChange={(e) => setRepeatYearOrdinal(Number(e.target.value) as OrdinalPosition)}
                          className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          {ORDINAL_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="task-repeat-year-weekday" className="block text-[11px] font-semibold text-slate-600">
                          Weekday
                        </label>
                        <select
                          id="task-repeat-year-weekday"
                          value={repeatYearWeekday}
                          onChange={(e) => setRepeatYearWeekday(e.target.value as WeekdayCode)}
                          className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          {WEEKDAY_OPTIONS.map((wd) => (
                            <option key={wd.code} value={wd.code}>
                              {wd.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                      <div>
                        <label htmlFor="task-repeat-year-wd-month" className="block text-[11px] font-semibold text-slate-600">
                          Of month
                        </label>
                        <select
                          id="task-repeat-year-wd-month"
                          value={repeatYearMonth}
                          onChange={(e) => setRepeatYearMonth(Number(e.target.value))}
                          className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          {MONTH_OPTIONS.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddYearWeekday}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                )}

                {repeatYearDates.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {repeatYearDates.map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => handleRemoveYearDate(token)}
                        aria-label={`Remove ${formatYearDateLabel(token)}`}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:border-red-200 hover:bg-red-50 hover:text-red-700 transition-colors tabular-nums"
                      >
                        <span>{formatYearDateLabel(token)}</span>
                        <X className="h-3.5 w-3.5 text-slate-400" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-700">
                    Add one or more specific dates or weekday-of-month rules (such as First Friday of March).
                  </p>
                )}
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
