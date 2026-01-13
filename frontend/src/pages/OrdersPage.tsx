import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { AuthUser, Order } from '@/lib/types';
import { useAuth } from '@/modules/auth/AuthProvider';
import { useOrganizations } from '@/modules/crm/useOrganizations';

const ORDER_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Brouillon',
  IN_PROGRESS: 'En cours',
  DELIVERED: 'Livree',
  CLOSED: 'Cloturee',
};

const getOrderStatusLabel = (value: string) => ORDER_STATUS_LABELS[value] ?? value;

const ROLE_LABELS: Record<AuthUser['role'], string> = {
  ADMIN: 'Admin',
  COMMERCIAL: 'Commercial',
  LECTURE: 'Lecteur',
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (!error || typeof error !== 'object') {
    return fallback;
  }
  const maybeError = error as { response?: { data?: { message?: string | string[] } } };
  const message = maybeError.response?.data?.message;
  if (Array.isArray(message)) {
    return message.join(', ');
  }
  if (typeof message === 'string') {
    return message;
  }
  return fallback;
};

type OrderCardProps = {
  order: Order;
  organizationName?: string;
  assignees: AuthUser[];
  isAdmin: boolean;
  onCreateInvoice: (orderId: string) => Promise<void>;
  isCreatingInvoice: boolean;
  isFocused: boolean;
};

function OrderCard({
  order,
  organizationName,
  assignees,
  isAdmin,
  onCreateInvoice,
  isCreatingInvoice,
  isFocused,
}: OrderCardProps) {
  const hasInvoice = order.hasInvoice;
  const queryClient = useQueryClient();
  const [isExpanded, setIsExpanded] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const [lineAssignments, setLineAssignments] = useState<Record<string, string>>({});
  const [assignmentErrors, setAssignmentErrors] = useState<Record<string, string>>({});
  const [assigningLineIds, setAssigningLineIds] = useState<Record<string, boolean>>({});

  const { data: details, isLoading: isDetailsLoading } = useQuery({
    queryKey: ['order-details', order.id],
    queryFn: () => ApiClient.getOrderDetails(order.id),
    enabled: isExpanded,
  });

  useEffect(() => {
    if (!details) {
      return;
    }
    const nextAssignments: Record<string, string> = {};
    details.lines.forEach((line) => {
      if (line.task?.assignee?.id) {
        nextAssignments[line.id] = line.task.assignee.id;
      }
    });
    setLineAssignments(nextAssignments);
  }, [details]);

  useEffect(() => {
    if (!isFocused) {
      return;
    }
    setIsExpanded(true);
    if (cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isFocused]);

  const assignLine = useMutation({
    mutationFn: (payload: { lineId: string; assigneeId: string }) =>
      ApiClient.assignOrderLine(order.id, payload.lineId, payload.assigneeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['order-details', order.id] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  const handleAssignLine = async (lineId: string) => {
    const assigneeId = lineAssignments[lineId] ?? '';
    if (!assigneeId) {
      setAssignmentErrors((prev) => ({ ...prev, [lineId]: 'Selectionnez un collaborateur.' }));
      return;
    }
    setAssignmentErrors((prev) => {
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
    setAssigningLineIds((prev) => ({ ...prev, [lineId]: true }));
    try {
      await assignLine.mutateAsync({ lineId, assigneeId });
    } catch (error) {
      setAssignmentErrors((prev) => ({
        ...prev,
        [lineId]: getErrorMessage(error, 'Attribution impossible.'),
      }));
    } finally {
      setAssigningLineIds((prev) => {
        const next = { ...prev };
        delete next[lineId];
        return next;
      });
    }
  };

  const isInProgress = order.status === 'IN_PROGRESS';
  const statusLabel = hasInvoice ? 'Facturee' : ORDER_STATUS_LABELS[order.status] ?? order.status;
  const isAssignmentLocked = hasInvoice || Boolean(order.archivedAt);
  const cardTone = hasInvoice ? 'invoice' : isInProgress ? 'progress' : 'default';
  const toneColors: Record<string, { background: string; border: string; badge: string; badgeText: string }> = {
    invoice: { background: '#ecfdf5', border: '#16a34a', badge: '#bbf7d0', badgeText: '#166534' },
    progress: { background: '#fff7ed', border: '#f59e0b', badge: '#fed7aa', badgeText: '#9a3412' },
    default: { background: '#ffffff', border: '#94a3b8', badge: '#e2e8f0', badgeText: '#475569' },
  };
  const tone = toneColors[cardTone];

  return (
    <article
      ref={cardRef}
      style={{
        background: tone.background,
        padding: 16,
        borderRadius: 10,
        border: isFocused ? `2px solid ${tone.border}` : '1px solid #e2e8f0',
        borderLeft: `6px solid ${tone.border}`,
        boxShadow: isFocused ? '0 0 0 3px rgba(14, 116, 144, 0.15)' : undefined,
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <strong>{order.reference}</strong>
          {organizationName ? (
            <p style={{ margin: '2px 0 0', color: '#64748b', fontSize: 12 }}>{organizationName}</p>
          ) : null}
          <div style={{ marginTop: 4 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '2px 8px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                background: tone.badge,
                color: tone.badgeText,
              }}
            >
              {statusLabel}
            </span>
          </div>
        </div>
        <span style={{ fontWeight: 600 }}>{order.totalHT.toFixed(2)} EUR HT</span>
      </header>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <button type="button" onClick={() => onCreateInvoice(order.id)} disabled={hasInvoice || isCreatingInvoice}>
          {hasInvoice ? 'Facture creee' : 'Creer facture'}
        </button>
        <button type="button" onClick={() => setIsExpanded((prev) => !prev)}>
          {isExpanded ? 'Masquer le detail' : 'Voir le detail'}
        </button>
      </div>

      {isExpanded ? (
        <div style={{ marginTop: 12, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
          <h4 style={{ margin: '0 0 8px' }}>Details de la commande</h4>
          {isDetailsLoading ? (
            <p>Chargement du detail...</p>
          ) : details ? (
            <>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={detailCell}>Article</th>
                    <th style={detailCell}>Quantite</th>
                    <th style={detailCell}>PU</th>
                    <th style={detailCell}>Total</th>
                    <th style={detailCell}>Attribue a</th>
                    <th style={detailCell}>Attribution</th>
                  </tr>
                </thead>
                <tbody>
                  {details.lines.map((line) => {
                    const currentAssignee = line.task?.assignee;
                    const currentAssigneeId = currentAssignee?.id ?? '';
                    const selectedAssigneeId =
                      lineAssignments[line.id] ?? currentAssigneeId;
                    const isAssigning = Boolean(assigningLineIds[line.id]);
                    const isUnchanged = Boolean(currentAssigneeId && selectedAssigneeId === currentAssigneeId);
                    const lineError = assignmentErrors[line.id];
                    return (
                      <tr key={line.id}>
                        <td style={detailCell}>{line.label}</td>
                        <td style={detailCell}>
                          {line.quantity} {line.unit}
                        </td>
                        <td style={detailCell}>{line.unitPrice.toFixed(2)} EUR</td>
                        <td style={detailCell}>{line.total.toFixed(2)} EUR</td>
                        <td style={detailCell}>
                          {currentAssignee
                            ? `${currentAssignee.firstName} ${currentAssignee.lastName}`
                            : 'Non assigne'}
                        </td>
                        <td style={detailCell}>
                          {isAdmin ? (
                            isAssignmentLocked ? (
                              <span style={{ color: '#64748b' }}>
                                {hasInvoice
                                  ? 'Attribution verrouillee (commande facturee).'
                                  : 'Attribution verrouillee (commande archivee).'}
                              </span>
                            ) : (
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                <select
                                  value={selectedAssigneeId}
                                  onChange={(event) =>
                                    {
                                      const nextValue = event.target.value;
                                      setLineAssignments((prev) => ({
                                        ...prev,
                                        [line.id]: nextValue,
                                      }));
                                      setAssignmentErrors((prev) => {
                                        if (!prev[line.id]) {
                                          return prev;
                                        }
                                        const next = { ...prev };
                                        delete next[line.id];
                                        return next;
                                      });
                                    }
                                  }
                                  disabled={assignees.length === 0}
                                >
                                  <option value="">Choisir un collaborateur</option>
                                  {assignees.map((user) => (
                                    <option key={user.id} value={user.id}>
                                      {user.firstName} {user.lastName} ({ROLE_LABELS[user.role]})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => handleAssignLine(line.id)}
                                  disabled={!selectedAssigneeId || isAssigning || isUnchanged}
                                >
                                  {isAssigning ? 'Attribution...' : isUnchanged ? 'Attribue' : 'Assigner'}
                                </button>
                              </div>
                            )
                          ) : (
                            <span style={{ color: '#64748b' }}>Attribution reservee aux admins.</span>
                          )}
                          {lineError ? (
                            <p style={{ margin: '6px 0 0', color: '#b91c1c', fontSize: 12 }}>{lineError}</p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          ) : (
            <p>Aucune ligne disponible.</p>
          )}
        </div>
      ) : null}
    </article>
  );
}

export function OrdersPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['orders', { includeArchived: showArchived }],
    queryFn: () => ApiClient.getOrders({ includeArchived: showArchived }),
  });
  const { data: estimates = [] } = useQuery({
    queryKey: ['estimates', { includeArchived: showArchived }],
    queryFn: () => ApiClient.getEstimates({ includeArchived: showArchived }),
  });
  const { data: organizations = [] } = useOrganizations();
  const { data: assignees = [] } = useQuery({
    queryKey: ['assignees'],
    queryFn: () => ApiClient.getAssignees(),
    enabled: isAdmin,
  });

  const createInvoice = useMutation({
    mutationFn: (orderId: string) => ApiClient.createInvoice({ orderId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  const handleCreateInvoice = async (orderId: string) => {
    setErrorMessage(null);
    try {
      await createInvoice.mutateAsync(orderId);
    } catch (error) {
      const message = getErrorMessage(error, 'Creation de facture impossible.');
      setErrorMessage(message);
    }
  };

  const estimateOrganizationMap = useMemo(
    () => new Map(estimates.map((estimate) => [estimate.id, estimate.organizationId])),
    [estimates],
  );
  const organizationMap = useMemo(
    () => new Map(organizations.map((org) => [org.id, org.name])),
    [organizations],
  );

  const filteredOrders = useMemo(() => {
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

    const filtered = orders.filter((order) => {
      if (!showArchived && order.archivedAt) {
        return false;
      }
      const organizationId = estimateOrganizationMap.get(order.estimateId) ?? '';
      if (filterOrganizationId && organizationId !== filterOrganizationId) {
        return false;
      }
      if (filterStatus && order.status !== filterStatus) {
        return false;
      }
      if (startDate || endDate) {
        const createdAt = new Date(order.createdAt);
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
        const statusLabel = getOrderStatusLabel(order.status).toLowerCase();
        const haystack = `${order.reference} ${statusLabel} ${organizationName} ${order.totalHT.toFixed(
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
        case 'total_desc':
          return b.totalHT - a.totalHT;
        case 'total_asc':
          return a.totalHT - b.totalHT;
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
    estimateOrganizationMap,
    organizationMap,
    orders,
    filterEndDate,
    filterOrganizationId,
    filterStartDate,
    filterStatus,
    showArchived,
    searchText,
    sortBy,
  ]);

  const activeOrders = useMemo(
    () => filteredOrders.filter((order) => !order.archivedAt && !order.hasInvoice),
    [filteredOrders],
  );
  const invoicedOrders = useMemo(
    () => filteredOrders.filter((order) => !order.archivedAt && order.hasInvoice),
    [filteredOrders],
  );
  const archivedOrders = useMemo(
    () => filteredOrders.filter((order) => Boolean(order.archivedAt)),
    [filteredOrders],
  );
  const [showActive, setShowActive] = useState(true);
  const [showInvoiced, setShowInvoiced] = useState(false);
  const [showArchivedSection, setShowArchivedSection] = useState(showArchivedDefault);

  useEffect(() => {
    if (!focusId) {
      return;
    }
    if (activeOrders.some((order) => order.id === focusId)) {
      setShowActive(true);
    }
    if (invoicedOrders.some((order) => order.id === focusId)) {
      setShowInvoiced(true);
    }
    if (archivedOrders.some((order) => order.id === focusId)) {
      setShowArchivedSection(true);
    }
  }, [focusId, activeOrders, invoicedOrders, archivedOrders]);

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
    return <p>Chargement des commandes...</p>;
  }

  return (
    <section>
      <h2>Commandes</h2>
      {errorMessage ? <p style={{ color: '#b91c1c' }}>{errorMessage}</p> : null}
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
              <option value="DRAFT">Brouillon</option>
              <option value="IN_PROGRESS">En cours</option>
              <option value="DELIVERED">Livree</option>
              <option value="CLOSED">Cloturee</option>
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
              <option value="total_desc">Montant HT decroissant</option>
              <option value="total_asc">Montant HT croissant</option>
              <option value="ref_asc">Reference A-Z</option>
              <option value="ref_desc">Reference Z-A</option>
            </select>
          </label>
          <button type="button" onClick={handleResetFilters}>
            Reinitialiser
          </button>
        </div>
        <p style={{ margin: 0, color: '#64748b' }}>
          {filteredOrders.length} commandes sur {orders.length}
        </p>
      </div>

      {filteredOrders.length === 0 ? (
        <p>Aucune commande pour ces filtres.</p>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          <Section
            title="Commandes actives"
            count={activeOrders.length}
            isOpen={showActive}
            onToggle={() => setShowActive((prev) => !prev)}
          >
            {activeOrders.length === 0 ? (
              <p>Aucune commande active.</p>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {activeOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    organizationName={
                      organizationMap.get(estimateOrganizationMap.get(order.estimateId) ?? '') ?? ''
                    }
                    assignees={assignees}
                    isAdmin={isAdmin}
                    onCreateInvoice={handleCreateInvoice}
                    isCreatingInvoice={createInvoice.isPending}
                    isFocused={order.id === focusId}
                  />
                ))}
              </div>
            )}
          </Section>

          <Section
            title="Commandes facturees"
            count={invoicedOrders.length}
            isOpen={showInvoiced}
            onToggle={() => setShowInvoiced((prev) => !prev)}
            tone="muted"
          >
            {invoicedOrders.length === 0 ? (
              <p>Aucune commande facturee.</p>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {invoicedOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    organizationName={
                      organizationMap.get(estimateOrganizationMap.get(order.estimateId) ?? '') ?? ''
                    }
                    assignees={assignees}
                    isAdmin={isAdmin}
                    onCreateInvoice={handleCreateInvoice}
                    isCreatingInvoice={createInvoice.isPending}
                    isFocused={order.id === focusId}
                  />
                ))}
              </div>
            )}
          </Section>
          {showArchived ? (
            <Section
              title="Archives"
              count={archivedOrders.length}
              isOpen={showArchivedSection}
              onToggle={() => setShowArchivedSection((prev) => !prev)}
              tone="muted"
            >
              {archivedOrders.length === 0 ? (
                <p>Aucune archive.</p>
              ) : (
                <div style={{ display: 'grid', gap: 12 }}>
                  {archivedOrders.map((order) => (
                    <OrderCard
                      key={order.id}
                      order={order}
                      organizationName={
                        organizationMap.get(estimateOrganizationMap.get(order.estimateId) ?? '') ?? ''
                      }
                      assignees={assignees}
                      isAdmin={isAdmin}
                      onCreateInvoice={handleCreateInvoice}
                      isCreatingInvoice={createInvoice.isPending}
                      isFocused={order.id === focusId}
                    />
                  ))}
                </div>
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

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '10px 16px',
  background: '#f1f5f9',
  borderTopLeftRadius: 12,
  borderTopRightRadius: 12,
};

const detailCell: CSSProperties = {
  textAlign: 'left',
  padding: '8px 6px',
  borderBottom: '1px solid #e2e8f0',
  verticalAlign: 'top',
};

const filterPanelStyle: CSSProperties = {
  marginTop: 16,
  marginBottom: 16,
  padding: 12,
  background: '#f8fafc',
  borderRadius: 12,
  border: '1px solid #e2e8f0',
  display: 'grid',
  gap: 12,
};

const filterRowStyle: CSSProperties = {
  display: 'flex',
  gap: 12,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
};

const filterLabelStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
  minWidth: 180,
};
