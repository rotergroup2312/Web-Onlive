import crypto from 'node:crypto';
import { normalizeEmail, normalizePhone } from './piiCrypto';

export interface NormalizedLeadInput {
  firstName: string;
  lastName: string;
  companyName: string;
  phone: string;
  email: string;
  summary: string;
  estimatedValue: number;
  currency: string;
  customFields: Record<string, unknown>;
  rawPayload: Record<string, unknown>;
  externalId?: string;
}

export interface ChannelAdapterDescriptor {
  adapterType: string;
  label: string;
  connectionModes: Array<'manual' | 'api' | 'webhook' | 'import'>;
  status: 'active' | 'plugin_ready';
  description: string;
  samplePayload: Record<string, unknown>;
  requiredConfigKeys: string[];
}

export interface ChannelAdapter {
  descriptor: ChannelAdapterDescriptor;
  verifySignature?(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    secret: string
  ): boolean;
  normalizePayload(raw: Record<string, unknown>): NormalizedLeadInput;
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(',', '.').replace(/[^\d.-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const cleaned = fullName.trim();
  if (!cleaned) return { firstName: '', lastName: '' };
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function baseNormalize(raw: Record<string, unknown>): NormalizedLeadInput {
  const rawFirst = asString(raw.firstName ?? raw.first_name ?? raw.ad ?? raw.name_first);
  const rawLast = asString(raw.lastName ?? raw.last_name ?? raw.soyad ?? raw.name_last);
  const combinedName = asString(raw.fullName ?? raw.full_name ?? raw.name ?? raw.customerName ?? raw.ad_soyad);
  const split = !rawFirst && combinedName ? splitFullName(combinedName) : { firstName: rawFirst, lastName: rawLast };

  const customFields: Record<string, unknown> = {};
  if (raw.customFields && typeof raw.customFields === 'object' && !Array.isArray(raw.customFields)) {
    Object.assign(customFields, raw.customFields);
  }
  if (raw.custom_fields && typeof raw.custom_fields === 'object' && !Array.isArray(raw.custom_fields)) {
    Object.assign(customFields, raw.custom_fields);
  }

  return {
    firstName: (split.firstName || rawFirst || '').slice(0, 100),
    lastName: (split.lastName || rawLast || '').slice(0, 100),
    companyName: asString(raw.companyName ?? raw.company_name ?? raw.company ?? raw.sirket).slice(0, 160),
    phone: normalizePhone(asString(raw.phone ?? raw.telefon ?? raw.mobile ?? raw.tel)),
    email: normalizeEmail(asString(raw.email ?? raw.e_poct ?? raw.mail)),
    summary: asString(raw.summary ?? raw.message ?? raw.note ?? raw.notes ?? raw.qeyd ?? raw.mesaj).slice(0, 2000),
    estimatedValue: Math.max(0, asNumber(raw.estimatedValue ?? raw.estimated_value ?? raw.value ?? raw.amount ?? raw.mebleg, 0)),
    currency: (asString(raw.currency ?? raw.valyuta, 'AZN') || 'AZN').toUpperCase().slice(0, 8),
    customFields,
    rawPayload: raw,
    externalId: asString(raw.externalId ?? raw.external_id ?? raw.idempotencyKey ?? raw.id) || undefined,
  };
}

export function verifyHmacSha256Signature(
  rawBody: string,
  signatureHeader: string | string[] | undefined,
  secret: string
): boolean {
  if (!secret) return false;
  const rawSig = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
  if (!rawSig) return false;
  const provided = rawSig.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export function signWebhookBody(rawBody: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
}

const ADAPTER_LIST: ChannelAdapter[] = [
  {
    descriptor: {
      adapterType: 'manual',
      label: 'Əl ilə daxiletmə',
      connectionModes: ['manual'],
      status: 'active',
      description: 'Ofisə gəliş, telefon zəngi və ya tövsiyə müraciətlərinin əməkdaş tərəfindən daxil edilməsi.',
      requiredConfigKeys: [],
      samplePayload: {
        firstName: 'Elvin',
        lastName: 'Məmmədov',
        phone: '+994501234567',
        email: 'elvin@example.az',
        companyName: 'Nümunə MMC',
        summary: 'Korporativ xidmət üzrə qiymət təklifi istənilir.',
        estimatedValue: 1500,
      },
    },
    normalizePayload: (raw) => baseNormalize(raw),
  },
  {
    descriptor: {
      adapterType: 'web_form_api',
      label: 'Veb-sayt forması (REST API)',
      connectionModes: ['api', 'manual'],
      status: 'active',
      description: 'Açıq REST endpoint üzərindən sayt formaları, landing səhifələr və əlaqə bloklarının qoşulması.',
      requiredConfigKeys: [],
      samplePayload: {
        fullName: 'Aysel Həsənova',
        phone: '0552223344',
        email: 'aysel@company.az',
        company: 'Bakı Texno',
        message: 'Saytdakı forma üzərindən müraciət.',
        value: 800,
      },
    },
    normalizePayload: (raw) => baseNormalize(raw),
  },
  {
    descriptor: {
      adapterType: 'webhook_hmac',
      label: 'Webhook (HMAC-SHA256)',
      connectionModes: ['webhook', 'api'],
      status: 'active',
      description: 'X-CRM-Signature (HMAC-SHA256) və idempotency açarı ilə təhlükəsiz xarici sistem inteqrasiyası.',
      requiredConfigKeys: [],
      samplePayload: {
        external_id: 'ext-10001',
        first_name: 'Kamran',
        last_name: 'Əliyev',
        phone: '+994705556677',
        email: 'kamran@client.az',
        summary: 'Xarici CRM / reklam webhook sorğusu.',
        estimated_value: 2400,
      },
    },
    verifySignature: (rawBody, headers, secret) =>
      verifyHmacSha256Signature(
        rawBody,
        headers['x-crm-signature'] ?? headers['x-hub-signature-256'],
        secret
      ),
    normalizePayload: (raw) => baseNormalize(raw),
  },
  {
    descriptor: {
      adapterType: 'csv_xlsx_import',
      label: 'Fayl importu (CSV / Excel)',
      connectionModes: ['import'],
      status: 'active',
      description: 'CSV və ya .xlsx fayllarından toplu müraciət yüklənməsi və növbə ilə emalı.',
      requiredConfigKeys: [],
      samplePayload: {
        ad: 'Nigar',
        soyad: 'Quliyeva',
        telefon: '+994513334455',
        e_poct: 'nigar@example.az',
        sirket: 'Xəzər Servis',
        qeyd: 'Sərgi siyahısından import',
      },
    },
    normalizePayload: (raw) => baseNormalize(raw),
  },
  {
    descriptor: {
      adapterType: 'telegram',
      label: 'Telegram Bot (Plugin)',
      connectionModes: ['webhook'],
      status: 'plugin_ready',
      description: 'Telegram bot mesajlarını və əlaqə kontaktlarını müraciətə çevirən hazır adapter interfeysi.',
      requiredConfigKeys: ['botToken'],
      samplePayload: {
        message: {
          message_id: 42,
          from: { first_name: 'Murad', last_name: 'Kərimov', username: 'murad_k' },
          text: 'Salam, məhsul haqqında məlumat almaq istəyirəm.',
        },
      },
    },
    normalizePayload: (raw) => {
      const msg = (raw.message as Record<string, unknown>) || raw;
      const from = (msg.from as Record<string, unknown>) || {};
      const contact = (msg.contact as Record<string, unknown>) || {};
      return baseNormalize({
        externalId: asString(msg.message_id ?? raw.update_id),
        firstName: asString(contact.first_name ?? from.first_name ?? raw.firstName),
        lastName: asString(contact.last_name ?? from.last_name ?? raw.lastName),
        phone: asString(contact.phone_number ?? raw.phone),
        summary: asString(msg.text ?? msg.caption ?? raw.summary),
        customFields: from.username ? { telegram_username: from.username } : {},
      });
    },
  },
  {
    descriptor: {
      adapterType: 'whatsapp',
      label: 'WhatsApp Business (Plugin)',
      connectionModes: ['webhook'],
      status: 'plugin_ready',
      description: 'WhatsApp Cloud API webhook formatını dəstəkləyən qoşulmağa hazır adapter.',
      requiredConfigKeys: ['phoneNumberId', 'verifyToken'],
      samplePayload: {
        from: '+994558889900',
        profile: { name: 'Orxan Rzayev' },
        text: { body: 'Qiymət siyahısını göndərə bilərsiniz?' },
      },
    },
    verifySignature: (rawBody, headers, secret) =>
      verifyHmacSha256Signature(rawBody, headers['x-hub-signature-256'] ?? headers['x-crm-signature'], secret),
    normalizePayload: (raw) => {
      const profile = (raw.profile as Record<string, unknown>) || {};
      const text = (raw.text as Record<string, unknown>) || {};
      return baseNormalize({
        externalId: asString(raw.id),
        fullName: asString(profile.name ?? raw.fullName),
        phone: asString(raw.from ?? raw.phone),
        summary: asString(text.body ?? raw.summary),
      });
    },
  },
  {
    descriptor: {
      adapterType: 'meta_leads',
      label: 'Meta / Instagram Lead Ads (Plugin)',
      connectionModes: ['webhook'],
      status: 'plugin_ready',
      description: 'Facebook & Instagram Lead Ads formalarından gələn sahələri avtomatik map edən adapter.',
      requiredConfigKeys: ['pageId', 'verifyToken'],
      samplePayload: {
        leadgen_id: 'meta-9988',
        field_data: [
          { name: 'full_name', values: ['Leyla Vəliyeva'] },
          { name: 'phone_number', values: ['+994509991122'] },
          { name: 'email', values: ['leyla@example.az'] },
        ],
      },
    },
    verifySignature: (rawBody, headers, secret) =>
      verifyHmacSha256Signature(rawBody, headers['x-hub-signature-256'] ?? headers['x-crm-signature'], secret),
    normalizePayload: (raw) => {
      const mapped: Record<string, unknown> = { ...raw };
      if (Array.isArray(raw.field_data)) {
        for (const item of raw.field_data) {
          if (item && typeof item === 'object') {
            const rec = item as { name?: string; values?: unknown[] };
            if (rec.name && Array.isArray(rec.values) && rec.values.length > 0) {
              mapped[rec.name] = rec.values[0];
            }
          }
        }
      }
      return baseNormalize({
        ...mapped,
        externalId: asString(mapped.leadgen_id ?? mapped.externalId),
        phone: asString(mapped.phone_number ?? mapped.phone),
      });
    },
  },
  {
    descriptor: {
      adapterType: 'email_imap',
      label: 'E-poçt IMAP / Webhook (Plugin)',
      connectionModes: ['api', 'webhook'],
      status: 'plugin_ready',
      description: 'Daxil olan e-poçt sorğularını müraciət kimi qeydə alan adapter.',
      requiredConfigKeys: ['mailbox'],
      samplePayload: {
        fromName: 'Səbinə Cəfərova',
        fromEmail: 'sabina@partner.az',
        subject: 'Əməkdaşlıq təklifi',
        body: 'Salam, tərəfdaşlıq şərtlərini müzakirə etmək istərdik.',
      },
    },
    normalizePayload: (raw) =>
      baseNormalize({
        externalId: asString(raw.messageId ?? raw.externalId),
        fullName: asString(raw.fromName ?? raw.fullName),
        email: asString(raw.fromEmail ?? raw.from ?? raw.email),
        summary: [asString(raw.subject), asString(raw.body ?? raw.text)].filter(Boolean).join(' — '),
      }),
  },
];

const ADAPTER_MAP = new Map<string, ChannelAdapter>();
for (const adapter of ADAPTER_LIST) {
  ADAPTER_MAP.set(adapter.descriptor.adapterType, adapter);
}

export function registerChannelAdapter(adapter: ChannelAdapter): void {
  ADAPTER_MAP.set(adapter.descriptor.adapterType, adapter);
}

export function listChannelAdapters(): ChannelAdapterDescriptor[] {
  return Array.from(ADAPTER_MAP.values()).map((a) => a.descriptor);
}

export function getChannelAdapter(adapterType: string): ChannelAdapter {
  return ADAPTER_MAP.get(adapterType) ?? ADAPTER_MAP.get('manual')!;
}
