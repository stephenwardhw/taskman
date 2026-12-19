import React, { useMemo, useState } from 'react';
import { ArrowUpRight, CheckCircle2, FolderKanban, Plus, Search } from 'lucide-react';
import type { TaskList, TodoItem, TodoTreeNode } from '../types/taskman.ts';
import { buildTodoTree, filterTodoTree, isTaskDueOrOverdue } from '../utils/taskTree.ts';
import { TodoTreeItem } from './TodoTreeItem.tsx';

interface OverviewPageProps {
  lists: TaskList[];
  todos: TodoItem[];
  onOpenList: (listId: string) => void;
  onCreateList: () => void;
  onToggleComplete: (node: TodoTreeNode) => void;
  onAddSubTodo: (parent: TodoTreeNode) => void;
  onEditTodo: (todo: TodoTreeNode) => void;
  onRequestDeleteTodo: (todo: TodoTreeNode) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  lists,
  todos,
  onOpenList,
  onCreateList,
  onToggleComplete,
  onAddSubTodo,
  onEditTodo,
  onRequestDeleteTodo,
}) => {
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [dueOrOverdueOnly, setDueOrOverdueOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const metrics = useMemo(() => {
    const now = new Date();
    const total = todos.length;
    const completed = todos.filter((t) => t.completed).length;
    const active = total - completed;
    const dueOrOverdueActive = todos.filter((t) => !t.completed && isTaskDueOrOverdue(t, now)).length;
    return { total, completed, active, dueOrOverdueActive };
  }, [todos]);

  const listGroups = useMemo(() => {
    const now = new Date();
    const statusFilter = includeCompleted ? 'all' : 'active';
    return lists
      .map((list) => {
        const listTodos = todos.filter((t) => t.listId === list.id);
        const tree = buildTodoTree(listTodos);
        const visibleTree = filterTodoTree(tree, searchQuery, statusFilter, {
          dueOrOverdueOnly,
          now,
        });
        const activeCount = listTodos.filter((t) => !t.completed).length;
        const completedCount = listTodos.length - activeCount;
        const canEdit = list.myPermission === 'owner' || list.myPermission === 'editor';
        return {
          list,
          visibleTree,
          activeCount,
          completedCount,
          totalCount: listTodos.length,
          canEdit,
        };
      })
      .filter((group) => group.visibleTree.length > 0);
  }, [lists, todos, includeCompleted, dueOrOverdueOnly, searchQuery]);

  if (lists.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <FolderKanban className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Create your first task list</h2>
        <p className="mt-1 text-sm text-slate-500">
          Your overview brings together active tasks across every personal and shared list.
        </p>
        <button
          type="button"
          onClick={onCreateList}
          className="mt-5 min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Create Task List</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500">Active Tasks</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.active}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500">Completed Tasks</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.completed}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500">Due or Overdue</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.dueOrOverdueActive}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500">Lists Shown</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {listGroups.length}
          </p>
        </div>
      </div>

      {/* Controls Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter active tasks across all lists..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={dueOrOverdueOnly}
              onClick={() => setDueOrOverdueOnly((prev) => !prev)}
              className="min-h-[42px] inline-flex items-center justify-between sm:justify-start gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span>Due or overdue only</span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  dueOrOverdueOnly ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    dueOrOverdueOnly ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={includeCompleted}
              onClick={() => setIncludeCompleted((prev) => !prev)}
              className="min-h-[42px] inline-flex items-center justify-between sm:justify-start gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span>Include completed tasks</span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  includeCompleted ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    includeCompleted ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Grouped Task Lists */}
      {listGroups.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {searchQuery.trim()
              ? 'No matching tasks found'
              : dueOrOverdueOnly
                ? 'No due or overdue tasks right now'
                : includeCompleted
                  ? 'No tasks across any list yet'
                  : 'No active tasks at the moment'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {searchQuery.trim()
              ? 'Try clearing the search query or adjusting the toggles above.'
              : dueOrOverdueOnly
                ? 'All scheduled tasks due today or earlier are clear, or remaining active tasks are unscheduled or upcoming.'
                : !includeCompleted && metrics.completed > 0
                  ? `${metrics.completed} completed task(s) are hidden. Toggle "Include completed tasks" above to review them.`
                  : 'Open a task list to create a new task.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {dueOrOverdueOnly && (
              <button
                type="button"
                onClick={() => setDueOrOverdueOnly(false)}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Show All Active Tasks
              </button>
            )}
            {!includeCompleted && metrics.completed > 0 && !searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setIncludeCompleted(true)}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Show Completed Tasks ({metrics.completed})
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {listGroups.map(({ list, visibleTree, activeCount, completedCount, totalCount, canEdit }) => (
            <section key={list.id} className="space-y-2.5">
              <div className="flex items-center justify-between gap-3 px-1">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: list.color }} />
                    <h2 className="text-sm font-bold text-slate-900 truncate">{list.title}</h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {list.myPermission === 'owner' ? 'Owned by you' : `Shared by ${list.ownerName}`}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">{activeCount}</span> active
                    {includeCompleted && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          {completedCount}/{totalCount}
                        </span>{' '}
                        done
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenList(list.id)}
                  className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  <span>Open List</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-2.5">
                {visibleTree.map((node) => (
                  <TodoTreeItem
                    key={node.id}
                    node={node}
                    depth={0}
                    canEdit={canEdit}
                    onToggleComplete={onToggleComplete}
                    onAddSubTodo={onAddSubTodo}
                    onEdit={onEditTodo}
                    onRequestDelete={onRequestDeleteTodo}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
