import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiClient } from '@/lib/api';
import type { CatalogItem } from '@/lib/types';

const UNIT_OPTIONS = [
  { value: 'FORFAIT', label: 'Forfait' },
  { value: 'M2', label: 'M2' },
  { value: 'HECTARE', label: 'Hectare' },
] as const;

type CatalogFormState = {
  label: string;
  description: string;
  unit: CatalogItem['unit'];
  unitPrice: string;
};

const emptyForm: CatalogFormState = {
  label: '',
  description: '',
  unit: 'FORFAIT',
  unitPrice: '',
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

export function CatalogPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<CatalogFormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<CatalogFormState>(emptyForm);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { data: catalog = [], isLoading } = useQuery({
    queryKey: ['catalog'],
    queryFn: () => ApiClient.getCatalog(),
  });

  const createItem = useMutation({
    mutationFn: (payload: Omit<CatalogItem, 'id'>) => ApiClient.createCatalogItem(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog'] }),
  });
  const updateItem = useMutation({
    mutationFn: (payload: { id: string; data: Partial<Omit<CatalogItem, 'id'>> }) =>
      ApiClient.updateCatalogItem(payload.id, payload.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog'] }),
  });
  const deleteItem = useMutation({
    mutationFn: (id: string) => ApiClient.deleteCatalogItem(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog'] }),
  });

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (!form.label.trim() || form.unitPrice.trim() === '') {
      setErrorMessage('Merci de renseigner un article et un tarif.');
      return;
    }
    const unitPrice = Number(form.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setErrorMessage('Tarif invalide.');
      return;
    }
    const payload: Omit<CatalogItem, 'id'> = {
      label: form.label.trim(),
      description: form.description.trim() || undefined,
      unit: form.unit,
      unitPrice,
    };
    try {
      await createItem.mutateAsync(payload);
      setForm(emptyForm);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Erreur lors de la creation de l\'article.'));
    }
  };

  const handleEdit = (item: CatalogItem) => {
    setEditingId(item.id);
    setEditForm({
      label: item.label,
      description: item.description ?? '',
      unit: item.unit,
      unitPrice: item.unitPrice.toString(),
    });
  };

  const handleUpdate = async () => {
    setErrorMessage(null);
    if (!editingId || !editForm.label.trim() || editForm.unitPrice.trim() === '') {
      setErrorMessage('Merci de renseigner un article et un tarif.');
      return;
    }
    const unitPrice = Number(editForm.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setErrorMessage('Tarif invalide.');
      return;
    }
    try {
      await updateItem.mutateAsync({
        id: editingId,
        data: {
          label: editForm.label.trim(),
          description: editForm.description.trim() || undefined,
          unit: editForm.unit,
          unitPrice,
        },
      });
      setEditingId(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Erreur lors de la mise a jour.'));
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMessage(null);
    const confirmed = window.confirm('Supprimer cet article ?');
    if (!confirmed) {
      return;
    }
    try {
      await deleteItem.mutateAsync(id);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Suppression impossible.'));
    }
  };

  if (isLoading) {
    return <p>Chargement du catalogue...</p>;
  }

  return (
    <section>
      <h2>Catalogue d'articles</h2>

      {errorMessage ? <p style={{ color: '#b91c1c' }}>{errorMessage}</p> : null}

      <form onSubmit={handleCreate} style={{ display: 'grid', gap: 12, marginBottom: 20, maxWidth: 640 }}>
        <div style={{ display: 'grid', gap: 8 }}>
          <label>
            Article
            <input
              value={form.label}
              onChange={(event) => setForm((prev) => ({ ...prev, label: event.target.value }))}
              required
            />
          </label>
          <label>
            Description
            <input
              value={form.description}
              onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
            />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label>
            Unite
            <select
              value={form.unit}
              onChange={(event) => setForm((prev) => ({ ...prev, unit: event.target.value as CatalogItem['unit'] }))}
            >
              {UNIT_OPTIONS.map((unit) => (
                <option key={unit.value} value={unit.value}>
                  {unit.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tarif HT
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.unitPrice}
              onChange={(event) => setForm((prev) => ({ ...prev, unitPrice: event.target.value }))}
              required
            />
          </label>
          <button type="submit" disabled={createItem.isPending}>
            Ajouter
          </button>
        </div>
      </form>

      <table style={{ width: '100%', background: '#fff', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={cell}>Article</th>
            <th style={cell}>Description</th>
            <th style={cell}>Unite</th>
            <th style={cell}>Tarif HT</th>
            <th style={cell}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {catalog.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <tr key={item.id}>
                <td style={cell}>
                  {isEditing ? (
                    <input
                      value={editForm.label}
                      onChange={(event) => setEditForm((prev) => ({ ...prev, label: event.target.value }))}
                    />
                  ) : (
                    item.label
                  )}
                </td>
                <td style={cell}>
                  {isEditing ? (
                    <input
                      value={editForm.description}
                      onChange={(event) => setEditForm((prev) => ({ ...prev, description: event.target.value }))}
                    />
                  ) : (
                    item.description ?? '-'
                  )}
                </td>
                <td style={cell}>
                  {isEditing ? (
                    <select
                      value={editForm.unit}
                      onChange={(event) =>
                        setEditForm((prev) => ({ ...prev, unit: event.target.value as CatalogItem['unit'] }))
                      }
                    >
                      {UNIT_OPTIONS.map((unit) => (
                        <option key={unit.value} value={unit.value}>
                          {unit.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    UNIT_OPTIONS.find((unit) => unit.value === item.unit)?.label ?? item.unit
                  )}
                </td>
                <td style={cell}>
                  {isEditing ? (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editForm.unitPrice}
                      onChange={(event) => setEditForm((prev) => ({ ...prev, unitPrice: event.target.value }))}
                    />
                  ) : (
                    `${item.unitPrice.toFixed(2)} EUR`
                  )}
                </td>
                <td style={cell}>
                  {isEditing ? (
                    <>
                      <button type="button" onClick={handleUpdate} disabled={updateItem.isPending}>
                        Enregistrer
                      </button>
                      <button type="button" onClick={() => setEditingId(null)}>
                        Annuler
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => handleEdit(item)}>
                        Modifier
                      </button>
                      <button type="button" onClick={() => handleDelete(item.id)} disabled={deleteItem.isPending}>
                        Supprimer
                      </button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const cell: React.CSSProperties = {
  padding: '10px 8px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
};
