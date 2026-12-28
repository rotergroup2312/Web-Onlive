import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileSpreadsheet } from 'lucide-react';
import { Button, GlassCard, Input, Skeleton, toast } from '../../../components/ui';
import {
  downloadReportExport,
  fetchReportSummary,
  formatSecondsAz,
} from '../services/crmApi';
import type { CrmReportSummaryDto } from '../types';

export default function CrmReportsPage() {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<CrmReportSummaryDto | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchReportSummary(from, to);
      setSummary(res.summary);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Hesabat yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExport = async (format: 'xlsx' | 'pdf') => {
    try {
      await downloadReportExport(format, from, to);
      toast(`${format.toUpperCase()} faylı yükləndi.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'İxrac xətası.', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">CRM və SLA Hesabatları</h1>
          <p className="text-sm text-[var(--wo-text-muted)]">
            Kanallar üzrə çevrilmə, əməkdaş reaksiya/icra müddəti və itirilən mərhələlər.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-36" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-36" />
          <Button variant="secondary" size="sm" onClick={() => void handleExport('xlsx')}>
            <FileSpreadsheet className="w-4 h-4" /> Excel
          </Button>
          <Button size="sm" onClick={() => void handleExport('pdf')}>
            <Download className="w-4 h-4" /> PDF
          </Button>
        </div>
      </div>

      {loading || !summary ? (
        <Skeleton className="h-72 rounded-3xl" />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <GlassCard>
              <div className="text-xs text-[var(--wo-text-muted)]">Ümumi müraciət</div>
              <div className="text-2xl font-bold mt-1">{summary.totalLeads}</div>
            </GlassCard>
            <GlassCard>
              <div className="text-xs text-[var(--wo-text-muted)]">Satışa çevrilən</div>
              <div className="text-2xl font-bold text-emerald-600 mt-1">{summary.wonLeads}</div>
            </GlassCard>
            <GlassCard>
              <div className="text-xs text-[var(--wo-text-muted)]">İtirilən</div>
              <div className="text-2xl font-bold text-red-600 mt-1">{summary.lostLeads}</div>
            </GlassCard>
            <GlassCard>
              <div className="text-xs text-[var(--wo-text-muted)]">Çevrilmə faizi</div>
              <div className="text-2xl font-bold text-[#FF4E00] mt-1">{summary.conversionRate}%</div>
            </GlassCard>
          </div>

          <GlassCard>
            <h2 className="text-sm font-bold mb-4">Kanallar üzrə müraciət və satış</h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.byChannel}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="channelName" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <ReTooltip />
                  <Bar dataKey="total" name="Ümumi" fill="#FF4E00" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="won" name="Satış" fill="#10B981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <GlassCard className="p-0 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--wo-glass-border)] font-bold text-sm">
                Əməkdaşlar üzrə SLA
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-[var(--wo-glass-border)] text-[var(--wo-text-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Əməkdaş</th>
                      <th className="px-4 py-2.5">Tamamlanan</th>
                      <th className="px-4 py-2.5">Ort. reaksiya</th>
                      <th className="px-4 py-2.5">Ort. icra</th>
                      <th className="px-4 py-2.5">Gecikmə</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--wo-glass-border)]">
                    {summary.byEmployee.map((e) => (
                      <tr key={e.userId}>
                        <td className="px-4 py-2.5 font-medium">{e.fullName}</td>
                        <td className="px-4 py-2.5">{e.completedTasks}/{e.totalTasks}</td>
                        <td className="px-4 py-2.5">{formatSecondsAz(e.avgReactionSeconds)}</td>
                        <td className="px-4 py-2.5">{formatSecondsAz(e.avgExecutionSeconds)}</td>
                        <td className="px-4 py-2.5 font-semibold text-red-600">{e.overdueCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </GlassCard>

            <GlassCard className="p-0 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--wo-glass-border)] font-bold text-sm">
                Mərhələlər üzrə itirilən müştərilər
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-[var(--wo-glass-border)] text-[var(--wo-text-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Mərhələ</th>
                      <th className="px-4 py-2.5">Say</th>
                      <th className="px-4 py-2.5">Səbəblər</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--wo-glass-border)]">
                    {summary.stageLosses.length === 0 ? (
                      <tr><td colSpan={3} className="px-4 py-6 text-center text-[var(--wo-text-muted)]">İtirilən müştəri yoxdur.</td></tr>
                    ) : (
                      summary.stageLosses.map((s) => (
                        <tr key={s.stageTitle}>
                          <td className="px-4 py-2.5 font-medium">{s.stageTitle}</td>
                          <td className="px-4 py-2.5 font-bold text-red-600">{s.lostCount}</td>
                          <td className="px-4 py-2.5">{s.reasons.join(', ') || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          </div>
        </>
      )}
    </div>
  );
}
