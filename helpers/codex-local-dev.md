# CODEX_WORKFLOW — ACBIM CRM (Vibe coding, dev assisté)
Ce document définit le **process** et les **garde-fous** à respecter pour toute modification du CRM.
Objectif : itérer vite, sans casser déploiement / CORS / routes / DB / migrations.

---

## 1) Mode de travail (obligatoire)
### Cycle standard pour CHAQUE demande utilisateur
1) **Plan d’action** (court, étape par étape)
2) **Questions** (uniquement si nécessaire pour éviter ambiguïté produit)
3) **Liste des fichiers modifiés** (prévision)
4) **Blocs de code** (diffs ou fichiers complets) à soumettre à validation
5) **Commandes de test local** (curl + UI)
6) Attendre validation → puis proposer l’étape suivante

> Interdiction : gros refactor “en passant”. Toute amélioration non demandée doit être proposée à part.

---

## 2) Règles d’architecture (ne jamais casser)

### 2.1 Frontend → API : JAMAIS d’URL absolue codée
- Le frontend doit utiliser **`VITE_API_URL=/api`**
- Le navigateur doit appeler **`/api/...` sur le même host que le frontend** (5173 en local)
- AUCUN appel du navigateur ne doit partir vers :
  - `http://localhost:4000/...`
  - `http://192.168.x.x:4000/...`
  - (sauf tests manuels dans un terminal)

### 2.2 Nginx frontend fait 2 choses obligatoires
1) **SPA fallback** (React Router) : toutes les routes -> `index.html`
2) **Proxy `/api`** -> backend

Fichiers de référence :
- `frontend/nginx.conf` doit contenir :
  - `try_files $uri $uri/ /index.html;`
  - `location /api/ { proxy_pass http://backend:4000/api/; }`
- `frontend/Dockerfile` doit contenir :
  - `COPY nginx.conf /etc/nginx/conf.d/default.conf`

### 2.3 Backend : API sous `/api`
- `/` peut renvoyer 404, c’est OK.
- Health attendu : `/api/health`

---

## 3) Prisma / Database (règles de sécurité)
### 3.1 Local dev (Docker Desktop)
- OK pour `migrate dev` et `reset` SI l’utilisateur le demande explicitement (perte de données).
- Ne jamais faire un reset silencieux.

### 3.2 Serveur Ubuntu
- **Interdit** : `prisma migrate dev`, `migrate reset`, `down -v`
- Autorisé : `prisma migrate deploy` uniquement

### 3.3 Si une tâche change le schéma Prisma
Codex doit :
1) annoncer “migration nécessaire”
2) proposer un nom de migration
3) inclure le dossier `backend/prisma/migrations/...` dans les changements
4) fournir la commande serveur à exécuter plus tard :
   `pnpm prisma migrate deploy`

---

## 4) Définition des tests minimum (obligatoires)
Après chaque modification (même UI), Codex doit fournir ces tests :

### 4.1 Smoke tests réseau
Depuis le terminal (machine dev) :

- Front proxy OK :
  `curl -i http://localhost:5173/api/health` -> 200

- Route SPA OK :
  `curl -I http://localhost:5173/login` -> 200 (pas 404)

### 4.2 Smoke tests UI (manuel)
- Ouvrir `http://localhost:5173/login`
- Login OK
- Naviguer sur la page modifiée
- Vérifier que la donnée s’affiche/sauvegarde

### 4.3 Si la feature touche “devis / facture / commande”
Ajouter test API minimal (si endpoint existant) ou test UI de création/édition.

---

## 5) Workflow Docker Desktop (référence)
On lance surtout :

- Backend :
  `docker compose -f infrastructure/docker-compose.dev.yml up -d --build backend`

- Frontend :
  `docker compose -f infrastructure/docker-compose.dev.yml up -d --build frontend`

Si DB nécessaire :
- `docker compose -f infrastructure/docker-compose.dev.yml up -d postgres`

Reset DB (local uniquement, sur demande) :
- Option forte (perte totale) :
  `docker compose -f infrastructure/docker-compose.dev.yml down -v`
  puis relancer postgres/backend/frontend

---

## 6) Format attendu pour une tâche “feature”
Pour une demande type : “Ajouter un champ commentaire dans les devis”
Codex doit livrer :

1) **Plan**
   - DB: ajout champ (si persistant)
   - API: DTO + validation + service + prisma
   - Front: formulaire + affichage + liste/détail
   - Migration + tests

2) **Questions**
   - commentaire obligatoire ?
   - longueur max ?
   - visible dans PDF devis ?

3) **Livraison code**
   - liste fichiers modifiés
   - patchs/diffs

4) **Tests**
   - commandes curl
   - pas à pas UI

---

## 7) Garde-fou anti-CORS (check final)
Avant de proposer “c’est terminé”, Codex doit vérifier :

- Dans le front, l’API base URL est **`/api`** (pas de `localhost:4000`)
- Le proxy `/api` renvoie 200 :
  `curl http://localhost:5173/api/health`

---

## 8) Déploiement serveur (rappel pour plus tard)
Quand une version est validée localement :
- `git pull` sur serveur
- rebuild services concernés
- si migrations : `prisma migrate deploy`
- tests : `curl http://localhost:5173/api/health` (depuis serveur) + login UI

---

## 9) Interdictions explicites (anti surprise)
- Ne jamais modifier `infrastructure/docker-compose.dev.yml` sans l’annoncer.
- Ne jamais changer la stratégie `/api` + proxy nginx sans une proposition séparée.
- Ne jamais supprimer ou régénérer des migrations existantes.
- Ne jamais “optimiser” l’architecture en même temps qu’une feature métier.
