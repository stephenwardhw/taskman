import type { DurationUnit, TaskPriority, TodoItem, TodoTreeNode } from '../types/taskman.ts';

export const PRIORITY_OPTIONS: Array<{
  value: TaskPriority;
  label: string;
  rank: number;
  textClass: string;
  dotClass: string;
}> = [
  { value: 'urgent', label: 'Urgent', rank: 4, textClass: 'text-red-700', dotClass: 'bg-red-600' },
  { value: 'high', label: 'High', rank: 3, textClass: 'text-amber-700', dotClass: 'bg-amber-500' },
  { value: 'medium', label: 'Medium', rank: 2, textClass: 'text-blue-700', dotClass: 'bg-blue-500' },
  { value: 'low', label: 'Low', rank: 1, textClass: 'text-slate-500', dotClass: 'bg-slate-400' },
];

export function normalizePriority(raw: unknown): TaskPriority {
  if (raw === 'urgent' || raw === 'high' || raw === 'medium' || raw === 'low') {
    return raw;
  }
  return 'medium';
}

export function getPriorityRank(priority: TaskPriority | undefined): number {
  if (priority === 'urgent') return 4;
  if (priority === 'high') return 3;
  if (priority === 'low') return 1;
  return 2;
}

export function getPriorityMeta(priority: TaskPriority | undefined) {
  const norm = normalizePriority(priority);
  return PRIORITY_OPTIONS.find((p) => p.value === norm) || PRIORITY_OPTIONS[2];
}

export function durationToHours(value: number | null, unit: DurationUnit): number {
  if (value === null || !Number.isFinite(value) || value <= 0) return 0;
  return unit === 'days' ? value * 24 : value;
}

export function formatDurationHours(hours: number): string {
  if (hours <= 0) return '0h';
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return `${days}d`;
  }
  const rounded = Math.round(hours * 10) / 10;
  return `${rounded}h`;
}

export function formatOwnDuration(value: number | null, unit: DurationUnit): string | null {
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  const rounded = Math.round(value * 10) / 10;
  return unit === 'days' ? `${rounded}d` : `${rounded}h`;
}

export function buildTodoTree(todos: TodoItem[]): TodoTreeNode[] {
  const byId = new Map<string, TodoTreeNode>();
  for (const item of todos) {
    const ownHours = durationToHours(item.durationValue, item.durationUnit);
    byId.set(item.id, {
      ...item,
      priority: normalizePriority(item.priority),
      dueDate: item.dueDate ?? null,
      dueTime: item.dueTime ?? null,
      repeatInterval: item.repeatInterval && item.repeatInterval >= 1 ? item.repeatInterval : 1,
      children: [],
      ownDurationHours: ownHours,
      subtreeDurationHours: 0,
      completedDurationHours: 0,
      percentComplete: item.completed ? 100 : 0,
      descendantCount: 0,
    });
  }

  const roots: TodoTreeNode[] = [];
  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const computeMetrics = (node: TodoTreeNode): { weightTotal: number; weightDone: number; explicitHours: number; count: number } => {
    if (node.children.length === 0) {
      const weight = node.ownDurationHours > 0 ? node.ownDurationHours : 1;
      const doneWeight = node.completed ? weight : 0;
      node.subtreeDurationHours = node.ownDurationHours;
      node.completedDurationHours = node.completed ? node.ownDurationHours : 0;
      node.percentComplete = node.completed ? 100 : 0;
      node.descendantCount = 0;
      return {
        weightTotal: weight,
        weightDone: doneWeight,
        explicitHours: node.ownDurationHours,
        count: 0,
      };
    }

    let weightTotal = 0;
    let weightDone = 0;
    let explicitHours = 0;
    let descendantCount = 0;

    for (const child of node.children) {
      const m = computeMetrics(child);
      weightTotal += m.weightTotal;
      weightDone += m.weightDone;
      explicitHours += m.explicitHours;
      descendantCount += 1 + m.count;
    }

    const effectiveExplicit = explicitHours > 0 ? explicitHours : node.ownDurationHours;
    node.subtreeDurationHours = effectiveExplicit;
    node.completedDurationHours = weightTotal > 0 ? (weightDone / weightTotal) * effectiveExplicit : 0;
    node.percentComplete = weightTotal > 0 ? Math.round((weightDone / weightTotal) * 100) : node.completed ? 100 : 0;
    node.descendantCount = descendantCount;

    return {
      weightTotal,
      weightDone,
      explicitHours: effectiveExplicit,
      count: descendantCount,
    };
  };

  for (const root of roots) {
    computeMetrics(root);
  }

  return roots;
}

export type TaskFilterStatus = 'all' | 'active' | 'completed';
export type TaskDueStatus = 'overdue' | 'due' | 'upcoming' | 'unscheduled';

function compareDateAndTime(
  targetDate: string,
  targetTime: string | null | undefined,
  now: Date
): TaskDueStatus {
  const yy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const todayLocal = `${yy}-${mm}-${dd}`;

  if (targetDate < todayLocal) return 'overdue';
  if (targetDate > todayLocal) return 'upcoming';

  if (targetTime) {
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const nowTime = `${hh}:${min}`;
    if (targetTime < nowTime) return 'overdue';
  }
  return 'due';
}

export function getTaskDueStatus(
  todo: Pick<TodoItem, 'startDate' | 'startTime'> & { dueDate?: string | null; dueTime?: string | null },
  now: Date = new Date()
): TaskDueStatus {
  if (todo.dueDate) {
    return compareDateAndTime(todo.dueDate, todo.dueTime, now);
  }
  if (!todo.startDate) return 'unscheduled';
  return compareDateAndTime(todo.startDate, todo.startTime, now);
}

export function isTaskDueOrOverdue(
  todo: Pick<TodoItem, 'startDate' | 'startTime'> & { dueDate?: string | null; dueTime?: string | null },
  now: Date = new Date()
): boolean {
  const status = getTaskDueStatus(todo, now);
  return status === 'overdue' || status === 'due';
}

export function compareTodosByPriority(a: TodoItem, b: TodoItem): number {
  const diff = getPriorityRank(b.priority) - getPriorityRank(a.priority);
  if (diff !== 0) return diff;
  const aKey = a.dueDate ? `${a.dueDate}T${a.dueTime || '23:59'}` : a.startDate ? `${a.startDate}T${a.startTime || '23:59'}` : '9999-99-99';
  const bKey = b.dueDate ? `${b.dueDate}T${b.dueTime || '23:59'}` : b.startDate ? `${b.startDate}T${b.startTime || '23:59'}` : '9999-99-99';
  if (aKey !== bKey) return aKey.localeCompare(bKey);
  return a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);
}

export function sortTodoTreeByPriority(nodes: TodoTreeNode[]): TodoTreeNode[] {
  return [...nodes]
    .sort(compareTodosByPriority)
    .map((node) => ({
      ...node,
      children: sortTodoTreeByPriority(node.children),
    }));
}

export function compareTodosByDeadline(a: TodoItem, b: TodoItem): number {
  const aDate = a.dueDate || a.startDate;
  const bDate = b.dueDate || b.startDate;
  if (aDate && !bDate) return -1;
  if (!aDate && bDate) return 1;
  if (aDate && bDate) {
    const aKey = `${aDate}T${(a.dueDate ? a.dueTime : a.startTime) || '23:59'}`;
    const bKey = `${bDate}T${(b.dueDate ? b.dueTime : b.startTime) || '23:59'}`;
    if (aKey !== bKey) return aKey.localeCompare(bKey);
  }
  return compareTodosByPriority(a, b);
}

export function sortTodoTreeByDeadline(nodes: TodoTreeNode[]): TodoTreeNode[] {
  return [...nodes]
    .sort(compareTodosByDeadline)
    .map((node) => ({
      ...node,
      children: sortTodoTreeByDeadline(node.children),
    }));
}

export function filterTodoTree(
  nodes: TodoTreeNode[],
  query: string,
  status: TaskFilterStatus,
  options?: { dueOrOverdueOnly?: boolean; createdByUserId?: string; now?: Date }
): TodoTreeNode[] {
  const q = query.trim().toLowerCase();
  const dueOrOverdueOnly = Boolean(options?.dueOrOverdueOnly);
  const createdByUserId = options?.createdByUserId;
  const now = options?.now || new Date();

  const matchesSelf = (node: TodoTreeNode) => {
    const matchesText =
      !q ||
      node.title.toLowerCase().includes(q) ||
      node.notes.toLowerCase().includes(q) ||
      (node.completedByName || '').toLowerCase().includes(q);
    const matchesStatus =
      status === 'all' || (status === 'active' ? !node.completed : node.completed);
    const matchesDue = !dueOrOverdueOnly || isTaskDueOrOverdue(node, now);
    const matchesCreator = !createdByUserId || node.createdByUserId === createdByUserId;
    return matchesText && matchesStatus && matchesDue && matchesCreator;
  };

  const out: TodoTreeNode[] = [];
  for (const node of nodes) {
    const filteredChildren = filterTodoTree(node.children, query, status, {
      dueOrOverdueOnly,
      createdByUserId,
      now,
    });
    if (matchesSelf(node) || filteredChildren.length > 0) {
      out.push({ ...node, children: filteredChildren });
    }
  }
  return out;
}

export function flattenTodoTreeOptions(
  nodes: TodoTreeNode[],
  excludeId?: string,
  depth = 0
): Array<{ id: string; label: string; depth: number }> {
  const out: Array<{ id: string; label: string; depth: number }> = [];
  for (const node of nodes) {
    if (node.id === excludeId) continue;
    out.push({ id: node.id, label: node.title, depth });
    if (node.children.length > 0) {
      out.push(...flattenTodoTreeOptions(node.children, excludeId, depth + 1));
    }
  }
  return out;
}
