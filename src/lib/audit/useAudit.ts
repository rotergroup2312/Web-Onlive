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

const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [];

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
