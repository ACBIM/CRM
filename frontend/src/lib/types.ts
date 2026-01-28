export interface Organization {
  id: string;
  name: string;
  type?: string;
  notes?: string;
  addressLine1?: string;
  addressLine2?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  siret?: string;
  vatNumber?: string;
  createdAt: string;
}

export type UserRole = 'ADMIN' | 'COMMERCIAL' | 'LECTURE';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  accessToken: string;
  user: AuthUser;
}

export interface Contact {
  id: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  position?: string;
}

export interface CatalogItem {
  id: string;
  label: string;
  categoryId?: string;
  description?: string;
  unit: 'FORFAIT' | 'M2' | 'HECTARE' | 'DAY';
  unitPrice: number;
  hidePrice?: boolean;
  starRating?: number;
}

export interface CatalogCategory {
  id: string;
  name: string;
}

export interface EstimateLine {
  id: string;
  catalogItemId?: string;
  superCategoryId?: string;
  label: string;
  description?: string;
  unit: CatalogItem['unit'];
  unitPrice: number;
  quantity: number;
  extraFee?: number;
  total: number;
  hidePrice?: boolean;
  styleBold?: boolean;
  styleColor?: string;
  internalNote?: string | null;
}

export interface EstimateSnapshotLine {
  catalogItemId?: string;
  superCategoryId?: string;
  label: string;
  description?: string;
  unit: CatalogItem['unit'];
  unitPrice: number;
  quantity: number;
  extraFee?: number;
  total?: number;
  hidePrice?: boolean;
  styleBold?: boolean;
  styleColor?: string;
  internalNote?: string | null;
}

export interface EstimateSnapshotTotals {
  ht: number;
  ttc: number;
}

export interface EstimateSnapshot {
  lines?: EstimateSnapshotLine[];
  totals?: EstimateSnapshotTotals;
}

export interface EstimateHistory {
  id: string;
  version: number;
  snapshot: EstimateSnapshot;
  createdAt: string;
}

export interface Estimate {
  id: string;
  reference: string;
  title: string;
  objectComment?: string | null;
  organizationId: string;
  status: string;
  issueDate?: string | null;
  discountPercent?: number;
  totalHT: number;
  totalTTC: number;
  subcontractAmount: number;
  version: number;
  notes?: string | null;
  lines: EstimateLine[];
  history?: EstimateHistory[];
  archivedAt?: string | null;
  createdAt: string;
}

export type BillingMode = 'STANDARD' | 'SITUATION';
export type InvoiceKind = 'STANDARD' | 'SITUATION' | 'SOLDE' | 'CREDIT_NOTE';

export interface InvoiceSituationLine {
  lineId: string;
  label: string;
  totalHT: number;
  targetPercent: number;
  deltaPercent: number;
  deltaAmount: number;
}

export interface InvoiceSituationPayload {
  mode: 'LINES' | 'GLOBAL';
  percent?: number;
  lines: InvoiceSituationLine[];
}

export interface Order {
  id: string;
  reference: string;
  estimateId: string;
  status: string;
  billingMode: BillingMode;
  totalHT: number;
  totalTTC: number;
  subcontractAmount: number;
  hasInvoice: boolean;
  hasFinalInvoice: boolean;
  situationCount: number;
  archivedAt?: string | null;
  createdAt: string;
}

export interface OrderInvoice {
  id: string;
  reference: string;
  kind: InvoiceKind;
  situationIndex?: number | null;
  status: string;
  situationPayload?: InvoiceSituationPayload | null;
}

export interface OrderLineTask {
  id: string;
  status: string;
  timeSpentMinutes?: number | null;
  comment?: string | null;
  assignee: TaskAssignee;
}

export interface OrderLine {
  id: string;
  label: string;
  quantity: number;
  unit: CatalogItem['unit'];
  unitPrice: number;
  total: number;
  catalogItemId?: string;
  hidePrice?: boolean;
  task?: OrderLineTask | null;
}

export interface OrderDetail extends Order {
  lines: OrderLine[];
  invoices: OrderInvoice[];
}

export interface Invoice {
  id: string;
  reference: string;
  legalNumber?: string | null;
  legalYear?: number | null;
  legalIndex?: number | null;
  orderId: string;
  kind: InvoiceKind;
  situationIndex?: number | null;
  situationPayload?: InvoiceSituationPayload | null;
  status: string;
  statusLocked: boolean;
  statusLockedAt?: string | null;
  statusLockedById?: string | null;
  amountHT: number;
  amountTTC: number;
  issueDate?: string | null;
  sentAt?: string | null;
  dueDate?: string | null;
  comment?: string | null;
  archivedAt?: string | null;
  createdAt: string;
}

export interface InvoiceLineTask {
  id: string;
  assigneeName: string;
  assigneeRole?: string | null;
  assigneeEmail?: string | null;
  status: string;
  timeSpentMinutes?: number | null;
  comment?: string | null;
}

export interface InvoiceLine {
  id: string;
  label: string;
  description?: string | null;
  quantity: number;
  unit: CatalogItem['unit'];
  unitPrice: number;
  total: number;
  hidePrice?: boolean;
  billedAmount?: number;
  billedPercent?: number;
  task?: InvoiceLineTask | null;
}

export interface InvoiceDetail extends Invoice {
  order: { id: string; reference: string };
  estimate: { id: string; reference: string; title: string; organizationId: string };
  lines: InvoiceLine[];
  credit?: {
    sourceReference: string;
    sourceLegalNumber?: string | null;
    mode: 'LINES' | 'GLOBAL';
    percent?: number;
    lines: Array<{
      id: string;
      label: string;
      totalHT: number;
      alreadyCreditedPercent: number;
      currentPercent: number;
      remainingPercent: number;
    }>;
  };
}

export interface CompanySettings {
  id: string;
  legalName?: string;
  addressLine1?: string;
  addressLine2?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  siret?: string;
  vatNumber?: string;
  email?: string;
  phone?: string;
  legalNotice?: string;
  logoDataUrl?: string | null;
  footerDataUrl?: string | null;
  logoWidthMm?: number | null;
  footerHeightMm?: number | null;
  estimateFollowUpDays?: number | null;
  invoiceRemindDays?: number | null;
  chargesDate?: string;
  chargesAmount?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAssignee {
  id: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  email: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  comment?: string | null;
  status: string;
  assignee: TaskAssignee;
  dueDate?: string | null;
  timeSpentMinutes?: number | null;
  orderId?: string | null;
  catalogItem?: {
    id: string;
    label: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationSummary {
  stats: {
    estimatesCount: number;
    estimatesTotalHT: number;
    ordersCount: number;
    ordersTotalHT: number;
    invoicesCount: number;
    invoicesTotalHT: number;
  };
  history: {
    estimates: OrganizationHistoryItem[];
    orders: OrganizationHistoryItem[];
    invoices: OrganizationInvoiceHistoryItem[];
  };
}

export interface AnnualStats {
  year: number;
  totalHT: number;
  monthlyTotals: number[];
  activityTotals: Record<string, number>;
  source: 'snapshot' | 'live';
}

export type ImportAction = 'create' | 'update' | 'skip' | 'error';

export interface ImportPreviewRow {
  index: number;
  action: ImportAction;
  message?: string;
  data: Record<string, string>;
}

export interface ImportPreviewResult {
  type: 'organizations' | 'contacts';
  total: number;
  creates: number;
  updates: number;
  skips: number;
  errors: number;
  rows: ImportPreviewRow[];
}

export interface ImportResult {
  type: 'organizations' | 'contacts';
  total: number;
  creates: number;
  updates: number;
  skips: number;
  errors: number;
}

export interface OrganizationHistoryItem {
  id: string;
  reference: string;
  status: string;
  totalHT: number;
  createdAt: string;
}

export interface OrganizationInvoiceHistoryItem {
  id: string;
  reference: string;
  status: string;
  amountHT: number;
  createdAt: string;
}
