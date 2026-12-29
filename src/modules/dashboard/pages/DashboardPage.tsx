import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  Calendar,
  Download,
  Eye,
  Headphones,
  Plus,
  ShoppingBag,
  Wallet,
  Bell,
  Receipt,
} from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { onCloudHydrated } from '../../../lib/firebase/cloudEvents';
import { cloudCreateDashboardTask } from '../../../lib/firebase/firestoreSync';
import { formatCurrencyAZN, formatDateAz, getInitials } from '../../../lib/utils/format';
import { fetchDashboardSummary } from '../services/dashboardService';
import type { DashboardNotification, DashboardPeriod } from '../types';
import { useOrdersStore } from '../../orders/services/ordersStore';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Modal,
  Select,
  Skeleton,
  Tabs,
  toast,
} from '../../../components/ui';

const KPI_ICONS = [Eye, ShoppingBag, Headphones, Wallet];

const ORDER_STATUS_BADGE = {
  completed: { label: 'Tamamlandı', tone: 'success' as const },
  processing: { label: 'İcrada', tone: 'brand' as const },
  pending: { label: 'Gözləmədə', tone: 'warning' as const },
  cancelled: { label: 'Ləğv edildi', tone: 'danger' as const },
};

export default function DashboardPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const activeWebsiteId = useAuthStore((s) => s.activeWebsiteId);
  const allOrders = useOrdersStore((s) => s.orders);
  const { logAction } = useAudit();

  const TASKS_STORAGE_KEY = `web-onlive-dashboard-tasks-v1:${activeOrgId || 'global'}`;
  const [period, setPeriod] = useState<DashboardPeriod>('weekly');
  const [customTasks, setCustomTasks] = useState<DashboardNotification[]>(() => {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    try {
      const raw = window.localStorage.getItem(
        `web-onlive-dashboard-tasks-v1:${activeOrgId || 'global'}`
      );
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as DashboardNotification[]) : [];
    } catch {
      return [];
    }
  });
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState('Təcili');

  useEffect(() => {
    const reload = () => {
      if (typeof window === 'undefined' || !window.localStorage) return;
      try {
        const raw = window.localStorage.getItem(TASKS_STORAGE_KEY);
        if (!raw) {
          setCustomTasks([]);
          return;
        }
        const parsed = JSON.parse(raw);
        setCustomTasks(Array.isArray(parsed) ? (parsed as DashboardNotification[]) : []);
      } catch {
        setCustomTasks([]);
      }
    };
    reload();
    return onCloudHydrated(reload);
  }, [TASKS_STORAGE_KEY]);

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', activeOrgId, activeWebsiteId, period],
    queryFn: () => fetchDashboardSummary(period),
  });

  const tenantOrders = allOrders
    .filter((o) => o.organizationId === activeOrgId)
    .slice(0, 4);

  const feedItems = [...customTasks, ...(data?.notifications ?? [])];

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ['Dövr', 'Gəlir (AZN)', 'Ziyarətçilər', 'Sifarişlər'],
      ...data.activity.map((p) => [p.label, String(p.revenue), String(p.visitors), String(p.orders)]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `web-onlive-hesabat-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    logAction({
      module: 'dashboard',
      action: 'export_report',
      target: `Hesabat (${period})`,
      details: 'Dashboard analitika hesabatı CSV formatında yükləndi.',
    });
    toast('Hesabat CSV formatında yükləndi', 'success');
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (taskTitle.trim().length < 3) return;
    const tone: 'danger' | 'warning' | 'info' =
      taskCategory === 'Kritik' ? 'danger' : taskCategory === 'Təcili' ? 'warning' : 'info';
    const created: DashboardNotification = {
      id: `task-${Date.now()}`,
      category: taskCategory,
      tone,
      message: taskTitle.trim(),
      timeAgo: 'İndicə',
    };
    setCustomTasks((prev) => {
      const next = [created, ...prev];
      try {
        window.localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
    void cloudCreateDashboardTask({
      id: created.id,
      organizationId: activeOrgId || '',
      category: created.category,
      tone,
      message: created.message,
      timeAgo: created.timeAgo,
    }).catch(() => {});
    logAction({
      module: 'tasks',
      action: 'create',
      target: taskTitle.trim(),
      details: 'Dashboard üzərindən sürətli tapşırıq əlavə edildi.',
    });
    toast('Yeni tapşırıq siyahıya əlavə edildi', 'success');
    setTaskTitle('');
    setTaskModalOpen(false);
  };

  const firstName = user.fullName.split(' ')[0];

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Action Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Xoş gəldiniz, {firstName} bəy
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Biznesinizin real vaxt göstəriciləri və cari vəziyyət icmalı
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="hidden sm:flex items-center gap-2 px-3.5 py-2.5 rounded-2xl glass-surface-subtle text-xs font-semibold text-[var(--wo-text-secondary)]">
            <Calendar className="w-4 h-4 text-[#FF4E00]" />
            <span>{formatDateAz(new Date(), 'dd MMM yyyy')}</span>
          </div>

          <Tabs
            activeId={period}
            onChange={(id) => setPeriod(id as DashboardPeriod)}
            items={[
              { id: 'daily', label: 'Gündəlik' },
              { id: 'weekly', label: 'Həftəlik' },
              { id: 'monthly', label: 'Aylıq' },
            ]}
          />

          <Button
            variant="secondary"
            size="md"
            onClick={handleExportCsv}
            leftIcon={<Download className="w-4 h-4 text-[#FF4E00]" />}
          >
            Hesabatı yüklə
          </Button>
        </div>
      </div>

      {/* 4 KPI Bento Glass Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
        {isLoading || !data
          ? Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-40 rounded-3xl" />
            ))
          : data.kpis.map((kpi, idx) => {
              const Icon = KPI_ICONS[idx % KPI_ICONS.length];
              const isRevenue = kpi.id === 'revenue';
              return (
                <GlassCard
                  key={kpi.id}
                  hoverable
                  className="relative overflow-hidden flex flex-col justify-between gap-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--wo-text-muted)]">
                      {kpi.label}
                    </span>
                    <div
                      className={
                        isRevenue
                          ? 'w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(255,78,0,0.38)]'
                          : 'w-10 h-10 rounded-2xl bg-[#FF4E00]/12 text-[#FF4E00] flex items-center justify-center'
                      }
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--wo-text-primary)] tabular-nums">
                        {kpi.value}{' '}
                        {kpi.unit && (
                          <span className="text-base font-semibold text-[#FF4E00]">
                            {kpi.unit}
                          </span>
                        )}
                      </span>
                      <span
                        className={
                          kpi.positive
                            ? 'inline-flex items-center gap-0.5 text-xs font-bold text-emerald-500 tabular-nums'
                            : 'inline-flex items-center gap-0.5 text-xs font-bold text-amber-500 tabular-nums'
                        }
                      >
                        {kpi.positive ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {kpi.delta}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[var(--wo-text-muted)] mt-2 tabular-nums">
                      <span>{kpi.subLeft}</span>
                      <span className="font-semibold text-[#FF4E00]">{kpi.subRight}</span>
                    </div>

                    {typeof kpi.progressPercent === 'number' && (
                      <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden mt-2.5">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#FF4E00] to-[#ff8c42] transition-all duration-300"
                          style={{ width: `${kpi.progressPercent}%` }}
                        />
                      </div>
                    )}
                  </div>
                </GlassCard>
              );
            })}
      </div>

      {/* Middle Analytics Section: Activity Area Chart + Traffic Sources Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <GlassCard className="lg:col-span-2 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                Fəaliyyət dinamikası
              </h2>
              <p className="text-xs text-[var(--wo-text-muted)]">
                Gəlir (₼) və ziyarətçi aktivliyinin müqayisəsi
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[var(--wo-text-secondary)]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF4E00]" />
                Gəlir (₼)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FFB68D]" />
                Ziyarətçilər
              </span>
            </div>
          </div>

          <div className="w-full h-72">
            {isLoading || !data ? (
              <Skeleton className="w-full h-full rounded-2xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.activity} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="woRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FF4E00" stopOpacity={0.48} />
                      <stop offset="100%" stopColor="#FF4E00" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="woVisGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FFB68D" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="#FFB68D" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 6" stroke="rgba(172,137,126,0.18)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#ac897e', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#ac897e', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: 'rgba(28, 25, 23, 0.92)',
                      border: '1px solid rgba(255, 78, 0, 0.35)',
                      borderRadius: '16px',
                      color: '#f2ebe7',
                      fontSize: '12px',
                    }}
                    formatter={(value: unknown, name: unknown) => [
                      name === 'revenue'
                        ? formatCurrencyAZN(Number(value))
                        : `${Number(value).toLocaleString('az-AZ')}`,
                      name === 'revenue' ? 'Gəlir' : 'Ziyarətçi',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="visitors"
                    stroke="#FFB68D"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    fill="url(#woVisGrad)"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#FF4E00"
                    strokeWidth={3}
                    fill="url(#woRevGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--wo-glass-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--wo-text-muted)]">
            <span>
              Ortalama dövr gəliri:{' '}
              <strong className="text-[var(--wo-text-primary)] tabular-nums">
                {formatCurrencyAZN(data?.avgDailyRevenue ?? 0)}
              </strong>
            </span>
            <span>{data?.organizationName}</span>
          </div>
        </GlassCard>

        {/* Traffic Sources Donut Chart */}
        <GlassCard className="flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">Trafik mənbələri</h2>
            <p className="text-xs text-[var(--wo-text-muted)]">Ziyarətçi axını kanalları</p>
          </div>

          <div className="relative h-48 w-full flex items-center justify-center">
            {isLoading || !data ? (
              <Skeleton className="w-40 h-40 rounded-full" />
            ) : (
              <>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.trafficSources}
                      dataKey="percent"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={78}
                      paddingAngle={3}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {data.trafficSources.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: 'rgba(28, 25, 23, 0.92)',
                        border: '1px solid rgba(255, 78, 0, 0.35)',
                        borderRadius: '14px',
                        color: '#f2ebe7',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-2xl font-bold text-[var(--wo-text-primary)] tabular-nums">
                    {data.totalTrafficLabel}
                  </span>
                  <span className="text-[11px] text-[var(--wo-text-muted)]">Ümumi axın</span>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {(data?.trafficSources ?? []).map((src) => (
              <div
                key={src.name}
                className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.03]"
              >
                <span className="flex items-center gap-2 text-[var(--wo-text-primary)]">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: src.color }}
                  />
                  {src.name}
                </span>
                <span className="font-bold text-[var(--wo-text-primary)] tabular-nums">
                  {src.percent}%
                </span>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Bottom Split Section: Recent Orders + Urgent Notifications & Tasks */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <GlassCard className="xl:col-span-7 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Receipt className="w-5 h-5 text-[#FF4E00]" />
              <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">Son sifarişlər</h2>
            </div>
            <Link
              to="/sales/orders"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#FF4E00] hover:underline"
            >
              <span>Bütün sifarişlər</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--wo-glass-border)] text-[11px] font-bold text-[var(--wo-text-muted)]">
                  <th className="pb-3 pr-3">Sifarişçi</th>
                  <th className="pb-3 pr-3">Məhsul / Xidmət</th>
                  <th className="pb-3 pr-3 text-right">Məbləğ</th>
                  <th className="pb-3 pr-3">Status</th>
                  <th className="pb-3 text-right">Fəaliyyət</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]/60 text-sm">
                {tenantOrders.map((order) => {
                  const st = ORDER_STATUS_BADGE[order.status];
                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-black/[0.025] dark:hover:bg-white/[0.035] transition-colors"
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-[#FF4E00]/15 text-[#FF4E00] font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(order.customerName)}
                          </div>
                          <span className="font-semibold text-[var(--wo-text-primary)] whitespace-nowrap">
                            {order.customerName}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-xs text-[var(--wo-text-secondary)] max-w-[200px] truncate">
                        {order.items[0]?.name ?? order.orderNumber}
                      </td>
                      <td className="py-3 pr-3 text-right font-bold tabular-nums whitespace-nowrap">
                        {formatCurrencyAZN(order.totalAmount)}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => navigate(`/sales/orders?order=${order.id}`)}
                        >
                          Bax
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </GlassCard>

        {/* Notifications & Quick Tasks */}
        <GlassCard className="xl:col-span-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <Bell className="w-5 h-5 text-[#FF4E00]" />
                <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                  Bildirişlər və tapşırıqlar
                </h2>
              </div>
              <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                {feedItems.length} qeyd
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              {feedItems.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-2xl glass-surface-subtle flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={item.tone}>{item.category}</Badge>
                    <span className="text-[11px] text-[var(--wo-text-muted)]">
                      {item.timeAgo}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-[var(--wo-text-primary)] leading-relaxed">
                    {item.message}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <Button
            onClick={() => setTaskModalOpen(true)}
            className="w-full"
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Yeni tapşırıq əlavə et
          </Button>
        </GlassCard>
      </div>

      {/* Quick Task Modal */}
      <Modal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title="Yeni sürətli tapşırıq"
        description="Tapşırıq bildiriş axınına və komanda lövhəsinə dərhal əlavə olunacaq."
      >
        <form onSubmit={handleAddTask} className="flex flex-col gap-4">
          <Input
            label="Tapşırıq təsviri"
            required
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder="Məs. Korporativ təklifi göndər"
          />
          <Select
            label="Kateqoriya"
            value={taskCategory}
            onChange={(e) => setTaskCategory(e.target.value)}
            options={[
              { value: 'Təcili', label: 'Təcili' },
              { value: 'Kritik', label: 'Kritik' },
              { value: 'Maliyyə', label: 'Maliyyə' },
              { value: 'Marketinq', label: 'Marketinq' },
            ]}
          />
          <div className="flex justify-end gap-2.5 pt-2">
            <Button variant="secondary" onClick={() => setTaskModalOpen(false)}>
              Ləğv et
            </Button>
            <Button type="submit">Əlavə et</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
