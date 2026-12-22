# OnAir-Desk

Écran studio pour radios, affiché dans un navigateur en mode kiosk, sur l'afficheur de votre choix : prompteur, conducteurs d'émission colorés, horloge à la seconde, titre en cours et à venir (depuis l'automation, RadioDJ en premier), météo et voyant On Air.

![Écran studio en mode lecture : voyant ON AIR et chronomètre micro ouvert, horloge et météo, titre en cours avec compte à rebours d'intro, titre à venir, prompteur avec repères colorés et bande de lecture, carte de liner en bas](docs/captures/studio-lecture.png)

**Statut : étapes 1 (socle), 2 (scripts), 3 (écran studio), 4 (conducteurs), 5 (compléments conducteurs), 6 (socle antenne), 7 (RadioDJ), 8 (AzuraCast et écran de veille), 9 (On Air, météo et liners), 10 (régie) et 11 (suivi du temps) réalisées.**

- Comptes, écrans kiosk, paramètres de la station, HTTPS, horloge synchronisée sur le serveur.
- Scripts : éditeur de texte enrichi avec repères, bibliothèque et dossiers, recherche, corbeille, historique, envoi au prompteur.
- Écran studio : navigation dans les dossiers à la souris, mode lecture avec bande de lecture, défilement molette ou automatique, Précédent / Suivant.
- Conducteurs : éléments colorés, heures de passage et position depuis le début, glisser-déposer, lien prompteur, duplication, modèles d'émission récurrente, impression / PDF en tableau coloré.
- Conducteur enrichi : titres musicaux numérotés avec artiste, année et intro (talk-up), repris de RadioDJ au choix d'un titre, étiquettes paramétrables (ex. FR), élément « à couper si ça déborde », notes générales du conducteur.
- Tableau de bord des comptes (nouvelle page d'accueil, inspiré du « Conducteur live » d'Insider) : titre à l'antenne avec temps écoulé / restant, précédent et prochain, conducteur du jour avec ligne à l'antenne, filtres par type, recherche, suivi du direct, plein écran, contraste renforcé, écoute directe du flux Icecast.
- Thème graphique de la station (couleurs de l'application des comptes, jamais de l'écran studio) : thème livré choisi à l'installation (dont **Vichy Radio**), fichier JSON envoyé ensuite.
- Logo de la station (interface, connexion, écran studio, impressions).
- Socle antenne : titre en cours / à venir sur l'écran studio (simulateur d'automation en attendant RadioDJ et AzuraCast), journal d'audit consultable, tests de bout en bout (`npm run test:e2e`).

- RadioDJ : titre en cours et à venir, heure de démarrage, alerte de fin de titre, repères intro / outro, talk-over, titres musicaux dans les conducteurs.
- AzuraCast : titre en cours et à venir 24 h/24 ; bascule automatique ou forcée entre la source du direct (RadioDJ) et AzuraCast.
- AntennaLive : le logiciel d'antenne pousse lui-même son état (titre en cours et à venir) et pilote le voyant On Air, avec un jeton dédié.
- Écran studio hors émission : écran de veille (horloge, On Air, titre en cours, prochaine émission), protection contre l'usure, dispositions toutes prêtes (Animateur seul, Émission avec régie, Interview), indicateur de connexion discret.

- On Air : voyant ON AIR piloté par une API (bouton du Stream Deck, de la console ou d'un logiciel) ou par un bouton de secours, chronomètre micro ouvert.
- Météo (Open-Meteo) sous l'heure, interrogée par le serveur, avec repli en cas de panne ; cartes de liners en rotation sur l'écran studio.

- Régie : droit « Réalisateur » par compte ; page Régie pour envoyer messages, ordres rapides et liners à l'écran studio (zone fixe, jamais par-dessus le texte, accusé « Vu »), régler l'état des duplex, modifier le conducteur à l'antenne (changements soulignés à l'écran) et tenir la main courante.

- Suivi du temps : bande de temps sur l'écran studio (minuteur de séquence, avance / retard, fin imposée avec « à caser / à couper », compte à rebours vers les horaires fixes), heures réelles de passage relevées à l'écran et, pour les titres, par l'automation ; mode répétition ; bilan d'émission imprimable avec la main courante.

### Aperçu

| Écran studio : conducteur du jour                                                                                                                                                                | Écran studio : navigation                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Conducteur sur l'écran studio : éléments colorés par type, titres numérotés avec artiste, étiquettes, intro, heures de passage et durées](docs/captures/studio-conducteur.png)                 | ![Navigation de l'écran studio : conducteurs du jour, dossier Commun, un dossier par animateur](docs/captures/studio-navigation.png)                                                      |
| **Éditeur de script**                                                                                                                                                                            | **Montage d'un conducteur**                                                                                                                                                               |
| ![Éditeur de script : texte enrichi, couleurs, surlignage, repères JINGLE / PAUSE / LANCER TITRE, vitesse de défilement](docs/captures/editeur-script.png)                                       | ![Édition d'un conducteur : types colorés, scripts attachés, heures de passage calculées, détails d'un titre (artiste, année, intro, étiquettes, à couper)](docs/captures/conducteur.png) |
| **Impression / PDF du conducteur**                                                                                                                                                               | **Écran studio : veille hors émission**                                                                                                                                                   |
| ![Conducteur imprimé : lignes teintées par type, numéro des titres, heure et position, artiste, année, étiquettes, intro, légende et notes générales](docs/captures/conducteur-impression.png)   | ![Écran de veille : horloge en grand, voyant On Air, titre en cours, prochaine émission](docs/captures/studio-veille.png)                                                                 |
| **Écran studio : message de la régie et duplex**                                                                                                                                                 | **Page Régie**                                                                                                                                                                            |
| ![Écran studio en disposition « Émission avec régie » : message de la régie dans la zone fixe sous le bandeau, pastilles des duplex, prompteur en dessous](docs/captures/studio-regie.png)       | ![Page Régie : conducteur à l'antenne, message affiché et accusé « Vu », ordres rapides, liners, duplex, main courante](docs/captures/regie.png)                                          |
| **Écran studio : suivi du temps**                                                                                                                                                                | **Bilan d'émission**                                                                                                                                                                      |
| ![Écran studio : bande de temps sous le bandeau, minuteur de séquence, retard en orange, fin imposée avec temps à couper, compte à rebours du flash infos](docs/captures/studio-suivi-temps.png) | ![Bilan d'émission : heures et durées prévues / réelles de chaque élément, écarts, élément non pointé, main courante](docs/captures/bilan.png)                                            |
| **Tableau de bord (thème par défaut)**                                                                                                                                                           | **Tableau de bord (thème Vichy Radio)**                                                                                                                                                   |
| ![Tableau de bord : titre à l'antenne, restant, prochain élément, conducteur du jour coloré par type, filtres, écoute directe](docs/captures/tableau-de-bord.png)                                | ![Même tableau de bord avec le thème Vichy Radio : fond bleu nuit #0B0B77, orange #FF8F00 en accent, logo de la station en en-tête](docs/captures/tableau-de-bord-vichy.png)              |
| **Choix d'un titre dans le catalogue AntennaLive**                                                                                                                                               |                                                                                                                                                                                           |
| ![Éditeur de conducteur : recherche dans la copie du catalogue AntennaLive, étiquettes, note, date de la copie](docs/captures/conducteur-catalogue.png)                                          |                                                                                                                                                                                           |

Captures faites sur une base de démonstration (simulateur d'automation) ; pour les régénérer après une évolution de l'interface : `npm run build` puis `npm run captures`.

- [`docs/cahier-des-charges.md`](docs/cahier-des-charges.md) : cahier des charges et décisions (fait foi) ; [`CLAUDE.md`](CLAUDE.md) : règles de travail et conventions de code.
- [`docs/plan-etape-1.md`](docs/plan-etape-1.md), [`docs/plan-etape-2.md`](docs/plan-etape-2.md), [`docs/plan-etape-3.md`](docs/plan-etape-3.md), [`docs/plan-etape-4.md`](docs/plan-etape-4.md), [`docs/plan-etape-5.md`](docs/plan-etape-5.md), [`docs/plan-etape-6.md`](docs/plan-etape-6.md), [`docs/plan-etape-7.md`](docs/plan-etape-7.md), [`docs/plan-etape-8.md`](docs/plan-etape-8.md), [`docs/plan-etape-9.md`](docs/plan-etape-9.md), [`docs/plan-etape-10.md`](docs/plan-etape-10.md), [`docs/plan-etape-11.md`](docs/plan-etape-11.md), [`docs/plan-oad-09.md`](docs/plan-oad-09.md), [`docs/plan-tableau-de-bord.md`](docs/plan-tableau-de-bord.md) : plans et bilans des étapes.
- [`docs/maquette-ecran-studio-v3.html`](docs/maquette-ecran-studio-v3.html) : maquette de l'écran studio (à ouvrir dans un navigateur).

---

## Installation (Debian + Docker + Portainer)

L'image Docker est publiée par la CI sur le registre privé du dépôt, **GHCR** : `ghcr.io/dockev03/onair-desk` (linux/amd64). Une version = un tag `vX.Y.Z` sur `main` → image `X.Y.Z`, `X.Y` et `latest`. Les versions publiées sont listées dans GitHub → _Packages_ → `onair-desk`.

### 1. Jetons GitHub en lecture seule

Le dépôt et l'image étant privés, Portainer a besoin de deux accès en lecture.

**Lire le dépôt** (fichier `docker-compose.yml`) :

1. GitHub → _Settings_ → _Developer settings_ → _Personal access tokens_ → **Fine-grained tokens** → _Generate new token_.
2. _Repository access_ : **Only select repositories** → `OnAir-Desk`.
3. _Permissions_ : **Contents : Read-only** (rien d'autre).
4. Choisir une **date d'expiration**, générer, copier le jeton.

**Télécharger l'image** (GHCR n'accepte pas les jetons « fine-grained ») :

1. _Personal access tokens_ → **Tokens (classic)** → _Generate new token (classic)_.
2. Cocher **`read:packages`** uniquement ; choisir une date d'expiration ; générer, copier.

Ce jeton classique donne accès en lecture à **tous** les paquets visibles par le compte : le réserver à cet usage. Les jetons ne sont saisis que dans Portainer, jamais écrits dans le dépôt.

### 2. Registre GHCR dans Portainer

_Registries_ → _Add registry_ → **Custom registry** :

| Champ          | Valeur                                                        |
| -------------- | ------------------------------------------------------------- |
| Name           | `ghcr`                                                        |
| Registry URL   | `ghcr.io`                                                     |
| Authentication | activée : votre nom d'utilisateur GitHub + le jeton classique |

### 3. Stack Portainer

_Stacks_ → _Add stack_ → **Repository** :

| Champ                | Valeur                                                           |
| -------------------- | ---------------------------------------------------------------- |
| Name                 | `onair-desk`                                                     |
| Repository URL       | `https://github.com/dockev03/OnAir-Desk`                         |
| Repository reference | `refs/heads/main`                                                |
| Compose path         | `docker-compose.yml`                                             |
| Authentication       | activée : votre nom d'utilisateur GitHub + le jeton fine-grained |

Puis, dans _Environment variables_, renseigner au minimum `ONAIR_DESK_VERSION` et `PUBLIC_ORIGIN` (voir [`.env.example`](.env.example)) :

| Variable             | Exemple                                       | Rôle                                                                              |
| -------------------- | --------------------------------------------- | --------------------------------------------------------------------------------- |
| `ONAIR_DESK_VERSION` | `0.12.0`                                      | Version de l'image (sans le « v »). Par défaut `latest` ; la fixer est conseillé. |
| `PUBLIC_ORIGIN`      | `https://onair-desk.lan,https://192.168.1.20` | **Obligatoire.** Toutes les adresses utilisées par l'afficheur et les postes.     |
| `TLS_HOSTNAMES`      | _(vide)_                                      | Noms et IP du certificat ; par défaut ceux de `PUBLIC_ORIGIN`.                    |
| `HOST_PORT`          | `443`                                         | Port publié sur la Debian.                                                        |
| `TZ`                 | `Europe/Paris`                                | Fuseau du conteneur.                                                              |

Pour RadioDJ (facultatif), trois variables de plus : voir la section [RadioDJ](#7-radiodj-facultatif).

_Deploy the stack_ : Portainer télécharge l'image depuis GHCR (aucune construction sur la Debian).

**Sans Portainer** (même machine, Docker Compose seul) : `docker login ghcr.io` avec le jeton classique, copier `.env.example` en `.env` à côté de `docker-compose.yml`, le remplir, puis :

```bash
docker compose up -d
```

**Construire depuis les sources** (test d'une branche, registre injoignable) : ajouter [`docker-compose.build.yml`](docker-compose.build.yml) :

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

### 4. Premier lancement

1. Portainer → _Containers_ → `onair-desk` → **Logs** : repérer le bloc « premier lancement » et son **code d'installation**.
2. Ouvrir `https://<adresse>/setup` (le navigateur signale un certificat inconnu : c'est normal tant que le certificat racine n'est pas installé, voir ci-dessous).
3. Saisir le code, le nom de la station, choisir un **thème graphique** (OnAir-Desk par défaut, ou un thème livré comme Vichy Radio ; modifiable ensuite), puis créer le compte administrateur.

Tant que l'installation n'est pas faite, un nouveau code est généré à chaque redémarrage. Une fois l'admin créé, la page d'installation est fermée définitivement.

### 5. Certificat racine (HTTPS)

OnAir-Desk crée sa propre autorité de certification au premier démarrage. Pour que les navigateurs lui fassent confiance, installez **une fois** son certificat racine sur chaque appareil. Il est téléchargeable à la fin de l'installation, ou dans _Paramètres_ (`https://<adresse>/api/tls/root-ca.crt`).

- **Windows** : double-clic sur `onair-desk-root-ca.crt` → _Installer le certificat_ → _Ordinateur local_ → _Placer tous les certificats dans le magasin suivant_ → **Autorités de certification racines de confiance**. Chrome et Edge l'utilisent aussitôt.
- **Linux (Debian, Ubuntu…)** (système) :
  ```bash
  sudo cp onair-desk-root-ca.crt /usr/local/share/ca-certificates/onair-desk.crt
  sudo update-ca-certificates
  ```
  Chromium sous Linux utilise en plus sa propre base (paquet `libnss3-tools`) :
  ```bash
  certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "OnAir-Desk" -i onair-desk-root-ca.crt
  ```
- **Firefox** : _Paramètres_ → _Vie privée et sécurité_ → _Certificats_ → _Afficher les certificats_ → _Autorités_ → _Importer_.

Le certificat serveur est renouvelé automatiquement ; la racine, valable 10 ans, ne change pas. Si vous ajoutez une adresse dans `PUBLIC_ORIGIN`, un nouveau certificat serveur est émis au redémarrage, sans rien réinstaller sur les postes.

Pour utiliser un certificat existant de la station, voir les lignes `TLS_CERT_FILE` / `TLS_KEY_FILE` commentées dans [`docker-compose.yml`](docker-compose.yml).

### 6. Écran studio (kiosk)

1. _Administration_ → **Écrans studio** → _Ajouter un écran_.
2. Copier l'adresse affichée (`https://<adresse>/studio#token=…`). **Elle n'est montrée qu'une fois.**
3. Sur l'afficheur, ouvrir cette adresse dans un navigateur en mode kiosk (par exemple Chromium avec `--kiosk`). Le matériel est au choix de la station. Le jeton, placé après le `#`, n'est jamais envoyé au serveur dans l'URL : la page l'échange contre un cookie sécurisé, puis le retire de la barre d'adresse.

Sur l'écran, tout se fait à la souris : choisir un dossier puis un script ouvre le **mode lecture** (molette, bouton **Auto**, vitesse −/+, taille A−/A+, Précédent / Suivant). Pour sortir, **maintenir** le bouton « Sortir » une seconde.

L'écran est en **lecture seule**, à une exception près : il peut choisir le script affiché. Il peut être **révoqué** (déconnexion immédiate) ou recevoir un **nouveau jeton** depuis la même page.

### 7. RadioDJ (facultatif)

OnAir-Desk lit le titre en cours, le titre à venir et les repères (intro, point de mix) **dans la base de RadioDJ, en lecture seule**. Le plugin « Metadata Export » de RadioDJ le prévient à chaque nouveau titre ; sans lui, la base est relue toutes les 5 secondes. Constats techniques : [`docs/cadrage-radiodj.md`](docs/cadrage-radiodj.md).

**Sur le PC RadioDJ (MariaDB)** :

1. Créer un compte avec le **seul droit de lecture**, limité à l'adresse de la Debian :
   ```sql
   CREATE USER 'onairdesk'@'<ip-de-la-debian>' IDENTIFIED BY '<mot-de-passe-fort>';
   GRANT SELECT ON radiodj.* TO 'onairdesk'@'<ip-de-la-debian>';
   ```
2. ⚠️ **Exposition réseau** : MariaDB doit accepter les connexions réseau (`bind-address`) et le pare-feu Windows doit ouvrir le port 3306 **à la seule adresse de la Debian**.
3. Régler l'horloge du PC par **NTP** : l'heure de passage des titres vient de ce PC quand le signal du plugin manque.

**Dans la stack Portainer** :

| Variable              | Exemple        | Rôle                                                                                                                                                               |
| --------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RADIODJ_DB_PASSWORD` | _(secret)_     | Mot de passe du compte ci-dessus. Jamais stocké dans OnAir-Desk ni renvoyé par l'interface.                                                                        |
| `CONNECTOR_HTTP_PORT` | `8780`         | ⚠️ Ouvre le **port HTTP dédié aux connecteurs** (RadioDJ refuse le certificat HTTPS interne). Vide : fermé. Seule la route du signal y répond, protégée par jeton. |
| `CONNECTOR_BIND`      | `192.168.1.20` | Adresse de la Debian sur laquelle publier ce port. Par défaut `127.0.0.1` : injoignable depuis le réseau.                                                          |

**Dans OnAir-Desk** : _Administration_ → **Paramètres** → Source d'automation **RadioDJ** : renseigner le poste, la base et l'utilisateur, **Tester la connexion**, enregistrer, puis **Générer le jeton** du plugin (montré une seule fois).

**Dans RadioDJ** : plugin **Metadata Export**, onglet **Web** :

- URL : `http://<adresse-de-la-debian>:8780/api/connectors/radiodj` (rappelée dans les Paramètres) ;
- Password : le jeton ; **Custom Data : vide** ; méthode **POST** ;
- cocher la case _Enable_ de la ligne, l'ajouter (➕), cocher le _Enable_ du bas, puis **Save** ;
- onglet **Filters** : laisser décochés _Sweeper_, _Voiceover_ et _Playlist Event_ (habillages joués par-dessus un titre, ou pas de son).

Les intros non marquées dans RadioDJ n'ont pas de compte à rebours de talk-over : marquer les repères dans RadioDJ pour en profiter.

### 8. AzuraCast et bascule direct / hors direct (facultatif)

OnAir-Desk lit le titre en cours et le titre à venir dans l'**API « Now Playing » d'AzuraCast**, en HTTPS : un flux temps réel (SSE) prévient à chaque changement, et l'état est relu toutes les 30 secondes. Toutes les connexions partent d'OnAir-Desk vers AzuraCast : **aucun port à ouvrir** côté OnAir-Desk. Si la Debian est filtrée en sortie, autoriser le HTTPS vers l'adresse d'AzuraCast.

**Certificat d'AzuraCast** : la vérification HTTPS n'est jamais désactivée.

- **Recommandé** : un certificat **Let's Encrypt** sur AzuraCast (_Administration_ → _Paramètres système_ → _Services_ ; il faut un nom de domaine). Rien à faire côté OnAir-Desk.
- Certificat **auto-signé** : copier son certificat (format PEM) sur la Debian, par exemple dans `/etc/onair-desk/certs/azuracast.crt`, décommenter le volume `/etc/onair-desk/certs:/certs:ro` dans [`docker-compose.yml`](docker-compose.yml) et renseigner `AZURACAST_CA_FILE=/certs/azuracast.crt`. Ce certificat n'est accepté que pour AzuraCast.

**Clé API** (si la page publique de la station est désactivée) :

1. Dans AzuraCast, créer un **compte dédié** à OnAir-Desk, **sans aucun rôle d'administration** ni droit de gestion de station. ⚠️ Une clé AzuraCast a **tous les droits du compte** qui l'a créée : ne jamais utiliser la clé d'un administrateur.
2. Avec ce compte : _Mon compte_ → _Clés API_ → créer une clé.
3. La renseigner dans la variable `AZURACAST_API_KEY` de la stack (secret : jamais stocké dans OnAir-Desk, jamais renvoyé par l'interface ni journalisé). Elle est envoyée dans un en-tête, seulement après vérification du certificat. Changer de clé : modifier la variable et redéployer.

| Variable            | Exemple                | Rôle                                                                      |
| ------------------- | ---------------------- | ------------------------------------------------------------------------- |
| `AZURACAST_API_KEY` | _(secret)_             | Clé API du compte dédié. Vide : aucune clé (station publique).            |
| `AZURACAST_CA_FILE` | `/certs/azuracast.crt` | Certificat auto-signé d'AzuraCast à accepter. Vide : autorités publiques. |

**Dans OnAir-Desk** : _Administration_ → **Paramètres** :

- **Source unique** AzuraCast, ou mode **Direct / hors direct** : source du direct (ex. RadioDJ) et source hors direct (AzuraCast). Les deux tournent en même temps : le passage de l'une à l'autre est immédiat.
- **Bascule** : _Automatique_ (direct dès qu'AzuraCast signale un DJ connecté, ce qui suppose que le direct RadioDJ passe par AzuraCast en tant que DJ / streamer), ou forcée (_Forcer le direct_ / _Forcer hors direct_). Chaque bascule est notée au journal.
- **AzuraCast** : adresse (`https://…`), **nom court** de la station (visible dans l'adresse de sa page publique), **retard du flux** (secondes) pour que le temps restant colle à ce qu'on entend, puis **Tester la connexion** (indique aussi si la clé API est nécessaire, acceptée ou refusée).

Sans repère intro / outro dans l'API d'AzuraCast, il n'y a pas de compte à rebours de talk-over pour ses titres. En direct, le titre envoyé par l'encodeur s'affiche sans temps restant.

### 9. Écran de veille et dispositions

- **Écran de veille** : quand aucun conducteur du jour n'est en cours (avec 10 minutes de marge avant et après) et que l'antenne n'est pas en direct, l'écran studio affiche l'horloge, le voyant On Air, le titre en cours et la prochaine émission. Il disparaît seul quand une émission commence ; un clic le quitte pour 10 minutes.
- **Dispositions** : _Animateur seul_, _Émission avec régie_ (zone réservée aux messages régie), _Interview_ (bandeau réduit). Elles se choisissent sur le **modèle d'émission** et sur le **conducteur** ; la disposition par défaut se règle dans les Paramètres.
- **Usure de l'écran** : les éléments fixes se décalent de quelques pixels toutes les 2 minutes, et la veille dérive lentement (désactivable dans les Paramètres).

### 10. On Air, météo et liners

**On Air** : le voyant s'allume par l'API d'OnAir-Desk (bouton du Stream Deck, de la console, d'un logiciel) ou par un bouton de secours : dans la barre de l'interface (avec confirmation) et sur l'écran studio (appui long d'1 seconde sur le voyant, désactivable). La dernière action l'emporte ; chaque passage est noté au journal.

1. Ouvrir l'écoute des connecteurs (`CONNECTOR_HTTP_PORT`, `CONNECTOR_BIND` : voir la section RadioDJ) : l'API On Air y répond, en HTTP sur le réseau interne.
2. _Administration_ → **Paramètres** → On Air → **Générer le jeton** (montré une seule fois, stocké haché, régénérable).
3. Régler le déclencheur, par exemple un plugin de requêtes HTTP du Stream Deck ou Bitfocus Companion :

```bash
# Allumer, éteindre, ou inverser (un seul bouton) :
curl -X POST http://<adresse-de-la-debian>:8780/api/onair \
  -H "Authorization: Bearer <jeton>" -H "Content-Type: application/json" \
  -d '{"state":"toggle"}'
# État (pour colorer le bouton) :
curl http://<adresse-de-la-debian>:8780/api/onair -H "Authorization: Bearer <jeton>"
```

⚠️ **Appel simple** (désactivé par défaut) : pour un déclencheur qui ne sait qu'ouvrir une adresse (action « Site web » du Stream Deck, macro de console), cocher _Autoriser l'appel simple_, puis appeler `http://<adresse>:8780/api/onair/toggle?token=<jeton>` (ou `/on`, `/off`). Le jeton figure alors dans l'adresse : à n'activer qu'en cas de besoin. L'adresse n'est jamais écrite dans les journaux d'OnAir-Desk.

**Météo** : _Paramètres_ → Météo → fournisseur **Open-Meteo** (gratuit, sans clé), ville affichée, latitude et longitude, puis **Tester**. Le serveur l'interroge toutes les 20 minutes (connexion sortante vers `api.open-meteo.com`) ; en cas de panne, la dernière valeur reste affichée avec son heure, puis disparaît au-delà de 6 heures. Attribution « Météo : Open-Meteo.com » en pied de page de l'interface (licence CC BY 4.0).

**Liners** : _Paramètres_ → Cartes de liners : jusqu'à 30 cartes (nom de la station, fréquence, standard, slogan…), actives ou non, durée d'affichage. Elles défilent en bas de l'écran studio (sauf disposition « Interview » et veille) ; un clic passe à la suivante.

### 11. Régie

- **Droit « Réalisateur »** : _Administration_ → **Comptes** → case _Réalisateur_ (cumulable avec Animateur ; l'administrateur l'a d'office). Seuls ces comptes voient la page **Régie** ; le serveur refuse les envois de tout autre compte et de l'écran studio.
- **Messages et ordres** : un message (200 caractères, normal ou urgent) remplace le précédent et s'affiche en grand dans la zone fixe sous le bandeau ; un message urgent l'agrandit 5 secondes sur fond rouge. Il disparaît quand la régie l'efface, ou au bout de la durée réglée (5 minutes par défaut). En disposition « Émission avec régie », la zone est toujours réservée ; dans les autres, elle apparaît à l'arrivée d'un message ou d'un duplex.
- **Ordres rapides** : _Paramètres_ → Régie : jusqu'à 24 boutons (« Accélère », « Conclus », « Pub dans 1 min »…), proposés inactifs à l'installation. Les cartes de liners actives peuvent aussi être envoyées depuis la page Régie.
- **Accusé « Vu »** : l'animateur touche le message sur l'écran studio ; la page Régie affiche « Vu à… ». Désactivable dans les paramètres.
- **Duplex** : jusqu'à 6 lignes (correspondant, invité au téléphone) avec leur état : en attente, prêt, à l'antenne, coupé ; affichées en pastilles sur l'écran studio.
- **Conducteur à l'antenne** (suivi sur l'écran studio, ou émission en cours d'après ses heures) : le réalisateur en modifie les éléments depuis la page Régie ; l'écran studio souligne 10 secondes ce qui a changé et recalcule les heures de passage.
- **Main courante** : notes datées (heure corrigeable jusqu'à 2 heures en arrière) et vue, par émission, des messages, ordres, duplex, modifications et passages à l'antenne. Tout envoi est tracé au journal (catégorie « Régie ») ; 20 envois par minute et par compte au plus.

### 12. Suivi du temps

- **Horaires fixes** : _Paramètres_ → Horaires fixes (top horaire, flash infos, relais réseau…) : libellé, minute, heures, jours et prévenance. L'écran studio affiche « Flash infos dans 4:12 » (orange à 1 min, rouge à 10 s), jusque sur l'écran de veille. Exemples proposés inactifs.
- **Heure de fin imposée** : champ facultatif du conducteur et du modèle (journal, relais réseau). L'éditeur et l'impression affichent le temps à caser ou à couper, et la durée des éléments « à couper ».
- **Heures réelles** : une émission démarre seule quand l'écran studio affiche un élément de son conducteur pendant ses heures ; chaque élément affiché est pointé (le premier passage seulement), et les titres musicaux le sont aussi par l'automation (même artiste et même titre). Un élément affiché avant l'heure de début compte à l'heure de début.
- **Bande de temps** (zone fixe sous le bandeau, dans toutes les dispositions) : minuteur de l'élément en cours, avance / retard sur le conducteur, temps restant avant la fin imposée et projection (« à couper 2:10 », « couper les éléments marqués suffit »). Seuils dans _Paramètres_ → Suivi du temps.
- **Répétition** : « Répéter » (appui long) sur un conducteur de l'écran studio, ou « Répéter sur l'écran studio » dans l'éditeur. Heures comptées depuis le lancement ; On Air, bilan et main courante ne sont pas touchés. Refusée pendant une émission ou On Air allumé, arrêtée à l'allumage du On Air. Les durées mesurées (5 dernières répétitions) se reprennent dans l'éditeur.
- **Bilan d'émission** : bouton _Bilan_ du conducteur (et de la page Régie) : heures et durées prévues / réelles, écarts, éléments non pointés ou modifiés en direct, main courante. « Clore l'émission » le fige (sinon, clôture automatique 30 minutes après la fin). Imprimable / PDF.

### 13. AntennaLive (facultatif)

AntennaLive **pousse** son état à OnAir-Desk : il n'est jamais interrogé, aucun paramètre de connexion à saisir. Contrat de l'API : [`docs/api/onair-desk.openapi.yaml`](docs/api/onair-desk.openapi.yaml).

1. _Administration_ → **Paramètres** → Source d'automation **AntennaLive** (source unique, ou l'une des deux sources de la bascule direct / hors direct), enregistrer.
2. **Générer le jeton** AntennaLive (montré une seule fois, stocké haché, régénérable). Il est distinct des jetons RadioDJ et On Air.
3. Dans AntennaLive, renseigner l'adresse **HTTPS** du serveur principal (par ex. `https://onair-desk.lan`, sans chemin) et le jeton (en-tête `Authorization: Bearer <jeton>`). Le poste AntennaLive doit faire confiance à l'autorité interne : installer le [certificat racine](#5-certificat-racine-https). Le voyant On Air passe par la même adresse : l'écoute des connecteurs n'est pas nécessaire pour AntennaLive.

```bash
# Contrôle de la liaison et du jeton : {"ok":true,"version":3} (version maximale acceptée)
curl https://<adresse>/api/connectors/antennalive -H "Authorization: Bearer <jeton>"
# État (à chaque changement de titre, et de préférence toutes les 10 à 30 s) : 204
curl -X PUT https://<adresse>/api/connectors/antennalive/state \
  -H "Authorization: Bearer <jeton>" -H "Content-Type: application/json" \
  -d '{"version":1,"nowPlaying":{"title":"Titre","artist":"Artiste","durationMs":214000,"elapsedMs":42000,"introMs":12000,"outroMs":null},"next":{"title":"Suivant","artist":"Artiste","durationMs":187000}}'
# Voyant On Air (micro ouvert / fermé) : {"on":true,"since":…}
curl -X POST https://<adresse>/api/onair \
  -H "Authorization: Bearer <jeton>" -H "Content-Type: application/json" -d '{"state":"on"}'
# Conducteur suivi par l'écran studio (version 3) : 200, ou 404 {"error":"rundown_not_found"}
curl https://<adresse>/api/connectors/antennalive/rundown -H "Authorization: Bearer <jeton>"
# Heure réelle d'un passage (UUID généré par AntennaLive) : 204
curl -X PUT https://<adresse>/api/connectors/antennalive/plays/3f1c2b4e-8a6d-4f0e-9b1a-2d7c5e9a1b01 \
  -H "Authorization: Bearer <jeton>" -H "Content-Type: application/json" \
  -d '{"rundownId":"42","itemId":"m81q2z","startedAt":"2026-12-19T10:15:12.345Z"}'
```

L'heure de début du titre en cours est calculée par le serveur (`heure serveur − elapsedMs`) à chaque envoi : un renvoi, même identique, recale le temps restant. Si AntennaLive se tait, l'écran garde le dernier état reçu. Réponses : `400` corps invalide (version autre que 1, 2 ou 3, champ inconnu…), `401` jeton absent ou invalide, `409` AntennaLive n'est pas la source choisie, `413` plus de 4 Kio, `429` plus de 120 requêtes par minute.

**Version 2** (même adresse, `"version":2`) : ajoute `live` (antenne en direct, booléen obligatoire) et `paused` dans `nowPlaying` (titre en pause, booléen obligatoire). En pause, l'écran affiche la position `elapsedMs` et fige le temps restant et les autres compteurs ; à la reprise, l'heure de début est recalée depuis la position reçue. Avec la bascule direct / hors direct, un `live` reçu depuis moins de 45 s prime sur AzuraCast, vrai ou faux ; passé ce délai, ou avec un client version 1, la règle AzuraCast reprend la main. Cette priorité est validée par le PO.

**Version 3** (`"version":3`) : reprend la version 2 et accepte, dans un `nowPlaying` non nul, `rundownItem` (`{"rundownId":"…","itemId":"…"}`, facultatif) qui désigne la ligne en cours ; `next` ne change pas. Deux routes complètent l'état, sur le même serveur HTTPS et avec le même jeton :

- `GET /api/connectors/antennalive/regie` : le message de la régie affiché sur l'écran studio (texte, auteur, urgence, temps restant, déjà vu) et les cartes de liners actives. `POST …/regie/seen` avec `{"id":"…"}` marque ce message « Vu », comme sur l'écran studio : `204`, `404 regie_message_not_found` si ce n'est plus le message affiché, `403 regie_seen_disabled` si l'accusé est désactivé. Aucune des deux routes n'exige qu'AntennaLive soit la source d'automation.
- `GET /api/connectors/antennalive/rundown` : le conducteur que l'écran studio suit (`id`, `name`, `airDate`, `targetEndAt`, lignes ordonnées `id`, `kind`, `title`, `artist`, `durationMs`, `cut`). Les identifiants sont opaques et stables (renommage, déplacement) ; deux occurrences d'un même titre ont des identifiants distincts ; un identifiant supprimé n'est jamais réattribué. `404 rundown_not_found` si l'écran ne suit aucun conducteur. Le `kind` est déduit du type de la ligne (jingle, pub, titre, chronique enregistrée : `audio` ; script attaché : `microphone` ; sinon `note`) : voir l'OpenAPI.
- `PUT /api/connectors/antennalive/plays/{eventId}` : heure réelle (première trame audio, UTC, millisecondes) d'un passage, par identifiant de ligne. `204` (y compris renvoi identique du même UUID), `409 event_conflict` (même UUID, contenu différent), `404 rundown_item_not_found`, `400 invalid_input`. La première heure chronologique d'une ligne fait foi pour l'avance / retard et le bilan, même pour un événement reçu en retard. En version 3, le pointage par artiste / titre est désactivé (il reste actif pour les clients version 1 et 2).

**Catalogue de titres (OAD-09)** : AntennaLive reste maître de sa médiathèque et **publie ses métadonnées** (titre, artiste, année, durée jusqu'au point de mix, intro, étiquettes et note ; ni chemin, ni fichier audio) pour la recherche de l'éditeur de conducteurs. Le navigateur cherche dans la **copie SQLite** d'OnAir-Desk : ni AntennaLive ni le poste studio ne sont interrogés, et la dernière copie reste consultable après une coupure ou un redémarrage. Un seul poste publie le catalogue par instance OnAir-Desk, et AntennaLive n'a pas besoin d'être la source d'automation pour publier.

```bash
# Remplace tout le catalogue (lot complet, 50 000 titres et 16 Mio au plus) : 204 après le commit
curl -X PUT https://<adresse>/api/connectors/antennalive/catalog \
  -H "Authorization: Bearer <jeton>" -H "Content-Type: application/json" \
  -d '{"version":1,"tracks":[{"mediaId":"42","title":"Été indien","artist":"Joe Dassin","year":1975,"durationMs":180000,"introMs":12000,"tags":["FR"]}]}'
```

- `mediaId` : identifiant opaque, unique dans le lot (1 à 100 caractères) ; `artist` : chaîne vide si inconnu ; `year` : 1 à 9999 ou `null` ; `durationMs` : du cue-in au point de mix exploitable, sinon à la fin de la plage de lecture ; `introMs` : depuis le cue-in (ou le début), jamais au-delà de `durationMs`, ou `null` ; `tags` : 0 à 100 étiquettes de 1 à 100 caractères ; `note` (version 2 seulement, obligatoire) : texte brut de 1 à 4000 caractères, retours à la ligne permis, ou `null`. Tous ces champs, et seulement eux.
- Une publication acceptée **remplace** le catalogue en une transaction et enregistre la date UTC de réception du serveur ; un même lot renvoyé ne crée aucun doublon, un lot vide (`"tracks":[]`) vide le catalogue. Un titre retiré de la médiathèque disparaît au lot suivant. Un échec laisse le catalogue et sa date précédents. Réponses : `400 invalid_input` (JSON, schéma, version autre que 1 ou 2, `note` invalide, plus de 50 000 titres, `mediaId` dupliqué), `401` jeton absent ou invalide (vérifié avant la lecture du corps ; cookies et jetons RadioDJ / On Air refusés), `413` plus de 16 Mio, `429` plus de 6 publications par minute et par adresse (limite propre à cette route). Publier à chaque changement de médiathèque, et au moins toutes les 15 minutes : au-delà, l'éditeur signale que la copie est ancienne.
- Versions `1` (sans note) et `2` (avec `note`) du catalogue, indépendantes des versions 1 à 3 de l'état. `GET /api/connectors/antennalive` annonce `"catalogVersion": 2`. Un lot version 1 efface les notes stockées.

**Recherche dans l'éditeur de conducteurs** : quand AntennaLive est une source en service, chaque titre du conducteur propose **Choisir dans AntennaLive** (avec **Choisir dans RadioDJ** si les deux sources sont en service : le choix est explicite). La recherche (2 à 100 caractères) coupe la saisie en mots ; chaque mot doit figurer dans le titre, l'artiste ou une étiquette (texte littéral, sans casse ni accents : `ete` trouve « Été »), ou être le début de l'année. Les résultats (50 au plus) sont triés par titre, artiste puis `mediaId`, avec leurs étiquettes et leur note (lecture seule, texte brut, non recherchée, jamais recopiée dans le conducteur ni affichée à l'écran studio), la date de la copie et un avertissement au-delà de 15 minutes sans publication. Le choix d'un titre copie titre, artiste, année, durée et intro dans la ligne, et **efface** l'ancienne année ou intro si le titre n'en a pas ; la saisie manuelle reste possible. La route du navigateur, `GET /api/antennalive/songs?q=…`, exige une session utilisateur (le jeton AntennaLive seul ne donne aucun droit de recherche) et répond `200 {"publishedAt":"<RFC 3339 UTC ou null>","tracks":[…]}` (`400 antennalive_not_source` si AntennaLive n'est pas en service). Le conducteur garde son format ; l'import côté AntennaLive suit la règle 16b (titre + artiste uniques, ou ligne ABSENT). Étiquettes et notes se modifient dans AntennaLive seulement (OAD-14). Voir [`docs/plan-oad-09.md`](docs/plan-oad-09.md).

**Voyant On Air** : avec le même jeton, `POST /api/onair` sur l'**écoute des connecteurs** (`CONNECTOR_HTTP_PORT`, voir [On Air](#10-on-air-météo-et-liners)), corps `{"state":"on"}` ou `{"state":"off"}` ; un `on` répété ne remet pas le chronomètre micro à zéro.

### 14. Tableau de bord, thème graphique et écoute directe

- **Tableau de bord** (`/dashboard`, page d'accueil de tous les comptes, lecture seule) : bandeau **précédent / à l'antenne / prochain**, temps écoulé / durée et gros **restant** (vert, orange puis rouge aux seuils de l'alerte de fin de titre), puis le **conducteur du jour** (heure, durée, titre, état) : ligne à l'antenne cerclée de rouge, prochain en vert, éléments passés estompés, heure réelle de passage quand elle est connue. Colonne de gauche : date et conducteur, recherche (titre ou artiste), **Suivre le direct** (la ligne à l'antenne reste au centre) et **Resynchroniser**, **filtres par type** (mémorisés dans le navigateur), écoute directe. En-tête : plein écran, **contraste renforcé**, horloge. La vue se réduit à une colonne sous 1000 px, pour tenir à demi-écran.
- **Précision du suivi**, dans l'ordre : le **connecteur** d'automation (titre en cours et à venir ; avec AntennaLive version 3, la ligne exacte du conducteur) ; à défaut le **déroulé d'antenne** (heures réelles relevées par l'écran studio) ; à défaut la simple **horloge** (la ligne dont l'heure prévue est en cours). Sans connecteur, un bandeau le dit et le bandeau antenne reprend la ligne du conducteur ; sans conducteur à la date choisie, l'état de l'antenne reste affiché seul et un message renvoie vers les conducteurs. Le tableau suit le conducteur éditorial, pas la file de lecture de l'automation (aucun connecteur ne la remonte).
- **Thème graphique** : _Paramètres_ → Thème (et choix à l'installation). Thèmes livrés : **OnAir-Desk** (apparence d'origine) et **Vichy Radio** (orange `#FF8F00`, bleu nuit `#0B0B77`). Pour une autre station : **Envoyer un fichier de thème (.json)**, puis _Enregistrer_ ; _Télécharger le thème actuel_ donne un modèle. Format et règles : [`docs/themes/README.md`](docs/themes/README.md). Le thème habille **l'application des comptes seulement** : l'écran studio garde ses couleurs (orange = bientôt, rouge = maintenant).
- **Écoute directe** : _Paramètres_ → Écoute directe : adresse du flux Icecast (`https://…`, par exemple `https://<serveur>/radio.mp3`). Le lecteur apparaît sur le tableau de bord ; le flux n'est chargé qu'à l'appui sur lecture. Une adresse `http://` est refusée : l'application est servie en HTTPS et le navigateur bloquerait le flux.

### Mise à jour

1. Vérifier qu'une nouvelle version est publiée (GitHub → _Packages_ → `onair-desk`) et lire ses notes (_Releases_).
2. Portainer → _Stacks_ → `onair-desk` → _Environment variables_ : passer `ONAIR_DESK_VERSION` à la nouvelle version.
3. **Pull and redeploy** (ou _Update the stack_ en cochant **Re-pull image**).

Retour arrière : remettre la version précédente et redéployer. Attention : une version qui a migré la base ne se remonte pas toujours vers une version plus ancienne ; restaurer alors la copie de `/data/backups/`.

Les données restent dans le volume `onair-desk-data`. Avant d'appliquer une migration de base, le serveur en fait une copie dans `/data/backups/` (5 dernières conservées).

### Sauvegarde

Tout est dans le volume `onair-desk-data` : base SQLite, autorité de certification, sauvegardes automatiques. Arrêter la stack le temps de la copie, puis :

```bash
docker run --rm -v onair-desk_onair-desk-data:/data:ro -v "$PWD":/backup debian:trixie-slim \
  tar czf /backup/onair-desk-$(date +%F).tgz -C /data .
```

Le nom exact du volume est visible dans Portainer → _Volumes_. **La sauvegarde contient la clé privée de l'autorité de certification** : la conserver en lieu sûr.

---

## Sécurité

- **Réseau interne uniquement** : ne jamais publier le port d'OnAir-Desk sur Internet.
- **HTTPS obligatoire** en production (le serveur refuse de démarrer en HTTP).
- Mots de passe hachés en **Argon2id** ; sessions et jetons d'écran stockés **hachés** ; cookies `httpOnly`, `Secure`, `SameSite=Strict`.
- Protection **CSRF** (vérification de l'en-tête `Origin`), politique **CSP** stricte, limitation des tentatives de connexion.
- Conteneur durci : utilisateur non-root, système de fichiers en lecture seule (sauf `/data`), aucune capacité Linux, `no-new-privileges`.
- Journal des actions sensibles (connexions, comptes, écrans) dans la table `audit_log`.
- L'afficheur en kiosk ouvre une session sans intervention : il doit rester dans le studio, sur un réseau maîtrisé.
- AzuraCast (facultatif) : connexions **sortantes** seulement, en HTTPS avec certificat **toujours vérifié** ; clé API facultative en variable d'environnement, liée à un compte **sans droit d'administration**, jamais journalisée ni renvoyée.
- On Air : API sur l'écoute dédiée aux connecteurs (fermée par défaut), jeton stocké haché, débit limité ; appel simple (jeton dans l'adresse) désactivé par défaut. Bouton de l'écran studio : appui long, tracé, désactivable.
- Météo : connexion **sortante** vers Open-Meteo seulement ; l'afficheur n'a pas besoin d'Internet.
- AntennaLive (facultatif) : état en version 3 (référence de ligne), versions 1 et 2 conservées ; lecture du conducteur de l'écran studio et passages réels par UUID (`GET …/rundown`, `PUT …/plays/{eventId}`) ; routes **entrantes sur le serveur HTTPS principal** (`/api/connectors/antennalive…`), authentifiées par un jeton dédié stocké haché (sans cookie ni contrôle `Origin`), corps de 4 Kio au plus et validé strictement, débit limité ; jeton jamais journalisé. Seule exception : la publication du catalogue de titres (`PUT …/catalog`, métadonnées et notes de titre), jusqu'à 16 Mio mais limitée à 6 requêtes par minute et par adresse, jeton vérifié avant la lecture du corps, jamais de contenu du lot dans les journaux ; la copie est interrogée par le navigateur sous session utilisateur. Son voyant On Air passe par la même adresse HTTPS (`POST /api/onair`, jeton AntennaLive seul) ; l'écoute des connecteurs l'accepte aussi, mais le jeton y circule en clair sur le réseau local.
- Régie : envois réservés à l'admin et aux comptes « Réalisateur », vérifiés côté serveur sur chaque route ; le WebSocket reste en lecture seule ; texte brut borné (aucun HTML) ; débit limité par compte ; tout est tracé. Seule écriture de l'écran studio pour la régie : l'accusé « Vu » (désactivable), qu'AntennaLive peut aussi envoyer avec son jeton ; ce jeton permet également de lire le message affiché.
- Suivi du temps : l'écran studio peut lancer et arrêter une répétition (appui long, tracé, désactivable), jamais pendant une émission ni On Air allumé. Aucune nouvelle connexion réseau.
- RadioDJ (facultatif) : base lue avec un compte **SELECT seul** ; port HTTP dédié aux connecteurs **fermé par défaut**, limité à la route du signal (jeton stocké haché, limitation de débit). Son jeton circule en clair sur le réseau local : la requête n'est qu'un signal, la base fait foi.

---

## Développement

Prérequis : Node.js 22 ou 24, et **npm 11.21.1** (utilisé pour le fichier de verrouillage et l'autorisation des scripts d'installation, champ `allowScripts`).

```bash
npx npm@11.21.1 install      # dépendances
npm run dev:server           # API sur http://localhost:8443 (HTTP en développement, données dans ./data)
npm run dev:web              # interface sur http://localhost:5173 (relaie /api vers le serveur)
```

Le code d'installation s'affiche dans le terminal du serveur.

| Commande                      | Rôle                                               |
| ----------------------------- | -------------------------------------------------- |
| `npm run lint`                | ESLint + Prettier                                  |
| `npm run typecheck`           | TypeScript (serveur, interface, paquet partagé)    |
| `npm test`                    | Tests (Vitest)                                     |
| `npm run build`               | Construction de l'interface puis du serveur        |
| `npm run test:e2e`            | Tests de bout en bout (après le build)             |
| `npm run test:e2e:simulateur` | Essais avec le simulateur AntennaLive (ci-dessous) |
| `npm run captures`            | Captures d'écran du README (après le build)        |

### Essais avec le simulateur AntennaLive

Le simulateur console d'AntennaLive (`tools/AntennaLiveSimulator`, dépôt AntennaLive) joue un faux direct contre une **instance de test jetable** lancée par les tests (base temporaire, HTTPS avec son autorité interne) ; les tests vérifient ce que montre l'écran studio. Prérequis : Linux ou WSL2, SDK **.NET 10**, un clone du dépôt AntennaLive, les ports 3201 et 3202 libres.

```bash
npm run build
ANTENNALIVE_DIR=/chemin/vers/AntennaLive npm run test:e2e:simulateur
```

- Scénarios : `direct` (titres, voyant On Air, pause, avance, fin du direct) et `conducteur` (une heure réelle par ligne audio, bilan). Environ 2 minutes ; `ONAIRDESK_SIM_PAS` règle les secondes par étape (5 au moins, valeur par défaut).
- L'instance de test active la bascule direct / hors direct (AntennaLive en direct, faux AzuraCast sans titre) : avec AntennaLive comme **seule** source, l'écran ne tient pas compte de `live`.
- Rien à saisir : le jeton AntennaLive est généré par l'instance de test et transmis au simulateur par `ONAIRDESK_SIM_TOKEN`. Il est masqué dans la sortie affichée, et un test échoue s'il apparaît dans les journaux du serveur ou la sortie du simulateur. Ni trace, ni capture, ni rapport HTML.
- Le certificat racine de l'instance est approuvé par le seul processus du simulateur (`SSL_CERT_FILE`) : rien n'est installé sur la machine. Sous Windows natif, cette variable est sans effet : passer par WSL2.
- Ces tests ne font partie ni de `npm run test:e2e` ni de la CI (dépôt et SDK supplémentaires).

### Organisation

```
apps/server     API Fastify (REST + WebSocket), HTTPS, SQLite ; sert aussi l'interface compilée
apps/web        Interface SvelteKit compilée en fichiers statiques (FR / EN)
packages/shared Schémas de validation et types communs
```

La CI GitHub Actions lance lint, typecheck, tests, build et construction de l'image Docker sur chaque push de branche.

### Versions et publication

Versions **SemVer** `vX.Y.Z`, identiques dans tous les `package.json` (règles dans [`CLAUDE.md`](CLAUDE.md)) :

1. Dans la branche de la livraison : `npx npm@11.21.1 version X.Y.Z --workspaces --include-workspace-root --no-git-tag-version` (vérifier que `package-lock.json` suit), puis PR et fusion dans `main`.
2. Sur `main` à jour :

```bash
git tag -a vX.Y.Z -m "OnAir-Desk X.Y.Z"
```

```bash
git push origin vX.Y.Z
```

Le workflow **Release** rejoue toute la CI, vérifie que le tag est sur `main` et égal à la version des `package.json`, puis publie `ghcr.io/dockev03/onair-desk:X.Y.Z` (ainsi que `X.Y` et `latest`).

## Licence

À définir (dépôt privé en attendant).
