import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { Estimate } from '@/lib/types';
import { useOrganizations } from '@/modules/crm/useOrganizations';
import { useEstimates } from '@/modules/estimates/useEstimates';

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

const getSnapshotTotals = (snapshot: unknown) => {
  if (!snapshot || typeof snapshot !== 'object') {
    return null;
  }
  const totals = (snapshot as { totals?: { ht?: unknown; ttc?: unknown } }).totals;
  const ht = typeof totals?.ht === 'number' && Number.isFinite(totals.ht) ? totals.ht : null;
  const ttc = typeof totals?.ttc === 'number' && Number.isFinite(totals.ttc) ? totals.ttc : null;
  if (ht === null || ttc === null) {
    return null;
  }
  return { ht, ttc };
};

const getSnapshotLineCount = (snapshot: unknown) => {
  if (!snapshot || typeof snapshot !== 'object') {
    return null;
  }
  const lines = (snapshot as { lines?: unknown }).lines;
  return Array.isArray(lines) ? lines.length : null;
};

const formatDate = (value: string) => new Date(value).toLocaleDateString('fr-FR');

const downloadBlob = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

const ESTIMATE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Brouillon',
  SENT: 'Envoye',
  ACCEPTED: 'Accepte',
  REJECTED: 'Refuse',
  ARCHIVED: 'Archive',
};

const getStatusLabel = (value: string) => ESTIMATE_STATUS_LABELS[value] ?? value;

const ACTIVE_ESTIMATE_STATUSES = new Set(['DRAFT', 'SENT', 'ACCEPTED']);
const CLOSED_ESTIMATE_STATUSES = new Set(['REJECTED', 'ARCHIVED']);

const ESTIMATE_STATUS_BADGES: Record<
  string,
  { background: string; color: string; border: string }
> = {
  DRAFT: { background: '#f1f5f9', color: '#475569', border: '#cbd5f5' },
  SENT: { background: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  ACCEPTED: { background: '#ecfdf3', color: '#15803d', border: '#bbf7d0' },
  REJECTED: { background: '#fef2f2', color: '#b91c1c', border: '#fecaca' },
  ARCHIVED: { background: '#f8fafc', color: '#64748b', border: '#e2e8f0' },
};

const getStatusBadgeStyle = (value: string): React.CSSProperties => {
  const colors = ESTIMATE_STATUS_BADGES[value] ?? {
    background: '#f8fafc',
    color: '#64748b',
    border: '#e2e8f0',
  };
  return {
    display: 'inline-flex',
    alignItems: 'center',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    background: colors.background,
    color: colors.color,
    border: `1px solid ${colors.border}`,
  };
};

const orderBadgeStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '2px 8px',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  background: '#ecfeff',
  color: '#0f766e',
  border: '1px solid #99f6e4',
};

const ESTIMATE_STATUS_CARDS: Record<
  string,
  { background: string; border: string; accent: string; header: string }
> = {
  DRAFT: { background: '#f8fafc', border: '#e2e8f0', accent: '#94a3b8', header: '#f1f5f9' },
  SENT: { background: '#eef6ff', border: '#dbeafe', accent: '#60a5fa', header: '#e0f2fe' },
  ACCEPTED: { background: '#ecfdf3', border: '#bbf7d0', accent: '#34d399', header: '#dcfce7' },
  REJECTED: { background: '#fff1f2', border: '#fecdd3', accent: '#f43f5e', header: '#ffe4e6' },
  ARCHIVED: { background: '#f1f5f9', border: '#e2e8f0', accent: '#94a3b8', header: '#e2e8f0' },
};

const ORDER_CARD_STYLE = {
  background: '#ecfeff',
  border: '#99f6e4',
  accent: '#14b8a6',
  header: '#cffafe',
};

const getCardVariant = (status: string, hasOrder: boolean) =>
  hasOrder ? ORDER_CARD_STYLE : ESTIMATE_STATUS_CARDS[status] ?? ESTIMATE_STATUS_CARDS.DRAFT;

const getStatusCardStyle = (variant: { background: string; border: string; accent: string }) => ({
  background: variant.background,
  border: `1px solid ${variant.border}`,
  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.08)',
  borderLeft: `6px solid ${variant.accent}`,
});

export function EstimatesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get('focus') ?? '';
  const showArchivedDefault = searchParams.get('archives') === '1';
  const [showArchived, setShowArchived] = useState(showArchivedDefault);
  const { data: estimates = [], isLoading, createEstimate } = useEstimates({
    includeArchived: showArchived,
  });
  const { data: organizations = [] } = useOrganizations();
  const { data: orders = [] } = useQuery({
    queryKey: ['orders', { includeArchived: showArchived }],
    queryFn: () => ApiClient.getOrders({ includeArchived: showArchived }),
  });
  const { data: catalog = [] } = useQuery({
    queryKey: ['catalog'],
    queryFn: () => ApiClient.getCatalog(),
  });
  const [expandedEstimateId, setExpandedEstimateId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [creatingEstimateId, setCreatingEstimateId] = useState<string | null>(null);
  const [duplicatingEstimateId, setDuplicatingEstimateId] = useState<string | null>(null);
  const [downloadingEstimateId, setDownloadingEstimateId] = useState<string | null>(null);
  const [pdfErrorMessage, setPdfErrorMessage] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [filterOrganizationId, setFilterOrganizationId] = useState('');
  const [filterArticleId, setFilterArticleId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [sortBy, setSortBy] = useState('date_desc');
  const [showActive, setShowActive] = useState(true);
  const [showConverted, setShowConverted] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [showArchivedSection, setShowArchivedSection] = useState(showArchivedDefault);

  const createOrder = useMutation({
    mutationFn: (payload: { estimateId: string }) => ApiClient.createOrder(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });

  const handleCreateOrder = async (estimateId: string) => {
    setErrorMessage(null);
    setCreatingEstimateId(estimateId);
    try {
      await createOrder.mutateAsync({
        estimateId,
      });
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Creation de commande impossible.'));
    } finally {
      setCreatingEstimateId(null);
    }
  };

  const handleDuplicateEstimate = async (estimateId: string) => {
    const estimate = estimates.find((item) => item.id === estimateId);
    if (!estimate) {
      return;
    }
    setErrorMessage(null);
    setDuplicatingEstimateId(estimateId);
    try {
      const duplicated = await createEstimate({
        organizationId: estimate.organizationId,
        title: `${estimate.title} (copie)`,
        status: 'DRAFT',
        lines: estimate.lines.map((line) => ({
          ...(line.catalogItemId ? { catalogItemId: line.catalogItemId } : {}),
          label: line.label,
          unit: line.unit,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
        })),
      });
      navigate(`/estimates/${duplicated.id}/edit`);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Duplication impossible.'));
    } finally {
      setDuplicatingEstimateId(null);
    }
  };

  const handleDownloadPdf = async (estimate: Estimate) => {
    setPdfErrorMessage(null);
    setDownloadingEstimateId(estimate.id);
    try {
      const blob = await ApiClient.getEstimatePdf(estimate.id);
      downloadBlob(blob, `devis-${estimate.reference}.pdf`);
    } catch (error) {
      setPdfErrorMessage(getErrorMessage(error, 'Export PDF impossible.'));
    } finally {
      setDownloadingEstimateId(null);
    }
  };

  const orderedEstimateIds = new Set(orders.map((order) => order.estimateId));
  const organizationMap = useMemo(
    () => new Map(organizations.map((org) => [org.id, org.name])),
    [organizations],
  );
  const catalogMap = useMemo(() => new Map(catalog.map((item) => [item.id, item.label])), [catalog]);

  const filteredEstimates = useMemo(() => {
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
    const articleLabel = filterArticleId ? catalogMap.get(filterArticleId) : undefined;

    const filtered = estimates.filter((estimate) => {
      if (!showArchived && estimate.archivedAt) {
        return false;
      }
      if (filterOrganizationId && estimate.organizationId !== filterOrganizationId) {
        return false;
      }
      if (filterStatus && estimate.status !== filterStatus) {
        return false;
      }
      if (filterArticleId) {
        const hasMatch = estimate.lines.some(
          (line) =>
            line.catalogItemId === filterArticleId ||
            (articleLabel ? line.label === articleLabel : false),
        );
        if (!hasMatch) {
          return false;
        }
      }
      if (startDate || endDate) {
        const createdAt = new Date(estimate.createdAt);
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
        const orgName = organizationMap.get(estimate.organizationId) ?? '';
        const baseMatch =
          estimate.reference.toLowerCase().includes(search) ||
          estimate.title.toLowerCase().includes(search) ||
          orgName.toLowerCase().includes(search);
        const lineMatch = estimate.lines.some((line) => line.label.toLowerCase().includes(search));
        if (!baseMatch && !lineMatch) {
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
    catalogMap,
    estimates,
    filterArticleId,
    filterEndDate,
    filterOrganizationId,
    filterStartDate,
    filterStatus,
    organizationMap,
    showArchived,
    searchText,
    sortBy,
  ]);

  const handleResetFilters = () => {
    setSearchText('');
    setFilterOrganizationId('');
    setFilterArticleId('');
    setFilterStatus('');
    setFilterStartDate('');
    setFilterEndDate('');
    setSortBy('date_desc');
    setShowArchived(false);
  };

  const activeEstimates = useMemo(
    () =>
      filteredEstimates.filter(
        (estimate) =>
          !estimate.archivedAt &&
          !orderedEstimateIds.has(estimate.id) &&
          ACTIVE_ESTIMATE_STATUSES.has(estimate.status),
      ),
    [filteredEstimates, orderedEstimateIds],
  );
  const convertedEstimates = useMemo(
    () =>
      filteredEstimates.filter(
        (estimate) => !estimate.archivedAt && orderedEstimateIds.has(estimate.id),
      ),
    [filteredEstimates, orderedEstimateIds],
  );
  const closedEstimates = useMemo(
    () =>
      filteredEstimates.filter(
        (estimate) =>
          !estimate.archivedAt &&
          !orderedEstimateIds.has(estimate.id) &&
          CLOSED_ESTIMATE_STATUSES.has(estimate.status),
      ),
    [filteredEstimates, orderedEstimateIds],
  );
  const archivedEstimates = useMemo(
    () => filteredEstimates.filter((estimate) => Boolean(estimate.archivedAt)),
    [filteredEstimates],
  );

  useEffect(() => {
    if (!focusId) {
      return;
    }
    if (activeEstimates.some((estimate) => estimate.id === focusId)) {
      setShowActive(true);
    }
    if (convertedEstimates.some((estimate) => estimate.id === focusId)) {
      setShowConverted(true);
    }
    if (closedEstimates.some((estimate) => estimate.id === focusId)) {
      setShowClosed(true);
    }
    if (archivedEstimates.some((estimate) => estimate.id === focusId)) {
      setShowArchivedSection(true);
    }
  }, [focusId, activeEstimates, convertedEstimates, closedEstimates, archivedEstimates]);

  if (isLoading) {
    return <p>Chargement des devis...</p>;
  }

  return (
    <section>
      <header style={headerStyle}>
        <div>
          <h2>Devis</h2>
          <p>Consultez vos devis et convertissez-les en commande.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/estimates/new')}
          style={ctaButtonStyle}
        >
          Creer un devis
        </button>
      </header>

      {errorMessage ? <p style={{ color: '#b91c1c' }}>{errorMessage}</p> : null}
      {pdfErrorMessage ? <p style={{ color: '#b91c1c' }}>{pdfErrorMessage}</p> : null}

      {estimates.length === 0 ? (
        <p>Aucun devis.</p>
      ) : (
        <>
          <div style={filterPanelStyle}>
          <div style={filterRowStyle}>
            <label style={filterLabelStyle}>
              Recherche
              <input
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                  placeholder="Reference, client, article"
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
                Article
                <select value={filterArticleId} onChange={(event) => setFilterArticleId(event.target.value)}>
                  <option value="">Tous</option>
                  {[...catalogMap.entries()]
                    .sort((a, b) => a[1].localeCompare(b[1]))
                    .map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
              <label style={filterLabelStyle}>
                Statut
                <select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)}>
                  <option value="">Tous</option>
                  <option value="DRAFT">Brouillon</option>
                  <option value="SENT">Envoye</option>
                  <option value="ACCEPTED">Accepte</option>
                  <option value="REJECTED">Refuse</option>
                  <option value="ARCHIVED">Archive</option>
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
              {filteredEstimates.length} devis sur {estimates.length}
            </p>
          </div>

          {filteredEstimates.length === 0 ? (
            <p>Aucun devis pour ces filtres.</p>
          ) : (
            <div style={{ display: 'grid', gap: 16 }}>
              <Section
                title="Devis actifs"
                count={activeEstimates.length}
                isOpen={showActive}
                onToggle={() => setShowActive((prev) => !prev)}
              >
                {activeEstimates.length === 0 ? (
                  <p>Aucun devis actif.</p>
                ) : (
                  <div style={{ display: 'grid', gap: 16 }}>
                    {activeEstimates.map((estimate) => (
                      <EstimateCard
                        key={estimate.id}
                        estimate={estimate}
                        organizationName={organizationMap.get(estimate.organizationId) ?? ''}
                        focusId={focusId}
                        orderedEstimateIds={orderedEstimateIds}
                        isCreateOrderPending={createOrder.isPending}
                        creatingEstimateId={creatingEstimateId}
                        duplicatingEstimateId={duplicatingEstimateId}
                        downloadingEstimateId={downloadingEstimateId}
                        expandedEstimateId={expandedEstimateId}
                        setExpandedEstimateId={setExpandedEstimateId}
                        handleCreateOrder={handleCreateOrder}
                        handleDuplicateEstimate={handleDuplicateEstimate}
                        handleDownloadPdf={handleDownloadPdf}
                        navigate={navigate}
                      />
                    ))}
                  </div>
                )}
              </Section>

              <Section
                title="Devis convertis en commande"
                count={convertedEstimates.length}
                isOpen={showConverted}
                onToggle={() => setShowConverted((prev) => !prev)}
                tone="muted"
              >
                {convertedEstimates.length === 0 ? (
                  <p>Aucun devis converti.</p>
                ) : (
                  <div style={{ display: 'grid', gap: 16 }}>
                    {convertedEstimates.map((estimate) => (
                      <EstimateCard
                        key={estimate.id}
                        estimate={estimate}
                        organizationName={organizationMap.get(estimate.organizationId) ?? ''}
                        focusId={focusId}
                        orderedEstimateIds={orderedEstimateIds}
                        isCreateOrderPending={createOrder.isPending}
                        creatingEstimateId={creatingEstimateId}
                        duplicatingEstimateId={duplicatingEstimateId}
                        downloadingEstimateId={downloadingEstimateId}
                        expandedEstimateId={expandedEstimateId}
                        setExpandedEstimateId={setExpandedEstimateId}
                        handleCreateOrder={handleCreateOrder}
                        handleDuplicateEstimate={handleDuplicateEstimate}
                        handleDownloadPdf={handleDownloadPdf}
                        navigate={navigate}
                      />
                    ))}
                  </div>
                )}
              </Section>

              <Section
                title="Devis refuses"
                count={closedEstimates.length}
                isOpen={showClosed}
                onToggle={() => setShowClosed((prev) => !prev)}
                tone="muted"
              >
                {closedEstimates.length === 0 ? (
                  <p>Aucun devis refuse.</p>
                ) : (
                  <div style={{ display: 'grid', gap: 16 }}>
                    {closedEstimates.map((estimate) => (
                      <EstimateCard
                        key={estimate.id}
                        estimate={estimate}
                        organizationName={organizationMap.get(estimate.organizationId) ?? ''}
                        focusId={focusId}
                        orderedEstimateIds={orderedEstimateIds}
                        isCreateOrderPending={createOrder.isPending}
                        creatingEstimateId={creatingEstimateId}
                        duplicatingEstimateId={duplicatingEstimateId}
                        downloadingEstimateId={downloadingEstimateId}
                        expandedEstimateId={expandedEstimateId}
                        setExpandedEstimateId={setExpandedEstimateId}
                        handleCreateOrder={handleCreateOrder}
                        handleDuplicateEstimate={handleDuplicateEstimate}
                        handleDownloadPdf={handleDownloadPdf}
                        navigate={navigate}
                      />
                    ))}
                  </div>
                )}
              </Section>
              {showArchived ? (
                <Section
                  title="Archives"
                  count={archivedEstimates.length}
                  isOpen={showArchivedSection}
                  onToggle={() => setShowArchivedSection((prev) => !prev)}
                  tone="muted"
                >
                  {archivedEstimates.length === 0 ? (
                    <p>Aucune archive.</p>
                  ) : (
                    <div style={{ display: 'grid', gap: 16 }}>
                      {archivedEstimates.map((estimate) => (
                        <EstimateCard
                          key={estimate.id}
                          estimate={estimate}
                          organizationName={organizationMap.get(estimate.organizationId) ?? ''}
                          focusId={focusId}
                          orderedEstimateIds={orderedEstimateIds}
                          isCreateOrderPending={createOrder.isPending}
                          creatingEstimateId={creatingEstimateId}
                          duplicatingEstimateId={duplicatingEstimateId}
                          downloadingEstimateId={downloadingEstimateId}
                          expandedEstimateId={expandedEstimateId}
                          setExpandedEstimateId={setExpandedEstimateId}
                          handleCreateOrder={handleCreateOrder}
                          handleDuplicateEstimate={handleDuplicateEstimate}
                          handleDownloadPdf={handleDownloadPdf}
                          navigate={navigate}
                        />
                      ))}
                    </div>
                  )}
                </Section>
              ) : null}
            </div>
          )}
        </>
      )}
    </section>
  );
}

const headerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 16,
  flexWrap: 'wrap',
};

const ctaButtonStyle: React.CSSProperties = {
  background: '#0ea5e9',
  color: '#fff',
  border: '1px solid #0ea5e9',
  padding: '10px 18px',
  fontWeight: 700,
  fontSize: 15,
  borderRadius: 10,
  boxShadow: '0 6px 14px rgba(14, 165, 233, 0.25)',
  cursor: 'pointer',
};

const estimateCardStyle: React.CSSProperties = {
  padding: 20,
  borderRadius: 12,
};

const estimateHeaderStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: 12,
  padding: '10px 12px',
  borderRadius: 10,
  border: '1px solid transparent',
  marginBottom: 10,
};

const historyPanelStyle: React.CSSProperties = {
  marginTop: 12,
  padding: 12,
  borderRadius: 10,
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
};

const historyCellStyle: React.CSSProperties = {
  padding: '8px 6px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
  fontSize: 12,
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

type EstimateCardProps = {
  estimate: Estimate;
  organizationName?: string;
  focusId: string;
  orderedEstimateIds: Set<string>;
  isCreateOrderPending: boolean;
  creatingEstimateId: string | null;
  duplicatingEstimateId: string | null;
  downloadingEstimateId: string | null;
  expandedEstimateId: string | null;
  setExpandedEstimateId: (value: string | null) => void;
  handleCreateOrder: (estimateId: string) => Promise<void>;
  handleDuplicateEstimate: (estimateId: string) => Promise<void>;
  handleDownloadPdf: (estimate: Estimate) => Promise<void>;
  navigate: ReturnType<typeof useNavigate>;
};

function EstimateCard({
  estimate,
  organizationName,
  focusId,
  orderedEstimateIds,
  isCreateOrderPending,
  creatingEstimateId,
  duplicatingEstimateId,
  downloadingEstimateId,
  expandedEstimateId,
  setExpandedEstimateId,
  handleCreateOrder,
  handleDuplicateEstimate,
  handleDownloadPdf,
  navigate,
}: EstimateCardProps) {
  const historyEntries = [...(estimate.history ?? [])].sort((a, b) => b.version - a.version);
  const isExpanded = expandedEstimateId === estimate.id;
  const hasOrder = orderedEstimateIds.has(estimate.id);
  const isCreating = isCreateOrderPending && creatingEstimateId === estimate.id;
  const isDuplicating = duplicatingEstimateId === estimate.id;
  const isDownloading = downloadingEstimateId === estimate.id;
  const cardVariant = getCardVariant(estimate.status, hasOrder);
  const isFocused = estimate.id === focusId;

  return (
    <article
      style={{
        ...estimateCardStyle,
        ...getStatusCardStyle(cardVariant),
        boxShadow: isFocused ? '0 0 0 3px rgba(14, 116, 144, 0.15)' : '0 1px 2px rgba(15, 23, 42, 0.08)',
      }}
    >
      <header style={{ ...estimateHeaderStyle, background: cardVariant.header, borderColor: cardVariant.border }}>
        <div>
          <strong>{estimate.reference}</strong>
          {organizationName ? (
            <p style={{ margin: '2px 0 0', color: '#64748b', fontSize: 12 }}>{organizationName}</p>
          ) : null}
          <p style={{ margin: 0 }}>{estimate.title}</p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 2, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: '#64748b' }}>Statut</span>
            <span style={getStatusBadgeStyle(estimate.status)}>
              {getStatusLabel(estimate.status)}
            </span>
            {hasOrder ? <span style={orderBadgeStyle}>Commande creee</span> : null}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{estimate.totalHT.toFixed(2)} EUR HT</p>
          <small>v{estimate.version}</small>
        </div>
      </header>
      {hasOrder ? (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <button
              type="button"
              onClick={() => handleDuplicateEstimate(estimate.id)}
              disabled={isDuplicating}
            >
              {isDuplicating ? 'Duplication...' : 'Dupliquer devis'}
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf(estimate)}
              disabled={isDownloading}
            >
              {isDownloading ? 'Export...' : 'Exporter PDF'}
            </button>
            <button
              type="button"
              onClick={() => setExpandedEstimateId(isExpanded ? null : estimate.id)}
            >
              {isExpanded ? 'Masquer versions' : 'Voir versions'}
            </button>
          </div>
        </>
      ) : (
        <>
          <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            {estimate.lines.map((line) => (
              <li key={line.id}>
                {line.label} - {line.quantity} {line.unit} x {line.unitPrice.toFixed(2)} EUR ={' '}
                {line.total.toFixed(2)} EUR
              </li>
            ))}
          </ul>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <button
              type="button"
              onClick={() => handleCreateOrder(estimate.id)}
              disabled={hasOrder || isCreating}
            >
              {isCreating ? 'Conversion...' : 'Convertir en commande'}
            </button>
            <button
              type="button"
              onClick={() => navigate(`/estimates/${estimate.id}/edit`)}
              disabled={hasOrder}
            >
              {hasOrder ? 'Modifier (verrouille)' : 'Modifier'}
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf(estimate)}
              disabled={isDownloading}
            >
              {isDownloading ? 'Export...' : 'Exporter PDF'}
            </button>
            <button
              type="button"
              onClick={() => handleDuplicateEstimate(estimate.id)}
              disabled={isDuplicating}
            >
              {isDuplicating ? 'Duplication...' : 'Dupliquer devis'}
            </button>
            <button
              type="button"
              onClick={() => setExpandedEstimateId(isExpanded ? null : estimate.id)}
            >
              {isExpanded ? 'Masquer versions' : 'Voir versions'}
            </button>
          </div>
        </>
      )}
      {isExpanded ? (
        <div style={historyPanelStyle}>
          <h4>Historique des versions</h4>
          {historyEntries.length === 0 ? (
            <p>Aucune version.</p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={historyCellStyle}>Version</th>
                  <th style={historyCellStyle}>Lignes</th>
                  <th style={historyCellStyle}>Total HT</th>
                  <th style={historyCellStyle}>Total TTC</th>
                  <th style={historyCellStyle}>Cree le</th>
                </tr>
              </thead>
              <tbody>
                {historyEntries.map((entry) => {
                  const totals = getSnapshotTotals(entry.snapshot);
                  const lineCount = getSnapshotLineCount(entry.snapshot);
                  const isCurrent = entry.version === estimate.version;
                  return (
                    <tr key={entry.id}>
                      <td style={historyCellStyle}>
                        v{entry.version}
                        {isCurrent ? ' (courant)' : ''}
                      </td>
                      <td style={historyCellStyle}>{lineCount ?? '-'}</td>
                      <td style={historyCellStyle}>
                        {totals ? `${totals.ht.toFixed(2)} EUR` : '-'}
                      </td>
                      <td style={historyCellStyle}>
                        {totals ? `${totals.ttc.toFixed(2)} EUR` : '-'}
                      </td>
                      <td style={historyCellStyle}>{formatDate(entry.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : null}
    </article>
  );
}
