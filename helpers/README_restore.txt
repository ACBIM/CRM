BKP=/srv/backup/crm_2026-01-23_145556
TS=2026-01-23_145556

cat > "$BKP/README_restore.txt" <<'EOF'
BACKUP CRM ACBIM - Restauration (résumé)

1) Emplacement
- Backup: /srv/backup/crm_2026-01-23_145556

2) Fichiers importants
- Dump DB (custom): postgres/acbim_crm_2026-01-23_145556.dump
- Globals (roles): postgres/globals_2026-01-23_145556.sql
- Compose utilisé: compose/docker-compose.dev.yml
- Compose rendu: compose/compose_rendered.yml
- Etat docker: state/*

3) Restauration base (exemple sur un postgres vierge)
ATTENTION: cette commande écrase la base cible.
- Créer une base vide (si nécessaire), puis:
  pg_restore -U acbim -d acbim_crm --clean --if-exists acbim_crm_2026-01-23_145556.dump

4) Remise en route du stack
- Se placer dans /home/acbim/acbim-crm/infrastructure
- Relancer:
  docker compose -f docker-compose.dev.yml up -d

EOF

ls -lh "$BKP/README_restore.txt"




Petit extra (recommandé) : calculer un checksum des dumps

Comme ça tu sais si un fichier a été corrompu plus tard :

BKP=/srv/backup/crm_2026-01-23_145556
sha256sum "$BKP/postgres/"* > "$BKP/postgres/SHA256SUMS.txt"
cat "$BKP/postgres/SHA256SUMS.txt"
