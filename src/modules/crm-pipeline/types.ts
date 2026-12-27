export type PipelineStageId =
  | 'new'
  | 'contacted'
  | 'proposal'
  | 'negotiation'
  | 'won';

export interface DealCard {
  id: string;
  organizationId: string;
  title: string;
  company: string;
  contactName: string;
  value: number;
  probability: number;
  columnId: PipelineStageId;
  owner: string;
  expectedCloseDate: string;
  notes?: string;
}
