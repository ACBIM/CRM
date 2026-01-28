Objectif: préparer une release CRM V1.1 et la déployer sur Ubuntu serveur SANS perte de données et SANS downtime surprise.
Contraintes:
- Ne pas toucher au volume Postgres (pas de down -v).
- Migrations Prisma: uniquement migrate deploy en serveur.
- Front doit rester en /api via proxy nginx (pas de CORS, pas d’URL absolue).

Avant de proposer un plan, collecte et me demande/extrais ces infos (avec commandes à exécuter sur le serveur si besoin) :

1) Chemin du projet sur le serveur (ex: /home/acbim/acbim-crm)
2) Quel fichier docker-compose est utilisé en “prod” (nom + chemin exact)
3) Noms exacts des services (frontend/backend/postgres) et noms des containers
4) Méthode actuelle de lancement
   - docker compose up -d manuel ? via systemd ? cron ? autre ?
   - si systemd: nom du service et son unit file
5) Infos DB (sans exposer en clair dans le chat si possible)
   - DB name, user, host, port
   - où est stockée la DATABASE_URL (compose env / env_file / .env)
   - volume docker Postgres utilisé + point de montage
6) Stratégie de backup
   - dernier backup OK ? où ? format ? fréquence ?
   - procédure de restore testée ?
7) Gestion des versions
   - branche/tag à déployer (main? tag v1.1?)
   - y a-t-il un changelog / versionnement ?

Contrôles techniques à faire AVANT déploiement (serveur):
A) état des containers:
   docker compose -f <compose-prod> ps
   docker compose -f <compose-prod> logs --tail=200 backend
B) santé API:
   curl -sS http://127.0.0.1:<PORT_FRONT>/api/health || curl -sS http://127.0.0.1:<PORT_BACK>/api/health
C) état migrations prisma:
   docker compose -f <compose-prod> exec backend pnpm prisma migrate status
D) check espace disque:
   df -h
E) check volumes docker:
   docker volume ls | grep -i postgres

Plan attendu:
- Plan de déploiement étape par étape avec 2 scénarios:
  1) “safe” (backup + deploy + rollback)
  2) “zéro downtime” si possible (à défaut: downtime minimal)
- Commandes exactes pour:
  - backup DB avant migration
  - appliquer migrations (migrate deploy)
  - rebuild & restart services
  - vérifications post-déploiement
  - rollback (revenir à tag précédent + restore DB si nécessaire)
- Ne PAS modifier l’infra (nginx / proxy / ports) sans une proposition séparée.
