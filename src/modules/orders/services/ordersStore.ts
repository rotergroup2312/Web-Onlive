import { create } from 'zustand';
import type { OrderRecord, OrderStatus } from '../types';

const STORAGE_KEY = 'web-onlive-orders-v1';

function loadOrders(): OrderRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OrderRecord[]) : [];
  } catch {
    return [];
  }
}

function saveOrders(orders: OrderRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch {
    // ignore storage quota errors
  }
}

interface OrdersState {
  orders: OrderRecord[];
  addOrder: (payload: Omit<OrderRecord, 'id' | 'orderNumber' | 'createdAt'>) => OrderRecord;
  updateOrderStatus: (id: string, status: OrderStatus) => void;
  deleteOrder: (id: string) => void;
}

export const useOrdersStore = create<OrdersState>((set) => ({
  orders: loadOrders(),
  addOrder: (payload) => {
    const num = Math.floor(2052 + Math.random() * 900);
    const created: OrderRecord = {
      ...payload,
      id: `ord-${Date.now()}`,
      orderNumber: `#WO-${num}`,
      createdAt: new Date().toISOString(),
    };
    set((s) => {
      const next = [created, ...s.orders];
      saveOrders(next);
      return { orders: next };
    });
    return created;
  },
  updateOrderStatus: (id, status) =>
    set((s) => {
      const next = s.orders.map((o) => (o.id === id ? { ...o, status } : o));
      saveOrders(next);
      return { orders: next };
    }),
  deleteOrder: (id) =>
    set((s) => {
      const next = s.orders.filter((o) => o.id !== id);
      saveOrders(next);
      return { orders: next };
    }),
}));
