## Contexte
- Projet: ACBIM CRM
- Stack: React (Vite) + NestJS + Prisma + Postgres + Docker Compose
- Objectif: CRM interne (devis, commandes, factures, taches, catalogue, users)
- Contraintes: UI en francais, docker only, pas de libs BI lourdes

## Etat actuel (V1)
- Fonctionnel:
  - Auth + roles (admin, commercial, lecteur)
  - Devis versionnes, conversion commande, factures (standard/situation/solde)
  - Gestion sous-traitance globale devis/commande (hors totaux)
  - Catalogue avec super categories (renommage possible, suppression interdite)
  - Dashboard enrichi (stats par categorie, resultats, relances, etc.)
  - Parametres: logo, footer, delais relance, charges pour resultat net
  - PDF devis ok avec gabarits MEP_DEVIS
  - PDF factures: gabarits Devis page 1/2 + page bancaire Fact en derniere page
  - Date facture modifiable + recalcul echeance (si non verrouille)
- Points a surveiller:
  - Export PDF factures: a valider en QA visuelle
  - Relances auto basees sur updatedAt (pas sentAt)
  - Verrouillage statut facture admin-only

## Identifiants par defaut
- contact@acbim.fr / @cbiM_15000!!! (crees si DB vide)

## Fichiers cles
- Backend:
  - backend/src/modules/estimates/estimates.service.ts
  - backend/src/modules/invoices/invoices.service.ts
  - backend/src/modules/orders/orders.service.ts
  - backend/src/modules/settings/settings.service.ts
- Frontend:
  - frontend/src/pages/EstimatesPage.tsx
  - frontend/src/pages/EstimateEditorPage.tsx
  - frontend/src/pages/OrdersPage.tsx
  - frontend/src/pages/InvoicesPage.tsx
  - frontend/src/pages/DashboardPage.tsx

## Commandes utiles
```bash
docker compose -f infrastructure/docker-compose.dev.yml up -d --build backend

docker compose -f infrastructure/docker-compose.dev.yml up -d --build frontend

docker compose -f infrastructure/docker-compose.dev.yml logs -f --tail=200 backend
```

## Prochaines etapes possibles
- QA PDF factures/situations/soldes
- V1.1: pagination, aggregation backend pour dashboard, sentAt pour relances
