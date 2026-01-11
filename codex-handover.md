# Codex Handover

## Contexte
- Projet: ACBIM CRM / React (Vite) + NestJS + Prisma + Postgres (Docker Compose)
- But produit: CRM simple (devis, commandes, factures, catalogue, organisations/contacts) avec UI FR
- Contraintes: UI en francais (ASCII si possible), coherence devis/commande/facture, Docker compose dev, backups hors UI

## Etat actuel (factuel)
- Ce qui fonctionne:
  - Auth simple + roles (admin/commercial/lecteur), page Utilisateurs
  - Devis multi-lignes, edition/versioning, duplication, conversion en commande
  - Commandes: liste + detail, assignation par ligne (admin), facturation
  - Taches: lecteur peut mettre status + temps, admin peut assigner
  - Catalogue CRUD, organisations/contacts CRUD
  - Dashboard BI mensuel + part CA par activite
  - Sections repliables devis/commandes/factures + focus via ?focus=ID
  - Parametres (admin): identite societe + exports CSV/JSON + archivage par annee
  - Parametres (admin): upload logo/pied de page (PNG) + preview + persistance
  - Layout: logo affiche au sommet du menu (via /api/settings/public)
- Ce qui casse:
  - Rien de bloque signale si schema applique et image backend rebuild
- Erreur/log cle:
  - "The column `Order.archivedAt` does not exist in the current database."
  - "Cannot find module 'express'" (image backend pas rebuild apres ajout express)

## Objectif immediat
- Finaliser mise en page + export devis/factures en s appuyant sur Parametres
- Definition of Done:
  - /api/orders, /api/estimates, /api/invoices, /api/settings -> 200 OK
  - Sections repliables + filtres OK
  - Page Parametres charge + sauvegarde (logo/footer persiste)

## Zone de code
- Fichiers cles:
  - backend/prisma/schema.prisma : archivedAt + CompanySettings
  - backend/src/modules/settings/* : identite societe + exports + archivage
  - backend/src/main.ts : body limit 10mb (logo/footer)
  - backend/src/modules/orders/orders.service.ts : list(includeArchived) + detail
  - backend/src/modules/estimates/estimates.service.ts : list(includeArchived)
  - backend/src/modules/invoices/invoices.service.ts : list(includeArchived)
  - backend/src/modules/orders/orders.service.ts : getDetails + assignLine
  - frontend/src/pages/EstimatesPage.tsx : sections + focus + cartes devis
  - frontend/src/pages/OrdersPage.tsx : sections + focus + detail commande + assignation par ligne
  - frontend/src/pages/InvoicesPage.tsx : sections + focus + filtres org
  - frontend/src/pages/OrganizationsPage.tsx : liste simplifiee
  - frontend/src/pages/OrganizationDetailPage.tsx : fiche organisation (infos/contacts/historique)
  - frontend/src/pages/EstimateEditorPage.tsx : creation/edition devis + preselect org via ?org
  - frontend/src/pages/SettingsPage.tsx : Parametres admin
  - frontend/src/components/layout/AppLayout.tsx : logo sidebar (settings public)
  - frontend/src/components/layout/AppLayout.css : styles logo sidebar
  - frontend/src/lib/types.ts / frontend/src/lib/api.ts : types et endpoints
- API/Types importants:
  - /api/organizations/:id + /summary
  - /api/orders/:id/details
  - /api/orders/:id/lines/:lineId/assign (admin)
  - /api/tasks (status + timeSpentMinutes)
  - /api/settings (GET/PUT)
  - /api/settings/public (logo/footer pour UI)
  - /api/settings/archive + /archive/restore
  - /api/settings/exports?type=&format=&from=&to=

## Derniers changements
- Split Organisations: liste + page fiche organisation dediee
- Suppression "responsable" dans le catalogue; assignation par ligne dans commandes
- Orders: badge statut + couleurs; suppression du select statut
- Facturation: creation facture supprime les tasks de la commande
- Ajout champs legaux client sur organization (adresse/SIRET/TVA)
- Sections repliables devis/commandes/factures + liens historiques cliquables
- Page Parametres (admin) + archivage + exports CSV/JSON
- Parametres: upload logo/pied de page (PNG) + persistance
- Sidebar: logo applique en haut du menu

## Hypotheses a verifier
- Schema applique en base (sinon 500)
- Role lecteur limite a /tasks
- BI activite encore basee sur le libelle (heuristique)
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
