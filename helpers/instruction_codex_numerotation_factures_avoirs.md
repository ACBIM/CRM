# Instruction Codex — Numérotation légale Factures/Avoirs sans trou + reset annuel (Prisma)

## Contexte
Le CRM génère aujourd’hui les factures à partir des devis/commandes en réutilisant un incrément lié au devis → cela crée des “sauts” si un devis est refusé. Il faut **séparer** la numérotation légale des factures et des devis.

## Objectif
1) Ajouter une séquence annuelle **indépendante** pour :
   - Factures (`FAC-YYYY-0001`)
   - Avoirs (`AVO-YYYY-0001`)
2) Attribuer le numéro légal **uniquement lors de l’émission = statut envoyer** (pas en brouillon).
3) Implémenter les avoirs comme des `Invoice` de type `CREDIT_NOTE` (pas une table séparée), reliées à la facture d’origine.
4) Garantir : **pas de trou**, **pas de doublon**, même en concurrence (2 users).

---

## A) Modifs Prisma (`schema.prisma`)

### 1) Ajouter enum + table de séquences
Créer :

```prisma
enum DocumentSequenceType {
  INVOICE
  CREDIT_NOTE
}

model DocumentSequence {
  id         String               @id @default(cuid())
  type       DocumentSequenceType
  year       Int
  lastNumber Int                  @default(0)
  updatedAt  DateTime             @updatedAt

  @@unique([type, year])
}
```

### 2) Étendre `InvoiceKind`
Ajouter `CREDIT_NOTE` :

```prisma
enum InvoiceKind {
  STANDARD
  SITUATION
  SOLDE
  CREDIT_NOTE
}
```

### 3) Ajouter champs “numéro légal” + lien facture d’origine dans `Invoice`
Dans `model Invoice`, ajouter :

```prisma
legalNumber String? @unique
legalYear   Int?
legalIndex  Int?

creditedInvoiceId String?
creditedInvoice   Invoice?  @relation("CreditLink", fields: [creditedInvoiceId], references: [id])
credits           Invoice[] @relation("CreditLink")
```

**Règle** : `legalNumber` est `NULL` tant que `status = DRAFT`. Il devient non-NULL uniquement au moment d’émettre.

Ensuite : générer la migration Prisma.

---

## B) Règles métier (à coder)

### 1) Brouillon ≠ numéro officiel
- Création facture depuis devis/commande → `Invoice.status = DRAFT`, `legalNumber = null`
- Création avoir → `Invoice.kind = CREDIT_NOTE`, `status = DRAFT`, `legalNumber = null`, `creditedInvoiceId` requis

### 2) Émission (facture ou avoir) = prise du prochain numéro
Lors du changement de statut en statut = Envoyer :
- Définir `issueDate = now()` si null
- Calculer `year = issueDate.getFullYear()`
- Obtenir le prochain index via `DocumentSequence` (transaction)
- Construire :
  - si `kind = CREDIT_NOTE` → `AVO-${year}-${pad4(index)}`
  - sinon → `FAC-${year}-${pad4(index)}`
- Écrire dans l’`Invoice` :
  - `legalIndex = index`, `legalYear = year`, `legalNumber = ...`
  - `status = ISSUED` (ou statut existant non-brouillon)
- Générer le PDF **après** attribution du numéro (important)

### 3) Interdictions
- Interdire suppression hard d’une Invoice `ISSUED`
- Une facture erronée se corrige via un avoir (pas suppression)

---

## C) Fonction critique : `getNextSequenceIndex` (transactionnelle)

### À implémenter dans un service backend (Prisma)
Écrire une fonction :

`getNextSequenceIndex(type: 'INVOICE' | 'CREDIT_NOTE', year: number): Promise<number>`

**Contraintes :**
- Doit être **transactionnelle**
- Doit fonctionner en concurrence sans doublon ni trou

**Pseudo-implémentation attendue (Prisma interactive transaction) :**
1) `upsert` `DocumentSequence` (type, year) avec `lastNumber = 0` si absent
2) `update` `DocumentSequence` avec `{ lastNumber: { increment: 1 } }` et récupérer la nouvelle valeur
3) retourner `lastNumber`

---

## D) Endpoint / action “Émettre”

### 1) `EmitInvoice(invoiceId)`
- Lire invoice
- Vérifier `status = DRAFT`
- Si `kind = CREDIT_NOTE`, vérifier `creditedInvoiceId != null`
- Appeler `getNextSequenceIndex(type, year)`
- Update invoice (numéro + dates + statut) dans la même transaction
- Générer PDF ensuite (ou dans la même action, mais après numéro)

### 2) `CreateCreditNoteFromInvoice(originalInvoiceId)`
- Créer une nouvelle `Invoice` :
  - `kind = CREDIT_NOTE`
  - `status = DRAFT`
  - `creditedInvoiceId = originalInvoiceId`
  - Montants pré-remplis (copie total ou montant saisi)
- Pas de numéro légal à ce stade

---

## E) Tests obligatoires

1) 10 devis créés dont 6 refusés → 4 factures émises  
   **Attendu** : `FAC-YYYY-0001..0004` sans trou

2) 2 émissions simultanées de facture (test concurrence)  
   **Attendu** : 2 numéros consécutifs distincts (pas de doublon)

3) 20 brouillons créés puis abandonnés  
   **Attendu** : aucun numéro consommé

4) Avoir total émis sur une facture  
   **Attendu** : `AVO-YYYY-0001` + lien `creditedInvoiceId` OK

5) Reset annuel  
   **Attendu** : Facture 31/12 → `FAC-2026-XXXX` ; Facture 01/01 → `FAC-2027-0001`

---

## F) Détails format
- Padding sur 4 digits : `0001`
- Formats :
  - Facture : `FAC-YYYY-0001`
  - Avoir : `AVO-YYYY-0001`

---

## Livrables attendus
- Migration Prisma + schema à jour
- Service séquence transactionnel
- Actions/Endpoints : émettre facture, créer/émettre avoir
- Tests (unit + intégration) sur séquences et émission
