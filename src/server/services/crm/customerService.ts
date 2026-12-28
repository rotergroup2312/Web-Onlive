import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { prisma } from '../../db/prisma';
import { HttpApiError } from '../../security/middleware';
import { writeAuditLog } from '../auditService';
import { buildCustomerPiiFields, computeBlindIndex, decryptPii } from './piiCrypto';

function resolveUploadsDir(): string {
  const configured = process.env.CRM_UPLOADS_DIR?.trim();
  return configured ? path.resolve(configured) : path.resolve(process.cwd(), 'data', 'crm-uploads');
}

function safeParseJson(raw: string | null | undefined, fallback: unknown) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function listCrmCustomers(input: {
  tenantId: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const take = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const skip = Math.max(input.offset ?? 0, 0);
  const where: Record<string, unknown> = {
    tenantId: input.tenantId,
    status: 'ACTIVE',
  };

  if (input.search && input.search.trim()) {
    const q = input.search.trim();
    const phoneHash = computeBlindIndex(input.tenantId, 'phone', q);
    const emailHash = computeBlindIndex(input.tenantId, 'email', q);
    const orClauses: Array<Record<string, unknown>> = [
      { firstName: { contains: q } },
      { lastName: { contains: q } },
      { companyName: { contains: q } },
    ];
    if (phoneHash) orClauses.push({ phoneBlindIndex: phoneHash });
    if (emailHash) orClauses.push({ emailBlindIndex: emailHash });
    where.OR = orClauses;
  }

  const [rows, total] = await Promise.all([
    prisma.crmCustomer.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take,
      skip,
      include: {
        _count: { select: { leads: true, attachments: true } },
      },
    }),
    prisma.crmCustomer.count({ where }),
  ]);

  return {
    total,
    items: rows.map((c) => ({
      id: c.id,
      firstName: c.firstName,
      lastName: c.lastName,
      companyName: c.companyName,
      phoneMasked: c.phoneMasked,
      emailMasked: c.emailMasked,
      notes: c.notes,
      customFields: safeParseJson(c.customFieldsJson, {}),
      primaryChannelId: c.primaryChannelId,
      status: c.status,
      leadsCount: c._count.leads,
      attachmentsCount: c._count.attachments,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
  };
}

export async function getCrmCustomerDetail(tenantId: string, customerId: string) {
  const customer = await prisma.crmCustomer.findFirst({
    where: { id: customerId, tenantId },
    include: {
      attachments: { orderBy: { createdAt: 'desc' } },
      leads: {
        orderBy: { createdAt: 'desc' },
        include: {
          channel: { select: { id: true, name: true } },
          category: { select: { id: true, name: true, color: true } },
          currentStage: { select: { id: true, title: true, stageType: true } },
        },
      },
    },
  });
  if (!customer) {
    throw new HttpApiError(404, 'CUSTOMER_NOT_FOUND', 'Müştəri tapılmadı.');
  }

  const leadIds = customer.leads.map((l) => l.id);
  const history =
    leadIds.length > 0
      ? await prisma.crmLeadStageHistory.findMany({
          where: { tenantId, leadId: { in: leadIds } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        })
      : [];

  return {
    id: customer.id,
    firstName: customer.firstName,
    lastName: customer.lastName,
    companyName: customer.companyName,
    phoneMasked: customer.phoneMasked,
    emailMasked: customer.emailMasked,
    hasPhone: Boolean(customer.phoneEncrypted),
    hasEmail: Boolean(customer.emailEncrypted),
    notes: customer.notes,
    customFields: safeParseJson(customer.customFieldsJson, {}),
    primaryChannelId: customer.primaryChannelId,
    status: customer.status,
    attachments: customer.attachments.map((a) => ({
      id: a.id,
      fileName: a.fileName,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      createdAt: a.createdAt.toISOString(),
    })),
    leads: customer.leads.map((l) => ({
      id: l.id,
      leadCode: l.leadCode,
      status: l.status,
      estimatedValue: l.estimatedValue,
      currency: l.currency,
      summary: l.summary,
      channel: l.channel,
      category: l.category,
      currentStage: l.currentStage,
      createdAt: l.createdAt.toISOString(),
    })),
    history: history.map((h) => ({
      id: h.id,
      leadId: h.leadId,
      fromStageTitle: h.fromStageTitle,
      toStageTitle: h.toStageTitle,
      outcome: h.outcome,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    })),
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
  };
}

export async function createCrmCustomer(input: {
  tenantId: string;
  firstName: string;
  lastName?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  notes?: string;
  customFields?: Record<string, unknown>;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}) {
  const pii = buildCustomerPiiFields(input.tenantId, {
    phone: input.phone ?? '',
    email: input.email ?? '',
  });

  // Check duplicate by blind index
  let duplicateOfId: string | null = null;
  if (pii.phoneFields?.phoneBlindIndex) {
    const dup = await prisma.crmCustomer.findFirst({
      where: {
        tenantId: input.tenantId,
        phoneBlindIndex: pii.phoneFields.phoneBlindIndex,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (dup) duplicateOfId = dup.id;
  }
  if (!duplicateOfId && pii.emailFields?.emailBlindIndex) {
    const dup = await prisma.crmCustomer.findFirst({
      where: {
        tenantId: input.tenantId,
        emailBlindIndex: pii.emailFields.emailBlindIndex,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (dup) duplicateOfId = dup.id;
  }

  const customer = await prisma.crmCustomer.create({
    data: {
      tenantId: input.tenantId,
      firstName: input.firstName.trim(),
      lastName: (input.lastName ?? '').trim(),
      companyName: (input.companyName ?? '').trim(),
      phoneEncrypted: pii.phoneFields?.phoneEncrypted ?? null,
      phoneMasked: pii.phoneFields?.phoneMasked ?? '',
      phoneBlindIndex: pii.phoneFields?.phoneBlindIndex ?? null,
      emailEncrypted: pii.emailFields?.emailEncrypted ?? null,
      emailMasked: pii.emailFields?.emailMasked ?? '',
      emailBlindIndex: pii.emailFields?.emailBlindIndex ?? null,
      notes: (input.notes ?? '').trim(),
      customFieldsJson: JSON.stringify(input.customFields ?? {}),
      status: 'ACTIVE',
    },
  });

  if (duplicateOfId) {
    await prisma.crmCustomerMergeProposal.create({
      data: {
        tenantId: input.tenantId,
        primaryCustomerId: duplicateOfId,
        duplicateCustomerId: customer.id,
        matchReason: pii.phoneFields?.phoneBlindIndex ? 'PHONE' : 'EMAIL',
        diffJson: JSON.stringify({
          createdDuplicate: {
            firstName: customer.firstName,
            lastName: customer.lastName,
            companyName: customer.companyName,
          },
        }),
        status: 'PENDING',
      },
    });
  }

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'CRM_CUSTOMER_CREATED',
    entityType: 'CrmCustomer',
    entityId: customer.id,
    after: {
      firstName: customer.firstName,
      lastName: customer.lastName,
      companyName: customer.companyName,
      duplicateDetected: Boolean(duplicateOfId),
    },
  });

  return { customer, duplicateProposalCreated: Boolean(duplicateOfId) };
}

export async function updateCrmCustomer(input: {
  tenantId: string;
  customerId: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  notes?: string;
  customFields?: Record<string, unknown>;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}) {
  const existing = await prisma.crmCustomer.findFirst({
    where: { id: input.customerId, tenantId: input.tenantId },
  });
  if (!existing) {
    throw new HttpApiError(404, 'CUSTOMER_NOT_FOUND', 'Müştəri tapılmadı.');
  }
  const pii = buildCustomerPiiFields(input.tenantId, {
    phone: input.phone,
    email: input.email,
  });
  const updated = await prisma.crmCustomer.update({
    where: { id: existing.id },
    data: {
      ...(input.firstName !== undefined ? { firstName: input.firstName.trim() } : {}),
      ...(input.lastName !== undefined ? { lastName: input.lastName.trim() } : {}),
      ...(input.companyName !== undefined ? { companyName: input.companyName.trim() } : {}),
      ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
      ...(input.customFields !== undefined
        ? { customFieldsJson: JSON.stringify(input.customFields) }
        : {}),
      ...(pii.phoneFields ?? {}),
      ...(pii.emailFields ?? {}),
    },
  });

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'CRM_CUSTOMER_UPDATED',
    entityType: 'CrmCustomer',
    entityId: updated.id,
    after: {
      firstName: updated.firstName,
      lastName: updated.lastName,
      companyName: updated.companyName,
    },
  });

  return updated;
}

export async function revealCustomerPii(input: {
  tenantId: string;
  customerId: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  ipAddress: string | null;
}) {
  const customer = await prisma.crmCustomer.findFirst({
    where: { id: input.customerId, tenantId: input.tenantId },
  });
  if (!customer) {
    throw new HttpApiError(404, 'CUSTOMER_NOT_FOUND', 'Müştəri tapılmadı.');
  }

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'CRM_PII_REVEALED',
    entityType: 'CrmCustomer',
    entityId: customer.id,
    after: { fields: ['phone', 'email'] },
    ipAddress: input.ipAddress,
  });

  return {
    phone: decryptPii(customer.phoneEncrypted) || '',
    email: decryptPii(customer.emailEncrypted) || '',
  };
}

export async function mergeCustomers(input: {
  tenantId: string;
  primaryId: string;
  duplicateId: string;
  proposalId?: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}) {
  if (input.primaryId === input.duplicateId) {
    if (input.proposalId) {
      await prisma.crmCustomerMergeProposal.updateMany({
        where: { id: input.proposalId, tenantId: input.tenantId },
        data: { status: 'MERGED', resolvedByUserId: input.actorUserId, resolvedAt: new Date() },
      });
    }
    return { merged: true };
  }

  const [primary, duplicate] = await Promise.all([
    prisma.crmCustomer.findFirst({ where: { id: input.primaryId, tenantId: input.tenantId } }),
    prisma.crmCustomer.findFirst({ where: { id: input.duplicateId, tenantId: input.tenantId } }),
  ]);
  if (!primary || !duplicate) {
    throw new HttpApiError(404, 'CUSTOMER_NOT_FOUND', 'Birləşdiriləcək müştəri tapılmadı.');
  }

  await prisma.$transaction([
    prisma.crmLead.updateMany({
      where: { tenantId: input.tenantId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
    prisma.crmCustomerAttachment.updateMany({
      where: { tenantId: input.tenantId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
    prisma.crmCustomer.update({
      where: { id: primary.id },
      data: {
        firstName: primary.firstName || duplicate.firstName,
        lastName: primary.lastName || duplicate.lastName,
        companyName: primary.companyName || duplicate.companyName,
        phoneEncrypted: primary.phoneEncrypted || duplicate.phoneEncrypted,
        phoneMasked: primary.phoneMasked || duplicate.phoneMasked,
        phoneBlindIndex: primary.phoneBlindIndex || duplicate.phoneBlindIndex,
        emailEncrypted: primary.emailEncrypted || duplicate.emailEncrypted,
        emailMasked: primary.emailMasked || duplicate.emailMasked,
        emailBlindIndex: primary.emailBlindIndex || duplicate.emailBlindIndex,
        notes: [primary.notes, duplicate.notes].filter(Boolean).join('\n---\n'),
      },
    }),
    prisma.crmCustomer.update({
      where: { id: duplicate.id },
      data: { status: 'MERGED', mergedIntoId: primary.id },
    }),
    prisma.crmCustomerMergeProposal.updateMany({
      where: {
        tenantId: input.tenantId,
        OR: [
          ...(input.proposalId ? [{ id: input.proposalId }] : []),
          { duplicateCustomerId: duplicate.id, status: 'PENDING' },
        ],
      },
      data: {
        status: 'MERGED',
        resolvedByUserId: input.actorUserId,
        resolvedAt: new Date(),
      },
    }),
  ]);

  await writeAuditLog({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: 'CRM_CUSTOMERS_MERGED',
    entityType: 'CrmCustomer',
    entityId: primary.id,
    after: { mergedDuplicateId: duplicate.id },
  });

  return { merged: true, primaryCustomerId: primary.id };
}

export async function saveCustomerAttachment(input: {
  tenantId: string;
  customerId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  uploadedByUserId: string;
}) {
  const customer = await prisma.crmCustomer.findFirst({
    where: { id: input.customerId, tenantId: input.tenantId },
    select: { id: true },
  });
  if (!customer) {
    throw new HttpApiError(404, 'CUSTOMER_NOT_FOUND', 'Müştəri tapılmadı.');
  }
  const maxBytes = 10 * 1024 * 1024;
  if (input.buffer.length === 0 || input.buffer.length > maxBytes) {
    throw new HttpApiError(400, 'INVALID_FILE_SIZE', 'Fayl ölçüsü 1 bayt – 10 MB aralığında olmalıdır.');
  }

  const safeOriginal = path.basename(input.fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const storedName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeOriginal}`;
  const tenantDir = path.join(resolveUploadsDir(), input.tenantId.replace(/[^a-zA-Z0-9_-]/g, '_'));
  await fs.mkdir(tenantDir, { recursive: true });
  const fullPath = path.join(tenantDir, storedName);
  await fs.writeFile(fullPath, input.buffer);

  return prisma.crmCustomerAttachment.create({
    data: {
      tenantId: input.tenantId,
      customerId: input.customerId,
      fileName: safeOriginal,
      mimeType: (input.mimeType || 'application/octet-stream').slice(0, 120),
      sizeBytes: input.buffer.length,
      storagePath: fullPath,
      uploadedByUserId: input.uploadedByUserId,
    },
  });
}

export async function deleteCustomerAttachment(tenantId: string, attachmentId: string) {
  const row = await prisma.crmCustomerAttachment.findFirst({
    where: { id: attachmentId, tenantId },
  });
  if (!row) {
    throw new HttpApiError(404, 'ATTACHMENT_NOT_FOUND', 'Fayl tapılmadı.');
  }
  await fs.unlink(row.storagePath).catch(() => {});
  await prisma.crmCustomerAttachment.delete({ where: { id: row.id } });
  return { deleted: true };
}
