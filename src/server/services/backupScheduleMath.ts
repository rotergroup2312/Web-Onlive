const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
  second: number;
}

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const byType = new Map<string, string>();
  for (const p of parts) {
    if (p.type !== 'literal') {
      byType.set(p.type, p.value);
    }
  }

  const rawHour = Number(byType.get('hour') ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const weekdayStr = byType.get('weekday') ?? 'Sun';

  return {
    year: Number(byType.get('year') ?? '1970'),
    month: Number(byType.get('month') ?? '1'),
    day: Number(byType.get('day') ?? '1'),
    weekday: WEEKDAY_MAP[weekdayStr] ?? 0,
    hour,
    minute: Number(byType.get('minute') ?? '0'),
    second: Number(byType.get('second') ?? '0'),
  };
}

function getTimeZoneOffsetMs(utcGuessMs: number, timeZone: string): number {
  const parts = getZonedParts(new Date(utcGuessMs), timeZone);
  const zonedAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  return zonedAsUtc - utcGuessMs;
}

function zonedWallClockToDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  timeZone: string
): Date {
  const naiveUtc = Date.UTC(year, month - 1, day, hour, 0, 0, 0);
  const offset1 = getTimeZoneOffsetMs(naiveUtc, timeZone);
  const pass1 = naiveUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(pass1, timeZone);
  return new Date(naiveUtc - offset2);
}

export interface ComputeNextWeeklyRunOptions {
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  runHour: number; // 0 .. 23
  timezone?: string;
  fromDate?: Date;
}

/**
 * Computes the next strictly-future weekly backup Date for the given weekday & hour in the target timezone.
 */
export function computeNextWeeklyRunAt(
  options: ComputeNextWeeklyRunOptions
): Date {
  const dayOfWeek = ((Math.trunc(options.dayOfWeek) % 7) + 7) % 7;
  const runHour = Math.min(23, Math.max(0, Math.trunc(options.runHour)));
  const timeZone = options.timezone || 'Asia/Baku';
  const fromDate = options.fromDate ?? new Date();

  const current = getZonedParts(fromDate, timeZone);
  let deltaDays = (dayOfWeek - current.weekday + 7) % 7;

  if (deltaDays === 0) {
    const candidateToday = zonedWallClockToDate(
      current.year,
      current.month,
      current.day,
      runHour,
      timeZone
    );
    if (candidateToday.getTime() <= fromDate.getTime()) {
      deltaDays = 7;
    } else {
      return candidateToday;
    }
  }

  let candidate = zonedWallClockToDate(
    current.year,
    current.month,
    current.day + deltaDays,
    runHour,
    timeZone
  );
  if (candidate.getTime() <= fromDate.getTime()) {
    candidate = zonedWallClockToDate(
      current.year,
      current.month,
      current.day + deltaDays + 7,
      runHour,
      timeZone
    );
  }
  return candidate;
}

export function isScheduleDue(
  schedule: { enabled: boolean; nextRunAt: Date | null },
  now = new Date()
): boolean {
  if (!schedule.enabled || !schedule.nextRunAt) return false;
  return schedule.nextRunAt.getTime() <= now.getTime();
}

export function selectPrunableBackupIds(
  backups: Array<{ id: string; createdAt: Date }>,
  retentionCount: number
): string[] {
  const safeKeep = Math.min(52, Math.max(1, Math.trunc(retentionCount)));
  if (backups.length <= safeKeep) return [];
  const sorted = [...backups].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );
  return sorted.slice(safeKeep).map((b) => b.id);
}
