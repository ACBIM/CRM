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

const ACTIVE_INVOICE_STATUSES = new Set(['DRAFT', 'TO_SEND', 'SENT']);
const DEFAULT_DUE_DAYS = 30;

const formatHours = (minutes?: number | null) => {
  if (minutes === undefined || minutes === null) {
    return '-';
  }
  const hours = minutes / 60;
  return hours.toFixed(2).replace(/\.00$/, '');
};

const formatDateInput = (value?: string | null) => {
  if (!value) {
    return '';
  }
  return value.slice(0, 10);
};

const parseDateInput = (value: string) => {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const addDaysToDateInput = (value: string, days: number) => {
  const date = parseDateInput(value);
  if (!date) {
    return '';
  }
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return formatDateInput(next.toISOString());
};

const formatDateDisplay = (value?: string | null) => {
  if (!value) {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return date.toLocaleDateString('fr-FR');
};

const getDueOffsetDays = (issueDate?: string | null, dueDate?: string | null) => {
  if (issueDate && dueDate) {
    const issue = new Date(issueDate);
    const due = new Date(dueDate);
    if (!Number.isNaN(issue.getTime()) && !Number.isNaN(due.getTime())) {
      const diff = Math.round((due.getTime() - issue.getTime()) / (24 * 60 * 60 * 1000));
      if (diff > 0) {
        return diff;
      }
    }
  }
  return DEFAULT_DUE_DAYS;
};

const buildGroupMap = (invoices: Invoice[]) => {
  const map = new Map<string, number>();
  let groupIndex = 0;
  invoices.forEach((invoice) => {
    if (!map.has(invoice.orderId)) {
      map.set(invoice.orderId, groupIndex);
      groupIndex += 1;
    }
  });
  return map;
};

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

type InvoiceRowProps = {
  invoice: Invoice;
  organizationName?: string;
  objectTitle?: string;
  estimateReference?: string;
  isFocused: boolean;
  pendingStatus?: string;
  isUpdating: boolean;
  isUpdatingDates: boolean;
  isSavingComment: boolean;
  isDeleting: boolean;
  isCreatingCredit: boolean;
  isDownloading: boolean;
  onStatusChange: (invoice: Invoice, status: string) => void;
  onValidateStatus: (invoice: Invoice) => void;
  onUnlockStatus: (invoice: Invoice) => void;
  onCommentSave: (invoice: Invoice, comment: string) => void;
  onDateSave: (invoice: Invoice, issueDate: string, dueDate: string) => Promise<boolean>;
  onExportPdf: (invoice: Invoice) => void;
  onCreateCredit: (invoice: Invoice) => void;
  onDelete: (invoiceId: string) => void;
  rowStyle?: React.CSSProperties;
  detailRowStyle?: React.CSSProperties;
};

function InvoiceDetailsPanel({
  details,
  organizationName,
}: {
  details: InvoiceDetail;
  organizationName?: string;
}) {
  const isSituationInvoice = details.kind !== 'STANDARD';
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
            {isSituationInvoice ? <th style={detailCell}>Facture</th> : null}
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
              <td style={detailCell}>{line.hidePrice ? '' : `${line.unitPrice.toFixed(2)} EUR`}</td>
              <td style={detailCell}>{line.hidePrice ? '' : `${line.total.toFixed(2)} EUR`}</td>
              {isSituationInvoice ? (
                <td style={detailCell}>
                  {line.billedAmount !== undefined
                    ? `${line.billedAmount.toFixed(2)} EUR`
                    : '-'}
                  {line.billedPercent !== undefined
                    ? ` (${line.billedPercent.toFixed(2)}%)`
                    : ''}
                </td>
              ) : null}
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
  objectTitle,
  estimateReference,
  isFocused,
  pendingStatus,
  isUpdating,
  isUpdatingDates,
  isSavingComment,
  isDeleting,
  isCreatingCredit,
  isDownloading,
  onStatusChange,
  onValidateStatus,
  onUnlockStatus,
  onCommentSave,
  onDateSave,
  onExportPdf,
  onCreateCredit,
  onDelete,
  rowStyle,
  detailRowStyle,
}: InvoiceRowProps) {
  const queryClient = useQueryClient();
  const [isExpanded, setIsExpanded] = useState(false);
  const [commentDraft, setCommentDraft] = useState(invoice.comment ?? '');
  const [isEditingDate, setIsEditingDate] = useState(false);
  const [creditMode, setCreditMode] = useState<'LINES' | 'GLOBAL'>('LINES');
  const [creditPercent, setCreditPercent] = useState('');
  const [creditSelected, setCreditSelected] = useState<Record<string, boolean>>({});
  const [creditLinePercents, setCreditLinePercents] = useState<Record<string, string>>({});
  const [creditError, setCreditError] = useState<string | null>(null);
  const baseIssueDate = formatDateInput(invoice.issueDate ?? invoice.createdAt);
  const dueOffsetDays = getDueOffsetDays(invoice.issueDate ?? invoice.createdAt, invoice.dueDate ?? null);
  const baseDueDate =
    formatDateInput(invoice.dueDate) ||
    (baseIssueDate ? addDaysToDateInput(baseIssueDate, dueOffsetDays) : '');
  const [issueDateDraft, setIssueDateDraft] = useState(baseIssueDate);
  const [dueDateDraft, setDueDateDraft] = useState(baseDueDate);
  const { data: details, isLoading: isDetailsLoading } = useQuery({
    queryKey: ['invoice-details', invoice.id],
    queryFn: () => ApiClient.getInvoiceDetails(invoice.id),
    enabled: isExpanded,
  });
  const updateCreditNote = useMutation({
    mutationFn: (payload: {
      mode: 'LINES' | 'GLOBAL';
      percent?: number;
      lines: Array<{ lineId: string; percent: number }>;
    }) => ApiClient.updateCreditNote(invoice.id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoice-details', invoice.id] });
    },
  });
  const currentStatus = pendingStatus ?? invoice.status;
  const hasPendingChange = pendingStatus !== undefined && pendingStatus !== invoice.status;
  const isLocked = invoice.statusLocked;
  const trimmedDraft = commentDraft.trim();
  const savedComment = (invoice.comment ?? '').trim();
  const hasCommentChange = trimmedDraft !== savedComment;

  useEffect(() => {
    if (isFocused) {
      setIsExpanded(true);
    }
  }, [isFocused]);

  useEffect(() => {
    setCommentDraft(invoice.comment ?? '');
  }, [invoice.comment]);

  useEffect(() => {
    if (!details?.credit) {
      return;
    }
    const nextMode = details.credit.mode ?? 'LINES';
    const nextPercent =
      details.credit.percent !== undefined && details.credit.percent !== null
        ? String(details.credit.percent)
        : '';
    const nextSelected: Record<string, boolean> = {};
    const nextPercents: Record<string, string> = {};
    details.credit.lines.forEach((line) => {
      if (line.currentPercent > 0) {
        nextSelected[line.id] = true;
        nextPercents[line.id] = line.currentPercent.toFixed(2).replace(/\.00$/, '');
      }
      if (nextMode === 'GLOBAL' && line.remainingPercent > 0) {
        nextSelected[line.id] = true;
      }
    });
    setCreditMode(nextMode);
    setCreditPercent(nextPercent);
    setCreditSelected(nextSelected);
    setCreditLinePercents(nextPercents);
    setCreditError(null);
  }, [details?.credit]);

  useEffect(() => {
    if (!isEditingDate) {
      setIssueDateDraft(baseIssueDate);
      setDueDateDraft(baseDueDate);
    }
  }, [baseIssueDate, baseDueDate, isEditingDate]);

  const handleIssueDateChange = (value: string) => {
    setIssueDateDraft(value);
    if (value) {
      setDueDateDraft(addDaysToDateInput(value, dueOffsetDays));
    } else {
      setDueDateDraft('');
    }
  };

  const appliedRowStyle = isFocused
    ? { ...(rowStyle ?? {}), ...focusedRowStyle }
    : rowStyle;
  const appliedDetailStyle = detailRowStyle
    ? { ...detailPanelCell, ...detailRowStyle }
    : detailPanelCell;
  const hasDateChange = issueDateDraft !== baseIssueDate || dueDateDraft !== baseDueDate;
  const canSaveDate =
    Boolean(issueDateDraft) &&
    Boolean(dueDateDraft) &&
    hasDateChange &&
    !isLocked &&
    !isUpdatingDates;

  const isCreditNote = invoice.kind === 'CREDIT_NOTE';
  const creditLines = details?.credit?.lines ?? [];
  const creditModeValue = creditMode;
  const creditPercentValue = creditPercent;
  const creditIsSaving = updateCreditNote.isPending;
  const canEditCredit = Boolean(details?.credit);

  const handleCreditSave = async () => {
    if (!details?.credit) {
      return;
    }
    setCreditError(null);
    const selectedIds = Object.entries(creditSelected)
      .filter(([, selected]) => selected)
      .map(([lineId]) => lineId);
    if (selectedIds.length === 0) {
      setCreditError('Selectionnez au moins une ligne.');
      return;
    }
    const mode = creditModeValue;
    const globalPercent = mode === 'GLOBAL' ? Number(creditPercentValue) : undefined;
    if (mode === 'GLOBAL' && (!globalPercent || globalPercent <= 0 || globalPercent > 100)) {
      setCreditError('Pourcentage global invalide.');
      return;
    }

    const lines = selectedIds.map((lineId) => {
      const percent =
        mode === 'GLOBAL'
          ? (globalPercent as number)
          : Number(creditLinePercents[lineId] ?? '');
      return { lineId, percent };
    });

    const invalidLine = lines.find((line) => !line.percent || line.percent <= 0 || line.percent > 100);
    if (mode === 'LINES' && invalidLine) {
      setCreditError('Pourcentage invalide pour une ou plusieurs lignes.');
      return;
    }

    const overLimit = lines.find((line) => {
      const info = creditLines.find((item) => item.id === line.lineId);
      if (!info) {
        return false;
      }
      return line.percent > info.remainingPercent + 0.0001;
    });
    if (overLimit) {
      setCreditError('Pourcentage trop eleve pour une ligne selectionnee.');
      return;
    }

    try {
      await updateCreditNote.mutateAsync({
        mode,
        percent: globalPercent,
        lines,
      });
    } catch {
      setCreditError('Mise a jour de l avoir impossible.');
    }
  };

  const handleDateSave = async () => {
    if (!issueDateDraft || !dueDateDraft || isLocked) {
      return;
    }
    const success = await onDateSave(invoice, issueDateDraft, dueDateDraft);
    if (success) {
      setIsEditingDate(false);
    }
  };

  return (
    <Fragment>
      <tr style={appliedRowStyle}>
        <td style={cell}>
          <div style={{ display: 'grid', gap: 4 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong>{invoice.legalNumber ?? 'Brouillon'}</strong>
              {invoice.kind !== 'STANDARD' ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '2px 6px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 600,
                    background: '#e0f2fe',
                    color: '#0f766e',
                  }}
                >
                  {invoice.kind === 'SOLDE'
                    ? 'Solde'
                    : invoice.kind === 'CREDIT_NOTE'
                      ? 'Avoir'
                      : invoice.situationIndex
                        ? `S${invoice.situationIndex}`
                        : 'Situation'}
                </span>
              ) : null}
            </div>
            {estimateReference ? (
              <span style={{ color: '#475569', fontSize: 12 }}>Mission : {estimateReference}</span>
            ) : null}
            <span style={{ color: '#64748b', fontSize: 12 }}>Interne : {invoice.reference}</span>
          </div>
        </td>
        <td style={cell}>
          {organizationName || objectTitle ? (
            <div style={{ display: 'grid', gap: 2 }}>
              {organizationName ? <span>{organizationName}</span> : null}
              {objectTitle ? <span style={{ color: '#475569', fontSize: 12 }}>{objectTitle}</span> : null}
            </div>
          ) : (
            '-'
          )}
        </td>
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
          <div style={dateBlockStyle}>
            {isEditingDate ? (
              <>
                <label style={dateLabelStyle}>
                  Date facture
                  <input
                    type="date"
                    value={issueDateDraft}
                    onChange={(event) => handleIssueDateChange(event.target.value)}
                    disabled={isLocked || isUpdatingDates}
                  />
                </label>
                <label style={dateLabelStyle}>
                  Echeance
                  <input
                    type="date"
                    value={dueDateDraft}
                    onChange={(event) => setDueDateDraft(event.target.value)}
                    disabled={isLocked || isUpdatingDates}
                  />
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={handleDateSave} disabled={!canSaveDate}>
                    {isUpdatingDates ? 'Validation...' : 'Valider date'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingDate(false)}
                    disabled={isUpdatingDates}
                  >
                    Annuler
                  </button>
                </div>
              </>
            ) : (
              <>
                <span>Date facture: {formatDateDisplay(baseIssueDate)}</span>
                <span>Echeance: {formatDateDisplay(baseDueDate)}</span>
                <button
                  type="button"
                  onClick={() => setIsEditingDate(true)}
                  disabled={isLocked || isUpdatingDates}
                >
                  Modifier date
                </button>
              </>
            )}
          </div>
        </td>
        <td style={cell}>{invoice.amountHT.toFixed(2)} EUR</td>
        <td style={cell}>{invoice.amountTTC.toFixed(2)} EUR</td>
        <td style={cell}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setIsExpanded((prev) => !prev)}>
              {isExpanded ? 'Replier' : 'Deplier'}
            </button>
            <button type="button" onClick={() => onDelete(invoice.id)} disabled={isDeleting}>
              {isDeleting ? 'Suppression...' : 'Supprimer'}
            </button>
            {invoice.kind !== 'CREDIT_NOTE' ? (
              <button type="button" onClick={() => onCreateCredit(invoice)} disabled={isCreatingCredit}>
                {isCreatingCredit ? 'Creation...' : 'Creer avoir'}
              </button>
            ) : null}
            <button
              type="button"
              style={primaryButtonStyle}
              onClick={() => onExportPdf(invoice)}
              disabled={isDownloading}
            >
              {isDownloading ? 'Export...' : 'Exporter PDF'}
            </button>
          </div>
        </td>
      </tr>
      {isExpanded ? (
        <tr>
          <td style={{ ...appliedDetailStyle, borderBottom: '1px solid #e2e8f0' }} colSpan={6}>
            <div style={{ display: 'grid', gap: 12 }}>
              {isCreditNote && canEditCredit ? (
                <div style={commentCardStyle}>
                  <h4 style={{ margin: 0 }}>Avoir partiel</h4>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <label style={{ display: 'grid', gap: 6, minWidth: 180 }}>
                      Mode
                      <select
                        value={creditModeValue}
                        onChange={(event) => {
                          setCreditMode(event.target.value as 'LINES' | 'GLOBAL');
                          setCreditError(null);
                        }}
                        disabled={!canEditCredit}
                      >
                        <option value="LINES">Par lignes</option>
                        <option value="GLOBAL">Pourcentage global</option>
                      </select>
                    </label>
                    <label style={{ display: 'grid', gap: 6, minWidth: 200 }}>
                      Pourcentage global (HT)
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        placeholder="0"
                        value={creditPercentValue}
                        onChange={(event) => {
                          setCreditPercent(event.target.value);
                          setCreditError(null);
                        }}
                        disabled={!canEditCredit || creditModeValue !== 'GLOBAL'}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleCreditSave}
                      disabled={!canEditCredit || creditIsSaving}
                    >
                      {creditIsSaving ? 'Enregistrement...' : 'Mettre a jour l avoir'}
                    </button>
                  </div>
                  {creditModeValue === 'LINES' ? (
                    <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
                      {creditLines.map((line) => {
                        const isSelected = Boolean(creditSelected[line.id]);
                        const percentValue = creditLinePercents[line.id] ?? '';
                        const isFullyCredited = line.remainingPercent <= 0 && line.currentPercent <= 0;
                        return (
                          <label
                            key={line.id}
                            style={{
                              display: 'flex',
                              gap: 8,
                              alignItems: 'center',
                              flexWrap: 'wrap',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(event) => {
                                const next = event.target.checked;
                                setCreditSelected((prev) => ({ ...prev, [line.id]: next }));
                                setCreditError(null);
                              }}
                              disabled={!canEditCredit || isFullyCredited}
                            />
                            <span style={{ fontWeight: 600 }}>{line.label}</span>
                            <span style={{ color: '#64748b', fontSize: 12 }}>
                              {line.totalHT.toFixed(2)} EUR
                            </span>
                            <span style={{ color: '#64748b', fontSize: 12 }}>
                              Restant: {line.remainingPercent.toFixed(2)}%
                            </span>
                            <input
                              type="number"
                              min="0"
                              max={line.remainingPercent}
                              step="0.01"
                              placeholder="0"
                              value={percentValue}
                              onChange={(event) => {
                                setCreditLinePercents((prev) => ({
                                  ...prev,
                                  [line.id]: event.target.value,
                                }));
                                setCreditError(null);
                              }}
                              disabled={!canEditCredit || !isSelected}
                              style={{ width: 100 }}
                            />
                            <span style={{ color: '#64748b', fontSize: 12 }}>%</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : null}
                  {creditError ? (
                    <p style={{ margin: '8px 0 0', color: '#b91c1c', fontSize: 12 }}>{creditError}</p>
                  ) : null}
                </div>
              ) : null}
              <div style={commentCardStyle}>
                <label style={{ display: 'grid', gap: 6 }}>
                  Commentaire (visible sur facture)
                  <textarea
                    rows={3}
                    value={commentDraft}
                    onChange={(event) => setCommentDraft(event.target.value)}
                    placeholder="Ce commentaire s'affichera sur la facture"
                  />
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => onCommentSave(invoice, commentDraft)}
                    disabled={!hasCommentChange || isSavingComment}
                  >
                    {isSavingComment ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                </div>
              </div>
              {isDetailsLoading ? (
                <p>Chargement du detail...</p>
              ) : details ? (
                <InvoiceDetailsPanel details={details} organizationName={organizationName} />
              ) : (
                <p>Aucun detail disponible.</p>
              )}
            </div>
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

export function InvoicesPage() {
  const queryClient = useQueryClient();
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [updatingCommentId, setUpdatingCommentId] = useState<string | null>(null);
  const [updatingDateId, setUpdatingDateId] = useState<string | null>(null);
  const [deletingInvoiceId, setDeletingInvoiceId] = useState<string | null>(null);
  const [creatingCreditId, setCreatingCreditId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [pendingStatuses, setPendingStatuses] = useState<Record<string, string>>({});
  const [statusError, setStatusError] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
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
  const estimateTitleMap = useMemo(
    () => new Map(estimates.map((estimate) => [estimate.id, estimate.title])),
    [estimates],
  );
  const estimateReferenceMap = useMemo(
    () => new Map(estimates.map((estimate) => [estimate.id, estimate.reference])),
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
  const deleteInvoice = useMutation({
    mutationFn: (id: string) => ApiClient.deleteInvoice(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
  });
  const createCreditNote = useMutation({
    mutationFn: (id: string) => ApiClient.createCreditNote(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
  });
  const updateInvoiceComment = useMutation({
    mutationFn: (payload: { id: string; comment: string | null }) =>
      ApiClient.updateInvoice(payload.id, { comment: payload.comment }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
  });
  const updateInvoiceDates = useMutation({
    mutationFn: (payload: { id: string; issueDate: string; dueDate: string }) =>
      ApiClient.updateInvoice(payload.id, { issueDate: payload.issueDate, dueDate: payload.dueDate }),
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

  const handleCommentSave = async (invoice: Invoice, comment: string) => {
    setCommentError(null);
    setUpdatingCommentId(invoice.id);
    const trimmed = comment.trim();
    const payloadComment = trimmed ? trimmed : null;
    try {
      await updateInvoiceComment.mutateAsync({ id: invoice.id, comment: payloadComment });
    } catch {
      setCommentError('Mise a jour du commentaire impossible.');
    } finally {
      setUpdatingCommentId(null);
    }
  };

  const handleDateSave = async (invoice: Invoice, issueDate: string, dueDate: string) => {
    if (invoice.statusLocked) {
      return false;
    }
    if (!issueDate || !dueDate) {
      setDateError('Les dates sont obligatoires.');
      return false;
    }
    setDateError(null);
    setUpdatingDateId(invoice.id);
    try {
      await updateInvoiceDates.mutateAsync({ id: invoice.id, issueDate, dueDate });
      return true;
    } catch {
      setDateError('Mise a jour des dates impossible.');
      return false;
    } finally {
      setUpdatingDateId(null);
    }
  };

  const handleExportPdf = async (invoice: Invoice) => {
    setDownloadingId(invoice.id);
    try {
      const blob = await ApiClient.getInvoicePdf(invoice.id);
      const displayReference = invoice.legalNumber ?? invoice.reference;
      const safeReference = displayReference.replace(/[^a-zA-Z0-9-_]+/g, '-');
      const prefix =
        invoice.kind === 'CREDIT_NOTE'
          ? 'ACBIM_Avoir'
          : invoice.kind === 'SITUATION'
            ? 'ACBIM_Situation'
            : invoice.kind === 'SOLDE'
              ? 'ACBIM_Solde'
              : 'ACBIM_Facture';
      downloadBlob(blob, `${prefix}-${safeReference}.pdf`);
    } catch {
      window.alert('Export PDF impossible.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    const confirmed = window.confirm(
      'Supprimer cette facture ? La commande repassera en commande.',
    );
    if (!confirmed) {
      return;
    }
    setStatusError(null);
    setDeletingInvoiceId(invoiceId);
    try {
      await deleteInvoice.mutateAsync(invoiceId);
    } catch {
      setStatusError('Suppression impossible.');
    } finally {
      setDeletingInvoiceId(null);
    }
  };

  const handleCreateCredit = async (invoice: Invoice) => {
    const confirmed = window.confirm('Creer un avoir pour cette facture ?');
    if (!confirmed) {
      return;
    }
    setStatusError(null);
    setCreatingCreditId(invoice.id);
    try {
      await createCreditNote.mutateAsync(invoice.id);
    } catch {
      setStatusError('Creation de l avoir impossible.');
    } finally {
      setCreatingCreditId(null);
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
        const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
        const statusLabel = getInvoiceStatusLabel(invoice.status).toLowerCase();
        const haystack = `${invoice.reference} ${statusLabel} ${organizationName} ${invoice.amountTTC.toFixed(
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
    estimateTitleMap,
    showArchived,
    searchText,
    sortBy,
  ]);

  const remindInvoices = useMemo(
    () => filteredInvoices.filter((invoice) => invoice.status === 'REMIND'),
    [filteredInvoices],
  );
  const remindSituationInvoices = useMemo(
    () =>
      remindInvoices.filter(
        (invoice) => invoice.kind === 'SITUATION' || invoice.kind === 'SOLDE',
      ),
    [remindInvoices],
  );
  const remindSituationGroupMap = useMemo(
    () => buildGroupMap(remindSituationInvoices),
    [remindSituationInvoices],
  );
  const remindStandardInvoices = useMemo(
    () =>
      remindInvoices.filter(
        (invoice) => invoice.kind === 'STANDARD' && !invoice.archivedAt,
      ),
    [remindInvoices],
  );
  const remindStandardGroupMap = useMemo(
    () => buildGroupMap(remindStandardInvoices),
    [remindStandardInvoices],
  );
  const situationInvoices = useMemo(
    () =>
      filteredInvoices.filter(
        (invoice) =>
          (invoice.kind === 'SITUATION' || invoice.kind === 'SOLDE') &&
          invoice.status !== 'REMIND',
      ),
    [filteredInvoices],
  );
  const situationGroupMap = useMemo(() => buildGroupMap(situationInvoices), [situationInvoices]);
  const creditInvoices = useMemo(
    () =>
      filteredInvoices.filter((invoice) => {
        if (invoice.kind !== 'CREDIT_NOTE') {
          return false;
        }
        if (!showArchived && invoice.archivedAt) {
          return false;
        }
        return true;
      }),
    [filteredInvoices, showArchived],
  );
  const creditGroupMap = useMemo(() => buildGroupMap(creditInvoices), [creditInvoices]);
  const activeInvoices = useMemo(
    () =>
      filteredInvoices.filter(
        (invoice) =>
          invoice.kind === 'STANDARD' &&
          !invoice.archivedAt &&
          ACTIVE_INVOICE_STATUSES.has(invoice.status),
      ),
    [filteredInvoices],
  );
  const activeGroupMap = useMemo(() => buildGroupMap(activeInvoices), [activeInvoices]);
  const paidInvoices = useMemo(
    () =>
      filteredInvoices.filter(
        (invoice) => invoice.kind === 'STANDARD' && !invoice.archivedAt && invoice.status === 'PAID',
      ),
    [filteredInvoices],
  );
  const paidGroupMap = useMemo(() => buildGroupMap(paidInvoices), [paidInvoices]);
  const archivedInvoices = useMemo(
    () => filteredInvoices.filter((invoice) => invoice.kind === 'STANDARD' && Boolean(invoice.archivedAt)),
    [filteredInvoices],
  );
  const archivedGroupMap = useMemo(() => buildGroupMap(archivedInvoices), [archivedInvoices]);
  const [showRemindSituation, setShowRemindSituation] = useState(() =>
    readSectionState('invoices.showRemindSituation', false),
  );
  const [showRemindStandard, setShowRemindStandard] = useState(() =>
    readSectionState('invoices.showRemindStandard', false),
  );
  const [showSituation, setShowSituation] = useState(() =>
    readSectionState('invoices.showSituation', false),
  );
  const [showCredits, setShowCredits] = useState(() =>
    readSectionState('invoices.showCredits', false),
  );
  const [showActive, setShowActive] = useState(() => readSectionState('invoices.showActive', false));
  const [showPaid, setShowPaid] = useState(() => readSectionState('invoices.showPaid', false));
  const [showArchivedSection, setShowArchivedSection] = useState(() =>
    readSectionState('invoices.showArchived', false),
  );

  useEffect(() => {
    if (!focusId) {
      return;
    }
    if (remindSituationInvoices.some((invoice) => invoice.id === focusId)) {
      setShowRemindSituation(true);
      writeSectionState('invoices.showRemindSituation', true);
    }
    if (remindStandardInvoices.some((invoice) => invoice.id === focusId)) {
      setShowRemindStandard(true);
      writeSectionState('invoices.showRemindStandard', true);
    }
    if (situationInvoices.some((invoice) => invoice.id === focusId)) {
      setShowSituation(true);
      writeSectionState('invoices.showSituation', true);
    }
    if (creditInvoices.some((invoice) => invoice.id === focusId)) {
      setShowCredits(true);
      writeSectionState('invoices.showCredits', true);
    }
    if (activeInvoices.some((invoice) => invoice.id === focusId)) {
      setShowActive(true);
      writeSectionState('invoices.showActive', true);
    }
    if (paidInvoices.some((invoice) => invoice.id === focusId)) {
      setShowPaid(true);
      writeSectionState('invoices.showPaid', true);
    }
    if (archivedInvoices.some((invoice) => invoice.id === focusId)) {
      setShowArchivedSection(true);
      writeSectionState('invoices.showArchived', true);
    }
  }, [
    focusId,
    remindSituationInvoices,
    remindStandardInvoices,
    situationInvoices,
    creditInvoices,
    activeInvoices,
    paidInvoices,
    archivedInvoices,
  ]);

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
      {commentError ? <p style={{ color: '#b91c1c' }}>{commentError}</p> : null}
      {dateError ? <p style={{ color: '#b91c1c' }}>{dateError}</p> : null}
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
            title="Factures de situation en relance"
            count={remindSituationInvoices.length}
            isOpen={showRemindSituation}
            onToggle={() =>
              setShowRemindSituation((prev) => {
                const next = !prev;
                writeSectionState('invoices.showRemindSituation', next);
                return next;
              })
            }
          >
            {remindSituationInvoices.length === 0 ? (
              <p>Aucune facture de situation en relance.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation / Objet</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant HT</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {remindSituationInvoices.map((invoice, index) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId
                      ? estimateOrganizationMap.get(estimateId) ?? ''
                      : '';
                    const organizationName = organizationId
                      ? organizationMap.get(organizationId) ?? ''
                      : '';
                    const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
                    const groupIndex = remindSituationGroupMap.get(invoice.orderId) ?? 0;
                    const isGroupStart =
                      index === 0 ||
                      remindSituationInvoices[index - 1].orderId !== invoice.orderId;
                    const rowStyle = {
                      background: groupIndex % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderTop: isGroupStart ? '2px solid #cbd5f5' : undefined,
                      boxShadow: 'inset 4px 0 0 #e2e8f0',
                    } as React.CSSProperties;
                    const detailRowStyle = {
                      background: groupIndex % 2 === 0 ? '#f8fafc' : '#f1f5f9',
                    } as React.CSSProperties;
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        objectTitle={objectTitle}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) &&
                          updatingId === invoice.id
                        }
                        isUpdatingDates={
                          updateInvoiceDates.isPending && updatingDateId === invoice.id
                        }
                        isSavingComment={
                          updateInvoiceComment.isPending && updatingCommentId === invoice.id
                        }
                        isDeleting={deletingInvoiceId === invoice.id}
                        isCreatingCredit={creatingCreditId === invoice.id}
                        isDownloading={downloadingId === invoice.id}
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                        onCommentSave={handleCommentSave}
                        onDateSave={handleDateSave}
                        onExportPdf={handleExportPdf}
                        onCreateCredit={handleCreateCredit}
                        onDelete={handleDeleteInvoice}
                        rowStyle={rowStyle}
                        detailRowStyle={detailRowStyle}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Section>

          <Section
            title="Factures en relance"
            count={remindStandardInvoices.length}
            isOpen={showRemindStandard}
            onToggle={() =>
              setShowRemindStandard((prev) => {
                const next = !prev;
                writeSectionState('invoices.showRemindStandard', next);
                return next;
              })
            }
          >
            {remindStandardInvoices.length === 0 ? (
              <p>Aucune facture en relance.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation / Objet</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant HT</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {remindStandardInvoices.map((invoice, index) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId
                      ? estimateOrganizationMap.get(estimateId) ?? ''
                      : '';
                    const organizationName = organizationId
                      ? organizationMap.get(organizationId) ?? ''
                      : '';
                    const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
                    const groupIndex = remindStandardGroupMap.get(invoice.orderId) ?? 0;
                    const isGroupStart =
                      index === 0 ||
                      remindStandardInvoices[index - 1].orderId !== invoice.orderId;
                    const rowStyle = {
                      background: groupIndex % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderTop: isGroupStart ? '2px solid #cbd5f5' : undefined,
                      boxShadow: 'inset 4px 0 0 #e2e8f0',
                    } as React.CSSProperties;
                    const detailRowStyle = {
                      background: groupIndex % 2 === 0 ? '#f8fafc' : '#f1f5f9',
                    } as React.CSSProperties;
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        objectTitle={objectTitle}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) &&
                          updatingId === invoice.id
                        }
                        isUpdatingDates={
                          updateInvoiceDates.isPending && updatingDateId === invoice.id
                        }
                        isSavingComment={
                          updateInvoiceComment.isPending && updatingCommentId === invoice.id
                        }
                        isDeleting={deletingInvoiceId === invoice.id}
                        isCreatingCredit={creatingCreditId === invoice.id}
                        isDownloading={downloadingId === invoice.id}
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                        onCommentSave={handleCommentSave}
                        onDateSave={handleDateSave}
                        onExportPdf={handleExportPdf}
                        onCreateCredit={handleCreateCredit}
                        onDelete={handleDeleteInvoice}
                        rowStyle={rowStyle}
                        detailRowStyle={detailRowStyle}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Section>

          <Section
            title="Factures de situation"
            count={situationInvoices.length}
            isOpen={showSituation}
            onToggle={() =>
              setShowSituation((prev) => {
                const next = !prev;
                writeSectionState('invoices.showSituation', next);
                return next;
              })
            }
          >
            {situationInvoices.length === 0 ? (
              <p>Aucune facture de situation.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation / Objet</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant HT</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {situationInvoices.map((invoice, index) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
                    const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                    const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
                    const estimateReference = estimateId ? estimateReferenceMap.get(estimateId) ?? '' : '';
                    const groupIndex = situationGroupMap.get(invoice.orderId) ?? 0;
                    const isGroupStart =
                      index === 0 || situationInvoices[index - 1].orderId !== invoice.orderId;
                    const rowStyle = {
                      background: groupIndex % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderTop: isGroupStart ? '2px solid #cbd5f5' : undefined,
                      boxShadow: 'inset 4px 0 0 #e2e8f0',
                    } as React.CSSProperties;
                    const detailRowStyle = {
                      background: groupIndex % 2 === 0 ? '#f8fafc' : '#f1f5f9',
                    } as React.CSSProperties;
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        objectTitle={objectTitle}
                        estimateReference={estimateReference}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) && updatingId === invoice.id
                        }
                        isUpdatingDates={
                          updateInvoiceDates.isPending && updatingDateId === invoice.id
                        }
                        isSavingComment={
                          updateInvoiceComment.isPending && updatingCommentId === invoice.id
                        }
                        isDeleting={deletingInvoiceId === invoice.id}
                        isCreatingCredit={creatingCreditId === invoice.id}
                        isDownloading={downloadingId === invoice.id}
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                        onCommentSave={handleCommentSave}
                        onDateSave={handleDateSave}
                        onExportPdf={handleExportPdf}
                        onCreateCredit={handleCreateCredit}
                        onDelete={handleDeleteInvoice}
                        rowStyle={rowStyle}
                        detailRowStyle={detailRowStyle}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Section>

          <Section
            title="Avoirs"
            count={creditInvoices.length}
            isOpen={showCredits}
            onToggle={() =>
              setShowCredits((prev) => {
                const next = !prev;
                writeSectionState('invoices.showCredits', next);
                return next;
              })
            }
          >
            {creditInvoices.length === 0 ? (
              <p>Aucun avoir.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation / Objet</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant HT</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {creditInvoices.map((invoice, index) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId
                      ? estimateOrganizationMap.get(estimateId) ?? ''
                      : '';
                    const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                    const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
                    const estimateReference = estimateId ? estimateReferenceMap.get(estimateId) ?? '' : '';
                    const groupIndex = creditGroupMap.get(invoice.orderId) ?? 0;
                    const isGroupStart =
                      index === 0 || creditInvoices[index - 1].orderId !== invoice.orderId;
                    const rowStyle = {
                      background: groupIndex % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderTop: isGroupStart ? '2px solid #cbd5f5' : undefined,
                      boxShadow: 'inset 4px 0 0 #e2e8f0',
                    } as React.CSSProperties;
                    const detailRowStyle = {
                      background: groupIndex % 2 === 0 ? '#f8fafc' : '#f1f5f9',
                    } as React.CSSProperties;
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        objectTitle={objectTitle}
                        estimateReference={estimateReference}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) &&
                          updatingId === invoice.id
                        }
                        isUpdatingDates={
                          updateInvoiceDates.isPending && updatingDateId === invoice.id
                        }
                        isSavingComment={
                          updateInvoiceComment.isPending && updatingCommentId === invoice.id
                        }
                        isDeleting={deletingInvoiceId === invoice.id}
                        isCreatingCredit={creatingCreditId === invoice.id}
                        isDownloading={downloadingId === invoice.id}
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                        onCommentSave={handleCommentSave}
                        onDateSave={handleDateSave}
                        onExportPdf={handleExportPdf}
                        onCreateCredit={handleCreateCredit}
                        onDelete={handleDeleteInvoice}
                        rowStyle={rowStyle}
                        detailRowStyle={detailRowStyle}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
          </Section>

          <Section
            title="Factures actives"
            count={activeInvoices.length}
            isOpen={showActive}
            onToggle={() =>
              setShowActive((prev) => {
                const next = !prev;
                writeSectionState('invoices.showActive', next);
                return next;
              })
            }
          >
            {activeInvoices.length === 0 ? (
              <p>Aucune facture active.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation / Objet</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant HT</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {activeInvoices.map((invoice, index) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
                    const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                    const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
                    const estimateReference = estimateId ? estimateReferenceMap.get(estimateId) ?? '' : '';
                    const groupIndex = activeGroupMap.get(invoice.orderId) ?? 0;
                    const isGroupStart =
                      index === 0 || activeInvoices[index - 1].orderId !== invoice.orderId;
                    const rowStyle = {
                      background: groupIndex % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderTop: isGroupStart ? '2px solid #cbd5f5' : undefined,
                      boxShadow: 'inset 4px 0 0 #e2e8f0',
                    } as React.CSSProperties;
                    const detailRowStyle = {
                      background: groupIndex % 2 === 0 ? '#f8fafc' : '#f1f5f9',
                    } as React.CSSProperties;
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        objectTitle={objectTitle}
                        estimateReference={estimateReference}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) && updatingId === invoice.id
                        }
                        isUpdatingDates={
                          updateInvoiceDates.isPending && updatingDateId === invoice.id
                        }
                        isSavingComment={
                          updateInvoiceComment.isPending && updatingCommentId === invoice.id
                        }
                        isDeleting={deletingInvoiceId === invoice.id}
                        isCreatingCredit={creatingCreditId === invoice.id}
                        isDownloading={downloadingId === invoice.id}
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                        onCommentSave={handleCommentSave}
                        onDateSave={handleDateSave}
                        onExportPdf={handleExportPdf}
                        onCreateCredit={handleCreateCredit}
                        onDelete={handleDeleteInvoice}
                        rowStyle={rowStyle}
                        detailRowStyle={detailRowStyle}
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
            onToggle={() =>
              setShowPaid((prev) => {
                const next = !prev;
                writeSectionState('invoices.showPaid', next);
                return next;
              })
            }
            tone="muted"
          >
            {paidInvoices.length === 0 ? (
              <p>Aucune facture payee.</p>
            ) : (
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={cell}>Reference</th>
                    <th style={cell}>Organisation / Objet</th>
                    <th style={cell}>Statut</th>
                    <th style={cell}>Montant HT</th>
                    <th style={cell}>Montant TTC</th>
                    <th style={cell}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paidInvoices.map((invoice, index) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
                    const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                    const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
                    const estimateReference = estimateId ? estimateReferenceMap.get(estimateId) ?? '' : '';
                    const groupIndex = paidGroupMap.get(invoice.orderId) ?? 0;
                    const isGroupStart =
                      index === 0 || paidInvoices[index - 1].orderId !== invoice.orderId;
                    const rowStyle = {
                      background: groupIndex % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderTop: isGroupStart ? '2px solid #cbd5f5' : undefined,
                      boxShadow: 'inset 4px 0 0 #e2e8f0',
                    } as React.CSSProperties;
                    const detailRowStyle = {
                      background: groupIndex % 2 === 0 ? '#f8fafc' : '#f1f5f9',
                    } as React.CSSProperties;
                    return (
                      <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        objectTitle={objectTitle}
                        estimateReference={estimateReference}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                        isUpdating={
                          (updateInvoice.isPending || unlockInvoice.isPending) && updatingId === invoice.id
                        }
                        isUpdatingDates={
                          updateInvoiceDates.isPending && updatingDateId === invoice.id
                        }
                        isSavingComment={
                          updateInvoiceComment.isPending && updatingCommentId === invoice.id
                        }
                        isDeleting={deletingInvoiceId === invoice.id}
                        isCreatingCredit={creatingCreditId === invoice.id}
                        isDownloading={downloadingId === invoice.id}
                        onStatusChange={handleStatusChange}
                        onValidateStatus={handleStatusValidate}
                        onUnlockStatus={handleStatusUnlock}
                        onCommentSave={handleCommentSave}
                        onDateSave={handleDateSave}
                        onExportPdf={handleExportPdf}
                        onCreateCredit={handleCreateCredit}
                        onDelete={handleDeleteInvoice}
                        rowStyle={rowStyle}
                        detailRowStyle={detailRowStyle}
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
              onToggle={() =>
                setShowArchivedSection((prev) => {
                  const next = !prev;
                  writeSectionState('invoices.showArchived', next);
                  return next;
                })
              }
              tone="muted"
            >
              {archivedInvoices.length === 0 ? (
                <p>Aucune archive.</p>
              ) : (
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={cell}>Reference</th>
                      <th style={cell}>Organisation / Objet</th>
                      <th style={cell}>Statut</th>
                      <th style={cell}>Montant HT</th>
                      <th style={cell}>Montant TTC</th>
                      <th style={cell}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {archivedInvoices.map((invoice, index) => {
                    const estimateId = orderEstimateMap.get(invoice.orderId) ?? '';
                    const organizationId = estimateId ? estimateOrganizationMap.get(estimateId) ?? '' : '';
                    const organizationName = organizationId ? organizationMap.get(organizationId) ?? '' : '';
                    const objectTitle = estimateId ? estimateTitleMap.get(estimateId) ?? '' : '';
                    const estimateReference = estimateId ? estimateReferenceMap.get(estimateId) ?? '' : '';
                    const groupIndex = archivedGroupMap.get(invoice.orderId) ?? 0;
                    const isGroupStart =
                      index === 0 ||
                        archivedInvoices[index - 1].orderId !== invoice.orderId;
                      const rowStyle = {
                        background: groupIndex % 2 === 0 ? '#ffffff' : '#f8fafc',
                        borderTop: isGroupStart ? '2px solid #cbd5f5' : undefined,
                        boxShadow: 'inset 4px 0 0 #e2e8f0',
                      } as React.CSSProperties;
                      const detailRowStyle = {
                        background: groupIndex % 2 === 0 ? '#f8fafc' : '#f1f5f9',
                      } as React.CSSProperties;
                      return (
                        <InvoiceRow
                        key={invoice.id}
                        invoice={invoice}
                        organizationName={organizationName}
                        objectTitle={objectTitle}
                        estimateReference={estimateReference}
                        isFocused={invoice.id === focusId}
                        pendingStatus={pendingStatuses[invoice.id]}
                          isUpdating={
                            (updateInvoice.isPending || unlockInvoice.isPending) &&
                            updatingId === invoice.id
                          }
                          isUpdatingDates={
                            updateInvoiceDates.isPending && updatingDateId === invoice.id
                          }
                          isSavingComment={
                            updateInvoiceComment.isPending && updatingCommentId === invoice.id
                          }
                          isDeleting={deletingInvoiceId === invoice.id}
                          isCreatingCredit={creatingCreditId === invoice.id}
                          isDownloading={downloadingId === invoice.id}
                          onStatusChange={handleStatusChange}
                          onValidateStatus={handleStatusValidate}
                          onUnlockStatus={handleStatusUnlock}
                          onCommentSave={handleCommentSave}
                          onDateSave={handleDateSave}
                          onExportPdf={handleExportPdf}
                          onCreateCredit={handleCreateCredit}
                          onDelete={handleDeleteInvoice}
                          rowStyle={rowStyle}
                          detailRowStyle={detailRowStyle}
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

const commentCardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 8,
  border: '1px solid #e2e8f0',
  padding: 12,
  display: 'grid',
  gap: 8,
};

const detailLabelStyle: React.CSSProperties = {
  margin: 0,
  color: '#64748b',
  fontSize: 12,
  fontWeight: 600,
  textTransform: 'uppercase',
};

const dateBlockStyle: React.CSSProperties = {
  marginTop: 8,
  display: 'grid',
  gap: 6,
  fontSize: 12,
  color: '#475569',
};

const dateLabelStyle: React.CSSProperties = {
  display: 'grid',
  gap: 4,
};

const primaryButtonStyle: React.CSSProperties = {
  background: '#0ea5e9',
  color: '#fff',
  border: '1px solid #0ea5e9',
  padding: '6px 12px',
  borderRadius: 8,
  fontWeight: 700,
  cursor: 'pointer',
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
