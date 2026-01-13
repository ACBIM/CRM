import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { Invoice, InvoiceDetail } from '@/lib/types';
import { useOrganizations } from '@/modules/crm/useOrganizations';

const INVOICE_STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Brouillon' },
  { value: 'TO_SEND', label: 'A envoyer' },
  { value: 'SENT', label: 'Envoyee' },
  { value: 'PAID', label: 'Payee' },
  { value: 'REMIND', label: 'Relance' },
] as const;

const getInvoiceStatusLabel = (value: string) =>
  INVOICE_STATUS_OPTIONS.find((status) => status.value === value)?.label ?? value;

const ACTIVE_INVOICE_STATUSES = new Set(['DRAFT', 'TO_SEND', 'REMIND', 'SENT']);

const formatHours = (minutes?: number | null) => {
  if (minutes === undefined || minutes === null) {
    return '-';
  }
  const hours = minutes / 60;
  return hours.toFixed(2).replace(/\.00$/, '');
};

type InvoiceRowProps = {
  invoice: Invoice;
  organizationName?: string;
  isFocused: boolean;
  pendingStatus?: string;
  isUpdating: boolean;
  onStatusChange: (invoice: Invoice, status: string) => void;
  onValidateStatus: (invoice: Invoice) => void;
  onUnlockStatus: (invoice: Invoice) => void;
};

function InvoiceDetailsPanel({
  details,
  organizationName,
}: {
  details: InvoiceDetail;
  organizationName?: string;
}) {
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <div>
          <p style={detailLabelStyle}>Commande</p>
          <strong>{details.order.reference}</strong>
        </div>
        <div>
          <p style={detailLabelStyle}>Devis</p>
          <strong>
            {details.estimate.reference} - {details.estimate.title}
          </strong>
        </div>
        {organizationName ? (
          <div>
            <p style={detailLabelStyle}>Organisation</p>
            <strong>{organizationName}</strong>
          </div>
        ) : null}
      </div>
      <table style={detailTableStyle}>
        <thead>
          <tr>
            <th style={detailCell}>Article</th>
            <th style={detailCell}>Description</th>
            <th style={detailCell}>Quantite</th>
            <th style={detailCell}>PU</th>
            <th style={detailCell}>Total</th>
            <th style={detailCell}>Tache</th>
          </tr>
        </thead>
        <tbody>
          {details.lines.map((line) => (
            <tr key={line.id}>
              <td style={detailCell}>{line.label}</td>
              <td style={detailCell}>{line.description || '-'}</td>
              <td style={detailCell}>
                {line.quantity} {line.unit}
              </td>
              <td style={detailCell}>{line.unitPrice.toFixed(2)} EUR</td>
              <td style={detailCell}>{line.total.toFixed(2)} EUR</td>
              <td style={detailCell}>
                {line.task ? (
                  <div style={{ display: 'grid', gap: 4 }}>
                    <span>{line.task.assigneeName}</span>
                    {line.task.assigneeRole ? (
                      <span style={{ color: '#64748b', fontSize: 12 }}>{line.task.assigneeRole}</span>
                    ) : null}
                    <span>Temps: {formatHours(line.task.timeSpentMinutes)} h</span>
                    {line.task.comment ? <span>Commentaire: {line.task.comment}</span> : null}
                  </div>
                ) : (
                  'Non assigne'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InvoiceRow({
  invoice,
  organizationName,
  isFocused,
  pendingStatus,
  isUpdating,
  onStatusChange,
  onValidateStatus,
  onUnlockStatus,
}: InvoiceRowProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const { data: details, isLoading: isDetailsLoading } = useQuery({
    queryKey: ['invoice-details', invoice.id],
    queryFn: () => ApiClient.getInvoiceDetails(invoice.id),
    enabled: isExpanded,
  });
  const currentStatus = pendingStatus ?? invoice.status;
  const hasPendingChange = pendingStatus !== undefined && pendingStatus !== invoice.status;
  const isLocked = invoice.statusLocked;

  useEffect(() => {
    if (isFocused) {
      setIsExpanded(true);
    }
  }, [isFocused]);

  return (
    <Fragment>
      <tr style={isFocused ? focusedRowStyle : undefined}>
        <td style={cell}>{invoice.reference}</td>
        <td style={cell}>{organizationName || '-'}</td>
        <td style={cell}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              value={currentStatus}
              onChange={(event) => onStatusChange(invoice, event.target.value)}
              disabled={isLocked || isUpdating}
            >
              {INVOICE_STATUS_OPTIONS.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </select>
            {isLocked ? (
              <button type="button" onClick={() => onUnlockStatus(invoice)} disabled={isUpdating}>
                Modifier
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onValidateStatus(invoice)}
                disabled={!hasPendingChange || isUpdating}
              >
                Valider
              </button>
            )}
          </div>
        </td>
        <td style={cell}>{invoice.amountTTC.toFixed(2)} EUR</td>
        <td style={cell}>
          <button type="button" onClick={() => setIsExpanded((prev) => !prev)}>
            {isExpanded ? 'Replier' : 'Deplier'}
          </button>
        </td>
      </tr>
      {isExpanded ? (
        <tr>
          <td style={{ ...detailPanelCell, borderBottom: '1px solid #e2e8f0' }} colSpan={5}>
            {isDetailsLoading ? (
              <p>Chargement du detail...</p>
            ) : details ? (
              <InvoiceDetailsPanel details={details} organizationName={organizationName} />
            ) : (
              <p>Aucun detail disponible.</p>
            )}
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

export function InvoicesPage() {
  const queryClient = useQueryClient();
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [pendingStatuses, setPendingStatuses] = useState<Record<string, string>>({});
  const [statusError, setStatusError] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get('focus') ?? '';
  const showArchivedDefault = searchParams.get('archives') === '1';
  const [showArchived, setShowArchived] = useState(showArchivedDefault);
  const [searchText, setSearchText] = useState('');
  const [filterOrganizationId, setFilterOrganizationId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [sortBy, setSortBy] = useState('date_desc');
  const { data: invoices = [], isLoading } = useQuery({
    queryKey: ['invoices', { includeArchived: showArchived }],
    queryFn: () => ApiClient.getInvoices({ includeArchived: showArchived }),
  });
  const { data: orders = [] } = useQuery({
    queryKey: ['orders', { includeArchived: showArchived }],
    queryFn: () => ApiClient.getOrders({ includeArchived: showArchived }),
  });
  const { data: estimates = [] } = useQuery({
    queryKey: ['estimates', { includeArchived: showArchived }],
    queryFn: () => ApiClient.getEstimates({ includeArchived: showArchived }),
  });
  const { data: organizations = [] } = useOrganizations();
  const orderEstimateMap = useMemo(
    () => new Map(orders.map((order) => [order.id, order.estimateId])),
    [orders],
  );
  const estimateOrganizationMap = useMemo(
    () => new Map(estimates.map((estimate) => [estimate.id, estimate.organizationId])),
    [estimates],
  );
  const organizationMap = useMemo(
    () => new Map(organizations.map((org) => [org.id, org.name])),
    [organizations],
  );
  const updateInvoice = useMutation({
    mutationFn: (payload: { id: string; status: string }) =>
      ApiClient.lockInvoiceStatus(payload.id, payload.status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
  });
  const unlockInvoice = useMutation({
    mutationFn: (id: string) => ApiClient.unlockInvoiceStatus(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
  });

  const handleStatusChange = (invoice: Invoice, status: string) => {
    setStatusError(null);
    setPendingStatuses((prev) => {
      const next = { ...prev };
      if (status === invoice.status) {
        delete next[invoice.id];
      } else {
        next[invoice.id] = status;
      }
      return next;
    });
  };

  const handleStatusValidate = async (invoice: Invoice) => {
    if (invoice.statusLocked) {
      return;
    }
    const nextStatus = pendingStatuses[invoice.id];
    if (!nextStatus || nextStatus === invoice.status) {
      return;
    }
    setUpdatingId(invoice.id);
    setStatusError(null);
    try {
      await updateInvoice.mutateAsync({ id: invoice.id, status: nextStatus });
      setPendingStatuses((prev) => {
        const next = { ...prev };
        delete next[invoice.id];
        return next;
      });
    } catch {
      setStatusError('Mise a jour du statut impossible.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleStatusUnlock = async (invoice: Invoice) => {
    if (!invoice.statusLocked) {
      return;
    }
    setUpdatingId(invoice.id);
    setStatusError(null);
    try {
      await unlockInvoice.mutateAsync(invoice.id);
      setPendingStatuses((prev) => {
        const next = { ...prev };
        delete next[invoice.id];
        return next;
      });
    } catch {
      setStatusError('Deblocage du statut impossible.');
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredInvoices = useMemo(() => {
    const search = searchText.trim().toLowerCase();
    const start = filterStartDate ? new Date(filterStartDate) : null;
    const end = filterEndDate ? new Date(filterEndDate) : null;
    const startDate = start && !Number.isNaN(start.getTime()) ? start : null;
    const endDate = end && !Number.isNaN(end.getTime()) ? end : null;
    if (startDate) {
      startDate.setHours(0, 0, 0, 0);
    }
    if (endDate) {
      endDate.setHours(23, 59, 59, 999);
    }

    const filtered = invoices.filter((invoice) => {
      if (!showArchived && invoice.archivedAt) {
        return false;
      }
      const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
      const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
      if (filterOrganizationId && organizationId !== filterOrganizationId) {
        return false;
      }
      if (filterStatus && invoice.status !== filterStatus) {
        return false;
      }
      if (startDate || endDate) {
        const createdAt = new Date(invoice.createdAt);
        if (Number.isNaN(createdAt.getTime())) {
          return false;
        }
        if (startDate && createdAt < startDate) {
          return false;
        }
        if (endDate && createdAt > endDate) {
          return false;
        }
      }
      if (search) {
        const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
        const statusLabel = getInvoiceStatusLabel(invoice.status).toLowerCase();
        const haystack = `${invoice.reference} ${statusLabel} ${organizationName} ${invoice.amountTTC.toFixed(
          2,
        )}`.toLowerCase();
        if (!haystack.includes(search)) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'date_asc':
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case 'amount_desc':
          return b.amountTTC - a.amountTTC;
        case 'amount_asc':
          return a.amountTTC - b.amountTTC;
        case 'ref_asc':
          return a.reference.localeCompare(b.reference);
        case 'ref_desc':
          return b.reference.localeCompare(a.reference);
        case 'date_desc':
        default:
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
    });

    return sorted;
  }, [
    invoices,
    filterEndDate,
    filterOrganizationId,
    filterStartDate,
    filterStatus,
    orderEstimateMap,
    organizationMap,
    estimateOrganizationMap,
    showArchived,
    searchText,
    sortBy,
  ]);

  const activeInvoices = useMemo(
    () =>
      filteredInvoices.filter(
        (invoice) => !invoice.archivedAt && ACTIVE_INVOICE_STATUSES.has(invoice.status),
      ),
    [filteredInvoices],
  );
  const paidInvoices = useMemo(
    () => filteredInvoices.filter((invoice) => !invoice.archivedAt && invoice.status === 'PAID'),
    [filteredInvoices],
  );
  const archivedInvoices = useMemo(
    () => filteredInvoices.filter((invoice) => Boolean(invoice.archivedAt)),
    [filteredInvoices],
  );
  const [showActive, setShowActive] = useState(true);
  const [showPaid, setShowPaid] = useState(false);
  const [showArchivedSection, setShowArchivedSection] = useState(showArchivedDefault);

  useEffect(() => {
    if (!focusId) {
      return;
    }
    if (activeInvoices.some((invoice) => invoice.id === focusId)) {
      setShowActive(true);
    }
    if (paidInvoices.some((invoice) => invoice.id === focusId)) {
      setShowPaid(true);
    }
    if (archivedInvoices.some((invoice) => invoice.id === focusId)) {
      setShowArchivedSection(true);
    }
  }, [focusId, activeInvoices, paidInvoices, archivedInvoices]);

  useEffect(() => {
    if (Object.keys(pendingStatuses).length > 0) {
      setPendingStatuses({});
    }
  }, [invoices]);

  const handleResetFilters = () => {
    setSearchText('');
    setFilterOrganizationId('');
    setFilterStatus('');
    setFilterStartDate('');
    setFilterEndDate('');
    setSortBy('date_desc');
    setShowArchived(false);
  };

  if (isLoading) {
    return <p>Chargement des factures...</p>;
  }

  return (
    <section>
      <h2>Facturation</h2>
      {statusError ? <p style={{ color: '#b91c1c' }}>{statusError}</p> : null}
      <div style={filterPanelStyle}>
        <div style={filterRowStyle}>
          <label style={filterLabelStyle}>
            Recherche
            <input
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Reference, statut, montant, organisation"
            />
          </label>
          <label style={filterLabelStyle}>
            Organisation
            <select
              value={filterOrganizationId}
              onChange={(event) => setFilterOrganizationId(event.target.value)}
            >
              <option value="">Toutes</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </label>
          <label style={filterLabelStyle}>
            Statut
            <select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)}>
              <option value="">Tous</option>
              {INVOICE_STATUS_OPTIONS.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...filterLabelStyle, minWidth: 140 }}>
            <span>Afficher archives</span>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(event) => setShowArchived(event.target.checked)}
            />
          </label>
        </div>
        <div style={filterRowStyle}>
          <label style={filterLabelStyle}>
            Du
            <input
              type="date"
              value={filterStartDate}
              onChange={(event) => setFilterStartDate(event.target.value)}
            />
          </label>
          <label style={filterLabelStyle}>
            Au
            <input
              type="date"
              value={filterEndDate}
              onChange={(event) => setFilterEndDate(event.target.value)}
            />
          </label>
          <label style={filterLabelStyle}>
            Tri
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="date_desc">Date recente</option>
              <option value="date_asc">Date ancienne</option>
              <option value="amount_desc">Montant TTC decroissant</option>
              <option value="amount_asc">Montant TTC croissant</option>
              <option value="ref_asc">Reference A-Z</option>
              <option value="ref_desc">Reference Z-A</option>
            </select>
          </label>
          <button type="button" onClick={handleResetFilters}>
            Reinitialiser
          </button>
        </div>
        <p style={{ margin: 0, color: '#64748b' }}>
          {filteredInvoices.length} factures sur {invoices.length}
        </p>
      </div>

      {filteredInvoices.length === 0 ? (
        <p>Aucune facture pour ces filtres.</p>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          <Section
            title="Factures actives"
            count={activeInvoices.length}
            isOpen={showActive}
            onToggle={() => setShowActive((prev) => !prev)}
          >
            {activeInvoices.length === 0 ? (
              <p>Aucune facture active.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {activeInvoices.map((invoice) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
                    const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) && updatingId === invoice.id
                        }
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Section>

          <Section
            title="Factures payees"
            count={paidInvoices.length}
            isOpen={showPaid}
            onToggle={() => setShowPaid((prev) => !prev)}
            tone="muted"
          >
            {paidInvoices.length === 0 ? (
              <p>Aucune facture payee.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paidInvoices.map((invoice) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
                    const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) && updatingId === invoice.id
                        }
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Section>
          {showArchived ? (
            <Section
              title="Archives"
              count={archivedInvoices.length}
              isOpen={showArchivedSection}
              onToggle={() => setShowArchivedSection((prev) => !prev)}
              tone="muted"
            >
              {archivedInvoices.length === 0 ? (
                <p>Aucune archive.</p>
              ) : (
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={cell}>Reference</th>
                      <th style={cell}>Organisation</th>
                      <th style={cell}>Statut</th>
                      <th style={cell}>Montant TTC</th>
                      <th style={cell}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {archivedInvoices.map((invoice) => {
                      const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                      const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
                      const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                      return (
                        <InvoiceRow
                          key={invoice.id}
                          invoice={invoice}
                          organizationName={organizationName}
                          isFocused={invoice.id === focusId}
                          pendingStatus={pendingStatuses[invoice.id]}
                          isUpdating={
                            (updateInvoice.isPending || unlockInvoice.isPending) && updatingId === invoice.id
                          }
                          onStatusChange={handleStatusChange}
                          onValidateStatus={handleStatusValidate}
                          onUnlockStatus={handleStatusUnlock}
                        />
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Section>
          ) : null}
        </div>
      )}
    </section>
  );
}

type SectionProps = {
  title: string;
  count: number;
  isOpen: boolean;
  onToggle: () => void;
  tone?: 'muted' | 'default';
  children: React.ReactNode;
};

function Section({ title, count, isOpen, onToggle, tone = 'default', children }: SectionProps) {
  const background = tone === 'muted' ? '#f8fafc' : '#ffffff';
  const border = tone === 'muted' ? '#e2e8f0' : '#cbd5f5';
  return (
    <div style={{ border: `1px solid ${border}`, borderRadius: 12, background }}>
      <div style={{ ...sectionHeaderStyle, borderBottom: isOpen ? `1px solid ${border}` : 'none' }}>
        <div>
          <strong>{title}</strong>
          <span style={{ marginLeft: 8, color: '#64748b' }}>{count}</span>
        </div>
        <button type="button" onClick={onToggle}>
          {isOpen ? 'Replier' : 'Deplier'}
        </button>
      </div>
      {isOpen ? <div style={{ padding: 16 }}>{children}</div> : null}
    </div>
  );
}

const sectionHeaderStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '10px 16px',
  background: '#f1f5f9',
  borderTopLeftRadius: 12,
  borderTopRightRadius: 12,
};

const tableStyle: React.CSSProperties = {
  width: '100%',
  background: '#fff',
  borderCollapse: 'collapse',
};

const cell: React.CSSProperties = {
  padding: '10px 8px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
};

const detailTableStyle: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  background: '#fff',
};

const detailCell: React.CSSProperties = {
  padding: '8px 6px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
  verticalAlign: 'top',
};

const detailPanelCell: React.CSSProperties = {
  padding: 12,
  background: '#f8fafc',
};

const detailLabelStyle: React.CSSProperties = {
  margin: 0,
  color: '#64748b',
  fontSize: 12,
  fontWeight: 600,
  textTransform: 'uppercase',
};

const focusedRowStyle: React.CSSProperties = {
  background: '#fef9c3',
};

const filterPanelStyle: React.CSSProperties = {
  marginTop: 16,
  marginBottom: 16,
  padding: 12,
  background: '#f8fafc',
  borderRadius: 12,
  border: '1px solid #e2e8f0',
  display: 'grid',
  gap: 12,
};

const filterRowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 12,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
};

const filterLabelStyle: React.CSSProperties = {
  display: 'grid',
  gap: 6,
  minWidth: 180,
};
