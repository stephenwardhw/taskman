import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { DurationUnit, TodoItem, TodoTreeNode } from '../types/taskman.ts';
import { flattenTodoTreeOptions } from '../utils/taskTree.ts';

interface TaskModalProps {
  open: boolean;
  editingTodo: TodoItem | null;
  defaultParentId: string | null;
  treeNodes: TodoTreeNode[];
  onClose: () => void;
  onSave: (payload: {
    title: string;
    notes: string;
    parentId: string | null;
    startDate: string | null;
    startTime: string | null;
    durationValue: number | null;
    durationUnit: DurationUnit;
  }) => Promise<void>;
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingTodo) {
      setTitle(editingTodo.title);
      setNotes(editingTodo.notes || '');
      setParentId(editingTodo.parentId || '');
      setStartDate(editingTodo.startDate || '');
      setStartTime(editingTodo.startTime || '');
      setDurationValue(editingTodo.durationValue !== null ? String(editingTodo.durationValue) : '');
      setDurationUnit(editingTodo.durationUnit || 'hours');
    } else {
      setTitle('');
      setNotes('');
      setParentId(defaultParentId || '');
      setStartDate('');
      setStartTime('');
      setDurationValue('');
      setDurationUnit('hours');
    }
  }, [open, editingTodo, defaultParentId]);

  if (!open) return null;

  const parentOptions = flattenTodoTreeOptions(treeNodes, editingTodo?.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Task title is required.');
      return;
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
