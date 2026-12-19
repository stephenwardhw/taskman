import type { RepeatFrequency, TodoItem, WeekdayCode } from '../types/taskman.ts';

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

export function daysInMonthUtc(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [year, month, day] = ymd.split('-').map(Number);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function formatYmdUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayYmdUtc(): string {
  return formatYmdUtc(new Date());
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

export interface RecurrenceRuleInput {
  repeatFrequency?: RepeatFrequency;
  repeatWeekdays?: WeekdayCode[];
  repeatMonthDays?: number[];
  repeatYearMonth?: number | null;
  repeatYearDay?: number | null;
  repeatEndCount?: number | null;
}

export function normalizeRecurrenceRule(input: RecurrenceRuleInput): {
  repeatFrequency: RepeatFrequency;
  repeatWeekdays: WeekdayCode[];
  repeatMonthDays: number[];
  repeatYearMonth: number | null;
  repeatYearDay: number | null;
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
      repeatWeekdays: [],
      repeatMonthDays: [],
      repeatYearMonth: null,
      repeatYearDay: null,
      repeatEndCount: null,
    };
  }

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
  if (freq === 'yearly') {
    const m = Number(input.repeatYearMonth);
    const d = Number(input.repeatYearDay);
    if (Number.isInteger(m) && m >= 1 && m <= 12) {
      repeatYearMonth = m;
      if (Number.isInteger(d) && d >= 1 && d <= 31) {
        repeatYearDay = d;
      }
    }
  }

  return {
    repeatFrequency: freq,
    repeatWeekdays,
    repeatMonthDays,
    repeatYearMonth,
    repeatYearDay,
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

export function computeNextRepeatDate(
  todo: Pick<
    TodoItem,
    'startDate' | 'repeatFrequency' | 'repeatWeekdays' | 'repeatMonthDays' | 'repeatYearMonth' | 'repeatYearDay'
  >,
  fallbackBaseYmd?: string
): string | null {
  if (todo.repeatFrequency === 'none') return null;

  const baseStr = todo.startDate || fallbackBaseYmd || todayYmdUtc();
  const base = parseYmd(baseStr) || parseYmd(todayYmdUtc())!;
  const baseUtc = new Date(Date.UTC(base.year, base.month - 1, base.day));

  if (todo.repeatFrequency === 'daily') {
    const next = new Date(Date.UTC(base.year, base.month - 1, base.day + 1));
    return formatYmdUtc(next);
  }

  if (todo.repeatFrequency === 'weekly') {
    const weekdayIndices = new Set<number>(
      todo.repeatWeekdays.length > 0
        ? todo.repeatWeekdays.map((code) => WEEKDAY_ORDER[code])
        : [baseUtc.getUTCDay()]
    );
    for (let offset = 1; offset <= 7; offset++) {
      const candidate = new Date(Date.UTC(base.year, base.month - 1, base.day + offset));
      if (weekdayIndices.has(candidate.getUTCDay())) {
        return formatYmdUtc(candidate);
      }
    }
    const fallback = new Date(Date.UTC(base.year, base.month - 1, base.day + 7));
    return formatYmdUtc(fallback);
  }

  if (todo.repeatFrequency === 'monthly') {
    const targetDays = todo.repeatMonthDays.length > 0 ? [...todo.repeatMonthDays].sort((a, b) => a - b) : [base.day];
    for (let monthOffset = 0; monthOffset <= 24; monthOffset++) {
      const totalMonths = base.year * 12 + (base.month - 1) + monthOffset;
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
    const nextMonth = new Date(Date.UTC(base.year, base.month, base.day));
    return formatYmdUtc(nextMonth);
  }

  if (todo.repeatFrequency === 'yearly') {
    const targetMonth = todo.repeatYearMonth || base.month;
    const targetDay = todo.repeatYearDay || base.day;
    for (let yearOffset = 0; yearOffset <= 5; yearOffset++) {
      const year = base.year + yearOffset;
      const maxDay = daysInMonthUtc(year, targetMonth);
      const clampedDay = Math.min(targetDay, maxDay);
      const candidate = new Date(Date.UTC(year, targetMonth - 1, clampedDay));
      if (candidate.getTime() > baseUtc.getTime()) {
        return formatYmdUtc(candidate);
      }
    }
    const nextYear = new Date(Date.UTC(base.year + 1, targetMonth - 1, Math.min(targetDay, daysInMonthUtc(base.year + 1, targetMonth))));
    return formatYmdUtc(nextYear);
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
    | 'repeatEndCount'
    | 'repeatOccurrence'
  >
): string | null {
  if (todo.repeatFrequency === 'none') return null;

  let detail = '';
  if (todo.repeatFrequency === 'daily') {
    detail = 'Repeats daily';
  } else if (todo.repeatFrequency === 'weekly') {
    if (todo.repeatWeekdays.length > 0) {
      const labels = todo.repeatWeekdays.map(
        (code) => WEEKDAY_OPTIONS.find((w) => w.code === code)?.short || code
      );
      detail = `Repeats weekly (${labels.join(', ')})`;
    } else {
      detail = 'Repeats weekly';
    }
  } else if (todo.repeatFrequency === 'monthly') {
    if (todo.repeatMonthDays.length > 0) {
      detail = `Repeats monthly (day ${todo.repeatMonthDays.join(', ')})`;
    } else {
      detail = 'Repeats monthly';
    }
  } else if (todo.repeatFrequency === 'yearly') {
    if (todo.repeatYearMonth && todo.repeatYearDay) {
      const mShort = MONTH_OPTIONS.find((m) => m.value === todo.repeatYearMonth)?.short || String(todo.repeatYearMonth);
      detail = `Repeats yearly (${mShort} ${todo.repeatYearDay})`;
    } else {
      detail = 'Repeats yearly';
    }
  }

  if (todo.repeatEndCount !== null) {
    return `${detail} · #${todo.repeatOccurrence} of ${todo.repeatEndCount}`;
  }
  if (todo.repeatOccurrence > 1) {
    return `${detail} · #${todo.repeatOccurrence}`;
  }
  return detail;
}
