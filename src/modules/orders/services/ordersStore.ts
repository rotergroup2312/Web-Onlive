import { create } from 'zustand';
import type { OrderRecord, OrderStatus } from '../types';

const SEED_ORDERS: OrderRecord[] = [];

interface OrdersState {
  orders: OrderRecord[];
  addOrder: (payload: Omit<OrderRecord, 'id' | 'orderNumber' | 'createdAt'>) => OrderRecord;
  updateOrderStatus: (id: string, status: OrderStatus) => void;
  deleteOrder: (id: string) => void;
}

export const useOrdersStore = create<OrdersState>((set) => ({
  orders: SEED_ORDERS,
  addOrder: (payload) => {
    const num = Math.floor(2052 + Math.random() * 900);
    const created: OrderRecord = {
      ...payload,
      id: `ord-${Date.now()}`,
      orderNumber: `#WO-${num}`,
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ orders: [created, ...s.orders] }));
    return created;
  },
  updateOrderStatus: (id, status) =>
    set((s) => ({
      orders: s.orders.map((o) => (o.id === id ? { ...o, status } : o)),
    })),
  deleteOrder: (id) =>
    set((s) => ({
      orders: s.orders.filter((o) => o.id !== id),
    })),
}));
