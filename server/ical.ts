import type { TaskList, TaskPriority, TodoItem, TodoTreeNode, UserPublic } from '../src/types/taskman.ts';
import {
  computeNextRepeatDate,
  formatRepeatSummary,
  normalizeRepeatInterval,
  parseYearScheduleEntries,
} from '../src/utils/recurrence.ts';
import { buildTodoTree, getPriorityMeta, normalizePriority } from '../src/utils/taskTree.ts';

function priorityToIcs(priority: TaskPriority | undefined): number {
  const norm = normalizePriority(priority);
  if (norm === 'urgent') return 1;
  if (norm === 'high') return 3;
  if (norm === 'low') return 9;
  return 5;
}

function buildIcsRecurrenceLines(todo: TodoItem, timeSuffix: string | null): string[] {
  if (!todo.startDate || todo.repeatFrequency === 'none' || todo.repeatSpawned) {
    return [];
  }

  let remainingCount: number | null = null;
  if (todo.repeatEndCount !== null) {
    remainingCount = todo.repeatEndCount - todo.repeatOccurrence + 1;
    if (remainingCount <= 1 && todo.completed) {
      return [];
    }
    remainingCount = Math.max(1, remainingCount);
  }

  const interval = normalizeRepeatInterval(todo.repeatInterval);

  if (todo.repeatFrequency === 'yearly') {
    const entries = parseYearScheduleEntries(
      todo.repeatYearDates || [],
      todo.repeatYearMonth,
      todo.repeatYearDay
    );

    if (entries.length === 1) {
      const entry = entries[0];
      const parts = ['FREQ=YEARLY'];
      if (interval > 1) parts.push(`INTERVAL=${interval}`);
      parts.push(`BYMONTH=${entry.month}`);
      if (entry.kind === 'weekday') {
        parts.push(`BYDAY=${entry.ordinal}${entry.weekday}`);
      } else {
        parts.push(`BYMONTHDAY=${entry.day}`);
      }
      if (remainingCount !== null) {
        parts.push(`COUNT=${remainingCount}`);
      }
      return [`RRULE:${parts.join(';')}`];
    }

    if (entries.length > 1) {
      const allDates = entries.every((e) => e.kind === 'date');
      const allWeekdays = entries.every((e) => e.kind === 'weekday');

      if (allDates) {
        const dateEntries = entries as Array<Extract<(typeof entries)[number], { kind: 'date' }>>;
        const uniqueMonths = Array.from(new Set(dateEntries.map((p) => p.month))).sort((a, b) => a - b);
        const uniqueDays = Array.from(new Set(dateEntries.map((p) => p.day))).sort((a, b) => a - b);
        if (uniqueMonths.length === 1 || uniqueDays.length === 1) {
          const parts = ['FREQ=YEARLY'];
          if (interval > 1) parts.push(`INTERVAL=${interval}`);
          parts.push(`BYMONTH=${uniqueMonths.join(',')}`);
          parts.push(`BYMONTHDAY=${uniqueDays.join(',')}`);
          if (remainingCount !== null) {
            parts.push(`COUNT=${remainingCount}`);
          }
          return [`RRULE:${parts.join(';')}`];
        }
      } else if (allWeekdays) {
        const wdEntries = entries as Array<Extract<(typeof entries)[number], { kind: 'weekday' }>>;
        const uniqueMonths = Array.from(new Set(wdEntries.map((p) => p.month))).sort((a, b) => a - b);
        const uniqueByDays = Array.from(new Set(wdEntries.map((p) => `${p.ordinal}${p.weekday}`)));
        if (uniqueMonths.length === 1 || uniqueByDays.length === 1) {
          const parts = ['FREQ=YEARLY'];
          if (interval > 1) parts.push(`INTERVAL=${interval}`);
          parts.push(`BYMONTH=${uniqueMonths.join(',')}`);
          parts.push(`BYDAY=${uniqueByDays.join(',')}`);
          if (remainingCount !== null) {
            parts.push(`COUNT=${remainingCount}`);
          }
          return [`RRULE:${parts.join(';')}`];
        }
      }

      // Mixed fixed dates + ordinal weekdays or multi-month/multi-day Cartesian combinations:
      // emit exact RDATE occurrences so external calendars display the exact schedule.
      const maxFuture = remainingCount !== null ? Math.min(25, remainingCount - 1) : 25;
      if (maxFuture <= 0) return [];
      const rdates: string[] = [];
      let cursor = todo.startDate;
      for (let i = 0; i < maxFuture; i++) {
        const nextYmd = computeNextRepeatDate({ ...todo, startDate: cursor });
        if (!nextYmd || nextYmd <= cursor) break;
        const compact = nextYmd.replace(/-/g, '');
        rdates.push(timeSuffix ? `${compact}T${timeSuffix}` : compact);
        cursor = nextYmd;
      }
      if (rdates.length === 0) return [];
      return [
        timeSuffix
          ? `RDATE:${rdates.join(',')}`
          : `RDATE;VALUE=DATE:${rdates.join(',')}`,
      ];
    }
  }

  const parts: string[] = [`FREQ=${todo.repeatFrequency.toUpperCase()}`];
  if (interval > 1) {
    parts.push(`INTERVAL=${interval}`);
  }
  if (todo.repeatFrequency === 'weekly' && todo.repeatWeekdays.length > 0) {
    parts.push(`BYDAY=${todo.repeatWeekdays.join(',')}`);
  } else if (todo.repeatFrequency === 'monthly' && todo.repeatMonthDays.length > 0) {
    parts.push(`BYMONTHDAY=${todo.repeatMonthDays.join(',')}`);
  }

  if (remainingCount !== null) {
    parts.push(`COUNT=${remainingCount}`);
  }
  return [`RRULE:${parts.join(';')}`];
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  const maxBytes = 74;
  if (Buffer.byteLength(line, 'utf8') <= maxBytes) return line;
  const parts: string[] = [];
  let current = '';
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, 'utf8') > maxBytes) {
      parts.push(current);
      current = ' ' + ch;
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts.join('\r\n');
}

function formatDateCompact(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

function addDaysToDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

function formatLocalDateTime(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  const ss = String(dt.getSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}`;
}

function formatUtcStamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return '20260101T000000Z';
  }
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function computeSequence(iso: string): number {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return 0;
  const epoch2026 = Date.UTC(2026, 0, 1);
  return Math.max(0, Math.floor((ms - epoch2026) / 1000));
}

function flattenTreeNodes(nodes: TodoTreeNode[], out: Map<string, TodoTreeNode>): void {
  for (const node of nodes) {
    out.set(node.id, node);
    if (node.children.length > 0) {
      flattenTreeNodes(node.children, out);
    }
  }
}

export function buildUserIcsFeed(
  user: UserPublic,
  lists: TaskList[],
  todos: TodoItem[]
): string {
  const listById = new Map(lists.map((l) => [l.id, l]));
  const todoById = new Map(todos.map((t) => [t.id, t]));
  const treeNodeById = new Map<string, TodoTreeNode>();
  flattenTreeNodes(buildTodoTree(todos), treeNodeById);

  const buildPath = (todo: TodoItem): string => {
    const names: string[] = [];
    let cur: TodoItem | undefined = todo;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      names.unshift(cur.title);
      cur = cur.parentId ? todoById.get(cur.parentId) : undefined;
    }
    return names.join(' > ');
  };

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//taskman//Task Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`taskman - ${user.name}`)}`,
  ];

  for (const todo of todos) {
    if ((!todo.startDate && !todo.dueDate) || todo.completed) continue;
    const effectiveStartDate = todo.startDate || todo.dueDate!;
    const effectiveStartTime = todo.startDate ? todo.startTime : todo.dueTime;
    const list = listById.get(todo.listId);
    const listTitle = list ? list.title : 'Tasks';
    const treeNode = treeNodeById.get(todo.id);
    const percentComplete = todo.completed ? 100 : treeNode ? treeNode.percentComplete : 0;
    const updatedIso = todo.updatedAt || todo.createdAt;
    const stamp = formatUtcStamp(updatedIso);
    const sequence = computeSequence(updatedIso);
    const icsPriority = priorityToIcs(todo.priority);
    const priorityMeta = getPriorityMeta(todo.priority);

    let dtStartLine = '';
    let dtEndLine = '';
    let dueLine = '';
    let timeSuffix: string | null = null;

    if (effectiveStartTime) {
      const [y, m, d] = effectiveStartDate.split('-').map(Number);
      const [hh, mm] = effectiveStartTime.split(':').map(Number);
      const startDt = new Date(y, m - 1, d, hh || 0, mm || 0, 0);
      const hours =
        todo.durationValue && todo.durationValue > 0
          ? todo.durationUnit === 'days'
            ? todo.durationValue * 24
            : todo.durationValue
          : 1;
      const endDt = new Date(startDt.getTime() + hours * 3600 * 1000);
      const formattedStart = formatLocalDateTime(startDt);
      timeSuffix = formattedStart.slice(9);
      dtStartLine = `DTSTART:${formattedStart}`;
      dtEndLine = `DTEND:${formatLocalDateTime(endDt)}`;
      dueLine = `DUE:${formatLocalDateTime(endDt)}`;
    } else {
      const days =
        todo.durationValue && todo.durationValue > 0
          ? todo.durationUnit === 'days'
            ? Math.max(1, Math.ceil(todo.durationValue))
            : Math.max(1, Math.ceil(todo.durationValue / 24))
          : 1;
      dtStartLine = `DTSTART;VALUE=DATE:${formatDateCompact(effectiveStartDate)}`;
      dtEndLine = `DTEND;VALUE=DATE:${addDaysToDate(effectiveStartDate, days)}`;
      dueLine = `DUE;VALUE=DATE:${addDaysToDate(effectiveStartDate, days)}`;
    }

    if (todo.dueDate) {
      if (todo.dueTime) {
        const [dy, dm, dd] = todo.dueDate.split('-').map(Number);
        const [dhh, dmm] = todo.dueTime.split(':').map(Number);
        const dueDt = new Date(dy, dm - 1, dd, dhh || 0, dmm || 0, 0);
        dueLine = `DUE:${formatLocalDateTime(dueDt)}`;
      } else {
        dueLine = `DUE;VALUE=DATE:${formatDateCompact(todo.dueDate)}`;
      }
    }

    const recurrenceLines = todo.startDate ? buildIcsRecurrenceLines(todo, timeSuffix) : [];

    const descParts: string[] = [
      `List: ${listTitle}`,
      `Status: ${todo.completed ? 'Completed' : 'Active'}`,
      `Priority: ${priorityMeta.label}`,
    ];
    if (todo.dueDate) {
      descParts.push(`Deadline: ${todo.dueDate}${todo.dueTime ? ` ${todo.dueTime}` : ''}`);
    }
    const hierarchy = buildPath(todo);
    if (hierarchy && hierarchy !== todo.title) {
      descParts.push(`Path: ${hierarchy}`);
    }
    if (todo.durationValue) {
      descParts.push(`Duration: ${todo.durationValue} ${todo.durationUnit}`);
    }
    if (treeNode && treeNode.children.length > 0) {
      descParts.push(`Progress: ${percentComplete}%`);
    }
    const repeatSummary = formatRepeatSummary(todo);
    if (repeatSummary) {
      descParts.push(`Schedule: ${repeatSummary}`);
    }
    if (todo.completed && todo.completedByName) {
      descParts.push(`Completed by: ${todo.completedByName}`);
    }
    if (todo.completed && todo.completedAt) {
      descParts.push(`Completed at: ${todo.completedAt}`);
    }
    if (todo.notes) {
      descParts.push('', todo.notes);
    }
    const escapedDesc = escapeIcsText(descParts.join('\n'));
    const escapedCategory = escapeIcsText(listTitle);

    // 1. Calendar event representation (RFC 5545 VEVENT uses CONFIRMED / CANCELLED)
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${todo.id}@taskman.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`LAST-MODIFIED:${stamp}`);
    lines.push(`SEQUENCE:${sequence}`);
    lines.push(dtStartLine);
    lines.push(dtEndLine);
    for (const rLine of recurrenceLines) {
      lines.push(rLine);
    }
    lines.push(`SUMMARY:${escapeIcsText(`${todo.completed ? '[Done] ' : ''}${todo.title}`)}`);
    lines.push(`DESCRIPTION:${escapedDesc}`);
    lines.push(`CATEGORIES:${escapedCategory}`);
    lines.push(`PRIORITY:${icsPriority}`);
    lines.push(`STATUS:${todo.completed ? 'CANCELLED' : 'CONFIRMED'}`);
    lines.push(`TRANSP:${todo.completed ? 'TRANSPARENT' : 'OPAQUE'}`);
    lines.push('END:VEVENT');

    // 2. Native task representation (RFC 5545 VTODO uses NEEDS-ACTION / COMPLETED)
    lines.push('BEGIN:VTODO');
    lines.push(`UID:${todo.id}-todo@taskman.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`LAST-MODIFIED:${stamp}`);
    lines.push(`SEQUENCE:${sequence}`);
    lines.push(dtStartLine);
    lines.push(dueLine);
    for (const rLine of recurrenceLines) {
      lines.push(rLine);
    }
    lines.push(`SUMMARY:${escapeIcsText(todo.title)}`);
    lines.push(`DESCRIPTION:${escapedDesc}`);
    lines.push(`CATEGORIES:${escapedCategory}`);
    lines.push(`PRIORITY:${icsPriority}`);
    lines.push(`STATUS:${todo.completed ? 'COMPLETED' : 'NEEDS-ACTION'}`);
    lines.push(`PERCENT-COMPLETE:${percentComplete}`);
    if (todo.completed) {
      lines.push(`COMPLETED:${formatUtcStamp(todo.completedAt || updatedIso)}`);
    }
    lines.push('END:VTODO');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}
