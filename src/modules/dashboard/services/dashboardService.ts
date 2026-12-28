import { apiRequest } from '../../../lib/api/client';
import { formatCurrencyAZN, formatNumberAz } from '../../../lib/utils/format';
import type { DashboardPeriod, DashboardSummary } from '../types';

export async function fetchDashboardSummary(period: DashboardPeriod): Promise<DashboardSummary> {
  return apiRequest<DashboardSummary>(`/dashboard/summary?period=${period}`, {
    method: 'GET',
    mockHandler: () => {
      const labels =
        period === 'daily'
          ? ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00']
          : period === 'monthly'
          ? ['Həftə 1', 'Həftə 2', 'Həftə 3', 'Həftə 4', 'Həftə 5', 'Həftə 6']
          : ['B.e', 'Ç.a', 'Çər', 'C.a', 'Cüm', 'Şən', 'Baz'];

      const activity = labels.map((label) => ({
        label,
        revenue: 0,
        visitors: 0,
        orders: 0,
      }));

      return {
        organizationName: '',
        kpis: [
          {
            id: 'visitors',
            label: period === 'daily' ? 'Bugünkü ziyarətçilər' : period === 'monthly' ? 'Aylıq ziyarətçilər' : 'Həftəlik ziyarətçilər',
            value: formatNumberAz(0),
            delta: '0%',
            positive: true,
            subLeft: `Ümumi sessiya: ${formatNumberAz(0)}`,
            subRight: 'Məlumat yoxdur',
          },
          {
            id: 'orders',
            label: 'Yeni sifarişlər',
            value: formatNumberAz(0),
            unit: 'ədəd',
            delta: '0%',
            positive: true,
            subLeft: '0 emal olunur',
            subRight: 'Aktiv',
          },
          {
            id: 'inquiries',
            label: 'Aktiv müraciətlər',
            value: formatNumberAz(0),
            unit: 'bilet',
            delta: '0%',
            positive: true,
            subLeft: 'Açıq müraciət yoxdur',
            subRight: 'SLA —',
          },
          {
            id: 'revenue',
            label: period === 'daily' ? 'Günlük gəlir' : period === 'monthly' ? 'Rüblük gəlir' : 'Aylıq gəlir',
            value: formatNumberAz(0),
            unit: '₼',
            delta: '0%',
            positive: true,
            subLeft: `Hədəf: ${formatCurrencyAZN(0)}`,
            subRight: '0% tamamlandı',
            progressPercent: 0,
          },
        ],
        activity,
        trafficSources: [],
        totalTrafficLabel: '0',
        avgDailyRevenue: 0,
        notifications: [],
      };
    },
  });
}
