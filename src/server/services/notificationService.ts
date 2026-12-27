import nodemailer from 'nodemailer';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { decryptSecret } from '../security/secretsVault';
import {
  DEFAULT_SMTP_CONFIG,
  isBlockedMetadataHost,
} from '../../modules/platform-settings/services/settingsValidation';
import type { SmtpConfig } from '../../modules/platform-settings/types';

export interface CreateNotificationInput {
  tenantId?: string | null;
  userId?: string | null;
  recipientEmail?: string | null;
  type: string;
  title: string;
  message: string;
  channel?: 'IN_APP' | 'EMAIL' | 'BOTH';
  dedupeKey: string;
  metadata?: Record<string, unknown>;
}

async function loadActiveSmtpConfig(): Promise<{
  config: SmtpConfig;
  password: string | null;
} | null> {
  const row = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: 'smtp' },
  });
  if (!row || !row.enabled) return null;

  let parsed: Partial<SmtpConfig> = {};
  try {
    parsed = JSON.parse(row.configJson) as Partial<SmtpConfig>;
  } catch {
    return null;
  }

  const config: SmtpConfig = { ...DEFAULT_SMTP_CONFIG, ...parsed };
  if (!config.host || !config.fromEmail || isBlockedMetadataHost(config.host)) {
    return null;
  }

  return {
    config,
    password: decryptSecret(row.encryptedSecret),
  };
}

async function sendSmtpEmailIfConfigured(input: {
  to: string;
  subject: string;
  text: string;
}): Promise<'SENT' | 'SKIPPED' | 'FAILED'> {
  const smtp = await loadActiveSmtpConfig();
  if (!smtp) return 'SKIPPED';

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.config.host,
      port: smtp.config.port,
      secure: smtp.config.encryption === 'ssl' || smtp.config.port === 465,
      requireTLS: smtp.config.encryption === 'tls',
      auth:
        smtp.config.username && smtp.password
          ? { user: smtp.config.username, pass: smtp.password }
          : undefined,
      connectionTimeout: 6000,
      greetingTimeout: 6000,
      socketTimeout: 8000,
    });

    const fromHeader = smtp.config.fromName
      ? `"${smtp.config.fromName.replace(/["\r\n]/g, '')}" <${smtp.config.fromEmail}>`
      : smtp.config.fromEmail;

    await transporter.sendMail({
      from: fromHeader,
      to: input.to,
      subject: input.subject.replace(/[\r\n]/g, ' ').slice(0, 180),
      text: input.text,
    });

    return 'SENT';
  } catch {
    return 'FAILED';
  }
}

export async function dispatchNotification(
  input: CreateNotificationInput
): Promise<{ created: boolean; emailStatus: string; id?: string }> {
  await bootstrapDatabase();

  const existing = await prisma.notificationEvent.findUnique({
    where: { dedupeKey: input.dedupeKey },
  });
  if (existing) {
    return { created: false, emailStatus: existing.emailStatus, id: existing.id };
  }

  const channel = input.channel ?? 'BOTH';
  let emailStatus: 'PENDING' | 'SENT' | 'SKIPPED' | 'FAILED' = 'SKIPPED';

  if ((channel === 'EMAIL' || channel === 'BOTH') && input.recipientEmail) {
    emailStatus = await sendSmtpEmailIfConfigured({
      to: input.recipientEmail,
      subject: input.title,
      text: input.message,
    });
  }

  const created = await prisma.notificationEvent.create({
    data: {
      tenantId: input.tenantId ?? null,
      userId: input.userId ?? null,
      type: input.type,
      title: input.title.slice(0, 191),
      message: input.message.slice(0, 2000),
      channel,
      emailStatus,
      dedupeKey: input.dedupeKey.slice(0, 191),
      metadataJson: JSON.stringify(input.metadata ?? {}),
    },
  });

  return { created: true, emailStatus, id: created.id };
}

export async function listNotificationsForUser(input: {
  userId: string;
  tenantId: string | null;
  role: string;
  unreadOnly?: boolean;
  limit?: number;
}) {
  await bootstrapDatabase();

  const where: Record<string, unknown> = {};
  if (input.role === 'SuperAdmin') {
    where.OR = [{ userId: input.userId }, { tenantId: null }];
  } else if (input.tenantId) {
    where.OR = [
      { userId: input.userId },
      { tenantId: input.tenantId, userId: null },
    ];
  } else {
    where.userId = input.userId;
  }

  if (input.unreadOnly) {
    where.readAt = null;
  }

  const take = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const [items, unreadCount] = await Promise.all([
    prisma.notificationEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
    }),
    prisma.notificationEvent.count({
      where: { ...where, readAt: null },
    }),
  ]);

  return {
    unreadCount,
    items: items.map((n) => ({
      id: n.id,
      tenantId: n.tenantId,
      type: n.type,
      title: n.title,
      message: n.message,
      channel: n.channel,
      emailStatus: n.emailStatus,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

export async function markNotificationRead(input: {
  notificationId: string;
  userId: string;
  tenantId: string | null;
  role: string;
}): Promise<boolean> {
  await bootstrapDatabase();
  const row = await prisma.notificationEvent.findUnique({
    where: { id: input.notificationId },
  });
  if (!row) return false;

  const canAccess =
    input.role === 'SuperAdmin' ||
    row.userId === input.userId ||
    (input.tenantId && row.tenantId === input.tenantId && !row.userId);
  if (!canAccess) return false;

  if (!row.readAt) {
    await prisma.notificationEvent.update({
      where: { id: row.id },
      data: { readAt: new Date() },
    });
  }
  return true;
}

export async function markAllNotificationsRead(input: {
  userId: string;
  tenantId: string | null;
  role: string;
}): Promise<number> {
  await bootstrapDatabase();
  const where: Record<string, unknown> = { readAt: null };
  if (input.role === 'SuperAdmin') {
    where.OR = [{ userId: input.userId }, { tenantId: null }];
  } else if (input.tenantId) {
    where.OR = [
      { userId: input.userId },
      { tenantId: input.tenantId, userId: null },
    ];
  } else {
    where.userId = input.userId;
  }

  const res = await prisma.notificationEvent.updateMany({
    where,
    data: { readAt: new Date() },
  });
  return res.count;
}
