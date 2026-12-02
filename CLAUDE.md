# Tsena imprimante — règles de travail

tsenaimprimante.fonenako.mg : vente d'imprimantes. Vite 5 + React 18 + TypeScript + Tailwind 3.4 +
shadcn/ui, **sans base de données** : le catalogue vit dans `src/data/products.ts`, et le build
pré-rend toutes les routes. `README.md` fait foi pour tout ce qui n'est pas ici.

## Ce qui ne se discute pas

- **Dépôt PUBLIC** (`parpaing25/Tsena-imprimante`) : aucun secret, aucun code de composant payant ou
  sous licence restrictive.
- **Branche de production : `audit/prelancement-2026-09`**. Commit par chemins explicites, puis push de
  la branche.
- **Avant tout envoi** : `npm run verify`, `npm run build` (pré-rendu, Chrome requis ; refuse de partir
  si un prix diffère de la bible du bot `../bot-imprimante/bible/bible-imprimante.json`), puis
  `npm run test:e2e`.
- **Déploiement** : `bash "$HOME/.deploy-sites/redeploy.sh" tsena`, puis `python outils/verifier_site.py`
  (skill `deploy-site-o2switch`).
- **CSP** : rien d'externe ; `unsafe-inline` sur `style-src` seulement (attributs style de React, feuille
  de Sonner) ; `blob:` pour le PDF (jsPDF).
- `html2canvas` reste un alias vers un module vide (200 Ko épargnés, `vite.config.ts`).
- **Aucune caractéristique d'imprimante inventée** : ce qui n'est pas dans `products.ts` ne s'affiche pas.

## Console d'administration `/console` (01/12/2026)

- **Qui la voit** : seul un navigateur reconnu par le serveur (cookie d'appareil HttpOnly, empreinte
  dans `<home>/.tsena-donnees/admin/appareils.json`). Jamais par adresse IP : chez YAS elle change et elle
  est partagée entre abonnés. Le PC s'enregistre par le raccourci du Bureau « Tsena - Console admin »
  (`outils/console_admin.py`) : code HMAC valable 5 minutes, utilisable une fois ; la clé
  (`~/.tsena-secrets/cle_admin.txt` = `cle_admin` du `config.php` serveur) ne quitte jamais le PC.
- **Un visiteur n'envoie AUCUNE requête à la console** et ne charge pas son code : le bandeau ne demande
  l'état que si la marque `tsena.admin` existe dans le navigateur. Les visites des navigateurs reconnus ne
  sont pas comptées (`evenement.php`).
- **Factures** : numérotées par le serveur, sans trou, sous verrou ; registre en ajout
  seul (`factures/registre.jsonl`). 🟠 **2026 part de `FA-2026-0151`** (Andry, 01/12/2026 : « on est
  déjà décembre », pas de 0001) — `TSENA_ADM_DEPART` dans `_admin.php` ; les autres années partent de 0001.
  Le prochain numéro est annoncé dans la console avant d'émettre. Une facture émise ne se modifie pas : paiement ou annulation, et le
  numéro reste. **Jamais de facture d'essai en production** (elle prendrait un numéro) : l'émission
  s'essaie dans Docker (`python -m pytest tests/php -q`) et l'écran contre le faux serveur de
  `tests/e2e/conftest.py`.
- 🟠 **La facture ne mentionne NI le NIF NI le STAT** (Andry, 01/12/2026, après un plan qui prévoyait
  « NIF et STAT : pas encore attribués »). Bas de page = identité de Tsena + « Montants en ariary ».
- 🔴 **Aucune promesse de garantie, nulle part** (Andry, 01/12/2026 : « les imprimantes avec kit ne sont
  pas garanties », puis « retirer toute garantie », même sans kit). Ni la facture, ni le devis proforma, ni
  les pages (fiches, accueil, pied de page, FAQ, aide, CGV, llms.txt, balises) : SAV, diagnostic par
  téléphone et installation gratuite à Tana restent. La facture ne parle de garantie que si une ligne en
  porte une, saisie à la main. Seule reste la loi n° 2015-014 citée par les mentions légales (son titre).
  Contrôle : `grep -rli garanti dist --include=*.html` ne doit rendre que `mentions-legales`.
  **Les photos produit aussi** : les 15 bannières portaient une pastille jaune incrustée « Garantie 1 MOIS »,
  recouverte dans des fichiers `<uuid>-v2.webp/.png` (nouveau nom : images gardées 30 jours en cache) ; les
  anciens sont retirés du dépôt ET du serveur (404). Une nouvelle photo produit se REGARDE avant d'entrer.
  Le bot (`../bot-imprimante`, portier `securite.PROMESSE_GARANTIE`) et l'éditeur du jour
  (`../publications-30j`, `atelier_tsena.INTERDITS`) refusent eux aussi toute garantie.
  *La FA-2026-0151 (Canon TS3640, kit inclus) affichait « Garantie constructeur applicable ».*
- 🔴 **Plus de livraison gratuite, plus d'installation** (Andry, 01/12/2026 : « on ne fait plus, pour les
  livraisons il y aura des frais »). La livraison a des frais PARTOUT, Tana comprise : les textes disent
  « frais selon le lieu, indiqués sur le devis », sans aucun montant écrit. Le calculateur du devis
  (`src/utils/deliveryRates.ts`, Tana 5 000 à 12 000 Ar par imprimante selon la distance) comptait déjà
  ces frais ; ses tarifs n'ont pas été confirmés par Andry. Plus d'installation, de formation ni de
  configuration à domicile. Contrôle : `grep -rli "livraison gratuite\|installation gratuite\|maimaim" dist` = rien.
  Le bot Messenger (`../bot-imprimante`, portier `securite.PROMESSE_LIVRAISON_GRATUITE`, bible, 72 publications
  en file corrigées), l'éditeur du jour (`../publications-30j` : bandeau de chaque carte, carte de fin des
  reels astuces, `atelier_tsena.INTERDITS`, garde `CARTE_FIN_CORRIGEE` sur les vidéos montées avant le 02/12)
  et le bot Telegram suivent. *Le texte était corrigé partout, mais le bandeau des cartes et la carte de fin
  des reels portaient encore « Livraison + installation gratuites à Tana » : chercher aussi dans les gabarits
  d'images et les médias déjà fabriqués.*
- 🔴 **Signature d'Andry** (case « Signer la facture », cochée par défaut) : le PNG vit sur le serveur
  HORS du site (`<home>/.tsena-secrets/signature.png`, posé par `console_admin.py --poser-signature`
  depuis `~/.oti-secrets/signature-andry-transparente.png`), servi par `admin.php?action=signature` aux
  seuls appareils reconnus, gardé en mémoire par la console. **Jamais dans ce dépôt (PUBLIC), ni dans
  `public/` ou `dist/`.** Pour regarder un PDF signé : `TSENA_SIGNATURE_ESSAI=<png> TSENA_CAPTURES=<dossier hors dépôt>`
  sur `tests/e2e/test_console.py`.
- Envoi au client : WhatsApp (PDF téléchargé + discussion ouverte) ou Partager au téléphone. **Pas
  d'envoi par le mail d'o2switch** (une pièce jointe peut s'y perdre en silence, règle du 06/09).

## Design et mouvement (25/10/2026)

- Règles du mouvement : **`MOUVEMENT.md`** (décision du site, puis R1 à R17). Une seule bibliothèque
  autorisée : `@formkit/auto-animate` 0.10.0, pour la grille du catalogue. Motion seulement pour un
  geste, et sur décision d'Andry.
- **Avant de dessiner** : skill `frontend-design` (un agent sans l'outil Skill lit
  `~/.claude/plugins/marketplaces/claude-plugins-official/plugins/frontend-design/skills/frontend-design/SKILL.md`).
- **Passe de finition au téléphone** : `.claude/skills/mobile-native/SKILL.md`, toujours. S'il y a du
  mouvement : `.claude/skills/animation-performance/SKILL.md` et `.claude/skills/emil-design-eng/SKILL.md`.
  Ces trois skills (Emil Kowalski, MIT) sont posés en local, hors git : sur un clone neuf, les recopier
  depuis `~/Desktop/SITES-VITRINES/.claude/skills/`. Ils disent COMMENT animer, jamais SI ; quand ils
  proposent une bibliothèque, un CDN ou une police externe, la réponse est non.
- `ui-ux-pro-max` : grille de relecture UX seulement (`references/quick-reference.md`), jamais pour
  choisir un style. Pour React et shadcn : `vercel:react-best-practices`, `vercel:shadcn`.
- **Banque de composants** : `~/Desktop/BANQUE-COMPOSANTS`. Avant de copier un composant : licence
  compatible avec un dépôt public, écrit pour Tailwind 3.4 (un composant Tailwind v4 casse ici sans
  erreur), sans React 19, sans ressource externe, mouvement réduit respecté, poids mesuré.
- **Aspect « généré »** : `node ~/Desktop/SITES-VITRINES/outils/externe/taste-lint.mjs src`. Ses FAIL sont
  des preuves à examiner, pas un verdict : ses règles sont plus dures que les nôtres.
- Toute modification visuelle se regarde : captures à la taille de l'écran d'Andry et à 390 px, et le
  test « mouvement réduit » (aucun élément laissé à opacité 0).
