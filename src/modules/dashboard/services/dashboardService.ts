import { apiRequest } from '../../../lib/api/client';
import { formatCurrencyAZN, formatNumberAz } from '../../../lib/utils/format';
import type { DashboardPeriod, DashboardSummary } from '../types';

const TENANT_MULTIPLIER: Record<string, number> = {
  'org-baku-elektronika': 1,
  'org-randevu-group': 0.62,
};

const PERIOD_FACTOR: Record<DashboardPeriod, number> = {
  daily: 0.16,
  weekly: 1,
  monthly: 4.1,
};

export async function fetchDashboardSummary(period: DashboardPeriod): Promise<DashboardSummary> {
  return apiRequest<DashboardSummary>(`/dashboard/summary?period=${period}`, {
    method: 'GET',
    mockHandler: (ctx) => {
      const m = TENANT_MULTIPLIER[ctx.organizationId] ?? 0.85;
      const p = PERIOD_FACTOR[period];

      const visitors = Math.round(24850 * m * (period === 'daily' ? 0.18 : period === 'monthly' ? 3.8 : 1));
      const sessions = Math.round(visitors * 1.26);
      const ordersCount = Math.max(8, Math.round(148 * m * p));
      const inquiries = Math.max(4, Math.round(34 * m * (period === 'daily' ? 0.35 : 1)));
      const revenue = Math.round(84920 * m * (period === 'daily' ? 0.15 : period === 'monthly' ? 3.2 : 1));
      const target = Math.round(100000 * m * (period === 'daily' ? 0.18 : period === 'monthly' ? 3.6 : 1));
      const progress = Math.min(100, Math.round((revenue / Math.max(1, target)) * 100));

      const labels =
        period === 'daily'
          ? ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00']
          : period === 'monthly'
          ? ['Həftə 1', 'Həftə 2', 'Həftə 3', 'Həftə 4', 'Həftə 5', 'Həftə 6']
          : ['B.e', 'Ç.a', 'Çər', 'C.a', 'Cüm', 'Şən', 'Baz'];

      const baseRev = [8200, 11400, 14900, 12600, 18450, 16200, 19800];
      const baseVis = [2900, 3450, 4100, 3700, 4850, 4300, 5150];

      const activity = labels.map((label, idx) => {
        const rev = Math.round((baseRev[idx] ?? 12000) * m * (period === 'daily' ? 0.2 : period === 'monthly' ? 3.1 : 1));
        const vis = Math.round((baseVis[idx] ?? 3500) * m * (period === 'daily' ? 0.25 : period === 'monthly' ? 3.2 : 1));
        return {
          label,
          revenue: rev,
          visitors: vis,
          orders: Math.max(3, Math.round(rev / 440)),
        };
      });

      const totalFlow = Math.round(48200 * m);
      const trafficSources = [
        { name: 'Üzvi Axtarış', value: Math.round(totalFlow * 0.45), percent: 45, color: '#FF4E00' },
        { name: 'Birbaşa Keçidlər', value: Math.round(totalFlow * 0.25), percent: 25, color: '#FFB68D' },
        { name: 'Sosial Şəbəkələr', value: Math.round(totalFlow * 0.18), percent: 18, color: '#C87F4F' },
        { name: 'Digər / Referal', value: Math.round(totalFlow * 0.12), percent: 12, color: '#7D6055' },
      ];

      return {
        organizationName:
          ctx.organizationId === 'org-randevu-group'
            ? 'Randevu Hospitality Group'
            : 'Bakı Elektronika MMC',
        kpis: [
          {
            id: 'visitors',
            label: period === 'daily' ? 'Bugünkü ziyarətçilər' : period === 'monthly' ? 'Aylıq ziyarətçilər' : 'Həftəlik ziyarətçilər',
            value: formatNumberAz(visitors),
            delta: '+12.4%',
            positive: true,
            subLeft: `Ümumi sessiya: ${formatNumberAz(sessions)}`,
            subRight: 'Ötən dövrdən',
          },
          {
            id: 'orders',
            label: 'Yeni sifarişlər',
            value: formatNumberAz(ordersCount),
            unit: 'ədəd',
            delta: '+8.2%',
            positive: true,
            subLeft: `${Math.max(2, Math.round(ordersCount * 0.08))}-si emal olunur`,
            subRight: 'Aktiv',
          },
          {
            id: 'inquiries',
            label: 'Aktiv müraciətlər',
            value: formatNumberAz(inquiries),
            unit: 'bilet',
            delta: '-4.1%',
            positive: false,
            subLeft: 'Ortalama cavab: 4 dəq',
            subRight: 'SLA 98%',
          },
          {
            id: 'revenue',
            label: period === 'daily' ? 'Günlük gəlir' : period === 'monthly' ? 'Rüblük gəlir' : 'Aylıq gəlir',
            value: formatNumberAz(revenue),
            unit: '₼',
            delta: '+18.6%',
            positive: true,
            subLeft: `Hədəf: ${formatCurrencyAZN(target)}`,
            subRight: `${progress}% tamamlandı`,
            progressPercent: progress,
          },
        ],
        activity,
        trafficSources,
        totalTrafficLabel: `${(totalFlow / 1000).toFixed(1)}k`,
        avgDailyRevenue: Math.round(activity.reduce((acc, a) => acc + a.revenue, 0) / activity.length),
        notifications: [
          {
            id: 'not-1',
            category: 'Kritik Stok',
            tone: 'danger',
            message: 'Stok xəbərdarlığı: iPhone 15 Pro anbar qalığı 3 ədəddən azdır',
            timeAgo: '10 dəq əvvəl',
          },
          {
            id: 'not-2',
            category: 'Təcili',
            tone: 'warning',
            message: 'Yeni korporativ müştəri müqavilə təsdiqi gözləyir: "AzərTech MMC"',
            timeAgo: '25 dəq əvvəl',
          },
          {
            id: 'not-3',
            category: 'Maliyyə',
            tone: 'info',
            message: 'Aylıq vergi və maliyyə hesabatının son tarixi yaxınlaşır',
            timeAgo: '1 saat əvvəl',
          },
          {
            id: 'not-4',
            category: 'Marketinq',
            tone: 'success',
            message: 'SMM Kampaniyası: "Yaz Endirimləri" 10,000 klik hədəfinə çatdı',
            timeAgo: '2 saat əvvəl',
          },
        ],
      };
    },
  });
}
