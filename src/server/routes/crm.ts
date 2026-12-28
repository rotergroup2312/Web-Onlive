import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { Router, type Request } from 'express';
import Busboy from 'busboy';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import {
  HttpApiError,
  createRateLimiter,
  csrfProtection,
} from '../security/middleware';
import {
  getAuthSession,
  requireAuthSession,
  requireSaasPermission,
  requireTenantMember,
  requireWritableSubscription,
  type AuthSessionContext,
} from '../services/saasPermissionService';
import { extractRequestMeta, writeAuditLog } from '../services/auditService';
import {
  getChannelAdapter,
  listChannelAdapters,
} from '../services/crm/channelAdapterRegistry';
import {
  advanceLeadStage,
  createLeadFromNormalized,
  ensureTenantCrmDefaults,
  recordTaskCompleted,
  recordTaskStarted,
  recordTaskViewed,
} from '../services/crm/leadPipelineService';
import {
  enqueueLeadIngestJob,
  processSingleIngestJob,
  retryIngestJobManually,
} from '../services/crm/leadQueueService';
import {
  createCrmCustomer,
  deleteCustomerAttachment,
  getCrmCustomerDetail,
  listCrmCustomers,
  mergeCustomers,
  revealCustomerPii,
  saveCustomerAttachment,
  updateCrmCustomer,
} from '../services/crm/customerService';
import {
  createDraftFromVersion,
  createJourney,
  getJourneyDetail,
  listJourneys,
  publishJourneyDraft,
  saveJourneyDraft,
  validateJourneyVersion,
} from '../services/crm/journeyService';
import {
  buildCrmReportSummary,
  generateCrmReportPdf,
  generateCrmReportXlsx,
} from '../services/crm/crmReportService';
import {
  DEFAULT_WEEKLY_HOURS,
  parseWeeklyHours,
} from '../services/crm/assignmentEngine';
import { ensureTenantNotificationTemplates } from '../services/crm/notificationDispatcher';
import { decryptPii, encryptPii } from '../services/crm/piiCrypto';

function resolveTenantId(actor: AuthSessionContext, req: Request): string {
  if (actor.tenantId) return actor.tenantId;
  if (actor.role === 'SuperAdmin') {
    const candidate =
      (typeof req.query.tenantId === 'string' && req.query.tenantId.trim()) ||
      req.header('x-crm-tenant-id')?.trim();
    if (candidate) return candidate;
  }
  throw new HttpApiError(
    400,
    'TENANT_REQUIRED',
    'CRM əməliyyatı üçün aktiv təşkilat (tenant) seçilməlidir.'
  );
}

function getRawBody(req: Request): string {
  const attached = (req as Request & { rawBody?: string }).rawBody;
  if (typeof attached === 'string') return attached;
  return JSON.stringify(req.body ?? {});
}

async function readMultipartSingleFile(
  req: Request,
  maxBytes = 10 * 1024 * 1024
): Promise<{ fileName: string; mimeType: string; buffer: Buffer } | null> {
  return new Promise((resolve, reject) => {
    let bb: ReturnType<typeof Busboy>;
    try {
      bb = Busboy({ headers: req.headers, limits: { fileSize: maxBytes, files: 1 } });
    } catch (err) {
      reject(err);
      return;
    }
    let result: { fileName: string; mimeType: string; buffer: Buffer } | null = null;
    let oversized = false;
    bb.on('file', (_field, stream, info) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('limit', () => {
        oversized = true;
      });
      stream.on('end', () => {
        if (!oversized) {
          result = {
            fileName: info.filename || 'upload.bin',
            mimeType: info.mimeType || 'application/octet-stream',
            buffer: Buffer.concat(chunks),
          };
        }
      });
    });
    bb.on('error', reject);
    bb.on('finish', () => {
      if (oversized) {
        reject(new HttpApiError(413, 'FILE_TOO_LARGE', 'Fayl ölçüsü 10 MB limitini aşır.'));
        return;
      }
      resolve(result);
    });
    req.pipe(bb);
  });
}

function parseCsvSimple(text: string): Array<Record<string, string>> {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().trim());
  return lines.slice(1).map((line) => {
    const cols = splitLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = cols[idx] ?? '';
    });
    return obj;
  });
}

async function parseImportRows(
  fileName: string,
  buffer: Buffer
): Promise<Array<Record<string, unknown>>> {
  if (fileName.toLowerCase().endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const headers: string[] = [];
    const rows: Array<Record<string, unknown>> = [];
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.eachCell((cell, colNumber) => {
          headers[colNumber] = String(cell.value ?? '').trim().toLowerCase();
        });
      } else {
        const obj: Record<string, unknown> = {};
        let hasValue = false;
        row.eachCell((cell, colNumber) => {
          const key = headers[colNumber];
          if (key) {
            const val = cell.text?.trim() ?? String(cell.value ?? '').trim();
            if (val) hasValue = true;
            obj[key] = val;
          }
        });
        if (hasValue) rows.push(obj);
      }
    });
    return rows;
  }
  return parseCsvSimple(buffer.toString('utf8'));
}

export function createCrmPublicRouter(): Router {
  const router = Router();
  const publicLimiter = createRateLimiter(120, 60_000);

  // Public HMAC-signed webhook endpoint
  router.post('/webhooks/crm/:channelKey', publicLimiter, async (req, res, next) => {
    try {
      const channelKey = req.params.channelKey.trim();
      const channel = await prisma.crmChannel.findFirst({
        where: { channelKey, isActive: true },
      });
      if (!channel) {
        res.status(404).json({ error: 'CHANNEL_NOT_FOUND', message: 'Aktiv kanal tapılmadı.' });
        return;
      }

      const rawBody = getRawBody(req);
      const adapter = getChannelAdapter(channel.adapterType);
      const secret = decryptPii(channel.webhookSecretEnc) || '';
      const hasSigVerifier = typeof adapter.verifySignature === 'function';
      const sigHeader = req.header('x-crm-signature') ?? req.header('x-hub-signature-256');
      let signatureValid = true;
      if (secret && (hasSigVerifier || sigHeader)) {
        signatureValid = adapter.verifySignature
          ? adapter.verifySignature(rawBody, req.headers, secret)
          : false;
      }

      const idempotencyKey =
        req.header('x-idempotency-key')?.trim() ||
        req.header('idempotency-key')?.trim() ||
        (typeof req.body?.externalId === 'string' && req.body.externalId) ||
        (typeof req.body?.external_id === 'string' && req.body.external_id) ||
        crypto.createHash('sha256').update(`${channel.id}:${rawBody}`).digest('hex').slice(0, 32);

      const { job, duplicate } = await enqueueLeadIngestJob({
        tenantId: channel.tenantId,
        channelId: channel.id,
        sourceType: 'webhook',
        rawPayload: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >,
        headers: {
          'x-crm-signature': sigHeader ? '[present]' : '',
          'user-agent': req.header('user-agent') || '',
        },
        idempotencyKey,
        signatureValid,
      });

      if (!signatureValid) {
        if (!duplicate) {
          await prisma.crmLeadIngestJob.update({
            where: { id: job.id },
            data: { status: 'DEAD_LETTER', lastError: 'HMAC-SHA256 imzası etibarsızdır.' },
          });
        }
        res.status(401).json({
          error: 'INVALID_SIGNATURE',
          message: 'Webhook imzası etibarsızdır. Sorğu loqa yazıldı.',
          jobId: job.id,
        });
        return;
      }

      const processed = duplicate
        ? { status: job.status, leadId: job.createdLeadId ?? undefined }
        : await processSingleIngestJob(job.id);

      res.status(duplicate ? 200 : 202).json({
        accepted: true,
        duplicate,
        jobId: job.id,
        status: processed.status,
        leadId: processed.leadId ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  // Public web-form lead submission endpoint
  router.post('/public/crm/forms/:channelKey', publicLimiter, async (req, res, next) => {
    try {
      const channelKey = req.params.channelKey.trim();
      const channel = await prisma.crmChannel.findFirst({
        where: { channelKey, isActive: true },
      });
      if (!channel) {
        res.status(404).json({ error: 'CHANNEL_NOT_FOUND', message: 'Aktiv forma kanalı tapılmadı.' });
        return;
      }

      const { job, duplicate } = await enqueueLeadIngestJob({
        tenantId: channel.tenantId,
        channelId: channel.id,
        sourceType: 'api',
        rawPayload: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >,
        idempotencyKey:
          req.header('x-idempotency-key')?.trim() || undefined,
        signatureValid: true,
      });

      const processed = duplicate
        ? { status: job.status, leadId: job.createdLeadId ?? undefined }
        : await processSingleIngestJob(job.id);

      res.status(duplicate ? 200 : 201).json({
        accepted: true,
        duplicate,
        jobId: job.id,
        status: processed.status,
        leadId: processed.leadId ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createCrmRouter(): Router {
  const router = Router();
  const writeLimiter = createRateLimiter(100, 60_000);

  router.use('/crm', requireAuthSession, requireTenantMember);

  // --- Team helper (assignees list for dropdowns inside CRM) ---
  router.get('/crm/team-members', async (req, res, next) => {
    try {
      const actor = getAuthSession(req);
      const tenantId = resolveTenantId(actor, req);
      const users = await prisma.userAccount.findMany({
        where: { tenantId, isActive: true },
        orderBy: { fullName: 'asc' },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          title: true,
        },
      });
      res.json({ items: users });
    } catch (err) {
      next(err);
    }
  });

  // --- Adapter Registry ---
  router.get('/crm/adapters', async (_req, res) => {
    res.json({ items: listChannelAdapters() });
  });

  // --- Channel Categories ---
  router.get(
    '/crm/channel-categories',
    requireSaasPermission('crm:channels:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        await ensureTenantCrmDefaults(tenantId);
        const items = await prisma.crmChannelCategory.findMany({
          where: { tenantId },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          include: { _count: { select: { channels: true, leads: true } } },
        });
        res.json({
          items: items.map((c) => ({
            id: c.id,
            code: c.code,
            name: c.name,
            color: c.color,
            sortOrder: c.sortOrder,
            isActive: c.isActive,
            channelsCount: c._count.channels,
            leadsCount: c._count.leads,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/channel-categories',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            name: z.string().min(2).max(80),
            code: z.string().min(2).max(60).optional(),
            color: z.string().max(20).optional(),
            sortOrder: z.number().int().optional(),
          })
          .parse(req.body);
        const code = (
          body.code ||
          body.name
            .toLowerCase()
            .replace(/ə/g, 'e')
            .replace(/ı/g, 'i')
            .replace(/ğ/g, 'g')
            .replace(/ş/g, 's')
            .replace(/ç/g, 'c')
            .replace(/ö/g, 'o')
            .replace(/ü/g, 'u')
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '')
        ).slice(0, 60);
        const item = await prisma.crmChannelCategory.create({
          data: {
            tenantId,
            code: code || `cat_${Date.now()}`,
            name: body.name.trim(),
            color: body.color || '#FF4E00',
            sortOrder: body.sortOrder ?? 100,
            isActive: true,
          },
        });
        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/crm/channel-categories/:id',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            name: z.string().min(2).max(80).optional(),
            color: z.string().max(20).optional(),
            isActive: z.boolean().optional(),
            sortOrder: z.number().int().optional(),
          })
          .parse(req.body);
        const existing = await prisma.crmChannelCategory.findFirst({
          where: { id: req.params.id, tenantId },
        });
        if (!existing) throw new HttpApiError(404, 'CATEGORY_NOT_FOUND', 'Kateqoriya tapılmadı.');
        const item = await prisma.crmChannelCategory.update({
          where: { id: existing.id },
          data: body,
        });
        res.json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/crm/channel-categories/:id',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:delete'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const existing = await prisma.crmChannelCategory.findFirst({
          where: { id: req.params.id, tenantId },
          include: { _count: { select: { channels: true } } },
        });
        if (!existing) throw new HttpApiError(404, 'CATEGORY_NOT_FOUND', 'Kateqoriya tapılmadı.');
        if (existing._count.channels > 0) {
          throw new HttpApiError(
            409,
            'CATEGORY_IN_USE',
            'Bu kateqoriyaya bağlı kanallar olduğu üçün silinə bilməz.'
          );
        }
        await prisma.crmChannelCategory.delete({ where: { id: existing.id } });
        res.json({ deleted: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Channels ---
  router.get(
    '/crm/channels',
    requireSaasPermission('crm:channels:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        await ensureTenantCrmDefaults(tenantId);
        const channels = await prisma.crmChannel.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          include: {
            category: true,
            journey: { select: { id: true, name: true, activeVersionId: true } },
            assignmentRule: true,
            _count: { select: { leads: true, ingestJobs: true } },
          },
        });
        res.json({
          items: channels.map((ch) => ({
            id: ch.id,
            channelKey: ch.channelKey,
            name: ch.name,
            description: ch.description,
            categoryId: ch.categoryId,
            category: ch.category,
            adapterType: ch.adapterType,
            connectionMode: ch.connectionMode,
            configJson: ch.configJson,
            hasWebhookSecret: Boolean(ch.webhookSecretEnc),
            journeyId: ch.journeyId,
            journey: ch.journey,
            isActive: ch.isActive,
            webhookUrl: `/api/webhooks/crm/${ch.channelKey}`,
            publicFormUrl: `/api/public/crm/forms/${ch.channelKey}`,
            assignmentRule: ch.assignmentRule
              ? {
                  strategy: ch.assignmentRule.strategy,
                  fixedAssigneeId: ch.assignmentRule.fixedAssigneeId,
                  supervisorUserId: ch.assignmentRule.supervisorUserId,
                  assigneePool: safeJsonArray(ch.assignmentRule.assigneePoolJson),
                  respectSchedule: ch.assignmentRule.respectSchedule,
                  respectLeave: ch.assignmentRule.respectLeave,
                }
              : null,
            leadsCount: ch._count.leads,
            ingestJobsCount: ch._count.ingestJobs,
            createdAt: ch.createdAt.toISOString(),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/channels',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            name: z.string().min(2).max(120),
            description: z.string().max(400).optional(),
            categoryId: z.string().min(1),
            adapterType: z.string().min(1).default('manual'),
            connectionMode: z.enum(['manual', 'api', 'webhook', 'import']).default('manual'),
            journeyId: z.string().nullable().optional(),
            configJson: z.string().optional(),
            isActive: z.boolean().optional(),
            assignmentRule: z
              .object({
                strategy: z.enum(['fixed', 'round_robin', 'least_load']).default('fixed'),
                fixedAssigneeId: z.string().nullable().optional(),
                supervisorUserId: z.string().nullable().optional(),
                assigneePool: z.array(z.string()).optional(),
                respectSchedule: z.boolean().optional(),
                respectLeave: z.boolean().optional(),
              })
              .optional(),
          })
          .parse(req.body);

        const category = await prisma.crmChannelCategory.findFirst({
          where: { id: body.categoryId, tenantId },
        });
        if (!category) throw new HttpApiError(404, 'CATEGORY_NOT_FOUND', 'Kateqoriya tapılmadı.');

        const channelKey = `ch_${crypto.randomBytes(5).toString('hex')}`;
        const rawSecret = crypto.randomBytes(24).toString('hex');
        const created = await prisma.crmChannel.create({
          data: {
            tenantId,
            categoryId: body.categoryId,
            channelKey,
            name: body.name.trim(),
            description: (body.description ?? '').trim(),
            adapterType: body.adapterType,
            connectionMode: body.connectionMode,
            configJson: body.configJson || '{}',
            webhookSecretEnc: encryptPii(rawSecret),
            journeyId: body.journeyId || null,
            isActive: body.isActive ?? true,
            assignmentRule: body.assignmentRule
              ? {
                  create: {
                    tenantId,
                    strategy: body.assignmentRule.strategy,
                    fixedAssigneeId: body.assignmentRule.fixedAssigneeId || null,
                    supervisorUserId: body.assignmentRule.supervisorUserId || null,
                    assigneePoolJson: JSON.stringify(body.assignmentRule.assigneePool ?? []),
                    respectSchedule: body.assignmentRule.respectSchedule ?? true,
                    respectLeave: body.assignmentRule.respectLeave ?? true,
                  },
                }
              : undefined,
          },
          include: { category: true, journey: true, assignmentRule: true },
        });

        await writeAuditLog({
          tenantId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'CRM_CHANNEL_CREATED',
          entityType: 'CrmChannel',
          entityId: created.id,
          after: { name: created.name, adapterType: created.adapterType, channelKey },
        });

        res.status(201).json({
          item: {
            ...created,
            webhookUrl: `/api/webhooks/crm/${created.channelKey}`,
            publicFormUrl: `/api/public/crm/forms/${created.channelKey}`,
            webhookSecretOnce: rawSecret,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/crm/channels/:id',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const existing = await prisma.crmChannel.findFirst({
          where: { id: req.params.id, tenantId },
        });
        if (!existing) throw new HttpApiError(404, 'CHANNEL_NOT_FOUND', 'Kanal tapılmadı.');

        const body = z
          .object({
            name: z.string().min(2).max(120).optional(),
            description: z.string().max(400).optional(),
            categoryId: z.string().min(1).optional(),
            adapterType: z.string().min(1).optional(),
            connectionMode: z.enum(['manual', 'api', 'webhook', 'import']).optional(),
            journeyId: z.string().nullable().optional(),
            configJson: z.string().optional(),
            isActive: z.boolean().optional(),
            assignmentRule: z
              .object({
                strategy: z.enum(['fixed', 'round_robin', 'least_load']).default('fixed'),
                fixedAssigneeId: z.string().nullable().optional(),
                supervisorUserId: z.string().nullable().optional(),
                assigneePool: z.array(z.string()).optional(),
                respectSchedule: z.boolean().optional(),
                respectLeave: z.boolean().optional(),
              })
              .optional(),
          })
          .parse(req.body);

        const updated = await prisma.crmChannel.update({
          where: { id: existing.id },
          data: {
            ...(body.name !== undefined ? { name: body.name.trim() } : {}),
            ...(body.description !== undefined ? { description: body.description.trim() } : {}),
            ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
            ...(body.adapterType !== undefined ? { adapterType: body.adapterType } : {}),
            ...(body.connectionMode !== undefined ? { connectionMode: body.connectionMode } : {}),
            ...(body.journeyId !== undefined ? { journeyId: body.journeyId || null } : {}),
            ...(body.configJson !== undefined ? { configJson: body.configJson } : {}),
            ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          },
          include: { category: true, journey: true },
        });

        if (body.assignmentRule) {
          await prisma.crmChannelAssignmentRule.upsert({
            where: { channelId: existing.id },
            update: {
              strategy: body.assignmentRule.strategy,
              fixedAssigneeId: body.assignmentRule.fixedAssigneeId || null,
              supervisorUserId: body.assignmentRule.supervisorUserId || null,
              assigneePoolJson: JSON.stringify(body.assignmentRule.assigneePool ?? []),
              respectSchedule: body.assignmentRule.respectSchedule ?? true,
              respectLeave: body.assignmentRule.respectLeave ?? true,
            },
            create: {
              tenantId,
              channelId: existing.id,
              strategy: body.assignmentRule.strategy,
              fixedAssigneeId: body.assignmentRule.fixedAssigneeId || null,
              supervisorUserId: body.assignmentRule.supervisorUserId || null,
              assigneePoolJson: JSON.stringify(body.assignmentRule.assigneePool ?? []),
              respectSchedule: body.assignmentRule.respectSchedule ?? true,
              respectLeave: body.assignmentRule.respectLeave ?? true,
            },
          });
        }

        res.json({ item: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/channels/:id/rotate-secret',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const existing = await prisma.crmChannel.findFirst({
          where: { id: req.params.id, tenantId },
        });
        if (!existing) throw new HttpApiError(404, 'CHANNEL_NOT_FOUND', 'Kanal tapılmadı.');
        const newSecret = crypto.randomBytes(24).toString('hex');
        await prisma.crmChannel.update({
          where: { id: existing.id },
          data: { webhookSecretEnc: encryptPii(newSecret) },
        });
        res.json({ webhookSecretOnce: newSecret });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/crm/channels/:id',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:delete'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const existing = await prisma.crmChannel.findFirst({
          where: { id: req.params.id, tenantId },
          include: { _count: { select: { leads: true } } },
        });
        if (!existing) throw new HttpApiError(404, 'CHANNEL_NOT_FOUND', 'Kanal tapılmadı.');
        if (existing._count.leads > 0) {
          await prisma.crmChannel.update({
            where: { id: existing.id },
            data: { isActive: false },
          });
          res.json({ deactivated: true, deleted: false });
          return;
        }
        await prisma.crmChannel.delete({ where: { id: existing.id } });
        res.json({ deleted: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/channels/:id/test',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:channels:custom:test_webhook'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const channel = await prisma.crmChannel.findFirst({
          where: { id: req.params.id, tenantId },
        });
        if (!channel) throw new HttpApiError(404, 'CHANNEL_NOT_FOUND', 'Kanal tapılmadı.');

        const adapter = getChannelAdapter(channel.adapterType);
        const payload =
          req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0
            ? (req.body as Record<string, unknown>)
            : adapter.descriptor.samplePayload;
        const normalized = adapter.normalizePayload(payload);
        const result = await createLeadFromNormalized({
          tenantId,
          channelId: channel.id,
          normalized,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
        });
        res.status(201).json({
          ok: true,
          leadId: result.lead.id,
          leadCode: result.lead.leadCode,
          taskId: result.task.id,
          assignmentDecision: result.assignmentDecision,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Leads ---
  router.get(
    '/crm/leads',
    requireSaasPermission('crm:leads:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const where: Record<string, unknown> = { tenantId };
        if (typeof req.query.channelId === 'string' && req.query.channelId) {
          where.channelId = req.query.channelId;
        }
        if (typeof req.query.categoryId === 'string' && req.query.categoryId) {
          where.categoryId = req.query.categoryId;
        }
        if (typeof req.query.status === 'string' && req.query.status) {
          where.status = req.query.status;
        }
        if (typeof req.query.assignedUserId === 'string' && req.query.assignedUserId) {
          where.assignedUserId = req.query.assignedUserId;
        }
        if (typeof req.query.from === 'string' || typeof req.query.to === 'string') {
          const createdAt: Record<string, Date> = {};
          if (typeof req.query.from === 'string' && req.query.from) {
            const d = new Date(req.query.from);
            if (!Number.isNaN(d.getTime())) createdAt.gte = d;
          }
          if (typeof req.query.to === 'string' && req.query.to) {
            const d = new Date(req.query.to);
            if (!Number.isNaN(d.getTime())) createdAt.lte = d;
          }
          if (Object.keys(createdAt).length > 0) where.createdAt = createdAt;
        }

        const take = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300);
        const skip = Math.max(Number(req.query.offset) || 0, 0);

        const [rows, total, users] = await Promise.all([
          prisma.crmLead.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take,
            skip,
            include: {
              customer: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  companyName: true,
                  phoneMasked: true,
                  emailMasked: true,
                },
              },
              channel: { select: { id: true, name: true, adapterType: true } },
              category: { select: { id: true, name: true, color: true } },
              currentStage: { select: { id: true, title: true, stageType: true } },
            },
          }),
          prisma.crmLead.count({ where }),
          prisma.userAccount.findMany({
            where: { tenantId },
            select: { id: true, fullName: true },
          }),
        ]);
        const userMap = new Map(users.map((u) => [u.id, u.fullName]));

        res.json({
          total,
          items: rows.map((l) => ({
            id: l.id,
            leadCode: l.leadCode,
            status: l.status,
            estimatedValue: l.estimatedValue,
            currency: l.currency,
            summary: l.summary,
            assignedUserId: l.assignedUserId,
            assignedUserName: l.assignedUserId ? userMap.get(l.assignedUserId) ?? null : null,
            supervisorUserId: l.supervisorUserId,
            customer: l.customer,
            channel: l.channel,
            category: l.category,
            currentStage: l.currentStage,
            createdAt: l.createdAt.toISOString(),
            closedAt: l.closedAt ? l.closedAt.toISOString() : null,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/leads',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:leads:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            channelId: z.string().min(1),
            firstName: z.string().min(1).max(100),
            lastName: z.string().max(100).optional(),
            companyName: z.string().max(160).optional(),
            phone: z.string().max(40).optional(),
            email: z.string().max(160).optional(),
            summary: z.string().max(2000).optional(),
            estimatedValue: z.number().min(0).optional(),
            currency: z.string().max(8).optional(),
            customFields: z.record(z.string(), z.unknown()).optional(),
          })
          .parse(req.body);

        const adapter = getChannelAdapter('manual');
        const normalized = adapter.normalizePayload(body);
        const result = await createLeadFromNormalized({
          tenantId,
          channelId: body.channelId,
          normalized,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
        });
        res.status(201).json({
          lead: result.lead,
          task: result.task,
          assignmentDecision: result.assignmentDecision,
          matchedExisting: result.matchedExisting,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/leads/import',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:leads:custom:import'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const channelId =
          (typeof req.query.channelId === 'string' && req.query.channelId) ||
          (typeof req.body?.channelId === 'string' && req.body.channelId);
        if (!channelId) {
          throw new HttpApiError(400, 'CHANNEL_REQUIRED', 'Import üçün kanal seçilməlidir.');
        }

        const channel = await prisma.crmChannel.findFirst({
          where: { id: channelId, tenantId },
        });
        if (!channel) throw new HttpApiError(404, 'CHANNEL_NOT_FOUND', 'Kanal tapılmadı.');

        const contentType = req.header('content-type') || '';
        let rows: Array<Record<string, unknown>> = [];
        if (contentType.includes('multipart/form-data')) {
          const file = await readMultipartSingleFile(req);
          if (!file) throw new HttpApiError(400, 'FILE_REQUIRED', 'Fayl seçilməyib.');
          rows = await parseImportRows(file.fileName, file.buffer);
        } else if (Array.isArray(req.body?.rows)) {
          rows = req.body.rows;
        }

        if (rows.length === 0) {
          throw new HttpApiError(400, 'EMPTY_IMPORT', 'İmport ediləcək sətir tapılmadı.');
        }

        let enqueued = 0;
        let completed = 0;
        for (const row of rows.slice(0, 500)) {
          const { job, duplicate } = await enqueueLeadIngestJob({
            tenantId,
            channelId: channel.id,
            sourceType: 'import',
            rawPayload: row,
            signatureValid: true,
          });
          if (!duplicate) {
            enqueued++;
            const processed = await processSingleIngestJob(job.id);
            if (processed.status === 'COMPLETED') completed++;
          }
        }
        res.status(201).json({ totalRows: rows.length, enqueued, completed });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/crm/leads/:id',
    requireSaasPermission('crm:leads:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const lead = await prisma.crmLead.findFirst({
          where: { id: req.params.id, tenantId },
          include: {
            customer: true,
            channel: true,
            category: true,
            journey: { select: { id: true, name: true } },
            journeyVersion: {
              include: {
                stages: { orderBy: { sortOrder: 'asc' } },
                transitions: { orderBy: { priority: 'asc' } },
              },
            },
            currentStage: true,
            stageHistory: { orderBy: { createdAt: 'desc' } },
            tasks: {
              orderBy: { createdAt: 'desc' },
              include: { timeline: { orderBy: { occurredAt: 'asc' } } },
            },
          },
        });
        if (!lead) throw new HttpApiError(404, 'LEAD_NOT_FOUND', 'Müraciət tapılmadı.');

        const users = await prisma.userAccount.findMany({
          where: { tenantId },
          select: { id: true, fullName: true, title: true },
        });
        const userMap = new Map(users.map((u) => [u.id, u.fullName]));

        const deliveries = await prisma.crmNotificationDelivery.findMany({
          where: { tenantId, leadId: lead.id },
          orderBy: { createdAt: 'desc' },
          take: 30,
        });

        res.json({
          lead: {
            id: lead.id,
            leadCode: lead.leadCode,
            status: lead.status,
            lossReason: lead.lossReason,
            estimatedValue: lead.estimatedValue,
            currency: lead.currency,
            summary: lead.summary,
            customFields: safeJsonObj(lead.customFieldsJson),
            assignedUserId: lead.assignedUserId,
            assignedUserName: lead.assignedUserId ? userMap.get(lead.assignedUserId) ?? null : null,
            supervisorUserId: lead.supervisorUserId,
            supervisorUserName: lead.supervisorUserId ? userMap.get(lead.supervisorUserId) ?? null : null,
            customer: {
              id: lead.customer.id,
              firstName: lead.customer.firstName,
              lastName: lead.customer.lastName,
              companyName: lead.customer.companyName,
              phoneMasked: lead.customer.phoneMasked,
              emailMasked: lead.customer.emailMasked,
            },
            channel: { id: lead.channel.id, name: lead.channel.name, adapterType: lead.channel.adapterType },
            category: lead.category,
            journey: lead.journey,
            journeyVersionNumber: lead.journeyVersion?.versionNumber ?? null,
            currentStage: lead.currentStage
              ? {
                  id: lead.currentStage.id,
                  title: lead.currentStage.title,
                  stageType: lead.currentStage.stageType,
                  requiredFields: safeJsonArray(lead.currentStage.requiredFieldsJson),
                  outcomes: safeJsonArray(lead.currentStage.outcomesJson),
                  slaMinutes: lead.currentStage.slaMinutes,
                }
              : null,
            availableTransitions: lead.journeyVersion && lead.currentStage
              ? lead.journeyVersion.transitions
                  .filter((t) => t.fromStageId === lead.currentStage!.id)
                  .map((t) => ({
                    id: t.id,
                    toStageId: t.toStageId,
                    toStageTitle:
                      lead.journeyVersion!.stages.find((s) => s.id === t.toStageId)?.title ?? '',
                    label: t.label,
                    outcomeMatch: t.outcomeMatch,
                  }))
              : [],
            stageHistory: lead.stageHistory.map((h) => ({
              ...h,
              changedByName: h.changedByUserId ? userMap.get(h.changedByUserId) ?? null : null,
              createdAt: h.createdAt.toISOString(),
            })),
            tasks: lead.tasks.map((t) => ({
              ...t,
              assignedUserName: t.assignedUserId ? userMap.get(t.assignedUserId) ?? null : null,
              createdAt: t.createdAt.toISOString(),
              assignedAt: t.assignedAt?.toISOString() ?? null,
              notifiedAt: t.notifiedAt?.toISOString() ?? null,
              deliveredAt: t.deliveredAt?.toISOString() ?? null,
              firstViewedAt: t.firstViewedAt?.toISOString() ?? null,
              startedAt: t.startedAt?.toISOString() ?? null,
              completedAt: t.completedAt?.toISOString() ?? null,
              dueAt: t.dueAt?.toISOString() ?? null,
              timeline: t.timeline.map((ev) => ({
                ...ev,
                meta: safeJsonObj(ev.metaJson),
                occurredAt: ev.occurredAt.toISOString(),
              })),
            })),
            deliveries,
            createdAt: lead.createdAt.toISOString(),
            closedAt: lead.closedAt?.toISOString() ?? null,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/leads/:id/advance',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:leads:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            outcome: z.string().optional(),
            targetStageId: z.string().optional(),
            fieldUpdates: z.record(z.string(), z.unknown()).optional(),
            lossReason: z.string().optional(),
            reason: z.string().optional(),
          })
          .parse(req.body);
        const result = await advanceLeadStage({
          tenantId,
          leadId: req.params.id,
          ...body,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/leads/:id/reassign',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:leads:custom:reassign'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            assignedUserId: z.string().min(1),
            reason: z.string().max(400).optional(),
          })
          .parse(req.body);
        const [lead, targetUser] = await Promise.all([
          prisma.crmLead.findFirst({ where: { id: req.params.id, tenantId } }),
          prisma.userAccount.findFirst({
            where: { id: body.assignedUserId, tenantId, isActive: true },
          }),
        ]);
        if (!lead) throw new HttpApiError(404, 'LEAD_NOT_FOUND', 'Müraciət tapılmadı.');
        if (!targetUser) throw new HttpApiError(404, 'USER_NOT_FOUND', 'Əməkdaş tapılmadı.');

        const prevAssignee = lead.assignedUserId;
        await prisma.crmLead.update({
          where: { id: lead.id },
          data: { assignedUserId: targetUser.id },
        });
        await prisma.crmWorkTask.updateMany({
          where: {
            tenantId,
            leadId: lead.id,
            status: { in: ['OPEN', 'VIEWED', 'IN_PROGRESS'] },
          },
          data: { assignedUserId: targetUser.id },
        });

        await writeAuditLog({
          tenantId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: 'CRM_LEAD_REASSIGNED',
          entityType: 'CrmLead',
          entityId: lead.id,
          before: { assignedUserId: prevAssignee },
          after: { assignedUserId: targetUser.id, reason: body.reason || '' },
        });

        res.json({ ok: true, assignedUserId: targetUser.id });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Integration Queue ---
  router.get(
    '/crm/queue/jobs',
    requireSaasPermission('crm:queue:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const where: Record<string, unknown> = { tenantId };
        if (typeof req.query.status === 'string' && req.query.status) {
          where.status = req.query.status;
        }
        const items = await prisma.crmLeadIngestJob.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: { channel: { select: { name: true, adapterType: true } } },
        });
        res.json({
          items: items.map((j) => ({
            id: j.id,
            channelId: j.channelId,
            channelName: j.channel.name,
            adapterType: j.channel.adapterType,
            sourceType: j.sourceType,
            idempotencyKey: j.idempotencyKey,
            signatureValid: j.signatureValid,
            status: j.status,
            attempts: j.attempts,
            maxAttempts: j.maxAttempts,
            lastError: j.lastError,
            createdLeadId: j.createdLeadId,
            nextRunAt: j.nextRunAt.toISOString(),
            processedAt: j.processedAt?.toISOString() ?? null,
            createdAt: j.createdAt.toISOString(),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/queue/jobs/:id/retry',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:queue:custom:retry'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const result = await retryIngestJobManually(tenantId, req.params.id);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Customers & Dynamic Fields & Dedupe ---
  router.get(
    '/crm/customer-fields',
    requireSaasPermission('crm:customers:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const items = await prisma.crmCustomerFieldDef.findMany({
          where: { tenantId },
          orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
        });
        res.json({
          items: items.map((f) => ({
            ...f,
            options: safeJsonArray(f.optionsJson),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/customer-fields',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:customers:custom:manage_fields'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            fieldKey: z.string().min(2).max(50),
            label: z.string().min(2).max(80),
            fieldType: z.enum(['text', 'number', 'date', 'select', 'checkbox']).default('text'),
            options: z.array(z.string()).optional(),
            isRequired: z.boolean().optional(),
            sortOrder: z.number().int().optional(),
          })
          .parse(req.body);

        const cleanKey = body.fieldKey.toLowerCase().replace(/[^a-z0-9_]/g, '_');
        const item = await prisma.crmCustomerFieldDef.create({
          data: {
            tenantId,
            fieldKey: cleanKey,
            label: body.label.trim(),
            fieldType: body.fieldType,
            optionsJson: JSON.stringify(body.options ?? []),
            isRequired: Boolean(body.isRequired),
            sortOrder: body.sortOrder ?? 10,
            isActive: true,
          },
        });
        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/crm/customer-fields/:id',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:customers:custom:manage_fields'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        await prisma.crmCustomerFieldDef.deleteMany({
          where: { id: req.params.id, tenantId },
        });
        res.json({ deleted: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/crm/customers',
    requireSaasPermission('crm:customers:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const data = await listCrmCustomers({
          tenantId,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          limit: Number(req.query.limit) || 50,
          offset: Number(req.query.offset) || 0,
        });
        res.json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/customers',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:customers:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            firstName: z.string().min(1).max(100),
            lastName: z.string().max(100).optional(),
            companyName: z.string().max(160).optional(),
            phone: z.string().max(40).optional(),
            email: z.string().max(160).optional(),
            notes: z.string().max(2000).optional(),
            customFields: z.record(z.string(), z.unknown()).optional(),
          })
          .parse(req.body);
        const result = await createCrmCustomer({
          tenantId,
          ...body,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
        });
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/crm/customers/:id',
    requireSaasPermission('crm:customers:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const customer = await getCrmCustomerDetail(tenantId, req.params.id);
        res.json({ customer });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/crm/customers/:id',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:customers:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            firstName: z.string().min(1).max(100).optional(),
            lastName: z.string().max(100).optional(),
            companyName: z.string().max(160).optional(),
            phone: z.string().max(40).optional(),
            email: z.string().max(160).optional(),
            notes: z.string().max(2000).optional(),
            customFields: z.record(z.string(), z.unknown()).optional(),
          })
          .parse(req.body);
        const customer = await updateCrmCustomer({
          tenantId,
          customerId: req.params.id,
          ...body,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
        });
        res.json({ customer });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/customers/:id/reveal-pii',
    csrfProtection,
    writeLimiter,
    requireSaasPermission('crm:customers:custom:view_pii'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const { ipAddress } = extractRequestMeta(req);
        const pii = await revealCustomerPii({
          tenantId,
          customerId: req.params.id,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
          ipAddress,
        });
        res.json(pii);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/customers/:id/attachments',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:customers:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const file = await readMultipartSingleFile(req);
        if (!file) throw new HttpApiError(400, 'FILE_REQUIRED', 'Fayl seçilməyib.');
        const attachment = await saveCustomerAttachment({
          tenantId,
          customerId: req.params.id,
          fileName: file.fileName,
          mimeType: file.mimeType,
          buffer: file.buffer,
          uploadedByUserId: actor.userId,
        });
        res.status(201).json({
          attachment: {
            id: attachment.id,
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
            sizeBytes: attachment.sizeBytes,
            createdAt: attachment.createdAt.toISOString(),
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/crm/customers/attachments/:attachmentId/download',
    requireSaasPermission('crm:customers:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const row = await prisma.crmCustomerAttachment.findFirst({
          where: { id: req.params.attachmentId, tenantId },
        });
        if (!row) throw new HttpApiError(404, 'ATTACHMENT_NOT_FOUND', 'Fayl tapılmadı.');
        const buf = await fs.readFile(row.storagePath);
        res.setHeader('Content-Type', row.mimeType || 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(row.fileName)}"`
        );
        res.send(buf);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/crm/customers/attachments/:attachmentId',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:customers:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const result = await deleteCustomerAttachment(tenantId, req.params.attachmentId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/crm/duplicates',
    requireSaasPermission('crm:customers:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const items = await prisma.crmCustomerMergeProposal.findMany({
          where: { tenantId, status: 'PENDING' },
          orderBy: { createdAt: 'desc' },
          include: {
            primaryCustomer: {
              select: { id: true, firstName: true, lastName: true, companyName: true, phoneMasked: true, emailMasked: true },
            },
            duplicateCustomer: {
              select: { id: true, firstName: true, lastName: true, companyName: true, phoneMasked: true, emailMasked: true },
            },
          },
        });
        res.json({
          items: items.map((p) => ({
            id: p.id,
            matchReason: p.matchReason,
            diff: safeJsonObj(p.diffJson),
            status: p.status,
            primaryCustomer: p.primaryCustomer,
            duplicateCustomer: p.duplicateCustomer,
            createdAt: p.createdAt.toISOString(),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/customers/merge',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:customers:custom:merge'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            primaryId: z.string().min(1),
            duplicateId: z.string().min(1),
            proposalId: z.string().optional(),
          })
          .parse(req.body);
        const result = await mergeCustomers({
          tenantId,
          primaryId: body.primaryId,
          duplicateId: body.duplicateId,
          proposalId: body.proposalId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Customer Journeys ---
  router.get(
    '/crm/journeys',
    requireSaasPermission('crm:journeys:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const items = await listJourneys(tenantId);
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/journeys',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:journeys:create'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            name: z.string().min(2).max(140),
            description: z.string().max(400).optional(),
          })
          .parse(req.body);
        const journey = await createJourney({
          tenantId,
          name: body.name,
          description: body.description,
          actorUserId: actor.userId,
        });
        res.status(201).json({ journey });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/crm/journeys/:id',
    requireSaasPermission('crm:journeys:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const journey = await getJourneyDetail(tenantId, req.params.id);
        res.json({ journey });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/journeys/:id/draft',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:journeys:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const draft = await createDraftFromVersion({
          tenantId,
          journeyId: req.params.id,
          sourceVersionId: req.body?.sourceVersionId,
        });
        res.json({ draft });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/crm/journeys/:id/draft',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:journeys:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            name: z.string().min(2).max(140).optional(),
            description: z.string().max(400).optional(),
            stages: z.array(
              z.object({
                stageKey: z.string().min(1),
                title: z.string(),
                stageType: z.enum(['START', 'STEP', 'DECISION', 'WON', 'LOST']),
                assigneeType: z.string().optional(),
                assigneeRefId: z.string().nullable().optional(),
                slaMinutes: z.number().optional(),
                requiredFields: z.array(z.string()).optional(),
                outcomes: z.array(z.string()).optional(),
                positionX: z.number().optional(),
                positionY: z.number().optional(),
                sortOrder: z.number().optional(),
              })
            ),
            transitions: z.array(
              z.object({
                fromStageKey: z.string().min(1),
                toStageKey: z.string().min(1),
                label: z.string().optional(),
                outcomeMatch: z.string().optional(),
                conditionJson: z.string().optional(),
                priority: z.number().optional(),
              })
            ),
            automationRules: z
              .array(
                z.object({
                  stageKey: z.string().nullable().optional(),
                  name: z.string().min(1),
                  triggerEvent: z.string().min(1),
                  conditionJson: z.string().optional(),
                  actionType: z.string().min(1),
                  actionConfigJson: z.string().optional(),
                  isActive: z.boolean().optional(),
                  sortOrder: z.number().optional(),
                })
              )
              .optional(),
          })
          .parse(req.body);

        const result = await saveJourneyDraft({
          tenantId,
          journeyId: req.params.id,
          ...body,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/journeys/:id/validate',
    csrfProtection,
    requireSaasPermission('crm:journeys:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const result = await validateJourneyVersion(
          tenantId,
          req.params.id,
          req.body?.versionId
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/journeys/:id/publish',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:journeys:custom:publish'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const journey = await publishJourneyDraft({
          tenantId,
          journeyId: req.params.id,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          actorRole: actor.role,
        });
        res.json({ journey });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Work Tasks (Immutable SLA Timestamps) ---
  router.get(
    '/crm/tasks',
    requireSaasPermission('crm:tasks:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const where: Record<string, unknown> = { tenantId };
        const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
        if (scope === 'mine') {
          where.assignedUserId = actor.userId;
        } else if (scope === 'overdue') {
          where.status = { in: ['OPEN', 'VIEWED', 'IN_PROGRESS'] };
          where.dueAt = { lt: new Date() };
        }
        if (typeof req.query.status === 'string' && req.query.status) {
          where.status = req.query.status;
        }

        const [rows, users] = await Promise.all([
          prisma.crmWorkTask.findMany({
            where,
            orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
            take: 150,
            include: {
              lead: {
                select: {
                  id: true,
                  leadCode: true,
                  channel: { select: { name: true } },
                  customer: { select: { firstName: true, lastName: true, companyName: true } },
                },
              },
              stage: { select: { id: true, title: true } },
              timeline: { orderBy: { occurredAt: 'asc' } },
            },
          }),
          prisma.userAccount.findMany({
            where: { tenantId },
            select: { id: true, fullName: true },
          }),
        ]);
        const userMap = new Map(users.map((u) => [u.id, u.fullName]));

        res.json({
          items: rows.map((t) => ({
            id: t.id,
            title: t.title,
            description: t.description,
            status: t.status,
            outcome: t.outcome,
            workNote: t.workNote,
            comment: t.comment,
            isEscalated: t.isEscalated,
            assignedUserId: t.assignedUserId,
            assignedUserName: t.assignedUserId ? userMap.get(t.assignedUserId) ?? null : null,
            leadId: t.leadId,
            leadCode: t.lead.leadCode,
            channelName: t.lead.channel.name,
            customerName:
              [t.lead.customer.firstName, t.lead.customer.lastName].filter(Boolean).join(' ') ||
              t.lead.customer.companyName,
            stageTitle: t.stage?.title ?? null,
            createdAt: t.createdAt.toISOString(),
            assignedAt: t.assignedAt?.toISOString() ?? null,
            notifiedAt: t.notifiedAt?.toISOString() ?? null,
            deliveredAt: t.deliveredAt?.toISOString() ?? null,
            firstViewedAt: t.firstViewedAt?.toISOString() ?? null,
            startedAt: t.startedAt?.toISOString() ?? null,
            completedAt: t.completedAt?.toISOString() ?? null,
            dueAt: t.dueAt?.toISOString() ?? null,
            reactionSeconds: t.reactionSeconds,
            executionSeconds: t.executionSeconds,
            delaySeconds: t.delaySeconds,
            timeline: t.timeline.map((ev) => ({
              id: ev.id,
              eventType: ev.eventType,
              occurredAt: ev.occurredAt.toISOString(),
              meta: safeJsonObj(ev.metaJson),
            })),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/tasks/:id/mark-viewed',
    csrfProtection,
    requireSaasPermission('crm:tasks:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const task = await recordTaskViewed({
          tenantId,
          taskId: req.params.id,
          actorUserId: actor.userId,
        });
        res.json({ task });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/tasks/:id/start',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:tasks:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const task = await recordTaskStarted({
          tenantId,
          taskId: req.params.id,
          actorUserId: actor.userId,
        });
        res.json({ task });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/crm/tasks/:id/complete',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:tasks:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            outcome: z.string().min(1).max(120),
            workNote: z.string().max(2000).optional(),
            comment: z.string().max(2000).optional(),
          })
          .parse(req.body);
        const task = await recordTaskCompleted({
          tenantId,
          taskId: req.params.id,
          actorUserId: actor.userId,
          ...body,
        });
        res.json({ task });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Employee & Tenant Schedules ---
  router.get(
    '/crm/schedules',
    requireSaasPermission('crm:schedules:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const [items, users] = await Promise.all([
          prisma.crmEmployeeSchedule.findMany({ where: { tenantId } }),
          prisma.userAccount.findMany({
            where: { tenantId, isActive: true },
            select: { id: true, fullName: true, title: true },
          }),
        ]);
        res.json({
          defaultHours: DEFAULT_WEEKLY_HOURS,
          items: items.map((s) => ({
            ...s,
            weeklyHours: parseWeeklyHours(s.weeklyHoursJson),
            leaveFrom: s.leaveFrom?.toISOString() ?? null,
            leaveTo: s.leaveTo?.toISOString() ?? null,
          })),
          users,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/crm/schedules',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:schedules:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            userId: z.string().nullable().optional(),
            timezone: z.string().optional(),
            weeklyHours: z.record(z.string(), z.any()).optional(),
            leaveFrom: z.string().nullable().optional(),
            leaveTo: z.string().nullable().optional(),
            isOnLeave: z.boolean().optional(),
            substituteUserId: z.string().nullable().optional(),
            maxActiveLeads: z.number().int().min(0).max(10000).optional(),
          })
          .parse(req.body);

        const targetUserId = body.userId || null;
        const existing = await prisma.crmEmployeeSchedule.findFirst({
          where: { tenantId, userId: targetUserId },
        });
        const data = {
          tenantId,
          userId: targetUserId,
          timezone: body.timezone || 'Asia/Baku',
          weeklyHoursJson: JSON.stringify(body.weeklyHours ?? DEFAULT_WEEKLY_HOURS),
          leaveFrom: body.leaveFrom ? new Date(body.leaveFrom) : null,
          leaveTo: body.leaveTo ? new Date(body.leaveTo) : null,
          isOnLeave: Boolean(body.isOnLeave),
          substituteUserId: body.substituteUserId || null,
          maxActiveLeads: body.maxActiveLeads ?? 50,
        };

        const item = existing
          ? await prisma.crmEmployeeSchedule.update({ where: { id: existing.id }, data })
          : await prisma.crmEmployeeSchedule.create({ data });

        res.json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Notification Templates ---
  router.get(
    '/crm/notification-templates',
    requireSaasPermission('crm:templates:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        await ensureTenantNotificationTemplates(tenantId);
        const items = await prisma.crmNotificationTemplate.findMany({
          where: { tenantId },
          orderBy: [{ templateKey: 'asc' }, { channel: 'asc' }],
        });
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/crm/notification-templates',
    csrfProtection,
    writeLimiter,
    requireWritableSubscription,
    requireSaasPermission('crm:templates:edit'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const body = z
          .object({
            templateKey: z.string().min(2).max(80),
            channel: z.enum(['IN_APP', 'EMAIL', 'TELEGRAM', 'WHATSAPP', 'SMS']),
            subject: z.string().max(190).optional(),
            bodyTemplate: z.string().min(2).max(4000),
            isActive: z.boolean().optional(),
          })
          .parse(req.body);

        const item = await prisma.crmNotificationTemplate.upsert({
          where: {
            tenantId_templateKey_channel: {
              tenantId,
              templateKey: body.templateKey,
              channel: body.channel,
            },
          },
          update: {
            subject: body.subject ?? '',
            bodyTemplate: body.bodyTemplate,
            isActive: body.isActive ?? true,
          },
          create: {
            tenantId,
            templateKey: body.templateKey,
            channel: body.channel,
            subject: body.subject ?? '',
            bodyTemplate: body.bodyTemplate,
            isActive: body.isActive ?? true,
          },
        });
        res.json({ item });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Reports & Excel/PDF Exports ---
  router.get(
    '/crm/reports/summary',
    requireSaasPermission('crm:reports:view'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const summary = await buildCrmReportSummary({
          tenantId,
          from: typeof req.query.from === 'string' ? req.query.from : undefined,
          to: typeof req.query.to === 'string' ? req.query.to : undefined,
        });
        res.json({ summary });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/crm/reports/export',
    requireSaasPermission('crm:reports:export'),
    async (req, res, next) => {
      try {
        const actor = getAuthSession(req);
        const tenantId = resolveTenantId(actor, req);
        const format = String(req.query.format || 'xlsx').toLowerCase();
        const summary = await buildCrmReportSummary({
          tenantId,
          from: typeof req.query.from === 'string' ? req.query.from : undefined,
          to: typeof req.query.to === 'string' ? req.query.to : undefined,
        });

        if (format === 'pdf') {
          const buf = await generateCrmReportPdf(summary);
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="crm-hesabat.pdf"'
          );
          res.send(buf);
          return;
        }

        const buf = await generateCrmReportXlsx(summary);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="crm-hesabat.xlsx"'
        );
        res.send(buf);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

function safeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function safeJsonObj(raw: string | null | undefined): Record<string, unknown> {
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
