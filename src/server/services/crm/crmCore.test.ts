import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBlindIndex,
  decryptPii,
  encryptPii,
  maskEmail,
  maskPhone,
  normalizeEmail,
  normalizePhone,
} from './piiCrypto';
import {
  getChannelAdapter,
  signWebhookBody,
  verifyHmacSha256Signature,
} from './channelAdapterRegistry';
import { validateJourneyGraph } from './journeyValidator';
import { evaluateConditionObj } from './leadPipelineService';

test('PII normalization, masking, encryption, and blind index are deterministic & reversible', () => {
  assert.equal(normalizePhone('050 123 45 67'), '+994501234567');
  assert.equal(normalizePhone('+994 (55) 222-33-44'), '+994552223344');
  assert.equal(normalizeEmail('  User@Example.AZ '), 'user@example.az');

  assert.equal(maskPhone('0501234567'), '+994 ** *** ** 67');
  assert.equal(maskEmail('kamran@company.az'), 'ka***@c***.az');

  const enc = encryptPii('+994501234567');
  assert.ok(enc && enc.startsWith('pii1:'));
  assert.ok(!enc.includes('501234567'));
  assert.equal(decryptPii(enc), '+994501234567');

  const idxA = computeBlindIndex('tenant-1', 'phone', '0501234567');
  const idxB = computeBlindIndex('tenant-1', 'phone', '+994 50 123 45 67');
  const idxOtherTenant = computeBlindIndex('tenant-2', 'phone', '+994501234567');
  assert.equal(idxA, idxB);
  assert.notEqual(idxA, idxOtherTenant);
});

test('Webhook HMAC-SHA256 verification and adapter normalization work accurately', () => {
  const payload = JSON.stringify({
    external_id: 'lead-101',
    fullName: 'Aysel Həsənova',
    telefon: '0552223344',
    e_poct: 'AYSEL@TEST.AZ',
    company: 'Bakı MMC',
    mebleg: '1250',
  });
  const secret = 'test-webhook-secret-12345';
  const sig = signWebhookBody(payload, secret);

  assert.equal(verifyHmacSha256Signature(payload, sig, secret), true);
  assert.equal(verifyHmacSha256Signature(payload, sig, 'wrong-secret'), false);
  assert.equal(verifyHmacSha256Signature(`${payload} `, sig, secret), false);

  const normalized = getChannelAdapter('webhook_hmac').normalizePayload(JSON.parse(payload));
  assert.equal(normalized.firstName, 'Aysel');
  assert.equal(normalized.lastName, 'Həsənova');
  assert.equal(normalized.phone, '+994552223344');
  assert.equal(normalized.email, 'aysel@test.az');
  assert.equal(normalized.estimatedValue, 1250);
  assert.equal(normalized.externalId, 'lead-101');
});

test('Journey graph validator detects cycles, dead-ends, unreachable nodes, and passes valid DAG', () => {
  // Valid DAG
  const validRes = validateJourneyGraph(
    [
      { id: 's1', stageKey: 'start', title: 'Yeni', stageType: 'START' },
      { id: 's2', stageKey: 'call', title: 'Zəng', stageType: 'STEP' },
      { id: 's3', stageKey: 'won', title: 'Satış', stageType: 'WON' },
      { id: 's4', stageKey: 'lost', title: 'İtirildi', stageType: 'LOST' },
    ],
    [
      { fromStageId: 's1', toStageId: 's2' },
      { fromStageId: 's2', toStageId: 's3' },
      { fromStageId: 's2', toStageId: 's4' },
    ]
  );
  assert.equal(validRes.valid, true);
  assert.equal(validRes.errors.length, 0);

  // Cycle detection
  const cycleRes = validateJourneyGraph(
    [
      { id: 'a', stageKey: 'a', title: 'A', stageType: 'START' },
      { id: 'b', stageKey: 'b', title: 'B', stageType: 'STEP' },
    ],
    [
      { fromStageId: 'a', toStageId: 'b' },
      { fromStageId: 'b', toStageId: 'a' },
    ]
  );
  assert.equal(cycleRes.valid, false);
  assert.ok(cycleRes.errors.some((e) => e.code === 'CYCLE_DETECTED'));

  // Dead-end + unreachable
  const deadRes = validateJourneyGraph(
    [
      { id: 's1', stageKey: 'start', title: 'Start', stageType: 'START' },
      { id: 's2', stageKey: 'orphan', title: 'Orphan', stageType: 'STEP' },
    ],
    []
  );
  assert.equal(deadRes.valid, false);
  assert.ok(deadRes.errors.some((e) => e.code === 'DEAD_END_STAGE'));
  assert.ok(deadRes.errors.some((e) => e.code === 'UNREACHABLE_STAGE'));
});

test('Automation condition evaluator supports numeric and string operators', () => {
  assert.equal(
    evaluateConditionObj('{"estimatedValue":{"gte":1000}}', { estimatedValue: 1500 }),
    true
  );
  assert.equal(
    evaluateConditionObj('{"estimatedValue":{"gte":1000}}', { estimatedValue: 500 }),
    false
  );
  assert.equal(
    evaluateConditionObj('{"channelKey":{"contains":"insta"}}', { channelKey: 'instagram_ads' }),
    true
  );
});
