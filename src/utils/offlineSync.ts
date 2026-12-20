import type {
  DurationUnit,
  RepeatFrequency,
  ShareMode,
  SharePermission,
  TaskList,
  TaskPriority,
  TodoItem,
  UserGroup,
  UserPublic,
  WeekdayCode,
} from '../types/taskman.ts';

export type OfflineOperation =
  | {
      id: string;
      createdAt: string;
      type: 'create_list';
      payload: {
        tempId: string;
        title: string;
        description: string;
        color: string;
        shareMode: ShareMode;
        allUsersPermission: SharePermission;
      };
    }
  | {
      id: string;
      createdAt: string;
      type: 'update_list';
      payload: {
        listId: string;
        title?: string;
        description?: string;
        color?: string;
        shareMode?: ShareMode;
        allUsersPermission?: SharePermission;
      };
    }
  | {
      id: string;
      createdAt: string;
      type: 'delete_list';
      payload: { listId: string };
    }
  | {
      id: string;
      createdAt: string;
      type: 'create_todo';
      payload: {
        id: string;
        listId: string;
        parentId: string | null;
        title: string;
        notes: string;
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
      };
    }
  | {
      id: string;
      createdAt: string;
      type: 'update_todo';
      payload: {
        todoId: string;
        parentId?: string | null;
        title?: string;
        notes?: string;
        priority?: TaskPriority;
        startDate?: string | null;
        startTime?: string | null;
        dueDate?: string | null;
        dueTime?: string | null;
        durationValue?: number | null;
        durationUnit?: DurationUnit;
        repeatFrequency?: RepeatFrequency;
        repeatInterval?: number;
        repeatWeekdays?: WeekdayCode[];
        repeatMonthDays?: number[];
        repeatYearMonth?: number | null;
        repeatYearDay?: number | null;
        repeatYearDates?: string[];
        repeatEndCount?: number | null;
      };
    }
  | {
      id: string;
      createdAt: string;
      type: 'toggle_complete';
      payload: { todoId: string; completed: boolean; nextTodoId?: string };
    }
  | {
      id: string;
      createdAt: string;
      type: 'delete_todo';
      payload: { todoId: string };
    };

export interface OfflineWorkspaceSnapshot {
  user: UserPublic;
  lists: TaskList[];
  todos: TodoItem[];
  groups?: UserGroup[];
  pendingOps: OfflineOperation[];
  lastSyncedAt: string;
}

const LAST_USER_KEY = 'taskman_last_user_id_v1';
const CACHE_PREFIX = 'taskman_workspace_v1_';

export function saveOfflineSnapshot(snapshot: OfflineWorkspaceSnapshot): void {
  try {
    localStorage.setItem(LAST_USER_KEY, snapshot.user.id);
    localStorage.setItem(`${CACHE_PREFIX}${snapshot.user.id}`, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadOfflineSnapshot(userId?: string): OfflineWorkspaceSnapshot | null {
  try {
    const targetId = userId || localStorage.getItem(LAST_USER_KEY);
    if (!targetId) return null;
    const raw = localStorage.getItem(`${CACHE_PREFIX}${targetId}`);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineWorkspaceSnapshot;
  } catch {
    return null;
  }
}

export function clearLastUserPointer(): void {
  try {
    localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // Ignore
  }
}

export async function syncPendingOperations(
  ops: OfflineOperation[],
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>
): Promise<{ syncedCount: number; remainingOps: OfflineOperation[] }> {
  const remaining: OfflineOperation[] = [];
  const tempListIdMap = new Map<string, string>();
  let syncedCount = 0;

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    try {
      if (op.type === 'create_list') {
        const res = await apiFetch('/api/lists', {
          method: 'POST',
          body: JSON.stringify({
            title: op.payload.title,
            description: op.payload.description,
            color: op.payload.color,
            shareMode: op.payload.shareMode,
            allUsersPermission: op.payload.allUsersPermission,
          }),
        });
        if (!res.ok) throw new Error('Sync failed');
        const data = (await res.json()) as { list: TaskList };
        tempListIdMap.set(op.payload.tempId, data.list.id);
        syncedCount++;
      } else if (op.type === 'update_list') {
        const realId = tempListIdMap.get(op.payload.listId) || op.payload.listId;
        const { listId: _ignored, ...body } = op.payload;
        const res = await apiFetch(`/api/lists/${realId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        if (!res.ok && res.status !== 404) throw new Error('Sync failed');
        syncedCount++;
      } else if (op.type === 'delete_list') {
        const realId = tempListIdMap.get(op.payload.listId) || op.payload.listId;
        const res = await apiFetch(`/api/lists/${realId}`, { method: 'DELETE' });
        if (!res.ok && res.status !== 404) throw new Error('Sync failed');
        syncedCount++;
      } else if (op.type === 'create_todo') {
        const realListId = tempListIdMap.get(op.payload.listId) || op.payload.listId;
        const res = await apiFetch(`/api/lists/${realListId}/todos`, {
          method: 'POST',
          body: JSON.stringify({ ...op.payload, listId: realListId }),
        });
        if (!res.ok) throw new Error('Sync failed');
        syncedCount++;
      } else if (op.type === 'update_todo') {
        const { todoId, ...body } = op.payload;
        const res = await apiFetch(`/api/todos/${todoId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        if (!res.ok && res.status !== 404) throw new Error('Sync failed');
        syncedCount++;
      } else if (op.type === 'toggle_complete') {
        const res = await apiFetch(`/api/todos/${op.payload.todoId}/complete`, {
          method: 'PATCH',
          body: JSON.stringify({
            completed: op.payload.completed,
            nextTodoId: op.payload.nextTodoId,
          }),
        });
        if (!res.ok && res.status !== 404) throw new Error('Sync failed');
        syncedCount++;
      } else if (op.type === 'delete_todo') {
        const res = await apiFetch(`/api/todos/${op.payload.todoId}`, { method: 'DELETE' });
        if (!res.ok && res.status !== 404) throw new Error('Sync failed');
        syncedCount++;
      }
    } catch {
      remaining.push(...ops.slice(i));
      break;
    }
  }

  return { syncedCount, remainingOps: remaining };
}
