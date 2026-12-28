import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, { after, before } from 'node:test';

const tempDbPath = path.resolve(process.cwd(), 'prisma', 'test-crm.db');
process.env.DATABASE_URL = `file:${tempDbPath}`;

import { createApiApp } from '../../app';
import { prisma } from '../../db/prisma';
import { bootstrapDatabase } from '../../db/bootstrap';
import { ensureSaasCatalogAndPlansSeeded } from '../../db/saasCatalogSeed';
import { hashPassword } from '../../security/authCrypto';
import { signWebhookBody } from './channelAdapterRegistry';

let server: http.Server;
let baseUrl: string;

async function api<T = Record<string, unknown>>(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: T; rawBuffer?: Buffer }> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(opts.headers ?? {}),
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('spreadsheetml') || ct.includes('pdf')) {
    const ab = await res.arrayBuffer();
    return { status: res.status, body: {} as T, rawBuffer: Buffer.from(ab) };
  }
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed as T };
}

before(async () => {
  for (const suffix of ['', '-journal', '-shm', '-wal']) {
    const f = `${tempDbPath}${suffix}`;
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  }
  execSync(`DATABASE_URL="file:${tempDbPath}" npx prisma db push --accept-data-loss --skip-generate`, {
    stdio: 'pipe',
  });
  await bootstrapDatabase();
  await ensureSaasCatalogAndPlansSeeded();
  const app = createApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
  for (const suffix of ['', '-journal', '-shm', '-wal']) {
    const f = `${tempDbPath}${suffix}`;
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  }
});

test('End-to-end CRM Lead Acquisition, Journey Versioning, SLA Timing, Dedupe, Isolation & Exports', async () => {
  const proPlan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: 'pro' } });

  // Create Tenant A & Tenant B directly in isolated test DB
  const tenantA = await prisma.tenant.create({
    data: { name: 'Tenant Alpha CRM', slug: 'tenant-alpha-crm', status: 'ACTIVE' },
  });
  const tenantB = await prisma.tenant.create({
    data: { name: 'Tenant Beta CRM', slug: 'tenant-beta-crm', status: 'ACTIVE' },
  });

  const pwHash = await hashPassword('StrongPass!2026');
  const adminA = await prisma.userAccount.create({
    data: {
      tenantId: tenantA.id,
      fullName: 'Alpha Admin',
      email: 'alpha-crm@test.az',
      passwordHash: pwHash,
      role: 'Admin',
      isActive: true,
    },
  });
  const emp1 = await prisma.userAccount.create({
    data: {
      tenantId: tenantA.id,
      fullName: 'İcraçı Bir',
      email: 'emp1@test.az',
      passwordHash: pwHash,
      role: 'Employee',
      isActive: true,
    },
  });
  const emp2 = await prisma.userAccount.create({
    data: {
      tenantId: tenantA.id,
      fullName: 'İcraçı İki',
      email: 'emp2@test.az',
      passwordHash: pwHash,
      role: 'Employee',
      isActive: true,
    },
  });
  const supervisor = await prisma.userAccount.create({
    data: {
      tenantId: tenantA.id,
      fullName: 'Nəzarətçi Rəhbər',
      email: 'sup@test.az',
      passwordHash: pwHash,
      role: 'Manager',
      isActive: true,
    },
  });

  const adminB = await prisma.userAccount.create({
    data: {
      tenantId: tenantB.id,
      fullName: 'Beta Admin',
      email: 'beta-crm@test.az',
      passwordHash: pwHash,
      role: 'Admin',
      isActive: true,
    },
  });

  const endsAt = new Date(Date.now() + 30 * 86400_000);
  await prisma.adminSubscription.createMany({
    data: [
      { tenantId: tenantA.id, adminUserId: adminA.id, planId: proPlan.id, status: 'ACTIVE', endsAt, isCurrent: true },
      { tenantId: tenantB.id, adminUserId: adminB.id, planId: proPlan.id, status: 'ACTIVE', endsAt, isCurrent: true },
    ],
  });

  // Login Tenant A & B
  const loginA = await api<{ token: string }>('POST', '/api/auth/login', {
    body: { email: 'alpha-crm@test.az', password: 'StrongPass!2026' },
  });
  assert.equal(loginA.status, 200);
  const tokenA = loginA.body.token;

  const loginB = await api<{ token: string }>('POST', '/api/auth/login', {
    body: { email: 'beta-crm@test.az', password: 'StrongPass!2026' },
  });
  assert.equal(loginB.status, 200);
  const tokenB = loginB.body.token;

  // 1. Create Journey with cycle first -> validation MUST block publish
  const jCreate = await api<{ journey: { id: string } }>('POST', '/api/crm/journeys', {
    token: tokenA,
    body: { name: 'Əsas Satış Yolu' },
  });
  assert.equal(jCreate.status, 201);
  const journeyId = jCreate.body.journey.id;

  const badSave = await api<{ validation: { valid: boolean } }>(
    'PUT',
    `/api/crm/journeys/${journeyId}/draft`,
    {
      token: tokenA,
      body: {
        stages: [
          { stageKey: 's1', title: 'Başla', stageType: 'START', positionX: 50, positionY: 100 },
          { stageKey: 's2', title: 'Zəng', stageType: 'STEP', positionX: 300, positionY: 100 },
        ],
        transitions: [
          { fromStageKey: 's1', toStageKey: 's2', label: 'İrəli' },
          { fromStageKey: 's2', toStageKey: 's1', label: 'Geri dövr' },
        ],
      },
    }
  );
  assert.equal(badSave.status, 200);
  assert.equal(badSave.body.validation.valid, false);
  const badPub = await api('POST', `/api/crm/journeys/${journeyId}/publish`, { token: tokenA });
  assert.equal(badPub.status, 422);

  // Fix journey with valid DAG + automation rule and publish v1
  const goodSave = await api<{ validation: { valid: boolean } }>(
    'PUT',
    `/api/crm/journeys/${journeyId}/draft`,
    {
      token: tokenA,
      body: {
        stages: [
          { stageKey: 'start', title: 'Yeni müraciət', stageType: 'START', slaMinutes: 30, requiredFields: [], positionX: 50, positionY: 120 },
          { stageKey: 'proposal', title: 'Təklif', stageType: 'STEP', slaMinutes: 60, requiredFields: ['budget'], positionX: 320, positionY: 120 },
          { stageKey: 'won', title: 'Satış', stageType: 'WON', slaMinutes: 0, positionX: 600, positionY: 60 },
          { stageKey: 'lost', title: 'İtirildi', stageType: 'LOST', slaMinutes: 0, positionX: 600, positionY: 200 },
        ],
        transitions: [
          { fromStageKey: 'start', toStageKey: 'proposal', label: 'Təklif hazırla', outcomeMatch: 'qualified' },
          { fromStageKey: 'proposal', toStageKey: 'won', label: 'Qəbul edildi', outcomeMatch: 'won' },
          { fromStageKey: 'proposal', toStageKey: 'lost', label: 'İmtina', outcomeMatch: 'lost' },
        ],
        automationRules: [
          {
            stageKey: 'start',
            name: 'Yüksək büdcə xəbərdarlığı',
            triggerEvent: 'ON_LEAD_CREATED',
            conditionJson: '{"estimatedValue":{"gte":2000}}',
            actionType: 'SEND_NOTIFICATION',
            actionConfigJson: '{"channels":["IN_APP"],"templateKey":"lead_assigned"}',
          },
        ],
      },
    }
  );
  assert.equal(goodSave.body.validation.valid, true);
  const pubRes = await api<{ journey: { activeVersionId: string } }>(
    'POST',
    `/api/crm/journeys/${journeyId}/publish`,
    { token: tokenA }
  );
  assert.equal(pubRes.status, 200);
  const v1Id = pubRes.body.journey.activeVersionId;

  // 2. Categories & Channel with round-robin + webhook HMAC secret
  const catsRes = await api<{ items: Array<{ id: string; code: string }> }>(
    'GET',
    '/api/crm/channel-categories',
    { token: tokenA }
  );
  assert.ok(catsRes.body.items.length >= 8);
  const webCat = catsRes.body.items.find((c) => c.code === 'web_form')!;

  const chRes = await api<{
    item: { id: string; channelKey: string; webhookSecretOnce: string };
  }>('POST', '/api/crm/channels', {
    token: tokenA,
    body: {
      name: 'Sayt Əlaqə Webhook',
      categoryId: webCat.id,
      adapterType: 'webhook_hmac',
      connectionMode: 'webhook',
      journeyId,
      assignmentRule: {
        strategy: 'round_robin',
        supervisorUserId: supervisor.id,
        assigneePool: [emp1.id, emp2.id],
        respectSchedule: false,
        respectLeave: true,
      },
    },
  });
  assert.equal(chRes.status, 201);
  const { id: channelId, channelKey, webhookSecretOnce } = chRes.body.item;

  // 3. Invalid HMAC signature -> 401 and logged as DEAD_LETTER
  const badWebhook = await api('POST', `/api/webhooks/crm/${channelKey}`, {
    headers: { 'x-crm-signature': 'sha256=' + '0'.repeat(64) },
    body: { firstName: 'Hack', phone: '0500000000' },
  });
  assert.equal(badWebhook.status, 401);

  // 4. Valid HMAC webhook -> Lead 1 assigned to emp1, Lead 2 (duplicate phone!) matched to same customer & assigned to emp2
  const payload1 = {
    external_id: 'idem-001',
    firstName: 'Rəşad',
    lastName: 'Qasımov',
    phone: '0501234567',
    email: 'rashad@example.az',
    companyName: 'Qasımov MMC',
    estimatedValue: 3000,
    summary: 'Korporativ paket',
  };
  const sig1 = signWebhookBody(JSON.stringify(payload1), webhookSecretOnce);
  const wh1 = await api<{ leadId: string; duplicate: boolean }>('POST', `/api/webhooks/crm/${channelKey}`, {
    headers: { 'x-crm-signature': sig1, 'x-idempotency-key': 'idem-001' },
    body: payload1,
  });
  assert.equal(wh1.status, 202);
  assert.equal(wh1.body.duplicate, false);

  // Duplicate idempotency key -> idempotent 200, no duplicate lead created
  const wh1Dup = await api<{ leadId: string; duplicate: boolean }>('POST', `/api/webhooks/crm/${channelKey}`, {
    headers: { 'x-crm-signature': sig1, 'x-idempotency-key': 'idem-001' },
    body: payload1,
  });
  assert.equal(wh1Dup.status, 200);
  assert.equal(wh1Dup.body.duplicate, true);
  assert.equal(wh1Dup.body.leadId, wh1.body.leadId);

  // Put emp2 on leave with supervisor fallback test after checking round-robin
  const payload2 = {
    external_id: 'idem-002',
    firstName: 'Rəşad',
    lastName: 'Qasımov',
    phone: '+994 50 123 45 67',
    email: 'rashad@example.az',
    estimatedValue: 1500,
  };
  const sig2 = signWebhookBody(JSON.stringify(payload2), webhookSecretOnce);
  const wh2 = await api<{ leadId: string }>('POST', `/api/webhooks/crm/${channelKey}`, {
    headers: { 'x-crm-signature': sig2, 'x-idempotency-key': 'idem-002' },
    body: payload2,
  });
  assert.equal(wh2.status, 202);

  const l1 = await prisma.crmLead.findUniqueOrThrow({ where: { id: wh1.body.leadId } });
  const l2 = await prisma.crmLead.findUniqueOrThrow({ where: { id: wh2.body.leadId } });
  assert.equal(l1.assignedUserId, emp1.id);
  assert.equal(l2.assignedUserId, emp2.id); // Round-robin!
  assert.equal(l1.customerId, l2.customerId); // Blind-index dedupe linked!
  assert.equal(l1.journeyVersionId, v1Id);

  // Put both employees on leave -> supervisor fallback!
  await prisma.crmEmployeeSchedule.createMany({
    data: [
      { tenantId: tenantA.id, userId: emp1.id, isOnLeave: true },
      { tenantId: tenantA.id, userId: emp2.id, isOnLeave: true },
    ],
  });
  const testLead = await api<{ leadId: string; assignmentDecision: { reason: string } }>(
    'POST',
    `/api/crm/channels/${channelId}/test`,
    { token: tokenA, body: { firstName: 'Fallback', phone: '0559998877' } }
  );
  assert.equal(testLead.status, 201);
  const l3 = await prisma.crmLead.findUniqueOrThrow({ where: { id: testLead.body.leadId } });
  assert.equal(l3.assignedUserId, supervisor.id);
  assert.equal(testLead.body.assignmentDecision.reason, 'SUPERVISOR_FALLBACK');

  // 5. Encrypted PII & Audited Reveal
  const cust = await prisma.crmCustomer.findUniqueOrThrow({ where: { id: l1.customerId } });
  assert.ok(cust.phoneEncrypted && !cust.phoneEncrypted.includes('501234567'));
  assert.equal(cust.phoneMasked, '+994 ** *** ** 67');

  const revealed = await api<{ phone: string; email: string }>(
    'POST',
    `/api/crm/customers/${cust.id}/reveal-pii`,
    { token: tokenA }
  );
  assert.equal(revealed.status, 200);
  assert.equal(revealed.body.phone, '+994501234567');
  const piiAudit = await prisma.auditLog.findFirst({
    where: { tenantId: tenantA.id, action: 'CRM_PII_REVEALED', entityId: cust.id },
  });
  assert.ok(piiAudit);

  // 6. Immutable SLA timestamps
  const leadDetail = await api<{ lead: { tasks: Array<{ id: string }> } }>(
    'GET',
    `/api/crm/leads/${l1.id}`,
    { token: tokenA }
  );
  const taskId = leadDetail.body.lead.tasks[0].id;
  await api('POST', `/api/crm/tasks/${taskId}/mark-viewed`, { token: tokenA });
  const tAfterView1 = await prisma.crmWorkTask.findUniqueOrThrow({ where: { id: taskId } });
  assert.ok(tAfterView1.firstViewedAt);
  await new Promise((r) => setTimeout(r, 30));
  await api('POST', `/api/crm/tasks/${taskId}/mark-viewed`, { token: tokenA });
  const tAfterView2 = await prisma.crmWorkTask.findUniqueOrThrow({ where: { id: taskId } });
  assert.equal(tAfterView1.firstViewedAt!.getTime(), tAfterView2.firstViewedAt!.getTime());

  await api('POST', `/api/crm/tasks/${taskId}/start`, { token: tokenA });
  const doneRes = await api('POST', `/api/crm/tasks/${taskId}/complete`, {
    token: tokenA,
    body: { outcome: 'Əlaqə saxlanıldı', workNote: 'Qiymət təklifi göndərildi' },
  });
  assert.equal(doneRes.status, 200);
  const tDone = await prisma.crmWorkTask.findUniqueOrThrow({ where: { id: taskId } });
  assert.ok(tDone.completedAt && tDone.reactionSeconds !== null && tDone.executionSeconds !== null);

  // Double-complete blocked (immutable)
  const doubleComplete = await api('POST', `/api/crm/tasks/${taskId}/complete`, {
    token: tokenA,
    body: { outcome: 'Dəyişmək cəhdi' },
  });
  assert.equal(doubleComplete.status, 409);

  // 7. Advance stage with required-field check -> WON
  const adv1 = await api('POST', `/api/crm/leads/${l1.id}/advance`, {
    token: tokenA,
    body: { outcome: 'qualified' },
  });
  assert.equal(adv1.status, 200);

  const missingBudget = await api('POST', `/api/crm/leads/${l1.id}/advance`, {
    token: tokenA,
    body: { outcome: 'won' },
  });
  assert.equal(missingBudget.status, 422);

  const wonRes = await api('POST', `/api/crm/leads/${l1.id}/advance`, {
    token: tokenA,
    body: { outcome: 'won', fieldUpdates: { budget: '3000 AZN' } },
  });
  assert.equal(wonRes.status, 200);

  // 8. Cross-tenant isolation: Tenant B CANNOT see Tenant A's leads or customers
  const bLeadRead = await api('GET', `/api/crm/leads/${l1.id}`, { token: tokenB });
  assert.equal(bLeadRead.status, 404);
  const bCustRead = await api('GET', `/api/crm/customers/${cust.id}`, { token: tokenB });
  assert.equal(bCustRead.status, 404);
  const bList = await api<{ total: number }>('GET', '/api/crm/leads', { token: tokenB });
  assert.equal(bList.body.total, 0);

  // 9. Reports & real Excel / PDF exports
  const repRes = await api<{ summary: { totalLeads: number; wonLeads: number } }>(
    'GET',
    '/api/crm/reports/summary',
    { token: tokenA }
  );
  assert.equal(repRes.status, 200);
  assert.equal(repRes.body.summary.totalLeads, 3);
  assert.equal(repRes.body.summary.wonLeads, 1);

  const xlsxRes = await api('GET', '/api/crm/reports/export?format=xlsx', { token: tokenA });
  assert.equal(xlsxRes.status, 200);
  assert.ok(xlsxRes.rawBuffer && xlsxRes.rawBuffer.length > 1000);
  // XLSX ZIP header PK
  assert.equal(xlsxRes.rawBuffer![0], 0x50);
  assert.equal(xlsxRes.rawBuffer![1], 0x4b);

  const pdfRes = await api('GET', '/api/crm/reports/export?format=pdf', { token: tokenA });
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.rawBuffer && pdfRes.rawBuffer.length > 1000);
  assert.equal(pdfRes.rawBuffer!.subarray(0, 4).toString('utf8'), '%PDF');
});
