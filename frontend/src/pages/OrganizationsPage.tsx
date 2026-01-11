import { FormEvent, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useOrganizations } from '@/modules/crm/useOrganizations';

type OrganizationFormState = {
  name: string;
  type: string;
  notes: string;
};

const emptyOrgForm: OrganizationFormState = {
  name: '',
  type: '',
  notes: '',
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

export function OrganizationsPage() {
  const navigate = useNavigate();
  const { data: organizations = [], isLoading, createOrganization, deleteOrganization } = useOrganizations();
  const [form, setForm] = useState<OrganizationFormState>(emptyOrgForm);
  const [search, setSearch] = useState('');
  const [orgError, setOrgError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) {
      return organizations;
    }
    return organizations.filter((org) => {
      const haystack = `${org.name} ${org.type ?? ''} ${org.notes ?? ''}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [organizations, search]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setOrgError(null);
    if (!form.name.trim()) {
      setOrgError('Merci de renseigner un nom.');
      return;
    }
    try {
      await createOrganization({
        name: form.name.trim(),
        type: form.type.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      setForm(emptyOrgForm);
    } catch (error) {
      setOrgError(getErrorMessage(error, 'Erreur lors de la creation.'));
    }
  };

  const handleDelete = async (id: string) => {
    const confirmed = window.confirm('Supprimer cette organisation ?');
    if (!confirmed) {
      return;
    }
    setOrgError(null);
    try {
      await deleteOrganization(id);
    } catch (error) {
      setOrgError(getErrorMessage(error, 'Suppression impossible.'));
    }
  };

  return (
    <section>
      <header>
        <h2>Organisations</h2>
        <p>Gerez vos entites clients/prospects.</p>
      </header>

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12, marginBottom: 24, maxWidth: 640 }}>
        <div style={{ display: 'grid', gap: 8 }}>
          <label>
            Nom
            <input
              type="text"
              value={form.name}
              onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              required
            />
          </label>
          <label>
            Type
            <input
              type="text"
              value={form.type}
              onChange={(event) => setForm((prev) => ({ ...prev, type: event.target.value }))}
            />
          </label>
          <label>
            Notes
            <input
              type="text"
              value={form.notes}
              onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
            />
          </label>
        </div>
        <button type="submit">Ajouter</button>
      </form>

      {orgError ? <p style={{ color: '#b91c1c' }}>{orgError}</p> : null}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <label style={{ maxWidth: 320 }}>
          Recherche
          <input
            placeholder="Nom, type, notes"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <p style={{ margin: 0, color: '#64748b' }}>{filtered.length} organisations</p>
      </div>

      {isLoading ? (
        <p>Chargement...</p>
      ) : filtered.length === 0 ? (
        <p>Aucune organisation.</p>
      ) : (
        <table style={{ width: '100%', background: '#fff', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={cellStyle}>Nom</th>
              <th style={cellStyle}>Type</th>
              <th style={cellStyle}>Notes</th>
              <th style={cellStyle}>Cree le</th>
              <th style={cellStyle}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((org) => (
              <tr key={org.id}>
                <td style={cellStyle}>{org.name}</td>
                <td style={cellStyle}>{org.type ?? '-'}</td>
                <td style={cellStyle}>{org.notes ?? '-'}</td>
                <td style={cellStyle}>{new Date(org.createdAt).toLocaleDateString('fr-FR')}</td>
                <td style={cellStyle}>
                  <button type="button" onClick={() => navigate(`/organizations/${org.id}`)}>
                    Ouvrir fiche
                  </button>
                  <button type="button" onClick={() => handleDelete(org.id)}>
                    Supprimer
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const cellStyle: React.CSSProperties = {
  padding: '12px 8px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
};
