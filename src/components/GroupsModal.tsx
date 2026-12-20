import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import type { UserGroup } from '../types/taskman.ts';

interface DirectoryUser {
  id: string;
  name: string;
  email: string;
}

interface GroupsModalProps {
  open: boolean;
  groups: UserGroup[];
  directory: DirectoryUser[];
  currentUserId: string;
  isAdmin: boolean;
  isOnline: boolean;
  onClose: () => void;
  onSaveGroup: (payload: {
    id?: string;
    name: string;
    description: string;
    memberIds: string[];
  }) => Promise<void>;
  onRequestDeleteGroup: (group: UserGroup) => void;
}

export const GroupsModal: React.FC<GroupsModalProps> = ({
  open,
  groups,
  directory,
  currentUserId,
  isAdmin,
  isOnline,
  onClose,
  onSaveGroup,
  onRequestDeleteGroup,
}) => {
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEditingGroupId(null);
    setFormOpen(false);
    setName('');
    setDescription('');
    setMemberIds([]);
    setMemberSearch('');
    setError(null);
  }, [open]);

  const filteredDirectory = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = directory.filter((u) => u.id !== currentUserId);
    if (!q) return list;
    return list.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [directory, memberSearch, currentUserId]);

  if (!open) return null;

  const startCreate = () => {
    setEditingGroupId(null);
    setName('');
    setDescription('');
    setMemberIds([]);
    setMemberSearch('');
    setError(null);
    setFormOpen(true);
  };

  const startEdit = (group: UserGroup) => {
    setEditingGroupId(group.id);
    setName(group.name);
    setDescription(group.description || '');
    setMemberIds(group.members.map((m) => m.id));
    setMemberSearch('');
    setError(null);
    setFormOpen(true);
  };

  const toggleMember = (userId: string) => {
    setMemberIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Group name is required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSaveGroup({
        id: editingGroupId || undefined,
        name: name.trim(),
        description: description.trim(),
        memberIds,
      });
      setFormOpen(false);
      setEditingGroupId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save group.');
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
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Users className="h-5 w-5 text-blue-600 shrink-0" />
            <h3 className="text-lg font-bold text-slate-900 truncate">User Groups</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-500">
          Create groups of teammates to quickly share task lists with everyone in the group at once.
        </p>

        {!isOnline && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
            Connect to the server to create or edit user groups.
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        {formOpen ? (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                {editingGroupId ? 'Edit Group' : 'Create Group'}
              </h4>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingGroupId(null);
                  setError(null);
                }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Cancel
              </button>
            </div>

            <div>
              <label htmlFor="group-name" className="block text-xs font-semibold text-slate-700">
                Group Name
              </label>
              <input
                id="group-name"
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Engineering Team"
                className="mt-1.5 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="group-desc" className="block text-xs font-semibold text-slate-700">
                Description (optional)
              </label>
              <input
                id="group-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Core backend and frontend engineers"
                className="mt-1.5 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Members
                  <span className="ml-1.5 font-mono font-normal text-slate-500 tabular-nums">
                    ({memberIds.length} selected)
                  </span>
                </span>
              </div>

              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search teammates..."
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {filteredDirectory.length === 0 ? (
                  <p className="px-3.5 py-4 text-center text-xs text-slate-500">
                    {directory.length <= 1
                      ? 'No other active users are available yet.'
                      : 'No matching users found.'}
                  </p>
                ) : (
                  filteredDirectory.map((u) => {
                    const checked = memberIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className="flex items-center gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMember(u.id)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900">{u.name}</p>
                          <p className="truncate text-xs text-slate-500">{u.email}</p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingGroupId(null);
                }}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !isOnline}
                className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy ? 'Saving...' : editingGroupId ? 'Save Group' : 'Create Group'}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!isOnline}
                onClick={startCreate}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
                <span>New Group</span>
              </button>
            </div>

            {groups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center">
                <Users className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700">No groups yet</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Create a group to share lists with multiple teammates at once.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {groups.map((group) => {
                  const canManage = group.ownerId === currentUserId || isAdmin;
                  return (
                    <div key={group.id} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <p className="truncate text-sm font-bold text-slate-900">{group.name}</p>
                          <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                            {group.members.length} member{group.members.length === 1 ? '' : 's'}
                          </span>
                        </div>
                        {group.description && (
                          <p className="mt-0.5 text-xs text-slate-500">{group.description}</p>
                        )}
                        <p className="mt-1 text-xs text-slate-500">
                          {group.ownerId === currentUserId ? 'Owned by you' : `Owned by ${group.ownerName}`}
                          {group.members.length > 0 && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>
                                {group.members
                                  .slice(0, 4)
                                  .map((m) => m.name)
                                  .join(', ')}
                                {group.members.length > 4 ? ` +${group.members.length - 4} more` : ''}
                              </span>
                            </>
                          )}
                        </p>
                      </div>

                      {canManage && isOnline && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(group)}
                            aria-label={`Edit ${group.name}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteGroup(group)}
                            aria-label={`Delete ${group.name}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-end border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
