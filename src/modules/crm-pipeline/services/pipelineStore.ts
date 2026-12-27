import { create } from 'zustand';
import type { DealCard, PipelineStageId } from '../types';

const SEED_DEALS: DealCard[] = [
  {
    id: 'deal-01',
    organizationId: 'org-baku-elektronika',
    title: 'ERP + Anbar İnteqrasiyası',
    company: 'AzərTech MMC',
    contactName: 'Aysel Kərimova',
    value: 12500,
    probability: 80,
    columnId: 'negotiation',
    owner: 'Elvin Məmmədov',
    expectedCloseDate: '2025-06-05',
    notes: 'Yekun müqavilə hüquq şöbəsində təsdiq mərhələsindədir.',
  },
  {
    id: 'deal-02',
    organizationId: 'org-baku-elektronika',
    title: 'Korporativ E-Ticarət Saytı',
    company: 'Xəzər İnşaat QSC',
    contactName: 'Rauf Əliyev',
    value: 8400,
    probability: 60,
    columnId: 'proposal',
    owner: 'Nigar Həsənova',
    expectedCloseDate: '2025-06-12',
    notes: 'Kommersiya təklifi və texniki tapşırıq göndərildi.',
  },
  {
    id: 'deal-03',
    organizationId: 'org-baku-elektronika',
    title: 'Multi-Filial POS Sistemi',
    company: 'Qafqaz Logistika',
    contactName: 'Nicat Qasımov',
    value: 6200,
    probability: 35,
    columnId: 'contacted',
    owner: 'Murad Əliyev',
    expectedCloseDate: '2025-06-20',
    notes: 'Onlayn demo görüşü cümə axşamına təyin edildi.',
  },
  {
    id: 'deal-04',
    organizationId: 'org-baku-elektronika',
    title: 'SMM + Reklam İllik Müqavilə',
    company: 'Nargis Studio',
    contactName: 'Leyla Məmmədli',
    value: 4800,
    probability: 20,
    columnId: 'new',
    owner: 'Nigar Həsənova',
    expectedCloseDate: '2025-06-25',
  },
  {
    id: 'deal-05',
    organizationId: 'org-baku-elektronika',
    title: 'Veb Sayt + WhatsApp Sifariş',
    company: 'Şərq Şirniyyat',
    contactName: 'Günel Sadıqova',
    value: 3900,
    probability: 100,
    columnId: 'won',
    owner: 'Elvin Məmmədov',
    expectedCloseDate: '2025-05-21',
    notes: 'İlk ödəniş qəbul edildi, dizayn mərhələsi başladı.',
  },
  {
    id: 'deal-06',
    organizationId: 'org-randevu-group',
    title: 'Yay Mövsümü Korporativ Banket',
    company: 'Caspian Media',
    contactName: 'Tural Babayev',
    value: 7500,
    probability: 75,
    columnId: 'proposal',
    owner: 'Elvin Məmmədov',
    expectedCloseDate: '2025-06-15',
  },
  {
    id: 'deal-07',
    organizationId: 'org-randevu-group',
    title: 'QR Menyu və Çatdırılma Tətbiqi',
    company: 'Randevu Filial #3',
    contactName: 'Səbinə Rzayeva',
    value: 3200,
    probability: 100,
    columnId: 'won',
    owner: 'Elvin Məmmədov',
    expectedCloseDate: '2025-05-19',
  },
];

interface PipelineState {
  deals: DealCard[];
  addDeal: (deal: Omit<DealCard, 'id'>) => DealCard;
  moveDeal: (id: string, toStage: PipelineStageId) => void;
  deleteDeal: (id: string) => void;
}

export const usePipelineStore = create<PipelineState>((set) => ({
  deals: SEED_DEALS,
  addDeal: (deal) => {
    const created: DealCard = { ...deal, id: `deal-${Date.now()}` };
    set((s) => ({ deals: [created, ...s.deals] }));
    return created;
  },
  moveDeal: (id, toStage) =>
    set((s) => ({
      deals: s.deals.map((d) =>
        d.id === id
          ? {
              ...d,
              columnId: toStage,
              probability: toStage === 'won' ? 100 : d.probability,
            }
          : d
      ),
    })),
  deleteDeal: (id) =>
    set((s) => ({ deals: s.deals.filter((d) => d.id !== id) })),
}));
