export type ProductStatus = 'active' | 'pending' | 'completed' | 'draft';

export interface ProductCategoryItem {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface ProductRecordItem {
  id: string;
  organizationId: string;
  title: string;
  subtitle: string;
  category: string;
  status: ProductStatus;
  amount: number;
  updatedAt: string;
  notes?: string;
}
