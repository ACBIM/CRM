import { FormEvent, useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiClient } from '@/lib/api';
import type { Task, UserRole } from '@/lib/types';
import { getUserColor } from '@/lib/userColors';
import { useAuth } from '@/modules/auth/AuthProvider';

type TaskFormState = {
  title: string;
  description: string;
  comment: string;
  assigneeId: string;
  dueDate: string;
  status: string;
  timeSpentHours: string;
};

const STATUS_OPTIONS = [
  { value: 'TODO', label: 'A faire' },
  { value: 'IN_PROGRESS', label: 'En cours' },
  { value: 'DONE', label: 'Terminee' },
];

const emptyForm: TaskFormState = {
  title: '',
  description: '',
  comment: '',
  assigneeId: '',
  dueDate: '',
  status: 'TODO',
  timeSpentHours: '',
};

const formatStatus = (status: string) => STATUS_OPTIONS.find((item) => item.value === status)?.label ?? status;

const formatDateInput = (value?: string | null) => {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toISOString().slice(0, 10);
};

const formatHours = (minutes?: number | null) => {
  if (minutes === undefined || minutes === null) {
    return '';
  }
  const hours = minutes / 60;
  return hours.toFixed(2).replace(/\.00$/, '');
};

const parseHours = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const normalized = trimmed.replace(',', '.');
  const hours = Number(normalized);
  if (!Number.isFinite(hours) || hours < 0) {
    return null;
  }
  return Math.round(hours * 60);
};

const stripTaskAmount = (description: string) => {
  const match = description.match(/^Commande\s+([^:]+):\s*(.+)$/);
  if (!match) {
    return description;
  }
  const [, reference, rest] = match;
  const cleaned = rest.replace(/\s+x\s+[0-9.,\s]+EUR\s*$/i, '').trim();
  if (!cleaned) {
    return `Commande ${reference}`;
  }
  return `Commande ${reference}: ${cleaned}`;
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

const canEditAll = (role?: UserRole) => role !== 'LECTURE';

export function TasksPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [form, setForm] = useState<TaskFormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<TaskFormState>(emptyForm);
  const [filterAssigneeId, setFilterAssigneeId] = useState('all');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const { data: assignees = [] } = useQuery({
    queryKey: ['assignees'],
    queryFn: () => ApiClient.getAssignees(),
  });

  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['tasks', filterAssigneeId],
    queryFn: () => ApiClient.getTasks(filterAssigneeId === 'all' ? undefined : filterAssigneeId),
  });

  const createTask = useMutation({
    mutationFn: (payload: TaskFormState & { timeSpentMinutes?: number }) =>
      ApiClient.createTask({
        title: payload.title,
        description: payload.description.trim() || undefined,
        comment: payload.comment.trim() || undefined,
        assigneeId: payload.assigneeId,
        dueDate: payload.dueDate || undefined,
        status: payload.status,
        timeSpentMinutes: payload.timeSpentMinutes,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tasks'] }),
  });

  const updateTask = useMutation({
    mutationFn: (payload: { id: string; data: TaskFormState & { timeSpentMinutes?: number } }) =>
      ApiClient.updateTask(payload.id, {
        title: payload.data.title.trim(),
        description: payload.data.description.trim() || null,
        comment: payload.data.comment.trim() || null,
        assigneeId: payload.data.assigneeId,
        dueDate: payload.data.dueDate ? payload.data.dueDate : null,
        status: payload.data.status,
        timeSpentMinutes: payload.data.timeSpentMinutes,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tasks'] }),
  });

  const deleteTask = useMutation({
    mutationFn: (id: string) => ApiClient.deleteTask(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tasks'] }),
  });

  useEffect(() => {
    if (assignees.length > 0 && !form.assigneeId) {
      setForm((prev) => ({ ...prev, assigneeId: assignees[0].id }));
    }
  }, [assignees, form.assigneeId]);

  const assigneeOptions = useMemo(() => {
    return assignees.map((person) => ({
      value: person.id,
      label: `${person.firstName} ${person.lastName}`,
    }));
  }, [assignees]);

  const activeTasks = useMemo(() => tasks.filter((task) => task.status !== 'DONE'), [tasks]);
  const totalMinutes = useMemo(
    () => tasks.reduce((sum, task) => sum + (task.timeSpentMinutes ?? 0), 0),
    [tasks],
  );
  const statsByAssignee = useMemo(() => {
    const map = new Map<string, { label: string; count: number; minutes: number }>();
    activeTasks.forEach((task) => {
      const label = `${task.assignee.firstName} ${task.assignee.lastName}`;
      const entry = map.get(task.assignee.id) ?? { label, count: 0, minutes: 0 };
      entry.count += 1;
      entry.minutes += task.timeSpentMinutes ?? 0;
      map.set(task.assignee.id, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [activeTasks]);
  const statsByType = useMemo(() => {
    const map = new Map<string, { label: string; count: number; minutes: number }>();
    activeTasks.forEach((task) => {
      const label = task.catalogItem?.label ?? 'Sans typologie';
      const entry = map.get(label) ?? { label, count: 0, minutes: 0 };
      entry.count += 1;
      entry.minutes += task.timeSpentMinutes ?? 0;
      map.set(label, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [activeTasks]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (!form.title.trim()) {
      setErrorMessage('Titre requis.');
      return;
    }
    if (!form.assigneeId) {
      setErrorMessage('Choisissez un collaborateur.');
      return;
    }
    const timeMinutes = parseHours(form.timeSpentHours);
    if (timeMinutes === null) {
      setErrorMessage('Temps passe invalide.');
      return;
    }
    try {
      await createTask.mutateAsync({
        ...form,
        title: form.title.trim(),
        timeSpentMinutes: timeMinutes,
      });
      setForm((prev) => ({ ...emptyForm, assigneeId: prev.assigneeId }));
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Erreur lors de la creation.'));
    }
  };

  const handleEdit = (task: Task) => {
    setEditingId(task.id);
    setEditForm({
      title: task.title,
      description: task.description ?? '',
      comment: task.comment ?? '',
      assigneeId: task.assignee.id,
      dueDate: formatDateInput(task.dueDate),
      status: task.status,
      timeSpentHours: formatHours(task.timeSpentMinutes),
    });
  };

  const handleUpdate = async () => {
    if (!editingId) {
      return;
    }
    setErrorMessage(null);
    if (!editForm.title.trim()) {
      setErrorMessage('Titre requis.');
      return;
    }
    const timeMinutes = parseHours(editForm.timeSpentHours);
    if (timeMinutes === null) {
      setErrorMessage('Temps passe invalide.');
      return;
    }
    try {
      await updateTask.mutateAsync({
        id: editingId,
        data: {
          ...editForm,
          title: editForm.title.trim(),
          timeSpentMinutes: timeMinutes,
        },
      });
      setEditingId(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Erreur lors de la mise a jour.'));
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMessage(null);
    const confirmed = window.confirm('Supprimer cette tache ?');
    if (!confirmed) {
      return;
    }
    try {
      await deleteTask.mutateAsync(id);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Suppression impossible.'));
    }
  };

  if (isLoading) {
    return <p>Chargement des taches...</p>;
  }

  const canEdit = canEditAll(user?.role);

  return (
    <section>
      <h2>Taches</h2>
      <p style={{ color: '#475569' }}>Assignez et suivez les taches des collaborateurs.</p>

      {errorMessage ? <p style={{ color: '#b91c1c' }}>{errorMessage}</p> : null}

      <div style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <label>
          Collaborateur
          <select value={filterAssigneeId} onChange={(event) => setFilterAssigneeId(event.target.value)}>
            <option value="all">Tous</option>
            {assigneeOptions.map((assignee) => (
              <option key={assignee.value} value={assignee.value}>
                {assignee.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div style={summaryGridStyle}>
        <div style={summaryCardStyle}>
          <p style={summaryLabelStyle}>Taches en cours</p>
          <p style={summaryValueStyle}>{activeTasks.length}</p>
          <p style={summaryHintStyle}>TODO + en cours</p>
        </div>
        <div style={summaryCardStyle}>
          <p style={summaryLabelStyle}>Temps saisi</p>
          <p style={summaryValueStyle}>{formatHours(totalMinutes) || '0'} h</p>
          <p style={summaryHintStyle}>tous statuts</p>
        </div>
        <div style={summaryListCardStyle}>
          <p style={summaryLabelStyle}>En cours par collaborateur</p>
          {statsByAssignee.length === 0 ? (
            <p style={summaryHintStyle}>Aucune tache active.</p>
          ) : (
            <ul style={summaryListStyle}>
              {statsByAssignee.map((entry) => (
                <li key={entry.label} style={summaryListItemStyle}>
                  <span>{entry.label}</span>
                  <span>
                    {entry.count} / {formatHours(entry.minutes) || '0'} h
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div style={summaryListCardStyle}>
          <p style={summaryLabelStyle}>En cours par typologie</p>
          {statsByType.length === 0 ? (
            <p style={summaryHintStyle}>Aucune tache active.</p>
          ) : (
            <ul style={summaryListStyle}>
              {statsByType.map((entry) => (
                <li key={entry.label} style={summaryListItemStyle}>
                  <span>{entry.label}</span>
                  <span>
                    {entry.count} / {formatHours(entry.minutes) || '0'} h
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {canEdit ? (
        <form onSubmit={handleCreate} style={{ display: 'grid', gap: 12, marginBottom: 20, maxWidth: 720 }}>
          <label>
            Titre
            <input
              value={form.title}
              onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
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
          <label>
            Commentaire
            <textarea
              rows={2}
              value={form.comment}
              onChange={(event) => setForm((prev) => ({ ...prev, comment: event.target.value }))}
            />
          </label>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label>
              Collaborateur
              <select
                value={form.assigneeId}
                onChange={(event) => setForm((prev) => ({ ...prev, assigneeId: event.target.value }))}
                required
              >
                {assigneeOptions.map((assignee) => (
                  <option key={assignee.value} value={assignee.value}>
                    {assignee.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Statut
              <select
                value={form.status}
                onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value }))}
              >
                {STATUS_OPTIONS.map((status) => (
                  <option key={status.value} value={status.value}>
                    {status.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Temps passe (h)
              <input
                type="number"
                min="0"
                step="0.25"
                value={form.timeSpentHours}
                onChange={(event) => setForm((prev) => ({ ...prev, timeSpentHours: event.target.value }))}
              />
            </label>
            <label>
              Echeance
              <input
                type="date"
                value={form.dueDate}
                onChange={(event) => setForm((prev) => ({ ...prev, dueDate: event.target.value }))}
              />
            </label>
            <button type="submit" disabled={createTask.isPending}>
              Ajouter
            </button>
          </div>
        </form>
      ) : (
        <p style={{ color: '#64748b' }}>Vous pouvez mettre a jour vos taches.</p>
      )}

      {tasks.length === 0 ? (
        <p>Aucune tache.</p>
      ) : (
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={cellStyle}>Tache</th>
              <th style={cellStyle}>Type</th>
              <th style={cellStyle}>Collaborateur</th>
              <th style={cellStyle}>Statut</th>
              <th style={cellStyle}>Temps (h)</th>
              <th style={cellStyle}>Echeance</th>
              <th style={cellStyle}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => {
              const isEditing = editingId === task.id;
              const canEditTask = canEdit || (user?.role === 'LECTURE' && task.assignee.id === user.id);
              const typeLabel = task.catalogItem?.label ?? 'Sans typologie';
              const descriptionText = task.description ? stripTaskAmount(task.description) : '';
              return (
                <tr key={task.id}>
                  <td style={cellStyle}>
                  {isEditing ? (
                    <div style={{ display: 'grid', gap: 6 }}>
                      <strong>{task.title}</strong>
                      {descriptionText ? (
                        <p style={{ margin: '4px 0 0', color: '#475569', fontSize: 12 }}>
                          {descriptionText}
                        </p>
                      ) : null}
                      {canEditTask ? (
                        <textarea
                          rows={2}
                          value={editForm.comment}
                          onChange={(event) => setEditForm((prev) => ({ ...prev, comment: event.target.value }))}
                          placeholder="Commentaire"
                        />
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <strong>{task.title}</strong>
                      {descriptionText ? (
                        <p style={{ margin: '4px 0 0', color: '#475569', fontSize: 12 }}>{descriptionText}</p>
                      ) : null}
                      {task.comment ? (
                        <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>
                          Commentaire: {task.comment}
                        </p>
                      ) : null}
                    </>
                  )}
                  </td>
                  <td style={cellStyle}>{typeLabel}</td>
                  <td style={cellStyle}>
                    {isEditing && canEdit ? (
                      <select
                        value={editForm.assigneeId}
                        onChange={(event) => setEditForm((prev) => ({ ...prev, assigneeId: event.target.value }))}
                      >
                        {assigneeOptions.map((assignee) => (
                          <option key={assignee.value} value={assignee.value}>
                            {assignee.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span style={assigneeLineStyle}>
                        <span
                          style={{
                            ...assigneeDotStyle,
                            background: getUserColor(task.assignee.id),
                          }}
                        />
                        {task.assignee.firstName} {task.assignee.lastName}
                      </span>
                    )}
                  </td>
                  <td style={cellStyle}>
                    {isEditing && canEditTask ? (
                      <select
                        value={editForm.status}
                        onChange={(event) => setEditForm((prev) => ({ ...prev, status: event.target.value }))}
                      >
                        {STATUS_OPTIONS.map((status) => (
                          <option key={status.value} value={status.value}>
                            {status.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      formatStatus(task.status)
                    )}
                  </td>
                  <td style={cellStyle}>
                    {isEditing && canEditTask ? (
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        value={editForm.timeSpentHours}
                        onChange={(event) => setEditForm((prev) => ({ ...prev, timeSpentHours: event.target.value }))}
                      />
                    ) : (
                      formatHours(task.timeSpentMinutes) || '-'
                    )}
                  </td>
                  <td style={cellStyle}>
                    {isEditing && canEdit ? (
                      <input
                        type="date"
                        value={editForm.dueDate}
                        onChange={(event) => setEditForm((prev) => ({ ...prev, dueDate: event.target.value }))}
                      />
                    ) : task.dueDate ? (
                      new Date(task.dueDate).toLocaleDateString('fr-FR')
                    ) : (
                      '-'
                    )}
                  </td>
                  <td style={cellStyle}>
                    {canEditTask ? (
                      isEditing ? (
                        <>
                          <button type="button" onClick={handleUpdate} disabled={updateTask.isPending}>
                            OK
                          </button>
                          <button type="button" onClick={() => setEditingId(null)}>
                            Annuler
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" onClick={() => handleEdit(task)}>
                            Modifier
                          </button>
                          {canEdit ? (
                            <button type="button" onClick={() => handleDelete(task.id)}>
                              Supprimer
                            </button>
                          ) : null}
                        </>
                      )
                    ) : (
                      '-'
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

const tableStyle: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
};

const cellStyle: CSSProperties = {
  padding: '10px 8px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
  verticalAlign: 'top',
};

const assigneeLineStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
};

const assigneeDotStyle: CSSProperties = {
  width: 10,
  height: 10,
  borderRadius: '50%',
  flex: '0 0 auto',
};

const summaryGridStyle: CSSProperties = {
  display: 'grid',
  gap: 12,
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  marginBottom: 20,
};

const summaryCardStyle: CSSProperties = {
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: 12,
  padding: 12,
};

const summaryListCardStyle: CSSProperties = {
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: 12,
  padding: 12,
};

const summaryLabelStyle: CSSProperties = {
  margin: 0,
  color: '#64748b',
  fontSize: 12,
  fontWeight: 600,
  textTransform: 'uppercase',
};

const summaryValueStyle: CSSProperties = {
  margin: '6px 0 2px',
  fontSize: 22,
  fontWeight: 700,
};

const summaryHintStyle: CSSProperties = {
  margin: 0,
  color: '#94a3b8',
  fontSize: 12,
};

const summaryListStyle: CSSProperties = {
  margin: '8px 0 0',
  padding: 0,
  listStyle: 'none',
  display: 'grid',
  gap: 6,
};

const summaryListItemStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  fontSize: 13,
};
