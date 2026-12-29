import { useAuthStore } from '../../../lib/store/useAuthStore';
import type {
  CrmAdapterDescriptor,
  CrmAutomationRuleDto,
  CrmChannelCategoryDto,
  CrmChannelDto,
  CrmCustomerDetailDto,
  CrmCustomerFieldDefDto,
  CrmCustomerListItem,
  CrmDuplicateProposalDto,
  CrmJourneyDetailDto,
  CrmJourneyStageDto,
  CrmJourneySummaryDto,
  CrmJourneyTransitionDto,
  CrmLeadDetailDto,
  CrmLeadListItem,
  CrmQueueJobDto,
  CrmReportSummaryDto,
  CrmScheduleItemDto,
  CrmTeamMember,
  CrmTemplateDto,
  CrmWorkTaskDto,
} from '../types';

async function crmRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().sessionToken;
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(init.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init.headers as Record<string, string>) || {}),
  };

  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    const err = parsed as {
      message?: string;
      error?: string;
      issues?: Array<{ message?: string }>;
    };
    throw new Error(
      err.issues?.[0]?.message || err.message || err.error || `HTTP ${res.status}`
    );
  }
  return parsed as T;
}

export function formatSecondsAz(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return '—';
  if (sec < 60) return `${sec} san`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return s > 0 ? `${m} dəq ${s} san` : `${m} dəq`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h} saat ${remM} dəq` : `${h} saat`;
}

export function formatDateTimeAz(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('az-AZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const fetchTeamMembers = () =>
  crmRequest<{ items: CrmTeamMember[] }>('/api/crm/team-members');

export const fetchAdapters = () =>
  crmRequest<{ items: CrmAdapterDescriptor[] }>('/api/crm/adapters');

// Channel Categories
export const fetchChannelCategories = () =>
  crmRequest<{ items: CrmChannelCategoryDto[] }>('/api/crm/channel-categories');

export const createChannelCategory = (payload: { name: string; color?: string }) =>
  crmRequest<{ item: CrmChannelCategoryDto }>('/api/crm/channel-categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const deleteChannelCategory = (id: string) =>
  crmRequest<{ deleted: boolean }>(`/api/crm/channel-categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

// Channels
export const fetchChannels = () =>
  crmRequest<{ items: CrmChannelDto[] }>('/api/crm/channels');

export const createChannel = (payload: Record<string, unknown>) =>
  crmRequest<{ item: CrmChannelDto & { webhookSecretOnce?: string } }>('/api/crm/channels', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateChannel = (id: string, payload: Record<string, unknown>) =>
  crmRequest<{ item: CrmChannelDto }>(`/api/crm/channels/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const rotateChannelSecret = (id: string) =>
  crmRequest<{ webhookSecretOnce: string }>(
    `/api/crm/channels/${encodeURIComponent(id)}/rotate-secret`,
    { method: 'POST' }
  );

export const deleteChannel = (id: string) =>
  crmRequest<{ deleted?: boolean; deactivated?: boolean }>(
    `/api/crm/channels/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );

export const testChannelLead = (id: string, payload?: Record<string, unknown>) =>
  crmRequest<{ ok: boolean; leadId: string; leadCode: string; taskId: string }>(
    `/api/crm/channels/${encodeURIComponent(id)}/test`,
    { method: 'POST', body: JSON.stringify(payload ?? {}) }
  );

// Leads
export const fetchLeads = (params: Record<string, string | undefined> = {}) => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) qs.set(k, v);
  }
  return crmRequest<{ total: number; items: CrmLeadListItem[] }>(
    `/api/crm/leads?${qs.toString()}`
  );
};

export const fetchLeadDetail = (id: string) =>
  crmRequest<{ lead: CrmLeadDetailDto }>(`/api/crm/leads/${encodeURIComponent(id)}`);

export const createManualLead = (payload: Record<string, unknown>) =>
  crmRequest<{ lead: { id: string; leadCode: string }; matchedExisting: boolean }>(
    '/api/crm/leads',
    { method: 'POST', body: JSON.stringify(payload) }
  );

export const importLeadsFile = (channelId: string, file: File) => {
  const fd = new FormData();
  fd.append('file', file);
  return crmRequest<{ totalRows: number; enqueued: number; completed: number }>(
    `/api/crm/leads/import?channelId=${encodeURIComponent(channelId)}`,
    { method: 'POST', body: fd }
  );
};

export const advanceLead = (id: string, payload: Record<string, unknown>) =>
  crmRequest<{ lead: unknown; nextStage: unknown }>(
    `/api/crm/leads/${encodeURIComponent(id)}/advance`,
    { method: 'POST', body: JSON.stringify(payload) }
  );

export const reassignLead = (id: string, assignedUserId: string, reason?: string) =>
  crmRequest<{ ok: boolean }>(`/api/crm/leads/${encodeURIComponent(id)}/reassign`, {
    method: 'POST',
    body: JSON.stringify({ assignedUserId, reason }),
  });

// Tasks
export const fetchTasks = (scope: 'mine' | 'overdue' | 'all' = 'all') =>
  crmRequest<{ items: CrmWorkTaskDto[] }>(`/api/crm/tasks?scope=${scope}`);

export const markTaskViewed = (id: string) =>
  crmRequest<{ task: CrmWorkTaskDto }>(`/api/crm/tasks/${encodeURIComponent(id)}/mark-viewed`, {
    method: 'POST',
  });

export const startTask = (id: string) =>
  crmRequest<{ task: CrmWorkTaskDto }>(`/api/crm/tasks/${encodeURIComponent(id)}/start`, {
    method: 'POST',
  });

export const completeTask = (
  id: string,
  payload: { outcome: string; workNote?: string; comment?: string }
) =>
  crmRequest<{ task: CrmWorkTaskDto }>(`/api/crm/tasks/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// Journeys
export const fetchJourneys = () =>
  crmRequest<{ items: CrmJourneySummaryDto[] }>('/api/crm/journeys');

export const fetchJourneyDetail = (id: string) =>
  crmRequest<{ journey: CrmJourneyDetailDto }>(`/api/crm/journeys/${encodeURIComponent(id)}`);

export const createJourneyApi = (payload: { name: string; description?: string }) =>
  crmRequest<{ journey: CrmJourneyDetailDto }>('/api/crm/journeys', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const ensureJourneyDraft = (id: string, sourceVersionId?: string) =>
  crmRequest<{ draft: { id: string } }>(`/api/crm/journeys/${encodeURIComponent(id)}/draft`, {
    method: 'POST',
    body: JSON.stringify({ sourceVersionId }),
  });

export const saveJourneyDraftApi = (
  id: string,
  payload: {
    name?: string;
    description?: string;
    stages: CrmJourneyStageDto[];
    transitions: CrmJourneyTransitionDto[];
    automationRules: CrmAutomationRuleDto[];
  }
) =>
  crmRequest<{
    journey: CrmJourneyDetailDto;
    validation: {
      valid: boolean;
      errors: Array<{ code: string; message: string; stageId?: string }>;
      warnings: Array<{ code: string; message: string }>;
    };
  }>(`/api/crm/journeys/${encodeURIComponent(id)}/draft`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const validateJourneyApi = (id: string) =>
  crmRequest<{
    valid: boolean;
    errors: Array<{ code: string; message: string; stageId?: string }>;
    warnings: Array<{ code: string; message: string }>;
  }>(`/api/crm/journeys/${encodeURIComponent(id)}/validate`, { method: 'POST' });

export const publishJourneyApi = (id: string) =>
  crmRequest<{ journey: CrmJourneyDetailDto }>(
    `/api/crm/journeys/${encodeURIComponent(id)}/publish`,
    { method: 'POST' }
  );

// Customers & Fields & Dedupe
export const fetchCustomers = (search = '') =>
  crmRequest<{ total: number; items: CrmCustomerListItem[] }>(
    `/api/crm/customers?search=${encodeURIComponent(search)}`
  );

export const fetchCustomerDetail = (id: string) =>
  crmRequest<{ customer: CrmCustomerDetailDto }>(`/api/crm/customers/${encodeURIComponent(id)}`);

export const createCustomerApi = (payload: Record<string, unknown>) =>
  crmRequest<{ customer: CrmCustomerListItem; duplicateProposalCreated: boolean }>(
    '/api/crm/customers',
    { method: 'POST', body: JSON.stringify(payload) }
  );

export const updateCustomerApi = (id: string, payload: Record<string, unknown>) =>
  crmRequest<{ customer: CrmCustomerListItem }>(
    `/api/crm/customers/${encodeURIComponent(id)}`,
    { method: 'PUT', body: JSON.stringify(payload) }
  );

export const revealCustomerPiiApi = (id: string) =>
  crmRequest<{ phone: string; email: string }>(
    `/api/crm/customers/${encodeURIComponent(id)}/reveal-pii`,
    { method: 'POST' }
  );

export const uploadCustomerAttachmentApi = (customerId: string, file: File) => {
  const fd = new FormData();
  fd.append('file', file);
  return crmRequest<{ attachment: { id: string; fileName: string; sizeBytes: number } }>(
    `/api/crm/customers/${encodeURIComponent(customerId)}/attachments`,
    { method: 'POST', body: fd }
  );
};

export const deleteCustomerAttachmentApi = (attachmentId: string) =>
  crmRequest<{ deleted: boolean }>(
    `/api/crm/customers/attachments/${encodeURIComponent(attachmentId)}`,
    { method: 'DELETE' }
  );

export const fetchCustomerFields = () =>
  crmRequest<{ items: CrmCustomerFieldDefDto[] }>('/api/crm/customer-fields');

export const createCustomerField = (payload: Record<string, unknown>) =>
  crmRequest<{ item: CrmCustomerFieldDefDto }>('/api/crm/customer-fields', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const deleteCustomerField = (id: string) =>
  crmRequest<{ deleted: boolean }>(`/api/crm/customer-fields/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const fetchDuplicates = () =>
  crmRequest<{ items: CrmDuplicateProposalDto[] }>('/api/crm/duplicates');

export const mergeCustomersApi = (payload: {
  primaryId: string;
  duplicateId: string;
  proposalId?: string;
}) =>
  crmRequest<{ merged: boolean }>('/api/crm/customers/merge', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// Schedules, Templates, Queue, Reports
export const fetchSchedules = () =>
  crmRequest<{
    defaultHours: Record<string, { start: string; end: string; enabled?: boolean }>;
    items: CrmScheduleItemDto[];
    users: Array<{ id: string; fullName: string; title: string }>;
  }>('/api/crm/schedules');

export const saveScheduleApi = (payload: Record<string, unknown>) =>
  crmRequest<{ item: CrmScheduleItemDto }>('/api/crm/schedules', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const fetchTemplates = () =>
  crmRequest<{ items: CrmTemplateDto[] }>('/api/crm/notification-templates');

export const saveTemplateApi = (payload: Record<string, unknown>) =>
  crmRequest<{ item: CrmTemplateDto }>('/api/crm/notification-templates', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const fetchQueueJobs = (status = '') =>
  crmRequest<{ items: CrmQueueJobDto[] }>(
    `/api/crm/queue/jobs${status ? `?status=${encodeURIComponent(status)}` : ''}`
  );

export const retryQueueJob = (id: string) =>
  crmRequest<{ status: string; leadId?: string; error?: string }>(
    `/api/crm/queue/jobs/${encodeURIComponent(id)}/retry`,
    { method: 'POST' }
  );

export const fetchReportSummary = (from = '', to = '') => {
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  return crmRequest<{ summary: CrmReportSummaryDto }>(
    `/api/crm/reports/summary?${qs.toString()}`
  );
};

export async function downloadReportExport(format: 'xlsx' | 'pdf', from = '', to = '') {
  const token = useAuthStore.getState().sessionToken;
  const qs = new URLSearchParams({ format });
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  const res = await fetch(`/api/crm/reports/export?${qs.toString()}`, {
    credentials: 'same-origin',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Hesabat faylını yükləmək alınmadı.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = format === 'pdf' ? 'crm-hesabat.pdf' : 'crm-hesabat.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
