# Infrastructure

## Démarrage stack dev
```bash
cd infrastructure
docker compose -f docker-compose.dev.yml up --build
```

Services inclus :
- PostgreSQL 15 (`localhost:5432`)
- API backend (port 4000)
- Frontend Nginx (port 5173)

## Déploiement OVH (idée)
1. Builder les conteneurs (`docker build -t registry/ backend`)
2. Pousser vers registry OVH
3. Déployer sur VPS (docker compose prod) ou hébergement web (frontend build statique + API Node).

Scripts de déploiement à compléter :
- `deploy-api.ps1`
- `deploy-front.ps1`
