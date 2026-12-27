export type DepartmentStatus = 'active' | 'pending' | 'completed' | 'draft';

export type PositionLevel =
  | 'Rəhbər'
  | 'Senior'
  | 'Orta (Middle)'
  | 'Junior'
  | 'Mütəxəssis';

export interface DepartmentRecordItem {
  id: string;
  organizationId: string;
  title: string;
  subtitle: string;
  category: string;
  status: DepartmentStatus;
  updatedAt: string;
  notes?: string;
}

export interface PositionRecordItem {
  id: string;
  organizationId: string;
  title: string;
  departmentId: string;
  departmentName: string;
  level: PositionLevel;
  description: string;
  status: 'active' | 'draft';
  updatedAt: string;
}
