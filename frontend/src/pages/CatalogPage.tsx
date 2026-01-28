import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiClient } from '@/lib/api';
import type { CatalogCategory, CatalogItem } from '@/lib/types';

const UNIT_OPTIONS = [
  { value: 'FORFAIT', label: 'Forfait' },
  { value: 'M2', label: 'M2' },
  { value: 'HECTARE', label: 'Hectare' },
  { value: 'DAY', label: 'Jour' },
] as const;

type CatalogFormState = {
  label: string;
  categoryId: string;
  description: string;
  unit: CatalogItem['unit'];
  unitPrice: string;
  hidePrice: boolean;
  starRating: string;
};

const emptyForm: CatalogFormState = {
  label: '',
  categoryId: '',
  description: '',
  unit: 'FORFAIT',
  unitPrice: '',
  hidePrice: false,
  starRating: '0',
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

const clampStarRating = (value: string) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.min(Math.max(Math.round(parsed), 0), 5);
};

const formatStars = (value?: number) => {
  const count = value ?? 0;
  return count > 0 ? '*'.repeat(count) : '-';
};

const CATALOG_SECTION_STORAGE_KEY = 'catalog-sections-collapsed';

export function CatalogPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<CatalogFormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<CatalogFormState>(emptyForm);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editCategoryName, setEditCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') {
      return {};
    }
    try {
      const raw = window.localStorage.getItem(CATALOG_SECTION_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const { data: catalog = [], isLoading: isCatalogLoading } = useQuery({
    queryKey: ['catalog'],
    queryFn: () => ApiClient.getCatalog(),
  });
  const { data: categories = [], isLoading: isCategoriesLoading } = useQuery({
    queryKey: ['catalog-categories'],
    queryFn: () => ApiClient.getCatalogCategories(),
  });
  const isLoading = isCatalogLoading || isCategoriesLoading;
  const hasCategories = categories.length > 0;
  const categoryMap = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  );
  const itemsByCategory = useMemo(() => {
    const grouped = new Map<string, CatalogItem[]>();
    categories.forEach((category) => grouped.set(category.id, []));
    const uncategorized: CatalogItem[] = [];
    catalog.forEach((item) => {
      if (item.categoryId && grouped.has(item.categoryId)) {
        grouped.get(item.categoryId)?.push(item);
      } else {
        uncategorized.push(item);
      }
    });
    return { grouped, uncategorized };
  }, [catalog, categories]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CATALOG_SECTION_STORAGE_KEY, JSON.stringify(collapsedSections));
    } catch {
      // no-op
    }
  }, [collapsedSections]);

  const toggleSection = (sectionId: string) => {
    setCollapsedSections((current) => ({
      ...current,
      [sectionId]: !current[sectionId],
    }));
  };

  const createItem = useMutation({
    mutationFn: (payload: {
      label: string;
      description?: string;
      categoryId: string;
      unit: CatalogItem['unit'];
      unitPrice: number;
      hidePrice?: boolean;
      starRating?: number;
    }) => ApiClient.createCatalogItem(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog'] }),
  });
  const createCategory = useMutation({
    mutationFn: (payload: { name: string }) => ApiClient.createCatalogCategory(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog-categories'] }),
  });
  const updateCategory = useMutation({
    mutationFn: (payload: { id: string; name: string }) =>
      ApiClient.updateCatalogCategory(payload.id, { name: payload.name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog-categories'] }),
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
  const duplicateItem = useMutation({
    mutationFn: (id: string) => ApiClient.duplicateCatalogItem(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog'] }),
  });

  const handleCreateCategory = async (event: FormEvent) => {
    event.preventDefault();
    setCategoryError(null);
    const name = categoryName.trim();
    if (!name) {
      setCategoryError('Merci de saisir une super categorie.');
      return;
    }
    try {
      await createCategory.mutateAsync({ name });
      setCategoryName('');
    } catch (error) {
      setCategoryError(getErrorMessage(error, 'Erreur lors de la creation de la super categorie.'));
    }
  };

  const handleEditCategory = (category: CatalogCategory) => {
    setEditingCategoryId(category.id);
    setEditCategoryName(category.name);
  };

  const handleUpdateCategory = async () => {
    if (!editingCategoryId) {
      return;
    }
    setCategoryError(null);
    const name = editCategoryName.trim();
    if (!name) {
      setCategoryError('Merci de saisir une super categorie.');
      return;
    }
    try {
      await updateCategory.mutateAsync({ id: editingCategoryId, name });
      setEditingCategoryId(null);
      setEditCategoryName('');
    } catch (error) {
      setCategoryError(getErrorMessage(error, 'Erreur lors de la mise a jour.'));
    }
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (!form.label.trim() || !form.categoryId) {
      setErrorMessage('Merci de renseigner un article et une super categorie.');
      return;
    }
    const hidePrice = form.hidePrice;
    if (!hidePrice && form.unitPrice.trim() === '') {
      setErrorMessage('Merci de renseigner un tarif.');
      return;
    }
    const unitPrice = hidePrice ? 0 : Number(form.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setErrorMessage('Tarif invalide.');
      return;
    }
    const payload = {
      label: form.label.trim(),
      categoryId: form.categoryId,
      description: form.description.trim() || undefined,
      unit: form.unit,
      unitPrice,
      hidePrice: hidePrice || undefined,
      starRating: clampStarRating(form.starRating),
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
      categoryId: item.categoryId ?? '',
      description: item.description ?? '',
      unit: item.unit,
      unitPrice: item.unitPrice.toString(),
      hidePrice: Boolean(item.hidePrice),
      starRating: (item.starRating ?? 0).toString(),
    });
  };

  const handleUpdate = async () => {
    setErrorMessage(null);
    if (!editingId || !editForm.label.trim() || !editForm.categoryId) {
      setErrorMessage('Merci de renseigner un article et une super categorie.');
      return;
    }
    const hidePrice = editForm.hidePrice;
    if (!hidePrice && editForm.unitPrice.trim() === '') {
      setErrorMessage('Merci de renseigner un tarif.');
      return;
    }
    const unitPrice = hidePrice ? 0 : Number(editForm.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setErrorMessage('Tarif invalide.');
      return;
    }
    try {
      await updateItem.mutateAsync({
        id: editingId,
        data: {
          label: editForm.label.trim(),
          categoryId: editForm.categoryId,
          description: editForm.description.trim() || undefined,
          unit: editForm.unit,
          unitPrice,
          hidePrice,
          starRating: clampStarRating(editForm.starRating),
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

  const handleDuplicate = async (item: CatalogItem) => {
    setErrorMessage(null);
    setDuplicatingId(item.id);
    try {
      await duplicateItem.mutateAsync(item.id);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Duplication impossible.'));
    } finally {
      setDuplicatingId(null);
    }
  };

  if (isLoading) {
    return <p>Chargement du catalogue...</p>;
  }

  return (
    <section>
      <h2>Catalogue d'articles</h2>

      <div style={formStackStyle}>
        <div style={formCardStyle}>
          <h3 style={{ margin: 0 }}>Super categories</h3>
          {categoryError ? <p style={{ color: '#b91c1c', margin: 0 }}>{categoryError}</p> : null}
          <form onSubmit={handleCreateCategory} style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label>
              Nom
              <input
                value={categoryName}
                onChange={(event) => setCategoryName(event.target.value)}
                placeholder="Ex: Scan 3D"
                required
              />
            </label>
            <button type="submit" disabled={createCategory.isPending}>
              Ajouter
            </button>
          </form>
          {categories.length === 0 ? (
            <p style={{ margin: 0, color: '#64748b' }}>Aucune super categorie creee.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {categories.map((category) => {
                const isEditing = editingCategoryId === category.id;
                return (
                  <div key={category.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {isEditing ? (
                      <>
                        <input
                          value={editCategoryName}
                          onChange={(event) => setEditCategoryName(event.target.value)}
                        />
                        <button type="button" onClick={handleUpdateCategory} disabled={updateCategory.isPending}>
                          Valider
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategoryId(null);
                            setEditCategoryName('');
                          }}
                        >
                          Annuler
                        </button>
                      </>
                    ) : (
                      <>
                        <strong>{category.name}</strong>
                        <button type="button" onClick={() => handleEditCategory(category)}>
                          Modifier
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {!hasCategories ? (
            <p style={{ margin: 0, color: '#64748b' }}>
              Creez au moins une super categorie avant d'ajouter un article.
            </p>
          ) : null}
        </div>

        <div style={formCardStyle}>
          <h3 style={{ margin: 0 }}>Nouvel article</h3>
          {errorMessage ? <p style={{ color: '#b91c1c', margin: 0 }}>{errorMessage}</p> : null}
          <form onSubmit={handleCreate} style={{ display: 'grid', gap: 12 }}>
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
                <textarea
                  value={form.description}
                  onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                  rows={3}
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label>
                Super categorie
                <select
                  value={form.categoryId}
                  onChange={(event) => setForm((prev) => ({ ...prev, categoryId: event.target.value }))}
                  disabled={!hasCategories}
                >
                  <option value="">Selectionner</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Unite
                <select
                  value={form.unit}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, unit: event.target.value as CatalogItem['unit'] }))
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
                Etoiles
                <select
                  value={form.starRating}
                  onChange={(event) => setForm((prev) => ({ ...prev, starRating: event.target.value }))}
                >
                  {[0, 1, 2, 3, 4, 5].map((value) => (
                    <option key={value} value={value.toString()}>
                      {value}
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
                  disabled={form.hidePrice}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 22 }}>
                <input
                  type="checkbox"
                  checked={form.hidePrice}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      hidePrice: event.target.checked,
                      unitPrice: event.target.checked ? '' : prev.unitPrice,
                    }))
                  }
                />
                Sans prix
              </label>
              <button type="submit" disabled={createItem.isPending || !hasCategories}>
                Ajouter
              </button>
            </div>
          </form>
        </div>
      </div>

      {categories.length === 0 && catalog.length === 0 ? (
        <p>Aucun article catalogue disponible.</p>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          {categories.map((category) => {
            const items = itemsByCategory.grouped.get(category.id) ?? [];
            const isCollapsed = collapsedSections[category.id] ?? false;
            return (
              <div key={category.id} style={sectionCardStyle}>
                <div style={sectionHeaderStyle}>
                  <strong>{category.name}</strong>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <span style={{ color: '#64748b' }}>{items.length}</span>
                    <button type="button" onClick={() => toggleSection(category.id)}>
                      {isCollapsed ? 'Deplier' : 'Replier'}
                    </button>
                  </div>
                </div>
                {isCollapsed ? null : items.length === 0 ? (
                  <p style={{ margin: 0 }}>Aucun article.</p>
                ) : (
                  <table style={tableStyle}>
                    <thead>
                      <tr>
                        <th style={cell}>Article</th>
                        <th style={cell}>Super categorie</th>
                        <th style={cell}>Description</th>
                        <th style={cell}>Unite</th>
                        <th style={cell}>Etoiles</th>
                        <th style={cell}>Tarif HT</th>
                        <th style={cell}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => {
                        const isEditing = editingId === item.id;
                        const categoryName = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
                        return (
                          <tr key={item.id}>
                            <td style={cell}>
                              {isEditing ? (
                                <input
                                  value={editForm.label}
                                  onChange={(event) =>
                                    setEditForm((prev) => ({ ...prev, label: event.target.value }))
                                  }
                                />
                              ) : (
                                item.label
                              )}
                            </td>
                            <td style={cell}>
                              {isEditing ? (
                                <select
                                  value={editForm.categoryId}
                                  onChange={(event) =>
                                    setEditForm((prev) => ({ ...prev, categoryId: event.target.value }))
                                  }
                                >
                                  <option value="">Selectionner</option>
                                  {categories.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                      {entry.name}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                categoryName ?? 'Sans categorie'
                              )}
                            </td>
                            <td style={cell}>
                              {isEditing ? (
                                <textarea
                                  value={editForm.description}
                                  onChange={(event) =>
                                    setEditForm((prev) => ({ ...prev, description: event.target.value }))
                                  }
                                  rows={3}
                                />
                              ) : (
                                <span style={{ whiteSpace: 'pre-line' }}>{item.description ?? '-'}</span>
                              )}
                            </td>
                            <td style={cell}>
                              {isEditing ? (
                                <select
                                  value={editForm.unit}
                                  onChange={(event) =>
                                    setEditForm((prev) => ({
                                      ...prev,
                                      unit: event.target.value as CatalogItem['unit'],
                                    }))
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
                                <select
                                  value={editForm.starRating}
                                  onChange={(event) =>
                                    setEditForm((prev) => ({ ...prev, starRating: event.target.value }))
                                  }
                                >
                                  {[0, 1, 2, 3, 4, 5].map((value) => (
                                    <option key={value} value={value.toString()}>
                                      {value}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                formatStars(item.starRating)
                              )}
                            </td>
                            <td style={cell}>
                              {isEditing ? (
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={editForm.unitPrice}
                                  onChange={(event) =>
                                    setEditForm((prev) => ({ ...prev, unitPrice: event.target.value }))
                                  }
                                  disabled={editForm.hidePrice}
                                />
                              ) : (
                                item.hidePrice ? 'Sans prix' : `${item.unitPrice.toFixed(2)} EUR`
                              )}
                              {isEditing ? (
                                <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                                  <input
                                    type="checkbox"
                                    checked={editForm.hidePrice}
                                    onChange={(event) =>
                                      setEditForm((prev) => ({
                                        ...prev,
                                        hidePrice: event.target.checked,
                                        unitPrice: event.target.checked ? '' : prev.unitPrice,
                                      }))
                                    }
                                  />
                                  Sans prix
                                </label>
                              ) : null}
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
                                  <button
                                    type="button"
                                    onClick={() => handleDuplicate(item)}
                                    disabled={duplicateItem.isPending && duplicatingId === item.id}
                                  >
                                    {duplicateItem.isPending && duplicatingId === item.id
                                      ? 'Duplication...'
                                      : 'Dupliquer'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(item.id)}
                                    disabled={deleteItem.isPending}
                                  >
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
                )}
              </div>
            );
          })}
          {itemsByCategory.uncategorized.length > 0 ? (
            <div style={sectionCardStyle}>
              <div style={sectionHeaderStyle}>
                <strong>Sans categorie</strong>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <span style={{ color: '#64748b' }}>{itemsByCategory.uncategorized.length}</span>
                  <button type="button" onClick={() => toggleSection('uncategorized')}>
                    {collapsedSections.uncategorized ? 'Deplier' : 'Replier'}
                  </button>
                </div>
              </div>
              {collapsedSections.uncategorized ? null : (
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={cell}>Article</th>
                      <th style={cell}>Super categorie</th>
                      <th style={cell}>Description</th>
                      <th style={cell}>Unite</th>
                      <th style={cell}>Etoiles</th>
                      <th style={cell}>Tarif HT</th>
                      <th style={cell}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itemsByCategory.uncategorized.map((item) => {
                      const isEditing = editingId === item.id;
                      return (
                        <tr key={item.id}>
                          <td style={cell}>
                            {isEditing ? (
                              <input
                                value={editForm.label}
                                onChange={(event) =>
                                  setEditForm((prev) => ({ ...prev, label: event.target.value }))
                                }
                              />
                            ) : (
                              item.label
                            )}
                          </td>
                          <td style={cell}>
                            {isEditing ? (
                              <select
                                value={editForm.categoryId}
                                onChange={(event) =>
                                  setEditForm((prev) => ({ ...prev, categoryId: event.target.value }))
                                }
                              >
                                <option value="">Selectionner</option>
                                {categories.map((entry) => (
                                  <option key={entry.id} value={entry.id}>
                                    {entry.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              'Sans categorie'
                            )}
                          </td>
                          <td style={cell}>
                            {isEditing ? (
                              <textarea
                                value={editForm.description}
                                onChange={(event) =>
                                  setEditForm((prev) => ({ ...prev, description: event.target.value }))
                                }
                                rows={3}
                              />
                            ) : (
                              <span style={{ whiteSpace: 'pre-line' }}>{item.description ?? '-'}</span>
                            )}
                          </td>
                          <td style={cell}>
                            {isEditing ? (
                              <select
                                value={editForm.unit}
                                onChange={(event) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    unit: event.target.value as CatalogItem['unit'],
                                  }))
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
                              <select
                                value={editForm.starRating}
                                onChange={(event) =>
                                  setEditForm((prev) => ({ ...prev, starRating: event.target.value }))
                                }
                              >
                                {[0, 1, 2, 3, 4, 5].map((value) => (
                                  <option key={value} value={value.toString()}>
                                    {value}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              formatStars(item.starRating)
                            )}
                          </td>
                          <td style={cell}>
                            {isEditing ? (
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={editForm.unitPrice}
                                onChange={(event) =>
                                  setEditForm((prev) => ({ ...prev, unitPrice: event.target.value }))
                                }
                                disabled={editForm.hidePrice}
                              />
                            ) : (
                              item.hidePrice ? 'Sans prix' : `${item.unitPrice.toFixed(2)} EUR`
                            )}
                            {isEditing ? (
                              <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                                <input
                                  type="checkbox"
                                  checked={editForm.hidePrice}
                                  onChange={(event) =>
                                    setEditForm((prev) => ({
                                      ...prev,
                                      hidePrice: event.target.checked,
                                      unitPrice: event.target.checked ? '' : prev.unitPrice,
                                    }))
                                  }
                                />
                                Sans prix
                              </label>
                            ) : null}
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
                                <button
                                  type="button"
                                  onClick={() => handleDuplicate(item)}
                                  disabled={duplicateItem.isPending && duplicatingId === item.id}
                                >
                                  {duplicateItem.isPending && duplicatingId === item.id
                                    ? 'Duplication...'
                                    : 'Dupliquer'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(item.id)}
                                  disabled={deleteItem.isPending}
                                >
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
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

const cell: React.CSSProperties = {
  padding: '10px 8px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
};

const tableStyle: React.CSSProperties = {
  width: '100%',
  background: '#fff',
  borderCollapse: 'collapse',
};

const sectionCardStyle: React.CSSProperties = {
  border: '1px solid #e2e8f0',
  borderRadius: 12,
  background: '#fff',
  padding: 16,
  display: 'grid',
  gap: 12,
};

const sectionHeaderStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
};

const formStackStyle: React.CSSProperties = {
  display: 'grid',
  gap: 16,
  marginBottom: 24,
  maxWidth: 720,
};

const formCardStyle: React.CSSProperties = {
  border: '1px solid #e2e8f0',
  borderRadius: 12,
  background: '#fff',
  padding: 16,
  display: 'grid',
  gap: 12,
};
