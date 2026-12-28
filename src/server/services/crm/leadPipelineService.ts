import crypto from 'node:crypto';
import { prisma } from '../../db/prisma';
import { HttpApiError } from '../../security/middleware';
import { writeAuditLog } from '../auditService';
import { resolveChannelAssignee } from './assignmentEngine';
import {
  buildCustomerPiiFields,
  computeBlindIndex,
  decryptPii,
  normalizeEmail,
  normalizePhone,
} from './piiCrypto';
import {
  ensureTenantNotificationTemplates,
  sendCrmTemplatedNotification,
} from './notificationDispatcher';
import type { NormalizedLeadInput } from './channelAdapterRegistry';

export const DEFAULT_CHANNEL_CATEGORIES = [
  { code: 'social_media', name: 'Sosial media', color: '#E1306C', sortOrder: 10 },
  { code: 'web_form', name: 'Veb-sayt forması', color: '#FF4E00', sortOrder: 20 },
  { code: 'phone_call', name: 'Telefon zəngi', color: '#10B981', sortOrder: 30 },
  { code: 'email', name: 'E-poçt', color: '#3B82F6', sortOrder: 40 },
  { code: 'messenger', name: 'Messencer', color: '#8B5CF6', sortOrder: 50 },
  { code: 'ads', name: 'Reklam', color: '#F59E0B', sortOrder: 60 },
  { code: 'referral', name: 'Tövsiyə', color: '#06B6D4', sortOrder: 70 },
  { code: 'walk_in', name: 'Ofisə gəliş', color: '#64748B', sortOrder: 80 },
];

export async function ensureTenantCrmDefaults(tenantId: string): Promise<void> {
  const existingCats = await prisma.crmChannelCategory.count({ where: { tenantId } });
  if (existingCats === 0) {
    await prisma.crmChannelCategory.createMany({
      data: DEFAULT_CHANNEL_CATEGORIES.map((c) => ({ ...c, tenantId, isActive: true })),
    });
  }
  await ensureTenantNotificationTemplates(tenantId);
}

function generateLeadCode(): string {
  const d = new Date();
  const y = String(d.getFullYear()).slice(-2);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MR-${y}${m}${day}-${rand}`;
}

function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function parseJsonObj(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function evaluateConditionObj(
  conditionJson: string | null | undefined,
  context: Record<string, unknown>
): boolean {
  const cond = parseJsonObj(conditionJson);
  const keys = Object.keys(cond);
  if (keys.length === 0) return true;

  for (const key of keys) {
    const expected = cond[key];
    const actual = context[key];
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      const ops = expected as Record<string, unknown>;
      const numActual = Number(actual);
      if (ops.gte !== undefined && !(numActual >= Number(ops.gte))) return false;
      if (ops.gt !== undefined && !(numActual > Number(ops.gt))) return false;
      if (ops.lte !== undefined && !(numActual <= Number(ops.lte))) return false;
      if (ops.lt !== undefined && !(numActual < Number(ops.lt))) return false;
      if (ops.eq !== undefined && String(actual ?? '') !== String(ops.eq)) return false;
      if (ops.neq !== undefined && String(actual ?? '') === String(ops.neq)) return false;
      if (ops.contains !== undefined) {
        if (!String(actual ?? '').toLowerCase().includes(String(ops.contains).toLowerCase())) {
          return false;
        }
      }
    } else if (String(actual ?? '') !== String(expected ?? '')) {
      return false;
    }
  }
  return true;
}

export async function findOrCreateCustomerForLead(input: {
  tenantId: string;
  channelId: string;
  normalized: NormalizedLeadInput;
}) {
  const { tenantId, channelId, normalized } = input;
  const phoneNorm = normalizePhone(normalized.phone);
  const emailNorm = normalizeEmail(normalized.email);
  const phoneBlindIndex = phoneNorm ? computeBlindIndex(tenantId, 'phone', phoneNorm) : null;
  const emailBlindIndex = emailNorm ? computeBlindIndex(tenantId, 'email', emailNorm) : null;

  let existing = null as Awaited<ReturnType<typeof prisma.crmCustomer.findFirst>>;
  let matchReason = '';

  if (phoneBlindIndex) {
    existing = await prisma.crmCustomer.findFirst({
      where: { tenantId, phoneBlindIndex, status: 'ACTIVE' },
    });
    if (existing) matchReason = 'PHONE';
  }
  if (!existing && emailBlindIndex) {
    existing = await prisma.crmCustomer.findFirst({
      where: { tenantId, emailBlindIndex, status: 'ACTIVE' },
    });
    if (existing) matchReason = 'EMAIL';
  }

  if (existing) {
    const conflicts: Record<string, { existing: string; incoming: string }> = {};
    if (normalized.firstName && existing.firstName && normalized.firstName !== existing.firstName) {
      conflicts.firstName = { existing: existing.firstName, incoming: normalized.firstName };
    }
    if (normalized.lastName && existing.lastName && normalized.lastName !== existing.lastName) {
      conflicts.lastName = { existing: existing.lastName, incoming: normalized.lastName };
    }
    if (normalized.companyName && existing.companyName && normalized.companyName !== existing.companyName) {
      conflicts.companyName = { existing: existing.companyName, incoming: normalized.companyName };
    }

    const existingEmailDec = decryptPii(existing.emailEncrypted);
    if (emailNorm && existingEmailDec && emailNorm !== existingEmailDec) {
      conflicts.email = { existing: existing.emailMasked, incoming: emailNorm };
    }
    const existingPhoneDec = decryptPii(existing.phoneEncrypted);
    if (phoneNorm && existingPhoneDec && phoneNorm !== existingPhoneDec) {
      conflicts.phone = { existing: existing.phoneMasked, incoming: phoneNorm };
    }

    // Fill missing empty fields automatically without clobbering existing data
    const patch: Record<string, unknown> = {};
    if (!existing.firstName && normalized.firstName) patch.firstName = normalized.firstName;
    if (!existing.lastName && normalized.lastName) patch.lastName = normalized.lastName;
    if (!existing.companyName && normalized.companyName) patch.companyName = normalized.companyName;

    const pii = buildCustomerPiiFields(tenantId, {
      phone: !existing.phoneEncrypted && phoneNorm ? phoneNorm : undefined,
      email: !existing.emailEncrypted && emailNorm ? emailNorm : undefined,
    });
    if (pii.phoneFields) Object.assign(patch, pii.phoneFields);
    if (pii.emailFields) Object.assign(patch, pii.emailFields);

    if (Object.keys(patch).length > 0) {
      existing = await prisma.crmCustomer.update({
        where: { id: existing.id },
        data: patch,
      });
    }

    return { customer: existing, matchedExisting: true, matchReason, conflicts };
  }

  const pii = buildCustomerPiiFields(tenantId, { phone: phoneNorm, email: emailNorm });
  const created = await prisma.crmCustomer.create({
    data: {
      tenantId,
      firstName: normalized.firstName || 'Naməlum',
      lastName: normalized.lastName || '',
      companyName: normalized.companyName || '',
      phoneEncrypted: pii.phoneFields?.phoneEncrypted ?? null,
      phoneMasked: pii.phoneFields?.phoneMasked ?? '',
      phoneBlindIndex: pii.phoneFields?.phoneBlindIndex ?? null,
      emailEncrypted: pii.emailFields?.emailEncrypted ?? null,
      emailMasked: pii.emailFields?.emailMasked ?? '',
      emailBlindIndex: pii.emailFields?.emailBlindIndex ?? null,
      notes: '',
      customFieldsJson: JSON.stringify(normalized.customFields ?? {}),
      primaryChannelId: channelId,
      status: 'ACTIVE',
    },
  });

  return { customer: created, matchedExisting: false, matchReason: '', conflicts: {} };
}

async function runAutomationsForEvent(input: {
  tenantId: string;
  leadId: string;
  versionId: string | null;
  stageId: string | null;
  triggerEvent: 'ON_LEAD_CREATED' | 'ON_STAGE_ENTER' | 'ON_STAGE_EXIT' | 'ON_TASK_OVERDUE';
  context: Record<string, unknown>;
  customerName: string;
  leadCode: string;
  channelName: string;
  stageTitle: string;
}) {
  if (!input.versionId) return;
  const rules = await prisma.crmAutomationRule.findMany({
    where: {
      tenantId: input.tenantId,
      versionId: input.versionId,
      triggerEvent: input.triggerEvent,
      isActive: true,
      OR: [{ stageId: null }, { stageId: input.stageId }],
    },
    orderBy: { sortOrder: 'asc' },
  });

  for (const rule of rules) {
    if (!evaluateConditionObj(rule.conditionJson, input.context)) continue;
    const cfg = parseJsonObj(rule.actionConfigJson);
    const now = new Date();

    if (rule.actionType === 'CHANGE_STATUS' && typeof cfg.status === 'string') {
      await prisma.crmLead.update({
        where: { id: input.leadId },
        data: { status: cfg.status },
      });
    } else if (rule.actionType === 'ASSIGN_USER' && typeof cfg.userId === 'string') {
      await prisma.crmLead.update({
        where: { id: input.leadId },
        data: { assignedUserId: cfg.userId },
      });
    } else if (rule.actionType === 'ESCALATE_SUPERVISOR') {
      const lead = await prisma.crmLead.findUnique({ where: { id: input.leadId } });
      if (lead?.supervisorUserId) {
        await sendCrmTemplatedNotification({
          tenantId: input.tenantId,
          templateKey: 'task_escalated',
          recipientUserId: lead.supervisorUserId,
          leadId: lead.id,
          channels: ['IN_APP', 'EMAIL'],
          vars: {
            customer_name: input.customerName,
            lead_code: input.leadCode,
            channel_name: input.channelName,
            stage_title: input.stageTitle,
            task_title: rule.name,
            due_at: now.toISOString().slice(0, 16).replace('T', ' '),
          },
          dedupeKey: `auto-esc:${rule.id}:${lead.id}:${Date.now()}`,
        });
      }
    } else if (rule.actionType === 'SEND_NOTIFICATION') {
      const lead = await prisma.crmLead.findUnique({ where: { id: input.leadId } });
      const targetUserId =
        typeof cfg.userId === 'string' && cfg.userId ? cfg.userId : lead?.assignedUserId;
      if (targetUserId) {
        const chList = Array.isArray(cfg.channels)
          ? (cfg.channels as Array<'IN_APP' | 'EMAIL' | 'TELEGRAM' | 'WHATSAPP' | 'SMS'>)
          : (['IN_APP'] as Array<'IN_APP'>);
        await sendCrmTemplatedNotification({
          tenantId: input.tenantId,
          templateKey: typeof cfg.templateKey === 'string' ? cfg.templateKey : 'lead_assigned',
          recipientUserId: targetUserId,
          leadId: input.leadId,
          channels: chList,
          vars: {
            customer_name: input.customerName,
            lead_code: input.leadCode,
            channel_name: input.channelName,
            stage_title: input.stageTitle,
            task_title: rule.name,
            due_at: now.toISOString().slice(0, 16).replace('T', ' '),
          },
          dedupeKey: `auto-notify:${rule.id}:${input.leadId}:${now.getTime()}`,
        });
      }
    } else if (rule.actionType === 'CREATE_TASK') {
      const lead = await prisma.crmLead.findUnique({ where: { id: input.leadId } });
      const dueMin = Number(cfg.dueMinutes) || 60;
      const dueAt = new Date(now.getTime() + dueMin * 60_000);
      const task = await prisma.crmWorkTask.create({
        data: {
          tenantId: input.tenantId,
          leadId: input.leadId,
          stageId: input.stageId,
          assignedUserId:
            typeof cfg.userId === 'string' && cfg.userId ? cfg.userId : lead?.assignedUserId ?? null,
          supervisorUserId: lead?.supervisorUserId ?? null,
          title: typeof cfg.title === 'string' && cfg.title ? cfg.title : rule.name,
          description: typeof cfg.description === 'string' ? cfg.description : '',
          status: 'OPEN',
          dueAt,
          createdAt: now,
          assignedAt: lead?.assignedUserId ? now : null,
        },
      });
      await prisma.crmTaskTimelineEvent.create({
        data: {
          tenantId: input.tenantId,
          taskId: task.id,
          eventType: 'CREATED',
          metaJson: JSON.stringify({ automationRuleId: rule.id }),
          occurredAt: now,
        },
      });
    }
  }
}

export async function createLeadFromNormalized(input: {
  tenantId: string;
  channelId: string;
  normalized: NormalizedLeadInput;
  actorUserId?: string | null;
  actorName?: string;
  actorRole?: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const channel = await prisma.crmChannel.findFirst({
    where: { id: input.channelId, tenantId: input.tenantId },
    include: {
      category: true,
      journey: true,
    },
  });
  if (!channel) {
    throw new HttpApiError(404, 'CHANNEL_NOT_FOUND', 'Kanal tapılmadı.');
  }

  const { customer, matchedExisting, matchReason, conflicts } = await findOrCreateCustomerForLead({
    tenantId: input.tenantId,
    channelId: channel.id,
    normalized: input.normalized,
  });

  // Resolve active journey version snapshot
  let journeyVersionId: string | null = null;
  let startStage: { id: string; title: string; slaMinutes: number; assigneeType: string; assigneeRefId: string | null } | null = null;

  if (channel.journey?.activeVersionId) {
    const version = await prisma.crmJourneyVersion.findUnique({
      where: { id: channel.journey.activeVersionId },
      include: { stages: { orderBy: { sortOrder: 'asc' } } },
    });
    if (version && version.status === 'ACTIVE') {
      journeyVersionId = version.id;
      startStage =
        version.stages.find((s) => s.stageType === 'START') ?? version.stages[0] ?? null;
    }
  }

  // Resolve assignee via channel rule (fixed / round-robin / least-load + schedule/leave/supervisor)
  const decision = await resolveChannelAssignee({
    tenantId: input.tenantId,
    channelId: channel.id,
    now,
  });

  // Override with explicit stage user if stage uses FIXED_USER
  let assignedUserId = decision.assignedUserId;
  if (startStage?.assigneeType === 'FIXED_USER' && startStage.assigneeRefId) {
    assignedUserId = startStage.assigneeRefId;
  }

  const lead = await prisma.crmLead.create({
    data: {
      tenantId: input.tenantId,
      leadCode: generateLeadCode(),
      customerId: customer.id,
      channelId: channel.id,
      categoryId: channel.categoryId,
      journeyId: channel.journeyId ?? null,
      journeyVersionId,
      currentStageId: startStage?.id ?? null,
      assignedUserId,
      supervisorUserId: decision.supervisorUserId,
      status: 'NEW',
      estimatedValue: input.normalized.estimatedValue || 0,
      currency: input.normalized.currency || 'AZN',
      summary: input.normalized.summary || '',
      payloadJson: JSON.stringify(input.normalized.rawPayload ?? {}),
      customFieldsJson: JSON.stringify(input.normalized.customFields ?? {}),
      createdAt: now,
    },
  });

  // If duplicate matched with conflicting fields, open a merge proposal for review
  if (matchedExisting && Object.keys(conflicts).length > 0) {
    await prisma.crmCustomerMergeProposal.create({
      data: {
        tenantId: input.tenantId,
        primaryCustomerId: customer.id,
        duplicateCustomerId: customer.id,
        leadId: lead.id,
        matchReason: matchReason || 'PHONE',
        diffJson: JSON.stringify(conflicts),
        status: 'PENDING',
      },
    });
  }

  if (startStage) {
    await prisma.crmLeadStageHistory.create({
      data: {
        tenantId: input.tenantId,
        leadId: lead.id,
        fromStageId: null,
        toStageId: startStage.id,
        fromStageTitle: '',
        toStageTitle: startStage.title,
        outcome: 'CREATED',
        changedByUserId: input.actorUserId ?? null,
        reason: `Kanal: ${channel.name} (${decision.reason})`,
        createdAt: now,
      },
    });
  }

  // Create initial immutable SLA work task
  const slaMinutes = startStage?.slaMinutes ?? 60;
  const dueAt = new Date(now.getTime() + slaMinutes * 60_000);
  const taskTitle = startStage
    ? `${startStage.title}: ${lead.leadCode}`
    : `Yeni müraciətə baxış: ${lead.leadCode}`;

  const task = await prisma.crmWorkTask.create({
    data: {
      tenantId: input.tenantId,
      leadId: lead.id,
      stageId: startStage?.id ?? null,
      assignedUserId,
      supervisorUserId: decision.supervisorUserId,
      title: taskTitle,
      description: input.normalized.summary || '',
      status: 'OPEN',
      dueAt,
      createdAt: now,
      assignedAt: assignedUserId ? now : null,
    },
  });

  await prisma.crmTaskTimelineEvent.createMany({
    data: [
      {
        tenantId: input.tenantId,
        taskId: task.id,
        eventType: 'CREATED',
        actorUserId: input.actorUserId ?? null,
        metaJson: JSON.stringify({ channelId: channel.id, leadCode: lead.leadCode }),
        occurredAt: now,
      },
      ...(assignedUserId
        ? [
            {
              tenantId: input.tenantId,
              taskId: task.id,
              eventType: 'ASSIGNED',
              actorUserId: input.actorUserId ?? null,
              metaJson: JSON.stringify({
                assignedUserId,
                reason: decision.reason,
                fallbackUsed: decision.fallbackUsed,
              }),
              occurredAt: now,
            },
          ]
        : []),
    ],
  });

  const customerName =
    [customer.firstName, customer.lastName].filter(Boolean).join(' ') ||
    customer.companyName ||
    'Müştəri';

  if (assignedUserId) {
    const notifResult = await sendCrmTemplatedNotification({
      tenantId: input.tenantId,
      templateKey: 'lead_assigned',
      recipientUserId: assignedUserId,
      leadId: lead.id,
      taskId: task.id,
      channels: ['IN_APP', 'EMAIL'],
      vars: {
        customer_name: customerName,
        lead_code: lead.leadCode,
        channel_name: channel.name,
        stage_title: startStage?.title || 'Yeni müraciət',
        task_title: taskTitle,
        due_at: dueAt.toISOString().slice(0, 16).replace('T', ' '),
      },
      dedupeKey: `crm-lead-assigned:${task.id}`,
    });

    if (notifResult.sentAt || notifResult.deliveredAt) {
      await prisma.crmWorkTask.update({
        where: { id: task.id },
        data: {
          notifiedAt: notifResult.sentAt ?? now,
          deliveredAt: notifResult.deliveredAt ?? null,
        },
      });
      await prisma.crmTaskTimelineEvent.create({
        data: {
          tenantId: input.tenantId,
          taskId: task.id,
          eventType: 'NOTIFICATION_SENT',
          metaJson: JSON.stringify({ deliveredCount: notifResult.deliveredCount }),
          occurredAt: notifResult.sentAt ?? now,
        },
      });
    }
  }

  await runAutomationsForEvent({
    tenantId: input.tenantId,
    leadId: lead.id,
    versionId: journeyVersionId,
    stageId: startStage?.id ?? null,
    triggerEvent: 'ON_LEAD_CREATED',
    context: {
      estimatedValue: lead.estimatedValue,
      currency: lead.currency,
      channelKey: channel.channelKey,
      categoryCode: channel.category.code,
      ...input.normalized.customFields,
    },
    customerName,
    leadCode: lead.leadCode,
    channelName: channel.name,
    stageTitle: startStage?.title || '',
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId ?? null,
    actorName: input.actorName || 'CRM Sistem',
    actorRole: input.actorRole || 'System',
    action: 'CRM_LEAD_CREATED',
    entityType: 'CrmLead',
    entityId: lead.id,
    after: {
      leadCode: lead.leadCode,
      channelId: channel.id,
      categoryId: channel.categoryId,
      assignedUserId,
      assignmentReason: decision.reason,
      matchedExistingCustomer: matchedExisting,
    },
  });

  return { lead, task, customer, assignmentDecision: decision, matchedExisting };
}

export async function advanceLeadStage(input: {
  tenantId: string;
  leadId: string;
  outcome?: string;
  targetStageId?: string;
  fieldUpdates?: Record<string, unknown>;
  lossReason?: string;
  reason?: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}) {
  const now = new Date();
  const lead = await prisma.crmLead.findFirst({
    where: { id: input.leadId, tenantId: input.tenantId },
    include: {
      customer: true,
      channel: true,
      currentStage: true,
      journeyVersion: {
        include: {
          stages: true,
          transitions: { orderBy: { priority: 'asc' } },
        },
      },
    },
  });
  if (!lead) {
    throw new HttpApiError(404, 'LEAD_NOT_FOUND', 'Müraciət tapılmadı.');
  }
  if (!lead.journeyVersion || !lead.currentStage) {
    throw new HttpApiError(
      400,
      'NO_ACTIVE_JOURNEY',
      'Bu müraciətə aktiv müştəri yolu bağlı deyil.'
    );
  }

  const currentStage = lead.currentStage;
  const existingCustom = parseJsonObj(lead.customFieldsJson);
  const mergedCustom = { ...existingCustom, ...(input.fieldUpdates ?? {}) };

  // Validate required fields for current stage before advancing
  const requiredFields = parseJsonArray(currentStage.requiredFieldsJson);
  for (const fieldKey of requiredFields) {
    const val =
      mergedCustom[fieldKey] ??
      (fieldKey === 'estimatedValue' ? lead.estimatedValue : undefined) ??
      (fieldKey === 'lossReason' ? input.lossReason : undefined);
    if (val === undefined || val === null || String(val).trim() === '') {
      throw new HttpApiError(
        422,
        'REQUIRED_FIELD_MISSING',
        `"${currentStage.title}" mərhələsindən keçmək üçün "${fieldKey}" sahəsi məcburidir.`
      );
    }
  }

  const outgoing = lead.journeyVersion.transitions.filter(
    (t) => t.fromStageId === currentStage.id
  );
  if (outgoing.length === 0) {
    throw new HttpApiError(
      400,
      'STAGE_HAS_NO_TRANSITION',
      'Bu mərhələdən növbəti keçid mövcud deyil.'
    );
  }

  const evalCtx = {
    estimatedValue: lead.estimatedValue,
    currency: lead.currency,
    outcome: input.outcome ?? '',
    ...mergedCustom,
  };

  let chosenEdge = input.targetStageId
    ? outgoing.find((e) => e.toStageId === input.targetStageId)
    : undefined;
  if (!chosenEdge && input.outcome) {
    chosenEdge = outgoing.find(
      (e) =>
        e.outcomeMatch &&
        e.outcomeMatch.toLowerCase() === input.outcome!.toLowerCase() &&
        evaluateConditionObj(e.conditionJson, evalCtx)
    );
  }
  if (!chosenEdge) {
    chosenEdge = outgoing.find((e) => evaluateConditionObj(e.conditionJson, evalCtx));
  }
  if (!chosenEdge) {
    throw new HttpApiError(
      422,
      'NO_MATCHING_TRANSITION',
      'Seçilmiş nəticə və şərtlərə uyğun keçid tapılmadı.'
    );
  }

  const nextStage = lead.journeyVersion.stages.find((s) => s.id === chosenEdge!.toStageId);
  if (!nextStage) {
    throw new HttpApiError(400, 'TARGET_STAGE_NOT_FOUND', 'Hədəf mərhələ tapılmadı.');
  }

  let newStatus = 'IN_PROGRESS';
  let closedAt: Date | null = lead.closedAt;
  if (nextStage.stageType === 'WON') {
    newStatus = 'WON';
    closedAt = now;
  } else if (nextStage.stageType === 'LOST') {
    newStatus = 'LOST';
    closedAt = now;
  }

  const updatedLead = await prisma.crmLead.update({
    where: { id: lead.id },
    data: {
      currentStageId: nextStage.id,
      status: newStatus,
      lossReason: newStatus === 'LOST' ? input.lossReason || input.reason || '' : lead.lossReason,
      customFieldsJson: JSON.stringify(mergedCustom),
      closedAt,
    },
  });

  await prisma.crmLeadStageHistory.create({
    data: {
      tenantId: input.tenantId,
      leadId: lead.id,
      fromStageId: currentStage.id,
      toStageId: nextStage.id,
      fromStageTitle: currentStage.title,
      toStageTitle: nextStage.title,
      outcome: input.outcome || chosenEdge.outcomeMatch || chosenEdge.label || '',
      changedByUserId: input.actorUserId,
      reason: input.reason || '',
      createdAt: now,
    },
  });

  // Close open tasks on previous stage (keeping immutable timestamps intact)
  const prevTasks = await prisma.crmWorkTask.findMany({
    where: {
      tenantId: input.tenantId,
      leadId: lead.id,
      stageId: currentStage.id,
      status: { in: ['OPEN', 'VIEWED', 'IN_PROGRESS'] },
    },
  });
  for (const t of prevTasks) {
    const startRef = t.startedAt ?? t.assignedAt ?? t.createdAt;
    const execSec = Math.max(0, Math.floor((now.getTime() - startRef.getTime()) / 1000));
    const delaySec =
      t.dueAt && now > t.dueAt
        ? Math.floor((now.getTime() - t.dueAt.getTime()) / 1000)
        : 0;
    await prisma.crmWorkTask.update({
      where: { id: t.id },
      data: {
        status: 'COMPLETED',
        completedAt: t.completedAt ?? now,
        executionSeconds: t.executionSeconds ?? execSec,
        delaySeconds: t.delaySeconds ?? delaySec,
        outcome: t.outcome || input.outcome || 'ADVANCED',
      },
    });
    await prisma.crmTaskTimelineEvent.create({
      data: {
        tenantId: input.tenantId,
        taskId: t.id,
        eventType: 'COMPLETED',
        actorUserId: input.actorUserId,
        metaJson: JSON.stringify({ advancedTo: nextStage.title }),
        occurredAt: now,
      },
    });
  }

  let newTask = null;
  if (nextStage.stageType !== 'WON' && nextStage.stageType !== 'LOST') {
    const nextAssignee =
      nextStage.assigneeType === 'FIXED_USER' && nextStage.assigneeRefId
        ? nextStage.assigneeRefId
        : lead.assignedUserId;
    const dueAt = new Date(now.getTime() + (nextStage.slaMinutes || 60) * 60_000);
    newTask = await prisma.crmWorkTask.create({
      data: {
        tenantId: input.tenantId,
        leadId: lead.id,
        stageId: nextStage.id,
        assignedUserId: nextAssignee,
        supervisorUserId: lead.supervisorUserId,
        title: `${nextStage.title}: ${lead.leadCode}`,
        status: 'OPEN',
        dueAt,
        createdAt: now,
        assignedAt: nextAssignee ? now : null,
      },
    });
    await prisma.crmTaskTimelineEvent.create({
      data: {
        tenantId: input.tenantId,
        taskId: newTask.id,
        eventType: 'CREATED',
        actorUserId: input.actorUserId,
        metaJson: JSON.stringify({ stageTitle: nextStage.title }),
        occurredAt: now,
      },
    });
  }

  const customerName =
    [lead.customer.firstName, lead.customer.lastName].filter(Boolean).join(' ') ||
    lead.customer.companyName ||
    'Müştəri';

  await runAutomationsForEvent({
    tenantId: input.tenantId,
    leadId: lead.id,
    versionId: lead.journeyVersionId,
    stageId: nextStage.id,
    triggerEvent: 'ON_STAGE_ENTER',
    context: evalCtx,
    customerName,
    leadCode: lead.leadCode,
    channelName: lead.channel.name,
    stageTitle: nextStage.title,
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'CRM_LEAD_STAGE_ADVANCED',
    entityType: 'CrmLead',
    entityId: lead.id,
    before: { stage: currentStage.title, status: lead.status },
    after: { stage: nextStage.title, status: newStatus, outcome: input.outcome },
  });

  return { lead: updatedLead, nextStage, task: newTask };
}

export async function recordTaskViewed(input: {
  tenantId: string;
  taskId: string;
  actorUserId: string;
}) {
  const now = new Date();
  const task = await prisma.crmWorkTask.findFirst({
    where: { id: input.taskId, tenantId: input.tenantId },
  });
  if (!task) {
    throw new HttpApiError(404, 'TASK_NOT_FOUND', 'Tapşırıq tapılmadı.');
  }
  // Immutable: firstViewedAt is ONLY recorded once!
  if (task.firstViewedAt) {
    return task;
  }
  const ref = task.assignedAt ?? task.createdAt;
  const reactionSeconds = Math.max(0, Math.floor((now.getTime() - ref.getTime()) / 1000));
  const updated = await prisma.crmWorkTask.update({
    where: { id: task.id },
    data: {
      firstViewedAt: now,
      reactionSeconds,
      status: task.status === 'OPEN' ? 'VIEWED' : task.status,
    },
  });
  await prisma.crmTaskTimelineEvent.create({
    data: {
      tenantId: input.tenantId,
      taskId: task.id,
      eventType: 'VIEWED',
      actorUserId: input.actorUserId,
      metaJson: JSON.stringify({ reactionSeconds }),
      occurredAt: now,
    },
  });
  return updated;
}

export async function recordTaskStarted(input: {
  tenantId: string;
  taskId: string;
  actorUserId: string;
}) {
  const now = new Date();
  const task = await prisma.crmWorkTask.findFirst({
    where: { id: input.taskId, tenantId: input.tenantId },
  });
  if (!task) {
    throw new HttpApiError(404, 'TASK_NOT_FOUND', 'Tapşırıq tapılmadı.');
  }
  if (task.startedAt) return task;
  const firstViewedAt = task.firstViewedAt ?? now;
  const reactionSeconds =
    task.reactionSeconds ??
    Math.max(0, Math.floor((firstViewedAt.getTime() - (task.assignedAt ?? task.createdAt).getTime()) / 1000));
  const updated = await prisma.crmWorkTask.update({
    where: { id: task.id },
    data: {
      firstViewedAt,
      reactionSeconds,
      startedAt: now,
      status: 'IN_PROGRESS',
    },
  });
  await prisma.crmTaskTimelineEvent.create({
    data: {
      tenantId: input.tenantId,
      taskId: task.id,
      eventType: 'STARTED',
      actorUserId: input.actorUserId,
      metaJson: '{}',
      occurredAt: now,
    },
  });
  await prisma.crmLead.updateMany({
    where: { id: task.leadId, tenantId: input.tenantId, status: 'NEW' },
    data: { status: 'IN_PROGRESS' },
  });
  return updated;
}

export async function recordTaskCompleted(input: {
  tenantId: string;
  taskId: string;
  actorUserId: string;
  outcome: string;
  workNote?: string;
  comment?: string;
}) {
  const now = new Date();
  const task = await prisma.crmWorkTask.findFirst({
    where: { id: input.taskId, tenantId: input.tenantId },
  });
  if (!task) {
    throw new HttpApiError(404, 'TASK_NOT_FOUND', 'Tapşırıq tapılmadı.');
  }
  if (task.completedAt) {
    throw new HttpApiError(409, 'TASK_ALREADY_COMPLETED', 'Bu tapşırıq artıq tamamlanıb (dəyişdirilə bilməz).');
  }
  const firstViewedAt = task.firstViewedAt ?? now;
  const startedAt = task.startedAt ?? now;
  const reactionSeconds =
    task.reactionSeconds ??
    Math.max(0, Math.floor((firstViewedAt.getTime() - (task.assignedAt ?? task.createdAt).getTime()) / 1000));
  const executionSeconds = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 1000));
  const delaySeconds =
    task.dueAt && now > task.dueAt
      ? Math.floor((now.getTime() - task.dueAt.getTime()) / 1000)
      : 0;

  const updated = await prisma.crmWorkTask.update({
    where: { id: task.id },
    data: {
      firstViewedAt,
      startedAt,
      completedAt: now,
      reactionSeconds,
      executionSeconds,
      delaySeconds,
      status: 'COMPLETED',
      outcome: input.outcome.trim().slice(0, 120),
      workNote: (input.workNote ?? '').trim().slice(0, 2000),
      comment: (input.comment ?? '').trim().slice(0, 2000),
    },
  });

  await prisma.crmTaskTimelineEvent.create({
    data: {
      tenantId: input.tenantId,
      taskId: task.id,
      eventType: 'COMPLETED',
      actorUserId: input.actorUserId,
      metaJson: JSON.stringify({
        outcome: updated.outcome,
        reactionSeconds,
        executionSeconds,
        delaySeconds,
      }),
      occurredAt: now,
    },
  });

  return updated;
}
