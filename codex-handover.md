# Codex Handover

## Contexte
- Projet: ACBIM CRM / React (Vite) + NestJS + Prisma + Postgres (Docker Compose)
- But produit: CRM simple (devis, commandes, factures, catalogue, organisations/contacts) avec UI FR
- Contraintes: UI en francais (ASCII si possible), coherence devis/commande/facture, Docker compose dev, backups hors UI

## Etat actuel (factuel)
- Ce qui fonctionne:
  - Auth simple + roles (admin/commercial/lecteur), page Utilisateurs
  - Devis multi-lignes, edition/versioning, duplication, conversion en commande
  - Devis: ordre des lignes (position) + boutons Monter/Descendre
  - Commandes: liste + detail, assignation par ligne (admin), facturation
  - Commandes: detection "facturee" basee sur hasInvoice (inclut archives)
  - Factures: verrouillage de statut (Valider/Modifier) + detail complet + snapshot taches
  - Taches: lecteur peut modifier status + temps, admin peut assigner
  - Catalogue CRUD, organisations/contacts CRUD
  - Dashboard BI mensuel + part CA par activite
  - Sections repliables devis/commandes/factures + focus via ?focus=ID
  - Parametres (admin): identite societe + exports CSV/JSON + archivage par annee
  - Parametres (admin): upload logo/pied de page (PNG) + preview + persistance
  - Layout: logo affiche au sommet du menu (via /api/settings/public)
  - CTA "Creer un devis" stylise (liste devis, fiche org, creation)
- Ce qui casse:
  - Si le backend n'est pas rebuild, /orders ne renvoie pas hasInvoice -> bouton "Creer facture" peut reapparaitre avec archives
- Erreur/log cle:
  - "The column `Order.archivedAt` does not exist in the current database."
  - "The column `EstimateLine.position` does not exist in the current database."
  - "Cannot find module 'express'" (image backend pas rebuild)

## Objectif immediat
- Ajuster la mise en page PDF devis/factures (logo/pied, validite 30j, description, objet)
- Definition of Done:
  - /api/orders, /api/estimates, /api/invoices, /api/settings -> 200 OK
  - Sections repliables + filtres OK
  - Page Parametres charge + sauvegarde (logo/footer persiste)

## Zone de code
- Fichiers cles:
  - backend/prisma/schema.prisma : archivedAt + CompanySettings + EstimateLine.position
  - backend/src/modules/settings/* : identite societe + exports + archivage
  - backend/src/modules/invoices/invoices.service.ts : lock/unlock status + snapshot invoiceTasks
  - backend/src/modules/invoices/invoices.controller.ts : /invoices/:id/lock + /unlock
  - backend/src/modules/orders/orders.service.ts : hasInvoice + getDetails + assignLine
  - backend/src/modules/estimates/estimates.service.ts : ordering des lignes
  - frontend/src/pages/EstimatesPage.tsx : sections + focus + cartes devis + CTA
  - frontend/src/pages/OrdersPage.tsx : sections + focus + detail commande + assignation par ligne
  - frontend/src/pages/InvoicesPage.tsx : sections + focus + filtres org + verrouillage statut
  - frontend/src/pages/EstimateEditorPage.tsx : creation/edition + ordre des lignes + CTA
  - frontend/src/pages/OrganizationDetailPage.tsx : fiche organisation + CTA
  - frontend/src/pages/SettingsPage.tsx : Parametres admin
  - frontend/src/components/layout/AppLayout.tsx : logo sidebar (settings public)
  - frontend/src/components/layout/AppLayout.css : styles logo sidebar
  - frontend/src/lib/types.ts / frontend/src/lib/api.ts : types et endpoints
- API/Types importants:
  - /api/organizations/:id + /summary
  - /api/orders/:id/details
  - /api/orders/:id/lines/:lineId/assign (admin)
  - /api/tasks (status + timeSpentMinutes + comment)
  - /api/invoices/:id/lock + /unlock
  - /api/settings (GET/PUT)
  - /api/settings/public (logo/footer pour UI)
  - /api/settings/archive + /archive/restore
  - /api/settings/exports?type=&format=&from=&to=

## Derniers changements
- Orders API: ajout hasInvoice (inclut factures archivees) + UI basee sur hasInvoice
- Factures: verrouillage statut (Valider/Modifier) + endpoints lock/unlock
- Devis: ordre des lignes via position + boutons Monter/Descendre
- CTA "Creer un devis" mise en avant (taille/couleur)

## Hypotheses a verifier
- Schema applique en base (sinon 500)
- Role lecteur limite a /tasks
- Backend rebuild apres ajout express (sinon crash)

## Commandes utiles
```bash
docker compose -f infrastructure/docker-compose.dev.yml up --build -d
```
```bash
corepack pnpm --version
```
```bash
docker compose -f infrastructure/docker-compose.dev.yml exec backend pnpm prisma db push
```
```bash
docker compose -f infrastructure/docker-compose.dev.yml exec backend pnpm prisma generate
```
```bash
docker compose -f infrastructure/docker-compose.dev.yml logs -f backend
```
