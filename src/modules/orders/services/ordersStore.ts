import { create } from 'zustand';
import type { OrderRecord, OrderStatus } from '../types';

const SEED_ORDERS: OrderRecord[] = [
  {
    id: 'ord-2051',
    orderNumber: '#WO-2051',
    organizationId: 'org-baku-elektronika',
    customerName: 'Aysel Kərimova',
    customerPhone: '+994 50 312 44 18',
    channel: 'corporate',
    status: 'completed',
    paymentMethod: 'Köçürmə',
    items: [{ name: 'ERP Pro İllik Lisenziya', quantity: 1, unitPrice: 1450 }],
    totalAmount: 1450,
    createdAt: '2025-05-24T14:22:00.000Z',
    notes: 'Rəsmi elektron qaimə göndərildi.',
  },
  {
    id: 'ord-2050',
    orderNumber: '#WO-2050',
    organizationId: 'org-baku-elektronika',
    customerName: 'Rauf Əliyev',
    customerPhone: '+994 55 410 88 21',
    channel: 'website',
    status: 'processing',
    paymentMethod: 'Kart',
    items: [{ name: 'Veb Sayt Paket (Biznes)', quantity: 1, unitPrice: 2800 }],
    totalAmount: 2800,
    createdAt: '2025-05-24T13:45:00.000Z',
    notes: 'Domen inteqrasiyası icra olunur.',
  },
  {
    id: 'ord-2049',
    orderNumber: '#WO-2049',
    organizationId: 'org-baku-elektronika',
    customerName: 'Leyla Məmmədli',
    customerPhone: '+994 70 622 19 04',
    channel: 'whatsapp',
    status: 'completed',
    paymentMethod: 'Kart',
    items: [{ name: 'SMM Aylıq İdarəetmə', quantity: 1, unitPrice: 850 }],
    totalAmount: 850,
    createdAt: '2025-05-24T11:10:00.000Z',
  },
  {
    id: 'ord-2048',
    orderNumber: '#WO-2048',
    organizationId: 'org-baku-elektronika',
    customerName: 'Nicat Qasımov',
    customerPhone: '+994 51 904 33 77',
    channel: 'website',
    status: 'pending',
    paymentMethod: 'Köçürmə',
    items: [{ name: 'CRM Əlavə Modul', quantity: 1, unitPrice: 620 }],
    totalAmount: 620,
    createdAt: '2025-05-23T18:30:00.000Z',
    notes: 'Ödəniş təsdiqi gözlənilir.',
  },
  {
    id: 'ord-2047',
    orderNumber: '#WO-2047',
    organizationId: 'org-baku-elektronika',
    customerName: 'Kamran Həsənov',
    customerPhone: '+994 50 778 12 90',
    channel: 'pos',
    status: 'cancelled',
    paymentMethod: 'Nağd',
    items: [{ name: 'POS Barkod Skaner', quantity: 2, unitPrice: 195 }],
    totalAmount: 390,
    createdAt: '2025-05-22T15:05:00.000Z',
    notes: 'Müştəri tarixi dəyişdirdi.',
  },
  {
    id: 'ord-3011',
    orderNumber: '#RD-3011',
    organizationId: 'org-randevu-group',
    customerName: 'Səbinə Rzayeva',
    customerPhone: '+994 55 215 66 09',
    channel: 'whatsapp',
    status: 'completed',
    paymentMethod: 'Kart',
    items: [
      { name: 'Banket Seti (10 nəfərlik)', quantity: 1, unitPrice: 480 },
      { name: 'Xüsusi Desert Assorti', quantity: 2, unitPrice: 65 },
    ],
    totalAmount: 610,
    createdAt: '2025-05-24T12:15:00.000Z',
  },
  {
    id: 'ord-3010',
    orderNumber: '#RD-3010',
    organizationId: 'org-randevu-group',
    customerName: 'Tural Babayev',
    customerPhone: '+994 77 301 55 12',
    channel: 'website',
    status: 'processing',
    paymentMethod: 'Kart',
    items: [{ name: 'Korporativ Nahar Çatdırılması', quantity: 4, unitPrice: 38 }],
    totalAmount: 152,
    createdAt: '2025-05-24T11:40:00.000Z',
  },
];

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
