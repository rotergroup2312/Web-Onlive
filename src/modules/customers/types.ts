export type CustomerSegment = 'vip' | 'corporate' | 'retail';
export type CustomerStatus = 'active' | 'inactive' | 'lead';

export interface CustomerRecord {
  id: string;
  organizationId: string;
  fullName: string;
  company?: string;
  email: string;
  phone: string;
  city: string;
  segment: CustomerSegment;
  status: CustomerStatus;
  totalSpent: number;
  ordersCount: number;
  createdAt: string;
  notes?: string;
}
