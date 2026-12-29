import { create } from 'zustand';
import {
  cloudCreateDeal,
  cloudDeleteDeal,
  cloudUpdateDeal,
} from '../../../lib/firebase/firestoreSync';
import type { DealCard, PipelineStageId } from '../types';

const STORAGE_KEY = 'web-onlive-pipeline-v1';

function loadDeals(): DealCard[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DealCard[]) : [];
  } catch {
    return [];
  }
}

function saveDeals(deals: DealCard[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(deals));
  } catch {
    // ignore storage quota errors
  }
}

interface PipelineState {
  deals: DealCard[];
  replaceAll: (items: DealCard[]) => void;
  addDeal: (deal: Omit<DealCard, 'id'>) => DealCard;
  moveDeal: (id: string, toStage: PipelineStageId) => void;
  deleteDeal: (id: string) => void;
}

export const usePipelineStore = create<PipelineState>((set) => ({
  deals: loadDeals(),
  replaceAll: (items) => {
    saveDeals(items);
    set({ deals: items });
  },
  addDeal: (deal) => {
    const created: DealCard = { ...deal, id: `deal-${Date.now()}` };
    set((s) => {
      const next = [created, ...s.deals];
      saveDeals(next);
      return { deals: next };
    });
    void cloudCreateDeal(created).catch(() => {});
    return created;
  },
  moveDeal: (id, toStage) => {
    let updated: DealCard | null = null;
    set((s) => {
      const next = s.deals.map((d) => {
        if (d.id !== id) return d;
        updated = {
          ...d,
          columnId: toStage,
          probability: toStage === 'won' ? 100 : d.probability,
        };
        return updated;
      });
      saveDeals(next);
      return { deals: next };
    });
    if (updated) {
      void cloudUpdateDeal(updated).catch(() => {});
    }
  },
  deleteDeal: (id) => {
    set((s) => {
      const next = s.deals.filter((d) => d.id !== id);
      saveDeals(next);
      return { deals: next };
    });
    void cloudDeleteDeal(id).catch(() => {});
  },
}));
