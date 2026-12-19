import type { DurationUnit, TodoItem, TodoTreeNode } from '../types/taskman.ts';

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

    // Sum of sub-todos' durations determines parent percent complete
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

export function getTaskDueStatus(
  todo: Pick<TodoItem, 'startDate' | 'startTime'>,
  now: Date = new Date()
): TaskDueStatus {
  if (!todo.startDate) return 'unscheduled';
  const yy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const todayLocal = `${yy}-${mm}-${dd}`;

  if (todo.startDate < todayLocal) return 'overdue';
  if (todo.startDate > todayLocal) return 'upcoming';

  if (todo.startTime) {
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const nowTime = `${hh}:${min}`;
    if (todo.startTime < nowTime) return 'overdue';
  }
  return 'due';
}

export function isTaskDueOrOverdue(
  todo: Pick<TodoItem, 'startDate' | 'startTime'>,
  now: Date = new Date()
): boolean {
  const status = getTaskDueStatus(todo, now);
  return status === 'overdue' || status === 'due';
}

export function filterTodoTree(
  nodes: TodoTreeNode[],
  query: string,
  status: TaskFilterStatus,
  options?: { dueOrOverdueOnly?: boolean; now?: Date }
): TodoTreeNode[] {
  const q = query.trim().toLowerCase();
  const dueOrOverdueOnly = Boolean(options?.dueOrOverdueOnly);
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
    return matchesText && matchesStatus && matchesDue;
  };

  const out: TodoTreeNode[] = [];
  for (const node of nodes) {
    const filteredChildren = filterTodoTree(node.children, query, status, { dueOrOverdueOnly, now });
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
