# Architecture fonctionnelle

## Frontend
- React + Vite + TypeScript
- React Query pour la data, Zustand prévu pour état local complexe
- Routing SPA et composants modulaires (CRM, Devis, Facturation)

## Backend
- NestJS (REST) + Prisma
- Modules découplés : organisations, contacts, catalogue, devis (versioning), commandes, factures, templates
- Auth JWT & RBAC à ajouter
- Service de rendu PDF via Puppeteer (future itération)

## Données
- PostgreSQL comme source autoritative
- Stockage template PDF dans OVH Object Storage S3-like
- Historisation des devis via table `EstimateVersion`

## Déploiement
- Docker pour bundler API + front
- OVH : API sur VPS (docker compose) + Front sur hébergement web ou conteneur nginx
- CI/CD GitHub Actions (à créer) pour lint/test/build + push images
