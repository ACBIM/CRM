import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { AuthUser, Order } from '@/lib/types';
import { useAuth } from '@/modules/auth/AuthProvider';
import { useOrganizations } from '@/modules/crm/useOrganizations';

const INVOICE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Brouillon',
  TO_SEND: 'A envoyer',
  SENT: 'Envoyee',
  PAID: 'Payee',
  REMIND: 'Relance',
};

const getInvoiceStatusLabel = (value: string) => INVOICE_STATUS_LABELS[value] ?? value;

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

const parseNumber = (value: string) => {
  if (!value.trim()) {
    return null;
  }
  const normalized = value.replace(',', '.');
  const result = Number(normalized);
  return Number.isFinite(result) ? result : null;
};

const readSectionState = (key: string, fallback: boolean) => {
  if (typeof window === 'undefined') {
    return fallback;
  }
  const stored = window.localStorage.getItem(key);
  if (stored === null) {
    return fallback;
  }
  return stored === 'true';
};

const writeSectionState = (key: string, value: boolean) => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(key, value ? 'true' : 'false');
};

const roundCurrency = (value: number) => Math.round(value * 100) / 100;
const roundPercent = (value: number) => Math.round(value * 100) / 100;

type OrderCardProps = {
  order: Order;
  organizationName?: string;
  objectTitle?: string;
  assignees: AuthUser[];
  isAdmin: boolean;
  onCreateInvoice: (orderId: string) => Promise<void>;
  onCreateSituation: (payload: {
    orderId: string;
    mode: 'LINES' | 'GLOBAL';
    lineIds?: string[];
    percent?: number;
    linePercents?: Record<string, number>;
  }) => Promise<void>;
  onCreateSolde: (orderId: string) => Promise<void>;
  onDeleteOrder: (orderId: string) => Promise<void>;
  isCreatingInvoice: boolean;
  isCreatingSituation: boolean;
  isDeletingOrder: boolean;
  isFocused: boolean;
};

type LineSituationSummary = {
  entries: { label: string; percent: number }[];
  billedAmount: number;
  billedPercent: number;
  residualAmount: number;
  residualPercent: number;
  fullyBilled: boolean;
};

function OrderCard({
  order,
  organizationName,
  objectTitle,
  assignees,
  isAdmin,
  onCreateInvoice,
  onCreateSituation,
  onCreateSolde,
  onDeleteOrder,
  isCreatingInvoice,
  isCreatingSituation,
  isDeletingOrder,
  isFocused,
}: OrderCardProps) {
  const isSituation = order.billingMode === 'SITUATION';
  const hasInvoice = order.hasInvoice;
  const hasFinalInvoice = order.hasFinalInvoice;
  const queryClient = useQueryClient();
  const [isExpanded, setIsExpanded] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const [lineAssignments, setLineAssignments] = useState<Record<string, string>>({});
  const [assignmentErrors, setAssignmentErrors] = useState<Record<string, string>>({});
  const [assigningLineIds, setAssigningLineIds] = useState<Record<string, boolean>>({});
  const [subcontractValue, setSubcontractValue] = useState(
    order.subcontractAmount !== undefined ? order.subcontractAmount.toFixed(2) : '',
  );
  const [subcontractError, setSubcontractError] = useState<string | null>(null);
  const [isSavingSubcontract, setIsSavingSubcontract] = useState(false);
  const [showSituationForm, setShowSituationForm] = useState(false);
  const [situationMode, setSituationMode] = useState<'LINES' | 'GLOBAL'>('LINES');
  const [situationPercent, setSituationPercent] = useState('');
  const [selectedLineIds, setSelectedLineIds] = useState<Record<string, boolean>>({});
  const [situationLinePercents, setSituationLinePercents] = useState<Record<string, string>>({});
  const [situationError, setSituationError] = useState<string | null>(null);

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

  const formatSituationLabel = (invoice: { kind: string; situationIndex?: number | null }) => {
    if (invoice.kind === 'SOLDE') {
      return 'Solde';
    }
    if (invoice.situationIndex) {
      return `S${invoice.situationIndex}`;
    }
    return 'Situation';
  };

    const lineSituationMap = useMemo(() => {
      if (!details) {
        return new Map<string, LineSituationSummary>();
      }
      const billableLines = details.lines.filter((line) => !line.hidePrice);
      const totalsByLine = new Map(billableLines.map((line) => [line.id, line.total]));
      const map = new Map<string, LineSituationSummary>();
      billableLines.forEach((line) => {
        map.set(line.id, {
          entries: [],
          billedAmount: 0,
          billedPercent: 0,
          residualAmount: line.total,
          residualPercent: 100,
        fullyBilled: false,
      });
    });

    const sortedInvoices = [...(details.invoices ?? [])]
      .filter((invoice) => invoice.kind !== 'STANDARD')
      .sort((a, b) => {
        if (a.kind === 'SOLDE' && b.kind !== 'SOLDE') {
          return 1;
        }
        if (a.kind !== 'SOLDE' && b.kind === 'SOLDE') {
          return -1;
        }
        const indexA = a.situationIndex ?? 0;
        const indexB = b.situationIndex ?? 0;
        return indexA - indexB;
      });

    sortedInvoices.forEach((invoice) => {
      const payloadLines = invoice.situationPayload?.lines ?? [];
      if (!Array.isArray(payloadLines) || payloadLines.length === 0) {
        return;
      }
      const label = formatSituationLabel(invoice);
      payloadLines.forEach((payloadLine) => {
        const lineId = payloadLine?.lineId;
        if (typeof lineId !== 'string') {
          return;
        }
        const summary = map.get(lineId);
        if (!summary) {
          return;
        }
        const deltaAmount =
          typeof payloadLine.deltaAmount === 'number' && Number.isFinite(payloadLine.deltaAmount)
            ? payloadLine.deltaAmount
            : 0;
        const deltaPercent =
          typeof payloadLine.deltaPercent === 'number' && Number.isFinite(payloadLine.deltaPercent)
            ? payloadLine.deltaPercent
            : 0;
        if (deltaAmount <= 0 && deltaPercent <= 0) {
          return;
        }
        summary.entries.push({ label, percent: deltaPercent });
        summary.billedAmount = roundCurrency(summary.billedAmount + deltaAmount);
      });
    });

    map.forEach((summary, lineId) => {
      const total = totalsByLine.get(lineId) ?? 0;
      const billedAmount = roundCurrency(summary.billedAmount);
      const residualAmount = roundCurrency(Math.max(total - billedAmount, 0));
      const billedPercent = total > 0 ? roundPercent((billedAmount / total) * 100) : 0;
      const residualPercent = total > 0 ? roundPercent((residualAmount / total) * 100) : 0;
      summary.billedAmount = billedAmount;
      summary.billedPercent = Math.min(100, billedPercent);
      summary.residualAmount = residualAmount;
      summary.residualPercent = Math.max(0, Math.min(100, residualPercent));
      summary.fullyBilled = summary.residualAmount <= 0.01 || summary.residualPercent <= 0.01;
    });

      return map;
    }, [details]);

  useEffect(() => {
    if (!details) {
      return;
    }
    setSelectedLineIds((prev) => {
      const next: Record<string, boolean> = { ...prev };
      let changed = false;
      details.lines.forEach((line) => {
        const summary = lineSituationMap.get(line.id);
        if (summary?.fullyBilled && next[line.id]) {
          next[line.id] = false;
          changed = true;
        }
        if (next[line.id] === undefined) {
          next[line.id] = false;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [details, lineSituationMap]);

  useEffect(() => {
    setSubcontractValue(
      order.subcontractAmount !== undefined ? order.subcontractAmount.toFixed(2) : '',
    );
  }, [order.subcontractAmount]);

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

  const handleSaveSubcontract = async () => {
    const parsed = subcontractValue.trim() ? parseNumber(subcontractValue) : 0;
    if (parsed === null || parsed < 0) {
      setSubcontractError('Montant de sous-traitance invalide.');
      return;
    }
    setSubcontractError(null);
    setIsSavingSubcontract(true);
    try {
      await ApiClient.updateOrder(order.id, { subcontractAmount: parsed });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['order-details', order.id] });
      setSubcontractValue(parsed.toFixed(2));
    } catch (error) {
      setSubcontractError(getErrorMessage(error, 'Sauvegarde impossible.'));
    } finally {
      setIsSavingSubcontract(false);
    }
  };

  const handleCreateSituation = async () => {
    setSituationError(null);
    const selectedIds = Object.entries(selectedLineIds)
      .filter(([, selected]) => selected)
      .map(([lineId]) => lineId);
    const selectableIds = selectedIds.filter(
      (lineId) => !(lineSituationMap.get(lineId)?.fullyBilled ?? false),
    );

    if (situationMode === 'LINES' && selectedIds.length === 0) {
      setSituationError('Selectionnez au moins une ligne.');
      return;
    }
    if (situationMode === 'LINES' && selectedIds.length > 0 && selectableIds.length === 0) {
      setSituationError('Lignes deja facturees.');
      return;
    }
    const percentValue = situationPercent.trim() ? parseNumber(situationPercent) : null;
    const percent = percentValue === null ? undefined : percentValue;
    if (situationMode === 'GLOBAL' && (percent === undefined || percent <= 0 || percent > 100)) {
      setSituationError('Pourcentage invalide.');
      return;
    }

    const linePercents: Record<string, number> = {};
    if (situationMode === 'LINES') {
      const invalidLines: string[] = [];
      const missingLines: string[] = [];
      const lowLines: string[] = [];

      selectableIds.forEach((lineId) => {
        const rawPercent = situationLinePercents[lineId];
        const parsed = rawPercent !== undefined && rawPercent.trim() ? parseNumber(rawPercent) : null;
        if (parsed === null) {
          missingLines.push(lineId);
          return;
        }
        if (parsed <= 0 || parsed > 100) {
          invalidLines.push(lineId);
          return;
        }
        const billedPercent = lineSituationMap.get(lineId)?.billedPercent ?? 0;
        if (parsed <= billedPercent) {
          lowLines.push(lineId);
          return;
        }
        linePercents[lineId] = parsed;
      });

      if (missingLines.length) {
        setSituationError('Pourcentage requis pour chaque ligne selectionnee.');
        return;
      }
      if (invalidLines.length) {
        setSituationError('Pourcentage invalide.');
        return;
      }
      if (lowLines.length) {
        setSituationError('Pourcentage inferieur au deja facture.');
        return;
      }
    }

    const confirmed = window.confirm('Creer une facture de situation ?');
    if (!confirmed) {
      return;
    }

    try {
      await onCreateSituation({
        orderId: order.id,
        mode: situationMode,
        lineIds: situationMode === 'LINES' ? selectableIds : undefined,
        percent: situationMode === 'GLOBAL' ? percent : undefined,
        linePercents: situationMode === 'LINES' ? linePercents : undefined,
      });
      setShowSituationForm(false);
      setSituationPercent('');
      setSituationError(null);
      setSelectedLineIds({});
      setSituationLinePercents({});
    } catch (error) {
      setSituationError(getErrorMessage(error, 'Creation impossible.'));
    }
  };

  const handleCreateSolde = async () => {
    const confirmed = window.confirm('Creer la facture de solde ?');
    if (!confirmed) {
      return;
    }
    setSituationError(null);
    try {
      await onCreateSolde(order.id);
      setShowSituationForm(false);
      setSituationPercent('');
    } catch (error) {
      setSituationError(getErrorMessage(error, 'Creation impossible.'));
    }
  };

  const statusLabel = isSituation
    ? hasFinalInvoice
      ? 'Solde facture'
      : 'Situation en cours'
    : hasFinalInvoice
      ? 'Facturee'
      : 'Commande active';
  const isAssignmentLocked = hasFinalInvoice || Boolean(order.archivedAt);
  const isSubcontractLocked = Boolean(order.archivedAt);
  const canEditSubcontract = isAdmin && !isSubcontractLocked;
  const canCreateSituation = !hasFinalInvoice && !order.archivedAt;
  const shouldShowSituationForm = showSituationForm || isSituation;
  const cardTone = isSituation
    ? 'situation'
    : hasFinalInvoice
      ? 'invoice'
      : 'default';
  const toneColors: Record<string, { background: string; border: string; badge: string; badgeText: string }> = {
    invoice: { background: '#ecfdf5', border: '#16a34a', badge: '#bbf7d0', badgeText: '#166534' },
    situation: { background: '#f0f9ff', border: '#38bdf8', badge: '#bae6fd', badgeText: '#075985' },
    default: { background: '#ffffff', border: '#94a3b8', badge: '#e2e8f0', badgeText: '#475569' },
  };
  const tone = toneColors[cardTone];
  const situationInvoices = (details?.invoices ?? [])
    .filter((invoice) => invoice.kind !== 'STANDARD')
    .sort((a, b) => {
      if (a.kind === 'SOLDE' && b.kind !== 'SOLDE') {
        return 1;
      }
      if (a.kind !== 'SOLDE' && b.kind === 'SOLDE') {
        return -1;
      }
      const indexA = a.situationIndex ?? 0;
      const indexB = b.situationIndex ?? 0;
      return indexA - indexB;
    });
  const showSituationColumn = isSituation;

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
          {objectTitle ? <p style={{ margin: 0 }}>{objectTitle}</p> : null}
          <div style={{ marginTop: 4, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
            {isSituation ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '2px 8px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  background: '#e0f2fe',
                  color: '#0f766e',
                }}
              >
                Situation {order.situationCount > 0 ? `S${order.situationCount}` : ''}
              </span>
            ) : null}
          </div>
        </div>
        <span style={{ fontWeight: 600 }}>{order.totalHT.toFixed(2)} EUR HT</span>
      </header>
      <div style={actionsRowStyle}>
        <div style={actionsGroupStyle}>
          <button type="button" onClick={() => setIsExpanded((prev) => !prev)}>
            {isExpanded ? 'Masquer le detail' : 'Voir le detail'}
          </button>
          <button
            type="button"
            onClick={() => onDeleteOrder(order.id)}
            disabled={hasInvoice || isDeletingOrder}
          >
            {isDeletingOrder ? 'Suppression...' : 'Supprimer'}
          </button>
        </div>
        <div style={actionsRightStyle}>
          {canCreateSituation ? (
            <button
              type="button"
              onClick={() => {
                setShowSituationForm(true);
                setIsExpanded(true);
              }}
              disabled={isCreatingSituation}
              style={primaryActionStyle}
            >
              Creer situation
            </button>
          ) : null}
          {!isSituation && !hasFinalInvoice && !order.archivedAt ? (
            <button
              type="button"
              onClick={() => onCreateInvoice(order.id)}
              disabled={isCreatingInvoice}
              style={primaryActionStyle}
            >
              Creer facture
            </button>
          ) : null}
        </div>
      </div>

      {isExpanded ? (
        <div style={{ marginTop: 12, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
          <h4 style={{ margin: '0 0 8px' }}>Details de la commande</h4>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
            <label style={{ display: 'grid', gap: 6, minWidth: 200 }}>
              Sous-traitance (EUR)
              <input
                type="number"
                min="0"
                step="0.01"
                value={subcontractValue}
                onChange={(event) => {
                  setSubcontractValue(event.target.value);
                  setSubcontractError(null);
                }}
                disabled={!canEditSubcontract}
              />
            </label>
            <button
              type="button"
              onClick={handleSaveSubcontract}
              disabled={!canEditSubcontract || isSavingSubcontract}
            >
              {isSavingSubcontract ? 'Enregistrement...' : 'Enregistrer'}
            </button>
            {!isAdmin ? <span style={{ color: '#64748b' }}>Reserve aux admins.</span> : null}
            {isSubcontractLocked ? (
              <span style={{ color: '#64748b' }}>Commande archivee.</span>
            ) : null}
          </div>
          {subcontractError ? (
            <p style={{ margin: '0 0 12px', color: '#b91c1c' }}>{subcontractError}</p>
          ) : null}
          {isDetailsLoading ? (
            <p>Chargement du detail...</p>
          ) : details ? (
            <>
              {isSituation ? (
                <div style={{ marginBottom: 12 }}>
                  <h4 style={{ margin: '0 0 8px' }}>Situations liees</h4>
                  {situationInvoices.length ? (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {situationInvoices.map((invoice) => (
                        <span
                          key={invoice.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '4px 10px',
                            borderRadius: 999,
                            background: '#e2e8f0',
                            color: '#1f2937',
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          {formatSituationLabel(invoice)}: {getInvoiceStatusLabel(invoice.status)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p style={{ margin: 0, color: '#64748b' }}>Aucune situation facturee.</p>
                  )}
                </div>
              ) : null}
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={detailCell}>Article</th>
                    <th style={detailCell}>Quantite</th>
                    <th style={detailCell}>PU</th>
                    <th style={detailCell}>Total</th>
                    <th style={detailCell}>Attribue a</th>
                    <th style={detailCell}>Attribution</th>
                    {showSituationColumn ? <th style={detailCell}>Situation</th> : null}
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
                    const situationSummary = lineSituationMap.get(line.id);
                    const situationEntries = situationSummary?.entries ?? [];
                    return (
                      <tr key={line.id}>
                        <td style={detailCell}>{line.label}</td>
                        <td style={detailCell}>
                          {line.quantity} {line.unit}
                        </td>
                          <td style={detailCell}>{line.hidePrice ? '' : `${line.unitPrice.toFixed(2)} EUR`}</td>
                          <td style={detailCell}>{line.hidePrice ? '' : `${line.total.toFixed(2)} EUR`}</td>
                        <td style={detailCell}>
                          {currentAssignee
                            ? `${currentAssignee.firstName} ${currentAssignee.lastName}`
                            : 'Non assigne'}
                        </td>
                        <td style={detailCell}>
                          {isAdmin ? (
                            isAssignmentLocked ? (
                              <span style={{ color: '#64748b' }}>
                                {hasFinalInvoice
                                  ? isSituation
                                    ? 'Attribution verrouillee (commande soldee).'
                                    : 'Attribution verrouillee (commande facturee).'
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
                        {showSituationColumn ? (
                          <td style={detailCell}>
                              {line.hidePrice ? (
                                <span style={{ color: '#64748b' }}>Sans prix</span>
                              ) : situationEntries.length ? (
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                  {situationEntries.map((entry, index) => (
                                    <span
                                      key={`${entry.label}-${index}`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      padding: '2px 6px',
                                      borderRadius: 999,
                                      background: '#e2e8f0',
                                      color: '#1f2937',
                                      fontSize: 11,
                                      fontWeight: 600,
                                    }}
                                  >
                                    {entry.label} {entry.percent.toFixed(2)}%
                                  </span>
                                ))}
                              </div>
                              ) : (
                                <span style={{ color: '#64748b' }}>Non facture</span>
                              )}
                            {situationSummary ? (
                              <div style={{ marginTop: 4, color: '#64748b', fontSize: 12 }}>
                                Restant: {situationSummary.residualPercent.toFixed(2)}% (
                                {situationSummary.residualAmount.toFixed(2)} EUR)
                              </div>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {shouldShowSituationForm ? (
                <div style={{ marginTop: 16, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
                  <h4 style={{ margin: '0 0 8px' }}>Facturation de situation</h4>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <label style={{ display: 'grid', gap: 6, minWidth: 200 }}>
                      Mode
                      <select
                        value={situationMode}
                        onChange={(event) => {
                          setSituationMode(event.target.value as 'LINES' | 'GLOBAL');
                          setSituationError(null);
                        }}
                        disabled={!canCreateSituation}
                      >
                        <option value="LINES">Par lignes</option>
                        <option value="GLOBAL">Pourcentage global</option>
                      </select>
                    </label>
                    <label style={{ display: 'grid', gap: 6, minWidth: 200 }}>
                      Pourcentage cumule (HT)
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        placeholder={situationMode === 'LINES' ? '100' : '0'}
                        value={situationPercent}
                        onChange={(event) => {
                          setSituationPercent(event.target.value);
                          setSituationError(null);
                        }}
                        disabled={!canCreateSituation || situationMode !== 'GLOBAL'}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleCreateSituation}
                      disabled={!canCreateSituation || isCreatingSituation}
                    >
                      {isCreatingSituation ? 'Creation...' : 'Creer situation'}
                    </button>
                    {isSituation ? (
                      <button
                        type="button"
                        onClick={handleCreateSolde}
                        disabled={!canCreateSituation || isCreatingSituation}
                      >
                        {isCreatingSituation ? 'Solde...' : 'Facturer solde'}
                      </button>
                    ) : null}
                  </div>
                  {situationMode === 'LINES' ? (
                    <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
                      {details.lines.filter((line) => !line.hidePrice).map((line) => {
                        const summary = lineSituationMap.get(line.id);
                        const isFullyBilled = summary?.fullyBilled ?? false;
                        const billedPercent = summary?.billedPercent ?? 0;
                        const linePercentValue = situationLinePercents[line.id] ?? '';
                        return (
                          <label
                            key={line.id}
                            style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(selectedLineIds[line.id])}
                              onChange={(event) => {
                                const isSelected = event.target.checked;
                                setSelectedLineIds((prev) => ({
                                  ...prev,
                                  [line.id]: isSelected,
                                }));
                                setSituationError(null);
                              }}
                              disabled={!canCreateSituation || isFullyBilled}
                            />
                            <span style={{ fontWeight: 600 }}>{line.label}</span>
                              <span style={{ color: '#64748b', fontSize: 12 }}>
                                {line.total.toFixed(2)} EUR
                              </span>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                fontSize: 12,
                                color: '#475569',
                              }}
                            >
                              Cumul %
                              <input
                                type="number"
                                min={billedPercent.toFixed(2)}
                                max="100"
                                step="0.01"
                                value={linePercentValue}
                                onChange={(event) => {
                                  const nextValue = event.target.value;
                                  setSituationLinePercents((prev) => ({
                                    ...prev,
                                    [line.id]: nextValue,
                                  }));
                                  setSituationError(null);
                                }}
                                disabled={
                                  !canCreateSituation || isFullyBilled || !selectedLineIds[line.id]
                                }
                                style={{ width: 90 }}
                              />
                            </span>
                            {summary ? (
                              <span style={{ color: '#64748b', fontSize: 12 }}>
                                Restant: {summary.residualPercent.toFixed(2)}% (
                                {summary.residualAmount.toFixed(2)} EUR)
                              </span>
                            ) : null}
                            {isFullyBilled ? (
                              <span style={{ color: '#9f1239', fontSize: 12, fontWeight: 600 }}>
                                Deja facture
                              </span>
                            ) : null}
                          </label>
                        );
                      })}
                    </div>
                  ) : null}
                  {situationError ? (
                    <p style={{ margin: '8px 0 0', color: '#b91c1c' }}>{situationError}</p>
                  ) : null}
                  {!canCreateSituation ? (
                    <p style={{ margin: '8px 0 0', color: '#64748b' }}>
                      Commande soldee ou archivee.
                    </p>
                  ) : null}
                </div>
              ) : null}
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
  const [creatingInvoiceId, setCreatingInvoiceId] = useState<string | null>(null);
  const [creatingSituationId, setCreatingSituationId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get('focus') ?? '';
  const showArchivedDefault = searchParams.get('archives') === '1';
  const [showArchived, setShowArchived] = useState(showArchivedDefault);
  const [searchText, setSearchText] = useState('');
  const [filterOrganizationId, setFilterOrganizationId] = useState('');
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
    mutationFn: (payload: {
      orderId: string;
      situationMode?: 'LINES' | 'GLOBAL';
      situationLineIds?: string[];
      situationPercent?: number;
      situationLinePercents?: Record<string, number>;
    }) => ApiClient.createInvoice(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
  const deleteOrder = useMutation({
    mutationFn: (orderId: string) => ApiClient.deleteOrder(orderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['estimates'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  const handleCreateInvoice = async (orderId: string) => {
    setErrorMessage(null);
    setCreatingInvoiceId(orderId);
    try {
      await createInvoice.mutateAsync({ orderId });
    } catch (error) {
      const message = getErrorMessage(error, 'Creation de facture impossible.');
      setErrorMessage(message);
    } finally {
      setCreatingInvoiceId(null);
    }
  };

  const handleCreateSituation = async (payload: {
    orderId: string;
    mode: 'LINES' | 'GLOBAL';
    lineIds?: string[];
    percent?: number;
    linePercents?: Record<string, number>;
  }) => {
    setErrorMessage(null);
    setCreatingSituationId(payload.orderId);
    try {
      await createInvoice.mutateAsync({
        orderId: payload.orderId,
        situationMode: payload.mode,
        situationLineIds: payload.lineIds,
        situationPercent: payload.percent,
        situationLinePercents: payload.linePercents,
      });
    } catch (error) {
      const message = getErrorMessage(error, 'Creation de facture de situation impossible.');
      setErrorMessage(message);
      throw error;
    } finally {
      setCreatingSituationId(null);
    }
  };

  const handleCreateSolde = async (orderId: string) => {
    setErrorMessage(null);
    setCreatingSituationId(orderId);
    try {
      await createInvoice.mutateAsync({
        orderId,
        situationMode: 'GLOBAL',
        situationPercent: 100,
      });
    } catch (error) {
      const message = getErrorMessage(error, 'Creation du solde impossible.');
      setErrorMessage(message);
      throw error;
    } finally {
      setCreatingSituationId(null);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    const confirmed = window.confirm('Supprimer cette commande ? Le devis repassera en brouillon.');
    if (!confirmed) {
      return;
    }
    setErrorMessage(null);
    setDeletingOrderId(orderId);
    try {
      await deleteOrder.mutateAsync(orderId);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Suppression impossible.'));
    } finally {
      setDeletingOrderId(null);
    }
  };

  const estimateOrganizationMap = useMemo(
    () => new Map(estimates.map((estimate) => [estimate.id, estimate.organizationId])),
    [estimates],
  );
  const estimateTitleMap = useMemo(
    () => new Map(estimates.map((estimate) => [estimate.id, estimate.title])),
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
      const estimateId = order.estimateId;
      const organizationId = estimateOrganizationMap.get(order.estimateId) ?? '';
      if (filterOrganizationId && organizationId !== filterOrganizationId) {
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
        const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
        const haystack = `${order.reference} ${organizationName} ${order.totalHT.toFixed(
          2,
        )} ${objectTitle}`.toLowerCase();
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
    estimateTitleMap,
    organizationMap,
    orders,
    filterEndDate,
    filterOrganizationId,
    filterStartDate,
    showArchived,
    searchText,
    sortBy,
  ]);

  const situationOrders = useMemo(
    () =>
      filteredOrders.filter(
        (order) => !order.archivedAt && order.billingMode === 'SITUATION',
      ),
    [filteredOrders],
  );
  const activeOrders = useMemo(
    () =>
      filteredOrders.filter(
        (order) =>
          !order.archivedAt &&
          order.billingMode !== 'SITUATION' &&
          !order.hasFinalInvoice,
      ),
    [filteredOrders],
  );
  const invoicedOrders = useMemo(
    () =>
      filteredOrders.filter(
        (order) =>
          !order.archivedAt &&
          order.billingMode !== 'SITUATION' &&
          order.hasFinalInvoice,
      ),
    [filteredOrders],
  );
  const archivedOrders = useMemo(
    () => filteredOrders.filter((order) => Boolean(order.archivedAt)),
    [filteredOrders],
  );
  const [showActive, setShowActive] = useState(() => readSectionState('orders.showActive', false));
  const [showSituation, setShowSituation] = useState(() => readSectionState('orders.showSituation', false));
  const [showInvoiced, setShowInvoiced] = useState(() => readSectionState('orders.showInvoiced', false));
  const [showArchivedSection, setShowArchivedSection] = useState(() =>
    readSectionState('orders.showArchived', false),
  );

  useEffect(() => {
    if (!focusId) {
      return;
    }
    if (activeOrders.some((order) => order.id === focusId)) {
      setShowActive(true);
      writeSectionState('orders.showActive', true);
    }
    if (situationOrders.some((order) => order.id === focusId)) {
      setShowSituation(true);
      writeSectionState('orders.showSituation', true);
    }
    if (invoicedOrders.some((order) => order.id === focusId)) {
      setShowInvoiced(true);
      writeSectionState('orders.showInvoiced', true);
    }
    if (archivedOrders.some((order) => order.id === focusId)) {
      setShowArchivedSection(true);
      writeSectionState('orders.showArchived', true);
    }
  }, [focusId, activeOrders, situationOrders, invoicedOrders, archivedOrders]);

  const handleResetFilters = () => {
    setSearchText('');
    setFilterOrganizationId('');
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
              placeholder="Reference, montant, organisation"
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
            onToggle={() =>
              setShowActive((prev) => {
                const next = !prev;
                writeSectionState('orders.showActive', next);
                return next;
              })
            }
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
                    objectTitle={estimateTitleMap.get(order.estimateId) ?? ''}
                    assignees={assignees}
                    isAdmin={isAdmin}
                    onCreateInvoice={handleCreateInvoice}
                    onCreateSituation={handleCreateSituation}
                    onCreateSolde={handleCreateSolde}
                    onDeleteOrder={handleDeleteOrder}
                    isCreatingInvoice={createInvoice.isPending && creatingInvoiceId === order.id}
                    isCreatingSituation={createInvoice.isPending && creatingSituationId === order.id}
                    isDeletingOrder={deletingOrderId === order.id}
                    isFocused={order.id === focusId}
                  />
                ))}
              </div>
            )}
          </Section>

          <Section
            title="Commandes avec situation"
            count={situationOrders.length}
            isOpen={showSituation}
            onToggle={() =>
              setShowSituation((prev) => {
                const next = !prev;
                writeSectionState('orders.showSituation', next);
                return next;
              })
            }
          >
            {situationOrders.length === 0 ? (
              <p>Aucune commande en situation.</p>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {situationOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    organizationName={
                      organizationMap.get(estimateOrganizationMap.get(order.estimateId) ?? '') ?? ''
                    }
                    objectTitle={estimateTitleMap.get(order.estimateId) ?? ''}
                    assignees={assignees}
                    isAdmin={isAdmin}
                    onCreateInvoice={handleCreateInvoice}
                    onCreateSituation={handleCreateSituation}
                    onCreateSolde={handleCreateSolde}
                    onDeleteOrder={handleDeleteOrder}
                    isCreatingInvoice={createInvoice.isPending && creatingInvoiceId === order.id}
                    isCreatingSituation={createInvoice.isPending && creatingSituationId === order.id}
                    isDeletingOrder={deletingOrderId === order.id}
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
            onToggle={() =>
              setShowInvoiced((prev) => {
                const next = !prev;
                writeSectionState('orders.showInvoiced', next);
                return next;
              })
            }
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
                    objectTitle={estimateTitleMap.get(order.estimateId) ?? ''}
                    assignees={assignees}
                    isAdmin={isAdmin}
                    onCreateInvoice={handleCreateInvoice}
                    onCreateSituation={handleCreateSituation}
                    onCreateSolde={handleCreateSolde}
                    onDeleteOrder={handleDeleteOrder}
                    isCreatingInvoice={createInvoice.isPending && creatingInvoiceId === order.id}
                    isCreatingSituation={createInvoice.isPending && creatingSituationId === order.id}
                    isDeletingOrder={deletingOrderId === order.id}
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
              onToggle={() =>
                setShowArchivedSection((prev) => {
                  const next = !prev;
                  writeSectionState('orders.showArchived', next);
                  return next;
                })
              }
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
                      objectTitle={estimateTitleMap.get(order.estimateId) ?? ''}
                      assignees={assignees}
                      isAdmin={isAdmin}
                      onCreateInvoice={handleCreateInvoice}
                      onCreateSituation={handleCreateSituation}
                      onCreateSolde={handleCreateSolde}
                      onDeleteOrder={handleDeleteOrder}
                      isCreatingInvoice={createInvoice.isPending && creatingInvoiceId === order.id}
                      isCreatingSituation={createInvoice.isPending && creatingSituationId === order.id}
                      isDeletingOrder={deletingOrderId === order.id}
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

const primaryActionStyle: CSSProperties = {
  background: '#0ea5e9',
  color: '#fff',
  border: '1px solid #0ea5e9',
  padding: '6px 12px',
  fontWeight: 700,
  fontSize: 13,
  borderRadius: 10,
  boxShadow: '0 4px 10px rgba(14, 165, 233, 0.2)',
  cursor: 'pointer',
};

const actionsRowStyle: CSSProperties = {
  display: 'flex',
  gap: 12,
  flexWrap: 'wrap',
  marginTop: 8,
  alignItems: 'center',
};

const actionsGroupStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  alignItems: 'center',
};

const actionsRightStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  alignItems: 'center',
  marginLeft: 'auto',
};
