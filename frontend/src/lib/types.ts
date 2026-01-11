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
  archivedAt?: string | null;
  createdAt: string;
}

export interface OrderLineTask {
  id: string;
  status: string;
  timeSpentMinutes?: number | null;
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
  amountHT: number;
  amountTTC: number;
  archivedAt?: string | null;
  createdAt: string;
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
