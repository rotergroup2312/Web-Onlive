import { create } from 'zustand';
import { cloudAppendAuditLog } from '../firebase/firestoreSync';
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

const AUDIT_STORAGE_KEY = 'web-onlive-audit-v1';

function loadAuditLogs(): AuditLogEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(AUDIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AuditLogEntry[]) : [];
  } catch {
    return [];
  }
}

function saveAuditLogs(logs: AuditLogEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(logs.slice(0, 200)));
  } catch {
    // ignore storage quota errors
  }
}

interface AuditStoreState {
  logs: AuditLogEntry[];
  replaceAll: (items: AuditLogEntry[]) => void;
  addEntry: (entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) => void;
}

export const useAuditStore = create<AuditStoreState>((set) => ({
  logs: loadAuditLogs(),
  replaceAll: (items) => {
    const capped = items.slice(0, 200);
    saveAuditLogs(capped);
    set({ logs: capped });
  },
  addEntry: (entry) => {
    const created: AuditLogEntry = {
      ...entry,
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    set((state) => {
      const next = [created, ...state.logs].slice(0, 200);
      saveAuditLogs(next);
      return { logs: next };
    });
    void cloudAppendAuditLog(created).catch(() => {});
  },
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
