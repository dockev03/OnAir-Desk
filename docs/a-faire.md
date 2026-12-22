# Reste à faire hors développement

> Vérifications, tests et décisions en attente qui **ne bloquent pas** les étapes suivantes.
> Cocher au fur et à mesure ; un écart constaté donne une branche `fix/…`.
> Dernière mise à jour : après les routes Régie pour AntennaLive (0.17.0).

## 1. Vérifications sur l'installation réelle

### AzuraCast (étape 8, `docs/plan-etape-8.md`)

- [ ] **Capture `nowplaying` pendant un direct RadioDJ** : vérifier que `live.is_live` passe à `true`, voir `streamer_name`, et ce que montrent `now_playing` (titre de l'encodeur, durée) et `playing_next`. La bascule automatique en dépend ; sinon, repli sur la bascule forcée.
- [ ] **Publication SSE au changement de titre**, sur le bon canal (`station:vichyradio`, pas `station:1`) : laisser tourner jusqu'au titre suivant et vérifier qu'une ligne `{"pub": …}` arrive.
  ```bash
  curl -sN "https://<adresse>/api/live/nowplaying/sse?cf_connect=%7B%22subs%22%3A%7B%22station%3Avichyradio%22%3A%7B%7D%7D%7D"
  ```
- [ ] **Retard réel du flux** (environ 10 s estimé) : le mesurer au studio et le régler dans Paramètres → AzuraCast.
- [ ] **Accès par clé API** : désactiver la page publique, vérifier qu'AzuraCast refuse sans clé et répond avec la clé d'un compte dédié **sans droit d'administration**.
- [ ] **Certificat** : installer un certificat Let's Encrypt sur AzuraCast (recommandé), ou fournir le certificat auto-signé via `AZURACAST_CA_FILE`.
- [ ] Renseigner l'**URL de base du site** dans AzuraCast (les adresses qu'il renvoie pointent vers `http://localhost:9080`) : sans effet sur OnAir-Desk, utile pour les auditeurs.

### RadioDJ (étape 7, `docs/plan-etape-7.md`, `docs/cadrage-radiodj.md` §5)

- [ ] Délai réel entre le signal du plugin et l'écriture dans `history`.
- [ ] Comportement avec un **voicetrack** (et sens exact de `swPlay` / `vtPlay`).
- [ ] Horloge du PC RadioDJ réglée par **NTP**.

### On Air et météo (étape 9, `docs/plan-etape-9.md`)

- [ ] Régler le bouton On Air du **Stream Deck** : plugin de requêtes HTTP (voie normale, avec affichage de l'état) ou action « Site web » (appel simple, à activer dans Paramètres).
- [ ] Vérifier ce que sait envoyer la **console** (requête `POST` avec en-tête, ou adresse seule).
- [ ] Ouvrir l'écoute des connecteurs (`CONNECTOR_HTTP_PORT`, `CONNECTOR_BIND`) si ce n'est pas déjà fait pour RadioDJ, puis générer le jeton On Air.
- [ ] Renseigner la **météo** (Open-Meteo, ville et coordonnées de la station) et les **cartes de liners** (les exemples fournis sont inactifs, à adapter).

### AntennaLive (`docs/api/onair-desk.openapi.yaml`)

- [ ] **Liaison réelle** : adresse HTTPS interne d'OnAir-Desk renseignée dans AntennaLive, certificat racine de l'autorité interne installé sur son poste, jeton `antennalive` généré ; `GET /api/connectors/antennalive` répond `{"ok":true,"version":3}`.
- [x] **Priorité validée par le PO** : AntennaLive v2 sur AzuraCast. Un `live` v2 reçu depuis moins de 45 s prime sur l'indicateur AzuraCast, vrai ou faux ; passé ce délai, ou avec un client v1 (qui retire le `live`), la règle AzuraCast existante reprend la main. À valider avant la mise en service de la bascule avec AntennaLive.
- [ ] Vérifier qu'AntennaLive envoie **exactement** le schéma `StateV2` (ou `StateV1` pour l'état sans `live` ni `paused`) : noms de champs, millisecondes, `elapsedMs`, `paused` dans `nowPlaying` : sinon, adapter le contrat avant mise en service.
- [ ] **AntennaLive 16b (OAD-08, OAD-10, version 3)** : décision produit sur la correspondance type natif → `kind` (`audio` / `microphone` / `note` ; `stop` et `comment` jamais émis aujourd'hui) et sur le mapping des horaires de station. Vérifier avec AntennaLive que `startedAt` (première trame audio) est bien en UTC avec millisecondes, qu'un événement reçu en retard doit modifier le bilan d'une émission déjà close (choix actuel), et qu'un événement sans déroulé d'antenne (émission pas démarrée côté écran) peut rester sans effet sur le bilan.
- [ ] **Catalogue AntennaLive (OAD-09)** : à valider avec AntennaLive : un seul poste publie le catalogue ; lot complet à chaque publication (au plus 50 000 titres, 16 Mio, 6 envois/min) ; `durationMs` du cue-in au point de mix exploitable (sinon fin de plage), `introMs` depuis le cue-in, `mediaId` opaque et unique, étiquettes sans chemin ni note (les notes passent par le champ `note` de la version 2) ; cadence de publication (changement de médiathèque et au moins toutes les 15 minutes, sinon l'éditeur avertit que la copie est ancienne). Vérifier sur la médiathèque réelle le temps d'une publication et de la recherche (le remplacement bloque le serveur environ 0,2 s mesuré en test à 50 000 titres). Recopier à l'identique `docs/api/onair-desk.openapi.yaml` côté AntennaLive.
- [ ] **Notes de titre (OAD-14, 0.18.0)** : mettre à jour OnAir-Desk **avant** d'activer la version 2 côté AntennaLive (qui la choisit d'après `catalogVersion`) ; recopier le contrat OpenAPI ; vérifier sur la médiathèque réelle que le lot avec notes reste sous 16 Mio (sinon 413) et que la longueur est bien comptée comme `string.Length` ; rappeler aux auteurs de notes qu'elles sont lisibles par tous les comptes OnAir-Desk.
- [ ] Fréquence d'envoi d'AntennaLive (changement de titre seulement, ou périodique) et effet de la latence réseau sur le temps restant affiché.
- [ ] Voyant On Air piloté par AntennaLive (`on` / `off` par `POST /api/onair` sur le serveur HTTPS principal) : comportement face au Stream Deck (la dernière action l'emporte).
- [x] Essais de bout en bout avec le simulateur AntennaLive (22/12/2026, `npm run test:e2e:simulateur`) : scénarios `direct` et `conducteur` acceptés, aucun écart de format avec le contrat.
- [ ] **Hors direct avec AntennaLive seule source** : `live` n'est pris en compte que dans la bascule direct / hors direct. Décider si ce mode suffit pour la mise en service ou si l'écran doit aussi réagir en source unique.
- [ ] **Voyant On Air renvoyé avec chaque état** (toutes les 15 s par AntennaLive) : il peut annuler une action du Stream Deck. Vérifier le comportement voulu.
- [x] Banc de liaison (17/12/2026) : transport réel d'AntennaLive contre l'image Docker. Écarts trouvés et corrigés : `elapsedMs` envoyé pour le titre à venir et pour un titre non lancé (corrigé côté AntennaLive), voyant On Air envoyé en HTTPS au serveur principal (route ajoutée ici), état renvoyé périodiquement (AntennaLive).

### Régie (étape 10, `docs/plan-etape-10.md`)

- [ ] Donner le droit **Réalisateur** aux comptes concernés (_Comptes_) et choisir le poste de la régie.
- [ ] Relire et activer les **ordres rapides** (_Paramètres_ → Régie : proposés inactifs) ; régler la durée d'affichage des messages.
- [ ] Choisir la disposition **« Émission avec régie »** pour les émissions avec réalisateur (conducteur ou modèle).

### Suivi du temps (étape 11, `docs/plan-etape-11.md`)

- [ ] Saisir les **horaires fixes** réels (top horaire, flashs, relais réseau) : _Paramètres_ → Horaires fixes (exemples proposés inactifs).
- [ ] Renseigner la **fin imposée** des émissions concernées (journal, relais réseau), sur les modèles d'émission.
- [ ] Relire les **seuils** du suivi du temps (retard 30 s / 2 min, fin de séquence 15 s, fin imposée 5 / 1 min) avec les animateurs.
- [ ] Vérifier le **pointage des titres par RadioDJ** pendant un direct (titres choisis dans la bibliothèque RadioDJ, bascule sur la source du direct).
- [ ] Décider si la **répétition depuis l'écran studio** reste permise (_Paramètres_ → Suivi du temps).

### Écran studio

- [ ] **Tailles minimales** (heure, temps restant, alertes) vérifiées sur l'afficheur réel, à 1,5–2 m (`docs/cahier-des-charges.md` §5).
- [ ] Veille, dispositions et décalage anti-usure regardés sur l'afficheur réel (lisibilité, aucun saut gênant pendant la lecture).
- [ ] Voyant ON AIR, chronomètre, météo et bande de liners lisibles à 1,5–2 m.
- [ ] Zone régie (message normal et urgent) et pastilles de duplex lisibles à 1,5–2 m ; agrandissement d'un urgent non gênant pendant la lecture.
- [ ] Bande de temps (minuteur, retard, fin imposée, horaire fixe) lisible à 1,5–2 m ; place restante pour le texte avec la zone régie et la bande de liners.

### Tableau de bord, thème et écoute directe (`docs/plan-tableau-de-bord.md`)

- [ ] **Flux d'écoute** : renseigner l'adresse du flux Icecast (_Paramètres_ → Écoute directe), en `https://` ; vérifier la lecture depuis un poste du réseau interne (certificat du flux accepté par le navigateur, format MP3 / AAC / Ogg).
- [ ] **Thème Vichy Radio** : valider avec la station le rendu des couleurs (`#FF8F00`, `#0B0B77`) sur le poste réel, et, si besoin, fournir les teintes exactes de la charte (fond, texte) dans un fichier de thème ; envoyer le logo si ce n'est pas fait.
- [ ] **File de l'automation** : le tableau suit le conducteur éditorial. Décider avec AntennaLive s'il pousse sa file de lecture (extension du contrat, version 4) pour un rendu identique à Insider v2.
- [ ] Vérifier le tableau de bord sur l'affichage réel : à demi-écran (1000 px), plein écran, contraste renforcé.

### Publication de l'image (CI GHCR)

- [ ] Après fusion : poser le premier tag `v0.11.0` sur `main` et vérifier la publication (_Actions_ → Release, puis _Packages_ → `onair-desk`, visibilité **privée**).
- [ ] Créer le jeton classique `read:packages`, ajouter le registre `ghcr.io` dans Portainer, renseigner `ONAIR_DESK_VERSION` dans la stack, puis redéployer (README, Installation §1 à §3).

### Régie dans AntennaLive (0.17.0, étape 25d d'AntennaLive, OAD-12 et OAD-13)

- [ ] Recopier `docs/api/onair-desk.openapi.yaml` dans le dépôt AntennaLive.
- [ ] Vérifier avec AntennaLive réel : message, urgent, expiration, « Vu » (visible sur l'écran studio et la page Régie), « Vu » désactivé, cartes de liners.
- [ ] Vérifier la cadence d'interrogation d'AntennaLive : `GET …/regie` compte dans la limite de 120 requêtes par minute.

### Maintenance de la CI

- [ ] **Mettre à jour Playwright** vers une version qui gère Ubuntu 26.04, puis remettre `runs-on: ubuntu-latest` dans `.github/workflows/ci.yml` et `release.yml` (fixés en `ubuntu-24.04` : Playwright 1.56.1 n'installe pas Chromium sur 26.04). Branche `fix/…`, e2e à repasser en entier.

## 2. Décisions à prendre

- [ ] **Licence** : MIT ou AGPL (`docs/cahier-des-charges.md` §11). Le dépôt reste privé d'ici là.
- [ ] **Marque « OnAir-Desk »** : disponibilité à vérifier (INPI, EUIPO) avant toute diffusion publique.
- [ ] **Certificat AzuraCast dans la stack Portainer** : le volume `/certs` est commenté dans `docker-compose.yml`, et une stack « Repository » ne se modifie pas sans changer le dépôt. Soit Let's Encrypt sur AzuraCast (rien à changer), soit rendre ce volume paramétrable par variable.
- [ ] **Idées non encore validées** (`docs/cahier-des-charges.md` §7, n° 18 à 24) : fiches pratiques, contenus locaux, pointage « fait », quotas de chanson francophone, vigilance Météo-France, voyants micros invités, plugin RadioDJ maison.
- [ ] **Plugin RadioDJ maison** (projet à part) : préalable, vérifier qu'un kit de développement de plugins existe pour RadioDJ 3.0.0.5 et donne la position du lecteur.
- [ ] **Déclenchement matériel du On Air** (GPO de la console, GPIO, boîtier USB), si le bouton du Stream Deck ou de la console ne suffit pas : même API ; câblage avec optocoupleur ou relais, à confier à un technicien.
- [ ] **Alerte de micro ouvert trop longtemps** (seuil orange / rouge sur le chronomètre) : écartée à l'étape 9, à reprendre si le besoin apparaît.


## 3. Limites acceptées, améliorations possibles

Rien d'obligatoire : à reprendre si le besoin se confirme à l'usage.

- Position de lecture RadioDJ (avance, recul, pause) non répercutée jusqu'au titre suivant : voir le plugin maison ci-dessus.
- Heure de début d'un titre RadioDJ décalée d'une heure possible pendant l'heure répétée du passage à l'heure d'hiver (sans signal du plugin).
- Journal : filtres de dates en UTC (les actions sont traduites depuis l’étape 10).
- Simulateur : repart du premier titre après un redémarrage du serveur.
- AzuraCast : pas de talk-over (aucun repère intro / outro dans son API) ; en direct, titre de l'encodeur sans temps restant.
- « Clé acceptée » au test de connexion AzuraCast : une station publique répond même sans regarder la clé.
- Régie : renommer une ligne de duplex depuis la page Régie (l'API le permet déjà) ; main courante du seul studio par défaut.
- Bouton On Air de la barre de l'interface : toujours relu toutes les 15 s (la page Régie, elle, est en temps réel).
- Suivi du temps : seul le premier passage d'un élément compte ; pas de bilan pour une émission dont l'écran n'a affiché aucun élément ; durée d'un élément calculée depuis un script modifié en direct mise à jour au prochain enregistrement du conducteur ; détails bruts des « Envois au prompteur » dans la main courante.
- Idées non validées liées : pointage manuel « fait » (n° 20), part de chansons francophones (n° 21), statistiques sur plusieurs émissions.
