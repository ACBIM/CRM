# Audit V1 - ACBIM CRM

## Portee et methode
- Revue statique du code (backend, frontend, schema Prisma)
- Pas de tests executes, pas de charge/perf en prod

## Synthese rapide
L app est fonctionnelle pour la V1, mais quelques points techniques peuvent poser probleme en prod (securite, relances, volume de donnees, PDF). Les risques majeurs sont listes en premier, avec des explications simples et des pistes d amelioration.

## Desordre / risques par importance

### Critique / Priorite 1
- Compte admin par defaut code en dur (email + mot de passe) cree automatiquement si la base est vide. Si l instance est exposee, c est un risque majeur. A minima: passer ces valeurs en variables d env et desactiver la creation automatique en prod.
  - Fichier: `backend/src/modules/auth/auth.service.ts`

### Eleve / Priorite 2
- Relance automatique basee sur `updatedAt` et non sur une date d envoi. Toute modification de devis/facture repousse la relance sans le vouloir. Ajouter un champ `sentAt` ou `statusChangedAt` serait plus fiable.
  - Fichiers: `backend/src/modules/estimates/estimates.service.ts`, `backend/src/modules/invoices/invoices.service.ts`
- Verrouillage de statut facture reserve aux admins (routes lock/unlock). Si des commerciaux doivent valider, ils seront bloques. Clarifier la regle metier et ajuster les roles.
  - Fichiers: `backend/src/modules/invoices/invoices.controller.ts`, `frontend/src/pages/InvoicesPage.tsx`
- Export PDF base sur des gabarits fichiers. Si un template manque ou change de nom, l export casse. Ajouter un controle au demarrage + message d erreur clair.
  - Fichiers: `backend/src/modules/estimates/estimates.service.ts`, `backend/src/modules/invoices/invoices.service.ts`, `backend/assets/MEP_DEVIS/*`

### Moyen / Priorite 3
- Listes non paginees: front charge toutes les donnees (devis, commandes, factures) et calcule des stats cote client. Avec plusieurs annees de donnees, ca va ralentir.
  - Fichiers: `frontend/src/pages/EstimatesPage.tsx`, `frontend/src/pages/OrdersPage.tsx`, `frontend/src/pages/InvoicesPage.tsx`, `frontend/src/pages/DashboardPage.tsx`
- Logique PDF dupliquee entre devis et factures (beaucoup de code similaire). Risque de divergence et d erreurs de mise en page. Un module partage ou service PDF reduirait ce risque.
  - Fichiers: `backend/src/modules/estimates/estimates.service.ts`, `backend/src/modules/invoices/invoices.service.ts`
- Validation metier surtout cote front (ex: remise, lignes sans prix). Si une requete API contourne l UI, des valeurs incoherentes peuvent passer. Ajouter des garde-fous cote backend.
  - Fichiers: `frontend/src/pages/EstimateEditorPage.tsx`, `backend/src/modules/estimates/estimates.service.ts`

### Faible / Priorite 4
- Scripts de deploiement laisses en TODO. Pas bloquant, mais a finaliser avant prod.
  - Fichiers: `infrastructure/deploy-front.ps1`, `infrastructure/deploy-api.ps1`
- Peu de tests automatises. A minima: tests de services critiques (devis, factures, conversion commande).

## Reflet par couche

### Backend (NestJS)
- Bon niveau de structuration par modules, mais logique metier parfois concentree dans les services. Risque de complexite a long terme.
- Les relances automatiques sont declenchees lors du listing. Si personne ne visite, la relance ne bouge pas. Un job planifie serait plus fiable.
- Verrouillage statut facture admin-only: clarifier la regle metier.

### Frontend (React)
- UI fonctionnelle, mais beaucoup de styles inline et de logique dans les pages. Difficile a maintenir si les pages grossissent.
- Pas de pagination ni de virtualisation des listes.
- Export PDF facture ajoute, mais il faut verifier l UX (message d erreur, loader).

### BDD (Prisma/Postgres)
- Schema coherent. Attention aux futurs champs de statut et dates (preferrer `sentAt` / `statusChangedAt`).
- Pour V1.1, privilégier des migrations non destructives (champs nullables, backfill par script).

## Deploiement V1.1 sans perte de donnees
1. Sauvegarde avant chaque release (pg_dump).
2. Utiliser des migrations Prisma (`prisma migrate deploy`) dans le container backend. Ne jamais faire `migrate reset` en prod.
3. Ajouter des champs avec default/null d abord, remplir (script/backfill), puis rendre obligatoires si besoin.
4. Garder la DB dans un volume Docker persistant. Ne jamais supprimer le volume en update.
5. Deployer en 2 temps si besoin: backend (migrations), puis frontend.
6. En cas de changement lourd, prevoir un script de migration de donnees et un rollback plan simple.

## Propositions V1.1 (faciles)
- Ajouter `sentAt` pour devis/factures pour des relances fiables.
- Aggregations cote backend pour le dashboard (plus rapide).
- Options de pagination pour devis/commandes/factures.
- Variable d env pour le compte admin par defaut.
