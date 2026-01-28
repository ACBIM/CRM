import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { CatalogItem } from '@/lib/types';
import { useOrganizations } from '@/modules/crm/useOrganizations';
import { useEstimates } from '@/modules/estimates/useEstimates';

type LineKind = 'catalog' | 'free';

type LineInput = {
  id: string;
  kind: LineKind;
  catalogItemId: string;
  superCategoryId: string;
  catalogCategoryFilter: string;
  catalogSearch: string;
  label: string;
  description: string;
  unit: CatalogItem['unit'];
  unitPrice: string;
  quantity: string;
  extraFee: string;
  internalNote: string;
  hidePrice: boolean;
  styleBold: boolean;
  styleColor: string;
};

type NormalizedLine = {
  catalogItemId?: string;
  superCategoryId?: string;
  label: string;
  description?: string;
  unit: CatalogItem['unit'];
  unitPrice: number;
  quantity: number;
  extraFee?: number;
  hidePrice?: boolean;
  styleBold?: boolean;
  styleColor?: string;
  internalNote?: string;
};

const UNIT_OPTIONS = [
  { value: 'FORFAIT', label: 'Forfait' },
  { value: 'M2', label: 'M2' },
  { value: 'HECTARE', label: 'Hectare' },
  { value: 'DAY', label: 'Jour' },
] as const;

const TVA_RATE = 0.2;
const FREE_LINE_COLOR_OPTIONS = [
  { value: '', label: 'Defaut' },
  { value: '#0f172a', label: 'Noir' },
  { value: '#0ea5e9', label: 'Bleu' },
  { value: '#64748b', label: 'Gris' },
  { value: '#f97316', label: 'Orange' },
  { value: '#ef4444', label: 'Rouge' },
  { value: '#22c55e', label: 'Vert' },
] as const;

const createLineId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const createCatalogLine = (catalogItemId?: string): LineInput => ({
  id: createLineId(),
  kind: 'catalog',
  catalogItemId: catalogItemId ?? '',
  superCategoryId: '',
  catalogCategoryFilter: '',
  catalogSearch: '',
  label: '',
  description: '',
  unit: 'FORFAIT',
  unitPrice: '',
  quantity: '1',
  extraFee: '',
  internalNote: '',
  hidePrice: false,
  styleBold: true,
  styleColor: '',
});

const createFreeLine = (): LineInput => ({
  id: createLineId(),
  kind: 'free',
  catalogItemId: '',
  superCategoryId: '',
  catalogCategoryFilter: '',
  catalogSearch: '',
  label: '',
  description: '',
  unit: 'FORFAIT',
  unitPrice: '',
  quantity: '1',
  extraFee: '',
  internalNote: '',
  hidePrice: false,
  styleBold: true,
  styleColor: '',
});

const isBlankFreeLine = (line: LineInput) =>
  line.kind === 'free' &&
  !line.catalogItemId &&
  !line.superCategoryId &&
  !line.label.trim() &&
  !line.description.trim() &&
  !line.unitPrice.trim() &&
  !line.extraFee.trim() &&
  !line.internalNote.trim() &&
  !line.hidePrice &&
  line.quantity.trim() === '1';

const parseNumber = (value: string) => {
  if (!value.trim()) {
    return null;
  }
  const normalized = value.replace(',', '.');
  const result = Number(normalized);
  return Number.isFinite(result) ? result : null;
};

const formatDateInput = (value?: string | null) => {
  if (!value) {
    return '';
  }
  return value.slice(0, 10);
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

const buildTitle = (lines: NormalizedLine[]) => {
  if (lines.length === 1) {
    return `Proposition ${lines[0].label}`;
  }
  return `Proposition multi (${lines.length} lignes)`;
};

const formatCatalogLabel = (item: CatalogItem) => {
  const stars = '*'.repeat(item.starRating ?? 0);
  return stars ? `${stars} ${item.label}` : item.label;
};

const normalizeSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const getSearchTokens = (value: string) =>
  normalizeSearch(value)
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);

export function EstimateEditorPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const editingId = id ?? null;
  const isEditing = Boolean(editingId);
  const { data: organizations = [] } = useOrganizations();
  const { data: estimates = [], isLoading, createEstimate, updateEstimate } = useEstimates();
  const { data: catalog = [] } = useQuery({
    queryKey: ['catalog'],
    queryFn: () => ApiClient.getCatalog(),
  });
  const { data: catalogCategories = [] } = useQuery({
    queryKey: ['catalog-categories'],
    queryFn: () => ApiClient.getCatalogCategories(),
  });
  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: ['orders'],
    queryFn: () => ApiClient.getOrders(),
    enabled: isEditing,
  });
  const [organizationId, setOrganizationId] = useState<string>('');
  const [lines, setLines] = useState<LineInput[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [initializedId, setInitializedId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [note, setNote] = useState('');
  const [subject, setSubject] = useState('');
  const [objectComment, setObjectComment] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [subcontractAmount, setSubcontractAmount] = useState('');
  const [discountPercent, setDiscountPercent] = useState('');

  const estimate = editingId ? estimates.find((item) => item.id === editingId) : undefined;
  const isLocked = Boolean(editingId && orders.some((order) => order.estimateId === editingId));
  const catalogMap = useMemo(() => new Map(catalog.map((item) => [item.id, item])), [catalog]);
  const sortedCatalog = useMemo(
    () =>
      [...catalog].sort((a, b) => {
        const aStars = a.starRating ?? 0;
        const bStars = b.starRating ?? 0;
        if (aStars !== bStars) {
          return bStars - aStars;
        }
        return a.label.localeCompare(b.label);
      }),
    [catalog],
  );
  const filterCatalogItems = (categoryId: string, search: string) => {
    const tokens = getSearchTokens(search);
    return sortedCatalog.filter((item) => {
      if (categoryId && item.categoryId !== categoryId) {
        return false;
      }
      if (tokens.length === 0) {
        return true;
      }
      const haystack = normalizeSearch(`${item.label} ${item.description ?? ''}`);
      return tokens.every((token) => haystack.includes(token));
    });
  };

  useEffect(() => {
    if (isEditing) {
      return;
    }
    const paramOrgId = searchParams.get('org') ?? '';
    const paramExists = organizations.some((org) => org.id === paramOrgId);
    if (!organizationId) {
      if (paramOrgId && paramExists) {
        setOrganizationId(paramOrgId);
        return;
      }
      setOrganizationId(organizations[0]?.id ?? '');
      return;
    }
    const exists = organizations.some((org) => org.id === organizationId);
    if (!exists) {
      setOrganizationId(paramOrgId && paramExists ? paramOrgId : organizations[0]?.id ?? '');
    }
  }, [organizations, organizationId, isEditing, searchParams]);

  useEffect(() => {
    if (!isEditing) {
      return;
    }
    if (!estimate || initializedId === estimate.id) {
      return;
    }
    setOrganizationId(estimate.organizationId);
    const editLines: LineInput[] = estimate.lines.map((line) => {
      const catalogItem = line.catalogItemId ? catalogMap.get(line.catalogItemId) : undefined;
      const shouldKeepCatalog = Boolean(line.catalogItemId) && (!catalog.length || catalogItem);
      const kind: LineKind = shouldKeepCatalog ? 'catalog' : 'free';
      return {
        id: createLineId(),
        kind,
        catalogItemId: shouldKeepCatalog ? line.catalogItemId ?? '' : '',
        superCategoryId: line.superCategoryId ?? '',
        catalogCategoryFilter: '',
        catalogSearch: '',
        label: line.label,
        description: line.description ?? '',
        unit: line.unit,
        unitPrice: line.unitPrice.toString(),
        quantity: line.quantity.toString(),
        extraFee: line.extraFee?.toString() ?? '',
        internalNote: line.internalNote ?? '',
        hidePrice: Boolean(line.hidePrice),
        styleBold: line.styleBold ?? true,
        styleColor: line.styleColor ?? '',
      };
    });
    setLines(editLines.length > 0 ? editLines : [createFreeLine()]);
    setInitializedId(estimate.id);
    setNote(estimate.notes ?? '');
    setSubject(estimate.title ?? '');
    setObjectComment(estimate.objectComment ?? '');
    setIssueDate(formatDateInput(estimate.issueDate));
    setSubcontractAmount(
      estimate.subcontractAmount !== undefined ? estimate.subcontractAmount.toString() : '',
    );
    setDiscountPercent(
      estimate.discountPercent !== undefined ? estimate.discountPercent.toString() : '',
    );
    setShowValidation(false);
  }, [isEditing, estimate, catalogMap, catalog.length, initializedId]);

  useEffect(() => {
    if (isEditing) {
      return;
    }
    if (lines.length === 0) {
      if (catalog.length > 0) {
        const firstId = sortedCatalog[0]?.id ?? catalog[0].id;
        setLines([createCatalogLine(firstId)]);
      } else {
        setLines([createFreeLine()]);
      }
      setShowValidation(false);
      return;
    }
    if (catalog.length > 0 && lines.length === 1 && isBlankFreeLine(lines[0])) {
      const firstId = sortedCatalog[0]?.id ?? catalog[0].id;
      setLines([createCatalogLine(firstId)]);
      setShowValidation(false);
    }
  }, [catalog, sortedCatalog, isEditing, lines]);

  useEffect(() => {
    if (!isEditing) {
      setNote('');
      setSubject('');
      setIssueDate('');
      setSubcontractAmount('');
      setDiscountPercent('');
    }
  }, [isEditing]);

  const preview = useMemo(() => {
    const invalidLineIds = new Set<string>();
    const normalizedLines: NormalizedLine[] = [];
    const lineTotals: Record<string, number | null> = {};

    lines.forEach((line) => {
      const quantity = parseNumber(line.quantity);
      if (!quantity || quantity <= 0) {
        invalidLineIds.add(line.id);
        lineTotals[line.id] = null;
        return;
      }

      const extraFeeRaw = line.extraFee ?? '';
      const internalNote = line.internalNote.trim() || undefined;

      if (line.kind === 'catalog') {
        const item = catalogMap.get(line.catalogItemId);
        if (!item) {
          invalidLineIds.add(line.id);
          lineTotals[line.id] = null;
          return;
        }
        const hidePrice = Boolean(item.hidePrice);
        const extraFeeParsed = hidePrice ? 0 : extraFeeRaw.trim() ? parseNumber(extraFeeRaw) : 0;
        if (!hidePrice && extraFeeRaw.trim() && (extraFeeParsed === null || extraFeeParsed < 0)) {
          invalidLineIds.add(line.id);
          lineTotals[line.id] = null;
          return;
        }
        const extraFee = extraFeeParsed ?? 0;
        const total = hidePrice ? 0 : item.unitPrice * quantity + extraFee;
        lineTotals[line.id] = hidePrice ? null : total;
        normalizedLines.push({
          catalogItemId: item.id,
          label: item.label,
          description: item.description ?? undefined,
          unit: item.unit,
          unitPrice: hidePrice ? 0 : item.unitPrice,
          quantity,
          extraFee,
          hidePrice,
          internalNote,
        });
        return;
      }

      const label = line.label.trim();
      const description = line.description.trim();
      const hidePrice = line.hidePrice;
      if (!label) {
        invalidLineIds.add(line.id);
        lineTotals[line.id] = null;
        return;
      }
      if (hidePrice) {
        lineTotals[line.id] = null;
        normalizedLines.push({
          label,
          description: description || undefined,
          superCategoryId: line.superCategoryId || undefined,
          unit: line.unit,
          unitPrice: 0,
          quantity,
          extraFee: 0,
          hidePrice,
          styleBold: line.styleBold,
          styleColor: line.styleColor || undefined,
          internalNote,
        });
        return;
      }

      const unitPriceValue = parseNumber(line.unitPrice);
      if (unitPriceValue === null || unitPriceValue < 0) {
        invalidLineIds.add(line.id);
        lineTotals[line.id] = null;
        return;
      }

      const extraFeeParsed = extraFeeRaw.trim() ? parseNumber(extraFeeRaw) : 0;
      if (extraFeeRaw.trim() && (extraFeeParsed === null || extraFeeParsed < 0)) {
        invalidLineIds.add(line.id);
        lineTotals[line.id] = null;
        return;
      }
      const extraFee = extraFeeParsed ?? 0;
      const total = unitPriceValue * quantity + extraFee;
      lineTotals[line.id] = total;
      normalizedLines.push({
        label,
        description: description || undefined,
        superCategoryId: line.superCategoryId || undefined,
        unit: line.unit,
        unitPrice: unitPriceValue,
        quantity,
        extraFee,
        hidePrice,
        styleBold: line.styleBold,
        styleColor: line.styleColor || undefined,
        internalNote,
      });
    });

    const totalHTBeforeDiscount = normalizedLines.reduce((acc, line) => {
      if (line.hidePrice) {
        return acc;
      }
      return acc + line.unitPrice * line.quantity + (line.extraFee ?? 0);
    }, 0);
    const discountValue = discountPercent.trim() ? parseNumber(discountPercent) : 0;
    const discountValid =
      discountValue !== null &&
      Number.isFinite(discountValue) &&
      discountValue >= 0 &&
      discountValue <= 100;
    const appliedDiscount = discountValid ? discountValue ?? 0 : 0;
    const discountAmount = Math.round(totalHTBeforeDiscount * (appliedDiscount / 100) * 100) / 100;
    const totalHTAfterDiscount =
      Math.round((totalHTBeforeDiscount - discountAmount) * 100) / 100;
    const totalTTC = Math.round(totalHTAfterDiscount * (1 + TVA_RATE) * 100) / 100;

    return {
      invalidLineIds,
      normalizedLines,
      lineTotals,
      totalHTBeforeDiscount,
      totalHTAfterDiscount,
      discountPercent: appliedDiscount,
      discountValid,
      discountAmount,
      totalTTC,
    };
  }, [lines, catalogMap, discountPercent]);

  const handleDownloadPdf = async () => {
    if (!estimate) {
      return;
    }
    setPdfError(null);
    setIsDownloading(true);
    try {
      const blob = await ApiClient.getEstimatePdf(estimate.id);
      downloadBlob(blob, `devis-${estimate.reference}.pdf`);
    } catch (error) {
      setPdfError(getErrorMessage(error, 'Export PDF impossible.'));
    } finally {
      setIsDownloading(false);
    }
  };

  const hasInvalidLines = preview.invalidLineIds.size > 0;

  const handleLineChange = (lineId: string, patch: Partial<LineInput>) => {
    setLines((current) => current.map((line) => (line.id === lineId ? { ...line, ...patch } : line)));
  };

  const handleRemoveLine = (lineId: string) => {
    setLines((current) => current.filter((line) => line.id !== lineId));
  };

  const handleAddCatalogLine = () => {
    const firstId = sortedCatalog[0]?.id ?? catalog[0]?.id;
    setLines((current) => [...current, createCatalogLine(firstId)]);
  };

  const handleAddFreeLine = () => {
    setLines((current) => [...current, createFreeLine()]);
  };

  const handleMoveLine = (lineId: string, direction: -1 | 1) => {
    setLines((current) => {
      const index = current.findIndex((line) => line.id === lineId);
      if (index === -1) {
        return current;
      }
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) {
        return current;
      }
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(nextIndex, 0, moved);
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setShowValidation(true);
    if (!organizationId) {
      setErrorMessage('Selectionnez une organisation.');
      return;
    }
    if (preview.normalizedLines.length === 0) {
      setErrorMessage('Ajoutez au moins une ligne valide.');
      return;
    }
    if (hasInvalidLines) {
      setErrorMessage('Certaines lignes sont incompletes.');
      return;
    }

    const subcontractValue = subcontractAmount.trim() ? parseNumber(subcontractAmount) : 0;
    if (subcontractValue === null || subcontractValue < 0) {
      setErrorMessage('Le montant de sous-traitance est invalide.');
      return;
    }
    const discountValue = discountPercent.trim() ? parseNumber(discountPercent) : 0;
    if (
      discountValue === null ||
      discountValue < 0 ||
      discountValue > 100
    ) {
      setErrorMessage('Le pourcentage de remise est invalide.');
      return;
    }
    const issueDateValue = issueDate.trim() ? issueDate : undefined;
    const objectCommentValue = objectComment.trim();

    const resolvedTitle = subject.trim() || buildTitle(preview.normalizedLines);
    setIsSubmitting(true);
    try {
      if (editingId) {
        await updateEstimate({
          id: editingId,
          data: {
            title: resolvedTitle,
            objectComment: objectCommentValue || undefined,
            notes: note,
            lines: preview.normalizedLines,
            subcontractAmount: subcontractValue,
            issueDate: issueDateValue,
            discountPercent: discountValue ?? 0,
          },
        });
      } else {
        await createEstimate({
          organizationId,
          title: resolvedTitle,
          objectComment: objectCommentValue || undefined,
          notes: note,
          lines: preview.normalizedLines,
          subcontractAmount: subcontractValue,
          issueDate: issueDateValue,
          discountPercent: discountValue ?? 0,
        });
      }
      navigate('/estimates');
    } catch (error) {
      const fallback = editingId
        ? 'Erreur lors de la mise a jour du devis.'
        : 'Erreur lors de la creation du devis.';
      setErrorMessage(getErrorMessage(error, fallback));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isEditing && (isLoading || ordersLoading)) {
    return <p>Chargement du devis...</p>;
  }

  if (isEditing && isLocked) {
    return (
      <section>
        <h2>Edition devis</h2>
        <p>Ce devis a deja ete converti en commande. L'edition est verrouillee.</p>
        <button type="button" onClick={() => navigate('/estimates')} style={ctaButtonStyle}>
          Retour a la liste
        </button>
      </section>
    );
  }

  if (isEditing && !estimate) {
    return (
      <section>
        <h2>Edition devis</h2>
        <p>Devis introuvable.</p>
        <button type="button" onClick={() => navigate('/estimates')} style={ctaButtonStyle}>
          Retour a la liste
        </button>
      </section>
    );
  }

  return (
    <section>
      <header style={headerStyle}>
        <div>
          <h2>{isEditing ? 'Edition devis' : 'Nouveau devis'}</h2>
          <p>{isEditing ? `Devis ${estimate?.reference ?? ''}` : 'Creez un nouveau devis.'}</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {isEditing && estimate ? (
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isDownloading}
              style={isDownloading ? ctaButtonDisabledStyle : ctaButtonStyle}
            >
              {isDownloading ? 'Export...' : 'Exporter PDF'}
            </button>
          ) : null}
          <button type="button" onClick={() => navigate('/estimates')} style={ctaButtonStyle}>
            Retour a la liste
          </button>
        </div>
      </header>

      {pdfError ? <p style={{ color: '#b91c1c' }}>{pdfError}</p> : null}

      {isEditing && estimate ? (
        <div style={editingBannerStyle}>
          <strong>
            Devis {estimate.reference} - v{estimate.version}
          </strong>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
        <div style={infoCardStyle}>
          <label style={{ maxWidth: 320 }}>
            Organisation
            <select
              value={organizationId}
              onChange={(event) => setOrganizationId(event.target.value)}
              disabled={isEditing}
            >
              <option value="">Selectionner</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ maxWidth: 220 }}>
            Date du devis
            <input
              type="date"
              value={issueDate}
              onChange={(event) => setIssueDate(event.target.value)}
            />
          </label>
          <label style={{ maxWidth: 520 }}>
            Objet
            <input
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder="Ex: Proposition scan 3D"
            />
          </label>
          <label style={{ maxWidth: 520 }}>
            Commentaire (visible sur devis)
            <textarea
              value={objectComment}
              onChange={(event) => setObjectComment(event.target.value)}
              rows={2}
              placeholder="Ce commentaire s'affichera sous l'objet sur le devis et la facture."
            />
          </label>
          <label style={{ maxWidth: 520 }}>
            Notes
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={4}
              placeholder="Notes internes (affichees en fin de devis apres les articles)."
            />
          </label>
        </div>
        <div style={infoCardStyle}>
          <label style={{ maxWidth: 240 }}>
            Sous-traitance (EUR)
            <input
              type="number"
              min="0"
              step="0.01"
              value={subcontractAmount}
              onChange={(event) => setSubcontractAmount(event.target.value)}
              placeholder="Montant hors total"
            />
          </label>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          {lines.map((line, index) => {
            const isInvalid = showValidation && preview.invalidLineIds.has(line.id);
            const lineTotal = preview.lineTotals[line.id];
            const catalogItem = line.kind === 'catalog' ? catalogMap.get(line.catalogItemId) : undefined;
            const lineCatalog = filterCatalogItems(
              line.catalogCategoryFilter,
              line.catalogSearch,
            );
            const catalogOptions =
              line.kind === 'catalog'
                ? (() => {
                    if (catalogItem && !lineCatalog.some((item) => item.id === catalogItem.id)) {
                      return [catalogItem, ...lineCatalog];
                    }
                    return lineCatalog;
                  })()
                : [];

            return (
              <div
                key={line.id}
                style={{
                  ...lineCardStyle,
                  border: isInvalid ? '1px solid #fecaca' : '1px solid #e2e8f0',
                  background: isInvalid ? '#fef2f2' : '#fff',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <strong>Ligne {index + 1}</strong>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => handleMoveLine(line.id, -1)}
                      disabled={index === 0}
                    >
                      Monter
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveLine(line.id, 1)}
                      disabled={index === lines.length - 1}
                    >
                      Descendre
                    </button>
                    <button type="button" onClick={() => handleRemoveLine(line.id)}>
                      Supprimer ligne
                    </button>
                  </div>
                </div>

                {line.kind === 'catalog' ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                      <label>
                        Filtrer par super categorie
                        <select
                          value={line.catalogCategoryFilter}
                          onChange={(event) =>
                            handleLineChange(line.id, {
                              catalogCategoryFilter: event.target.value,
                              catalogItemId: '',
                            })
                          }
                        >
                          <option value="">Toutes</option>
                          {catalogCategories.map((category) => (
                            <option key={category.id} value={category.id}>
                              {category.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label style={{ minWidth: 240 }}>
                        Recherche article (nom ou description)
                        <input
                          value={line.catalogSearch}
                          onChange={(event) =>
                            handleLineChange(line.id, {
                              catalogSearch: event.target.value,
                              catalogItemId: '',
                            })
                          }
                          placeholder="Ex: scan, drone, ortho..."
                        />
                      </label>
                    </div>
                    <label>
                      Article catalogue
                      <select
                        value={line.catalogItemId}
                        onChange={(event) => {
                          const nextId = event.target.value;
                          const nextItem = catalogMap.get(nextId);
                          handleLineChange(line.id, {
                            catalogItemId: nextId,
                            extraFee: nextItem?.hidePrice ? '' : line.extraFee,
                          });
                        }}
                      >
                        <option value="">Selectionner</option>
                        {catalogOptions.map((item) => (
                          <option key={item.id} value={item.id}>
                            {formatCatalogLabel(item)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                      <label>
                        Quantite
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={line.quantity}
                          onChange={(event) => handleLineChange(line.id, { quantity: event.target.value })}
                        />
                      </label>
                      <label>
                        Frais annexes (EUR)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.extraFee}
                          onChange={(event) => handleLineChange(line.id, { extraFee: event.target.value })}
                          disabled={catalogItem?.hidePrice}
                        />
                      </label>
                    </div>
                    <label>
                      Commentaire interne (optionnel)
                      <textarea
                        rows={2}
                        value={line.internalNote}
                        onChange={(event) => handleLineChange(line.id, { internalNote: event.target.value })}
                        placeholder="Non visible dans le devis client."
                      />
                    </label>
                    <div style={lineMetaStyle}>
                      {catalogItem ? (
                        <>
                          Unite : {catalogItem.unit} |{' '}
                          {catalogItem.hidePrice ? 'Sans prix' : `PU : ${catalogItem.unitPrice.toFixed(2)} EUR`}
                        </>
                      ) : (
                        <>Selectionnez un article catalogue.</>
                      )}
                    </div>
                    {catalogItem?.description ? (
                      <div style={lineDescriptionStyle}>{catalogItem.description}</div>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <label>
                      Libelle
                      <input
                        value={line.label}
                        onChange={(event) => handleLineChange(line.id, { label: event.target.value })}
                      />
                    </label>
                    <label>
                      Description (client)
                      <textarea
                        rows={3}
                        value={line.description}
                        onChange={(event) =>
                          handleLineChange(line.id, { description: event.target.value })
                        }
                        placeholder="Visible dans le devis client."
                      />
                    </label>
                    <label style={{ maxWidth: 260 }}>
                      Super categorie
                      <select
                        value={line.superCategoryId}
                        onChange={(event) =>
                          handleLineChange(line.id, { superCategoryId: event.target.value })
                        }
                      >
                        <option value="">Autres</option>
                        {catalogCategories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                      <label>
                        Unite
                        <select
                          value={line.unit}
                          onChange={(event) =>
                            handleLineChange(line.id, { unit: event.target.value as CatalogItem['unit'] })
                          }
                        >
                          {UNIT_OPTIONS.map((unit) => (
                            <option key={unit.value} value={unit.value}>
                              {unit.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 22 }}>
                        <input
                          type="checkbox"
                          checked={line.hidePrice}
                          onChange={(event) =>
                            handleLineChange(line.id, {
                              hidePrice: event.target.checked,
                              unitPrice: event.target.checked ? '' : line.unitPrice,
                              extraFee: event.target.checked ? '' : line.extraFee,
                            })
                          }
                        />
                        Sans prix
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 22 }}>
                        <input
                          type="checkbox"
                          checked={line.styleBold}
                          onChange={(event) => handleLineChange(line.id, { styleBold: event.target.checked })}
                        />
                        Gras
                      </label>
                      <label>
                        Couleur
                        <select
                          value={line.styleColor}
                          onChange={(event) => handleLineChange(line.id, { styleColor: event.target.value })}
                        >
                          {FREE_LINE_COLOR_OPTIONS.map((option) => (
                            <option key={option.value || 'default'} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        PU
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(event) => handleLineChange(line.id, { unitPrice: event.target.value })}
                          disabled={line.hidePrice}
                        />
                      </label>
                      <label>
                        Quantite
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={line.quantity}
                          onChange={(event) => handleLineChange(line.id, { quantity: event.target.value })}
                        />
                      </label>
                      <label>
                        Frais annexes (EUR)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.extraFee}
                          onChange={(event) => handleLineChange(line.id, { extraFee: event.target.value })}
                          disabled={line.hidePrice}
                        />
                      </label>
                    </div>
                    <label>
                      Commentaire interne (optionnel)
                      <textarea
                        rows={2}
                        value={line.internalNote}
                        onChange={(event) => handleLineChange(line.id, { internalNote: event.target.value })}
                        placeholder="Non visible dans le devis client."
                      />
                    </label>
                  </div>
                )}

                <p style={{ margin: 0 }}>
                  Total ligne : {lineTotal === null ? '' : `${lineTotal.toFixed(2)} EUR`}
                </p>
                {isInvalid ? <p style={{ margin: 0, color: '#b91c1c' }}>Ligne incomplete.</p> : null}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleAddCatalogLine}
            disabled={catalog.length === 0}
            style={catalog.length === 0 ? ctaButtonDisabledStyle : ctaButtonStyle}
          >
            Ajouter ligne catalogue
          </button>
          <button type="button" onClick={handleAddFreeLine} style={ctaButtonStyle}>
            Ajouter ligne libre
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            style={isSubmitting ? ctaButtonDisabledStyle : ctaButtonStyle}
          >
            {isEditing ? 'Mettre a jour devis' : 'Creer devis'}
          </button>
        </div>

        {catalog.length === 0 ? <p>Aucun article catalogue disponible.</p> : null}
        {errorMessage ? <p style={{ color: '#b91c1c' }}>{errorMessage}</p> : null}

        <div style={infoCardStyle}>
          <label style={{ maxWidth: 240 }}>
            Remise (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={discountPercent}
              onChange={(event) => setDiscountPercent(event.target.value)}
              placeholder="Ex: 10"
            />
          </label>
        </div>

        <div style={previewCardStyle}>
          <h4>Apercu total</h4>
          {preview.discountPercent > 0 ? (
            <>
              <p>Total HT avant remise : {preview.totalHTBeforeDiscount.toFixed(2)} EUR</p>
              <p>Remise ({preview.discountPercent.toFixed(2).replace('.', ',')}%) : -{preview.discountAmount.toFixed(2)} EUR</p>
              <p>Total HT apres remise : {preview.totalHTAfterDiscount.toFixed(2)} EUR</p>
            </>
          ) : (
            <p>Total HT : {preview.totalHTAfterDiscount.toFixed(2)} EUR</p>
          )}
          <p>Total TTC (TVA 20%) : {preview.totalTTC.toFixed(2)} EUR</p>
          {(() => {
            const parsed = subcontractAmount.trim() ? parseNumber(subcontractAmount) : null;
            if (parsed === null || parsed < 0) {
              return null;
            }
            return <p>Sous-traitance (hors total) : {parsed.toFixed(2)} EUR</p>;
          })()}
        </div>
      </form>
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

const editingBannerStyle: React.CSSProperties = {
  marginBottom: 12,
  padding: 12,
  borderRadius: 10,
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
};

const lineCardStyle: React.CSSProperties = {
  padding: 12,
  borderRadius: 10,
  display: 'grid',
  gap: 8,
};

const infoCardStyle: React.CSSProperties = {
  ...lineCardStyle,
  border: '1px solid #e2e8f0',
  background: '#fff',
};

const lineMetaStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#64748b',
};

const lineDescriptionStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#475569',
  whiteSpace: 'pre-line',
  border: '1px dashed #e2e8f0',
  background: '#f8fafc',
  borderRadius: 8,
  padding: '6px 8px',
};

const previewCardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 10,
  padding: 12,
  border: '1px solid #e2e8f0',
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

const ctaButtonDisabledStyle: React.CSSProperties = {
  ...ctaButtonStyle,
  opacity: 0.6,
  cursor: 'not-allowed',
  boxShadow: 'none',
};
