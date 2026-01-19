import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { Contact, Organization } from '@/lib/types';

type OrganizationFormState = {
  name: string;
  type: string;
  notes: string;
  addressLine1: string;
  addressLine2: string;
  postalCode: string;
  city: string;
  country: string;
  siret: string;
  vatNumber: string;
};

type ContactFormState = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  position: string;
};

type HistoryItem = {
  id: string;
  type: 'Devis' | 'Commande' | 'Facture';
  reference: string;
  status: string;
  totalHT: number;
  createdAt: string;
};

const emptyOrgForm: OrganizationFormState = {
  name: '',
  type: '',
  notes: '',
  addressLine1: '',
  addressLine2: '',
  postalCode: '',
  city: '',
  country: '',
  siret: '',
  vatNumber: '',
};

const emptyContactForm: ContactFormState = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  position: '',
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

const formatStatus = (value: string) => {
  const map: Record<string, string> = {
    DRAFT: 'Brouillon',
    IN_PROGRESS: 'En cours',
    DELIVERED: 'Livree',
    CLOSED: 'Cloturee',
    SENT: 'Envoye',
    FOLLOW_UP: 'A relancer',
    ACCEPTED: 'Accepte',
    REJECTED: 'Refuse',
    ARCHIVED: 'Archive',
    TO_SEND: 'A envoyer',
    PAID: 'Payee',
    REMIND: 'Relance',
  };
  return map[value] ?? value;
};

export function OrganizationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [orgForm, setOrgForm] = useState<OrganizationFormState>(emptyOrgForm);
  const [orgError, setOrgError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [contactForm, setContactForm] = useState<ContactFormState>(emptyContactForm);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [editContactForm, setEditContactForm] = useState<ContactFormState>(emptyContactForm);
  const [contactError, setContactError] = useState<string | null>(null);

  const { data: organization, isLoading } = useQuery({
    queryKey: ['organization', id],
    queryFn: () => ApiClient.getOrganization(id as string),
    enabled: Boolean(id),
  });

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['organization-summary', id],
    queryFn: () => ApiClient.getOrganizationSummary(id as string),
    enabled: Boolean(id),
  });

  const { data: contacts = [], isLoading: contactsLoading } = useQuery({
    queryKey: ['contacts', id],
    queryFn: () => ApiClient.getContacts(id),
    enabled: Boolean(id),
  });

  useEffect(() => {
    if (!organization) {
      return;
    }
    setOrgForm({
      name: organization.name,
      type: organization.type ?? '',
      notes: organization.notes ?? '',
      addressLine1: organization.addressLine1 ?? '',
      addressLine2: organization.addressLine2 ?? '',
      postalCode: organization.postalCode ?? '',
      city: organization.city ?? '',
      country: organization.country ?? '',
      siret: organization.siret ?? '',
      vatNumber: organization.vatNumber ?? '',
    });
    setIsEditing(false);
    setOrgError(null);
  }, [organization]);

  useEffect(() => {
    setEditingContactId(null);
    setContactForm(emptyContactForm);
    setEditContactForm(emptyContactForm);
    setContactError(null);
  }, [id]);

  const updateOrganization = useMutation({
    mutationFn: (payload: { id: string; data: Partial<Organization> }) =>
      ApiClient.updateOrganization(payload.id, payload.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization', id] });
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
  });

  const deleteOrganization = useMutation({
    mutationFn: (organizationId: string) => ApiClient.deleteOrganization(organizationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
  });

  const createContact = useMutation({
    mutationFn: (payload: Partial<Contact>) => ApiClient.createContact(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['contacts', id] }),
  });
  const updateContact = useMutation({
    mutationFn: (payload: { id: string; data: Partial<Contact> }) =>
      ApiClient.updateContact(payload.id, payload.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['contacts', id] }),
  });
  const deleteContact = useMutation({
    mutationFn: (contactId: string) => ApiClient.deleteContact(contactId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['contacts', id] }),
  });

  const historyItems = useMemo<HistoryItem[]>(() => {
    if (!summary) {
      return [];
    }
    const items: HistoryItem[] = [];
    summary.history.estimates.forEach((estimate) => {
      items.push({
        id: estimate.id,
        type: 'Devis',
        reference: estimate.reference,
        status: estimate.status,
        totalHT: estimate.totalHT,
        createdAt: estimate.createdAt,
      });
    });
    summary.history.orders.forEach((order) => {
      items.push({
        id: order.id,
        type: 'Commande',
        reference: order.reference,
        status: order.status,
        totalHT: order.totalHT,
        createdAt: order.createdAt,
      });
    });
    summary.history.invoices.forEach((invoice) => {
      items.push({
        id: invoice.id,
        type: 'Facture',
        reference: invoice.reference,
        status: invoice.status,
        totalHT: invoice.amountHT,
        createdAt: invoice.createdAt,
      });
    });
    return items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [summary]);

  const handleUpdateOrganization = async () => {
    if (!organization) {
      return;
    }
    setOrgError(null);
    if (!orgForm.name.trim()) {
      setOrgError('Merci de renseigner un nom.');
      return;
    }
    try {
      await updateOrganization.mutateAsync({
        id: organization.id,
        data: {
          name: orgForm.name.trim(),
          type: orgForm.type.trim() || undefined,
          notes: orgForm.notes.trim() || undefined,
          addressLine1: orgForm.addressLine1.trim() || undefined,
          addressLine2: orgForm.addressLine2.trim() || undefined,
          postalCode: orgForm.postalCode.trim() || undefined,
          city: orgForm.city.trim() || undefined,
          country: orgForm.country.trim() || undefined,
          siret: orgForm.siret.trim() || undefined,
          vatNumber: orgForm.vatNumber.trim() || undefined,
        },
      });
      setIsEditing(false);
    } catch (error) {
      setOrgError(getErrorMessage(error, 'Erreur lors de la mise a jour.'));
    }
  };

  const handleDeleteOrganization = async () => {
    if (!organization) {
      return;
    }
    const confirmed = window.confirm('Supprimer cette organisation ?');
    if (!confirmed) {
      return;
    }
    setOrgError(null);
    try {
      await deleteOrganization.mutateAsync(organization.id);
      navigate('/organizations');
    } catch (error) {
      setOrgError(getErrorMessage(error, 'Suppression impossible.'));
    }
  };

  const handleContactCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!id) {
      return;
    }
    setContactError(null);
    if (!contactForm.firstName.trim() || !contactForm.lastName.trim()) {
      setContactError('Merci de renseigner prenom et nom.');
      return;
    }
    try {
      await createContact.mutateAsync({
        organizationId: id,
        firstName: contactForm.firstName.trim(),
        lastName: contactForm.lastName.trim(),
        email: contactForm.email.trim() || undefined,
        phone: contactForm.phone.trim() || undefined,
        position: contactForm.position.trim() || undefined,
      });
      setContactForm(emptyContactForm);
    } catch (error) {
      setContactError(getErrorMessage(error, 'Erreur lors de la creation du contact.'));
    }
  };

  const handleContactEdit = (contact: Contact) => {
    setEditingContactId(contact.id);
    setEditContactForm({
      firstName: contact.firstName,
      lastName: contact.lastName,
      email: contact.email ?? '',
      phone: contact.phone ?? '',
      position: contact.position ?? '',
    });
  };

  const handleContactUpdate = async () => {
    if (!editingContactId) {
      return;
    }
    setContactError(null);
    if (!editContactForm.firstName.trim() || !editContactForm.lastName.trim()) {
      setContactError('Merci de renseigner prenom et nom.');
      return;
    }
    try {
      await updateContact.mutateAsync({
        id: editingContactId,
        data: {
          firstName: editContactForm.firstName.trim(),
          lastName: editContactForm.lastName.trim(),
          email: editContactForm.email.trim() || undefined,
          phone: editContactForm.phone.trim() || undefined,
          position: editContactForm.position.trim() || undefined,
        },
      });
      setEditingContactId(null);
    } catch (error) {
      setContactError(getErrorMessage(error, 'Erreur lors de la mise a jour du contact.'));
    }
  };

  const handleContactDelete = async (contactId: string) => {
    const confirmed = window.confirm('Supprimer ce contact ?');
    if (!confirmed) {
      return;
    }
    setContactError(null);
    try {
      await deleteContact.mutateAsync(contactId);
    } catch (error) {
      setContactError(getErrorMessage(error, 'Suppression impossible.'));
    }
  };

  if (!id) {
    return (
      <section>
        <h2>Fiche organisation</h2>
        <p>Organisation introuvable.</p>
        <button type="button" onClick={() => navigate('/organizations')} style={ctaButtonStyle}>
          Retour a la liste
        </button>
      </section>
    );
  }

  if (isLoading || !organization) {
    return <p>Chargement...</p>;
  }

  return (
    <section>
      <header style={headerStyle}>
        <div>
          <h2>Fiche organisation</h2>
          <p>{organization.name}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => navigate(`/estimates/new?org=${organization.id}`)}
            style={ctaButtonStyle}
          >
            Creer devis
          </button>
          <button type="button" onClick={() => navigate('/organizations')} style={ctaButtonStyle}>
            Retour a la liste
          </button>
        </div>
      </header>

      {orgError ? <p style={{ color: '#b91c1c' }}>{orgError}</p> : null}

      <div style={{ display: 'grid', gap: 24, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <h3>Informations</h3>
            {isEditing ? (
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={handleUpdateOrganization} disabled={updateOrganization.isPending}>
                  Enregistrer
                </button>
                <button type="button" onClick={() => setIsEditing(false)}>
                  Annuler
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => setIsEditing(true)}>
                  Modifier
                </button>
                <button type="button" onClick={handleDeleteOrganization} disabled={deleteOrganization.isPending}>
                  Supprimer
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
            <label>
              Nom
              <input
                value={orgForm.name}
                onChange={(event) => setOrgForm((prev) => ({ ...prev, name: event.target.value }))}
                disabled={!isEditing}
              />
            </label>
            <label>
              Type
              <input
                value={orgForm.type}
                onChange={(event) => setOrgForm((prev) => ({ ...prev, type: event.target.value }))}
                disabled={!isEditing}
              />
            </label>
            <label>
              Notes
              <input
                value={orgForm.notes}
                onChange={(event) => setOrgForm((prev) => ({ ...prev, notes: event.target.value }))}
                disabled={!isEditing}
              />
            </label>
            <div style={{ marginTop: 4 }}>
              <strong>Adresse client</strong>
            </div>
            <label>
              Adresse
              <input
                value={orgForm.addressLine1}
                onChange={(event) => setOrgForm((prev) => ({ ...prev, addressLine1: event.target.value }))}
                disabled={!isEditing}
              />
            </label>
            <label>
              Adresse (suite)
              <input
                value={orgForm.addressLine2}
                onChange={(event) => setOrgForm((prev) => ({ ...prev, addressLine2: event.target.value }))}
                disabled={!isEditing}
              />
            </label>
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
              <label>
                Code postal
                <input
                  value={orgForm.postalCode}
                  onChange={(event) => setOrgForm((prev) => ({ ...prev, postalCode: event.target.value }))}
                  disabled={!isEditing}
                />
              </label>
              <label>
                Ville
                <input
                  value={orgForm.city}
                  onChange={(event) => setOrgForm((prev) => ({ ...prev, city: event.target.value }))}
                  disabled={!isEditing}
                />
              </label>
              <label>
                Pays
                <input
                  value={orgForm.country}
                  onChange={(event) => setOrgForm((prev) => ({ ...prev, country: event.target.value }))}
                  disabled={!isEditing}
                />
              </label>
            </div>
            <div style={{ marginTop: 4 }}>
              <strong>Infos legales client</strong>
            </div>
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              <label>
                SIRET
                <input
                  value={orgForm.siret}
                  onChange={(event) => setOrgForm((prev) => ({ ...prev, siret: event.target.value }))}
                  disabled={!isEditing}
                />
              </label>
              <label>
                TVA intracom
                <input
                  value={orgForm.vatNumber}
                  onChange={(event) => setOrgForm((prev) => ({ ...prev, vatNumber: event.target.value }))}
                  disabled={!isEditing}
                />
              </label>
            </div>
          </div>
        </div>

        <div style={cardStyle}>
          <h3>Statistiques</h3>
          {summaryLoading || !summary ? (
            <p>Chargement...</p>
          ) : (
            <ul style={panelList}>
              <li>
                Devis: {summary.stats.estimatesCount} / {summary.stats.estimatesTotalHT.toFixed(2)} EUR HT
              </li>
              <li>
                Commandes: {summary.stats.ordersCount} / {summary.stats.ordersTotalHT.toFixed(2)} EUR HT
              </li>
              <li>
                Factures: {summary.stats.invoicesCount} / {summary.stats.invoicesTotalHT.toFixed(2)} EUR HT
              </li>
            </ul>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gap: 24, marginTop: 24 }}>
        <div style={cardStyle}>
          <h3>Contacts</h3>
          <form onSubmit={handleContactCreate} style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
            <div style={{ display: 'grid', gap: 6, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
              <input
                placeholder="Prenom"
                value={contactForm.firstName}
                onChange={(event) => setContactForm((prev) => ({ ...prev, firstName: event.target.value }))}
                required
              />
              <input
                placeholder="Nom"
                value={contactForm.lastName}
                onChange={(event) => setContactForm((prev) => ({ ...prev, lastName: event.target.value }))}
                required
              />
              <input
                placeholder="Email"
                value={contactForm.email}
                onChange={(event) => setContactForm((prev) => ({ ...prev, email: event.target.value }))}
              />
              <input
                placeholder="Telephone"
                value={contactForm.phone}
                onChange={(event) => setContactForm((prev) => ({ ...prev, phone: event.target.value }))}
              />
              <input
                placeholder="Poste"
                value={contactForm.position}
                onChange={(event) => setContactForm((prev) => ({ ...prev, position: event.target.value }))}
              />
            </div>
            <div>
              <button type="submit" disabled={createContact.isPending}>
                Ajouter contact
              </button>
            </div>
          </form>

          {contactError ? <p style={{ color: '#b91c1c' }}>{contactError}</p> : null}

          {contactsLoading ? (
            <p>Chargement des contacts...</p>
          ) : contacts.length === 0 ? (
            <p>Aucun contact.</p>
          ) : (
            <table style={contactTableStyle}>
              <thead>
                <tr>
                  <th style={miniCellStyle}>Prenom</th>
                  <th style={miniCellStyle}>Nom</th>
                  <th style={miniCellStyle}>Email</th>
                  <th style={miniCellStyle}>Telephone</th>
                  <th style={miniCellStyle}>Poste</th>
                  <th style={miniCellStyle}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((contact) => {
                  const isEditingContact = editingContactId === contact.id;
                  return (
                    <tr key={contact.id}>
                      <td style={miniCellStyle}>
                        {isEditingContact ? (
                          <input
                            style={contactInputStyle}
                            value={editContactForm.firstName}
                            onChange={(event) =>
                              setEditContactForm((prev) => ({ ...prev, firstName: event.target.value }))
                            }
                          />
                        ) : (
                          contact.firstName
                        )}
                      </td>
                      <td style={miniCellStyle}>
                        {isEditingContact ? (
                          <input
                            style={contactInputStyle}
                            value={editContactForm.lastName}
                            onChange={(event) =>
                              setEditContactForm((prev) => ({ ...prev, lastName: event.target.value }))
                            }
                          />
                        ) : (
                          contact.lastName
                        )}
                      </td>
                      <td style={miniCellStyle}>
                        {isEditingContact ? (
                          <input
                            style={contactInputStyle}
                            value={editContactForm.email}
                            onChange={(event) =>
                              setEditContactForm((prev) => ({ ...prev, email: event.target.value }))
                            }
                          />
                        ) : (
                          contact.email ?? '-'
                        )}
                      </td>
                      <td style={miniCellStyle}>
                        {isEditingContact ? (
                          <input
                            style={contactInputStyle}
                            value={editContactForm.phone}
                            onChange={(event) =>
                              setEditContactForm((prev) => ({ ...prev, phone: event.target.value }))
                            }
                          />
                        ) : (
                          contact.phone ?? '-'
                        )}
                      </td>
                      <td style={miniCellStyle}>
                        {isEditingContact ? (
                          <input
                            style={contactInputStyle}
                            value={editContactForm.position}
                            onChange={(event) =>
                              setEditContactForm((prev) => ({ ...prev, position: event.target.value }))
                            }
                          />
                        ) : (
                          contact.position ?? '-'
                        )}
                      </td>
                      <td style={miniCellStyle}>
                        <div style={contactActionStackStyle}>
                          {isEditingContact ? (
                            <>
                              <button
                                type="button"
                                style={contactActionButtonStyle}
                                onClick={handleContactUpdate}
                                disabled={updateContact.isPending}
                              >
                                OK
                              </button>
                              <button
                                type="button"
                                style={contactActionButtonStyle}
                                onClick={() => setEditingContactId(null)}
                              >
                                Annuler
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                style={contactActionButtonStyle}
                                onClick={() => handleContactEdit(contact)}
                              >
                                Modifier
                              </button>
                              <button
                                type="button"
                                style={contactActionButtonStyle}
                                onClick={() => handleContactDelete(contact.id)}
                              >
                                Supprimer
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div style={cardStyle}>
          <h3>Historique organisation</h3>
          {summaryLoading ? (
            <p>Chargement...</p>
          ) : historyItems.length === 0 ? (
            <p>Aucune activite.</p>
          ) : (
          <ul style={panelList}>
            {historyItems.map((item) => {
              const target =
                item.type === 'Devis'
                  ? `/estimates?focus=${item.id}`
                  : item.type === 'Commande'
                    ? `/orders?focus=${item.id}`
                    : `/invoices?focus=${item.id}`;
              return (
                <li key={`${item.type}-${item.id}`}>
                  <button
                    type="button"
                    onClick={() => navigate(target)}
                    style={historyLinkStyle}
                  >
                    {item.type} {item.reference}
                  </button>
                  {' '}
                  - {formatStatus(item.status)} - {item.totalHT.toFixed(2)} EUR HT -{' '}
                  {new Date(item.createdAt).toLocaleDateString('fr-FR')}
                </li>
              );
            })}
          </ul>
          )}
        </div>
      </div>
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

const cardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 12,
  padding: 16,
  border: '1px solid #e2e8f0',
};

const panelList: React.CSSProperties = {
  margin: 0,
  paddingLeft: 18,
};

const miniCellStyle: React.CSSProperties = {
  padding: '6px 6px',
  borderBottom: '1px solid #e2e8f0',
  textAlign: 'left',
  fontSize: 12,
  verticalAlign: 'top',
  wordBreak: 'break-word',
  overflowWrap: 'anywhere',
};

const contactTableStyle: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  tableLayout: 'fixed',
};

const contactInputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  fontSize: 12,
  padding: '4px 6px',
};

const contactActionStackStyle: React.CSSProperties = {
  display: 'grid',
  gap: 4,
};

const contactActionButtonStyle: React.CSSProperties = {
  width: '100%',
  padding: '4px 6px',
  fontSize: 12,
  whiteSpace: 'normal',
};

const historyLinkStyle: React.CSSProperties = {
  border: 'none',
  background: 'none',
  padding: 0,
  margin: 0,
  color: '#1d4ed8',
  cursor: 'pointer',
  textDecoration: 'underline',
  fontSize: 14,
};
