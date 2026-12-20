import type { RepeatFrequency, TodoItem, WeekdayCode } from '../types/taskman.ts';

export type OrdinalPosition = 1 | 2 | 3 | 4 | -1;

export const ORDINAL_OPTIONS: Array<{ value: OrdinalPosition; short: string; label: string }> = [
  { value: 1, short: '1st', label: 'First' },
  { value: 2, short: '2nd', label: 'Second' },
  { value: 3, short: '3rd', label: 'Third' },
  { value: 4, short: '4th', label: 'Fourth' },
  { value: -1, short: 'Last', label: 'Last' },
];

export const WEEKDAY_OPTIONS: Array<{ code: WeekdayCode; short: string; label: string; dayIndex: number }> = [
  { code: 'SU', short: 'Sun', label: 'Sunday', dayIndex: 0 },
  { code: 'MO', short: 'Mon', label: 'Monday', dayIndex: 1 },
  { code: 'TU', short: 'Tue', label: 'Tuesday', dayIndex: 2 },
  { code: 'WE', short: 'Wed', label: 'Wednesday', dayIndex: 3 },
  { code: 'TH', short: 'Thu', label: 'Thursday', dayIndex: 4 },
  { code: 'FR', short: 'Fri', label: 'Friday', dayIndex: 5 },
  { code: 'SA', short: 'Sat', label: 'Saturday', dayIndex: 6 },
];

export const MONTH_OPTIONS: Array<{ value: number; short: string; label: string }> = [
  { value: 1, short: 'Jan', label: 'January' },
  { value: 2, short: 'Feb', label: 'February' },
  { value: 3, short: 'Mar', label: 'March' },
  { value: 4, short: 'Apr', label: 'April' },
  { value: 5, short: 'May', label: 'May' },
  { value: 6, short: 'Jun', label: 'June' },
  { value: 7, short: 'Jul', label: 'July' },
  { value: 8, short: 'Aug', label: 'August' },
  { value: 9, short: 'Sep', label: 'September' },
  { value: 10, short: 'Oct', label: 'October' },
  { value: 11, short: 'Nov', label: 'November' },
  { value: 12, short: 'Dec', label: 'December' },
];

const WEEKDAY_ORDER: Record<WeekdayCode, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const VALID_WEEKDAYS = new Set<WeekdayCode>(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']);
const VALID_ORDINALS = new Set<number>([1, 2, 3, 4, -1]);

export type YearScheduleEntry =
  | { kind: 'date'; month: number; day: number; key: string }
  | { kind: 'weekday'; month: number; ordinal: OrdinalPosition; weekday: WeekdayCode; key: string };

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function daysInMonthUtc(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function resolveOrdinalWeekdayInMonth(
  year: number,
  month1Based: number,
  ordinal: OrdinalPosition,
  weekday: WeekdayCode
): number {
  const targetDow = WEEKDAY_ORDER[weekday];
  if (ordinal === -1) {
    const maxDay = daysInMonthUtc(year, month1Based);
    const lastDow = new Date(Date.UTC(year, month1Based - 1, maxDay)).getUTCDay();
    const offset = (lastDow - targetDow + 7) % 7;
    return maxDay - offset;
  }
  const firstDow = new Date(Date.UTC(year, month1Based - 1, 1)).getUTCDay();
  const offset = (targetDow - firstDow + 7) % 7;
  return 1 + offset + (ordinal - 1) * 7;
}

export function formatOrdinalWeekdayToken(
  month: number,
  ordinal: OrdinalPosition,
  weekday: WeekdayCode
): string {
  return `${pad2(month)}:${ordinal}:${weekday}`;
}

function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [year, month, day] = ymd.split('-').map(Number);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function formatYmdUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = pad2(dt.getUTCMonth() + 1);
  const d = pad2(dt.getUTCDate());
  return `${y}-${m}-${d}`;
}

export function todayYmdUtc(): string {
  return formatYmdUtc(new Date());
}

export function normalizeRepeatInterval(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) return 1;
  return Math.min(999, n);
}

export function computeNextDeadlineDate(
  prevStartDate: string | null,
  prevDueDate: string | null,
  nextStartDate: string | null
): string | null {
  if (!prevDueDate) return null;
  if (!prevStartDate || !nextStartDate) return prevDueDate;
  const s = parseYmd(prevStartDate);
  const d = parseYmd(prevDueDate);
  const n = parseYmd(nextStartDate);
  if (!s || !d || !n) return prevDueDate;
  const sMs = Date.UTC(s.year, s.month - 1, s.day);
  const dMs = Date.UTC(d.year, d.month - 1, d.day);
  const nMs = Date.UTC(n.year, n.month - 1, n.day);
  const diffMs = dMs - sMs;
  return formatYmdUtc(new Date(nMs + diffMs));
}

export function normalizeWeekdays(raw: unknown): WeekdayCode[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<WeekdayCode>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const code = item.trim().toUpperCase() as WeekdayCode;
      if (VALID_WEEKDAYS.has(code)) seen.add(code);
    }
  }
  return Array.from(seen).sort((a, b) => WEEKDAY_ORDER[a] - WEEKDAY_ORDER[b]);
}

export function normalizeMonthDays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  for (const item of raw) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 1 && n <= 31) {
      seen.add(n);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export function parseMonthDaysInput(raw: string): number[] {
  const parts = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return normalizeMonthDays(parts);
}

function parseSingleYearEntry(item: unknown): YearScheduleEntry | null {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const obj = item as { kind?: unknown; month?: unknown; day?: unknown; ordinal?: unknown; weekday?: unknown };
    const m = Number(obj.month);
    if (!Number.isInteger(m) || m < 1 || m > 12) return null;

    if (obj.kind === 'weekday' || (obj.ordinal !== undefined && obj.weekday !== undefined)) {
      const ord = Number(obj.ordinal);
      const wd = typeof obj.weekday === 'string' ? (obj.weekday.trim().toUpperCase() as WeekdayCode) : null;
      if (VALID_ORDINALS.has(ord) && wd && VALID_WEEKDAYS.has(wd)) {
        const ordinal = ord as OrdinalPosition;
        return {
          kind: 'weekday',
          month: m,
          ordinal,
          weekday: wd,
          key: formatOrdinalWeekdayToken(m, ordinal, wd),
        };
      }
      return null;
    }

    const d = Number(obj.day);
    if (Number.isInteger(d) && d >= 1) {
      const clamped = Math.min(d, daysInMonthUtc(2024, m));
      return { kind: 'date', month: m, day: clamped, key: `${pad2(m)}-${pad2(clamped)}` };
    }
    return null;
  }

  if (typeof item !== 'string') return null;
  const trimmed = item.trim();
  if (!trimmed) return null;

  // Match ordinal weekday token: MM:ORD:WD (e.g. 03:1:FR, 05:-1:MO)
  const ordTokenMatch = /^(\d{1,2}):(-1|[1-4]):([a-zA-Z]{2})$/.exec(trimmed);
  if (ordTokenMatch) {
    const m = Number(ordTokenMatch[1]);
    const ord = Number(ordTokenMatch[2]) as OrdinalPosition;
    const wd = ordTokenMatch[3].toUpperCase() as WeekdayCode;
    if (m >= 1 && m <= 12 && VALID_ORDINALS.has(ord) && VALID_WEEKDAYS.has(wd)) {
      return {
        kind: 'weekday',
        month: m,
        ordinal: ord,
        weekday: wd,
        key: formatOrdinalWeekdayToken(m, ord, wd),
      };
    }
    return null;
  }

  // Match YYYY-MM-DD
  const ymdMatch = /^\d{4}-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (ymdMatch) {
    const m = Number(ymdMatch[1]);
    const d = Number(ymdMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const clamped = Math.min(d, daysInMonthUtc(2024, m));
      return { kind: 'date', month: m, day: clamped, key: `${pad2(m)}-${pad2(clamped)}` };
    }
    return null;
  }

  // Match MM-DD or M/D
  const mdMatch = /^(\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (mdMatch) {
    const m = Number(mdMatch[1]);
    const d = Number(mdMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const clamped = Math.min(d, daysInMonthUtc(2024, m));
      return { kind: 'date', month: m, day: clamped, key: `${pad2(m)}-${pad2(clamped)}` };
    }
    return null;
  }

  // Match "Mar 15" or "March 15"
  const nameMatch = /^([a-zA-Z]+)\s+(\d{1,2})$/.exec(trimmed);
  if (nameMatch) {
    const token = nameMatch[1].toLowerCase();
    const mObj = MONTH_OPTIONS.find(
      (m) => m.short.toLowerCase() === token || m.label.toLowerCase() === token
    );
    const d = Number(nameMatch[2]);
    if (mObj && d >= 1 && d <= 31) {
      const clamped = Math.min(d, daysInMonthUtc(2024, mObj.value));
      return { kind: 'date', month: mObj.value, day: clamped, key: `${pad2(mObj.value)}-${pad2(clamped)}` };
    }
  }

  return null;
}

function compareYearEntries(a: YearScheduleEntry, b: YearScheduleEntry): number {
  if (a.month !== b.month) return a.month - b.month;
  const approxDay = (entry: YearScheduleEntry) =>
    entry.kind === 'date'
      ? entry.day
      : entry.ordinal === -1
        ? 28
        : (entry.ordinal - 1) * 7 + 4;
  const diff = approxDay(a) - approxDay(b);
  if (diff !== 0) return diff;
  return a.key.localeCompare(b.key);
}

export function normalizeYearDates(
  raw: unknown,
  fallbackMonth?: number | null,
  fallbackDay?: number | null
): string[] {
  const byKey = new Map<string, YearScheduleEntry>();
  const items = Array.isArray(raw) ? raw : [];
  for (const item of items) {
    const parsed = parseSingleYearEntry(item);
    if (parsed && !byKey.has(parsed.key)) {
      byKey.set(parsed.key, parsed);
    }
  }

  if (
    byKey.size === 0 &&
    fallbackMonth !== null &&
    fallbackMonth !== undefined &&
    fallbackDay !== null &&
    fallbackDay !== undefined
  ) {
    const m = Number(fallbackMonth);
    const d = Number(fallbackDay);
    if (Number.isInteger(m) && m >= 1 && m <= 12 && Number.isInteger(d) && d >= 1 && d <= 31) {
      const clamped = Math.min(d, daysInMonthUtc(2024, m));
      const key = `${pad2(m)}-${pad2(clamped)}`;
      byKey.set(key, { kind: 'date', month: m, day: clamped, key });
    }
  }

  return Array.from(byKey.values())
    .sort(compareYearEntries)
    .map((entry) => entry.key);
}

export function parseYearScheduleEntries(
  repeatYearDates: string[],
  fallbackMonth?: number | null,
  fallbackDay?: number | null
): YearScheduleEntry[] {
  const normalized = normalizeYearDates(repeatYearDates, fallbackMonth, fallbackDay);
  const out: YearScheduleEntry[] = [];
  for (const token of normalized) {
    const parsed = parseSingleYearEntry(token);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function parseYearDatePairs(
  repeatYearDates: string[],
  fallbackMonth?: number | null,
  fallbackDay?: number | null
): Array<{ month: number; day: number }> {
  return parseYearScheduleEntries(repeatYearDates, fallbackMonth, fallbackDay)
    .filter((entry): entry is Extract<YearScheduleEntry, { kind: 'date' }> => entry.kind === 'date')
    .map((entry) => ({ month: entry.month, day: entry.day }));
}

export function formatYearDateLabel(token: string): string {
  const parsed = parseSingleYearEntry(token);
  if (!parsed) return token;
  const mShort = MONTH_OPTIONS.find((m) => m.value === parsed.month)?.short || String(parsed.month);
  if (parsed.kind === 'weekday') {
    const ordShort = ORDINAL_OPTIONS.find((o) => o.value === parsed.ordinal)?.short || String(parsed.ordinal);
    const wdShort = WEEKDAY_OPTIONS.find((w) => w.code === parsed.weekday)?.short || parsed.weekday;
    return `${ordShort} ${wdShort} of ${mShort}`;
  }
  return `${mShort} ${parsed.day}`;
}

export interface RecurrenceRuleInput {
  repeatFrequency?: RepeatFrequency;
  repeatInterval?: number;
  repeatWeekdays?: WeekdayCode[];
  repeatMonthDays?: number[];
  repeatYearMonth?: number | null;
  repeatYearDay?: number | null;
  repeatYearDates?: string[];
  repeatEndCount?: number | null;
}

export function normalizeRecurrenceRule(input: RecurrenceRuleInput): {
  repeatFrequency: RepeatFrequency;
  repeatInterval: number;
  repeatWeekdays: WeekdayCode[];
  repeatMonthDays: number[];
  repeatYearMonth: number | null;
  repeatYearDay: number | null;
  repeatYearDates: string[];
  repeatEndCount: number | null;
} {
  const freq: RepeatFrequency =
    input.repeatFrequency === 'daily' ||
    input.repeatFrequency === 'weekly' ||
    input.repeatFrequency === 'monthly' ||
    input.repeatFrequency === 'yearly'
      ? input.repeatFrequency
      : 'none';

  if (freq === 'none') {
    return {
      repeatFrequency: 'none',
      repeatInterval: 1,
      repeatWeekdays: [],
      repeatMonthDays: [],
      repeatYearMonth: null,
      repeatYearDay: null,
      repeatYearDates: [],
      repeatEndCount: null,
    };
  }

  const repeatInterval = normalizeRepeatInterval(input.repeatInterval);

  const endCountRaw = input.repeatEndCount;
  const repeatEndCount =
    endCountRaw !== null &&
    endCountRaw !== undefined &&
    Number.isInteger(Number(endCountRaw)) &&
    Number(endCountRaw) >= 1
      ? Math.min(9999, Number(endCountRaw))
      : null;

  const repeatWeekdays = freq === 'weekly' ? normalizeWeekdays(input.repeatWeekdays) : [];
  const repeatMonthDays = freq === 'monthly' ? normalizeMonthDays(input.repeatMonthDays) : [];

  let repeatYearMonth: number | null = null;
  let repeatYearDay: number | null = null;
  let repeatYearDates: string[] = [];

  if (freq === 'yearly') {
    repeatYearDates = normalizeYearDates(
      input.repeatYearDates,
      input.repeatYearMonth,
      input.repeatYearDay
    );
    const entries = parseYearScheduleEntries(repeatYearDates);
    if (entries.length > 0) {
      const first = entries[0];
      repeatYearMonth = first.month;
      repeatYearDay = first.kind === 'date' ? first.day : null;
    }
  }

  return {
    repeatFrequency: freq,
    repeatInterval,
    repeatWeekdays,
    repeatMonthDays,
    repeatYearMonth,
    repeatYearDay,
    repeatYearDates,
    repeatEndCount,
  };
}

export function shouldSpawnNextOccurrence(todo: Pick<
  TodoItem,
  'repeatFrequency' | 'repeatEndCount' | 'repeatOccurrence' | 'repeatSpawned'
>): boolean {
  if (todo.repeatFrequency === 'none') return false;
  if (todo.repeatSpawned) return false;
  if (todo.repeatEndCount !== null && todo.repeatOccurrence >= todo.repeatEndCount) {
    return false;
  }
  return true;
}

function resolveYearEntryToUtc(entry: YearScheduleEntry, year: number): Date {
  if (entry.kind === 'weekday') {
    const day = resolveOrdinalWeekdayInMonth(year, entry.month, entry.ordinal, entry.weekday);
    return new Date(Date.UTC(year, entry.month - 1, day));
  }
  const maxDay = daysInMonthUtc(year, entry.month);
  return new Date(Date.UTC(year, entry.month - 1, Math.min(entry.day, maxDay)));
}

export function computeNextRepeatDate(
  todo: Pick<
    TodoItem,
    | 'startDate'
    | 'repeatFrequency'
    | 'repeatWeekdays'
    | 'repeatMonthDays'
    | 'repeatYearMonth'
    | 'repeatYearDay'
    | 'repeatYearDates'
  > & { repeatInterval?: number },
  fallbackBaseYmd?: string
): string | null {
  if (todo.repeatFrequency === 'none') return null;

  const interval = normalizeRepeatInterval(todo.repeatInterval);
  const baseStr = todo.startDate || fallbackBaseYmd || todayYmdUtc();
  const base = parseYmd(baseStr) || parseYmd(todayYmdUtc())!;
  const baseUtc = new Date(Date.UTC(base.year, base.month - 1, base.day));

  if (todo.repeatFrequency === 'daily') {
    const next = new Date(Date.UTC(base.year, base.month - 1, base.day + interval));
    return formatYmdUtc(next);
  }

  if (todo.repeatFrequency === 'weekly') {
    const weekdayIndices = new Set<number>(
      todo.repeatWeekdays.length > 0
        ? todo.repeatWeekdays.map((code) => WEEKDAY_ORDER[code])
        : [baseUtc.getUTCDay()]
    );
    // Remaining matching weekdays in the current week
    const baseDow = baseUtc.getUTCDay();
    for (let offset = 1; offset <= 6 - baseDow; offset++) {
      const candidate = new Date(Date.UTC(base.year, base.month - 1, base.day + offset));
      if (weekdayIndices.has(candidate.getUTCDay())) {
        return formatYmdUtc(candidate);
      }
    }
    // Otherwise jump forward `interval` weeks from the start of the current week (Sunday)
    const weekStartOffset = -baseDow;
    for (let d = 0; d < 7; d++) {
      const candidate = new Date(
        Date.UTC(base.year, base.month - 1, base.day + weekStartOffset + interval * 7 + d)
      );
      if (weekdayIndices.has(candidate.getUTCDay())) {
        return formatYmdUtc(candidate);
      }
    }
    const fallback = new Date(Date.UTC(base.year, base.month - 1, base.day + interval * 7));
    return formatYmdUtc(fallback);
  }

  if (todo.repeatFrequency === 'monthly') {
    const targetDays = todo.repeatMonthDays.length > 0 ? [...todo.repeatMonthDays].sort((a, b) => a - b) : [base.day];
    // Remaining days in current month
    const curMaxDay = daysInMonthUtc(base.year, base.month);
    for (const desiredDay of targetDays) {
      const clampedDay = Math.min(desiredDay, curMaxDay);
      const candidate = new Date(Date.UTC(base.year, base.month - 1, clampedDay));
      if (candidate.getTime() > baseUtc.getTime()) {
        return formatYmdUtc(candidate);
      }
    }
    // Otherwise advance by multiples of `interval` months
    for (let step = 1; step <= 24; step++) {
      const totalMonths = base.year * 12 + (base.month - 1) + step * interval;
      const year = Math.floor(totalMonths / 12);
      const month = (totalMonths % 12) + 1;
      const maxDay = daysInMonthUtc(year, month);
      for (const desiredDay of targetDays) {
        const clampedDay = Math.min(desiredDay, maxDay);
        const candidate = new Date(Date.UTC(year, month - 1, clampedDay));
        if (candidate.getTime() > baseUtc.getTime()) {
          return formatYmdUtc(candidate);
        }
      }
    }
    const nextMonth = new Date(Date.UTC(base.year, base.month - 1 + interval, base.day));
    return formatYmdUtc(nextMonth);
  }

  if (todo.repeatFrequency === 'yearly') {
    const entries = parseYearScheduleEntries(
      todo.repeatYearDates || [],
      todo.repeatYearMonth,
      todo.repeatYearDay
    );
    const targetEntries: YearScheduleEntry[] =
      entries.length > 0
        ? entries
        : [{ kind: 'date', month: base.month, day: base.day, key: `${pad2(base.month)}-${pad2(base.day)}` }];

    // First check remaining dates in the current year
    const curYearCandidates = targetEntries
      .map((entry) => resolveYearEntryToUtc(entry, base.year))
      .sort((a, b) => a.getTime() - b.getTime());
    for (const candidate of curYearCandidates) {
      if (candidate.getTime() > baseUtc.getTime()) {
        return formatYmdUtc(candidate);
      }
    }

    // Otherwise jump forward by multiples of `interval` years
    for (let step = 1; step <= 10; step++) {
      const year = base.year + step * interval;
      const candidates = targetEntries
        .map((entry) => resolveYearEntryToUtc(entry, year))
        .sort((a, b) => a.getTime() - b.getTime());
      for (const candidate of candidates) {
        if (candidate.getTime() > baseUtc.getTime()) {
          return formatYmdUtc(candidate);
        }
      }
    }

    const fallback = resolveYearEntryToUtc(targetEntries[0], base.year + interval);
    return formatYmdUtc(fallback);
  }

  return null;
}

export function formatRepeatSummary(
  todo: Pick<
    TodoItem,
    | 'repeatFrequency'
    | 'repeatWeekdays'
    | 'repeatMonthDays'
    | 'repeatYearMonth'
    | 'repeatYearDay'
    | 'repeatYearDates'
    | 'repeatEndCount'
    | 'repeatOccurrence'
  > & { repeatInterval?: number }
): string | null {
  if (todo.repeatFrequency === 'none') return null;

  const interval = normalizeRepeatInterval(todo.repeatInterval);
  let freqPhrase = '';
  let qualifier = '';

  if (todo.repeatFrequency === 'daily') {
    freqPhrase = interval === 1 ? 'Repeats daily' : `Every ${interval} days`;
  } else if (todo.repeatFrequency === 'weekly') {
    freqPhrase = interval === 1 ? 'Repeats weekly' : `Every ${interval} weeks`;
    if (todo.repeatWeekdays.length > 0) {
      const labels = todo.repeatWeekdays.map(
        (code) => WEEKDAY_OPTIONS.find((w) => w.code === code)?.short || code
      );
      qualifier = ` (${labels.join(', ')})`;
    }
  } else if (todo.repeatFrequency === 'monthly') {
    freqPhrase = interval === 1 ? 'Repeats monthly' : `Every ${interval} months`;
    if (todo.repeatMonthDays.length > 0) {
      const unit = todo.repeatMonthDays.length === 1 ? 'day' : 'days';
      qualifier = ` (${unit} ${todo.repeatMonthDays.join(', ')})`;
    }
  } else if (todo.repeatFrequency === 'yearly') {
    freqPhrase = interval === 1 ? 'Repeats yearly' : `Every ${interval} years`;
    const yearDates = normalizeYearDates(
      todo.repeatYearDates || [],
      todo.repeatYearMonth,
      todo.repeatYearDay
    );
    if (yearDates.length > 0) {
      const labels = yearDates.map(formatYearDateLabel);
      qualifier = ` (${labels.join(', ')})`;
    }
  }

  const detail = `${freqPhrase}${qualifier}`;

  if (todo.repeatEndCount !== null) {
    return `${detail} · #${todo.repeatOccurrence} of ${todo.repeatEndCount}`;
  }
  if (todo.repeatOccurrence > 1) {
    return `${detail} · #${todo.repeatOccurrence}`;
  }
  return detail;
}
