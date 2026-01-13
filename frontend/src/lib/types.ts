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
  description?: string;
  unit: 'FORFAIT' | 'M2' | 'HECTARE';
  unitPrice: number;
}

export interface EstimateLine {
  id: string;
  catalogItemId?: string;
  label: string;
  unit: CatalogItem['unit'];
  unitPrice: number;
  quantity: number;
  total: number;
}

export interface EstimateSnapshotLine {
  catalogItemId?: string;
  label: string;
  unit: CatalogItem['unit'];
  unitPrice: number;
  quantity: number;
  total?: number;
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
  organizationId: string;
  status: string;
  totalHT: number;
  totalTTC: number;
  version: number;
  notes?: string | null;
  lines: EstimateLine[];
  history?: EstimateHistory[];
  archivedAt?: string | null;
  createdAt: string;
}

export interface Order {
  id: string;
  reference: string;
  estimateId: string;
  status: string;
  totalHT: number;
  totalTTC: number;
  hasInvoice: boolean;
  archivedAt?: string | null;
  createdAt: string;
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
  task?: OrderLineTask | null;
}

export interface OrderDetail extends Order {
  lines: OrderLine[];
}

export interface Invoice {
  id: string;
  reference: string;
  orderId: string;
  status: string;
  statusLocked: boolean;
  statusLockedAt?: string | null;
  statusLockedById?: string | null;
  amountHT: number;
  amountTTC: number;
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
  task?: InvoiceLineTask | null;
}

export interface InvoiceDetail extends Invoice {
  order: { id: string; reference: string };
  estimate: { id: string; reference: string; title: string; organizationId: string };
  lines: InvoiceLine[];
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
