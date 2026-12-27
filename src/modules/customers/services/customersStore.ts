import { create } from 'zustand';
import type { CustomerRecord } from '../types';

const SEED_CUSTOMERS: CustomerRecord[] = [
  {
    id: 'cust-01',
    organizationId: 'org-baku-elektronika',
    fullName: 'Aysel Kərimova',
    company: 'AzərTech MMC',
    email: 'aysel.kerimova@azertech.az',
    phone: '+994 50 312 44 18',
    city: 'Bakı',
    segment: 'vip',
    status: 'active',
    totalSpent: 14850,
    ordersCount: 12,
    createdAt: '2025-02-14T10:15:00.000Z',
    notes: 'Korporativ ERP və İT təchizat müqaviləsi aktivdir.',
  },
  {
    id: 'cust-02',
    organizationId: 'org-baku-elektronika',
    fullName: 'Rauf Əliyev',
    company: 'Xəzər İnşaat QSC',
    email: 'r.aliyev@xezerinsaat.az',
    phone: '+994 55 410 88 21',
    city: 'Bakı',
    segment: 'corporate',
    status: 'active',
    totalSpent: 9400,
    ordersCount: 6,
    createdAt: '2025-03-08T14:30:00.000Z',
    notes: 'Rüblük avadanlıq sifarişləri verir.',
  },
  {
    id: 'cust-03',
    organizationId: 'org-baku-elektronika',
    fullName: 'Leyla Məmmədli',
    company: 'Nargis Studio',
    email: 'leyla@nargisstudio.az',
    phone: '+994 70 622 19 04',
    city: 'Sumqayıt',
    segment: 'retail',
    status: 'active',
    totalSpent: 3250,
    ordersCount: 4,
    createdAt: '2025-04-02T09:45:00.000Z',
    notes: 'SMM və veb sayt dəstəyi abunəçisi.',
  },
  {
    id: 'cust-04',
    organizationId: 'org-baku-elektronika',
    fullName: 'Nicat Qasımov',
    company: 'Qafqaz Logistika',
    email: 'nicat@qafqazlog.az',
    phone: '+994 51 904 33 77',
    city: 'Gəncə',
    segment: 'corporate',
    status: 'lead',
    totalSpent: 620,
    ordersCount: 1,
    createdAt: '2025-05-11T16:00:00.000Z',
    notes: 'CRM əlavə modul sınaq mərhələsindədir.',
  },
  {
    id: 'cust-05',
    organizationId: 'org-baku-elektronika',
    fullName: 'Kamran Həsənov',
    company: 'Fərdi Sahibkar',
    email: 'kamran.hasanov@mail.az',
    phone: '+994 50 778 12 90',
    city: 'Bakı',
    segment: 'retail',
    status: 'inactive',
    totalSpent: 1180,
    ordersCount: 2,
    createdAt: '2025-01-20T11:20:00.000Z',
  },
  {
    id: 'cust-06',
    organizationId: 'org-randevu-group',
    fullName: 'Səbinə Rzayeva',
    company: 'Randevu VIP Klub',
    email: 'sebina.rzayeva@mail.az',
    phone: '+994 55 215 66 09',
    city: 'Bakı',
    segment: 'vip',
    status: 'active',
    totalSpent: 4680,
    ordersCount: 29,
    createdAt: '2025-02-01T18:00:00.000Z',
    notes: 'Həftəsonu banket və korporativ rezervasiyalar.',
  },
  {
    id: 'cust-07',
    organizationId: 'org-randevu-group',
    fullName: 'Tural Babayev',
    company: 'Caspian Media',
    email: 'tural@caspianmedia.az',
    phone: '+994 77 301 55 12',
    city: 'Bakı',
    segment: 'corporate',
    status: 'active',
    totalSpent: 2950,
    ordersCount: 14,
    createdAt: '2025-03-19T12:10:00.000Z',
  },
];

interface CustomersState {
  customers: CustomerRecord[];
  addCustomer: (data: Omit<CustomerRecord, 'id' | 'createdAt' | 'totalSpent' | 'ordersCount'>) => CustomerRecord;
  updateCustomer: (id: string, patch: Partial<CustomerRecord>) => void;
  deleteCustomer: (id: string) => void;
}

export const useCustomersStore = create<CustomersState>((set) => ({
  customers: SEED_CUSTOMERS,
  addCustomer: (data) => {
    const created: CustomerRecord = {
      ...data,
      id: `cust-${Date.now()}`,
      totalSpent: 0,
      ordersCount: 0,
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ customers: [created, ...s.customers] }));
    return created;
  },
  updateCustomer: (id, patch) =>
    set((s) => ({
      customers: s.customers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    })),
  deleteCustomer: (id) =>
    set((s) => ({
      customers: s.customers.filter((c) => c.id !== id),
    })),
}));
