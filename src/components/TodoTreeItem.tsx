import React, { useState } from 'react';
import { Calendar, Check, ChevronDown, ChevronRight, Clock, Flag, Pencil, Plus, Repeat, Trash2, UserCheck } from 'lucide-react';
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
}

export const TodoTreeItem: React.FC<TodoTreeItemProps> = ({
  node,
  depth,
  canEdit,
  onToggleComplete,
  onAddSubTodo,
  onEdit,
  onRequestDelete,
}) => {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = node.children.length > 0;
  const ownDur = formatOwnDuration(node.durationValue, node.durationUnit);
  const subtreeDur = node.subtreeDurationHours > 0 ? formatDurationHours(node.subtreeDurationHours) : null;
  const repeatText = formatRepeatSummary(node);
  const dueStatus = !node.completed ? getTaskDueStatus(node) : 'unscheduled';
  const priorityMeta = getPriorityMeta(node.priority);
  const hasDeadline = Boolean(node.dueDate);

  const formatCompletedAt = (iso: string | null): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  return (
    <div className={depth > 0 ? 'ml-4 sm:ml-6 border-l border-slate-200 pl-3 sm:pl-4' : ''}>
      <div className="group flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-3 hover:border-slate-300 transition-colors">
        <div className="flex items-start gap-2.5">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={expanded ? 'Collapse sub-tasks' : 'Expand sub-tasks'}
              className="min-h-[40px] min-w-[32px] -ml-1 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors shrink-0"
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : (
            <div className="w-4 shrink-0" />
          )}

          <button
            type="button"
            role="checkbox"
            aria-checked={node.completed}
            aria-label={`Mark "${node.title}" as ${node.completed ? 'incomplete' : 'complete'}`}
            disabled={!canEdit}
            onClick={() => onToggleComplete(node)}
            className="min-h-[40px] min-w-[40px] -my-1 flex items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60 shrink-0"
          >
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
                node.completed
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-300 bg-white group-hover:border-blue-500'
              }`}
            >
              {node.completed && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
            </span>
          </button>

          <div className="min-w-0 flex-1 pt-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p
                className={`text-sm font-semibold leading-snug ${
                  node.completed ? 'line-through text-slate-400' : 'text-slate-900'
                }`}
              >
                {node.title}
              </p>

              {hasChildren && (
                <div className="flex items-center gap-2 shrink-0">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full transition-all duration-200 ${
                        node.percentComplete === 100 ? 'bg-emerald-600' : 'bg-blue-600'
                      }`}
                      style={{ width: `${node.percentComplete}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    {node.percentComplete}%
                  </span>
                </div>
              )}
            </div>

            {node.notes && (
              <p className="mt-1 text-xs leading-relaxed text-slate-500 line-clamp-2">{node.notes}</p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
              {!node.completed && (
                <span className={`inline-flex items-center gap-1 font-semibold ${priorityMeta.textClass}`}>
                  <span className={`h-2 w-2 rounded-full ${priorityMeta.dotClass}`} aria-hidden="true" />
                  <span>{priorityMeta.label}</span>
                </span>
              )}

              {node.dueDate && (
                <span
                  className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                    dueStatus === 'overdue'
                      ? 'text-red-600 font-semibold'
                      : dueStatus === 'due'
                        ? 'text-amber-700 font-semibold'
                        : 'text-slate-700 font-medium'
                  }`}
                >
                  {!node.completed && <span aria-hidden="true" className="text-slate-300">·</span>}
                  <Flag
                    className={`h-3.5 w-3.5 ${
                      dueStatus === 'overdue'
                        ? 'text-red-500'
                        : dueStatus === 'due'
                          ? 'text-amber-600'
                          : 'text-slate-400'
                    }`}
                  />
                  <span>
                    Due {node.dueDate}
                    {node.dueTime ? ` ${node.dueTime}` : ''}
                    {dueStatus === 'overdue' ? ' · Overdue' : dueStatus === 'due' ? ' · Due today' : ''}
                  </span>
                </span>
              )}

              {node.startDate && (
                <span
                  className={`inline-flex items-center gap-1 font-mono tabular-nums ${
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
                    className={`h-3.5 w-3.5 ${
                      !hasDeadline && dueStatus === 'overdue'
                        ? 'text-red-500'
                        : !hasDeadline && dueStatus === 'due'
                          ? 'text-amber-600'
                          : 'text-slate-400'
                    }`}
                  />
                  <span>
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
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  {(!node.completed || node.startDate || hasDeadline) && (
                    <span aria-hidden="true" className="text-slate-300">·</span>
                  )}
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  <span>
                    {hasChildren && subtreeDur
                      ? `${subtreeDur} subtree`
                      : ownDur}
                  </span>
                </span>
              )}

              {hasChildren && (
                <span>
                  <span aria-hidden="true" className="text-slate-300">· </span>
                  <span className="font-mono tabular-nums">{node.descendantCount}</span> sub-task
                  {node.descendantCount === 1 ? '' : 's'}
                </span>
              )}

              {repeatText && (
                <span className="inline-flex items-center gap-1 text-slate-600">
                  {(!node.completed || node.startDate || hasDeadline || ownDur || (hasChildren && subtreeDur) || hasChildren) && (
                    <span aria-hidden="true" className="text-slate-300">·</span>
                  )}
                  <Repeat className="h-3.5 w-3.5 text-slate-400" />
                  <span>{repeatText}</span>
                </span>
              )}

              {node.completed && node.completedByName && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  {(node.startDate || hasDeadline || ownDur || hasChildren || repeatText) && (
                    <span aria-hidden="true" className="text-slate-300">·</span>
                  )}
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>
                    Completed by {node.completedByName}
                    {node.completedAt ? ` · ${formatCompletedAt(node.completedAt)}` : ''}
                  </span>
                </span>
              )}
            </div>
          </div>

          {canEdit && (
            <div className="flex items-center gap-1 shrink-0">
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
            </div>
          )}
        </div>
      </div>

      {hasChildren && expanded && (
        <div className="mt-2 space-y-2">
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
            />
          ))}
        </div>
      )}
    </div>
  );
};
