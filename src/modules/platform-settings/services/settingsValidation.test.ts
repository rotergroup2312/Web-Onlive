import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_PROVIDER_KEYS,
  AI_PROVIDER_METADATA,
  buildAiConfigSchema,
  getDefaultAiConfig,
  isBlockedMetadataHost,
  maskSecretPreview,
  smtpConfigSchema,
  sqlConfigSchema,
  validateEndpointUrl,
} from './settingsValidation';

test('includes all 6 requested AI providers', () => {
  assert.deepEqual(
    [...AI_PROVIDER_KEYS],
    ['claude', 'groq', 'gemini', 'openai', 'grok', 'local_llm']
  );
  for (const key of AI_PROVIDER_KEYS) {
    const meta = AI_PROVIDER_METADATA[key];
    assert.ok(meta.name.length > 0);
    assert.ok(meta.defaultBaseUrl.startsWith('http'));
    assert.ok(meta.defaultModel.length > 0);
  }
});

test('SQL schema accepts sqlite relative path and rejects traversal', () => {
  const valid = sqlConfigSchema.safeParse({
    engine: 'sqlite',
    database: 'dev.db',
    port: 1,
  });
  assert.equal(valid.success, true);

  const traversal = sqlConfigSchema.safeParse({
    engine: 'sqlite',
    database: '../secret.db',
    port: 1,
  });
  assert.equal(traversal.success, false);

  const missingHostPg = sqlConfigSchema.safeParse({
    engine: 'postgresql',
    host: '',
    database: 'app',
    port: 5432,
  });
  assert.equal(missingHostPg.success, false);

  const metadataPg = sqlConfigSchema.safeParse({
    engine: 'postgresql',
    host: '169.254.169.254',
    database: 'app',
    port: 5432,
  });
  assert.equal(metadataPg.success, false);
});

test('SMTP schema validates email fields and blocks metadata hosts', () => {
  const ok = smtpConfigSchema.safeParse({
    host: 'smtp.gmail.com',
    port: 587,
    encryption: 'tls',
    fromEmail: 'noreply@webonlive.az',
    replyToEmail: 'support@webonlive.az',
  });
  assert.equal(ok.success, true);

  const badEmail = smtpConfigSchema.safeParse({
    host: 'smtp.gmail.com',
    port: 587,
    encryption: 'tls',
    fromEmail: 'not-an-email',
  });
  assert.equal(badEmail.success, false);

  const blocked = smtpConfigSchema.safeParse({
    host: '169.254.169.254',
    port: 587,
    encryption: 'tls',
  });
  assert.equal(blocked.success, false);
});

test('AI URL validation enforces official hosts for cloud providers and blocks metadata for Local LLM', () => {
  const openaiDefault = getDefaultAiConfig('openai');
  assert.equal(buildAiConfigSchema('openai').safeParse(openaiDefault).success, true);

  const spoofedOpenAi = buildAiConfigSchema('openai').safeParse({
    ...openaiDefault,
    baseUrl: 'https://evil.example.com/v1',
  });
  assert.equal(spoofedOpenAi.success, false);

  const httpClaude = buildAiConfigSchema('claude').safeParse({
    ...getDefaultAiConfig('claude'),
    baseUrl: 'http://api.anthropic.com',
  });
  assert.equal(httpClaude.success, false);

  const localOk = buildAiConfigSchema('local_llm').safeParse({
    ...getDefaultAiConfig('local_llm'),
    baseUrl: 'http://127.0.0.1:11434/v1',
  });
  assert.equal(localOk.success, true);

  const localMeta = buildAiConfigSchema('local_llm').safeParse({
    ...getDefaultAiConfig('local_llm'),
    baseUrl: 'http://169.254.169.254/latest/meta-data',
  });
  assert.equal(localMeta.success, false);

  assert.equal(isBlockedMetadataHost('metadata.google.internal'), true);
  assert.equal(
    validateEndpointUrl('https://user:pass@api.openai.com/v1', {
      allowHttp: false,
      allowedHosts: ['api.openai.com'],
    }).ok,
    false
  );
});

test('secret hint masks secrets without exposing plaintext', () => {
  assert.equal(maskSecretPreview(null), null);
  assert.equal(maskSecretPreview(''), null);
  assert.equal(maskSecretPreview('abc'), '••••');
  assert.equal(maskSecretPreview('sk-proj-1234567890abcd'), '••••abcd');
});
