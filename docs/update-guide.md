# Procedure de mise a jour sans perte (Docker + Postgres)

Objectif: mettre a jour le code sans perdre les donnees.

## Principe
- Le code et la base sont separes.
- Les donnees vivent dans un volume Postgres.
- On met a jour l image, puis on applique les migrations Prisma.

## Avant toute mise a jour
- Faire un backup avec le script.
- Ne jamais utiliser un down avec suppression de volumes.
- Si possible, faire la mise a jour pendant un creux d activite.

## Variables a configurer (exemple)

```bash
export PROJECT_ROOT=/opt/acbim-crm
```
```bash
export COMPOSE_FILE=$PROJECT_ROOT/infrastructure/docker-compose.dev.yml
```
```bash
export COMPOSE_PROJECT_NAME=acbim-crm
```
```bash
export DB_SERVICE=postgres
```
```bash
export DB_USER=postgres
```
```bash
export DB_NAME=acbim_crm
```
```bash
export BACKUP_DIR=$PROJECT_ROOT/backups
```

Note: adaptez COMPOSE_FILE et DB_NAME a votre installation serveur.

## Backup (avant mise a jour)

```bash
$PROJECT_ROOT/scripts/backup.sh
```

Un fichier .dump est cree dans BACKUP_DIR.

## Mise a jour sans perte (pas a pas)
1) Mettre a jour le code (git pull ou copie de release).

```bash
cd $PROJECT_ROOT
```
```bash
git pull
```

2) Mettre a jour l image (si image distante) ou reconstruire localement.

```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME pull
```
```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME build
```

3) Redemarrer l application.

```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME up -d
```

4) Appliquer les migrations Prisma.

```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME exec -T backend pnpm prisma migrate deploy
```

5) Verifier.

```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME ps
```

## Restauration (si besoin)
1) Stopper l application.

```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME stop backend
```
```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME stop frontend
```

2) Restaurer la base (ATTENTION: ecrase les donnees courantes).

```bash
$PROJECT_ROOT/scripts/restore.sh /chemin/vers/backup.dump
```

3) Redemarrer.

```bash
docker compose -f $COMPOSE_FILE -p $COMPOSE_PROJECT_NAME up -d
```

## Permissions scripts (a faire une fois sur Ubuntu)

```bash
chmod +x $PROJECT_ROOT/scripts/backup.sh
```
```bash
chmod +x $PROJECT_ROOT/scripts/restore.sh
```

## A ne pas faire
- Ne pas utiliser: docker compose down -v
- Ne pas supprimer le volume Postgres
