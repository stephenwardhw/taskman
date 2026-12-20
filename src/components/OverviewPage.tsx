import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  FolderKanban,
  Plus,
  RefreshCw,
  Search,
  User,
  Users,
} from 'lucide-react';
import type { TaskList, TodoItem, TodoTreeNode } from '../types/taskman.ts';
import {
  buildTodoTree,
  compareTodosByDeadline,
  compareTodosByPriority,
  filterTodoTree,
  isTaskDueOrOverdue,
  sortTodoTreeByDeadline,
  sortTodoTreeByPriority,
} from '../utils/taskTree.ts';
import { TodoTreeItem } from './TodoTreeItem.tsx';

type OverviewSortMode = 'list' | 'priority' | 'deadline';

interface OverviewPageProps {
  lists: TaskList[];
  todos: TodoItem[];
  currentUserId: string;
  isRefreshing: boolean;
  canRefresh: boolean;
  onRefresh: () => void;
  onOpenList: (listId: string) => void;
  onCreateList: () => void;
  onToggleComplete: (node: TodoTreeNode) => void;
  onAddSubTodo: (parent: TodoTreeNode) => void;
  onEditTodo: (todo: TodoTreeNode) => void;
  onRequestDeleteTodo: (todo: TodoTreeNode) => void;
  onViewCompletionLog: (todo: TodoTreeNode) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  lists,
  todos,
  currentUserId,
  isRefreshing,
  canRefresh,
  onRefresh,
  onOpenList,
  onCreateList,
  onToggleComplete,
  onAddSubTodo,
  onEditTodo,
  onRequestDeleteTodo,
  onViewCompletionLog,
}) => {
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [dueOrOverdueOnly, setDueOrOverdueOnly] = useState(true);
  const [createdByMeOnly, setCreatedByMeOnly] = useState(false);
  const [sortMode, setSortMode] = useState<OverviewSortMode>('list');
  const [groupByList, setGroupByList] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const listById = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);

  const metrics = useMemo(() => {
    const now = new Date();
    const scopedTodos = createdByMeOnly
      ? todos.filter((t) => t.createdByUserId === currentUserId)
      : todos;
    const total = scopedTodos.length;
    const completed = scopedTodos.filter((t) => t.completed).length;
    const active = total - completed;
    const dueOrOverdueActive = scopedTodos.filter(
      (t) => !t.completed && isTaskDueOrOverdue(t, now)
    ).length;
    return { total, completed, active, dueOrOverdueActive };
  }, [todos, createdByMeOnly, currentUserId]);

  const sortTree = (nodes: TodoTreeNode[]): TodoTreeNode[] => {
    if (sortMode === 'priority') return sortTodoTreeByPriority(nodes);
    if (sortMode === 'deadline') return sortTodoTreeByDeadline(nodes);
    return nodes;
  };

  const listGroups = useMemo(() => {
    const now = new Date();
    const statusFilter = includeCompleted ? 'all' : 'active';
    const createdByFilter = createdByMeOnly ? currentUserId : undefined;
    return lists
      .map((list) => {
        const listTodos = todos.filter((t) => t.listId === list.id);
        const tree = buildTodoTree(listTodos);
        const filtered = filterTodoTree(tree, searchQuery, statusFilter, {
          dueOrOverdueOnly,
          createdByUserId: createdByFilter,
          now,
        });
        const visibleTree =
          sortMode === 'priority'
            ? sortTodoTreeByPriority(filtered)
            : sortMode === 'deadline'
              ? sortTodoTreeByDeadline(filtered)
              : filtered;
        const activeCount = listTodos.filter(
          (t) => !t.completed && (!createdByFilter || t.createdByUserId === createdByFilter)
        ).length;
        const completedCount = listTodos.filter(
          (t) => t.completed && (!createdByFilter || t.createdByUserId === createdByFilter)
        ).length;
        const canEdit = list.myPermission === 'owner' || list.myPermission === 'editor';
        return {
          list,
          visibleTree,
          activeCount,
          completedCount,
          totalCount: activeCount + completedCount,
          canEdit,
        };
      })
      .filter((group) => group.visibleTree.length > 0);
  }, [lists, todos, includeCompleted, dueOrOverdueOnly, createdByMeOnly, currentUserId, searchQuery, sortMode]);

  // Flat cross-list sorted view when user wants unified Priority or Deadline order across lists
  const flatItems = useMemo(() => {
    if (groupByList || sortMode === 'list') return [];
    const now = new Date();
    const q = searchQuery.trim().toLowerCase();
    const byList = new Map<string, Map<string, TodoTreeNode>>();
    const flatten = (nodes: TodoTreeNode[], target: Map<string, TodoTreeNode>) => {
      for (const n of nodes) {
        target.set(n.id, n);
        if (n.children.length > 0) flatten(n.children, target);
      }
    };
    for (const list of lists) {
      const m = new Map<string, TodoTreeNode>();
      flatten(buildTodoTree(todos.filter((t) => t.listId === list.id)), m);
      byList.set(list.id, m);
    }

    const matches = todos
      .filter((t) => {
        if (!includeCompleted && t.completed) return false;
        if (dueOrOverdueOnly && !isTaskDueOrOverdue(t, now)) return false;
        if (createdByMeOnly && t.createdByUserId !== currentUserId) return false;
        if (q) {
          const hit =
            t.title.toLowerCase().includes(q) ||
            t.notes.toLowerCase().includes(q) ||
            (t.completedByName || '').toLowerCase().includes(q) ||
            (listById.get(t.listId)?.title || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort(sortMode === 'priority' ? compareTodosByPriority : compareTodosByDeadline);

    return matches
      .map((t) => {
        const list = listById.get(t.listId);
        const node = byList.get(t.listId)?.get(t.id);
        if (!list || !node) return null;
        // Render flat leaf view so priority ordering is strictly preserved without duplicate nested trees
        return {
          list,
          node: { ...node, children: [] },
          hasOriginalChildren: node.children.length > 0,
          canEdit: list.myPermission === 'owner' || list.myPermission === 'editor',
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [
    groupByList,
    sortMode,
    lists,
    todos,
    includeCompleted,
    dueOrOverdueOnly,
    createdByMeOnly,
    currentUserId,
    searchQuery,
    listById,
  ]);

  const handleSortChange = (next: OverviewSortMode) => {
    setSortMode(next);
    if (next === 'list') {
      setGroupByList(true);
    } else {
      setGroupByList(false);
    }
  };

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

  const shownCount = !groupByList && sortMode !== 'list' ? flatItems.length : listGroups.reduce((acc, g) => acc + g.visibleTree.length, 0);
  const isEmpty = !groupByList && sortMode !== 'list' ? flatItems.length === 0 : listGroups.length === 0;

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-4">
          <p className="text-[10px] sm:text-xs font-semibold text-slate-500 truncate">
            <span className="sm:hidden">Active</span>
            <span className="hidden sm:inline">Active Tasks</span>
          </p>
          <p className="mt-0.5 sm:mt-1 font-mono text-lg sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight">
            {metrics.active}
          </p>
        </div>
        <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-4">
          <p className="text-[10px] sm:text-xs font-semibold text-slate-500 truncate">
            <span className="sm:hidden">Done</span>
            <span className="hidden sm:inline">Completed Tasks</span>
          </p>
          <p className="mt-0.5 sm:mt-1 font-mono text-lg sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight">
            {metrics.completed}
          </p>
        </div>
        <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-4">
          <p className="text-[10px] sm:text-xs font-semibold text-slate-500 truncate">
            <span className="sm:hidden">Due</span>
            <span className="hidden sm:inline">Due or Overdue</span>
          </p>
          <p className="mt-0.5 sm:mt-1 font-mono text-lg sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight">
            {metrics.dueOrOverdueActive}
          </p>
        </div>
        <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-4">
          <p className="text-[10px] sm:text-xs font-semibold text-slate-500 truncate">
            <span className="sm:hidden">{!groupByList && sortMode !== 'list' ? 'Shown' : 'Lists'}</span>
            <span className="hidden sm:inline">
              {!groupByList && sortMode !== 'list' ? 'Tasks Shown' : 'Lists Shown'}
            </span>
          </p>
          <p className="mt-0.5 sm:mt-1 font-mono text-lg sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight">
            {!groupByList && sortMode !== 'list' ? shownCount : listGroups.length}
          </p>
        </div>
      </div>

      {/* Controls Card */}
      <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-5 space-y-2 sm:space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 sm:h-4 sm:w-4 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tasks across all lists..."
              className="w-full min-h-[36px] sm:min-h-[42px] rounded-lg sm:rounded-xl border border-slate-200 bg-slate-50 pl-8 sm:pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <label htmlFor="overview-sort" className="text-[11px] sm:text-xs font-semibold text-slate-600 whitespace-nowrap">
                Sort
              </label>
              <select
                id="overview-sort"
                value={sortMode}
                onChange={(e) => handleSortChange(e.target.value as OverviewSortMode)}
                className="min-h-[36px] sm:min-h-[42px] rounded-lg sm:rounded-xl border border-slate-200 bg-white px-2 sm:px-3 text-xs sm:text-sm font-semibold text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="list">List order</option>
                <option value="priority">Priority (highest first)</option>
                <option value="deadline">Deadline (soonest first)</option>
              </select>
            </div>

            {sortMode !== 'list' && (
              <div className="flex items-center gap-0.5 sm:gap-1 rounded-lg sm:rounded-xl bg-slate-100 p-0.5 sm:p-1">
                <button
                  type="button"
                  onClick={() => setGroupByList(false)}
                  className={`min-h-[30px] sm:min-h-[34px] rounded-md sm:rounded-lg px-2 sm:px-2.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                    !groupByList ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All together
                </button>
                <button
                  type="button"
                  onClick={() => setGroupByList(true)}
                  className={`min-h-[30px] sm:min-h-[34px] rounded-md sm:rounded-lg px-2 sm:px-2.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                    groupByList ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  By list
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onRefresh}
              disabled={!canRefresh || isRefreshing}
              className="hidden sm:inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            role="switch"
            aria-checked={dueOrOverdueOnly}
            onClick={() => setDueOrOverdueOnly((prev) => !prev)}
            className="min-h-[32px] sm:min-h-[40px] inline-flex items-center gap-1.5 sm:gap-2.5 rounded-lg sm:rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <span>
              <span className="sm:hidden">Due/overdue</span>
              <span className="hidden sm:inline">Due or overdue only</span>
            </span>
            <span
              className={`relative inline-flex h-4 w-7 sm:h-5 sm:w-9 shrink-0 items-center rounded-full transition-colors ${
                dueOrOverdueOnly ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 sm:h-3.5 sm:w-3.5 rounded-full bg-white transition-transform ${
                  dueOrOverdueOnly ? 'translate-x-3.5 sm:translate-x-4.5' : 'translate-x-0.5 sm:translate-x-1'
                }`}
              />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={createdByMeOnly}
            onClick={() => setCreatedByMeOnly((prev) => !prev)}
            className="min-h-[32px] sm:min-h-[40px] inline-flex items-center gap-1.5 sm:gap-2.5 rounded-lg sm:rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <span>
              <span className="sm:hidden">Mine only</span>
              <span className="hidden sm:inline">Created by me only</span>
            </span>
            <span
              className={`relative inline-flex h-4 w-7 sm:h-5 sm:w-9 shrink-0 items-center rounded-full transition-colors ${
                createdByMeOnly ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 sm:h-3.5 sm:w-3.5 rounded-full bg-white transition-transform ${
                  createdByMeOnly ? 'translate-x-3.5 sm:translate-x-4.5' : 'translate-x-0.5 sm:translate-x-1'
                }`}
              />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={includeCompleted}
            onClick={() => setIncludeCompleted((prev) => !prev)}
            className="min-h-[32px] sm:min-h-[40px] inline-flex items-center gap-1.5 sm:gap-2.5 rounded-lg sm:rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <span>
              <span className="sm:hidden">Completed</span>
              <span className="hidden sm:inline">Include completed</span>
            </span>
            <span
              className={`relative inline-flex h-4 w-7 sm:h-5 sm:w-9 shrink-0 items-center rounded-full transition-colors ${
                includeCompleted ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 sm:h-3.5 sm:w-3.5 rounded-full bg-white transition-transform ${
                  includeCompleted ? 'translate-x-3.5 sm:translate-x-4.5' : 'translate-x-0.5 sm:translate-x-1'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {isEmpty ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {searchQuery.trim()
              ? 'No matching tasks found'
              : dueOrOverdueOnly
                ? 'No due or overdue tasks right now'
                : createdByMeOnly
                  ? 'No tasks created by you match the current filters'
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
                  ? `${metrics.completed} completed task(s) are hidden. Toggle "Include completed" above to review them.`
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
            {createdByMeOnly && (
              <button
                type="button"
                onClick={() => setCreatedByMeOnly(false)}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Include Shared Creators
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
      ) : !groupByList && sortMode !== 'list' ? (
        /* Unified Cross-List Sorted Queue */
        <div className="space-y-1.5 sm:space-y-2.5">
          {flatItems.map(({ list, node, canEdit }) => {
            const isOwned = list.myPermission === 'owner';
            return (
              <div key={node.id} className="space-y-0.5 sm:space-y-1">
                <div className="flex items-center justify-between gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => onOpenList(list.id)}
                    className="inline-flex items-center gap-2 text-xs text-slate-500 hover:text-slate-900 min-w-0"
                  >
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: list.color }} />
                    <span className="font-semibold text-slate-700 truncate">{list.title}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    {isOwned ? (
                      <span className="inline-flex items-center gap-1 text-slate-500 shrink-0">
                        <User className="h-3 w-3" />
                        <span>Yours</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium shrink-0">
                        <Users className="h-3 w-3" />
                        <span>Shared by {list.ownerName}</span>
                      </span>
                    )}
                  </button>
                </div>
                <TodoTreeItem
                  node={node}
                  depth={0}
                  canEdit={canEdit}
                  onToggleComplete={onToggleComplete}
                  onAddSubTodo={onAddSubTodo}
                  onEdit={onEditTodo}
                  onRequestDelete={onRequestDeleteTodo}
                  onViewCompletionLog={onViewCompletionLog}
                />
              </div>
            );
          })}
        </div>
      ) : (
        /* Grouped by Task List */
        <div className="space-y-3 sm:space-y-5">
          {listGroups.map(({ list, visibleTree, activeCount, completedCount, totalCount, canEdit }) => {
            const isOwned = list.myPermission === 'owner';
            return (
              <section key={list.id} className="space-y-1.5 sm:space-y-2.5">
                <div
                  className={`flex items-center justify-between gap-2 sm:gap-3 rounded-xl px-2 py-1.5 sm:px-3 sm:py-2 border ${
                    isOwned
                      ? 'border-transparent bg-transparent px-1'
                      : 'border-amber-200/80 bg-amber-50/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 sm:gap-2.5">
                      <span className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full shrink-0" style={{ backgroundColor: list.color }} />
                      <h2 className="text-[13px] sm:text-sm font-bold text-slate-900 truncate">{list.title}</h2>
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] sm:text-xs text-slate-500 leading-tight">
                      {isOwned ? (
                        <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                          <User className="h-3 w-3 text-slate-400" />
                          <span>Owned by you</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                          <Users className="h-3 w-3 text-amber-600" />
                          <span>Shared by {list.ownerName}</span>
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>
                        <span className="font-mono tabular-nums">{activeCount}</span> active
                      </span>
                      {includeCompleted && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            <span className="font-mono tabular-nums">
                              {completedCount}/{totalCount}
                            </span>{' '}
                            done
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenList(list.id)}
                    className="min-h-[32px] sm:min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 sm:px-3 text-[11px] sm:text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                  >
                    <span className="sm:hidden">Open</span>
                    <span className="hidden sm:inline">Open List</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5 sm:space-y-2.5">
                  {sortTree(visibleTree).map((node) => (
                    <TodoTreeItem
                      key={node.id}
                      node={node}
                      depth={0}
                      canEdit={canEdit}
                      onToggleComplete={onToggleComplete}
                      onAddSubTodo={onAddSubTodo}
                      onEdit={onEditTodo}
                      onRequestDelete={onRequestDeleteTodo}
                      onViewCompletionLog={onViewCompletionLog}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
