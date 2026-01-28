import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import { ApiClient } from '@/lib/api';
import type { CompanySettings, ImportPreviewResult } from '@/lib/types';

type SettingsFormState = {
  legalName: string;
  addressLine1: string;
  addressLine2: string;
  postalCode: string;
  city: string;
  country: string;
  siret: string;
  vatNumber: string;
  email: string;
  phone: string;
  legalNotice: string;
  logoDataUrl: string;
  footerDataUrl: string;
  logoWidthMm: string;
  footerHeightMm: string;
  estimateFollowUpDays: string;
  invoiceRemindDays: string;
};

type ArchiveResult = {
  year: number;
  invoices: number;
  orders: number;
  estimates: number;
};

const emptyForm: SettingsFormState = {
  legalName: '',
  addressLine1: '',
  addressLine2: '',
  postalCode: '',
  city: '',
  country: '',
  siret: '',
  vatNumber: '',
  email: '',
  phone: '',
  legalNotice: '',
  logoDataUrl: '',
  footerDataUrl: '',
  logoWidthMm: '40',
  footerHeightMm: '25',
  estimateFollowUpDays: '15',
  invoiceRemindDays: '30',
};

const exportTypes = [
  { value: 'estimates', label: 'Devis' },
  { value: 'orders', label: 'Commandes' },
  { value: 'invoices', label: 'Factures' },
  { value: 'organizations', label: 'Organisations (societes)' },
  { value: 'contacts', label: 'Contacts (interlocuteurs)' },
];

const importTypes = [
  { value: 'organizations', label: 'Organisations' },
  { value: 'contacts', label: 'Contacts' },
];

const importFormats = [
  { value: 'auto', label: 'Auto' },
  { value: 'csv', label: 'CSV' },
  { value: 'json', label: 'JSON' },
];

export function SettingsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [formState, setFormState] = useState<SettingsFormState>(emptyForm);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [chargesDate, setChargesDate] = useState('');
  const [chargesAmount, setChargesAmount] = useState('');
  const [archiveYear, setArchiveYear] = useState<number>(() => new Date().getFullYear() - 1);
  const [archiveResult, setArchiveResult] = useState<ArchiveResult | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [exportType, setExportType] = useState(exportTypes[0].value);
  const [exportFormat, setExportFormat] = useState<'csv' | 'json'>('csv');
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportIncludeContacts, setExportIncludeContacts] = useState(false);
  const [accountingExportError, setAccountingExportError] = useState<string | null>(null);
  const [importType, setImportType] = useState(importTypes[0].value);
  const [importFormat, setImportFormat] = useState<'auto' | 'csv' | 'json'>('auto');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [footerError, setFooterError] = useState<string | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [footerRemoved, setFooterRemoved] = useState(false);

  const { data: settings, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => ApiClient.getCompanySettings(),
  });

  useEffect(() => {
    if (!settings) {
      return;
    }
    setFormState({
      legalName: settings.legalName ?? '',
      addressLine1: settings.addressLine1 ?? '',
      addressLine2: settings.addressLine2 ?? '',
      postalCode: settings.postalCode ?? '',
      city: settings.city ?? '',
      country: settings.country ?? '',
      siret: settings.siret ?? '',
      vatNumber: settings.vatNumber ?? '',
      email: settings.email ?? '',
      phone: settings.phone ?? '',
      legalNotice: settings.legalNotice ?? '',
      logoDataUrl: settings.logoDataUrl ?? '',
      footerDataUrl: settings.footerDataUrl ?? '',
      logoWidthMm: settings.logoWidthMm ? String(settings.logoWidthMm) : '40',
      footerHeightMm: settings.footerHeightMm ? String(settings.footerHeightMm) : '25',
      estimateFollowUpDays: settings.estimateFollowUpDays
        ? String(settings.estimateFollowUpDays)
        : '15',
      invoiceRemindDays: settings.invoiceRemindDays
        ? String(settings.invoiceRemindDays)
        : '30',
    });
    setChargesDate(settings.chargesDate ? settings.chargesDate.slice(0, 10) : '');
    setChargesAmount(
      settings.chargesAmount === null || settings.chargesAmount === undefined
        ? ''
        : String(settings.chargesAmount),
    );
    setFormMessage(null);
    setFormError(null);
    setLogoRemoved(false);
    setFooterRemoved(false);
  }, [settings]);

  useEffect(() => {
    if (exportType !== 'organizations' || exportFormat !== 'json') {
      setExportIncludeContacts(false);
    }
  }, [exportType, exportFormat]);

  const updateSettings = useMutation({
    mutationFn: (payload: Partial<CompanySettings>) => ApiClient.updateCompanySettings(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['settings-public'] });
      setFormMessage('Parametres sauvegardes.');
      setFormError(null);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (year: number) => ApiClient.archiveYear({ year }),
  });
  const restoreMutation = useMutation({
    mutationFn: (year: number) => ApiClient.restoreYear({ year }),
  });

  const readFileAsDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('Lecture impossible'));
      reader.readAsDataURL(file);
    });

  const formatShortDate = (value: string) => {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return value;
    }
    return parsed.toLocaleDateString('fr-FR');
  };

  const handleLogoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    if (file.type !== 'image/png') {
      setLogoError('Merci de choisir un fichier PNG.');
      return;
    }
    setLogoError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setFormState((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      setLogoRemoved(false);
    } catch {
      setLogoError('Lecture du logo impossible.');
    }
  };

  const handleFooterChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    if (file.type !== 'image/png') {
      setFooterError('Merci de choisir un fichier PNG.');
      return;
    }
    setFooterError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setFormState((prev) => ({ ...prev, footerDataUrl: dataUrl }));
      setFooterRemoved(false);
    } catch {
      setFooterError('Lecture du pied de page impossible.');
    }
  };

  const handleClearLogo = () => {
    setFormState((prev) => ({ ...prev, logoDataUrl: '' }));
    setLogoRemoved(true);
  };

  const handleClearFooter = () => {
    setFormState((prev) => ({ ...prev, footerDataUrl: '' }));
    setFooterRemoved(true);
  };

  const handleSave = async () => {
    setFormMessage(null);
    setFormError(null);
    const logoWidthValue = Number(formState.logoWidthMm);
    const footerHeightValue = Number(formState.footerHeightMm);
    const followUpValue = Number(formState.estimateFollowUpDays);
    const invoiceRemindValue = Number(formState.invoiceRemindDays);
    const logoWidthMm = Number.isFinite(logoWidthValue) && logoWidthValue > 0 ? Math.round(logoWidthValue) : undefined;
    const footerHeightMm =
      Number.isFinite(footerHeightValue) && footerHeightValue > 0 ? Math.round(footerHeightValue) : undefined;
    const estimateFollowUpDays =
      Number.isFinite(followUpValue) && followUpValue >= 1 ? Math.round(followUpValue) : undefined;
    const invoiceRemindDays =
      Number.isFinite(invoiceRemindValue) && invoiceRemindValue >= 1
        ? Math.round(invoiceRemindValue)
        : undefined;
    if (!estimateFollowUpDays || !invoiceRemindDays) {
      setFormError('Delais de relance invalides.');
      return;
    }
    await updateSettings.mutateAsync({
      legalName: formState.legalName.trim() || undefined,
      addressLine1: formState.addressLine1.trim() || undefined,
      addressLine2: formState.addressLine2.trim() || undefined,
      postalCode: formState.postalCode.trim() || undefined,
      city: formState.city.trim() || undefined,
      country: formState.country.trim() || undefined,
      siret: formState.siret.trim() || undefined,
      vatNumber: formState.vatNumber.trim() || undefined,
      email: formState.email.trim() || undefined,
      phone: formState.phone.trim() || undefined,
      legalNotice: formState.legalNotice.trim() || undefined,
      logoDataUrl: logoRemoved ? null : formState.logoDataUrl || undefined,
      footerDataUrl: footerRemoved ? null : formState.footerDataUrl || undefined,
      logoWidthMm,
      footerHeightMm,
      estimateFollowUpDays,
      invoiceRemindDays,
    });
  };

  const handleSaveCharges = async () => {
    setFormMessage(null);
    setFormError(null);
    const amountValue = Number(chargesAmount);
    if (!chargesDate || !Number.isFinite(amountValue) || amountValue < 0) {
      setFormError('Date ou montant de charges invalide.');
      return;
    }
    await updateSettings.mutateAsync({
      chargesDate: new Date(chargesDate).toISOString(),
      chargesAmount: Math.round(amountValue * 100) / 100,
    });
    setFormMessage('Charges sauvegardees.');
  };

  const handleArchive = async () => {
    setArchiveError(null);
    setArchiveResult(null);
    try {
      const result = await archiveMutation.mutateAsync(archiveYear);
      setArchiveResult(result);
    } catch (error) {
      setArchiveError('Archivage impossible.');
    }
  };

  const handleRestore = async () => {
    setArchiveError(null);
    setArchiveResult(null);
    try {
      const result = await restoreMutation.mutateAsync(archiveYear);
      setArchiveResult(result);
    } catch (error) {
      setArchiveError('Restauration impossible.');
    }
  };

  const handleExport = async () => {
    setExportError(null);
    try {
      const blob = await ApiClient.exportData({
        type: exportType,
        format: exportFormat,
        from: exportFrom || undefined,
        to: exportTo || undefined,
        includeContacts:
          exportType === 'organizations' && exportFormat === 'json' ? exportIncludeContacts : undefined,
      });
      const extension = exportFormat === 'csv' ? 'csv' : 'json';
      const dateStamp = new Date().toISOString().slice(0, 10);
      const filename = `export-${exportType}-${dateStamp}.${extension}`;
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setExportError('Export impossible.');
    }
  };

  const handleAccountingExport = async () => {
    setAccountingExportError(null);
    try {
      const blob = await ApiClient.exportAccountingInvoices();
      const dateStamp = new Date().toISOString().slice(0, 10);
      const filename = `export-factures-compta-${dateStamp}.csv`;
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setAccountingExportError('Export comptable impossible.');
    }
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setImportFile(file);
    setImportPreview(null);
    setImportError(null);
    setImportMessage(null);
  };

  const handlePreviewImport = async () => {
    if (!importFile) {
      setImportError('Choisissez un fichier a importer.');
      return;
    }
    setImportError(null);
    setImportMessage(null);
    setIsPreviewing(true);
    try {
      const preview = await ApiClient.previewImport({
        type: importType as 'organizations' | 'contacts',
        format: importFormat === 'auto' ? undefined : importFormat,
        file: importFile,
      });
      setImportPreview(preview);
      if (preview.errors > 0) {
        setImportError('Des erreurs ont ete detectees. Corrigez le fichier avant import.');
      }
    } catch (error) {
      setImportError('Previsualisation impossible.');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleImport = async () => {
    if (!importFile || !importPreview) {
      setImportError('Previsualisez avant de lancer l import.');
      return;
    }
    if (importPreview.errors > 0) {
      setImportError('Corrigez les erreurs avant import.');
      return;
    }
    setImportError(null);
    setImportMessage(null);
    setIsImporting(true);
    try {
      const result = await ApiClient.importData({
        type: importType as 'organizations' | 'contacts',
        format: importFormat === 'auto' ? undefined : importFormat,
        file: importFile,
      });
      setImportMessage(
        `Import termine: ${result.creates} creations, ${result.updates} mises a jour, ${result.skips} ignores.`,
      );
      setImportPreview(null);
      setImportFile(null);
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
    } catch (error) {
      setImportError('Import impossible.');
    } finally {
      setIsImporting(false);
    }
  };

  const archiveSummary = useMemo(() => {
    if (!archiveResult) {
      return null;
    }
    return `Archive ${archiveResult.year}: ${archiveResult.invoices} factures, ${archiveResult.orders} commandes, ${archiveResult.estimates} devis.`;
  }, [archiveResult]);

  const importSummary = useMemo(() => {
    if (!importPreview) {
      return null;
    }
    return `Lignes: ${importPreview.total} | Creations: ${importPreview.creates} | Mises a jour: ${importPreview.updates} | Ignores: ${importPreview.skips} | Erreurs: ${importPreview.errors}`;
  }, [importPreview]);

  if (isLoading && !settings) {
    return <p>Chargement...</p>;
  }

  return (
    <section>
      <header style={headerStyle}>
        <div>
          <h2>Parametres</h2>
          <p>Configuration generale reservee aux admins.</p>
        </div>
      </header>

      <div style={gridStyle}>
        <div style={cardStyle}>
          <h3>Identite societe (ACBIM)</h3>
          <div style={formGridStyle}>
            <label>
              Nom legal
              <input
                value={formState.legalName}
                onChange={(event) => setFormState((prev) => ({ ...prev, legalName: event.target.value }))}
              />
            </label>
            <label>
              Adresse
              <input
                value={formState.addressLine1}
                onChange={(event) => setFormState((prev) => ({ ...prev, addressLine1: event.target.value }))}
              />
            </label>
            <label>
              Adresse (suite)
              <input
                value={formState.addressLine2}
                onChange={(event) => setFormState((prev) => ({ ...prev, addressLine2: event.target.value }))}
              />
            </label>
            <div style={rowGridStyle}>
              <label>
                Code postal
                <input
                  value={formState.postalCode}
                  onChange={(event) => setFormState((prev) => ({ ...prev, postalCode: event.target.value }))}
                />
              </label>
              <label>
                Ville
                <input
                  value={formState.city}
                  onChange={(event) => setFormState((prev) => ({ ...prev, city: event.target.value }))}
                />
              </label>
              <label>
                Pays
                <input
                  value={formState.country}
                  onChange={(event) => setFormState((prev) => ({ ...prev, country: event.target.value }))}
                />
              </label>
            </div>
            <div style={rowGridStyle}>
              <label>
                SIRET
                <input
                  value={formState.siret}
                  onChange={(event) => setFormState((prev) => ({ ...prev, siret: event.target.value }))}
                />
              </label>
              <label>
                TVA intracom
                <input
                  value={formState.vatNumber}
                  onChange={(event) => setFormState((prev) => ({ ...prev, vatNumber: event.target.value }))}
                />
              </label>
            </div>
            <div style={rowGridStyle}>
              <label>
                Email
                <input
                  value={formState.email}
                  onChange={(event) => setFormState((prev) => ({ ...prev, email: event.target.value }))}
                />
              </label>
              <label>
                Telephone
                <input
                  value={formState.phone}
                  onChange={(event) => setFormState((prev) => ({ ...prev, phone: event.target.value }))}
                />
              </label>
            </div>
            <label>
              Mention legale (RCS, capital)
              <input
                value={formState.legalNotice}
                onChange={(event) => setFormState((prev) => ({ ...prev, legalNotice: event.target.value }))}
              />
            </label>
            <label>
              Delai relance devis (jours)
              <input
                type="number"
                min={1}
                max={365}
                value={formState.estimateFollowUpDays}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, estimateFollowUpDays: event.target.value }))
                }
              />
            </label>
            <label>
              Delai relance factures (jours)
              <input
                type="number"
                min={1}
                max={365}
                value={formState.invoiceRemindDays}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, invoiceRemindDays: event.target.value }))
                }
              />
            </label>
            <p style={hintStyle}>
              Applique apres passage en statut "Envoye".
            </p>
            <div style={dividerStyle} />
            <h4>Logo & pied de page</h4>
            <p style={hintStyle}>
              PNG recommande. Largeur logo en mm (ex: 40). Pied de page plein bord (hauteur en mm).
            </p>
            <div style={rowGridStyle}>
              <label>
                Logo (PNG)
                <input type="file" accept="image/png" onChange={handleLogoChange} />
              </label>
              <label>
                Largeur logo (mm)
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={formState.logoWidthMm}
                  onChange={(event) => setFormState((prev) => ({ ...prev, logoWidthMm: event.target.value }))}
                />
              </label>
              <div style={buttonRowStyle}>
                <button type="button" onClick={handleClearLogo}>
                  Supprimer le logo
                </button>
                {logoError ? <span style={{ color: '#b91c1c' }}>{logoError}</span> : null}
              </div>
            </div>
            {formState.logoDataUrl ? (
              <div style={previewBoxStyle}>
                <img
                  src={formState.logoDataUrl}
                  alt="Logo ACBIM"
                  style={{
                    maxWidth: '100%',
                    height: 'auto',
                    width: formState.logoWidthMm ? `${formState.logoWidthMm}mm` : '160px',
                  }}
                />
              </div>
            ) : (
              <p style={hintStyle}>Aucun logo charge.</p>
            )}
            <div style={rowGridStyle}>
              <label>
                Pied de page (PNG)
                <input type="file" accept="image/png" onChange={handleFooterChange} />
              </label>
              <label>
                Hauteur pied de page (mm)
                <input
                  type="number"
                  min={10}
                  max={60}
                  value={formState.footerHeightMm}
                  onChange={(event) => setFormState((prev) => ({ ...prev, footerHeightMm: event.target.value }))}
                />
              </label>
              <div style={buttonRowStyle}>
                <button type="button" onClick={handleClearFooter}>
                  Supprimer le pied de page
                </button>
                {footerError ? <span style={{ color: '#b91c1c' }}>{footerError}</span> : null}
              </div>
            </div>
            {formState.footerDataUrl ? (
              <div style={{ ...previewBoxStyle, padding: 0 }}>
                <img
                  src={formState.footerDataUrl}
                  alt="Pied de page ACBIM"
                  style={{ width: '100%', height: 'auto', display: 'block' }}
                />
              </div>
            ) : (
              <p style={hintStyle}>Aucun pied de page charge.</p>
            )}
          </div>
          <div style={buttonRowStyle}>
            <button type="button" onClick={handleSave} disabled={updateSettings.isPending}>
              {updateSettings.isPending ? 'Enregistrement...' : 'Enregistrer'}
            </button>
            {formError ? <span style={{ color: '#b91c1c' }}>{formError}</span> : null}
            {formMessage ? <span style={{ color: '#15803d' }}>{formMessage}</span> : null}
          </div>
        </div>

        <div style={cardStyle}>
          <h3>Charges comptables (HT)</h3>
          <p style={{ marginTop: 0 }}>
            Saisissez le cumul des charges de l&apos;annee en cours. La dashboard utilisera cette valeur.
          </p>
          <div style={rowGridStyle}>
            <label>
              Date
              <input
                type="date"
                value={chargesDate}
                onChange={(event) => setChargesDate(event.target.value)}
              />
            </label>
            <label>
              Montant HT (EUR)
              <input
                type="number"
                min={0}
                step="0.01"
                value={chargesAmount}
                onChange={(event) => setChargesAmount(event.target.value)}
              />
            </label>
          </div>
          <div style={buttonRowStyle}>
            <button type="button" onClick={handleSaveCharges} disabled={updateSettings.isPending}>
              {updateSettings.isPending ? 'Enregistrement...' : 'Valider'}
            </button>
            {formError ? <span style={{ color: '#b91c1c' }}>{formError}</span> : null}
            {formMessage ? <span style={{ color: '#15803d' }}>{formMessage}</span> : null}
          </div>
          {chargesDate && chargesAmount ? (
            <p style={hintStyle}>
              Derniere saisie : {formatShortDate(chargesDate)} - {chargesAmount} EUR HT
            </p>
          ) : (
            <p style={hintStyle}>Aucune charge saisie pour l&apos;instant.</p>
          )}
        </div>

        <div style={cardStyle}>
          <h3>Archivage & annee</h3>
          <p style={{ marginTop: 0 }}>
            Archive toutes les factures payees de l annee choisie, ainsi que les commandes et devis
            associes.
          </p>
          <div style={rowGridStyle}>
            <label>
              Annee
              <input
                type="number"
                min={2000}
                max={2100}
                value={archiveYear}
                onChange={(event) => setArchiveYear(Number(event.target.value))}
              />
            </label>
            <div style={buttonRowStyle}>
              <button type="button" onClick={handleArchive} disabled={archiveMutation.isPending}>
                {archiveMutation.isPending ? 'Archivage...' : `Archiver l annee ${archiveYear}`}
              </button>
              <button type="button" onClick={handleRestore} disabled={restoreMutation.isPending}>
                {restoreMutation.isPending ? 'Restauration...' : `Restaurer ${archiveYear}`}
              </button>
            </div>
          </div>
          {archiveError ? <p style={{ color: '#b91c1c' }}>{archiveError}</p> : null}
          {archiveSummary ? <p style={{ color: '#0f766e' }}>{archiveSummary}</p> : null}
          <div style={{ marginTop: 12 }}>
            <strong>Voir les archives</strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <button type="button" onClick={() => navigate('/estimates?archives=1')}>
                Devis archives
              </button>
              <button type="button" onClick={() => navigate('/orders?archives=1')}>
                Commandes archivees
              </button>
              <button type="button" onClick={() => navigate('/invoices?archives=1')}>
                Factures archivees
              </button>
            </div>
          </div>
        </div>

        <div style={cardStyle}>
          <h3>Exports & sauvegardes</h3>
          <p style={{ marginTop: 0 }}>
            Les sauvegardes completes sont gerees par le serveur (cron). Ici, vous pouvez exporter des
            donnees au format CSV ou JSON. Clients = organisations + contacts.
          </p>
          <div style={rowGridStyle}>
            <label>
              Type
              <select value={exportType} onChange={(event) => setExportType(event.target.value)}>
                {exportTypes.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Format
              <select
                value={exportFormat}
                onChange={(event) => setExportFormat(event.target.value as 'csv' | 'json')}
              >
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
            </label>
            {exportType === 'organizations' && exportFormat === 'json' ? (
              <label>
                <input
                  type="checkbox"
                  checked={exportIncludeContacts}
                  onChange={(event) => setExportIncludeContacts(event.target.checked)}
                />{' '}
                Inclure contacts
              </label>
            ) : null}
          </div>
          <div style={rowGridStyle}>
            <label>
              Du
              <input
                type="date"
                value={exportFrom}
                onChange={(event) => setExportFrom(event.target.value)}
              />
            </label>
            <label>
              Au
              <input
                type="date"
                value={exportTo}
                onChange={(event) => setExportTo(event.target.value)}
              />
            </label>
          </div>
          <div style={buttonRowStyle}>
            <button type="button" onClick={handleExport}>
              Lancer export
            </button>
            {exportError ? <span style={{ color: '#b91c1c' }}>{exportError}</span> : null}
          </div>
          <div style={dividerStyle} />
          <div style={{ display: 'grid', gap: 8 }}>
            <strong>Export comptable factures</strong>
            <p style={hintStyle}>
              Exporte les factures emises (Envoyee, Payee, Relance) avec les montants et numeros legaux.
            </p>
            <div style={buttonRowStyle}>
              <button type="button" onClick={handleAccountingExport}>
                Exporter factures (CSV compta)
              </button>
              {accountingExportError ? (
                <span style={{ color: '#b91c1c' }}>{accountingExportError}</span>
              ) : null}
            </div>
          </div>
        </div>

        <div style={cardStyle}>
          <h3>Imports CSV / JSON</h3>
          <p style={{ marginTop: 0 }}>
            Importez des organisations et des contacts. Cles de rapprochement: SIRET (organisations),
            email (contacts) ou nom + adresse.
          </p>
          <div style={rowGridStyle}>
            <label>
              Type
              <select
                value={importType}
                onChange={(event) => {
                  setImportType(event.target.value);
                  setImportPreview(null);
                  setImportError(null);
                  setImportMessage(null);
                }}
              >
                {importTypes.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Format
              <select
                value={importFormat}
                onChange={(event) => {
                  setImportFormat(event.target.value as 'auto' | 'csv' | 'json');
                  setImportPreview(null);
                  setImportError(null);
                  setImportMessage(null);
                }}
              >
                {importFormats.map((format) => (
                  <option key={format.value} value={format.value}>
                    {format.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Fichier
              <input type="file" accept=".csv,application/json,text/csv" onChange={handleImportFileChange} />
            </label>
          </div>
          <div style={buttonRowStyle}>
            <button type="button" onClick={handlePreviewImport} disabled={isPreviewing || !importFile}>
              {isPreviewing ? 'Analyse...' : 'Previsualiser'}
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={!importPreview || isImporting || importPreview.errors > 0}
            >
              {isImporting ? 'Import...' : 'Importer'}
            </button>
            {importError ? <span style={{ color: '#b91c1c' }}>{importError}</span> : null}
            {importMessage ? <span style={{ color: '#15803d' }}>{importMessage}</span> : null}
          </div>
          {importSummary ? (
            <p style={{ color: importPreview?.errors ? '#b91c1c' : '#0f766e' }}>{importSummary}</p>
          ) : null}
          {importPreview ? (
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12 }}>
              <strong>Apercu (20 premieres lignes)</strong>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: 6 }}>#</th>
                    <th style={{ textAlign: 'left', padding: 6 }}>Action</th>
                    <th style={{ textAlign: 'left', padding: 6 }}>Details</th>
                    <th style={{ textAlign: 'left', padding: 6 }}>Message</th>
                  </tr>
                </thead>
                <tbody>
                  {importPreview.rows.slice(0, 20).map((row) => (
                    <tr key={`${row.index}-${row.action}`}>
                      <td style={{ padding: 6 }}>{row.index}</td>
                      <td style={{ padding: 6 }}>{row.action}</td>
                      <td style={{ padding: 6 }}>
                        {Object.entries(row.data)
                          .filter(([, value]) => value)
                          .map(([key, value]) => `${key}: ${value}`)
                          .join(' | ')}
                      </td>
                      <td style={{ padding: 6 }}>{row.message ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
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

const gridStyle: React.CSSProperties = {
  display: 'grid',
  gap: 24,
};

const cardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 12,
  padding: 16,
  border: '1px solid #e2e8f0',
  display: 'grid',
  gap: 12,
};

const formGridStyle: React.CSSProperties = {
  display: 'grid',
  gap: 10,
};

const rowGridStyle: React.CSSProperties = {
  display: 'grid',
  gap: 10,
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
};

const buttonRowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 12,
  alignItems: 'center',
  flexWrap: 'wrap',
};

const hintStyle: React.CSSProperties = {
  margin: 0,
  color: '#64748b',
  fontSize: 13,
};

const dividerStyle: React.CSSProperties = {
  height: 1,
  background: '#e2e8f0',
  margin: '8px 0',
};

const previewBoxStyle: React.CSSProperties = {
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: 8,
  padding: 12,
  display: 'flex',
  justifyContent: 'center',
};
