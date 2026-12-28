import { create } from 'zustand';
import type { CustomerRecord } from '../types';

const SEED_CUSTOMERS: CustomerRecord[] = [];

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
