import { prisma } from '../../db/prisma';
import { decryptSecret } from '../../security/secretsVault';
import { dispatchNotification } from '../notificationService';

export type CrmNotifyChannel = 'IN_APP' | 'EMAIL' | 'TELEGRAM' | 'WHATSAPP' | 'SMS';

export interface NotificationContextVars {
  customer_name?: string;
  lead_code?: string;
  channel_name?: string;
  stage_title?: string;
  task_title?: string;
  due_at?: string;
  assignee_name?: string;
}

export function renderTemplateString(template: string, vars: NotificationContextVars): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = (vars as Record<string, string | undefined>)[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export async function ensureTenantNotificationTemplates(tenantId: string): Promise<void> {
  const defaults = [
    {
      templateKey: 'lead_assigned',
      channel: 'IN_APP',
      subject: 'Yeni müraciət təyin edildi: {{lead_code}}',
      bodyTemplate:
        '{{customer_name}} adlı müştəridən "{{channel_name}}" kanalı üzrə yeni müraciət ({{lead_code}}) sizə təyin edildi. Mərhələ: {{stage_title}}. Son icra vaxtı: {{due_at}}.',
    },
    {
      templateKey: 'lead_assigned',
      channel: 'EMAIL',
      subject: 'Yeni CRM müraciəti: {{lead_code}}',
      bodyTemplate:
        'Hörmətli {{assignee_name}},\n\n{{customer_name}} üzrə yeni müraciət ({{lead_code}}) sizə təyin olunub.\nKanal: {{channel_name}}\nMərhələ: {{stage_title}}\nSon icra: {{due_at}}',
    },
    {
      templateKey: 'task_reminder',
      channel: 'IN_APP',
      subject: 'Xatırlatma: {{task_title}}',
      bodyTemplate:
        '{{lead_code}} müraciəti üzrə tapşırığın icra müddəti yaxınlaşır ({{due_at}}). Zəhmət olmasa nəzərdən keçirin.',
    },
    {
      templateKey: 'task_escalated',
      channel: 'IN_APP',
      subject: 'Gecikmə eskalasiyası: {{lead_code}}',
      bodyTemplate:
        '{{lead_code}} müraciəti üzrə "{{task_title}}" tapşırığı gecikib (son vaxt: {{due_at}}). Məsul: {{assignee_name}}.',
    },
  ];

  for (const tpl of defaults) {
    await prisma.crmNotificationTemplate.upsert({
      where: {
        tenantId_templateKey_channel: {
          tenantId,
          templateKey: tpl.templateKey,
          channel: tpl.channel,
        },
      },
      update: {},
      create: {
        tenantId,
        templateKey: tpl.templateKey,
        channel: tpl.channel,
        subject: tpl.subject,
        bodyTemplate: tpl.bodyTemplate,
        isActive: true,
      },
    });
  }
}

async function resolveTelegramCredentials(): Promise<{
  token: string | null;
  defaultChatId: string | null;
}> {
  try {
    const row = await prisma.platformIntegrationSetting.findUnique({
      where: { providerKey: 'telegram' },
    });
    if (row && row.enabled && row.encryptedSecret) {
      const token = decryptSecret(row.encryptedSecret);
      let defaultChatId: string | null = null;
      try {
        const parsed = JSON.parse(row.configJson) as { defaultChatId?: string };
        defaultChatId = parsed.defaultChatId?.trim() || null;
      } catch {
        defaultChatId = null;
      }
      if (token) {
        return {
          token,
          defaultChatId: defaultChatId || process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim() || null,
        };
      }
    }
  } catch {
    // Fall back to environment variables if settings row cannot be read
  }

  return {
    token: process.env.TELEGRAM_BOT_TOKEN?.trim() || null,
    defaultChatId: process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim() || null,
  };
}

async function sendTelegramIfConfigured(input: {
  text: string;
  chatId?: string | null;
}): Promise<{ status: 'SENT' | 'SKIPPED' | 'FAILED'; messageId?: string; error?: string }> {
  const creds = await resolveTelegramCredentials();
  const token = creds.token;
  const chatId = input.chatId?.trim() || creds.defaultChatId;
  if (!token || !chatId) {
    return { status: 'SKIPPED', error: 'Telegram bot token və ya chat ID təyin edilməyib.' };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: input.text.slice(0, 4000) }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { message_id?: number };
      description?: string;
    };
    if (!res.ok || !data.ok) {
      return { status: 'FAILED', error: data.description || `HTTP ${res.status}` };
    }
    return { status: 'SENT', messageId: String(data.result?.message_id ?? '') };
  } catch (err) {
    return { status: 'FAILED', error: err instanceof Error ? err.message : 'Telegram xətası' };
  }
}

async function sendExternalWebhookAdapter(
  envUrl: string | undefined,
  payload: Record<string, unknown>
): Promise<{ status: 'SENT' | 'SKIPPED' | 'FAILED'; error?: string }> {
  if (!envUrl || !envUrl.trim()) {
    return { status: 'SKIPPED', error: 'Gateway URL konfiqurasiya edilməyib.' };
  }
  try {
    const res = await fetch(envUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { status: 'FAILED', error: `HTTP ${res.status}` };
    }
    return { status: 'SENT' };
  } catch (err) {
    return { status: 'FAILED', error: err instanceof Error ? err.message : 'Gateway xətası' };
  }
}

export async function sendCrmTemplatedNotification(input: {
  tenantId: string;
  templateKey: string;
  recipientUserId: string | null;
  leadId?: string | null;
  taskId?: string | null;
  channels?: CrmNotifyChannel[];
  vars: NotificationContextVars;
  dedupeKey: string;
}): Promise<{ deliveredCount: number; sentAt: Date | null; deliveredAt: Date | null }> {
  if (!input.recipientUserId) {
    return { deliveredCount: 0, sentAt: null, deliveredAt: null };
  }

  await ensureTenantNotificationTemplates(input.tenantId);

  const user = await prisma.userAccount.findFirst({
    where: { id: input.recipientUserId, tenantId: input.tenantId },
    select: { id: true, fullName: true, email: true },
  });
  if (!user) {
    return { deliveredCount: 0, sentAt: null, deliveredAt: null };
  }

  const vars: NotificationContextVars = {
    ...input.vars,
    assignee_name: input.vars.assignee_name || user.fullName,
  };

  const targetChannels: CrmNotifyChannel[] = input.channels?.length
    ? input.channels
    : ['IN_APP', 'EMAIL'];

  const templates = await prisma.crmNotificationTemplate.findMany({
    where: {
      tenantId: input.tenantId,
      templateKey: input.templateKey,
      isActive: true,
    },
  });

  const tplByChannel = new Map<string, (typeof templates)[number]>();
  for (const t of templates) tplByChannel.set(t.channel, t);

  let deliveredCount = 0;
  let firstSentAt: Date | null = null;
  let firstDeliveredAt: Date | null = null;

  for (const ch of targetChannels) {
    const tpl = tplByChannel.get(ch) ?? tplByChannel.get('IN_APP');
    const subject = renderTemplateString(
      tpl?.subject || 'CRM Bildirişi: {{lead_code}}',
      vars
    );
    const body = renderTemplateString(
      tpl?.bodyTemplate || '{{lead_code}} üzrə yeni bildiriş.',
      vars
    );

    const now = new Date();
    let status = 'QUEUED';
    let providerMessageId: string | null = null;
    let errorMessage: string | null = null;
    let sentAt: Date | null = now;
    let deliveredAt: Date | null = null;

    if (ch === 'IN_APP') {
      const res = await dispatchNotification({
        tenantId: input.tenantId,
        userId: user.id,
        recipientEmail: null,
        type: `CRM_${input.templateKey.toUpperCase()}`,
        title: subject,
        message: body,
        channel: 'IN_APP',
        dedupeKey: `${input.dedupeKey}:IN_APP:${user.id}`,
        metadata: { leadId: input.leadId, taskId: input.taskId },
      });
      status = 'DELIVERED';
      deliveredAt = now;
      providerMessageId = res.id ?? null;
      deliveredCount++;
    } else if (ch === 'EMAIL') {
      const res = await dispatchNotification({
        tenantId: input.tenantId,
        userId: user.id,
        recipientEmail: user.email,
        type: `CRM_${input.templateKey.toUpperCase()}`,
        title: subject,
        message: body,
        channel: 'EMAIL',
        dedupeKey: `${input.dedupeKey}:EMAIL:${user.id}`,
        metadata: { leadId: input.leadId, taskId: input.taskId },
      });
      if (res.emailStatus === 'SENT') {
        status = 'DELIVERED';
        deliveredAt = now;
        deliveredCount++;
      } else if (res.emailStatus === 'FAILED') {
        status = 'FAILED';
        errorMessage = 'SMTP göndəriş xətası';
      } else {
        status = 'SKIPPED';
        sentAt = null;
        errorMessage = 'SMTP aktiv deyil';
      }
    } else if (ch === 'TELEGRAM') {
      const tg = await sendTelegramIfConfigured({ text: `${subject}\n\n${body}` });
      status = tg.status === 'SENT' ? 'DELIVERED' : tg.status;
      providerMessageId = tg.messageId ?? null;
      errorMessage = tg.error ?? null;
      if (tg.status === 'SENT') {
        deliveredAt = now;
        deliveredCount++;
      } else if (tg.status === 'SKIPPED') {
        sentAt = null;
      }
    } else if (ch === 'WHATSAPP') {
      const wa = await sendExternalWebhookAdapter(process.env.CRM_WHATSAPP_WEBHOOK_URL, {
        toUserId: user.id,
        subject,
        body,
        leadId: input.leadId,
      });
      status = wa.status === 'SENT' ? 'DELIVERED' : wa.status;
      errorMessage = wa.error ?? null;
      if (wa.status === 'SENT') {
        deliveredAt = now;
        deliveredCount++;
      } else if (wa.status === 'SKIPPED') {
        sentAt = null;
      }
    } else if (ch === 'SMS') {
      const sms = await sendExternalWebhookAdapter(process.env.CRM_SMS_WEBHOOK_URL, {
        toUserId: user.id,
        text: body,
        leadId: input.leadId,
      });
      status = sms.status === 'SENT' ? 'DELIVERED' : sms.status;
      errorMessage = sms.error ?? null;
      if (sms.status === 'SENT') {
        deliveredAt = now;
        deliveredCount++;
      } else if (sms.status === 'SKIPPED') {
        sentAt = null;
      }
    }

    if (sentAt && !firstSentAt) firstSentAt = sentAt;
    if (deliveredAt && !firstDeliveredAt) firstDeliveredAt = deliveredAt;

    await prisma.crmNotificationDelivery.create({
      data: {
        tenantId: input.tenantId,
        taskId: input.taskId ?? null,
        leadId: input.leadId ?? null,
        recipientUserId: user.id,
        templateId: tpl?.id ?? null,
        channel: ch,
        status,
        providerMessageId,
        errorMessage,
        sentAt,
        deliveredAt,
      },
    });
  }

  return { deliveredCount, sentAt: firstSentAt, deliveredAt: firstDeliveredAt };
}

export async function runCrmSlaSweeper(now = new Date()): Promise<{
  remindersSent: number;
  escalationsSent: number;
}> {
  let remindersSent = 0;
  let escalationsSent = 0;

  const openTasks = await prisma.crmWorkTask.findMany({
    where: {
      status: { in: ['OPEN', 'VIEWED', 'IN_PROGRESS'] },
      dueAt: { not: null },
    },
    include: {
      lead: {
        include: {
          customer: { select: { firstName: true, lastName: true, companyName: true } },
          channel: { select: { name: true } },
          currentStage: { select: { title: true } },
        },
      },
    },
    take: 200,
  });

  for (const task of openTasks) {
    if (!task.dueAt) continue;
    const customerName =
      [task.lead.customer.firstName, task.lead.customer.lastName].filter(Boolean).join(' ') ||
      task.lead.customer.companyName ||
      'Müştəri';

    const vars: NotificationContextVars = {
      customer_name: customerName,
      lead_code: task.lead.leadCode,
      channel_name: task.lead.channel.name,
      stage_title: task.lead.currentStage?.title || '',
      task_title: task.title,
      due_at: task.dueAt.toISOString().slice(0, 16).replace('T', ' '),
    };

    const msUntilDue = task.dueAt.getTime() - now.getTime();

    // Reminder when within 15 minutes of due date and not yet reminded
    if (msUntilDue > 0 && msUntilDue <= 15 * 60_000 && !task.reminderSentAt && task.assignedUserId) {
      await sendCrmTemplatedNotification({
        tenantId: task.tenantId,
        templateKey: 'task_reminder',
        recipientUserId: task.assignedUserId,
        leadId: task.leadId,
        taskId: task.id,
        channels: ['IN_APP', 'EMAIL'],
        vars,
        dedupeKey: `crm-reminder:${task.id}`,
      });
      await prisma.crmWorkTask.update({
        where: { id: task.id },
        data: { reminderSentAt: now },
      });
      await prisma.crmTaskTimelineEvent.create({
        data: {
          tenantId: task.tenantId,
          taskId: task.id,
          eventType: 'REMINDER_SENT',
          metaJson: JSON.stringify({ dueAt: task.dueAt.toISOString() }),
          occurredAt: now,
        },
      });
      remindersSent++;
    }

    // Escalation when overdue
    if (msUntilDue < 0 && !task.isEscalated) {
      const targetUser = task.supervisorUserId || task.assignedUserId;
      if (targetUser) {
        await sendCrmTemplatedNotification({
          tenantId: task.tenantId,
          templateKey: 'task_escalated',
          recipientUserId: targetUser,
          leadId: task.leadId,
          taskId: task.id,
          channels: ['IN_APP', 'EMAIL'],
          vars,
          dedupeKey: `crm-escalate:${task.id}`,
        });
      }
      const delaySec = Math.max(0, Math.floor((now.getTime() - task.dueAt.getTime()) / 1000));
      await prisma.crmWorkTask.update({
        where: { id: task.id },
        data: { isEscalated: true, delaySeconds: delaySec },
      });
      await prisma.crmTaskTimelineEvent.create({
        data: {
          tenantId: task.tenantId,
          taskId: task.id,
          eventType: 'ESCALATED',
          metaJson: JSON.stringify({ delaySeconds: delaySec, supervisorUserId: task.supervisorUserId }),
          occurredAt: now,
        },
      });
      escalationsSent++;
    }
  }

  return { remindersSent, escalationsSent };
}
