import { create } from 'zustand';
import type { DealCard, PipelineStageId } from '../types';

const SEED_DEALS: DealCard[] = [];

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
