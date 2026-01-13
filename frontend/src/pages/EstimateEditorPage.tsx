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
  label: string;
  unit: CatalogItem['unit'];
  unitPrice: string;
  quantity: string;
};

type NormalizedLine = {
  catalogItemId?: string;
  label: string;
  unit: CatalogItem['unit'];
  unitPrice: number;
  quantity: number;
};

const UNIT_OPTIONS = [
  { value: 'FORFAIT', label: 'Forfait' },
  { value: 'M2', label: 'M2' },
  { value: 'HECTARE', label: 'Hectare' },
] as const;

const TVA_RATE = 0.2;

const createLineId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const createCatalogLine = (catalogItemId?: string): LineInput => ({
  id: createLineId(),
  kind: 'catalog',
  catalogItemId: catalogItemId ?? '',
  label: '',
  unit: 'FORFAIT',
  unitPrice: '',
  quantity: '1',
});

const createFreeLine = (): LineInput => ({
  id: createLineId(),
  kind: 'free',
  catalogItemId: '',
  label: '',
  unit: 'FORFAIT',
  unitPrice: '',
  quantity: '1',
});

const isBlankFreeLine = (line: LineInput) =>
  line.kind === 'free' &&
  !line.catalogItemId &&
  !line.label.trim() &&
  !line.unitPrice.trim() &&
  line.quantity.trim() === '1';

const parseNumber = (value: string) => {
  if (!value.trim()) {
    return null;
  }
  const normalized = value.replace(',', '.');
  const result = Number(normalized);
  return Number.isFinite(result) ? result : null;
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
  const [status, setStatus] = useState('DRAFT');
  const [note, setNote] = useState('');
  const [subject, setSubject] = useState('');

  const estimate = editingId ? estimates.find((item) => item.id === editingId) : undefined;
  const isLocked = Boolean(editingId && orders.some((order) => order.estimateId === editingId));
  const catalogMap = useMemo(() => new Map(catalog.map((item) => [item.id, item])), [catalog]);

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
        label: line.label,
        unit: line.unit,
        unitPrice: line.unitPrice.toString(),
        quantity: line.quantity.toString(),
      };
    });
    setLines(editLines.length > 0 ? editLines : [createFreeLine()]);
    setInitializedId(estimate.id);
    setStatus(estimate.status);
    setNote(estimate.notes ?? '');
    setSubject(estimate.title ?? '');
    setShowValidation(false);
  }, [isEditing, estimate, catalogMap, catalog.length, initializedId]);

  useEffect(() => {
    if (isEditing) {
      return;
    }
    if (lines.length === 0) {
      if (catalog.length > 0) {
        setLines([createCatalogLine(catalog[0].id)]);
      } else {
        setLines([createFreeLine()]);
      }
      setShowValidation(false);
      return;
    }
    if (catalog.length > 0 && lines.length === 1 && isBlankFreeLine(lines[0])) {
      setLines([createCatalogLine(catalog[0].id)]);
      setShowValidation(false);
    }
  }, [catalog, isEditing, lines]);

  useEffect(() => {
    if (!isEditing) {
      setStatus('DRAFT');
      setNote('');
      setSubject('');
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

      if (line.kind === 'catalog') {
        const item = catalogMap.get(line.catalogItemId);
        if (!item) {
          invalidLineIds.add(line.id);
          lineTotals[line.id] = null;
          return;
        }
        const total = item.unitPrice * quantity;
        lineTotals[line.id] = total;
        normalizedLines.push({
          catalogItemId: item.id,
          label: item.label,
          unit: item.unit,
          unitPrice: item.unitPrice,
          quantity,
        });
        return;
      }

      const label = line.label.trim();
      const unitPrice = parseNumber(line.unitPrice);
      if (!label || unitPrice === null || unitPrice < 0) {
        invalidLineIds.add(line.id);
        lineTotals[line.id] = null;
        return;
      }
      const total = unitPrice * quantity;
      lineTotals[line.id] = total;
      normalizedLines.push({
        label,
        unit: line.unit,
        unitPrice,
        quantity,
      });
    });

    const totalHT = normalizedLines.reduce((acc, line) => acc + line.unitPrice * line.quantity, 0);
    const totalTTC = Math.round(totalHT * (1 + TVA_RATE) * 100) / 100;

    return {
      invalidLineIds,
      normalizedLines,
      lineTotals,
      totalHT,
      totalTTC,
    };
  }, [lines, catalogMap]);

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
    setLines((current) => [...current, createCatalogLine(catalog[0]?.id)]);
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

    const resolvedTitle = subject.trim() || buildTitle(preview.normalizedLines);
    setIsSubmitting(true);
    try {
      if (editingId) {
        await updateEstimate({
          id: editingId,
          data: {
            title: resolvedTitle,
            status,
            notes: note,
            lines: preview.normalizedLines,
          },
        });
      } else {
        await createEstimate({
          organizationId,
          title: resolvedTitle,
          status,
          notes: note,
          lines: preview.normalizedLines,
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
        <button type="button" onClick={() => navigate('/estimates')}>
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
        <button type="button" onClick={() => navigate('/estimates')}>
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
            <button type="button" onClick={handleDownloadPdf} disabled={isDownloading}>
              {isDownloading ? 'Export...' : 'Exporter PDF'}
            </button>
          ) : null}
          <button type="button" onClick={() => navigate('/estimates')}>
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
        <label style={{ maxWidth: 520 }}>
          Objet
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Ex: Proposition scan 3D"
          />
        </label>
        <label style={{ maxWidth: 240 }}>
          Statut
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="DRAFT">Brouillon</option>
            <option value="SENT">Envoye</option>
            <option value="ACCEPTED">Accepte</option>
            <option value="REJECTED">Refuse</option>
            <option value="ARCHIVED">Archive</option>
          </select>
        </label>
        <label style={{ maxWidth: 520 }}>
          Notes
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={4}
            placeholder="Notes internes ou conditions particulieres."
          />
        </label>

        <div style={{ display: 'grid', gap: 12 }}>
          {lines.map((line, index) => {
            const isInvalid = showValidation && preview.invalidLineIds.has(line.id);
            const lineTotal = preview.lineTotals[line.id];
            const catalogItem = line.kind === 'catalog' ? catalogMap.get(line.catalogItemId) : undefined;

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
                    <label>
                      Article catalogue
                      <select
                        value={line.catalogItemId}
                        onChange={(event) => handleLineChange(line.id, { catalogItemId: event.target.value })}
                      >
                        <option value="">Selectionner</option>
                        {catalog.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </select>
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
                    <div style={lineMetaStyle}>
                      {catalogItem ? (
                        <>
                          Unite : {catalogItem.unit} | PU : {catalogItem.unitPrice.toFixed(2)} EUR
                        </>
                      ) : (
                        <>Selectionnez un article catalogue.</>
                      )}
                    </div>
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
                      <label>
                        PU
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(event) => handleLineChange(line.id, { unitPrice: event.target.value })}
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
                    </div>
                  </div>
                )}

                <p style={{ margin: 0 }}>
                  Total ligne : {lineTotal === null ? '-' : `${lineTotal.toFixed(2)} EUR`}
                </p>
                {isInvalid ? <p style={{ margin: 0, color: '#b91c1c' }}>Ligne incomplete.</p> : null}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" onClick={handleAddCatalogLine} disabled={catalog.length === 0}>
            Ajouter ligne catalogue
          </button>
          <button type="button" onClick={handleAddFreeLine}>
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

        <div style={previewCardStyle}>
          <h4>Apercu total</h4>
          <p>Total HT : {preview.totalHT.toFixed(2)} EUR</p>
          <p>Total TTC (TVA 20%) : {preview.totalTTC.toFixed(2)} EUR</p>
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

const lineMetaStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#64748b',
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
