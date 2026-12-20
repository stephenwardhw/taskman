import React, { useEffect, useState } from 'react';
import { Calendar, History, Loader2, Repeat, UserCheck, X } from 'lucide-react';
import type { TodoCompletionLogEntry, TodoItem } from '../types/taskman.ts';
import { formatRepeatSummary } from '../utils/recurrence.ts';

interface CompletionLogModalProps {
  open: boolean;
  todo: TodoItem | null;
  allTodos: TodoItem[];
  isOnline: boolean;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
}

function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const CompletionLogModal: React.FC<CompletionLogModalProps> = ({
  open,
  todo,
  allTodos,
  isOnline,
  apiFetch,
  onClose,
}) => {
  const [entries, setEntries] = useState<TodoCompletionLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !todo) return;
    let active = true;
    setError(null);

    if (!isOnline) {
      // Fallback to locally known completed occurrences when offline
      const seriesId = todo.repeatSeriesId || todo.id;
      const localEntries: TodoCompletionLogEntry[] = allTodos
        .filter((t) => {
          if (!t.completed || !t.completedAt || t.listId !== todo.listId) return false;
          return (
            t.id === todo.id ||
            (t.repeatSeriesId && t.repeatSeriesId === seriesId) ||
            (!t.repeatSeriesId &&
              todo.repeatFrequency !== 'none' &&
              t.repeatFrequency !== 'none' &&
              t.parentId === todo.parentId &&
              t.title === todo.title)
          );
        })
        .map((t) => ({
          id: `offline-${t.id}`,
          listId: t.listId,
          seriesId,
          todoId: t.id,
          taskTitle: t.title,
          occurrenceNumber: t.repeatOccurrence,
          scheduledDate: t.startDate,
          completedByUserId: t.completedByUserId,
          completedByName: t.completedByName || 'Unknown user',
          completedAt: t.completedAt!,
        }))
        .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
      setEntries(localEntries);
      setLoading(false);
      return;
    }

    setLoading(true);
    apiFetch(`/api/todos/${todo.id}/completion-log`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load completion log.');
        if (active) {
          setEntries(Array.isArray(data.entries) ? data.entries : []);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load completion log.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, todo, isOnline, apiFetch, allTodos]);

  if (!open || !todo) return null;

  const repeatSummary = formatRepeatSummary(todo);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm sm:p-4"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl max-h-[85vh] flex flex-col">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-blue-600 shrink-0" />
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">Completion Log</h3>
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-800 truncate">{todo.title}</p>
            {repeatSummary && (
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                <Repeat className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span>{repeatSummary}</span>
                {!loading && !error && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {entries.length} completion{entries.length === 1 ? '' : 's'}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isOnline && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 shrink-0">
            Offline mode — showing locally cached completion events.
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 shrink-0">
            {error}
          </div>
        )}

        <div className="mt-4 flex-1 overflow-y-auto min-h-[140px]">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs font-medium text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              <span>Loading completion history...</span>
            </div>
          ) : entries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center">
              <History className="mx-auto h-7 w-7 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-700">No completions recorded yet</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Each time this repeating task is completed, the user and timestamp will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {entries.map((entry) => (
                <div key={entry.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">{entry.completedByName}</span>
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 font-mono tabular-nums">
                      <span>{formatDateTime(entry.completedAt)}</span>
                      {entry.scheduledDate && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-slate-400" />
                            <span>{entry.scheduledDate}</span>
                          </span>
                        </>
                      )}
                    </p>
                    {entry.taskTitle !== todo.title && (
                      <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                        Task title: {entry.taskTitle}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums shrink-0 pt-0.5">
                    #{entry.occurrenceNumber}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
