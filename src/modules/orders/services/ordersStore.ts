import { create } from 'zustand';
import {
  cloudCreateOrder,
  cloudDeleteOrder,
  cloudUpdateOrderStatus,
} from '../../../lib/firebase/firestoreSync';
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
  replaceAll: (items: OrderRecord[]) => void;
  addOrder: (payload: Omit<OrderRecord, 'id' | 'orderNumber' | 'createdAt'>) => OrderRecord;
  updateOrderStatus: (id: string, status: OrderStatus) => void;
  deleteOrder: (id: string) => void;
}

export const useOrdersStore = create<OrdersState>((set) => ({
  orders: loadOrders(),
  replaceAll: (items) => {
    saveOrders(items);
    set({ orders: items });
  },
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
    void cloudCreateOrder(created).catch(() => {});
    return created;
  },
  updateOrderStatus: (id, status) => {
    let previousStatus: OrderStatus | undefined;
    set((s) => {
      const next = s.orders.map((o) => {
        if (o.id !== id) return o;
        previousStatus = o.status;
        return { ...o, status };
      });
      saveOrders(next);
      return { orders: next };
    });
    void cloudUpdateOrderStatus(id, status, previousStatus).catch(() => {});
  },
  deleteOrder: (id) => {
    set((s) => {
      const next = s.orders.filter((o) => o.id !== id);
      saveOrders(next);
      return { orders: next };
    });
    void cloudDeleteOrder(id).catch(() => {});
  },
}));
