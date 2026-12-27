export type OrderStatus = 'pending' | 'processing' | 'completed' | 'cancelled';
export type OrderChannel = 'website' | 'whatsapp' | 'pos' | 'corporate';

export interface OrderLineItem {
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  organizationId: string;
  customerName: string;
  customerPhone: string;
  channel: OrderChannel;
  status: OrderStatus;
  paymentMethod: 'Kart' | 'Nağd' | 'Köçürmə';
  items: OrderLineItem[];
  totalAmount: number;
  createdAt: string;
  notes?: string;
}
