import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { AuditLogEntry, AuditSeverity } from '../audit/useAudit';
import type { CustomerRecord, CustomerSegment, CustomerStatus } from '../../modules/customers/types';
import type { DealCard, PipelineStageId } from '../../modules/crm-pipeline/types';
import type {
  OrderChannel,
  OrderLineItem,
  OrderRecord,
  OrderStatus,
} from '../../modules/orders/types';
import type {
  DepartmentRecordItem,
  DepartmentStatus,
  PositionLevel,
  PositionRecordItem,
} from '../../modules/departments/types';
import { auth, db } from './client';
import { emitCloudHydrated } from './cloudEvents';
import { handleFirestoreError, OperationType } from './errors';

export type CatalogDomain = 'services' | 'products' | 'packages';

export interface CatalogCategoryRecord {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface CatalogItemRecord {
  id: string;
  organizationId: string;
  title: string;
  subtitle: string;
  category: string;
  status: 'active' | 'pending' | 'completed' | 'draft';
  amount: number;
  updatedAt: string;
  notes?: string;
}

export interface PersistedDashboardTask {
  id: string;
  organizationId: string;
  category: string;
  tone: 'danger' | 'warning' | 'info';
  message: string;
  timeAgo: string;
}

export interface PersistedSiteSeo {
  seoTitle: string;
  seoDescription: string;
  headCode: string;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const LIST_LIMIT = 200;

const CUSTOMER_SEGMENTS: readonly CustomerSegment[] = ['vip', 'corporate', 'retail'];
const CUSTOMER_STATUSES: readonly CustomerStatus[] = ['active', 'inactive', 'lead'];
const DEAL_STAGES: readonly PipelineStageId[] = [
  'new',
  'contacted',
  'proposal',
  'negotiation',
  'won',
];
const ORDER_CHANNELS: readonly OrderChannel[] = ['website', 'whatsapp', 'pos', 'corporate'];
const ORDER_STATUSES: readonly OrderStatus[] = [
  'pending',
  'processing',
  'completed',
  'cancelled',
];
const PAYMENT_METHODS = ['Kart', 'Nağd', 'Köçürmə'] as const;
const ITEM_STATUSES = ['active', 'pending', 'completed', 'draft'] as const;
const POSITION_LEVELS: readonly PositionLevel[] = [
  'Rəhbər',
  'Senior',
  'Orta (Middle)',
  'Junior',
  'Mütəxəssis',
];
const AUDIT_SEVERITIES: readonly AuditSeverity[] = ['info', 'warning', 'critical'];

const BOOTSTRAPPED_ADMIN_EMAIL = 'mr.amrahmovsumov@gmail.com';

// Snapshot maps prevent redundant Firestore writes on mount / unchanged React effects
const syncedDigests = new Map<string, Map<string, string>>();

function digestBucket(bucketKey: string): Map<string, string> {
  let bucket = syncedDigests.get(bucketKey);
  if (!bucket) {
    bucket = new Map<string, string>();
    syncedDigests.set(bucketKey, bucket);
  }
  return bucket;
}

export function resetSyncSnapshots(): void {
  syncedDigests.clear();
}

export function getVerifiedUid(): string | null {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  return VALID_ID_RE.test(user.uid) ? user.uid : null;
}

function isBootstrappedAdmin(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user && user.emailVerified && user.email === BOOTSTRAPPED_ADMIN_EMAIL
  );
}

export function toFirestoreId(rawId: string, prefix = 'rec'): string {
  const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned.length >= 1 && VALID_ID_RE.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}-${Date.now()}`;
}

function clip(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, maxLen);
}

function clampNum(value: unknown, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(min, Math.min(max, n));
}

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function tsToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return new Date().toISOString();
}

function userCol(uid: string, name: string) {
  return collection(db, 'users', uid, name);
}

function userDoc(uid: string, colName: string, docId: string) {
  return doc(db, 'users', uid, colName, docId);
}

export async function upsertUserWorkspace(
  uid: string,
  displayName: string
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const safeName = clip(displayName || 'İstifadəçi', 120);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.displayName !== safeName) {
      await updateDoc(ref, {
        displayName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------- Customers ----------

function buildCustomerPayload(uid: string, c: CustomerRecord) {
  const base: Record<string, unknown> = {
    ownerId: uid,
    organizationId: clip(c.organizationId, 120),
    fullName: clip(c.fullName.trim() || 'Müştəri', 140),
    email: clip(c.email, 191),
    phone: clip(c.phone, 40),
    city: clip(c.city, 80),
    segment: pickEnum(c.segment, CUSTOMER_SEGMENTS, 'retail'),
    status: pickEnum(c.status, CUSTOMER_STATUSES, 'active'),
    totalSpent: clampNum(c.totalSpent, 0, 1_000_000_000),
    ordersCount: clampNum(c.ordersCount, 0, 1_000_000_000),
  };
  if (typeof c.company === 'string') base.company = clip(c.company, 140);
  if (typeof c.notes === 'string') base.notes = clip(c.notes, 2000);
  return base;
}

export async function cloudCreateCustomer(record: CustomerRecord): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const id = toFirestoreId(record.id, 'cust');
  const path = `users/${uid}/customers/${id}`;
  try {
    await setDoc(userDoc(uid, 'customers', id), {
      ...buildCustomerPayload(uid, record),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateCustomer(record: CustomerRecord): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const id = toFirestoreId(record.id, 'cust');
  const path = `users/${uid}/customers/${id}`;
  const full = buildCustomerPayload(uid, record);
  delete full.ownerId;
  try {
    await updateDoc(userDoc(uid, 'customers', id), {
      ...full,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudDeleteCustomer(id: string): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const docId = toFirestoreId(id, 'cust');
  const path = `users/${uid}/customers/${docId}`;
  try {
    await deleteDoc(userDoc(uid, 'customers', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchCloudCustomers(uid: string): Promise<CustomerRecord[]> {
  const path = `users/${uid}/customers`;
  try {
    const q = query(userCol(uid, 'customers'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        organizationId: clip(data.organizationId, 120),
        fullName: clip(data.fullName, 140),
        ...(typeof data.company === 'string' ? { company: data.company } : {}),
        email: clip(data.email, 191),
        phone: clip(data.phone, 40),
        city: clip(data.city, 80),
        segment: pickEnum(data.segment, CUSTOMER_SEGMENTS, 'retail'),
        status: pickEnum(data.status, CUSTOMER_STATUSES, 'active'),
        totalSpent: clampNum(data.totalSpent, 0, 1_000_000_000),
        ordersCount: clampNum(data.ordersCount, 0, 1_000_000_000),
        createdAt: tsToIso(data.createdAt),
        ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ---------- Pipeline Deals ----------

function buildDealPayload(uid: string, d: DealCard) {
  const base: Record<string, unknown> = {
    ownerId: uid,
    organizationId: clip(d.organizationId, 120),
    title: clip(d.title.trim() || 'Müqavilə', 160),
    company: clip(d.company, 140),
    contactName: clip(d.contactName, 120),
    value: clampNum(d.value, 0, 1_000_000_000),
    probability: clampNum(d.probability, 0, 100),
    columnId: pickEnum(d.columnId, DEAL_STAGES, 'new'),
    owner: clip(d.owner, 120),
    expectedCloseDate: clip(d.expectedCloseDate, 40),
  };
  if (typeof d.notes === 'string') base.notes = clip(d.notes, 2000);
  return base;
}

export async function cloudCreateDeal(deal: DealCard): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const id = toFirestoreId(deal.id, 'deal');
  const path = `users/${uid}/deals/${id}`;
  try {
    await setDoc(userDoc(uid, 'deals', id), {
      ...buildDealPayload(uid, deal),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateDeal(deal: DealCard): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const id = toFirestoreId(deal.id, 'deal');
  const path = `users/${uid}/deals/${id}`;
  const full = buildDealPayload(uid, deal);
  delete full.ownerId;
  try {
    await updateDoc(userDoc(uid, 'deals', id), {
      ...full,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudDeleteDeal(id: string): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const docId = toFirestoreId(id, 'deal');
  const path = `users/${uid}/deals/${docId}`;
  try {
    await deleteDoc(userDoc(uid, 'deals', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchCloudDeals(uid: string): Promise<DealCard[]> {
  const path = `users/${uid}/deals`;
  try {
    const q = query(userCol(uid, 'deals'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        organizationId: clip(data.organizationId, 120),
        title: clip(data.title, 160),
        company: clip(data.company, 140),
        contactName: clip(data.contactName, 120),
        value: clampNum(data.value, 0, 1_000_000_000),
        probability: clampNum(data.probability, 0, 100),
        columnId: pickEnum(data.columnId, DEAL_STAGES, 'new'),
        owner: clip(data.owner, 120),
        expectedCloseDate: clip(data.expectedCloseDate, 40),
        ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ---------- Orders ----------

function sanitizeOrderItems(items: OrderLineItem[]): OrderLineItem[] {
  return (Array.isArray(items) ? items : []).slice(0, 50).map((it) => ({
    name: clip(it?.name, 160),
    quantity: clampNum(it?.quantity, 0, 100_000),
    unitPrice: clampNum(it?.unitPrice, 0, 10_000_000),
  }));
}

export async function cloudCreateOrder(order: OrderRecord): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const id = toFirestoreId(order.id, 'ord');
  const path = `users/${uid}/orders/${id}`;
  const payload: Record<string, unknown> = {
    ownerId: uid,
    organizationId: clip(order.organizationId, 120),
    orderNumber: clip(order.orderNumber || '#WO-0', 40),
    customerName: clip(order.customerName.trim() || 'Müştəri', 140),
    customerPhone: clip(order.customerPhone, 40),
    channel: pickEnum(order.channel, ORDER_CHANNELS, 'website'),
    status: pickEnum(order.status, ORDER_STATUSES, 'pending'),
    paymentMethod: pickEnum(order.paymentMethod, PAYMENT_METHODS, 'Kart'),
    items: sanitizeOrderItems(order.items),
    totalAmount: clampNum(order.totalAmount, -1_000_000_000, 1_000_000_000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof order.notes === 'string') payload.notes = clip(order.notes, 2000);
  try {
    await setDoc(userDoc(uid, 'orders', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateOrderStatus(
  id: string,
  status: OrderStatus,
  previousStatus?: OrderStatus
): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  // Terminal status locking mirrors firestore.rules for non-admin users
  if (
    previousStatus &&
    (previousStatus === 'completed' || previousStatus === 'cancelled') &&
    !isBootstrappedAdmin()
  ) {
    return;
  }
  const docId = toFirestoreId(id, 'ord');
  const path = `users/${uid}/orders/${docId}`;
  try {
    await updateDoc(userDoc(uid, 'orders', docId), {
      status: pickEnum(status, ORDER_STATUSES, 'pending'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudDeleteOrder(id: string): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const docId = toFirestoreId(id, 'ord');
  const path = `users/${uid}/orders/${docId}`;
  try {
    await deleteDoc(userDoc(uid, 'orders', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchCloudOrders(uid: string): Promise<OrderRecord[]> {
  const path = `users/${uid}/orders`;
  try {
    const q = query(userCol(uid, 'orders'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const rawItems = Array.isArray(data.items) ? data.items : [];
      return {
        id: docSnap.id,
        orderNumber: clip(data.orderNumber, 40),
        organizationId: clip(data.organizationId, 120),
        customerName: clip(data.customerName, 140),
        customerPhone: clip(data.customerPhone, 40),
        channel: pickEnum(data.channel, ORDER_CHANNELS, 'website'),
        status: pickEnum(data.status, ORDER_STATUSES, 'pending'),
        paymentMethod: pickEnum(data.paymentMethod, PAYMENT_METHODS, 'Kart'),
        items: sanitizeOrderItems(rawItems as OrderLineItem[]),
        totalAmount: clampNum(data.totalAmount, -1_000_000_000, 1_000_000_000),
        createdAt: tsToIso(data.createdAt),
        ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ---------- Catalog Categories & Records (services / products / packages) ----------

function catDocId(domain: CatalogDomain, rawId: string): string {
  return toFirestoreId(`${domain}_${rawId}`, 'cat');
}

function recDocId(domain: CatalogDomain, rawId: string): string {
  return toFirestoreId(`${domain}_${rawId}`, 'itm');
}

function categoryDigest(c: CatalogCategoryRecord): string {
  return JSON.stringify({ name: clip(c.name, 80), description: clip(c.description, 400) });
}

function recordDigest(r: CatalogItemRecord): string {
  return JSON.stringify({
    title: clip(r.title, 160),
    subtitle: clip(r.subtitle, 240),
    category: clip(r.category, 80),
    status: pickEnum(r.status, ITEM_STATUSES, 'active'),
    amount: clampNum(r.amount, 0, 1_000_000_000),
    notes: typeof r.notes === 'string' ? clip(r.notes, 2000) : '',
  });
}

export function primeCatalogDigest(
  uid: string,
  domain: CatalogDomain,
  organizationId: string,
  categories: CatalogCategoryRecord[],
  records: CatalogItemRecord[]
): void {
  const catBucket = digestBucket(`${uid}:categories:${domain}:${organizationId}`);
  catBucket.clear();
  for (const c of categories) {
    catBucket.set(catDocId(domain, c.id), categoryDigest(c));
  }
  const recBucket = digestBucket(`${uid}:catalogRecords:${domain}:${organizationId}`);
  recBucket.clear();
  for (const r of records) {
    recBucket.set(recDocId(domain, r.id), recordDigest(r));
  }
}

export async function syncCatalogState(
  domain: CatalogDomain,
  organizationId: string,
  categories: CatalogCategoryRecord[],
  records: CatalogItemRecord[]
): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid || !organizationId) return;

  const catBucket = digestBucket(`${uid}:categories:${domain}:${organizationId}`);
  const nextCatIds = new Set<string>();
  for (const c of categories) {
    const id = catDocId(domain, c.id);
    nextCatIds.add(id);
    const dig = categoryDigest(c);
    const prev = catBucket.get(id);
    if (prev === dig) continue;
    const path = `users/${uid}/categories/${id}`;
    try {
      if (prev === undefined) {
        await setDoc(userDoc(uid, 'categories', id), {
          ownerId: uid,
          organizationId: clip(organizationId, 120),
          domain,
          name: clip(c.name.trim() || 'Kateqoriya', 80),
          description: clip(c.description, 400),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userDoc(uid, 'categories', id), {
          name: clip(c.name.trim() || 'Kateqoriya', 80),
          description: clip(c.description, 400),
          updatedAt: serverTimestamp(),
        });
      }
      catBucket.set(id, dig);
    } catch (err) {
      handleFirestoreError(err, prev === undefined ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  }
  for (const oldId of Array.from(catBucket.keys())) {
    if (!nextCatIds.has(oldId)) {
      const path = `users/${uid}/categories/${oldId}`;
      try {
        await deleteDoc(userDoc(uid, 'categories', oldId));
        catBucket.delete(oldId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  }

  const recBucket = digestBucket(`${uid}:catalogRecords:${domain}:${organizationId}`);
  const nextRecIds = new Set<string>();
  for (const r of records) {
    const id = recDocId(domain, r.id);
    nextRecIds.add(id);
    const dig = recordDigest(r);
    const prev = recBucket.get(id);
    if (prev === dig) continue;
    const path = `users/${uid}/catalogRecords/${id}`;
    const baseFields: Record<string, unknown> = {
      title: clip(r.title.trim() || 'Qeyd', 160),
      subtitle: clip(r.subtitle, 240),
      category: clip(r.category, 80),
      status: pickEnum(r.status, ITEM_STATUSES, 'active'),
      amount: clampNum(r.amount, 0, 1_000_000_000),
    };
    if (typeof r.notes === 'string') baseFields.notes = clip(r.notes, 2000);
    try {
      if (prev === undefined) {
        await setDoc(userDoc(uid, 'catalogRecords', id), {
          ownerId: uid,
          organizationId: clip(organizationId, 120),
          domain,
          ...baseFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userDoc(uid, 'catalogRecords', id), {
          ...baseFields,
          updatedAt: serverTimestamp(),
        });
      }
      recBucket.set(id, dig);
    } catch (err) {
      handleFirestoreError(err, prev === undefined ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  }
  for (const oldId of Array.from(recBucket.keys())) {
    if (!nextRecIds.has(oldId)) {
      const path = `users/${uid}/catalogRecords/${oldId}`;
      try {
        await deleteDoc(userDoc(uid, 'catalogRecords', oldId));
        recBucket.delete(oldId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  }
}

export async function fetchCloudCatalog(uid: string): Promise<{
  categories: Array<CatalogCategoryRecord & { domain: CatalogDomain }>;
  records: Array<CatalogItemRecord & { domain: CatalogDomain }>;
}> {
  try {
    const catQ = query(userCol(uid, 'categories'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const recQ = query(userCol(uid, 'catalogRecords'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const [catSnap, recSnap] = await Promise.all([getDocs(catQ), getDocs(recQ)]);

    const stripPrefix = (docId: string, domain: string) =>
      docId.startsWith(`${domain}_`) ? docId.slice(domain.length + 1) : docId;

    const categories = catSnap.docs.map((d) => {
      const data = d.data();
      const domain = pickEnum(data.domain, ['services', 'products', 'packages'] as const, 'services');
      return {
        id: stripPrefix(d.id, domain),
        domain,
        organizationId: clip(data.organizationId, 120),
        name: clip(data.name, 80),
        description: clip(data.description, 400),
        createdAt: tsToIso(data.createdAt),
      };
    });

    const records = recSnap.docs.map((d) => {
      const data = d.data();
      const domain = pickEnum(data.domain, ['services', 'products', 'packages'] as const, 'services');
      return {
        id: stripPrefix(d.id, domain),
        domain,
        organizationId: clip(data.organizationId, 120),
        title: clip(data.title, 160),
        subtitle: clip(data.subtitle, 240),
        category: clip(data.category, 80),
        status: pickEnum(data.status, ITEM_STATUSES, 'active'),
        amount: clampNum(data.amount, 0, 1_000_000_000),
        updatedAt: tsToIso(data.updatedAt),
        ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
      };
    });

    return { categories, records };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/catalogRecords`);
  }
}

// ---------- Departments & Positions ----------

function departmentDigest(d: DepartmentRecordItem): string {
  return JSON.stringify({
    title: clip(d.title, 120),
    subtitle: clip(d.subtitle, 240),
    category: clip(d.category, 80),
    status: pickEnum(d.status, ITEM_STATUSES, 'active'),
    notes: typeof d.notes === 'string' ? clip(d.notes, 2000) : '',
  });
}

function positionDigest(p: PositionRecordItem): string {
  return JSON.stringify({
    title: clip(p.title, 120),
    departmentId: toFirestoreId(p.departmentId || 'general', 'dept'),
    departmentName: clip(p.departmentName, 120),
    level: pickEnum(p.level, POSITION_LEVELS, 'Mütəxəssis'),
    description: clip(p.description, 600),
    status: pickEnum(p.status, ['active', 'draft'] as const, 'active'),
  });
}

export function primeDepartmentsDigest(
  uid: string,
  organizationId: string,
  departments: DepartmentRecordItem[],
  positions: PositionRecordItem[]
): void {
  const deptBucket = digestBucket(`${uid}:departments:${organizationId}`);
  deptBucket.clear();
  for (const d of departments) {
    deptBucket.set(toFirestoreId(d.id, 'dp'), departmentDigest(d));
  }
  const posBucket = digestBucket(`${uid}:positions:${organizationId}`);
  posBucket.clear();
  for (const p of positions) {
    posBucket.set(toFirestoreId(p.id, 'pos'), positionDigest(p));
  }
}

export async function syncDepartmentsState(
  organizationId: string,
  departments: DepartmentRecordItem[],
  positions: PositionRecordItem[]
): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid || !organizationId) return;

  const deptBucket = digestBucket(`${uid}:departments:${organizationId}`);
  const nextDeptIds = new Set<string>();
  for (const d of departments) {
    const id = toFirestoreId(d.id, 'dp');
    nextDeptIds.add(id);
    const dig = departmentDigest(d);
    const prev = deptBucket.get(id);
    if (prev === dig) continue;
    const path = `users/${uid}/departments/${id}`;
    const fields: Record<string, unknown> = {
      title: clip(d.title.trim() || 'Şöbə', 120),
      subtitle: clip(d.subtitle, 240),
      category: clip(d.category, 80),
      status: pickEnum(d.status, ITEM_STATUSES, 'active'),
    };
    if (typeof d.notes === 'string') fields.notes = clip(d.notes, 2000);
    try {
      if (prev === undefined) {
        await setDoc(userDoc(uid, 'departments', id), {
          ownerId: uid,
          organizationId: clip(organizationId, 120),
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userDoc(uid, 'departments', id), {
          ...fields,
          updatedAt: serverTimestamp(),
        });
      }
      deptBucket.set(id, dig);
    } catch (err) {
      handleFirestoreError(err, prev === undefined ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  }
  for (const oldId of Array.from(deptBucket.keys())) {
    if (!nextDeptIds.has(oldId)) {
      const path = `users/${uid}/departments/${oldId}`;
      try {
        await deleteDoc(userDoc(uid, 'departments', oldId));
        deptBucket.delete(oldId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  }

  const posBucket = digestBucket(`${uid}:positions:${organizationId}`);
  const nextPosIds = new Set<string>();
  for (const p of positions) {
    const id = toFirestoreId(p.id, 'pos');
    nextPosIds.add(id);
    const dig = positionDigest(p);
    const prev = posBucket.get(id);
    if (prev === dig) continue;
    const path = `users/${uid}/positions/${id}`;
    const fields: Record<string, unknown> = {
      title: clip(p.title.trim() || 'Vəzifə', 120),
      departmentId: toFirestoreId(p.departmentId || 'general', 'dept'),
      departmentName: clip(p.departmentName, 120),
      level: pickEnum(p.level, POSITION_LEVELS, 'Mütəxəssis'),
      description: clip(p.description, 600),
      status: pickEnum(p.status, ['active', 'draft'] as const, 'active'),
    };
    try {
      if (prev === undefined) {
        await setDoc(userDoc(uid, 'positions', id), {
          ownerId: uid,
          organizationId: clip(organizationId, 120),
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userDoc(uid, 'positions', id), {
          ...fields,
          updatedAt: serverTimestamp(),
        });
      }
      posBucket.set(id, dig);
    } catch (err) {
      handleFirestoreError(err, prev === undefined ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  }
  for (const oldId of Array.from(posBucket.keys())) {
    if (!nextPosIds.has(oldId)) {
      const path = `users/${uid}/positions/${oldId}`;
      try {
        await deleteDoc(userDoc(uid, 'positions', oldId));
        posBucket.delete(oldId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  }
}

export async function fetchCloudDepartments(uid: string): Promise<{
  departments: DepartmentRecordItem[];
  positions: PositionRecordItem[];
}> {
  try {
    const deptQ = query(userCol(uid, 'departments'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const posQ = query(userCol(uid, 'positions'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const [deptSnap, posSnap] = await Promise.all([getDocs(deptQ), getDocs(posQ)]);

    const departments: DepartmentRecordItem[] = deptSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        organizationId: clip(data.organizationId, 120),
        title: clip(data.title, 120),
        subtitle: clip(data.subtitle, 240),
        category: clip(data.category, 80),
        status: pickEnum(data.status, ITEM_STATUSES, 'active') as DepartmentStatus,
        updatedAt: tsToIso(data.updatedAt),
        ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
      };
    });

    const positions: PositionRecordItem[] = posSnap.docs.map((p) => {
      const data = p.data();
      return {
        id: p.id,
        organizationId: clip(data.organizationId, 120),
        title: clip(data.title, 120),
        departmentId: clip(data.departmentId, 128),
        departmentName: clip(data.departmentName, 120),
        level: pickEnum(data.level, POSITION_LEVELS, 'Mütəxəssis'),
        description: clip(data.description, 600),
        status: pickEnum(data.status, ['active', 'draft'] as const, 'active'),
        updatedAt: tsToIso(data.updatedAt),
      };
    });

    return { departments, positions };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/departments`);
  }
}

// ---------- Dashboard Tasks ----------

export async function cloudCreateDashboardTask(
  task: PersistedDashboardTask
): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const id = toFirestoreId(task.id, 'task');
  const path = `users/${uid}/dashboardTasks/${id}`;
  const severity: AuditSeverity =
    task.tone === 'danger' ? 'critical' : task.tone === 'warning' ? 'warning' : 'info';
  try {
    await setDoc(userDoc(uid, 'dashboardTasks', id), {
      ownerId: uid,
      organizationId: clip(task.organizationId, 120),
      title: clip(task.message.trim() || 'Tapşırıq', 160),
      subtitle: clip(task.category, 240),
      severity,
      done: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchCloudDashboardTasks(
  uid: string
): Promise<PersistedDashboardTask[]> {
  const path = `users/${uid}/dashboardTasks`;
  try {
    const q = query(
      userCol(uid, 'dashboardTasks'),
      where('ownerId', '==', uid),
      limit(LIST_LIMIT)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const sev = pickEnum(data.severity, AUDIT_SEVERITIES, 'info');
      return {
        id: d.id,
        organizationId: clip(data.organizationId, 120),
        category: clip(data.subtitle, 240) || 'Ümumi',
        tone: sev === 'critical' ? 'danger' : sev === 'warning' ? 'warning' : 'info',
        message: clip(data.title, 160),
        timeAgo: 'Buludda saxlanıldı',
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ---------- Site SEO Configs ----------

export async function cloudSaveSiteConfig(
  rawSiteId: string,
  seo: PersistedSiteSeo
): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid || !rawSiteId) return;
  const siteId = toFirestoreId(rawSiteId, 'site');
  const path = `users/${uid}/siteConfigs/${siteId}`;
  const ref = userDoc(uid, 'siteConfigs', siteId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        siteId,
        seoTitle: clip(seo.seoTitle, 200),
        seoDescription: clip(seo.seoDescription, 500),
        headCode: clip(seo.headCode, 4000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        seoTitle: clip(seo.seoTitle, 200),
        seoDescription: clip(seo.seoDescription, 500),
        headCode: clip(seo.headCode, 4000),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchCloudSiteConfigs(
  uid: string
): Promise<Array<{ siteId: string; seo: PersistedSiteSeo }>> {
  const path = `users/${uid}/siteConfigs`;
  try {
    const q = query(userCol(uid, 'siteConfigs'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        siteId: clip(data.siteId, 128) || d.id,
        seo: {
          seoTitle: clip(data.seoTitle, 200),
          seoDescription: clip(data.seoDescription, 500),
          headCode: clip(data.headCode, 4000),
        },
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ---------- Append-only Audit Logs ----------

export async function cloudAppendAuditLog(entry: AuditLogEntry): Promise<void> {
  const uid = getVerifiedUid();
  if (!uid) return;
  const id = toFirestoreId(entry.id, 'aud');
  const path = `users/${uid}/auditLogs/${id}`;
  const payload: Record<string, unknown> = {
    ownerId: uid,
    actorName: clip(entry.actorName, 120),
    actorRole: clip(entry.actorRole, 40),
    organizationId: clip(entry.organizationId, 120),
    organizationName: clip(entry.organizationName, 160),
    websiteId: clip(entry.websiteId, 120),
    module: clip(entry.module, 80),
    action: clip(entry.action, 100),
    target: clip(entry.target, 200),
    severity: pickEnum(entry.severity, AUDIT_SEVERITIES, 'info'),
    createdAt: serverTimestamp(),
  };
  if (typeof entry.details === 'string') {
    payload.details = clip(entry.details, 500);
  }
  try {
    await setDoc(userDoc(uid, 'auditLogs', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchCloudAuditLogs(uid: string): Promise<AuditLogEntry[]> {
  const path = `users/${uid}/auditLogs`;
  try {
    const q = query(userCol(uid, 'auditLogs'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          timestamp: tsToIso(data.createdAt),
          actorName: clip(data.actorName, 120),
          actorRole: clip(data.actorRole, 40),
          organizationId: clip(data.organizationId, 120),
          organizationName: clip(data.organizationName, 160),
          websiteId: clip(data.websiteId, 120),
          module: clip(data.module, 80),
          action: clip(data.action, 100),
          target: clip(data.target, 200),
          severity: pickEnum(data.severity, AUDIT_SEVERITIES, 'info'),
          ...(typeof data.details === 'string' ? { details: data.details } : {}),
        };
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ---------- Local cache helpers & initial hydration ----------

const TASK_PREFIX = 'web-onlive-dashboard-tasks-v1:';
const SEO_PREFIX = 'web-onlive-site-seo-v1:';
const CATALOG_PREFIXES: Record<CatalogDomain, string> = {
  services: 'wo:services:v2:',
  products: 'wo:products:v2:',
  packages: 'wo:packages:v2:',
};
const DEPT_PREFIX = 'wo:departments:v2:';

function readJson<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function listLocalKeys(prefix: string): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  const keys: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && k.startsWith(prefix)) keys.push(k);
  }
  return keys;
}

export async function hydrateWorkspaceFromCloud(
  uid: string,
  displayName: string,
  callbacks: {
    setCustomers: (items: CustomerRecord[]) => void;
    getLocalCustomers: () => CustomerRecord[];
    setDeals: (items: DealCard[]) => void;
    getLocalDeals: () => DealCard[];
    setOrders: (items: OrderRecord[]) => void;
    getLocalOrders: () => OrderRecord[];
    setAuditLogs: (items: AuditLogEntry[]) => void;
    getLocalAuditLogs: () => AuditLogEntry[];
  }
): Promise<void> {
  await upsertUserWorkspace(uid, displayName);

  const [
    cloudCustomers,
    cloudDeals,
    cloudOrders,
    cloudCatalog,
    cloudDepts,
    cloudTasks,
    cloudSeo,
    cloudAudit,
  ] = await Promise.all([
    fetchCloudCustomers(uid),
    fetchCloudDeals(uid),
    fetchCloudOrders(uid),
    fetchCloudCatalog(uid),
    fetchCloudDepartments(uid),
    fetchCloudDashboardTasks(uid),
    fetchCloudSiteConfigs(uid),
    fetchCloudAuditLogs(uid),
  ]);

  // Customers: migrate local records if cloud is empty, otherwise hydrate from cloud
  if (cloudCustomers.length === 0) {
    const local = callbacks.getLocalCustomers();
    for (const c of local.slice(0, LIST_LIMIT)) {
      await cloudCreateCustomer(c);
    }
  } else {
    callbacks.setCustomers(cloudCustomers);
  }

  // Deals
  if (cloudDeals.length === 0) {
    const local = callbacks.getLocalDeals();
    for (const d of local.slice(0, LIST_LIMIT)) {
      await cloudCreateDeal(d);
    }
  } else {
    callbacks.setDeals(cloudDeals);
  }

  // Orders
  if (cloudOrders.length === 0) {
    const local = callbacks.getLocalOrders();
    for (const o of local.slice(0, LIST_LIMIT)) {
      await cloudCreateOrder(o);
    }
  } else {
    callbacks.setOrders(cloudOrders);
  }

  // Catalog (services, products, packages)
  const domains: CatalogDomain[] = ['services', 'products', 'packages'];
  for (const domain of domains) {
    const prefix = CATALOG_PREFIXES[domain];
    const domainCats = cloudCatalog.categories.filter((c) => c.domain === domain);
    const domainRecs = cloudCatalog.records.filter((r) => r.domain === domain);

    if (domainCats.length === 0 && domainRecs.length === 0) {
      for (const key of listLocalKeys(prefix)) {
        const orgId = key.slice(prefix.length);
        const parsed = readJson<Record<string, unknown>>(key);
        if (!parsed) continue;
        const cats = Array.isArray(parsed.categories)
          ? (parsed.categories as CatalogCategoryRecord[])
          : [];
        const recs = Array.isArray(parsed[domain])
          ? (parsed[domain] as CatalogItemRecord[])
          : [];
        if (cats.length > 0 || recs.length > 0) {
          await syncCatalogState(domain, orgId, cats, recs);
        }
      }
    } else {
      const orgIds = new Set<string>([
        ...domainCats.map((c) => c.organizationId),
        ...domainRecs.map((r) => r.organizationId),
      ]);
      for (const orgId of orgIds) {
        const cats = domainCats
          .filter((c) => c.organizationId === orgId)
          .map(({ domain: _d, ...rest }) => rest);
        const recs = domainRecs
          .filter((r) => r.organizationId === orgId)
          .map(({ domain: _d, ...rest }) => rest);
        writeJson(`${prefix}${orgId}`, { categories: cats, [domain]: recs });
        primeCatalogDigest(uid, domain, orgId, cats, recs);
      }
    }
  }

  // Departments & positions
  if (cloudDepts.departments.length === 0 && cloudDepts.positions.length === 0) {
    for (const key of listLocalKeys(DEPT_PREFIX)) {
      const orgId = key.slice(DEPT_PREFIX.length);
      const parsed = readJson<{
        departments?: DepartmentRecordItem[];
        positions?: PositionRecordItem[];
      }>(key);
      if (!parsed) continue;
      const depts = Array.isArray(parsed.departments) ? parsed.departments : [];
      const positions = Array.isArray(parsed.positions) ? parsed.positions : [];
      if (depts.length > 0 || positions.length > 0) {
        await syncDepartmentsState(orgId, depts, positions);
      }
    }
  } else {
    const orgIds = new Set<string>([
      ...cloudDepts.departments.map((d) => d.organizationId),
      ...cloudDepts.positions.map((p) => p.organizationId),
    ]);
    for (const orgId of orgIds) {
      const depts = cloudDepts.departments.filter((d) => d.organizationId === orgId);
      const positions = cloudDepts.positions.filter((p) => p.organizationId === orgId);
      writeJson(`${DEPT_PREFIX}${orgId}`, { departments: depts, positions });
      primeDepartmentsDigest(uid, orgId, depts, positions);
    }
  }

  // Dashboard tasks
  if (cloudTasks.length === 0) {
    for (const key of listLocalKeys(TASK_PREFIX)) {
      const orgId = key.slice(TASK_PREFIX.length);
      const parsed = readJson<Array<Record<string, unknown>>>(key);
      if (!Array.isArray(parsed)) continue;
      for (const t of parsed.slice(0, 50)) {
        await cloudCreateDashboardTask({
          id: typeof t.id === 'string' ? t.id : `task-${Date.now()}`,
          organizationId: orgId === 'global' ? '' : orgId,
          category: typeof t.category === 'string' ? t.category : 'Ümumi',
          tone:
            t.tone === 'danger' || t.tone === 'warning' || t.tone === 'info'
              ? t.tone
              : 'info',
          message: typeof t.message === 'string' ? t.message : 'Tapşırıq',
          timeAgo: typeof t.timeAgo === 'string' ? t.timeAgo : 'İndicə',
        });
      }
    }
  } else {
    const grouped = new Map<string, PersistedDashboardTask[]>();
    for (const t of cloudTasks) {
      const orgKey = t.organizationId || 'global';
      const arr = grouped.get(orgKey) ?? [];
      arr.push(t);
      grouped.set(orgKey, arr);
    }
    for (const [orgKey, list] of grouped.entries()) {
      writeJson(`${TASK_PREFIX}${orgKey}`, list);
    }
  }

  // Site SEO configs
  if (cloudSeo.length === 0) {
    for (const key of listLocalKeys(SEO_PREFIX)) {
      const siteId = key.slice(SEO_PREFIX.length);
      const parsed = readJson<PersistedSiteSeo>(key);
      if (parsed && siteId) {
        await cloudSaveSiteConfig(siteId, parsed);
      }
    }
  } else {
    for (const item of cloudSeo) {
      writeJson(`${SEO_PREFIX}${item.siteId}`, item.seo);
    }
  }

  // Audit logs (append-only)
  if (cloudAudit.length === 0) {
    const local = callbacks.getLocalAuditLogs();
    for (const entry of local.slice(0, 100)) {
      await cloudAppendAuditLog(entry);
    }
  } else {
    callbacks.setAuditLogs(cloudAudit);
  }

  emitCloudHydrated();
}
