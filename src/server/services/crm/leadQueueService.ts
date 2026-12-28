import crypto from 'node:crypto';
import { prisma } from '../../db/prisma';
import { HttpApiError } from '../../security/middleware';
import { getChannelAdapter } from './channelAdapterRegistry';
import { createLeadFromNormalized } from './leadPipelineService';
import { runCrmSlaSweeper } from './notificationDispatcher';

const BACKOFF_MINUTES = [1, 5, 15, 60];

export async function enqueueLeadIngestJob(input: {
  tenantId: string;
  channelId: string;
  sourceType: 'api' | 'webhook' | 'import' | 'manual';
  rawPayload: Record<string, unknown>;
  headers?: Record<string, unknown>;
  idempotencyKey?: string;
  signatureValid?: boolean;
}) {
  const dedupeKey =
    input.idempotencyKey?.trim() ||
    `${input.channelId}:${crypto.randomUUID()}`;

  const existing = await prisma.crmLeadIngestJob.findUnique({
    where: {
      tenantId_idempotencyKey: {
        tenantId: input.tenantId,
        idempotencyKey: dedupeKey,
      },
    },
  });

  if (existing) {
    return { job: existing, duplicate: true };
  }

  const job = await prisma.crmLeadIngestJob.create({
    data: {
      tenantId: input.tenantId,
      channelId: input.channelId,
      idempotencyKey: dedupeKey.slice(0, 190),
      sourceType: input.sourceType,
      rawPayloadJson: JSON.stringify(input.rawPayload ?? {}),
      headersJson: JSON.stringify(input.headers ?? {}),
      signatureValid: input.signatureValid ?? true,
      status: 'PENDING',
      attempts: 0,
      maxAttempts: 5,
      nextRunAt: new Date(),
    },
  });

  return { job, duplicate: false };
}

export async function processSingleIngestJob(jobId: string): Promise<{
  status: string;
  leadId?: string;
  error?: string;
}> {
  const job = await prisma.crmLeadIngestJob.findUnique({
    where: { id: jobId },
    include: { channel: true },
  });
  if (!job || job.status === 'COMPLETED') {
    return { status: job?.status || 'NOT_FOUND', leadId: job?.createdLeadId ?? undefined };
  }

  const now = new Date();
  await prisma.crmLeadIngestJob.update({
    where: { id: job.id },
    data: { status: 'PROCESSING', attempts: { increment: 1 } },
  });

  try {
    if (!job.signatureValid) {
      throw new Error('HMAC imzası etibarsızdır.');
    }
    const rawPayload = JSON.parse(job.rawPayloadJson || '{}') as Record<string, unknown>;
    const adapter = getChannelAdapter(job.channel.adapterType);
    const normalized = adapter.normalizePayload(rawPayload);

    const hasIdentity = Boolean(
      normalized.phone || normalized.email || normalized.firstName || normalized.companyName
    );
    if (!hasIdentity) {
      throw new Error('Müraciətdə ad, telefon, e-poçt və ya şirkət sahələrindən ən azı biri olmalıdır.');
    }

    const result = await createLeadFromNormalized({
      tenantId: job.tenantId,
      channelId: job.channelId,
      normalized,
      now,
    });

    await prisma.crmLeadIngestJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        createdLeadId: result.lead.id,
        lastError: null,
        processedAt: new Date(),
      },
    });

    return { status: 'COMPLETED', leadId: result.lead.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Bilinməyən emal xətası';
    const nextAttemptNumber = job.attempts + 1;
    const isDead = nextAttemptNumber >= job.maxAttempts;
    const delayMin =
      BACKOFF_MINUTES[Math.min(nextAttemptNumber - 1, BACKOFF_MINUTES.length - 1)] ?? 60;

    await prisma.crmLeadIngestJob.update({
      where: { id: job.id },
      data: {
        status: isDead ? 'DEAD_LETTER' : 'FAILED_RETRY',
        lastError: message.slice(0, 1000),
        nextRunAt: new Date(Date.now() + delayMin * 60_000),
      },
    });

    return { status: isDead ? 'DEAD_LETTER' : 'FAILED_RETRY', error: message };
  }
}

export async function processDueIngestJobs(limit = 20): Promise<{ processed: number }> {
  const due = await prisma.crmLeadIngestJob.findMany({
    where: {
      status: { in: ['PENDING', 'FAILED_RETRY'] },
      nextRunAt: { lte: new Date() },
    },
    orderBy: { nextRunAt: 'asc' },
    take: limit,
    select: { id: true },
  });

  let processed = 0;
  for (const job of due) {
    await processSingleIngestJob(job.id);
    processed++;
  }
  return { processed };
}

export async function retryIngestJobManually(tenantId: string, jobId: string) {
  const job = await prisma.crmLeadIngestJob.findFirst({
    where: { id: jobId, tenantId },
  });
  if (!job) {
    throw new HttpApiError(404, 'JOB_NOT_FOUND', 'İnteqrasiya işi tapılmadı.');
  }
  await prisma.crmLeadIngestJob.update({
    where: { id: job.id },
    data: {
      status: 'PENDING',
      nextRunAt: new Date(),
      attempts: 0,
      lastError: null,
    },
  });
  return processSingleIngestJob(job.id);
}

let workerStarted = false;
export function startCrmWorker(): void {
  if (workerStarted) return;
  workerStarted = true;

  let busyQueue = false;
  let busySla = false;

  setInterval(async () => {
    if (busyQueue) return;
    busyQueue = true;
    try {
      await processDueIngestJobs(20);
    } catch {
      // Non-fatal background worker guard
    } finally {
      busyQueue = false;
    }
  }, 15_000);

  setInterval(async () => {
    if (busySla) return;
    busySla = true;
    try {
      await runCrmSlaSweeper();
    } catch {
      // Non-fatal SLA sweeper guard
    } finally {
      busySla = false;
    }
  }, 60_000);
}
