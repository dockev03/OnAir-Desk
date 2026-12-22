# OAD-09 — catalogue de titres AntennaLive dans l'éditeur de conducteurs

Référence de préparation : OnAir-Desk 0.14.0 (`d85bcf3`). Livré en 0.15.0 (à confirmer à la fusion).

## Principe

- AntennaLive reste **maître de sa médiathèque** et **publie ses métadonnées** (titre, artiste, année, durée, intro, étiquettes) sur OnAir-Desk. Chemins, fichiers audio et notes restent sur son poste.
- Le **navigateur cherche dans la copie SQLite** d'OnAir-Desk : jamais dans AntennaLive, jamais dans RadioDJ. Le poste studio garde une connexion HTTPS **sortante** (aucune ouverture entrante).
- Un seul poste publie le catalogue par instance OnAir-Desk.
- Le catalogue (`version: 1`) est indépendant de la négociation des états 1 à 3 et de la source d'automation choisie.

## Contrat machine (`docs/api/onair-desk.openapi.yaml`, à recopier à l'identique côté AntennaLive)

`PUT /api/connectors/antennalive/catalog`, serveur HTTPS principal, jeton `antennalive` (`bearerOnly`, contrôle du jeton avant la lecture du corps). Corps `{ "version": 1, "tracks": [...] }`, 16 Mio et 50 000 titres au plus, 6 requêtes/min par adresse (limite propre à la route). Un PUT accepté remplace tout le catalogue dans une transaction SQLite et date la réception (UTC, horloge du serveur) ; `204` après le commit.

| Code | Cas |
| --- | --- |
| 204 | catalogue remplacé (lot vide valide : vide le catalogue) |
| 400 `invalid_input` | JSON illisible ou vide, schéma, version ≠ 1, plus de 50 000 titres, `mediaId` dupliqué, `introMs` > `durationMs` |
| 401 `unauthorized` | jeton absent ou invalide, cookie seul, jeton RadioDJ ou On Air |
| 413 `payload_too_large` | plus de 16 Mio |
| 429 `too_many_requests` | plus de 6 publications par minute et par adresse |

Un échec garde le catalogue et la date précédents. Ni jeton ni contenu de lot dans les journaux (une erreur 400 cite au plus dix chemins de champs).

## Route navigateur (hors contrat AntennaLive)

`GET /api/antennalive/songs?q=…` : `requireUser` (le jeton machine seul n'y donne aucun droit ; un kiosk est refusé), `400 antennalive_not_source` si AntennaLive n'est pas dans `sourcesInUse`. `q` : 2 à 100 caractères après trim. Réponse `200 { "publishedAt": "<RFC 3339 UTC>" | null, "tracks": [...] }`, mêmes objets que le PUT, 50 au plus.

Règle de recherche : mots séparés par les espaces ; chaque mot doit être une sous-chaîne **littérale** du titre, de l'artiste ou d'une étiquette, ou le préfixe de l'année ; sans casse ni accents (`normalizeCatalogText`, aussi `œ → oe`…). Tri : titre normalisé, artiste normalisé, `mediaId` (comparaison binaire). Mise en œuvre : colonnes normalisées stockées à la publication et `instr(...)` (aucun `LIKE`, donc `%` et `_` sont littéraux).

## Décisions de détail

1. **Remplacement complet** plutôt que différentiel : un lot répété est idempotent, un titre retiré disparaît au lot suivant, et le catalogue visible est toujours un lot entier.
2. **Date de copie** : horloge du serveur à la réception (pas celle d'AntennaLive). L'avertissement « copie ancienne » (> 15 min) est calculé par le navigateur (`catalogCopyIsStale`).
3. **Éditeur** : `SongPicker` reçoit une `source` ; s'il y a deux sources en service, deux boutons explicites (« Choisir dans RadioDJ » / « Choisir dans AntennaLive »). La copie du titre dans la ligne passe par `songItemFields` (bornes de l'éditeur : 120 caractères, année 1000-2999, durée 4 h, intro 10 min et ≤ durée). **AntennaLive** efface l'ancienne année / intro si le titre n'en a pas ; **RadioDJ** conserve son comportement (anciennes valeurs gardées).
4. **Conducteur inchangé** (format 0.14.0) : `mediaId` n'est pas stocké ; l'import côté AntennaLive suit la règle 16b. Étiquettes du catalogue : recherche et affichage seulement (édition et notes partagées : OAD-14, notes en lecture seule livrées en 0.18.0, voir le cahier des charges §6).
5. **Erreurs** : le gestionnaire global renvoie `payload_too_large` pour un 413 et `invalid_input` pour un JSON illisible (ces cas retournaient `bad_request`).
6. **Risque** : voir `docs/cahier-des-charges.md` §9 (extension des routes machine sur le serveur HTTPS principal, écriture de masse).

## Données

Migration 15 : `antennalive_catalog` (une ligne par titre, colonnes normalisées pour la recherche) et `antennalive_catalog_meta` (date de la dernière publication, ligne unique). Aucune donnée existante n'est modifiée ou supprimée.

## Validation

- `packages/shared/src/antennalive-catalog.test.ts` : schémas, normalisation, copie ancienne, insertion dans une ligne.
- `apps/server/test/antennalive-catalog.test.ts` : authentification des deux routes, limites (cardinalité, 16 Mio, débit), lots invalides, doublons, réessai, lot vide, retrait d'une ligne, échec en cours de remplacement, persistance après redémarrage, migration 15, recherche (casse, accents, artiste, année, étiquette, mots combinés, caractères spéciaux, tri, limite), journaux.
- `e2e/antennalive-catalog.e2e.ts` : éditeur (source unique, deux sources, insertion avec et sans année / intro, copie ancienne, réponse en retard, régression RadioDJ).
