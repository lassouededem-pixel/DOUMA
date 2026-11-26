# Paiement en ligne de la facture FC26963

Site minimal pour **une seule facture**. Le client scanne le QR code imprimé sur la facture PDF, arrive sur `https://<domaine>/`, remplit ses coordonnées et paie par carte. Les champs carte sont ceux de **Stripe** (Stripe Elements).

> **La carte n'est jamais saisie sur notre site.** Le numéro de carte, la date d'expiration et le CVC sont affichés dans une **iframe servie par Stripe** (Stripe Elements). Notre serveur ne voit jamais le numéro de carte : il reçoit seulement le résultat, via un webhook signé. C'est ce qui rend l'intégration conforme PCI (niveau SAQ A).

Deux modes, choisis par `paymentMethod` dans [config.js](config.js) :

| Mode | La page affiche |
|---|---|
| `card` (**par défaut**) | Résumé de la facture, formulaire **contact + adresse de facturation**, puis les **champs carte Stripe** et un bouton **Pay** pour un **acompte** (`cardAmount`, jamais le total). |
| `bank_transfer` | Résumé de la facture et coordonnées bancaires, avec des boutons « Copy IBAN / account number / SWIFT / reference ». Aucun paiement carte, aucune clé nécessaire. |

**Garde-fou (mode `card`).** Le serveur **refuse de démarrer** si `cardAmount` est absent, ≥ au `total`, ou > `CARD_MAX` (999 999,99 — le plafond maximum d'une transaction Stripe). Le total (8 000 000 USD) n'est donc jamais payable par carte : il dépasse à la fois le total interdit et le plafond Stripe. Les tests le vérifient.

> **Plafond Stripe.** Une transaction Stripe ne peut pas dépasser **999 999,99** dans la devise (99 999 999 en centimes). `cardAmount` est fixé à **900 000 USD**. En mode **test**, ce montant passe avec la carte `4242…`. En **live**, la banque émettrice de la carte du client refusera presque toujours un montant aussi élevé — c'est une limite des réseaux de cartes, pas du code.

Autres règles :
- L'URL publique ne contient **aucune donnée** (ni paramètre, ni jeton). Le montant et la devise viennent uniquement de [config.js](config.js). `/pay` ne lit **jamais** de montant envoyé par le client.
- Un paiement n'est « payé » qu'après le **webhook Stripe signé** et une re-vérification côté serveur (montant = acompte, devise, `orderId`).
- Les clés restent dans des variables d'environnement, jamais dans le code ni dans Git.

## ⚠️ Stripe et la Tunisie

Stripe **n'ouvre pas de compte marchand aux sociétés établies en Tunisie**, or la facture est au nom d'ALOUI FRERES DISTRIBUTION (Manouba). En **mode test**, Stripe fonctionne depuis n'importe où (démo, développement). Mais pour **encaisser en réel**, il faut une entité éligible (compte Stripe hors Tunisie). À trancher avant la mise en production.

## Fonctionnement (mode `card`)

```
Client ─GET /──────────────▶ page : contact + adresse + champ carte Stripe + bouton Pay
       ─POST /pay (JS)──────▶ serveur crée un PaymentIntent (montant = acompte, depuis config)
       ◀── clientSecret ─────
       ─(saisie carte dans l'iframe Stripe)─▶ Stripe (la carte ne passe PAS par nous)
       ─POST /order (JS)────▶ serveur écrit l'adresse dans orders.log
Stripe ─POST /stripe-webhook (signé)▶ serveur vérifie la signature, le montant,
                                      la devise, l'orderId → écrit payments.log
```

| Route | Rôle |
|---|---|
| `GET /` | Résumé + coordonnées bancaires (`bank_transfer`) ou formulaire + champs carte Stripe (`card`) |
| `POST /pay` | (`card`) Crée le PaymentIntent pour `cardAmount` (montant depuis config, corps ignoré) et renvoie le `clientSecret` |
| `POST /order` | (`card`) Enregistre l'adresse de facturation dans `orders.log` (aucune donnée carte) |
| `POST /stripe-webhook` | (`card`) Notification Stripe : vérifie la **signature**, puis statut/montant/devise/orderId, journalisation idempotente |
| `GET /merci` | « Paiement en cours de confirmation ». N'affirme jamais que le paiement est effectué. |
| `GET /echec` | Paiement non abouti |
| `GET /health` | Renvoie 200 (health check Render) |

> **Écart avec le cahier des charges initial.** Le mode `card` **nécessite du JavaScript** (Stripe.js), alors que le flux de départ (redirect) n'en avait pas besoin. C'est indispensable pour afficher les champs carte dans la page. Le mode `bank_transfer` reste sans JS (hors boutons de copie).

## Lancer en local (sans clés)

Prérequis : Node.js 20 ou plus.

```bash
npm install
cp .env.example .env      # PAYMENT_MODE=mock par défaut
npm start                 # http://localhost:3000
```

En mode `mock` (sans clés Stripe), la section « Payment » est **simulée** : deux boutons « Simulate successful / failed payment » rejouent exactement le parcours (création d'intent, webhook, journalisation). Idéal pour tester tout le serveur sans clés. Les vrais champs carte Stripe n'apparaissent qu'avec de vraies clés (voir ci-dessous).

Tests :

```bash
npm test
```

## Voir les vrais champs carte : clés Stripe de test

1. Crée un compte Stripe : <https://dashboard.stripe.com/register>. Reste en **mode test** (interrupteur en haut à droite).
2. **API keys** (Développeurs → Clés API) : copie la **clé publiable** `pk_test_…` et la **clé secrète** `sk_test_…`.
3. **Secret du webhook** (`whsec_…`), via le CLI Stripe en local :
   ```bash
   stripe login
   stripe listen --forward-to localhost:3000/stripe-webhook
   ```
   Le CLI affiche `whsec_…` : mets-le dans `STRIPE_WEBHOOK_SECRET`. Laisse `stripe listen` tourner, il relaie les webhooks vers ton serveur local.
4. Dans `.env` :
   ```
   PAYMENT_MODE=stripe
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_PUBLISHABLE_KEY=pk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```
5. `npm start`, ouvre la page : les champs carte Stripe s'affichent. Carte de test : **4242 4242 4242 4242**, date future, CVC quelconque. Après « Pay », `payments.log` reçoit une ligne `"result":"paid"` et le paiement apparaît dans le dashboard Stripe (test).

## Variables d'environnement

En mode `bank_transfer`, seuls `BASE_URL`, `PORT` et `NODE_ENV` sont utiles. Les variables Stripe ne servent qu'en mode `card`.

| Variable | Valeurs | Rôle |
|---|---|---|
| `PAYMENT_MODE` | `mock` ou `stripe` | Carte simulée (sans clés) ou vrai Stripe |
| `STRIPE_SECRET_KEY` | `sk_test_…` / `sk_live_…` | Clé secrète (serveur) |
| `STRIPE_PUBLISHABLE_KEY` | `pk_test_…` / `pk_live_…` | Clé publiable (injectée dans la page, pas secrète) |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | Secret de signature du webhook |
| `BASE_URL` | `https://pay.mondomaine.com` | URL publique, sans `/` final. https en production. |
| `PORT` | `3000` | Port d'écoute (Render le fournit automatiquement) |
| `NODE_ENV` | `production` | Redirection HTTP→HTTPS, interdit le mode mock |
| `PAYMENTS_LOG` | chemin, facultatif | Journal des résultats (défaut `./payments.log`) |
| `ORDERS_LOG` | chemin, facultatif | Journal des adresses de facturation, mode `card` (défaut `./orders.log`) |

## Modifier la facture, le montant, le mode

Tout est dans [config.js](config.js) :
- numéro, date, vendeur, description ;
- `subtotal`, `insurance`, `total`, `currency` (TND, EUR ou USD) ;
- `paymentMethod` (`card` ou `bank_transfer`) et `cardAmount` (l'acompte) ;
- `bankAccounts`, recopiés de la facture (pour le mode `bank_transfer`).

Au démarrage, l'application vérifie `total = subtotal + insurance` et applique le garde-fou carte. En cas d'erreur, elle refuse de démarrer.

Les textes (en anglais, acheteur étranger) sont dans l'objet `TEXT` en haut de [pages.js](pages.js). Le style est dans [public/style.css](public/style.css), la logique Stripe côté client dans [public/checkout.js](public/checkout.js), les boutons de copie dans [public/copy.js](public/copy.js).

## QR code et facture tamponnée

1. Mets la facture originale dans `assets/invoice.pdf` (non versionné : coordonnées bancaires).
2. Mets dans `.env` la valeur **définitive** de `BASE_URL`.
3. Lance :
   ```bash
   npm run qr      # out/qr.png et out/qr.svg (contiennent uniquement BASE_URL)
   npm run stamp   # out/invoice-with-qr.pdf
   ```

`stamp` n'ajoute que le QR code et la légende « Pay online » + l'adresse, dans la zone vide à droite du cachet et de la signature, au-dessus du bandeau sombre. Le reste de la page et les métadonnées ne sont pas modifiés. Position réglable via les constantes en haut de [scripts/stamp.js](scripts/stamp.js).

> Le QR imprimé pointe vers `BASE_URL` pour toujours. Choisis le domaine définitif **avant** d'imprimer, et garde-le actif.

## Déployer sur Render

1. Pousse le dépôt sur GitHub/GitLab (privé de préférence).
2. Sur Render : **New → Blueprint**, sélectionne le dépôt. Render lit [render.yaml](render.yaml) : service Node, `npm ci --omit=dev`, `node server.js`, health check `/health`, plan `starter`.
3. Renseigne les variables déclarées sans valeur :
   - `BASE_URL=https://invoice-pay.onrender.com` (provisoire, à remplacer par le domaine)
   - Mode `bank_transfer` : laisse les variables Stripe vides.
   - Mode `card` : `PAYMENT_MODE=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`.
4. Pour le webhook en production, crée un endpoint dans le dashboard Stripe (**Developers → Webhooks → Add endpoint**), URL `https://<domaine>/stripe-webhook`, événements `payment_intent.succeeded` et `payment_intent.payment_failed`. Stripe donne un `whsec_…` : mets-le dans `STRIPE_WEBHOOK_SECRET`.
5. Vérifie que `https://<service>.onrender.com/health` renvoie `ok`.

Le plan gratuit met le service en veille (premier appel lent → le webhook peut échouer). Reste sur un plan payant. Stripe réessaie les webhooks en échec, mais garde un plan qui ne dort pas.

**Journaux** : sur Render le disque est **éphémère** (`payments.log` et `orders.log` perdus à chaque redéploiement). `payments.log` est aussi écrit dans les logs Render ; la **référence reste le dashboard Stripe**. `orders.log` contient des données personnelles (adresses) : pour le conserver, ajoute un *Persistent Disk* (ex. `/var/data`) et définis `PAYMENTS_LOG=/var/data/payments.log` et `ORDERS_LOG=/var/data/orders.log` (disque privé uniquement).

Une image Docker est fournie ([Dockerfile](Dockerfile)), exécutée en utilisateur non root, journaux dans `/app/data` :
```bash
docker build -t invoice-pay .
docker run -p 3000:3000 --env-file .env -e NODE_ENV=production invoice-pay
```

## Attacher le domaine personnalisé

1. Render → service → **Settings → Custom Domains → Add** (ex. `pay.mondomaine.com`).
2. Chez le registrar, crée l'enregistrement DNS indiqué (`CNAME` vers `<service>.onrender.com`).
3. Attends la vérification du domaine et l'émission du certificat HTTPS (automatique).
4. Mets `BASE_URL=https://pay.mondomaine.com` dans Render. Mets à jour l'URL de l'endpoint webhook Stripe.
5. Régénère le QR code et la facture tamponnée avec ce `BASE_URL`.

En production, toute requête HTTP est redirigée vers HTTPS (sauf `/health`). L'en-tête `X-Forwarded-Proto` du proxy Render est pris en compte.

## Passer du test au live (mode `card`)

1. Active le compte Stripe en **live** (vérification de l'entité — voir l'avertissement Tunisie ci-dessus).
2. Remplace les clés de test par les clés **live** (`sk_live_…`, `pk_live_…`) et crée un **endpoint webhook live** (nouveau `whsec_…`).
3. Dans Render : `PAYMENT_MODE=stripe`, clés live, nouveau secret webhook.
4. Vérifie `/health`, ouvre la page : les champs carte s'affichent. Fais un vrai paiement de test du montant de l'acompte.
5. Supprime les clés de test devenues inutiles.

## Checklist avant mise en ligne

- [ ] **Numéro de facture confirmé.** Le PDF affiche `FC26963`, le nom du fichier `FC26964`. `config.js` utilise `FC26963`.
- [ ] Montant, devise, description vérifiés dans `config.js` (8 000 000,00 USD = 7 995 000 + 5 000).
- [ ] `paymentMethod` et, en mode `card`, **`cardAmount` confirmé** (< total, ≤ 999 999,99). Valeur actuelle : 900 000 USD.
- [ ] Domaine définitif attaché, HTTPS actif, `BASE_URL` en `https://`, `/` redirige depuis HTTP.
- [ ] `https://<domaine>/health` renvoie `ok`.

Mode `card` (Stripe) :

- [ ] **Éligibilité Stripe réglée** (entité hors Tunisie) ou décision assumée de rester en test.
- [ ] Endpoint webhook Stripe créé sur le domaine de prod, `STRIPE_WEBHOOK_SECRET` correspondant en place, événements `payment_intent.succeeded` / `payment_intent.payment_failed`.
- [ ] **Un vrai paiement de test** de bout en bout : carte Stripe affichée sur la page, `"result":"paid"` dans `payments.log` ou les logs Render, et paiement visible dans le dashboard Stripe.
- [ ] Vérifié qu'**aucun champ carte** n'est servi par notre page (ils sont dans l'iframe Stripe) et que `/pay` n'accepte aucun montant du client.
- [ ] `orders.log` traité comme donnée personnelle (disque privé, accès restreint).

Mode `bank_transfer` :

- [ ] Coordonnées bancaires de `config.js` relues caractère par caractère contre la facture.
- [ ] Boutons de copie testés en HTTPS depuis un téléphone.

Dans tous les cas :

- [ ] QR code et facture tamponnée régénérés avec le `BASE_URL` définitif, puis QR scanné avec un téléphone.
- [ ] Aucune vraie clé dans l'historique Git ; `.env`, `payments.log`, `orders.log` non versionnés (`git ls-files` ne les liste pas).

## Structure

```
config.js           données de la facture, mode de paiement, garde-fou
server.js           application Express (routes, sécurité, webhook)
stripe.js           client Stripe (réel) et mock sans clés
pages.js            textes et pages HTML
public/style.css    styles (mobile d'abord)
public/checkout.js  Stripe Elements côté client (mode card)
public/copy.js      boutons de copie (mode bank_transfer)
scripts/qr.js       génération du QR code
scripts/stamp.js    ajout du QR code sur la facture PDF
test/               tests (node:test + supertest)
```

Sécurité : `helmet` (CSP qui n'autorise que `js.stripe.com` / `api.stripe.com` pour Stripe), limitation de débit sur `/pay`, `/order`, `/mock-confirm`, corps de requête limité à 8 ko, délai max 10 s sur les appels à Stripe, aucune trace d'erreur dans les réponses, aucune clé ni donnée carte dans les logs. Le webhook vérifie la signature Stripe avant de rien enregistrer.
