export interface CrmTeamMember {
  id: string;
  fullName: string;
  email: string;
  role: string;
  title: string;
}

export interface CrmAdapterDescriptor {
  adapterType: string;
  label: string;
  connectionModes: Array<'manual' | 'api' | 'webhook' | 'import'>;
  status: 'active' | 'plugin_ready';
  description: string;
  samplePayload: Record<string, unknown>;
  requiredConfigKeys: string[];
}

export interface CrmChannelCategoryDto {
  id: string;
  code: string;
  name: string;
  color: string;
  sortOrder: number;
  isActive: boolean;
  channelsCount: number;
  leadsCount: number;
}

export interface CrmChannelDto {
  id: string;
  channelKey: string;
  name: string;
  description: string;
  categoryId: string;
  category: { id: string; name: string; color: string; code: string };
  adapterType: string;
  connectionMode: 'manual' | 'api' | 'webhook' | 'import';
  configJson: string;
  hasWebhookSecret: boolean;
  journeyId: string | null;
  journey: { id: string; name: string; activeVersionId: string | null } | null;
  isActive: boolean;
  webhookUrl: string;
  publicFormUrl: string;
  assignmentRule: {
    strategy: 'fixed' | 'round_robin' | 'least_load';
    fixedAssigneeId: string | null;
    supervisorUserId: string | null;
    assigneePool: string[];
    respectSchedule: boolean;
    respectLeave: boolean;
  } | null;
  leadsCount: number;
  ingestJobsCount: number;
  createdAt: string;
}

export interface CrmLeadListItem {
  id: string;
  leadCode: string;
  status: string;
  estimatedValue: number;
  currency: string;
  summary: string;
  assignedUserId: string | null;
  assignedUserName: string | null;
  supervisorUserId: string | null;
  customer: {
    id: string;
    firstName: string;
    lastName: string;
    companyName: string;
    phoneMasked: string;
    emailMasked: string;
  };
  channel: { id: string; name: string; adapterType: string };
  category: { id: string; name: string; color: string };
  currentStage: { id: string; title: string; stageType: string } | null;
  createdAt: string;
  closedAt: string | null;
}

export interface CrmWorkTaskDto {
  id: string;
  title: string;
  description?: string;
  status: string;
  outcome: string | null;
  workNote: string | null;
  comment: string | null;
  isEscalated: boolean;
  assignedUserId: string | null;
  assignedUserName: string | null;
  leadId: string;
  leadCode?: string;
  channelName?: string;
  customerName?: string;
  stageTitle?: string | null;
  createdAt: string;
  assignedAt: string | null;
  notifiedAt: string | null;
  deliveredAt: string | null;
  firstViewedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  dueAt: string | null;
  reactionSeconds: number | null;
  executionSeconds: number | null;
  delaySeconds: number | null;
  timeline: Array<{
    id: string;
    eventType: string;
    occurredAt: string;
    meta: Record<string, unknown>;
  }>;
}

export interface CrmLeadDetailDto {
  id: string;
  leadCode: string;
  status: string;
  lossReason: string | null;
  estimatedValue: number;
  currency: string;
  summary: string;
  customFields: Record<string, unknown>;
  assignedUserId: string | null;
  assignedUserName: string | null;
  supervisorUserId: string | null;
  supervisorUserName: string | null;
  customer: {
    id: string;
    firstName: string;
    lastName: string;
    companyName: string;
    phoneMasked: string;
    emailMasked: string;
  };
  channel: { id: string; name: string; adapterType: string };
  category: { id: string; name: string; color: string };
  journey: { id: string; name: string } | null;
  journeyVersionNumber: number | null;
  currentStage: {
    id: string;
    title: string;
    stageType: string;
    requiredFields: string[];
    outcomes: string[];
    slaMinutes: number;
  } | null;
  availableTransitions: Array<{
    id: string;
    toStageId: string;
    toStageTitle: string;
    label: string;
    outcomeMatch: string;
  }>;
  stageHistory: Array<{
    id: string;
    fromStageTitle: string;
    toStageTitle: string;
    outcome: string;
    changedByName: string | null;
    reason: string;
    createdAt: string;
  }>;
  tasks: CrmWorkTaskDto[];
  deliveries: Array<{
    id: string;
    channel: string;
    status: string;
    errorMessage: string | null;
    sentAt: string | null;
    deliveredAt: string | null;
    createdAt: string;
  }>;
  createdAt: string;
  closedAt: string | null;
}

export interface CrmJourneySummaryDto {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  activeVersionId: string | null;
  activeVersionNumber: number | null;
  draftVersionId: string | null;
  draftVersionNumber: number | null;
  channelsCount: number;
  leadsCount: number;
  updatedAt: string;
}

export interface CrmJourneyStageDto {
  id?: string;
  stageKey: string;
  title: string;
  stageType: 'START' | 'STEP' | 'DECISION' | 'WON' | 'LOST';
  assigneeType: string;
  assigneeRefId: string | null;
  slaMinutes: number;
  requiredFields: string[];
  outcomes: string[];
  positionX: number;
  positionY: number;
  sortOrder: number;
}

export interface CrmJourneyTransitionDto {
  id?: string;
  fromStageId?: string;
  toStageId?: string;
  fromStageKey: string;
  toStageKey: string;
  label: string;
  outcomeMatch: string;
  conditionJson: string;
  priority: number;
}

export interface CrmAutomationRuleDto {
  id?: string;
  stageId?: string | null;
  stageKey: string | null;
  name: string;
  triggerEvent: string;
  conditionJson: string;
  actionType: string;
  actionConfigJson: string;
  isActive: boolean;
  sortOrder: number;
}

export interface CrmJourneyDetailDto {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  activeVersionId: string | null;
  channels: Array<{ id: string; name: string; channelKey: string }>;
  versions: Array<{
    id: string;
    versionNumber: number;
    status: string;
    publishedAt: string | null;
    validationErrors: Array<{ code: string; message: string; stageId?: string }>;
    stages: CrmJourneyStageDto[];
    transitions: CrmJourneyTransitionDto[];
    automationRules: CrmAutomationRuleDto[];
  }>;
}

export interface CrmCustomerListItem {
  id: string;
  firstName: string;
  lastName: string;
  companyName: string;
  phoneMasked: string;
  emailMasked: string;
  notes: string;
  customFields: Record<string, unknown>;
  leadsCount: number;
  attachmentsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CrmCustomerFieldDefDto {
  id: string;
  fieldKey: string;
  label: string;
  fieldType: 'text' | 'number' | 'date' | 'select' | 'checkbox';
  options: string[];
  isRequired: boolean;
  sortOrder: number;
}

export interface CrmCustomerDetailDto extends CrmCustomerListItem {
  hasPhone: boolean;
  hasEmail: boolean;
  attachments: Array<{
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
  }>;
  leads: Array<{
    id: string;
    leadCode: string;
    status: string;
    estimatedValue: number;
    currency: string;
    summary: string;
    channel: { id: string; name: string };
    category: { id: string; name: string; color: string };
    currentStage: { id: string; title: string; stageType: string } | null;
    createdAt: string;
  }>;
  history: Array<{
    id: string;
    leadId: string;
    fromStageTitle: string;
    toStageTitle: string;
    outcome: string;
    reason: string;
    createdAt: string;
  }>;
}

export interface CrmDuplicateProposalDto {
  id: string;
  matchReason: string;
  diff: Record<string, unknown>;
  status: string;
  primaryCustomer: {
    id: string;
    firstName: string;
    lastName: string;
    companyName: string;
    phoneMasked: string;
    emailMasked: string;
  };
  duplicateCustomer: {
    id: string;
    firstName: string;
    lastName: string;
    companyName: string;
    phoneMasked: string;
    emailMasked: string;
  };
  createdAt: string;
}

export interface CrmQueueJobDto {
  id: string;
  channelId: string;
  channelName: string;
  adapterType: string;
  sourceType: string;
  idempotencyKey: string;
  signatureValid: boolean;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdLeadId: string | null;
  nextRunAt: string;
  processedAt: string | null;
  createdAt: string;
}

export interface CrmReportSummaryDto {
  totalLeads: number;
  wonLeads: number;
  lostLeads: number;
  conversionRate: number;
  byChannel: Array<{
    channelId: string;
    channelName: string;
    categoryName: string;
    total: number;
    won: number;
    lost: number;
    conversionRate: number;
    revenue: number;
  }>;
  byEmployee: Array<{
    userId: string;
    fullName: string;
    totalTasks: number;
    completedTasks: number;
    avgReactionSeconds: number;
    avgExecutionSeconds: number;
    overdueCount: number;
  }>;
  stageLosses: Array<{
    stageTitle: string;
    lostCount: number;
    reasons: string[];
  }>;
}

export interface CrmScheduleItemDto {
  id: string;
  userId: string | null;
  timezone: string;
  weeklyHours: Record<string, { start: string; end: string; enabled?: boolean }>;
  leaveFrom: string | null;
  leaveTo: string | null;
  isOnLeave: boolean;
  substituteUserId: string | null;
  maxActiveLeads: number;
}

export interface CrmTemplateDto {
  id: string;
  templateKey: string;
  channel: string;
  subject: string;
  bodyTemplate: string;
  isActive: boolean;
}
