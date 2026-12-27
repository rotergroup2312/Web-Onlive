export type PackageStatus = 'active' | 'pending' | 'completed' | 'draft';

export interface PackageCategoryItem {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface PackageRecordItem {
  id: string;
  organizationId: string;
  title: string;
  subtitle: string;
  category: string;
  status: PackageStatus;
  amount: number;
  updatedAt: string;
  notes?: string;
}
