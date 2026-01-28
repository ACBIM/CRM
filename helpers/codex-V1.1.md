# Plan V1.1 (brouillon) - CRM ACBIM

## Contexte lu

Source: `helpers/DEV CRM.txt` (section "20260123 Modif vers la V1.1") et
`helpers/instruction_codex_numerotation_factures_avoirs.md`.

## Questions ouvertes (avant dev)

1. **Taches en jours**: faut-il convertir l'historique existant (ex: 8h = 1j) ou
   considere que les anciennes valeurs "heures" deviennent "jours" (risque)? Oui on converti comme tu le propose : 8h = 1j)
2. **Rentabilite "CA drone / jours drone"**: comment identifier une tache "drone" ?
   - par type de tache ? par super categorie d'article ? par mot-cle ? Les tâches sont déclaré et correspondent aux articles, donc ramener ça au final vers la "super catégorie" correspondante à l'article -> la tâche
3. **Dupliquer devis**: la fonction existe deja dans l'UI actuelle. Confirmer si tu veux
   une autre logique (ex: duplication en version +1) ou juste verifier que c'est ok. A parfait mais je ne vois pas le bouton
4. **Objet + client visible dans commandes / factures / taches**: confirmer le format
   attendu (ex: "Client - Objet devis") et si on doit le rendre cliquable. ok pour le format proposé, pas besoin de rendre cet élément cliquable.
5. **Avoirs (rappel)**:
   - Creation d'avoir autorisee quel que soit le statut de la facture.
   - Avoir toujours editable (montant ajustable, pas force en total).

Si tu valides ces points, on enchaine.

## Plan d'action V1.1 (numerote pour "go")

1. **Etat des lieux rapide**
   - Verifier ce qui est deja fait (dupliquer devis, auto logout, etc.)
   - Lister les ecrans impactes (Estimates, Orders, Invoices, Tasks, Dashboard, Catalog).

2. **Schema & migration (base)**
   - Ajouter `CatalogItem.starRating` (int 0-5) pour le "niveau d'etoiles".
   - Ajouter `Estimate.objectComment` (string) pour commentaire sous objet.
   - Ajouter champs de numerotation legale + avoirs selon l'instruction:
     `DocumentSequence`, `DocumentSequenceType`, `InvoiceKind.CREDIT_NOTE`,
     `Invoice.legalNumber/legalYear/legalIndex/creditedInvoiceId`.
   - Decider du stockage temps taches en **jours** (nouveau champ ou reusage).

3. **Back - devis**
   - Conversion devis -> commande => statut devis passe a "Accepte".
   - Sauvegarde/lecture du `objectComment` (API).
   - PDF devis: objet en gras avant liste + commentaire sous objet (si present).
   - Nom de fichier PDF: `ACBIM_devis-DEV-YYYY-XXXX`.

4. **Back - catalog**
   - API pour lire / modifier `starRating`.
   - API pour filtrer par super categorie + recherche (nom/description).

5. **Front - devis (UI)**
   - Ajouter champ "commentaire sous objet" + hint utilisateur (visible sur PDF).
   - Dropdown articles:
     - tri par etoiles (desc),
     - filtre super categorie,
     - typeahead (nom + description).
   - Retenir l'etat replie/deplie des sections (localStorage).

6. **Front - catalog (UI)**
   - Sections pliables dans le catalogue.
   - Edition des etoiles (0-5) par item.

7. **Taches**
   - Saisie en jours (0.25/0.5/1) au lieu d'heures.
   - Conserver les taches (ne plus supprimer a la facturation).
   - Mettre des sections de rangement repliable par statuts.
   - Ajuster calculs / affichages (totaux).

8. **Dashboard - rentabilite**
   - Ajouter indicateur: ex "CA drone / jours drone".
   - Definir regle de mapping "drone" (point 2 des clarifications).
   - Ne pas oublier la RAZ pour chaque nouvelle année.

9. **Session / deconnexion**
   - Passer TTL a 1h (backend + front si besoin).

10. **Avoirs & numerotation legale**

- Implementer sequences transactionnelles (no gaps).
- Emission facture => attribution numero legal.
- Creation / emission d'avoir (Invoice.kind = CREDIT_NOTE).
- Interdiction de supprimer une facture à partir du statut envoyée.
- Tests basiques (concurrence, reset annuel).
- Prévoir un export depuis la page "settings" de la pile de factures et d'avoirs en csv avec les séparteurs qui sont aligné sur les status.
- autoriser la création d’avoir sur facture qui est dans n'importe quel statut
- Avoir total par défaut : Toujours laisser éditable les montants

11. **Front - factures / avoirs**

- Bouton "Emettre" (si DRAFT) + creation d'avoir depuis facture.
- Affichage numeros legaux (FAC/AVO).
- Export PDF filename: `ACBIM_Facture-FAC-YYYY-XXXX` (et AVO pour avoirs).

12. **Verification & smoke tests**

- Conversion devis -> commande (statut ok).
- Devis PDF: objet/commentaire ok.
- Facture: numerotation + avoir sans trou.
- Tasks en jours + dashboard rentabilite.

---

Si tu veux, je peux transformer ce plan en checklist executable (tests + commandes).
