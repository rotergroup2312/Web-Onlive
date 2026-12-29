import { create } from 'zustand';
import {
  cloudCreateCustomer,
  cloudDeleteCustomer,
  cloudUpdateCustomer,
} from '../../../lib/firebase/firestoreSync';
import type { CustomerRecord } from '../types';

const STORAGE_KEY = 'web-onlive-customers-v1';

function loadCustomers(): CustomerRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomerRecord[]) : [];
  } catch {
    return [];
  }
}

function saveCustomers(customers: CustomerRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(customers));
  } catch {
    // ignore storage quota errors
  }
}

interface CustomersState {
  customers: CustomerRecord[];
  replaceAll: (items: CustomerRecord[]) => void;
  addCustomer: (data: Omit<CustomerRecord, 'id' | 'createdAt' | 'totalSpent' | 'ordersCount'>) => CustomerRecord;
  updateCustomer: (id: string, patch: Partial<CustomerRecord>) => void;
  deleteCustomer: (id: string) => void;
}

export const useCustomersStore = create<CustomersState>((set) => ({
  customers: loadCustomers(),
  replaceAll: (items) => {
    saveCustomers(items);
    set({ customers: items });
  },
  addCustomer: (data) => {
    const created: CustomerRecord = {
      ...data,
      id: `cust-${Date.now()}`,
      totalSpent: 0,
      ordersCount: 0,
      createdAt: new Date().toISOString(),
    };
    set((s) => {
      const next = [created, ...s.customers];
      saveCustomers(next);
      return { customers: next };
    });
    void cloudCreateCustomer(created).catch(() => {});
    return created;
  },
  updateCustomer: (id, patch) => {
    let updated: CustomerRecord | null = null;
    set((s) => {
      const next = s.customers.map((c) => {
        if (c.id !== id) return c;
        updated = { ...c, ...patch };
        return updated;
      });
      saveCustomers(next);
      return { customers: next };
    });
    if (updated) {
      void cloudUpdateCustomer(updated).catch(() => {});
    }
  },
  deleteCustomer: (id) => {
    set((s) => {
      const next = s.customers.filter((c) => c.id !== id);
      saveCustomers(next);
      return { customers: next };
    });
    void cloudDeleteCustomer(id).catch(() => {});
  },
}));
