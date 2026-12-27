import { create } from 'zustand';
import { useAuthStore } from '../store/useAuthStore';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: string;
  organizationId: string;
  organizationName: string;
  websiteId: string;
  module: string;
  action: string;
  target: string;
  severity: AuditSeverity;
  details?: string;
}

const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'aud-101',
    timestamp: '2025-05-24T13:50:00.000Z',
    actorName: 'Elvin Məmmədov',
    actorRole: 'SuperAdmin',
    organizationId: 'org-baku-elektronika',
    organizationName: 'Bakı Elektronika MMC',
    websiteId: 'site-baku-main',
    module: 'page-editor',
    action: 'publish',
    target: 'Ana Səhifə (Hero + Xidmətlər)',
    severity: 'info',
    details: 'Sayt dəyişiklikləri canlı mühitdə yayımlandı.',
  },
  {
    id: 'aud-102',
    timestamp: '2025-05-24T12:15:00.000Z',
    actorName: 'Nigar Həsənova',
    actorRole: 'Manager',
    organizationId: 'org-baku-elektronika',
    organizationName: 'Bakı Elektronika MMC',
    websiteId: 'site-baku-main',
    module: 'orders',
    action: 'status_update',
    target: 'Sifariş #WO-2048',
    severity: 'info',
    details: 'Status "İcrada" mərhələsindən "Tamamlandı" mərhələsinə keçirildi.',
  },
  {
    id: 'aud-103',
    timestamp: '2025-05-24T10:30:00.000Z',
    actorName: 'Elvin Məmmədov',
    actorRole: 'SuperAdmin',
    organizationId: 'org-baku-elektronika',
    organizationName: 'Bakı Elektronika MMC',
    websiteId: 'site-baku-b2b',
    module: 'customers',
    action: 'create',
    target: 'AzərTech MMC',
    severity: 'info',
    details: 'Yeni korporativ müştəri kartı yaradıldı.',
  },
  {
    id: 'aud-104',
    timestamp: '2025-05-23T17:40:00.000Z',
    actorName: 'Elvin Məmmədov',
    actorRole: 'SuperAdmin',
    organizationId: 'org-randevu-group',
    organizationName: 'Randevu Hospitality Group',
    websiteId: 'site-randevu-cafe',
    module: 'billing',
    action: 'plan_change',
    target: 'Growth Plan',
    severity: 'warning',
    details: 'Abunəlik planı yeniləndi.',
  },
];

interface AuditStoreState {
  logs: AuditLogEntry[];
  addEntry: (entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) => void;
}

export const useAuditStore = create<AuditStoreState>((set) => ({
  logs: INITIAL_AUDIT_LOGS,
  addEntry: (entry) =>
    set((state) => ({
      logs: [
        {
          ...entry,
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
        },
        ...state.logs,
      ],
    })),
}));

export function useAudit() {
  const addEntry = useAuditStore((s) => s.addEntry);

  const logAction = (params: {
    module: string;
    action: string;
    target: string;
    severity?: AuditSeverity;
    details?: string;
  }) => {
    const auth = useAuthStore.getState();
    const org = auth.getActiveOrganization();
    const site = auth.getActiveWebsite();
    addEntry({
      actorName: auth.user.fullName,
      actorRole: auth.user.role,
      organizationId: org.id,
      organizationName: org.name,
      websiteId: site.id,
      module: params.module,
      action: params.action,
      target: params.target,
      severity: params.severity ?? 'info',
      details: params.details,
    });
  };

  return { logAction };
}
