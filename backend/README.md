# Backend (API NestJS)

API REST pilotant CRM/Devis ACBIM. Implémentation initiale in-memory pour tester les flux.

## Scripts
- `pnpm install`
- `pnpm dev` pour lancer Nest en watch
- `pnpm prisma:migrate` pour appliquer le schéma (à exécuter avec PostgreSQL)
- `pnpm test` / `pnpm test:e2e`

## Modules inclus
- Health: ping pour monitoring
- Organizations & Contacts: base CRM
- Catalog: articles forfait/m²/hectare
- Estimates: création de devis avec historisation
- Orders: conversion devis → commandes
- Invoices: facturation simple avec statuts
- Templates: stockage métadonnées templates PDF

Les données sont pour l'instant conservées en mémoire afin de pouvoir maqueter. Brancher Prisma/PostgreSQL pour persister réellement.
