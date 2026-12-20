import React, { useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Flag,
  History,
  MoreVertical,
  Pencil,
  Plus,
  Repeat,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type { TodoTreeNode } from '../types/taskman.ts';
import { formatRepeatSummary } from '../utils/recurrence.ts';
import { formatDurationHours, formatOwnDuration, getPriorityMeta, getTaskDueStatus } from '../utils/taskTree.ts';

interface TodoTreeItemProps {
  node: TodoTreeNode;
  depth: number;
  canEdit: boolean;
  onToggleComplete: (node: TodoTreeNode) => void;
  onAddSubTodo: (parent: TodoTreeNode) => void;
  onEdit: (node: TodoTreeNode) => void;
  onRequestDelete: (node: TodoTreeNode) => void;
  onViewCompletionLog?: (node: TodoTreeNode) => void;
}

function formatCompactDate(ymd: string): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ymd;
  const [y, m, d] = parts;
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return ymd;
  const currentYear = new Date().getFullYear();
  return dt.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(y !== currentYear ? { year: '2-digit' } : {}),
  });
}

export const TodoTreeItem: React.FC<TodoTreeItemProps> = ({
  node,
  depth,
  canEdit,
  onToggleComplete,
  onAddSubTodo,
  onEdit,
  onRequestDelete,
  onViewCompletionLog,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const hasChildren = node.children.length > 0;
  const ownDur = formatOwnDuration(node.durationValue, node.durationUnit);
  const subtreeDur = node.subtreeDurationHours > 0 ? formatDurationHours(node.subtreeDurationHours) : null;
  const repeatText = formatRepeatSummary(node);
  const isRepeating = node.repeatFrequency !== 'none' || Boolean(node.repeatSeriesId);
  const dueStatus = !node.completed ? getTaskDueStatus(node) : 'unscheduled';
  const priorityMeta = getPriorityMeta(node.priority);
  const hasDeadline = Boolean(node.dueDate);

  const formatCompletedAt = (iso: string | null): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  const hasMeta =
    !node.completed ||
    Boolean(node.dueDate) ||
    Boolean(node.startDate) ||
    Boolean(ownDur) ||
    hasChildren ||
    Boolean(repeatText) ||
    Boolean(isRepeating && onViewCompletionLog) ||
    (node.completed && Boolean(node.completedByName));

  return (
    <div className={depth > 0 ? 'ml-3 border-l border-slate-200 pl-2 sm:ml-6 sm:pl-4' : ''}>
      <div className="group flex flex-col gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1.5 sm:gap-2 sm:px-3.5 sm:py-3 hover:border-slate-300 transition-colors">
        <div className="flex items-start gap-1 sm:gap-2.5">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={expanded ? 'Collapse sub-tasks' : 'Expand sub-tasks'}
              className="min-h-[32px] min-w-[24px] sm:min-h-[40px] sm:min-w-[32px] sm:-ml-1 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors shrink-0"
            >
              {expanded ? <ChevronDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <ChevronRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
            </button>
          ) : (
            <div className="hidden sm:block sm:w-4 shrink-0" />
          )}

          <button
            type="button"
            role="checkbox"
            aria-checked={node.completed}
            aria-label={`Mark "${node.title}" as ${node.completed ? 'incomplete' : 'complete'}`}
            disabled={!canEdit}
            onClick={() => onToggleComplete(node)}
            className="min-h-[32px] min-w-[32px] sm:min-h-[40px] sm:min-w-[40px] sm:-my-1 flex items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60 shrink-0"
          >
            <span
              className={`flex h-4.5 w-4.5 sm:h-5 sm:w-5 items-center justify-center rounded-md border transition-colors ${
                node.completed
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-300 bg-white group-hover:border-blue-500'
              }`}
            >
              {node.completed && <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5 stroke-[2.5]" />}
            </span>
          </button>

          <div className="min-w-0 flex-1 pt-1 sm:pt-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 sm:gap-x-3 sm:gap-y-1">
              <p
                className={`text-[13px] sm:text-sm font-semibold leading-tight sm:leading-snug ${
                  node.completed ? 'line-through text-slate-400' : 'text-slate-900'
                }`}
              >
                {node.title}
              </p>

              {hasChildren && (
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <div className="h-1.5 w-12 sm:w-20 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full transition-all duration-200 ${
                        node.percentComplete === 100 ? 'bg-emerald-600' : 'bg-blue-600'
                      }`}
                      style={{ width: `${node.percentComplete}%` }}
                    />
                  </div>
                  <span className="font-mono text-[11px] sm:text-xs font-semibold text-slate-700 tabular-nums">
                    {node.percentComplete}%
                  </span>
                </div>
              )}
            </div>

            {node.notes && (
              <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-slate-500 line-clamp-1 sm:line-clamp-2">
                {node.notes}
              </p>
            )}

            {hasMeta && (
              <div className="mt-0.5 sm:mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 sm:gap-x-2.5 sm:gap-y-1 text-[11px] sm:text-xs leading-tight text-slate-500">
                {!node.completed && (
                  <span className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap ${priorityMeta.textClass}`}>
                    <span className={`h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full ${priorityMeta.dotClass}`} aria-hidden="true" />
                    <span>{priorityMeta.label}</span>
                  </span>
                )}

                {node.dueDate && (
                  <span
                    className={`inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap ${
                      dueStatus === 'overdue'
                        ? 'text-red-600 font-semibold'
                        : dueStatus === 'due'
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-700 font-medium'
                    }`}
                  >
                    {!node.completed && <span aria-hidden="true" className="text-slate-300">·</span>}
                    <Flag
                      className={`h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0 ${
                        dueStatus === 'overdue'
                          ? 'text-red-500'
                          : dueStatus === 'due'
                            ? 'text-amber-600'
                            : 'text-slate-400'
                      }`}
                    />
                    <span className="sm:hidden">
                      Due {formatCompactDate(node.dueDate)}
                      {node.dueTime ? ` ${node.dueTime}` : ''}
                      {dueStatus === 'overdue' ? ' · Overdue' : dueStatus === 'due' ? ' · Today' : ''}
                    </span>
                    <span className="hidden sm:inline">
                      Due {node.dueDate}
                      {node.dueTime ? ` ${node.dueTime}` : ''}
                      {dueStatus === 'overdue' ? ' · Overdue' : dueStatus === 'due' ? ' · Due today' : ''}
                    </span>
                  </span>
                )}

                {node.startDate && (
                  <span
                    className={`inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap ${
                      !hasDeadline && dueStatus === 'overdue'
                        ? 'text-red-600 font-semibold'
                        : !hasDeadline && dueStatus === 'due'
                          ? 'text-amber-700 font-medium'
                          : ''
                    }`}
                  >
                    {(!node.completed || hasDeadline) && (
                      <span aria-hidden="true" className="text-slate-300">·</span>
                    )}
                    <Calendar
                      className={`h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0 ${
                        !hasDeadline && dueStatus === 'overdue'
                          ? 'text-red-500'
                          : !hasDeadline && dueStatus === 'due'
                            ? 'text-amber-600'
                            : 'text-slate-400'
                      }`}
                    />
                    <span className="sm:hidden">
                      {hasDeadline ? 'Start ' : ''}
                      {formatCompactDate(node.startDate)}
                      {node.startTime ? ` ${node.startTime}` : ''}
                      {!hasDeadline && dueStatus === 'overdue'
                        ? ' · Overdue'
                        : !hasDeadline && dueStatus === 'due'
                          ? ' · Today'
                          : ''}
                    </span>
                    <span className="hidden sm:inline">
                      {hasDeadline ? 'Start ' : ''}
                      {node.startDate}
                      {node.startTime ? ` ${node.startTime}` : ''}
                      {!hasDeadline && dueStatus === 'overdue'
                        ? ' · Overdue'
                        : !hasDeadline && dueStatus === 'due'
                          ? ' · Due today'
                          : ''}
                    </span>
                  </span>
                )}

                {(ownDur || (hasChildren && subtreeDur)) && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap">
                    {(!node.completed || node.startDate || hasDeadline) && (
                      <span aria-hidden="true" className="text-slate-300">·</span>
                    )}
                    <Clock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-slate-400 shrink-0" />
                    <span>
                      {hasChildren && subtreeDur ? (
                        <>
                          {subtreeDur}
                          <span className="hidden sm:inline"> subtree</span>
                        </>
                      ) : (
                        ownDur
                      )}
                    </span>
                  </span>
                )}

                {hasChildren && (
                  <span className="whitespace-nowrap">
                    <span aria-hidden="true" className="text-slate-300">· </span>
                    <span className="font-mono tabular-nums">{node.descendantCount}</span>
                    <span className="sm:hidden"> sub</span>
                    <span className="hidden sm:inline">
                      {' '}sub-task{node.descendantCount === 1 ? '' : 's'}
                    </span>
                  </span>
                )}

                {repeatText && (
                  <span className="inline-flex items-center gap-1 text-slate-600">
                    {(!node.completed || node.startDate || hasDeadline || ownDur || (hasChildren && subtreeDur) || hasChildren) && (
                      <span aria-hidden="true" className="text-slate-300">·</span>
                    )}
                    <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-slate-400 shrink-0" />
                    <span>{repeatText}</span>
                  </span>
                )}

                {node.completed && node.completedByName && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    {(node.startDate || hasDeadline || ownDur || hasChildren || repeatText) && (
                      <span aria-hidden="true" className="text-slate-300">·</span>
                    )}
                    <UserCheck className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                    <span>
                      <span className="hidden sm:inline">Completed by </span>
                      {node.completedByName}
                      {node.completedAt ? ` · ${formatCompletedAt(node.completedAt)}` : ''}
                    </span>
                  </span>
                )}

                {isRepeating && onViewCompletionLog && (
                  <button
                    type="button"
                    onClick={() => onViewCompletionLog(node)}
                    aria-label={`View completion log for ${node.title}`}
                    className="sm:hidden inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap"
                  >
                    {(!node.completed ||
                      node.startDate ||
                      hasDeadline ||
                      ownDur ||
                      hasChildren ||
                      repeatText ||
                      (node.completed && node.completedByName)) && (
                      <span aria-hidden="true" className="text-slate-300">·</span>
                    )}
                    <History className="h-3 w-3 shrink-0" />
                    <span>Log</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {(canEdit || (isRepeating && onViewCompletionLog)) && (
            <>
              {/* Mobile compact menu toggle (edit actions only; Log is inline above) */}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  aria-expanded={mobileMenuOpen}
                  aria-label={`Actions for ${node.title}`}
                  className={`sm:hidden min-h-[32px] min-w-[30px] -mr-0.5 flex items-center justify-center rounded-lg transition-colors shrink-0 ${
                    mobileMenuOpen
                      ? 'bg-slate-100 text-slate-900'
                      : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                  }`}
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              )}

              {/* Desktop inline actions */}
              <div className="hidden sm:flex items-center gap-1 shrink-0">
                {isRepeating && onViewCompletionLog && (
                  <button
                    type="button"
                    onClick={() => onViewCompletionLog(node)}
                    title="Completion log"
                    aria-label={`View completion log for ${node.title}`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600 transition-colors"
                  >
                    <History className="h-4 w-4" />
                  </button>
                )}
                {canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => onAddSubTodo(node)}
                      title="Add sub-task"
                      aria-label={`Add sub-task under ${node.title}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600 transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEdit(node)}
                      title="Edit task"
                      aria-label={`Edit ${node.title}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestDelete(node)}
                      title="Delete task"
                      aria-label={`Delete ${node.title}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {/* Mobile expandable action row */}
        {canEdit && mobileMenuOpen && (
          <div className="sm:hidden flex items-center justify-end gap-1.5 pt-1.5 mt-0.5 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onAddSubTodo(node);
              }}
              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Sub-task</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onEdit(node);
              }}
              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onRequestDelete(node);
              }}
              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      {hasChildren && expanded && (
        <div className="mt-1.5 space-y-1.5 sm:mt-2 sm:space-y-2">
          {node.children.map((child) => (
            <TodoTreeItem
              key={child.id}
              node={child}
              depth={depth + 1}
              canEdit={canEdit}
              onToggleComplete={onToggleComplete}
              onAddSubTodo={onAddSubTodo}
              onEdit={onEdit}
              onRequestDelete={onRequestDelete}
              onViewCompletionLog={onViewCompletionLog}
            />
          ))}
        </div>
      )}
    </div>
  );
};
