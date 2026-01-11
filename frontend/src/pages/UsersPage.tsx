import { FormEvent, useState } from 'react';
import type { CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiClient } from '@/lib/api';
import type { AuthUser, UserRole } from '@/lib/types';

type UserFormState = {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  role: UserRole;
};

type UserEditState = {
  firstName: string;
  lastName: string;
  role: UserRole;
};

const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'ADMIN', label: 'Admin' },
  { value: 'COMMERCIAL', label: 'Commercial' },
  { value: 'LECTURE', label: 'Lecture' },
];

const emptyForm: UserFormState = {
  email: '',
  firstName: '',
  lastName: '',
  password: '',
  role: 'COMMERCIAL',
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

export function UsersPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<UserFormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<UserEditState>({
    firstName: '',
    lastName: '',
    role: 'COMMERCIAL',
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => ApiClient.getUsers(),
  });

  const createUser = useMutation({
    mutationFn: (payload: UserFormState) =>
      ApiClient.createUser({
        email: payload.email,
        password: payload.password,
        firstName: payload.firstName,
        lastName: payload.lastName,
        role: payload.role,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const updateUser = useMutation({
    mutationFn: (payload: { id: string; data: UserEditState }) =>
      ApiClient.updateUser(payload.id, payload.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const deleteUser = useMutation({
    mutationFn: (id: string) => ApiClient.deleteUser(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (!form.email.trim() || !form.password.trim() || !form.firstName.trim() || !form.lastName.trim()) {
      setErrorMessage('Merci de renseigner tous les champs.');
      return;
    }
    try {
      await createUser.mutateAsync({
        email: form.email.trim().toLowerCase(),
        password: form.password,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        role: form.role,
      });
      setForm(emptyForm);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Erreur lors de la creation.'));
    }
  };

  const handleEdit = (user: AuthUser) => {
    setEditingId(user.id);
    setEditForm({
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    });
  };

  const handleUpdate = async () => {
    if (!editingId) {
      return;
    }
    setErrorMessage(null);
    if (!editForm.firstName.trim() || !editForm.lastName.trim()) {
      setErrorMessage('Prenom et nom requis.');
      return;
    }
    try {
      await updateUser.mutateAsync({
        id: editingId,
        data: {
          firstName: editForm.firstName.trim(),
          lastName: editForm.lastName.trim(),
          role: editForm.role,
        },
      });
      setEditingId(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Erreur lors de la mise a jour.'));
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMessage(null);
    const confirmed = window.confirm('Supprimer cet utilisateur ?');
    if (!confirmed) {
      return;
    }
    try {
      await deleteUser.mutateAsync(id);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Suppression impossible.'));
    }
  };

  if (isLoading) {
    return <p>Chargement des utilisateurs...</p>;
  }

  return (
    <section>
      <h2>Utilisateurs</h2>

      {errorMessage ? <p style={{ color: '#b91c1c' }}>{errorMessage}</p> : null}

      <form onSubmit={handleCreate} style={{ display: 'grid', gap: 12, marginBottom: 20, maxWidth: 680 }}>
        <div style={{ display: 'grid', gap: 8 }}>
          <label>
            Email
            <input
              type="email"
              value={form.email}
              onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
              required
            />
          </label>
          <label>
            Prenom
            <input
              value={form.firstName}
              onChange={(event) => setForm((prev) => ({ ...prev, firstName: event.target.value }))}
              required
            />
          </label>
          <label>
            Nom
            <input
              value={form.lastName}
              onChange={(event) => setForm((prev) => ({ ...prev, lastName: event.target.value }))}
              required
            />
          </label>
          <label>
            Mot de passe
            <input
              type="password"
              value={form.password}
              onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))}
              required
            />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label>
            Role
            <select
              value={form.role}
              onChange={(event) => setForm((prev) => ({ ...prev, role: event.target.value as UserRole }))}
            >
              {ROLE_OPTIONS.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={createUser.isPending}>
            Ajouter
          </button>
        </div>
      </form>

      {users.length === 0 ? (
        <p>Aucun utilisateur.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={cellStyle}>Nom</th>
              <th style={cellStyle}>Email</th>
              <th style={cellStyle}>Role</th>
              <th style={cellStyle}>Cree le</th>
              <th style={cellStyle}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const isEditing = editingId === user.id;
              return (
                <tr key={user.id}>
                  <td style={cellStyle}>
                    {isEditing ? (
                      <div style={{ display: 'grid', gap: 6 }}>
                        <input
                          value={editForm.firstName}
                          onChange={(event) => setEditForm((prev) => ({ ...prev, firstName: event.target.value }))}
                        />
                        <input
                          value={editForm.lastName}
                          onChange={(event) => setEditForm((prev) => ({ ...prev, lastName: event.target.value }))}
                        />
                      </div>
                    ) : (
                      <div>
                        <strong>
                          {user.firstName} {user.lastName}
                        </strong>
                      </div>
                    )}
                  </td>
                  <td style={cellStyle}>{user.email}</td>
                  <td style={cellStyle}>
                    {isEditing ? (
                      <select
                        value={editForm.role}
                        onChange={(event) => setEditForm((prev) => ({ ...prev, role: event.target.value as UserRole }))}
                      >
                        {ROLE_OPTIONS.map((role) => (
                          <option key={role.value} value={role.value}>
                            {role.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      ROLE_OPTIONS.find((role) => role.value === user.role)?.label ?? user.role
                    )}
                  </td>
                  <td style={cellStyle}>{new Date(user.createdAt).toLocaleDateString('fr-FR')}</td>
                  <td style={cellStyle}>
                    {isEditing ? (
                      <>
                        <button type="button" onClick={handleUpdate} disabled={updateUser.isPending}>
                          OK
                        </button>
                        <button type="button" onClick={() => setEditingId(null)}>
                          Annuler
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => handleEdit(user)}>
                          Modifier
                        </button>
                        <button type="button" onClick={() => handleDelete(user.id)}>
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
    </section>
  );
}

const cellStyle: CSSProperties = {
  padding: '10px 8px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
  verticalAlign: 'top',
};
