import axios from 'axios';

import type {
  AuthSession,
  AuthUser,
  CatalogCategory,
  CatalogItem,
  Contact,
  CompanySettings,
  Estimate,
  ImportPreviewResult,
  ImportResult,
  Organization,
  Order,
  OrderDetail,
  Invoice,
  InvoiceDetail,
  AnnualStats,
  OrganizationSummary,
  Task,
} from './types';
import { clearAuthToken, getAuthToken } from '@/modules/auth/auth-storage';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api',
});

api.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401) {
      clearAuthToken();
    }
    return Promise.reject(error);
  },
);

export const ApiClient = {
  async login(payload: { email: string; password: string }): Promise<AuthSession> {
    const { data } = await api.post<AuthSession>('/auth/login', payload);
    return data;
  },
  async setupAdmin(payload: { email: string; password: string; firstName: string; lastName: string }): Promise<AuthUser> {
    const { data } = await api.post<AuthUser>('/auth/setup', payload);
    return data;
  },
  async getMe(): Promise<AuthUser> {
    const { data } = await api.get<AuthUser>('/auth/me');
    return data;
  },
  async createUser(payload: { email: string; password: string; firstName: string; lastName: string; role?: string }): Promise<AuthUser> {
    const { data } = await api.post<AuthUser>('/auth/users', payload);
    return data;
  },
  async getUsers(): Promise<AuthUser[]> {
    const { data } = await api.get<AuthUser[]>('/auth/users');
    return data;
  },
  async updateUser(id: string, payload: { firstName?: string; lastName?: string; password?: string; role?: string }): Promise<AuthUser> {
    const { data } = await api.put<AuthUser>(`/auth/users/${id}`, payload);
    return data;
  },
  async deleteUser(id: string): Promise<AuthUser> {
    const { data } = await api.delete<AuthUser>(`/auth/users/${id}`);
    return data;
  },
  async getAssignees(): Promise<AuthUser[]> {
    const { data } = await api.get<AuthUser[]>('/auth/assignees');
    return data;
  },
  async getOrganizations(): Promise<Organization[]> {
    const { data } = await api.get<Organization[]>('/organizations');
    return data;
  },
  async getOrganization(id: string): Promise<Organization> {
    const { data } = await api.get<Organization>(`/organizations/${id}`);
    return data;
  },
  async createOrganization(payload: Partial<Organization>): Promise<Organization> {
    const { data } = await api.post<Organization>('/organizations', payload);
    return data;
  },
  async updateOrganization(id: string, payload: Partial<Organization>): Promise<Organization> {
    const { data } = await api.put<Organization>(`/organizations/${id}`, payload);
    return data;
  },
  async deleteOrganization(id: string): Promise<Organization> {
    const { data } = await api.delete<Organization>(`/organizations/${id}`);
    return data;
  },
  async getOrganizationSummary(id: string): Promise<OrganizationSummary> {
    const { data } = await api.get<OrganizationSummary>(`/organizations/${id}/summary`);
    return data;
  },
  async getContacts(organizationId?: string): Promise<Contact[]> {
    const { data } = await api.get<Contact[]>('/contacts', { params: { organizationId } });
    return data;
  },
  async createContact(payload: Partial<Contact>): Promise<Contact> {
    const { data } = await api.post<Contact>('/contacts', payload);
    return data;
  },
  async updateContact(id: string, payload: Partial<Contact>): Promise<Contact> {
    const { data } = await api.put<Contact>(`/contacts/${id}`, payload);
    return data;
  },
  async deleteContact(id: string): Promise<Contact> {
    const { data } = await api.delete<Contact>(`/contacts/${id}`);
    return data;
  },
  async getCatalog(): Promise<CatalogItem[]> {
    const { data } = await api.get<CatalogItem[]>('/catalog');
    return data;
  },
  async getCatalogCategories(): Promise<CatalogCategory[]> {
    const { data } = await api.get<CatalogCategory[]>('/catalog/categories');
    return data;
  },
  async createCatalogCategory(payload: { name: string }): Promise<CatalogCategory> {
    const { data } = await api.post<CatalogCategory>('/catalog/categories', payload);
    return data;
  },
  async updateCatalogCategory(id: string, payload: { name?: string }): Promise<CatalogCategory> {
    const { data } = await api.put<CatalogCategory>(`/catalog/categories/${id}`, payload);
    return data;
  },
  async createCatalogItem(payload: {
    label: string;
    description?: string;
    categoryId: string;
    unit: CatalogItem['unit'];
    unitPrice: number;
    hidePrice?: boolean;
    starRating?: number;
  }): Promise<CatalogItem> {
    const { data } = await api.post<CatalogItem>('/catalog', payload);
    return data;
  },
  async updateCatalogItem(
    id: string,
    payload: {
      label?: string;
      description?: string | null;
      categoryId?: string;
      unit?: CatalogItem['unit'];
      unitPrice?: number;
      hidePrice?: boolean;
      starRating?: number;
    },
  ): Promise<CatalogItem> {
    const { data } = await api.put<CatalogItem>(`/catalog/${id}`, payload);
    return data;
  },
  async deleteCatalogItem(id: string): Promise<CatalogItem> {
    const { data } = await api.delete<CatalogItem>(`/catalog/${id}`);
    return data;
  },
  async duplicateCatalogItem(id: string): Promise<CatalogItem> {
    const { data } = await api.post<CatalogItem>(`/catalog/${id}/duplicate`);
    return data;
  },
  async getEstimates(params?: { includeArchived?: boolean }): Promise<Estimate[]> {
    const { data } = await api.get<Estimate[]>('/estimates', { params });
    return data;
  },
  async createEstimate(payload: Record<string, unknown>): Promise<Estimate> {
    const { data } = await api.post<Estimate>('/estimates', payload);
    return data;
  },
  async updateEstimate(id: string, payload: Record<string, unknown>): Promise<Estimate> {
    const { data } = await api.put<Estimate>(`/estimates/${id}`, payload);
    return data;
  },
  async deleteEstimate(id: string): Promise<Estimate> {
    const { data } = await api.delete<Estimate>(`/estimates/${id}`);
    return data;
  },
  async getEstimatePdf(id: string): Promise<Blob> {
    const { data } = await api.get(`/estimates/${id}/pdf`, { responseType: 'blob' });
    return data as Blob;
  },
  async getOrders(params?: { includeArchived?: boolean }): Promise<Order[]> {
    const { data } = await api.get<Order[]>('/orders', { params });
    return data;
  },
  async createOrder(payload: { estimateId: string }): Promise<Order> {
    const { data } = await api.post<Order>('/orders', payload);
    return data;
  },
  async updateOrder(id: string, payload: { status?: string; subcontractAmount?: number }): Promise<Order> {
    const { data } = await api.put<Order>(`/orders/${id}`, payload);
    return data;
  },
  async deleteOrder(id: string): Promise<Order> {
    const { data } = await api.delete<Order>(`/orders/${id}`);
    return data;
  },
  async getOrderDetails(id: string): Promise<OrderDetail> {
    const { data } = await api.get<OrderDetail>(`/orders/${id}/details`);
    return data;
  },
  async assignOrderLine(orderId: string, lineId: string, assigneeId: string): Promise<{ taskId: string; assigneeId: string }> {
    const { data } = await api.post<{ taskId: string; assigneeId: string }>(
      `/orders/${orderId}/lines/${lineId}/assign`,
      { assigneeId },
    );
    return data;
  },
  async getInvoices(params?: { includeArchived?: boolean }): Promise<Invoice[]> {
    const { data } = await api.get<Invoice[]>('/invoices', { params });
    return data;
  },
  async getInvoiceDetails(id: string): Promise<InvoiceDetail> {
    const { data } = await api.get<InvoiceDetail>(`/invoices/${id}/details`);
    return data;
  },
  async getInvoicePdf(id: string): Promise<Blob> {
    const { data } = await api.get(`/invoices/${id}/pdf`, { responseType: 'blob' });
    return data as Blob;
  },
  async createInvoice(payload: {
    orderId: string;
    issueDate?: string;
    dueDate?: string;
    amountHT?: number;
    situationMode?: 'LINES' | 'GLOBAL';
    situationLineIds?: string[];
    situationPercent?: number;
    situationLinePercents?: Record<string, number>;
  }): Promise<Invoice> {
    const { data } = await api.post<Invoice>('/invoices', payload);
    return data;
  },
  async createCreditNote(invoiceId: string): Promise<Invoice> {
    const { data } = await api.post<Invoice>(`/invoices/${invoiceId}/credit-note`);
    return data;
  },
  async updateCreditNote(
    id: string,
    payload: {
      mode: 'LINES' | 'GLOBAL';
      percent?: number;
      lines: Array<{ lineId: string; percent: number }>;
    },
  ): Promise<Invoice> {
    const { data } = await api.put<Invoice>(`/invoices/${id}/credit`, payload);
    return data;
  },
  async updateInvoice(
    id: string,
    payload: {
      status?: string;
      issueDate?: string;
      dueDate?: string;
      amountHT?: number;
      comment?: string | null;
    },
  ): Promise<Invoice> {
    const { data } = await api.put<Invoice>(`/invoices/${id}`, payload);
    return data;
  },
  async deleteInvoice(id: string): Promise<Invoice> {
    const { data } = await api.delete<Invoice>(`/invoices/${id}`);
    return data;
  },
  async lockInvoiceStatus(id: string, status: string): Promise<Invoice> {
    const { data } = await api.post<Invoice>(`/invoices/${id}/lock`, { status });
    return data;
  },
  async unlockInvoiceStatus(id: string): Promise<Invoice> {
    const { data } = await api.post<Invoice>(`/invoices/${id}/unlock`);
    return data;
  },
  async getTasks(assigneeId?: string): Promise<Task[]> {
    const { data } = await api.get<Task[]>('/tasks', { params: { assigneeId } });
    return data;
  },
  async createTask(payload: {
    title: string;
    description?: string;
    comment?: string;
    assigneeId: string;
    dueDate?: string;
    status?: string;
    timeSpentMinutes?: number;
  }): Promise<Task> {
    const { data } = await api.post<Task>('/tasks', payload);
    return data;
  },
  async updateTask(
    id: string,
    payload: {
      title?: string;
      description?: string | null;
      comment?: string | null;
      assigneeId?: string;
      dueDate?: string | null;
      status?: string;
      timeSpentMinutes?: number;
    },
  ): Promise<Task> {
    const { data } = await api.put<Task>(`/tasks/${id}`, payload);
    return data;
  },
  async deleteTask(id: string): Promise<Task> {
    const { data } = await api.delete<Task>(`/tasks/${id}`);
    return data;
  },
  async getCompanySettingsPublic(): Promise<CompanySettings> {
    const { data } = await api.get<CompanySettings>('/settings/public');
    return data;
  },
  async getCompanySettings(): Promise<CompanySettings> {
    const { data } = await api.get<CompanySettings>('/settings');
    return data;
  },
  async updateCompanySettings(payload: Partial<CompanySettings>): Promise<CompanySettings> {
    const { data } = await api.put<CompanySettings>('/settings', payload);
    return data;
  },
  async archiveYear(payload: { year: number }): Promise<{ year: number; invoices: number; orders: number; estimates: number }> {
    const { data } = await api.post<{ year: number; invoices: number; orders: number; estimates: number }>(
      '/settings/archive',
      payload,
    );
    return data;
  },
  async restoreYear(payload: { year: number }): Promise<{ year: number; invoices: number; orders: number; estimates: number }> {
    const { data } = await api.post<{ year: number; invoices: number; orders: number; estimates: number }>(
      '/settings/archive/restore',
      payload,
    );
    return data;
  },
  async getAnnualStatsYears(): Promise<number[]> {
    const { data } = await api.get<number[]>('/stats/years');
    return data;
  },
  async getAnnualStats(payload: { years: number[] }): Promise<AnnualStats[]> {
    const years = payload.years.join(',');
    const { data } = await api.get<AnnualStats[]>('/stats/annual', { params: { years } });
    return data;
  },
  async exportData(params: {
    type: string;
    format: 'csv' | 'json';
    from?: string;
    to?: string;
    includeContacts?: boolean;
    mode?: string;
  }): Promise<Blob> {
    const { data } = await api.get('/settings/exports', { params, responseType: 'blob' });
    return data as Blob;
  },
  async exportAccountingInvoices(): Promise<Blob> {
    const { data } = await api.get('/settings/exports', {
      params: { type: 'invoices', format: 'csv', mode: 'accounting' },
      responseType: 'blob',
    });
    return data as Blob;
  },
  async previewImport(payload: {
    type: 'organizations' | 'contacts';
    format?: 'csv' | 'json';
    file: File;
  }): Promise<ImportPreviewResult> {
    const formData = new FormData();
    formData.append('type', payload.type);
    if (payload.format) {
      formData.append('format', payload.format);
    }
    formData.append('file', payload.file);
    const { data } = await api.post<ImportPreviewResult>('/settings/imports/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
  async importData(payload: {
    type: 'organizations' | 'contacts';
    format?: 'csv' | 'json';
    file: File;
  }): Promise<ImportResult> {
    const formData = new FormData();
    formData.append('type', payload.type);
    if (payload.format) {
      formData.append('format', payload.format);
    }
    formData.append('file', payload.file);
    const { data } = await api.post<ImportResult>('/settings/imports', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
};
