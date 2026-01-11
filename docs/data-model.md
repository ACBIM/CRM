# Modèle de données (récap)

## Entités clés
- **User** : comptes internes (role ADMIN/COMMERCIAL/LECTURE)
- **Organization / Contact** : base CRM
- **CatalogItem** : articles type (scan 3D, drone...)
- **Estimate** + **EstimateVersion** : devis avec historique complet
- **Order** : workflow post-validation
- **Situation** : jalons marché public
- **Invoice** : facturation + statuts
- **TemplateAsset** : fonds PDF personnalisés

## Relations majeures
- Organization 1..n Contact
- Organization 1..n Estimate
- Estimate 1..n EstimateVersion
- Estimate 1..1 Order
- Order 1..n Situation
- Order 1..n Invoice

Schema Prisma dans `backend/prisma/schema.prisma`.
