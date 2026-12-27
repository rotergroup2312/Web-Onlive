export type DashboardPeriod = 'daily' | 'weekly' | 'monthly';

export interface KpiMetric {
  id: string;
  label: string;
  value: string;
  unit?: string;
  delta: string;
  positive: boolean;
  subLeft: string;
  subRight: string;
  progressPercent?: number;
}

export interface ActivityPoint {
  label: string;
  revenue: number;
  visitors: number;
  orders: number;
}

export interface TrafficSource {
  name: string;
  value: number;
  percent: number;
  color: string;
}

export interface DashboardNotification {
  id: string;
  category: string;
  tone: 'danger' | 'warning' | 'info' | 'success';
  message: string;
  timeAgo: string;
}

export interface DashboardSummary {
  organizationName: string;
  kpis: KpiMetric[];
  activity: ActivityPoint[];
  trafficSources: TrafficSource[];
  totalTrafficLabel: string;
  avgDailyRevenue: number;
  notifications: DashboardNotification[];
}
