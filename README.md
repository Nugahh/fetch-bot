# fetch-bot

Un bot qui surveille les offres de logement sur **al-in.fr** (AL'in / Action Logement) et **Loc'annonces** (Ville de Paris) et vous envoie **un seul email, uniquement quand une nouvelle offre apparaît** (avec photo + infos), séparé en une section par site. Conçu pour tourner **gratuitement sur GitHub Actions** (cron).

L'architecture est **hexagonale (ports & adapters)** : la logique de récupération d'un site est isolée derrière un port, donc réutilisable pour d'autres sites sans toucher au cœur.

## Architecture

```
src/
├── domain/                      # cœur, sans aucune dépendance
│   ├── entities/Offer.ts        #   l'entité Offer (indépendante du site)
│   └── ports/                   #   les interfaces (contrats)
│       ├── OfferSource.ts       #     ← une source d'offres (1 par site)
│       ├── Notifier.ts          #     ← comment on prévient l'utilisateur
│       └── SeenOffersStore.ts   #     ← mémoire des offres déjà vues
├── application/
│   └── CheckOffersUseCase.ts    # orchestre : fetch → filtre nouveau → notifie → sauve
├── adapters/                    # implémentations concrètes des ports
│   ├── alin/AlInOfferSource.ts  #   API al-in.fr (auth 2 étapes + offres)
│   ├── locannonces/LocAnnoncesOfferSource.ts  # Loc'annonces (page publique, filtre sur le foyer)
│   ├── email/SmtpNotifier.ts    #   email HTML via SMTP (Gmail)
│   └── storage/FileSeenOffersStore.ts  # état dans un fichier JSON
├── config.ts                    # lecture/validation des variables d'env
└── main.ts                      # composition root (branche tout ensemble)
```

**Ajouter un autre site** = écrire une nouvelle classe qui implémente `OfferSource`, puis l'ajouter (avec son propre `SeenOffersStore`) à la liste `watched` de `main.ts` / `lambda.ts`. Le cas d'usage traite chaque site séparément : si l'un plante, l'autre est quand même vérifié et mailé, puis l'erreur remonte.

## Loc'annonces (Ville de Paris)

Pas de connexion : la liste des logements et chaque fiche sont publiques (la connexion FranceConnect ne sert qu'à personnaliser la liste et à postuler). Le bot lit donc la page publique, puis, si `LOCANNONCES_HOUSEHOLD_SIZE` est défini, la fiche de chaque logement pour y lire « Comportant entre X et Y personnes » et ne garder que ceux ouverts à ton foyer (et, avec `LOCANNONCES_EXCLUDED_CATEGORIES`, écarter les catégories de plafond de ressources auxquelles tu n'as pas accès, lues sur « plafond C (PLS) »). Si le site change de HTML, le bot échoue bruyamment (mail d'erreur) au lieu de se taire. Si une fiche est formulée autrement, le logement est gardé (mieux vaut un mail en trop qu'une offre ratée).

La mémoire des annonces vue est séparée par site : `data/seen-offers.json` (AL'in) et `data/seen-locannonces.json` (Loc'annonces), ou deux objets dans le bucket S3 sur AWS.

## Comment ça marche (al-in.fr)

al-in.fr est une SPA Angular adossée à une API JSON. L'adapter reproduit l'authentification du site :

1. `POST https://api.be-ys.com/als-back/v1/accounts/authenticate` (+ header `X-GeXRT-API-Key`) → `access_token`
2. `POST https://api.al-in.fr/api/token_exchange/als_hermes_salarie` → `jwt_token`
3. `GET https://api.al-in.fr/api/dmo/housing_offers?…` avec `Authorization: Bearer <jwt_token>`

Seuls votre **identifiant et mot de passe AL'in** sont des secrets ; les URLs et la clé `gexrt` sont de la configuration publique du site.

## Installation locale

```bash
npm install
cp .env.example .env      # puis éditez .env avec vos identifiants
npm start                 # lance une vérification
```

`npm run typecheck` pour vérifier les types.

### Variables d'environnement

Voir [.env.example](.env.example). Les principales :

| Variable | Rôle |
|---|---|
| `ALIN_LOGIN` / `ALIN_PASSWORD` | identifiants AL'in |
| `ALIN_POSTAL_CODES` | codes postaux à surveiller (ex. `94420,94000`) — vide = partout |
| `ALIN_DEPARTMENTS` | départements (ex. `94`) |
| `ALIN_MIN_RENT` / `ALIN_MAX_RENT` | bornes de loyer (charges comprises) |
| `ALIN_KIND` | `APT` (appartement) ou `MIN` (maison) |
| `LOCANNONCES_HOUSEHOLD_SIZE` | taille du foyer pour Loc'annonces (ex. `1`) — vide = tous les logements |
| `LOCANNONCES_EXCLUDED_CATEGORIES` | catégories de plafond à ignorer sur Loc'annonces : `A` (PLAI), `B` (PLUS), `C` (PLS), `D` (PLI) — ex. `A` ; vide = aucune |
| `SMTP_USER` / `SMTP_PASS` | Gmail + **mot de passe d'application** |
| `MAIL_FROM` / `MAIL_TO` | expéditeur / destinataire |
| `STATE_FILE` | fichier d'état (défaut `data/seen-offers.json`) |

> **Gmail :** créez un *mot de passe d'application* sur https://myaccount.google.com/apppasswords (nécessite la validation en 2 étapes activée). Ce n'est **pas** votre mot de passe Gmail habituel.

## Déploiement sur GitHub Actions

1. Poussez ce dépôt sur GitHub (privé de préférence).
2. **Settings → Secrets and variables → Actions → Secrets**, ajoutez :
   `ALIN_LOGIN`, `ALIN_PASSWORD`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `MAIL_TO`.
3. Onglet **Variables** (non sensibles), optionnel : `ALIN_POSTAL_CODES`, `ALIN_DEPARTMENTS`, `ALIN_MIN_RENT`, `ALIN_MAX_RENT`, `ALIN_KIND`, `LOCANNONCES_HOUSEHOLD_SIZE`, `LOCANNONCES_EXCLUDED_CATEGORIES`, `SMTP_HOST`, `SMTP_PORT`.
4. Le workflow [.github/workflows/check-offers.yml](.github/workflows/check-offers.yml) tourne **toutes les 15 min** et peut être lancé à la main (bouton *Run workflow*).

L'état des offres déjà notifiées est **commité automatiquement** dans `data/seen-offers.json` et `data/seen-locannonces.json` entre les exécutions — c'est ce qui évite les doublons.

## Déploiement alternatif : AWS (EventBridge + Lambda + S3)

Même bot, autre hébergement. Grâce à l'archi hexagonale, **seuls le point d'entrée et le stockage d'état changent** :

| GitHub Actions | AWS |
|---|---|
| `src/main.ts` | `src/lambda.ts` (handler Lambda) |
| `FileSeenOffersStore` (fichier + commit git) | `S3SeenOffersStore` (objet dans un bucket S3) |
| cron dans le `.yml` | schedule **EventBridge** → Lambda |
| Secrets GitHub | variables d'env de la Lambda |

Le domaine, le cas d'usage, l'adapter al-in.fr et l'email sont **identiques** (aucune ligne changée).

L'infra est décrite dans [template.yaml](template.yaml) (AWS **SAM**). Déploiement :

```bash
# Prérequis : AWS CLI configuré (aws configure, région eu-west-3) + AWS SAM CLI installé.
npm ci
npm run deploy -- <nom-de-la-stack>
```

`npm run deploy` build `dist/lambda.js` (CommonJS, via esbuild) puis lance `sam deploy` en lisant **tous les paramètres depuis ton `.env`** (mêmes noms de variables que pour le lancement local, filtres de recherche inclus). Il te montre le changeset CloudFormation et te demande confirmation avant d'appliquer. Le nom de stack peut aussi venir de `STACK_NAME` dans le `.env`, et la région de `AWS_REGION` (défaut `eu-west-3`).

> **Mise à jour d'une stack existante :** utilise exactement le même nom de stack, sinon SAM en crée une deuxième (2 Lambdas, 2 buckets, mails en double).

Pour changer la fréquence, ajoute `SCHEDULE=rate(30 minutes)` (ou `cron(0/15 * * * ? *)`) dans le `.env` ; défaut `rate(15 minutes)`.

**Alerte en cas d'erreur :** le déploiement crée une alarme CloudWatch + un topic SNS qui t'envoie un mail (à `ALERT_EMAIL`, sinon `MAIL_TO`) quand la Lambda plante (SMTP refusé, login al-in cassé, timeout…). L'alerte part d'AWS, pas de Gmail : elle arrive même si c'est l'envoi Gmail qui est en panne. Au premier déploiement, clique sur le lien de confirmation du mail « AWS Notification - Subscription Confirmation ». L'alarme notifie au **changement d'état** (panne, puis retour à la normale), pas toutes les 15 min.

**Mail d'erreur envoyé par le bot lui-même :** si une exécution plante (al-in.fr injoignable ou identifiants refusés, erreur S3…), la Lambda t'envoie un mail « ⚠️ fetch-bot a rencontré une erreur » via le même SMTP. La même erreur n'est signalée qu'une fois (rappel au bout de 6 h) : l'état est gardé dans `last-failure.json` du bucket S3, et un passage réussi le remet à zéro. Ça ne couvre pas une panne du SMTP lui-même : dans ce cas seuls les logs CloudWatch et l'alarme ci-dessus le voient. Les relances automatiques de Lambda sont désactivées (`MaximumRetryAttempts: 0`) : le passage suivant, 15 min plus tard, fait office de nouvel essai.

Alternative sans script : `sam deploy --guided` (te demande chaque paramètre ; les mots de passe ne sont pas enregistrés dans `samconfig.toml`).

Le bucket S3 et le rôle IAM (droit lecture/écriture sur ce seul bucket) sont créés automatiquement par le template. La mémoire anti-doublon vit dans les objets `seen-offers.json` (AL'in) et `seen-locannonces.json` (Loc'annonces) du bucket.

> **Renforcer la sécurité (optionnel) :** ici les identifiants sont des variables d'env de la Lambda (visibles dans la console AWS). Pour du chiffrement géré, on peut les basculer vers **AWS Secrets Manager** et les lire au démarrage — un autre adapter de config, sans toucher au reste.

## ⚠️ Calibration du mapping (à faire au 1er run)

Les endpoints et l'auth sont vérifiés. Les **noms d'attributs** des offres (prix, surface, typologie, ville, image) sont mappés d'après le bundle du site, mais n'ont pas pu être confirmés sur une vraie réponse authentifiée. Au premier lancement :

```bash
DEBUG_OFFERS=1 npm start
```

Cela affiche les attributs bruts de la première offre. Si un champ de l'email est vide, envoyez-moi ce dump JSON et l'ajustement du mapper prend 2 minutes ([AlInOfferSource.ts](src/adapters/alin/AlInOfferSource.ts), méthode `toOffer`).
