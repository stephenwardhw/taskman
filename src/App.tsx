/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  User,
  Users,
  WifiOff,
} from 'lucide-react';
import { BUILD_VERSION } from './buildInfo.ts';
import { AdminConsole } from './components/AdminConsole.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { CalendarModal } from './components/CalendarModal.tsx';
import { CompletionLogModal } from './components/CompletionLogModal.tsx';
import { ConfirmDeleteDialog } from './components/ConfirmDeleteDialog.tsx';
import { GroupsModal } from './components/GroupsModal.tsx';
import { ListModal } from './components/ListModal.tsx';
import { OverviewPage } from './components/OverviewPage.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { TaskModal } from './components/TaskModal.tsx';
import type { TaskSavePayload } from './components/TaskModal.tsx';
import { TaskmanLogo } from './components/TaskmanLogo.tsx';
import { TodoTreeItem } from './components/TodoTreeItem.tsx';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import type {
  ShareMode,
  SharePermission,
  TaskList,
  TaskListGroupShare,
  TaskListShare,
  TodoItem,
  TodoTreeNode,
  UserGroup,
  UserPublic,
} from './types/taskman.ts';
import {
  clearLastUserPointer,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
  syncPendingOperations,
} from './utils/offlineSync.ts';
import type { OfflineOperation } from './utils/offlineSync.ts';
import {
  computeNextDeadlineDate,
  computeNextRepeatDate,
  shouldSpawnNextOccurrence,
} from './utils/recurrence.ts';
import { buildTodoTree, filterTodoTree, formatDurationHours } from './utils/taskTree.ts';
import type { TaskFilterStatus } from './utils/taskTree.ts';

type ViewSection = 'overview' | 'tasks' | 'lists' | 'admin' | 'account';
type TaskFilter = TaskFilterStatus;

interface DirectoryUser {
  id: string;
  name: string;
  email: string;
}

function collectDescendantSet(todos: TodoItem[], rootId: string): Set<string> {
  const byParent = new Map<string, string[]>();
  for (const t of todos) {
    if (t.parentId) {
      const list = byParent.get(t.parentId) || [];
      list.push(t.id);
      byParent.set(t.parentId, list);
    }
  }
  const out = new Set<string>();
  const stack = [...(byParent.get(rootId) || [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (!out.has(id)) {
      out.add(id);
      const children = byParent.get(id);
      if (children) stack.push(...children);
    }
  }
  return out;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const initialResetToken = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('resetToken');
  }, []);

  const [bootLoading, setBootLoading] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  // Optional Bearer token in memory; primary persistence uses HttpOnly database-backed session cookies
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [sessionAuthenticated, setSessionAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [offlineModeActive, setOfflineModeActive] = useState(false);

  const [lists, setLists] = useState<TaskList[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [groups, setGroups] = useState<UserGroup[]>([]);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [pendingOps, setPendingOps] = useState<OfflineOperation[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [viewSection, setViewSection] = useState<ViewSection>('overview');
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskModalListId, setTaskModalListId] = useState<string | null>(null);
  const [editingTodo, setEditingTodo] = useState<TodoItem | null>(null);
  const [defaultParentId, setDefaultParentId] = useState<string | null>(null);

  const [listModalOpen, setListModalOpen] = useState(false);
  const [editingList, setEditingList] = useState<TaskList | null>(null);
  const [groupsModalOpen, setGroupsModalOpen] = useState(false);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [logTargetTodo, setLogTargetTodo] = useState<TodoItem | null>(null);

  // Database deletion confirmation dialogs
  const [deleteTodoTarget, setDeleteTodoTarget] = useState<TodoTreeNode | null>(null);
  const [deleteListTarget, setDeleteListTarget] = useState<TaskList | null>(null);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<UserGroup | null>(null);
  const [deleteCollabTarget, setDeleteCollabTarget] = useState<{ listId: string; share: TaskListShare } | null>(null);
  const [deleteGroupShareTarget, setDeleteGroupShareTarget] = useState<{
    listId: string;
    groupShare: TaskListGroupShare;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const cachedSnapshot = useMemo(() => loadOfflineSnapshot(currentUser?.id), [currentUser?.id]);

  const apiFetch = useCallback(
    async (path: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers || {});
      if (init?.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      headers.set('X-Requested-With', 'taskman');
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      return fetch(path, { ...init, credentials: 'include', headers });
    },
    [authToken]
  );

  // Initial server status & persistent session restoration
  useEffect(() => {
    let active = true;
    (async () => {
      if (!isOnline) {
        const snap = loadOfflineSnapshot();
        if (snap && active) {
          setCurrentUser(snap.user);
          setLists(snap.lists);
          setTodos(snap.todos);
          setGroups(snap.groups || []);
          setPendingOps(snap.pendingOps);
          setSelectedListId(snap.lists[0]?.id || null);
          setSessionAuthenticated(false);
          setOfflineModeActive(true);
        }
        if (active) setBootLoading(false);
        return;
      }
      try {
        const res = await fetch('/api/auth/status', { credentials: 'include' });
        if (res.ok) {
          const data = (await res.json()) as { needsBootstrap: boolean; user?: UserPublic | null };
          if (active) {
            setNeedsBootstrap(data.needsBootstrap);
            if (data.user) {
              setCurrentUser(data.user);
              setSessionAuthenticated(true);
              setOfflineModeActive(false);
            }
          }
        }
      } catch {
        // Offline / server unreachable
      } finally {
        if (active) setBootLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isOnline]);

  // Persist offline snapshot whenever workspace changes
  useEffect(() => {
    if (!currentUser) return;
    saveOfflineSnapshot({
      user: currentUser,
      lists,
      todos,
      groups,
      pendingOps,
      lastSyncedAt: new Date().toISOString(),
    });
  }, [currentUser, lists, todos, groups, pendingOps]);

  const refreshWorkspace = useCallback(async () => {
    if (!sessionAuthenticated || !isOnline) return;
    setWorkspaceError(null);
    setRefreshing(true);
    try {
      const [listsRes, todosRes, dirRes, groupsRes] = await Promise.all([
        apiFetch('/api/lists'),
        apiFetch('/api/todos'),
        apiFetch('/api/users/directory'),
        apiFetch('/api/groups'),
      ]);
      if (listsRes.status === 401) {
        setAuthToken(null);
        setSessionAuthenticated(false);
        setCurrentUser(null);
        return;
      }
      if (!listsRes.ok || !todosRes.ok) {
        throw new Error('Failed to refresh workspace.');
      }
      const listsJson = (await listsRes.json()) as { lists: TaskList[] };
      const todosJson = (await todosRes.json()) as { todos: TodoItem[] };
      const dirJson = dirRes.ok ? ((await dirRes.json()) as { users: DirectoryUser[] }) : { users: [] };
      const groupsJson = groupsRes.ok ? ((await groupsRes.json()) as { groups: UserGroup[] }) : { groups: [] };

      setLists(listsJson.lists);
      setTodos(todosJson.todos);
      setDirectory(dirJson.users);
      setGroups(groupsJson.groups);
      setSelectedListId((prev) => {
        if (prev && listsJson.lists.some((l) => l.id === prev)) return prev;
        return listsJson.lists[0]?.id || null;
      });
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to sync with server.');
    } finally {
      setRefreshing(false);
    }
  }, [sessionAuthenticated, isOnline, apiFetch]);

  const flushOfflineQueue = useCallback(async () => {
    if (!sessionAuthenticated || !isOnline || pendingOps.length === 0 || syncing) return;
    setSyncing(true);
    try {
      const { remainingOps } = await syncPendingOperations(pendingOps, apiFetch);
      setPendingOps(remainingOps);
      await refreshWorkspace();
    } finally {
      setSyncing(false);
    }
  }, [sessionAuthenticated, isOnline, pendingOps, syncing, apiFetch, refreshWorkspace]);

  // Initial load & auto-sync when authenticated + online
  useEffect(() => {
    if (!sessionAuthenticated || !currentUser || !isOnline) return;
    const snap = loadOfflineSnapshot(currentUser.id);
    if (snap && snap.pendingOps.length > 0) {
      setPendingOps(snap.pendingOps);
      setSyncing(true);
      syncPendingOperations(snap.pendingOps, apiFetch)
        .then(({ remainingOps }) => {
          setPendingOps(remainingOps);
          return refreshWorkspace();
        })
        .finally(() => setSyncing(false));
    } else {
      refreshWorkspace();
    }
  }, [sessionAuthenticated, currentUser, isOnline, apiFetch, refreshWorkspace]);

  // Auto-flush queued mutations when reconnecting
  useEffect(() => {
    if (isOnline && sessionAuthenticated && pendingOps.length > 0) {
      flushOfflineQueue();
    }
  }, [isOnline, sessionAuthenticated, pendingOps.length, flushOfflineQueue]);

  const handleAuthenticated = (token: string, user: UserPublic) => {
    if (typeof window !== 'undefined' && window.location.search.includes('resetToken')) {
      window.history.replaceState({}, '', '/');
    }
    setAuthToken(token || null);
    setSessionAuthenticated(true);
    setCurrentUser(user);
    setOfflineModeActive(false);
    setViewSection('overview');
  };

  const handleContinueOffline = () => {
    const snap = loadOfflineSnapshot();
    if (!snap) return;
    setCurrentUser(snap.user);
    setLists(snap.lists);
    setTodos(snap.todos);
    setGroups(snap.groups || []);
    setPendingOps(snap.pendingOps);
    setSelectedListId(snap.lists[0]?.id || null);
    setSessionAuthenticated(false);
    setOfflineModeActive(true);
  };

  const handleSignOut = async () => {
    if (sessionAuthenticated && isOnline) {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // Ignore network errors on signout
      }
    }
    clearLastUserPointer();
    setAuthToken(null);
    setSessionAuthenticated(false);
    setCurrentUser(null);
    setOfflineModeActive(false);
    setLists([]);
    setTodos([]);
    setGroups([]);
    setPendingOps([]);
    setSelectedListId(null);
  };

  const activeList = useMemo(
    () => lists.find((l) => l.id === selectedListId) || lists[0] || null,
    [lists, selectedListId]
  );

  const canEditActiveList = activeList ? activeList.myPermission === 'owner' || activeList.myPermission === 'editor' : false;

  const activeListTodos = useMemo(
    () => (activeList ? todos.filter((t) => t.listId === activeList.id) : []),
    [activeList, todos]
  );

  const fullTree = useMemo(() => buildTodoTree(activeListTodos), [activeListTodos]);
  const visibleTree = useMemo(() => filterTodoTree(fullTree, searchQuery, filter), [fullTree, searchQuery, filter]);

  const modalListId = editingTodo?.listId || taskModalListId || activeList?.id || null;
  const modalTreeNodes = useMemo(
    () => (modalListId ? buildTodoTree(todos.filter((t) => t.listId === modalListId)) : []),
    [modalListId, todos]
  );

  const listSummary = useMemo(() => {
    let totalHours = 0;
    let doneHours = 0;
    for (const root of fullTree) {
      const weight = root.subtreeDurationHours > 0 ? root.subtreeDurationHours : 1;
      totalHours += weight;
      doneHours += (root.percentComplete / 100) * weight;
    }
    const pct = totalHours > 0 ? Math.round((doneHours / totalHours) * 100) : 0;
    const explicitHours = fullTree.reduce((acc, n) => acc + n.subtreeDurationHours, 0);
    return {
      totalTasks: activeListTodos.length,
      completedTasks: activeListTodos.filter((t) => t.completed).length,
      percentComplete: activeListTodos.length > 0 ? pct : 0,
      explicitDuration: explicitHours > 0 ? formatDurationHours(explicitHours) : null,
    };
  }, [fullTree, activeListTodos]);

  const scheduledCount = useMemo(() => todos.filter((t) => Boolean(t.startDate)).length, [todos]);
  const totalActiveCount = useMemo(() => todos.filter((t) => !t.completed).length, [todos]);

  // Mutation handlers (online + offline queue)
  const handleSaveTask = async (payload: TaskSavePayload) => {
    const targetListId = editingTodo?.listId || taskModalListId || activeList?.id;
    if (!targetListId || !currentUser) return;

    if (editingTodo) {
      if (isOnline && sessionAuthenticated) {
        const res = await apiFetch(`/api/todos/${editingTodo.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update task.');
        setTodos((prev) => prev.map((t) => (t.id === editingTodo.id ? data.todo : t)));
      } else {
        const now = new Date().toISOString();
        setTodos((prev) =>
          prev.map((t) => (t.id === editingTodo.id ? { ...t, ...payload, updatedAt: now } : t))
        );
        setPendingOps((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            createdAt: now,
            type: 'update_todo',
            payload: { todoId: editingTodo.id, ...payload },
          },
        ]);
      }
      return;
    }

    const newId = crypto.randomUUID();
    if (isOnline && sessionAuthenticated) {
      const res = await apiFetch(`/api/lists/${targetListId}/todos`, {
        method: 'POST',
        body: JSON.stringify({ id: newId, ...payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create task.');
      setTodos((prev) => [...prev, data.todo]);
    } else {
      const now = new Date().toISOString();
      const optimistic: TodoItem = {
        id: newId,
        listId: targetListId,
        parentId: payload.parentId,
        title: payload.title,
        notes: payload.notes,
        priority: payload.priority,
        startDate: payload.startDate,
        startTime: payload.startTime,
        dueDate: payload.dueDate,
        dueTime: payload.dueTime,
        durationValue: payload.durationValue,
        durationUnit: payload.durationUnit,
        repeatFrequency: payload.repeatFrequency,
        repeatInterval: payload.repeatInterval,
        repeatWeekdays: payload.repeatWeekdays,
        repeatMonthDays: payload.repeatMonthDays,
        repeatYearMonth: payload.repeatYearMonth,
        repeatYearDay: payload.repeatYearDay,
        repeatYearDates: payload.repeatYearDates,
        repeatEndCount: payload.repeatEndCount,
        repeatSeriesId: payload.repeatFrequency !== 'none' ? newId : null,
        repeatOccurrence: 1,
        repeatSpawned: false,
        completed: false,
        completedByUserId: null,
        completedByName: null,
        completedAt: null,
        createdByUserId: currentUser.id,
        createdByName: currentUser.name,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      };
      setTodos((prev) => [...prev, optimistic]);
      setPendingOps((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          createdAt: now,
          type: 'create_todo',
          payload: { id: newId, listId: targetListId, ...payload },
        },
      ]);
    }
  };

  const handleToggleComplete = async (node: TodoTreeNode) => {
    const targetList = lists.find((l) => l.id === node.listId);
    const canEditTarget = targetList ? targetList.myPermission === 'owner' || targetList.myPermission === 'editor' : false;
    if (!currentUser || !canEditTarget) return;
    const nextCompleted = !node.completed;
    const now = new Date().toISOString();
    const shouldSpawn = nextCompleted && shouldSpawnNextOccurrence(node);
    const nextTodoId = shouldSpawn ? crypto.randomUUID() : undefined;

    // Optimistic update recording who completed it (and next occurrence if repeatable)
    setTodos((prev) => {
      const updated = prev.map((t) =>
        t.id === node.id
          ? {
              ...t,
              completed: nextCompleted,
              completedByUserId: nextCompleted ? currentUser.id : null,
              completedByName: nextCompleted ? currentUser.name : null,
              completedAt: nextCompleted ? now : null,
              repeatSpawned: nextCompleted ? shouldSpawn || t.repeatSpawned : t.repeatSpawned,
              updatedAt: now,
            }
          : t
      );
      if (shouldSpawn && nextTodoId) {
        const nextStartDate = computeNextRepeatDate(node);
        const nextDueDate = computeNextDeadlineDate(node.startDate, node.dueDate, nextStartDate);
        updated.push({
          ...node,
          id: nextTodoId,
          startDate: nextStartDate,
          dueDate: nextDueDate,
          repeatSeriesId: node.repeatSeriesId || node.id,
          repeatOccurrence: node.repeatOccurrence + 1,
          repeatSpawned: false,
          completed: false,
          completedByUserId: null,
          completedByName: null,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      return updated;
    });

    if (isOnline && sessionAuthenticated) {
      const res = await apiFetch(`/api/todos/${node.id}/complete`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: nextCompleted, nextTodoId }),
      });
      if (res.ok) {
        const data = (await res.json()) as { todo: TodoItem; nextTodo: TodoItem | null };
        setTodos((prev) => {
          const mapped = prev.map((t) => (t.id === node.id ? data.todo : t));
          if (data.nextTodo) {
            const exists = mapped.some((t) => t.id === data.nextTodo!.id);
            return exists
              ? mapped.map((t) => (t.id === data.nextTodo!.id ? data.nextTodo! : t))
              : [...mapped, data.nextTodo];
          }
          return mapped;
        });
      }
    } else {
      setPendingOps((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          createdAt: now,
          type: 'toggle_complete',
          payload: { todoId: node.id, completed: nextCompleted, nextTodoId },
        },
      ]);
    }
  };

  const handleConfirmDeleteTodo = async () => {
    if (!deleteTodoTarget) return;
    setDeleteBusy(true);
    try {
      const idsToDelete = collectDescendantSet(todos, deleteTodoTarget.id);
      idsToDelete.add(deleteTodoTarget.id);

      if (isOnline && sessionAuthenticated) {
        const res = await apiFetch(`/api/todos/${deleteTodoTarget.id}`, { method: 'DELETE' });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to delete task.');
        }
      } else {
        setPendingOps((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            type: 'delete_todo',
            payload: { todoId: deleteTodoTarget.id },
          },
        ]);
      }
      setTodos((prev) => prev.filter((t) => !idsToDelete.has(t.id)));
      setDeleteTodoTarget(null);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSaveList = async (payload: {
    title: string;
    description: string;
    color: string;
    shareMode: ShareMode;
    allUsersPermission: SharePermission;
    shares: Array<{ userId: string; permission: SharePermission }>;
    groupShares: Array<{ groupId: string; permission: SharePermission }>;
  }) => {
    if (!currentUser) return;

    if (editingList) {
      if (isOnline && sessionAuthenticated) {
        const res = await apiFetch(`/api/lists/${editingList.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: payload.title,
            description: payload.description,
            color: payload.color,
            shareMode: payload.shareMode,
            allUsersPermission: payload.allUsersPermission,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update list.');

        if (payload.shareMode === 'shared_users') {
          const shareRes = await apiFetch(`/api/lists/${editingList.id}/shares`, {
            method: 'PUT',
            body: JSON.stringify({ shares: payload.shares, groupShares: payload.groupShares }),
          });
          if (shareRes.ok) {
            const shareJson = (await shareRes.json()) as {
              shares: TaskListShare[];
              groupShares: TaskListGroupShare[];
            };
            data.list.shares = shareJson.shares;
            data.list.groupShares = shareJson.groupShares;
          }
        }
        setLists((prev) => prev.map((l) => (l.id === editingList.id ? data.list : l)));
      } else {
        const now = new Date().toISOString();
        setLists((prev) =>
          prev.map((l) =>
            l.id === editingList.id
              ? {
                  ...l,
                  title: payload.title,
                  description: payload.description,
                  color: payload.color,
                  shareMode: payload.shareMode,
                  allUsersPermission: payload.allUsersPermission,
                  updatedAt: now,
                }
              : l
          )
        );
        setPendingOps((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            createdAt: now,
            type: 'update_list',
            payload: {
              listId: editingList.id,
              title: payload.title,
              description: payload.description,
              color: payload.color,
              shareMode: payload.shareMode,
              allUsersPermission: payload.allUsersPermission,
            },
          },
        ]);
      }
      return;
    }

    if (isOnline && sessionAuthenticated) {
      const res = await apiFetch('/api/lists', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create list.');
      setLists((prev) => [...prev, data.list]);
      setSelectedListId(data.list.id);
      setViewSection('tasks');
    } else {
      const tempId = `temp-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const optimistic: TaskList = {
        id: tempId,
        ownerId: currentUser.id,
        ownerName: currentUser.name,
        title: payload.title,
        description: payload.description,
        color: payload.color,
        shareMode: payload.shareMode,
        allUsersPermission: payload.allUsersPermission,
        createdAt: now,
        updatedAt: now,
        myPermission: 'owner',
        shares: [],
      };
      setLists((prev) => [...prev, optimistic]);
      setSelectedListId(tempId);
      setViewSection('tasks');
      setPendingOps((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          createdAt: now,
          type: 'create_list',
          payload: {
            tempId,
            title: payload.title,
            description: payload.description,
            color: payload.color,
            shareMode: payload.shareMode,
            allUsersPermission: payload.allUsersPermission,
          },
        },
      ]);
    }
  };

  const handleConfirmDeleteList = async () => {
    if (!deleteListTarget) return;
    setDeleteBusy(true);
    try {
      if (isOnline && sessionAuthenticated) {
        const res = await apiFetch(`/api/lists/${deleteListTarget.id}`, { method: 'DELETE' });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to delete task list.');
        }
      } else {
        setPendingOps((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            type: 'delete_list',
            payload: { listId: deleteListTarget.id },
          },
        ]);
      }

      const remaining = lists.filter((l) => l.id !== deleteListTarget.id);
      setLists(remaining);
      setTodos((prev) => prev.filter((t) => t.listId !== deleteListTarget.id));
      if (selectedListId === deleteListTarget.id) {
        setSelectedListId(remaining[0]?.id || null);
      }
      setDeleteListTarget(null);
      setListModalOpen(false);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleRequestRemoveCollaborator = (listId: string, share: TaskListShare): Promise<void> => {
    return new Promise((resolve) => {
      setDeleteCollabTarget({ listId, share });
      // Store resolve callback via state action in confirm handler; resolve cleanly after confirmation
      collabResolveRef.current = resolve;
    });
  };
  const collabResolveRef = React.useRef<(() => void) | null>(null);

  const handleConfirmRemoveCollaborator = async () => {
    if (!deleteCollabTarget) return;
    setDeleteBusy(true);
    try {
      const res = await apiFetch(`/api/lists/${deleteCollabTarget.listId}/shares/${deleteCollabTarget.share.userId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setLists((prev) =>
          prev.map((l) =>
            l.id === deleteCollabTarget.listId
              ? { ...l, shares: (l.shares || []).filter((s) => s.userId !== deleteCollabTarget.share.userId) }
              : l
          )
        );
        collabResolveRef.current?.();
      }
    } finally {
      collabResolveRef.current = null;
      setDeleteCollabTarget(null);
      setDeleteBusy(false);
    }
  };

  const groupShareResolveRef = React.useRef<(() => void) | null>(null);
  const handleRequestRemoveGroupShare = (listId: string, groupShare: TaskListGroupShare): Promise<void> => {
    return new Promise((resolve) => {
      setDeleteGroupShareTarget({ listId, groupShare });
      groupShareResolveRef.current = resolve;
    });
  };

  const handleConfirmRemoveGroupShare = async () => {
    if (!deleteGroupShareTarget) return;
    setDeleteBusy(true);
    try {
      const res = await apiFetch(
        `/api/lists/${deleteGroupShareTarget.listId}/group-shares/${deleteGroupShareTarget.groupShare.groupId}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        setLists((prev) =>
          prev.map((l) =>
            l.id === deleteGroupShareTarget.listId
              ? {
                  ...l,
                  groupShares: (l.groupShares || []).filter(
                    (gs) => gs.groupId !== deleteGroupShareTarget.groupShare.groupId
                  ),
                }
              : l
          )
        );
        groupShareResolveRef.current?.();
      }
    } finally {
      groupShareResolveRef.current = null;
      setDeleteGroupShareTarget(null);
      setDeleteBusy(false);
    }
  };

  const handleSaveGroup = async (payload: {
    id?: string;
    name: string;
    description: string;
    memberIds: string[];
  }) => {
    if (payload.id) {
      const res = await apiFetch(`/api/groups/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: payload.name,
          description: payload.description,
          memberIds: payload.memberIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update group.');
      setGroups((prev) => prev.map((g) => (g.id === payload.id ? data.group : g)));
      await refreshWorkspace();
    } else {
      const res = await apiFetch('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: payload.name,
          description: payload.description,
          memberIds: payload.memberIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create group.');
      setGroups((prev) => [...prev, data.group]);
    }
  };

  const handleConfirmDeleteGroup = async () => {
    if (!deleteGroupTarget) return;
    setDeleteBusy(true);
    try {
      const res = await apiFetch(`/api/groups/${deleteGroupTarget.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to delete group.');
      }
      setGroups((prev) => prev.filter((g) => g.id !== deleteGroupTarget.id));
      setDeleteGroupTarget(null);
      await refreshWorkspace();
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleRotateIcalToken = async () => {
    if (!isOnline || !sessionAuthenticated) return;
    const res = await apiFetch('/api/auth/rotate-ical-token', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { user: UserPublic };
      setCurrentUser(data.user);
    }
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
          <TaskmanLogo size={28} showWordmark={false} />
          <span>Loading taskman...</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        needsBootstrap={needsBootstrap}
        initialResetToken={initialResetToken}
        isOnline={isOnline}
        offlineSnapshot={cachedSnapshot}
        onAuthenticated={handleAuthenticated}
        onContinueOffline={handleContinueOffline}
        onBootstrapComplete={() => setNeedsBootstrap(false)}
      />
    );
  }

  const myLists = lists.filter((l) => l.myPermission === 'owner');
  const sharedLists = lists.filter((l) => l.myPermission !== 'owner');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-68 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <TaskmanLogo size={30} />
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">v{BUILD_VERSION}</span>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div>
            <button
              type="button"
              onClick={() => setViewSection('overview')}
              className={`w-full min-h-[42px] flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                viewSection === 'overview'
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-700 hover:bg-slate-100 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <LayoutDashboard className="h-4 w-4 shrink-0" />
                <span className="truncate">Overview</span>
              </span>
              <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">{totalActiveCount}</span>
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-xs font-semibold text-slate-500">My Lists</span>
              <button
                type="button"
                onClick={() => {
                  setEditingList(null);
                  setListModalOpen(true);
                }}
                aria-label="Create task list"
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {myLists.length === 0 ? (
              <p className="px-2 text-xs text-slate-400">No personal lists yet.</p>
            ) : (
              <div className="space-y-1">
                {myLists.map((list) => {
                  const count = todos.filter((t) => t.listId === list.id && !t.completed).length;
                  const active = viewSection === 'tasks' && activeList?.id === list.id;
                  const isSharedOut = list.shareMode !== 'private';
                  return (
                    <button
                      key={list.id}
                      type="button"
                      onClick={() => {
                        setSelectedListId(list.id);
                        setViewSection('tasks');
                      }}
                      className={`w-full min-h-[40px] flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                        active ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: list.color }} />
                        <span className="truncate">{list.title}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {isSharedOut && (
                          <span title="Shared by you with others" className="text-slate-400">
                            <Users className="h-3 w-3" />
                          </span>
                        )}
                        <span className="font-mono text-xs text-slate-400 tabular-nums">{count}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {sharedLists.length > 0 && (
            <div>
              <div className="px-2 mb-2 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-amber-600" />
                <span className="text-xs font-semibold text-amber-800">Shared With Me</span>
              </div>
              <div className="space-y-1">
                {sharedLists.map((list) => {
                  const count = todos.filter((t) => t.listId === list.id && !t.completed).length;
                  const active = viewSection === 'tasks' && activeList?.id === list.id;
                  return (
                    <button
                      key={list.id}
                      type="button"
                      onClick={() => {
                        setSelectedListId(list.id);
                        setViewSection('tasks');
                      }}
                      className={`w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl border-l-2 px-3 py-1.5 text-left text-sm transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-50 text-amber-900 font-semibold'
                          : 'border-amber-300/80 text-slate-700 hover:bg-amber-50/60'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: list.color }} />
                        <span className="min-w-0 flex flex-col">
                          <span className="truncate leading-tight">{list.title}</span>
                          <span className="truncate text-[10px] font-normal text-amber-700 leading-tight">
                            by {list.ownerName}
                          </span>
                        </span>
                      </span>
                      <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-slate-100 p-3 space-y-1">
          <button
            type="button"
            onClick={() => setGroupsModalOpen(true)}
            className="w-full min-h-[40px] flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Users className="h-4 w-4 text-slate-500" />
              <span className="truncate">Groups</span>
            </span>
            {groups.length > 0 && (
              <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">{groups.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setCalendarModalOpen(true)}
            className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <Calendar className="h-4 w-4 text-slate-500" />
            <span>iCal Calendar Feed</span>
          </button>

          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => setViewSection('admin')}
              className={`w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                viewSection === 'admin' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Shield className="h-4 w-4" />
              <span>Admin Console</span>
            </button>
          )}

          <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between gap-2 px-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900">{currentUser.name}</p>
              <p className="truncate text-[11px] text-slate-500">{currentUser.email}</p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Bar (compact <= 56px) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur-md px-4">
        <TaskmanLogo size={28} />
        <div className="flex items-center gap-2 shrink-0">
          {isOnline && sessionAuthenticated && (
            <button
              type="button"
              onClick={refreshWorkspace}
              disabled={refreshing}
              aria-label="Refresh changes"
              title="Refresh changes"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
          <PWAInstallButton compact />
          {activeList && canEditActiveList && (viewSection === 'tasks' || viewSection === 'overview') && (
            <button
              type="button"
              onClick={() => {
                setEditingTodo(null);
                setDefaultParentId(null);
                setTaskModalListId(activeList.id);
                setTaskModalOpen(true);
              }}
              aria-label="New task"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>Task</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
        {/* Desktop Top Bar */}
        <header className="hidden lg:flex items-center justify-between gap-8 border-b border-slate-200 bg-white px-8 py-4">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900 truncate">
              {viewSection === 'overview'
                ? 'Active Tasks Overview'
                : viewSection === 'admin'
                  ? 'Administration'
                  : activeList
                    ? activeList.title
                    : 'Workspace'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isOnline && sessionAuthenticated && (
              <button
                type="button"
                onClick={refreshWorkspace}
                disabled={refreshing}
                aria-label="Refresh changes from other users"
                className="min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            )}
            <PWAInstallButton />
            {viewSection === 'overview' && activeList && canEditActiveList && (
              <button
                type="button"
                onClick={() => {
                  setEditingTodo(null);
                  setDefaultParentId(null);
                  setTaskModalListId(activeList.id);
                  setTaskModalOpen(true);
                }}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>New Task</span>
              </button>
            )}
            {viewSection === 'tasks' && activeList && (
              <>
                {activeList.myPermission === 'owner' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingList(activeList);
                      setListModalOpen(true);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Settings className="h-4 w-4" />
                    <span>List &amp; Sharing</span>
                  </button>
                )}
                {canEditActiveList && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTodo(null);
                      setDefaultParentId(null);
                      setTaskModalListId(activeList.id);
                      setTaskModalOpen(true);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" />
                    <span>New Task</span>
                  </button>
                )}
              </>
            )}
          </div>
        </header>

        {/* Connectivity / Sync Banner */}
        {(!isOnline || offlineModeActive || pendingOps.length > 0 || workspaceError) && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                {!isOnline
                  ? `Offline mode active${pendingOps.length > 0 ? ` · ${pendingOps.length} queued change(s)` : ''}`
                  : offlineModeActive && !sessionAuthenticated
                    ? 'Viewing cached offline workspace. Sign in to sync changes with MySQL.'
                    : workspaceError || `${pendingOps.length} offline change(s) ready to sync.`}
              </span>
            </div>

            {isOnline && !sessionAuthenticated && offlineModeActive && (
              <button
                type="button"
                onClick={() => setCurrentUser(null)}
                className="rounded-lg bg-amber-700 px-3 py-1 font-semibold text-white hover:bg-amber-800"
              >
                Sign In to Sync
              </button>
            )}

            {isOnline && sessionAuthenticated && pendingOps.length > 0 && (
              <button
                type="button"
                disabled={syncing}
                onClick={flushOfflineQueue}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1 font-semibold text-white hover:bg-amber-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
              </button>
            )}
          </div>
        )}

        <main className="flex-1 p-2.5 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {viewSection === 'overview' ? (
            <OverviewPage
              lists={lists}
              todos={todos}
              currentUserId={currentUser.id}
              isRefreshing={refreshing}
              canRefresh={isOnline && sessionAuthenticated}
              onRefresh={refreshWorkspace}
              onOpenList={(listId) => {
                setSelectedListId(listId);
                setViewSection('tasks');
              }}
              onCreateList={() => {
                setEditingList(null);
                setListModalOpen(true);
              }}
              onToggleComplete={handleToggleComplete}
              onAddSubTodo={(parent) => {
                setEditingTodo(null);
                setDefaultParentId(parent.id);
                setTaskModalListId(parent.listId);
                setTaskModalOpen(true);
              }}
              onEditTodo={(item) => {
                setEditingTodo(item);
                setDefaultParentId(item.parentId);
                setTaskModalListId(item.listId);
                setTaskModalOpen(true);
              }}
              onRequestDeleteTodo={(item) => setDeleteTodoTarget(item)}
              onViewCompletionLog={(item) => setLogTargetTodo(item)}
            />
          ) : viewSection === 'admin' && currentUser.role === 'admin' ? (
            <AdminConsole currentUser={currentUser} apiFetch={apiFetch} isOnline={isOnline} />
          ) : viewSection === 'lists' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">Task Lists</h2>
                <button
                  type="button"
                  onClick={() => {
                    setEditingList(null);
                    setListModalOpen(true);
                  }}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-4 w-4" />
                  <span>New List</span>
                </button>
              </div>
              <div className="space-y-2.5">
                {lists.map((list) => {
                  const total = todos.filter((t) => t.listId === list.id).length;
                  const done = todos.filter((t) => t.listId === list.id && t.completed).length;
                  const isOwned = list.myPermission === 'owner';
                  return (
                    <div
                      key={list.id}
                      className={`flex items-center justify-between gap-3 rounded-2xl border p-4 ${
                        isOwned
                          ? 'border-slate-200 bg-white'
                          : 'border-amber-200 border-l-4 border-l-amber-400 bg-amber-50/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedListId(list.id);
                          setViewSection('tasks');
                        }}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: list.color }} />
                          <p className="truncate text-sm font-bold text-slate-900">{list.title}</p>
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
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
                            <span className="font-mono tabular-nums">{done}/{total}</span> tasks
                          </span>
                        </p>
                      </button>
                      {isOwned && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingList(list);
                            setListModalOpen(true);
                          }}
                          aria-label={`Settings for ${list.title}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
                        >
                          <Settings className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : viewSection === 'account' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <h2 className="text-lg font-bold text-slate-900">{currentUser.name}</h2>
                <p className="text-sm text-slate-500">
                  {currentUser.email} · {currentUser.role === 'admin' ? 'Administrator' : 'Regular User'}
                </p>
                <div className="mt-5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setGroupsModalOpen(true)}
                    className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <span>User Groups ({groups.length})</span>
                    <Users className="h-4 w-4 text-blue-600" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarModalOpen(true)}
                    className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <span>Personal iCal Feed</span>
                    <Calendar className="h-4 w-4 text-blue-600" />
                  </button>
                  {currentUser.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => setViewSection('admin')}
                      className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <span>Admin Console</span>
                      <Shield className="h-4 w-4 text-slate-700" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100"
                  >
                    <span>Sign Out</span>
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ) : !activeList ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <FolderKanban className="mx-auto h-10 w-10 text-slate-400" />
              <h2 className="mt-3 text-lg font-bold text-slate-900">Create your first task list</h2>
              <p className="mt-1 text-sm text-slate-500">
                Organize tasks into hierarchical trees, share lists with teammates, and track duration rollups.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingList(null);
                  setListModalOpen(true);
                }}
                className="mt-5 min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
                <span>Create Task List</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3 sm:space-y-5">
              {/* List Header & Summary Strip */}
              <div
                className={`rounded-xl sm:rounded-2xl border p-3 sm:p-5 ${
                  activeList.myPermission === 'owner'
                    ? 'border-slate-200 bg-white'
                    : 'border-amber-200 border-l-4 border-l-amber-400 bg-amber-50/40'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: activeList.color }} />
                      <h2 className="text-lg font-bold text-slate-900 truncate">{activeList.title}</h2>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                      {activeList.myPermission === 'owner' ? (
                        <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                          <User className="h-3.5 w-3.5 text-slate-400" />
                          <span>
                            {activeList.shareMode === 'private'
                              ? 'Owned by you · Private'
                              : activeList.shareMode === 'all_users'
                                ? `Owned by you · Shared with all users (${activeList.allUsersPermission})`
                                : `Owned by you · Shared with ${activeList.shares?.length || 0} user(s)${
                                    (activeList.groupShares?.length || 0) > 0
                                      ? `, ${activeList.groupShares!.length} group(s)`
                                      : ''
                                  }`}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                          <Users className="h-3.5 w-3.5 text-amber-600" />
                          <span>
                            Shared by {activeList.ownerName} · Your access: {activeList.myPermission}
                          </span>
                        </span>
                      )}
                      {activeList.description && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeList.description}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {listSummary.percentComplete}%
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {listSummary.completedTasks}/{listSummary.totalTasks} done
                        {listSummary.explicitDuration ? ` · ${listSummary.explicitDuration}` : ''}
                      </p>
                    </div>
                    {activeList.myPermission === 'owner' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingList(activeList);
                          setListModalOpen(true);
                        }}
                        aria-label="List settings"
                        className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600"
                      >
                        <Settings className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Search & Segmented Status Filter */}
                <div className="mt-2.5 pt-2.5 sm:mt-4 sm:pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 sm:h-4 sm:w-4 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter tasks or completer..."
                      className="w-full min-h-[36px] sm:min-h-[40px] rounded-lg sm:rounded-xl border border-slate-200 bg-slate-50 pl-8 sm:pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'active', label: 'Active' },
                        { id: 'completed', label: 'Completed' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          filter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Task Tree */}
              {visibleTree.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
                  <CheckCircle2 className="mx-auto h-9 w-9 text-slate-300" />
                  <p className="mt-3 text-sm font-semibold text-slate-900">
                    {activeListTodos.length === 0 ? 'No tasks in this list yet' : 'No matching tasks'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {activeListTodos.length === 0
                      ? 'Add a root task with optional start date, time, and duration, then nest sub-tasks underneath.'
                      : 'Try clearing your search or status filter.'}
                  </p>
                  {canEditActiveList && activeListTodos.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTodo(null);
                        setDefaultParentId(null);
                        setTaskModalListId(activeList.id);
                        setTaskModalOpen(true);
                      }}
                      className="mt-4 min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add First Task</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5 sm:space-y-2.5">
                  {visibleTree.map((node) => (
                    <TodoTreeItem
                      key={node.id}
                      node={node}
                      depth={0}
                      canEdit={canEditActiveList}
                      onToggleComplete={handleToggleComplete}
                      onAddSubTodo={(parent) => {
                        setEditingTodo(null);
                        setDefaultParentId(parent.id);
                        setTaskModalListId(parent.listId);
                        setTaskModalOpen(true);
                      }}
                      onEdit={(item) => {
                        setEditingTodo(item);
                        setDefaultParentId(item.parentId);
                        setTaskModalListId(item.listId);
                        setTaskModalOpen(true);
                      }}
                      onRequestDelete={(item) => setDeleteTodoTarget(item)}
                      onViewCompletionLog={(item) => setLogTargetTodo(item)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            type="button"
            onClick={() => setViewSection('overview')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              viewSection === 'overview' ? 'text-blue-600' : 'text-slate-500'
            }`}
          >
            <LayoutDashboard className="h-5 w-5" />
            <span className="mt-1 text-[10px] font-semibold">Overview</span>
          </button>

          <button
            type="button"
            onClick={() => setViewSection('tasks')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              viewSection === 'tasks' ? 'text-blue-600' : 'text-slate-500'
            }`}
          >
            <ListTodo className="h-5 w-5" />
            <span className="mt-1 text-[10px] font-semibold">Tasks</span>
          </button>

          <button
            type="button"
            onClick={() => setViewSection('lists')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              viewSection === 'lists' ? 'text-blue-600' : 'text-slate-500'
            }`}
          >
            <FolderKanban className="h-5 w-5" />
            <span className="mt-1 text-[10px] font-semibold">Lists</span>
          </button>

          <button
            type="button"
            onClick={() => setCalendarModalOpen(true)}
            className="flex flex-col items-center justify-center min-h-[44px] text-slate-500"
          >
            <Calendar className="h-5 w-5" />
            <span className="mt-1 text-[10px] font-semibold">iCal</span>
          </button>

          <button
            type="button"
            onClick={() => setViewSection('account')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              viewSection === 'account' || viewSection === 'admin' ? 'text-blue-600' : 'text-slate-500'
            }`}
          >
            <Users className="h-5 w-5" />
            <span className="mt-1 text-[10px] font-semibold">Account</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      <TaskModal
        open={taskModalOpen}
        editingTodo={editingTodo}
        defaultParentId={defaultParentId}
        treeNodes={modalTreeNodes}
        onClose={() => setTaskModalOpen(false)}
        onSave={handleSaveTask}
      />

      <ListModal
        open={listModalOpen}
        editingList={editingList}
        currentUserId={currentUser.id}
        directory={directory}
        groups={groups}
        isOnline={isOnline && sessionAuthenticated}
        onClose={() => setListModalOpen(false)}
        onOpenGroupsModal={() => setGroupsModalOpen(true)}
        onSave={handleSaveList}
        onRequestDeleteList={(list) => setDeleteListTarget(list)}
        onRequestRemoveCollaborator={handleRequestRemoveCollaborator}
        onRequestRemoveGroupShare={handleRequestRemoveGroupShare}
      />

      <GroupsModal
        open={groupsModalOpen}
        groups={groups}
        directory={directory}
        currentUserId={currentUser.id}
        isAdmin={currentUser.role === 'admin'}
        isOnline={isOnline && sessionAuthenticated}
        onClose={() => setGroupsModalOpen(false)}
        onSaveGroup={handleSaveGroup}
        onRequestDeleteGroup={(group) => setDeleteGroupTarget(group)}
      />

      <CalendarModal
        open={calendarModalOpen}
        user={currentUser}
        scheduledCount={scheduledCount}
        isOnline={isOnline && sessionAuthenticated}
        onClose={() => setCalendarModalOpen(false)}
        onRotateToken={handleRotateIcalToken}
      />

      <CompletionLogModal
        open={Boolean(logTargetTodo)}
        todo={logTargetTodo}
        allTodos={todos}
        isOnline={isOnline && sessionAuthenticated}
        apiFetch={apiFetch}
        onClose={() => setLogTargetTodo(null)}
      />

      {/* Deletion Confirmation Dialogs */}
      <ConfirmDeleteDialog
        open={Boolean(deleteTodoTarget)}
        title="Delete Task"
        description={
          deleteTodoTarget
            ? deleteTodoTarget.descendantCount > 0
              ? `Delete "${deleteTodoTarget.title}" and its ${deleteTodoTarget.descendantCount} sub-task(s)? This removes them permanently from the database.`
              : `Delete "${deleteTodoTarget.title}" permanently from the database?`
            : ''
        }
        confirmLabel="Delete Task"
        busy={deleteBusy}
        onCancel={() => setDeleteTodoTarget(null)}
        onConfirm={handleConfirmDeleteTodo}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleteListTarget)}
        title="Delete Task List"
        description={
          deleteListTarget
            ? `Permanently delete "${deleteListTarget.title}" and all ${todos.filter((t) => t.listId === deleteListTarget.id).length} task(s) inside it?`
            : ''
        }
        confirmLabel="Delete List"
        busy={deleteBusy}
        onCancel={() => setDeleteListTarget(null)}
        onConfirm={handleConfirmDeleteList}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleteCollabTarget)}
        title="Remove Collaborator"
        description={
          deleteCollabTarget
            ? `Remove ${deleteCollabTarget.share.userName} (${deleteCollabTarget.share.userEmail}) from this shared list?`
            : ''
        }
        confirmLabel="Remove Access"
        busy={deleteBusy}
        onCancel={() => {
          collabResolveRef.current = null;
          setDeleteCollabTarget(null);
        }}
        onConfirm={handleConfirmRemoveCollaborator}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleteGroupShareTarget)}
        title="Remove Group Access"
        description={
          deleteGroupShareTarget
            ? `Remove group "${deleteGroupShareTarget.groupShare.groupName}" from this shared list?`
            : ''
        }
        confirmLabel="Remove Group"
        busy={deleteBusy}
        onCancel={() => {
          groupShareResolveRef.current = null;
          setDeleteGroupShareTarget(null);
        }}
        onConfirm={handleConfirmRemoveGroupShare}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleteGroupTarget)}
        title="Delete User Group"
        description={
          deleteGroupTarget
            ? `Permanently delete group "${deleteGroupTarget.name}"? Any task lists shared with this group will revoke group-based access.`
            : ''
        }
        confirmLabel="Delete Group"
        busy={deleteBusy}
        onCancel={() => setDeleteGroupTarget(null)}
        onConfirm={handleConfirmDeleteGroup}
      />
    </div>
  );
}
