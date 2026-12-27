import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useAuditStore, type AuditLogEntry } from '../../../lib/audit/useAudit';
import { formatDateAz } from '../../../lib/utils/format';
import { Badge, GlassCard, Input, Table, Tabs, type TableColumn } from '../../../components/ui';

const SEVERITY_BADGE = {
  info: { label: 'Məlumat', tone: 'info' as const },
  warning: { label: 'Xəbərdarlıq', tone: 'warning' as const },
  critical: { label: 'Kritik', tone: 'danger' as const },
};

export default function AuditLogPage() {
  const logs = useAuditStore((s) => s.logs);
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('az');
    return logs.filter((entry) => {
      if (severity !== 'all' && entry.severity !== severity) return false;
      if (!q) return true;
      return (
        entry.actorName.toLocaleLowerCase('az').includes(q) ||
        entry.target.toLocaleLowerCase('az').includes(q) ||
        entry.module.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q)
      );
    });
  }, [logs, search, severity]);

  const columns: TableColumn<AuditLogEntry>[] = [
    {
      key: 'timestamp',
      header: 'Tarix',
      sortable: true,
      sortAccessor: (e) => e.timestamp,
      render: (e) => (
        <span className="text-xs text-[var(--wo-text-muted)] tabular-nums whitespace-nowrap">
          {formatDateAz(e.timestamp, 'dd MMM yyyy, HH:mm')}
        </span>
      ),
    },
    {
      key: 'actorName',
      header: 'İstifadəçi',
      sortable: true,
      sortAccessor: (e) => e.actorName,
      render: (e) => (
        <div className="flex flex-col">
          <span className="font-semibold text-[var(--wo-text-primary)]">{e.actorName}</span>
          <span className="text-[11px] text-[var(--wo-text-muted)]">
            {e.actorRole} · {e.organizationName}
          </span>
        </div>
      ),
    },
    {
      key: 'module',
      header: 'Modul / Əməliyyat',
      render: (e) => (
        <div className="flex flex-col">
          <span className="text-xs font-bold text-[#FF4E00]">{e.module}</span>
          <span className="text-xs text-[var(--wo-text-secondary)]">{e.action}</span>
        </div>
      ),
    },
    {
      key: 'target',
      header: 'Hədəf və detallar',
      render: (e) => (
        <div className="flex flex-col max-w-xs">
          <span className="text-xs font-semibold text-[var(--wo-text-primary)] truncate">
            {e.target}
          </span>
          {e.details && (
            <span className="text-[11px] text-[var(--wo-text-muted)] truncate">{e.details}</span>
          )}
        </div>
      ),
    },
    {
      key: 'severity',
      header: 'Səviyyə',
      render: (e) => (
        <Badge tone={SEVERITY_BADGE[e.severity].tone}>
          {SEVERITY_BADGE[e.severity].label}
        </Badge>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
          Audit Jurnalı
        </h1>
        <p className="text-sm text-[var(--wo-text-muted)] mt-1">
          Platforma üzrə bütün kritik əməliyyatların real vaxt qeydiyyatı (yalnız SuperAdmin)
        </p>
      </div>

      <GlassCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="w-full lg:max-w-sm">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="İstifadəçi, modul və ya əməliyyat axtar..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Audit jurnalı axtar"
            />
          </div>
          <Tabs
            activeId={severity}
            onChange={setSeverity}
            items={[
              { id: 'all', label: 'Hamısı', count: logs.length },
              {
                id: 'info',
                label: 'Məlumat',
                count: logs.filter((l) => l.severity === 'info').length,
              },
              {
                id: 'warning',
                label: 'Xəbərdarlıq',
                count: logs.filter((l) => l.severity === 'warning').length,
              },
            ]}
          />
        </div>

        <Table data={filtered} columns={columns} rowKey={(e) => e.id} pageSize={10} />
      </GlassCard>
    </div>
  );
}
