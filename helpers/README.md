# ACBIM CRM Platform

Monorepo pour l'application CRM/Devis ACBIM : frontend React/Vite, backend NestJS, infrastructure OVH et documentation.

## Structure
- `frontend/` : application React (Vite) + React Query/Zustand.
- `backend/` : API NestJS (TypeScript) + PostgreSQL (Prisma) + rendu PDF.
- `infrastructure/` : docker-compose, scripts de déploiement OVH, config nginx.
- `docs/` : cahier des charges, architecture, procédures.

## Dépendances globales
- Node.js 20+
- PNPM (recommandé) ou npm
- Docker Desktop (pour le stack dev)
- PostgreSQL client CLI (optionnel)

## Scripts de base (à venir)
- `pnpm install` dans `frontend/` et `backend/`
- `pnpm dev` pour lancer chaque pile
- `docker compose -f infrastructure/docker-compose.dev.yml up`

## Environnements
Copier `.env.example` vers `backend/.env` et `frontend/.env` puis adapter.

## Roadmap
1. Auth & CRM de base
2. Module devis/catalogue + PDF
3. Workflow commande/facturation
4. Tableau de bord BI & optimisations
