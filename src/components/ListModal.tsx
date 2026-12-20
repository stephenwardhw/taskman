import React, { useEffect, useState } from 'react';
import { Trash2, UserPlus, Users, X } from 'lucide-react';
import type {
  ShareMode,
  SharePermission,
  TaskList,
  TaskListGroupShare,
  TaskListShare,
  UserGroup,
} from '../types/taskman.ts';

interface DirectoryUser {
  id: string;
  name: string;
  email: string;
}

interface ListModalProps {
  open: boolean;
  editingList: TaskList | null;
  currentUserId: string;
  directory: DirectoryUser[];
  groups: UserGroup[];
  isOnline: boolean;
  onClose: () => void;
  onOpenGroupsModal: () => void;
  onSave: (payload: {
    title: string;
    description: string;
    color: string;
    shareMode: ShareMode;
    allUsersPermission: SharePermission;
    shares: Array<{ userId: string; permission: SharePermission }>;
    groupShares: Array<{ groupId: string; permission: SharePermission }>;
  }) => Promise<void>;
  onRequestDeleteList: (list: TaskList) => void;
  onRequestRemoveCollaborator: (listId: string, share: TaskListShare) => Promise<void>;
  onRequestRemoveGroupShare: (listId: string, groupShare: TaskListGroupShare) => Promise<void>;
}

const COLORS = ['#2563EB', '#0F766E', '#D97706', '#DC2626', '#4F46E5', '#334155'];

export const ListModal: React.FC<ListModalProps> = ({
  open,
  editingList,
  currentUserId,
  directory,
  groups,
  isOnline,
  onClose,
  onOpenGroupsModal,
  onSave,
  onRequestDeleteList,
  onRequestRemoveCollaborator,
  onRequestRemoveGroupShare,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#2563EB');
  const [shareMode, setShareMode] = useState<ShareMode>('private');
  const [allUsersPermission, setAllUsersPermission] = useState<SharePermission>('viewer');
  const [shares, setShares] = useState<Array<{ userId: string; userName: string; userEmail: string; permission: SharePermission }>>([]);
  const [groupShares, setGroupShares] = useState<Array<{ groupId: string; groupName: string; memberCount: number; permission: SharePermission }>>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedPerm, setSelectedPerm] = useState<SharePermission>('editor');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedGroupPerm, setSelectedGroupPerm] = useState<SharePermission>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingList) {
      setTitle(editingList.title);
      setDescription(editingList.description || '');
      setColor(editingList.color || '#2563EB');
      setShareMode(editingList.shareMode);
      setAllUsersPermission(editingList.allUsersPermission);
      setShares(
        (editingList.shares || []).map((s) => ({
          userId: s.userId,
          userName: s.userName,
          userEmail: s.userEmail,
          permission: s.permission,
        }))
      );
      setGroupShares(
        (editingList.groupShares || []).map((gs) => ({
          groupId: gs.groupId,
          groupName: gs.groupName,
          memberCount: gs.memberCount,
          permission: gs.permission,
        }))
      );
    } else {
      setTitle('');
      setDescription('');
      setColor('#2563EB');
      setShareMode('private');
      setAllUsersPermission('viewer');
      setShares([]);
      setGroupShares([]);
    }
    setSelectedUserId('');
    setSelectedGroupId('');
  }, [open, editingList]);

  if (!open) return null;

  const availableUsers = directory.filter(
    (u) => u.id !== currentUserId && !shares.some((s) => s.userId === u.id)
  );
  const availableGroups = groups.filter(
    (g) => !groupShares.some((gs) => gs.groupId === g.id)
  );

  const handleAddCollaborator = () => {
    if (!selectedUserId) return;
    const target = directory.find((u) => u.id === selectedUserId);
    if (!target) return;
    setShares((prev) => [
      ...prev,
      { userId: target.id, userName: target.name, userEmail: target.email, permission: selectedPerm },
    ]);
    setSelectedUserId('');
  };

  const handleAddGroup = () => {
    if (!selectedGroupId) return;
    const target = groups.find((g) => g.id === selectedGroupId);
    if (!target) return;
    setGroupShares((prev) => [
      ...prev,
      {
        groupId: target.id,
        groupName: target.name,
        memberCount: target.members.length,
        permission: selectedGroupPerm,
      },
    ]);
    setSelectedGroupId('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('List title is required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave({
        title: title.trim(),
        description: description.trim(),
        color,
        shareMode,
        allUsersPermission,
        shares: shares.map((s) => ({ userId: s.userId, permission: s.permission })),
        groupShares: groupShares.map((gs) => ({ groupId: gs.groupId, permission: gs.permission })),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save list.');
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
            {editingList ? 'Task List Settings & Sharing' : 'New Task List'}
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
            <label htmlFor="list-title" className="block text-xs font-semibold text-slate-700">
              List Title
            </label>
            <input
              id="list-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Q1 Infrastructure Upgrade"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="list-desc" className="block text-xs font-semibold text-slate-700">
              Description (optional)
            </label>
            <input
              id="list-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief goal or context for collaborators"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700">Accent Color</span>
            <div className="mt-2 flex items-center gap-2.5">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                  className={`h-8 w-8 rounded-full border-2 transition-transform ${
                    color === c ? 'border-slate-900 scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <span className="block text-xs font-semibold text-slate-700">Sharing Visibility</span>
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  { id: 'private', label: 'Private' },
                  { id: 'shared_users', label: 'Users & Groups' },
                  { id: 'all_users', label: 'All Users' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setShareMode(opt.id)}
                  className={`min-h-[40px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    shareMode === opt.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {shareMode === 'all_users' && (
            <div>
              <label htmlFor="all-users-perm" className="block text-xs font-semibold text-slate-700">
                Access Level for All Users
              </label>
              <select
                id="all-users-perm"
                value={allUsersPermission}
                onChange={(e) => setAllUsersPermission(e.target.value as SharePermission)}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="viewer">Viewer (read-only)</option>
                <option value="editor">Editor (add, edit, complete tasks)</option>
              </select>
            </div>
          )}

          {shareMode === 'shared_users' && (
            <div className="space-y-4">
              {!isOnline && (
                <p className="text-xs text-amber-700">Connect to the server to update collaborator and group shares.</p>
              )}

              {/* Individual Users */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-700">Individual users</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    aria-label="Choose user to share with"
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    disabled={!isOnline}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="">Select a user...</option>
                    {availableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Permission level"
                    value={selectedPerm}
                    onChange={(e) => setSelectedPerm(e.target.value as SharePermission)}
                    disabled={!isOnline}
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button
                    type="button"
                    disabled={!selectedUserId || !isOnline}
                    onClick={handleAddCollaborator}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>Add</span>
                  </button>
                </div>

                {shares.length > 0 && (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {shares.map((s) => (
                      <div key={s.userId} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{s.userName}</p>
                          <p className="truncate text-xs text-slate-500">
                            {s.userEmail} · {s.permission === 'editor' ? 'Editor' : 'Viewer'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const existingShare = editingList?.shares?.find((es) => es.userId === s.userId);
                            if (editingList && existingShare) {
                              onRequestRemoveCollaborator(editingList.id, existingShare).then(() => {
                                setShares((prev) => prev.filter((x) => x.userId !== s.userId));
                              });
                            } else {
                              setShares((prev) => prev.filter((x) => x.userId !== s.userId));
                            }
                          }}
                          aria-label={`Remove ${s.userName}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* User Groups */}
              <div className="space-y-2.5 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    <span>User groups</span>
                  </p>
                  <button
                    type="button"
                    onClick={onOpenGroupsModal}
                    className="text-xs font-semibold text-blue-600 hover:text-blue-700"
                  >
                    Manage groups
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    aria-label="Choose group to share with"
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    disabled={!isOnline || availableGroups.length === 0}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">
                      {availableGroups.length === 0
                        ? groups.length === 0
                          ? 'No groups created yet'
                          : 'All groups added'
                        : 'Select a group...'}
                    </option>
                    {availableGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.members.length} member{g.members.length === 1 ? '' : 's'})
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Group permission level"
                    value={selectedGroupPerm}
                    onChange={(e) => setSelectedGroupPerm(e.target.value as SharePermission)}
                    disabled={!isOnline}
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button
                    type="button"
                    disabled={!selectedGroupId || !isOnline}
                    onClick={handleAddGroup}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Users className="h-4 w-4" />
                    <span>Add</span>
                  </button>
                </div>

                {groupShares.length > 0 && (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {groupShares.map((gs) => (
                      <div key={gs.groupId} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{gs.groupName}</p>
                          <p className="truncate text-xs text-slate-500">
                            <span className="font-mono tabular-nums">{gs.memberCount}</span> member
                            {gs.memberCount === 1 ? '' : 's'} · {gs.permission === 'editor' ? 'Editor' : 'Viewer'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const existingGroupShare = editingList?.groupShares?.find(
                              (egs) => egs.groupId === gs.groupId
                            );
                            if (editingList && existingGroupShare) {
                              onRequestRemoveGroupShare(editingList.id, existingGroupShare).then(() => {
                                setGroupShares((prev) => prev.filter((x) => x.groupId !== gs.groupId));
                              });
                            } else {
                              setGroupShares((prev) => prev.filter((x) => x.groupId !== gs.groupId));
                            }
                          }}
                          aria-label={`Remove group ${gs.groupName}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="pt-3 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-slate-100">
            {editingList ? (
              <button
                type="button"
                onClick={() => onRequestDeleteList(editingList)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete List</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-2.5">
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
                {busy ? 'Saving...' : editingList ? 'Save List' : 'Create List'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
