export type UserRole = 'user' | 'admin';
export type ShareMode = 'private' | 'shared_users' | 'all_users';
export type SharePermission = 'viewer' | 'editor';
export type DurationUnit = 'hours' | 'days';
export type RepeatFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type WeekdayCode = 'SU' | 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  icalToken: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface UserGroupMember {
  id: string;
  name: string;
  email: string;
}

export interface UserGroup {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  ownerName: string;
  memberIds: string[];
  members: UserGroupMember[];
  createdAt: string;
  updatedAt: string;
}

export interface TaskListShare {
  id: string;
  listId: string;
  userId: string;
  userEmail: string;
  userName: string;
  permission: SharePermission;
}

export interface TaskListGroupShare {
  id: string;
  listId: string;
  groupId: string;
  groupName: string;
  memberCount: number;
  permission: SharePermission;
}

export interface TaskList {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  color: string;
  shareMode: ShareMode;
  allUsersPermission: SharePermission;
  createdAt: string;
  updatedAt: string;
  myPermission: 'owner' | SharePermission;
  shares?: TaskListShare[];
  groupShares?: TaskListGroupShare[];
}

export interface TodoItem {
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
  repeatOccurrence: number;
  repeatSpawned: boolean;
  repeatSeriesId?: string | null;
  completed: boolean;
  completedByUserId: string | null;
  completedByName: string | null;
  completedAt: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TodoCompletionLogEntry {
  id: string;
  listId: string;
  seriesId: string;
  todoId: string | null;
  taskTitle: string;
  occurrenceNumber: number;
  scheduledDate: string | null;
  completedByUserId: string | null;
  completedByName: string;
  completedAt: string;
}

export interface TodoTreeNode extends TodoItem {
  children: TodoTreeNode[];
  ownDurationHours: number;
  subtreeDurationHours: number;
  completedDurationHours: number;
  percentComplete: number;
  descendantCount: number;
}

export interface VpnStatus {
  allowed: boolean;
  enforced: boolean;
  clientIp: string;
  reason: string;
  configuredCidrs: string[];
  headerConfigured: boolean;
  trustedProxy?: string;
}

export interface SystemHealth {
  version: string;
  dbMode: 'mysql' | 'local-fallback';
  mysqlConfigured: boolean;
  smtpConfigured: boolean;
  vpn: VpnStatus;
}
