import { prisma } from '../../db/prisma';

export interface WeeklyHoursSlot {
  start: string; // HH:mm
  end: string;   // HH:mm
  enabled?: boolean;
}

export type WeeklyHoursMap = Record<string, WeeklyHoursSlot>;

export const DEFAULT_WEEKLY_HOURS: WeeklyHoursMap = {
  mon: { start: '09:00', end: '18:00', enabled: true },
  tue: { start: '09:00', end: '18:00', enabled: true },
  wed: { start: '09:00', end: '18:00', enabled: true },
  thu: { start: '09:00', end: '18:00', enabled: true },
  fri: { start: '09:00', end: '18:00', enabled: true },
  sat: { start: '10:00', end: '14:00', enabled: false },
  sun: { start: '10:00', end: '14:00', enabled: false },
};

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function parseWeeklyHours(raw: string | null | undefined): WeeklyHoursMap {
  if (!raw) return DEFAULT_WEEKLY_HOURS;
  try {
    const parsed = JSON.parse(raw) as WeeklyHoursMap;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_WEEKLY_HOURS;
    return { ...DEFAULT_WEEKLY_HOURS, ...parsed };
  } catch {
    return DEFAULT_WEEKLY_HOURS;
  }
}

export function isWithinScheduleAt(
  weeklyHours: WeeklyHoursMap,
  timezone: string,
  now: Date
): boolean {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'Asia/Baku',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(now);
    const weekdayRaw = (parts.find((p) => p.type === 'weekday')?.value || 'Mon').toLowerCase().slice(0, 3);
    const hourStr = parts.find((p) => p.type === 'hour')?.value || '12';
    const minStr = parts.find((p) => p.type === 'minute')?.value || '00';
    const hourNum = hourStr === '24' ? 0 : Number(hourStr);
    const currentMinutes = hourNum * 60 + Number(minStr);

    const slot = weeklyHours[weekdayRaw] ?? weeklyHours[DAY_KEYS[now.getDay()]];
    if (!slot || slot.enabled === false) return false;

    const [sh, sm] = String(slot.start || '09:00').split(':').map(Number);
    const [eh, em] = String(slot.end || '18:00').split(':').map(Number);
    if (!Number.isFinite(sh) || !Number.isFinite(eh)) return true;

    const startMin = sh * 60 + (Number.isFinite(sm) ? sm : 0);
    const endMin = eh * 60 + (Number.isFinite(em) ? em : 0);
    return currentMinutes >= startMin && currentMinutes <= endMin;
  } catch {
    return true;
  }
}

export function isUserOnLeaveAt(
  schedule: { isOnLeave: boolean; leaveFrom: Date | null; leaveTo: Date | null } | null | undefined,
  now: Date
): boolean {
  if (!schedule) return false;
  if (schedule.isOnLeave) return true;
  if (schedule.leaveFrom && schedule.leaveTo) {
    return now >= schedule.leaveFrom && now <= schedule.leaveTo;
  }
  if (schedule.leaveFrom && !schedule.leaveTo) {
    return now >= schedule.leaveFrom;
  }
  return false;
}

export interface AssignmentDecision {
  assignedUserId: string | null;
  supervisorUserId: string | null;
  reason:
    | 'FIXED'
    | 'ROUND_ROBIN'
    | 'LEAST_LOAD'
    | 'SUBSTITUTE'
    | 'SUPERVISOR_FALLBACK'
    | 'UNASSIGNED';
  fallbackUsed: boolean;
}

export async function resolveChannelAssignee(input: {
  tenantId: string;
  channelId: string;
  now?: Date;
}): Promise<AssignmentDecision> {
  const now = input.now ?? new Date();
  const rule = await prisma.crmChannelAssignmentRule.findUnique({
    where: { channelId: input.channelId },
  });

  if (!rule) {
    return {
      assignedUserId: null,
      supervisorUserId: null,
      reason: 'UNASSIGNED',
      fallbackUsed: false,
    };
  }

  let pool: string[] = [];
  try {
    const parsed = JSON.parse(rule.assigneePoolJson || '[]');
    if (Array.isArray(parsed)) {
      pool = parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
    }
  } catch {
    pool = [];
  }

  const candidateIds = Array.from(
    new Set(
      [rule.fixedAssigneeId, ...pool].filter((v): v is string => Boolean(v && v.trim()))
    )
  );

  const supervisorUserId = rule.supervisorUserId || null;

  const [users, schedules, activeLeadCounts] = await Promise.all([
    candidateIds.length > 0
      ? prisma.userAccount.findMany({
          where: {
            tenantId: input.tenantId,
            id: { in: candidateIds },
            isActive: true,
          },
          select: { id: true },
        })
      : Promise.resolve([]),
    prisma.crmEmployeeSchedule.findMany({
      where: { tenantId: input.tenantId },
    }),
    candidateIds.length > 0
      ? prisma.crmLead.groupBy({
          by: ['assignedUserId'],
          where: {
            tenantId: input.tenantId,
            assignedUserId: { in: candidateIds },
            status: { in: ['NEW', 'IN_PROGRESS', 'WAITING'] },
          },
          _count: { id: true },
        })
      : Promise.resolve([]),
  ]);

  const activeUserSet = new Set(users.map((u) => u.id));
  const defaultSchedule = schedules.find((s) => !s.userId) ?? null;
  const userScheduleMap = new Map<string, (typeof schedules)[number]>();
  for (const s of schedules) {
    if (s.userId) userScheduleMap.set(s.userId, s);
  }

  const loadMap = new Map<string, number>();
  for (const row of activeLeadCounts) {
    if (row.assignedUserId) {
      loadMap.set(row.assignedUserId, row._count.id);
    }
  }

  const evaluateCandidate = async (
    userId: string,
    visited = new Set<string>()
  ): Promise<{ userId: string; substituted: boolean } | null> => {
    if (!userId || visited.has(userId)) return null;
    visited.add(userId);

    const isActive =
      activeUserSet.has(userId) ||
      Boolean(
        await prisma.userAccount.findFirst({
          where: { id: userId, tenantId: input.tenantId, isActive: true },
          select: { id: true },
        })
      );
    if (!isActive) return null;

    const userSched = userScheduleMap.get(userId);
    const effectiveSched = userSched ?? defaultSchedule;

    // Check leave
    if (rule.respectLeave && userSched && isUserOnLeaveAt(userSched, now)) {
      if (userSched.substituteUserId) {
        const subResult = await evaluateCandidate(userSched.substituteUserId, visited);
        if (subResult) return { userId: subResult.userId, substituted: true };
      }
      return null;
    }

    // Check work hours
    if (rule.respectSchedule && effectiveSched) {
      const hours = parseWeeklyHours(effectiveSched.weeklyHoursJson);
      if (Object.keys(hours).length > 0 && !isWithinScheduleAt(hours, effectiveSched.timezone, now)) {
        if (userSched?.substituteUserId) {
          const subResult = await evaluateCandidate(userSched.substituteUserId, visited);
          if (subResult) return { userId: subResult.userId, substituted: true };
        }
        return null;
      }
    }

    // Check capacity
    const maxLeads = userSched?.maxActiveLeads ?? defaultSchedule?.maxActiveLeads ?? 50;
    const currentLoad = loadMap.get(userId) ?? 0;
    if (maxLeads > 0 && currentLoad >= maxLeads) {
      return null;
    }

    return { userId, substituted: false };
  };

  if (rule.strategy === 'fixed') {
    if (rule.fixedAssigneeId) {
      const pick = await evaluateCandidate(rule.fixedAssigneeId);
      if (pick) {
        return {
          assignedUserId: pick.userId,
          supervisorUserId,
          reason: pick.substituted ? 'SUBSTITUTE' : 'FIXED',
          fallbackUsed: pick.substituted,
        };
      }
    }
  } else if (rule.strategy === 'round_robin' && pool.length > 0) {
    const cursor = await prisma.crmChannelRouteCursor.upsert({
      where: { channelId: input.channelId },
      update: {},
      create: { channelId: input.channelId, lastIndex: -1 },
    });

    for (let offset = 1; offset <= pool.length; offset++) {
      const idx = (cursor.lastIndex + offset) % pool.length;
      const candidateId = pool[idx];
      const pick = await evaluateCandidate(candidateId);
      if (pick) {
        await prisma.crmChannelRouteCursor.update({
          where: { channelId: input.channelId },
          data: { lastIndex: idx, lastAssignedUserId: pick.userId },
        });
        return {
          assignedUserId: pick.userId,
          supervisorUserId,
          reason: pick.substituted ? 'SUBSTITUTE' : 'ROUND_ROBIN',
          fallbackUsed: pick.substituted,
        };
      }
    }
  } else if (rule.strategy === 'least_load' && pool.length > 0) {
    const eligible: Array<{ userId: string; load: number; substituted: boolean }> = [];
    for (const candidateId of pool) {
      const pick = await evaluateCandidate(candidateId);
      if (pick) {
        eligible.push({
          userId: pick.userId,
          load: loadMap.get(pick.userId) ?? 0,
          substituted: pick.substituted,
        });
      }
    }
    if (eligible.length > 0) {
      eligible.sort((a, b) => a.load - b.load);
      const best = eligible[0];
      await prisma.crmChannelRouteCursor.upsert({
        where: { channelId: input.channelId },
        update: { lastAssignedUserId: best.userId },
        create: { channelId: input.channelId, lastIndex: 0, lastAssignedUserId: best.userId },
      });
      return {
        assignedUserId: best.userId,
        supervisorUserId,
        reason: best.substituted ? 'SUBSTITUTE' : 'LEAST_LOAD',
        fallbackUsed: best.substituted,
      };
    }
  }

  // Fallback to supervisor if no eligible employee found
  if (supervisorUserId) {
    return {
      assignedUserId: supervisorUserId,
      supervisorUserId,
      reason: 'SUPERVISOR_FALLBACK',
      fallbackUsed: true,
    };
  }

  return {
    assignedUserId: null,
    supervisorUserId: null,
    reason: 'UNASSIGNED',
    fallbackUsed: true,
  };
}
