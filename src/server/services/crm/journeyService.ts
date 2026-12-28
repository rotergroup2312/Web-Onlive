import { prisma } from '../../db/prisma';
import { HttpApiError } from '../../security/middleware';
import { writeAuditLog } from '../auditService';
import { validateJourneyGraph } from './journeyValidator';

export interface JourneyStageSaveInput {
  id?: string;
  stageKey: string;
  title: string;
  stageType: 'START' | 'STEP' | 'DECISION' | 'WON' | 'LOST';
  assigneeType?: string;
  assigneeRefId?: string | null;
  slaMinutes?: number;
  requiredFields?: string[];
  outcomes?: string[];
  positionX?: number;
  positionY?: number;
  sortOrder?: number;
}

export interface JourneyTransitionSaveInput {
  fromStageKey: string;
  toStageKey: string;
  label?: string;
  outcomeMatch?: string;
  conditionJson?: string;
  priority?: number;
}

export interface JourneyAutomationSaveInput {
  stageKey?: string | null;
  name: string;
  triggerEvent: string;
  conditionJson?: string;
  actionType: string;
  actionConfigJson?: string;
  isActive?: boolean;
  sortOrder?: number;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function listJourneys(tenantId: string) {
  const journeys = await prisma.crmJourney.findMany({
    where: { tenantId },
    orderBy: { updatedAt: 'desc' },
    include: {
      versions: { orderBy: { versionNumber: 'desc' } },
      _count: { select: { channels: true, leads: true } },
    },
  });

  return journeys.map((j) => {
    const draft = j.versions.find((v) => v.status === 'DRAFT');
    const active = j.versions.find((v) => v.id === j.activeVersionId || v.status === 'ACTIVE');
    return {
      id: j.id,
      name: j.name,
      description: j.description,
      isActive: j.isActive,
      activeVersionId: j.activeVersionId,
      activeVersionNumber: active?.versionNumber ?? null,
      draftVersionId: draft?.id ?? null,
      draftVersionNumber: draft?.versionNumber ?? null,
      channelsCount: j._count.channels,
      leadsCount: j._count.leads,
      updatedAt: j.updatedAt.toISOString(),
    };
  });
}

export async function getJourneyDetail(tenantId: string, journeyId: string) {
  const journey = await prisma.crmJourney.findFirst({
    where: { id: journeyId, tenantId },
    include: {
      versions: {
        orderBy: { versionNumber: 'desc' },
        include: {
          stages: { orderBy: { sortOrder: 'asc' } },
          transitions: { orderBy: { priority: 'asc' } },
          automationRules: { orderBy: { sortOrder: 'asc' } },
        },
      },
      channels: { select: { id: true, name: true, channelKey: true } },
    },
  });
  if (!journey) {
    throw new HttpApiError(404, 'JOURNEY_NOT_FOUND', 'Müştəri yolu tapılmadı.');
  }

  return {
    id: journey.id,
    name: journey.name,
    description: journey.description,
    isActive: journey.isActive,
    activeVersionId: journey.activeVersionId,
    channels: journey.channels,
    versions: journey.versions.map((v) => ({
      id: v.id,
      versionNumber: v.versionNumber,
      status: v.status,
      publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null,
      validationErrors: parseJsonSafe(v.validationErrorsJson, []),
      stages: v.stages.map((s) => ({
        id: s.id,
        stageKey: s.stageKey,
        title: s.title,
        stageType: s.stageType,
        assigneeType: s.assigneeType,
        assigneeRefId: s.assigneeRefId,
        slaMinutes: s.slaMinutes,
        requiredFields: parseJsonSafe<string[]>(s.requiredFieldsJson, []),
        outcomes: parseJsonSafe<string[]>(s.outcomesJson, []),
        positionX: s.positionX,
        positionY: s.positionY,
        sortOrder: s.sortOrder,
      })),
      transitions: v.transitions.map((t) => {
        const fromStage = v.stages.find((s) => s.id === t.fromStageId);
        const toStage = v.stages.find((s) => s.id === t.toStageId);
        return {
          id: t.id,
          fromStageId: t.fromStageId,
          toStageId: t.toStageId,
          fromStageKey: fromStage?.stageKey ?? '',
          toStageKey: toStage?.stageKey ?? '',
          label: t.label,
          outcomeMatch: t.outcomeMatch,
          conditionJson: t.conditionJson,
          priority: t.priority,
        };
      }),
      automationRules: v.automationRules.map((r) => {
        const st = v.stages.find((s) => s.id === r.stageId);
        return {
          id: r.id,
          stageId: r.stageId,
          stageKey: st?.stageKey ?? null,
          name: r.name,
          triggerEvent: r.triggerEvent,
          conditionJson: r.conditionJson,
          actionType: r.actionType,
          actionConfigJson: r.actionConfigJson,
          isActive: r.isActive,
          sortOrder: r.sortOrder,
        };
      }),
    })),
  };
}

export async function createJourney(input: {
  tenantId: string;
  name: string;
  description?: string;
  actorUserId: string;
}) {
  const journey = await prisma.crmJourney.create({
    data: {
      tenantId: input.tenantId,
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      createdByUserId: input.actorUserId,
      isActive: true,
    },
  });

  const version = await prisma.crmJourneyVersion.create({
    data: {
      tenantId: input.tenantId,
      journeyId: journey.id,
      versionNumber: 1,
      status: 'DRAFT',
    },
  });

  // Clean starter nodes for visual builder usability (no fake business leads)
  const s1 = await prisma.crmJourneyStage.create({
    data: {
      tenantId: input.tenantId,
      versionId: version.id,
      stageKey: 'start_new',
      title: 'Yeni müraciət',
      stageType: 'START',
      slaMinutes: 30,
      outcomesJson: JSON.stringify(['Əlaqə saxlanıldı', 'İmtina']),
      positionX: 80,
      positionY: 160,
      sortOrder: 0,
    },
  });
  const s2 = await prisma.crmJourneyStage.create({
    data: {
      tenantId: input.tenantId,
      versionId: version.id,
      stageKey: 'won_done',
      title: 'Uğurlu (Satış)',
      stageType: 'WON',
      slaMinutes: 0,
      positionX: 460,
      positionY: 80,
      sortOrder: 1,
    },
  });
  const s3 = await prisma.crmJourneyStage.create({
    data: {
      tenantId: input.tenantId,
      versionId: version.id,
      stageKey: 'lost_closed',
      title: 'İtirildi',
      stageType: 'LOST',
      slaMinutes: 0,
      positionX: 460,
      positionY: 250,
      sortOrder: 2,
    },
  });

  await prisma.crmJourneyTransition.createMany({
    data: [
      {
        tenantId: input.tenantId,
        versionId: version.id,
        fromStageId: s1.id,
        toStageId: s2.id,
        label: 'Uğurlu',
        outcomeMatch: 'Əlaqə saxlanıldı',
        priority: 0,
      },
      {
        tenantId: input.tenantId,
        versionId: version.id,
        fromStageId: s1.id,
        toStageId: s3.id,
        label: 'İmtina',
        outcomeMatch: 'İmtina',
        priority: 1,
      },
    ],
  });

  return getJourneyDetail(input.tenantId, journey.id);
}

export async function createDraftFromVersion(input: {
  tenantId: string;
  journeyId: string;
  sourceVersionId?: string;
}) {
  const journey = await prisma.crmJourney.findFirst({
    where: { id: input.journeyId, tenantId: input.tenantId },
    include: {
      versions: {
        orderBy: { versionNumber: 'desc' },
        include: { stages: true, transitions: true, automationRules: true },
      },
    },
  });
  if (!journey) {
    throw new HttpApiError(404, 'JOURNEY_NOT_FOUND', 'Müştəri yolu tapılmadı.');
  }

  const existingDraft = journey.versions.find((v) => v.status === 'DRAFT');
  if (existingDraft) {
    return existingDraft;
  }

  const source =
    journey.versions.find((v) => v.id === input.sourceVersionId) ?? journey.versions[0];
  const nextNumber = (journey.versions[0]?.versionNumber ?? 0) + 1;

  const draft = await prisma.crmJourneyVersion.create({
    data: {
      tenantId: input.tenantId,
      journeyId: journey.id,
      versionNumber: nextNumber,
      status: 'DRAFT',
    },
  });

  if (source) {
    const idMap = new Map<string, string>();
    for (const s of source.stages) {
      const created = await prisma.crmJourneyStage.create({
        data: {
          tenantId: input.tenantId,
          versionId: draft.id,
          stageKey: s.stageKey,
          title: s.title,
          stageType: s.stageType,
          assigneeType: s.assigneeType,
          assigneeRefId: s.assigneeRefId,
          slaMinutes: s.slaMinutes,
          requiredFieldsJson: s.requiredFieldsJson,
          outcomesJson: s.outcomesJson,
          positionX: s.positionX,
          positionY: s.positionY,
          sortOrder: s.sortOrder,
        },
      });
      idMap.set(s.id, created.id);
    }

    for (const t of source.transitions) {
      const fromId = idMap.get(t.fromStageId);
      const toId = idMap.get(t.toStageId);
      if (fromId && toId) {
        await prisma.crmJourneyTransition.create({
          data: {
            tenantId: input.tenantId,
            versionId: draft.id,
            fromStageId: fromId,
            toStageId: toId,
            label: t.label,
            outcomeMatch: t.outcomeMatch,
            conditionJson: t.conditionJson,
            priority: t.priority,
          },
        });
      }
    }

    for (const r of source.automationRules) {
      await prisma.crmAutomationRule.create({
        data: {
          tenantId: input.tenantId,
          versionId: draft.id,
          stageId: r.stageId ? idMap.get(r.stageId) ?? null : null,
          name: r.name,
          triggerEvent: r.triggerEvent,
          conditionJson: r.conditionJson,
          actionType: r.actionType,
          actionConfigJson: r.actionConfigJson,
          isActive: r.isActive,
          sortOrder: r.sortOrder,
        },
      });
    }
  }

  return draft;
}

export async function saveJourneyDraft(input: {
  tenantId: string;
  journeyId: string;
  name?: string;
  description?: string;
  stages: JourneyStageSaveInput[];
  transitions: JourneyTransitionSaveInput[];
  automationRules?: JourneyAutomationSaveInput[];
}) {
  const journey = await prisma.crmJourney.findFirst({
    where: { id: input.journeyId, tenantId: input.tenantId },
    include: { versions: { orderBy: { versionNumber: 'desc' } } },
  });
  if (!journey) {
    throw new HttpApiError(404, 'JOURNEY_NOT_FOUND', 'Müştəri yolu tapılmadı.');
  }

  if (input.name || input.description !== undefined) {
    await prisma.crmJourney.update({
      where: { id: journey.id },
      data: {
        ...(input.name ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
      },
    });
  }

  let draft = journey.versions.find((v) => v.status === 'DRAFT');
  if (!draft) {
    draft = await createDraftFromVersion({ tenantId: input.tenantId, journeyId: journey.id });
  }

  // Replace draft stages/transitions/automations cleanly (does NOT touch ACTIVE versions!)
  await prisma.crmAutomationRule.deleteMany({ where: { versionId: draft.id } });
  await prisma.crmJourneyTransition.deleteMany({ where: { versionId: draft.id } });
  await prisma.crmJourneyStage.deleteMany({ where: { versionId: draft.id } });

  const keyToId = new Map<string, string>();
  for (let i = 0; i < input.stages.length; i++) {
    const s = input.stages[i];
    const key = s.stageKey.trim() || `stage_${i + 1}`;
    const created = await prisma.crmJourneyStage.create({
      data: {
        tenantId: input.tenantId,
        versionId: draft.id,
        stageKey: key,
        title: s.title.trim(),
        stageType: s.stageType,
        assigneeType: s.assigneeType || 'CHANNEL_RULE',
        assigneeRefId: s.assigneeRefId ?? null,
        slaMinutes: Math.max(0, Number(s.slaMinutes) || 0),
        requiredFieldsJson: JSON.stringify(s.requiredFields ?? []),
        outcomesJson: JSON.stringify(s.outcomes ?? []),
        positionX: Number(s.positionX) || 80 + i * 240,
        positionY: Number(s.positionY) || 140,
        sortOrder: s.sortOrder ?? i,
      },
    });
    keyToId.set(key, created.id);
  }

  for (let i = 0; i < input.transitions.length; i++) {
    const t = input.transitions[i];
    const fromId = keyToId.get(t.fromStageKey);
    const toId = keyToId.get(t.toStageKey);
    if (!fromId || !toId) continue;
    await prisma.crmJourneyTransition.create({
      data: {
        tenantId: input.tenantId,
        versionId: draft.id,
        fromStageId: fromId,
        toStageId: toId,
        label: (t.label ?? '').trim(),
        outcomeMatch: (t.outcomeMatch ?? '').trim(),
        conditionJson: t.conditionJson?.trim() || '{}',
        priority: t.priority ?? i,
      },
    });
  }

  if (input.automationRules) {
    for (let i = 0; i < input.automationRules.length; i++) {
      const r = input.automationRules[i];
      await prisma.crmAutomationRule.create({
        data: {
          tenantId: input.tenantId,
          versionId: draft.id,
          stageId: r.stageKey ? keyToId.get(r.stageKey) ?? null : null,
          name: r.name.trim(),
          triggerEvent: r.triggerEvent,
          conditionJson: r.conditionJson?.trim() || '{}',
          actionType: r.actionType,
          actionConfigJson: r.actionConfigJson?.trim() || '{}',
          isActive: r.isActive ?? true,
          sortOrder: r.sortOrder ?? i,
        },
      });
    }
  }

  const validation = await validateJourneyVersion(input.tenantId, journey.id, draft.id);
  const detail = await getJourneyDetail(input.tenantId, journey.id);
  return { journey: detail, validation };
}

export async function validateJourneyVersion(
  tenantId: string,
  journeyId: string,
  versionId?: string
) {
  const journey = await prisma.crmJourney.findFirst({
    where: { id: journeyId, tenantId },
    include: {
      versions: {
        orderBy: { versionNumber: 'desc' },
        include: { stages: true, transitions: true },
      },
    },
  });
  if (!journey) {
    throw new HttpApiError(404, 'JOURNEY_NOT_FOUND', 'Müştəri yolu tapılmadı.');
  }
  const version =
    journey.versions.find((v) => v.id === versionId) ??
    journey.versions.find((v) => v.status === 'DRAFT') ??
    journey.versions[0];
  if (!version) {
    throw new HttpApiError(404, 'VERSION_NOT_FOUND', 'Versiya tapılmadı.');
  }

  const result = validateJourneyGraph(
    version.stages.map((s) => ({
      id: s.id,
      stageKey: s.stageKey,
      title: s.title,
      stageType: s.stageType,
    })),
    version.transitions.map((t) => ({
      id: t.id,
      fromStageId: t.fromStageId,
      toStageId: t.toStageId,
      label: t.label,
      outcomeMatch: t.outcomeMatch,
      conditionJson: t.conditionJson,
    }))
  );

  await prisma.crmJourneyVersion.update({
    where: { id: version.id },
    data: { validationErrorsJson: JSON.stringify(result.errors) },
  });

  return { versionId: version.id, ...result };
}

export async function publishJourneyDraft(input: {
  tenantId: string;
  journeyId: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}) {
  const journey = await prisma.crmJourney.findFirst({
    where: { id: input.journeyId, tenantId: input.tenantId },
    include: { versions: { orderBy: { versionNumber: 'desc' } } },
  });
  if (!journey) {
    throw new HttpApiError(404, 'JOURNEY_NOT_FOUND', 'Müştəri yolu tapılmadı.');
  }

  const draft = journey.versions.find((v) => v.status === 'DRAFT');
  if (!draft) {
    throw new HttpApiError(400, 'NO_DRAFT_VERSION', 'Aktivləşdiriləcək qaralama versiyası yoxdur.');
  }

  const validation = await validateJourneyVersion(input.tenantId, journey.id, draft.id);
  if (!validation.valid) {
    throw new HttpApiError(
      422,
      'JOURNEY_VALIDATION_FAILED',
      validation.errors[0]?.message || 'Yol validasiyadan keçmədi.'
    );
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.crmJourneyVersion.updateMany({
      where: { journeyId: journey.id, status: 'ACTIVE' },
      data: { status: 'ARCHIVED' },
    }),
    prisma.crmJourneyVersion.update({
      where: { id: draft.id },
      data: {
        status: 'ACTIVE',
        publishedAt: now,
        publishedByUserId: input.actorUserId,
        validationErrorsJson: '[]',
      },
    }),
    prisma.crmJourney.update({
      where: { id: journey.id },
      data: { activeVersionId: draft.id },
    }),
  ]);

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'CRM_JOURNEY_PUBLISHED',
    entityType: 'CrmJourney',
    entityId: journey.id,
    after: { activeVersionId: draft.id, versionNumber: draft.versionNumber },
  });

  return getJourneyDetail(input.tenantId, journey.id);
}
