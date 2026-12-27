export type ServiceStatus = 'active' | 'pending' | 'completed' | 'draft';

export interface ServiceCategoryItem {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface ServiceRecordItem {
  id: string;
  organizationId: string;
  title: string;
  subtitle: string;
  category: string;
  status: ServiceStatus;
  amount: number;
  updatedAt: string;
  notes?: string;
}
