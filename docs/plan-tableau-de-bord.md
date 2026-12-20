# Tableau de bord des comptes : plan

> **Statut : réalisé, en attente de validation (branche `feature/dashboard-conducteur-live`, version proposée 0.16.0).**
> Évolution hors étape, demandée par la station : l'application web des animateurs et journalistes doit offrir une vue de suivi proche du « Conducteur live » d'Insider v2 (logiciel utilisé en parallèle au studio), aux couleurs de la radio. L'écran studio (prompteur) n'est pas concerné.

## Objectif

1. **Tableau de bord** `/dashboard`, nouvelle page d'accueil des comptes : précédent / à l'antenne / prochain, restant, conducteur du jour.
2. **Suivi progressif** : connecteur, puis déroulé d'antenne, puis horloge ; état dégradé clair sans connecteur ni conducteur.
3. **Filtres, recherche, suivi du direct, plein écran, contraste.**
4. **Écoute directe** : adresse du flux Icecast paramétrable (admin).
5. **Thème graphique** de la station : thème livré choisi à l'installation, fichier JSON envoyé ensuite ; **Vichy Radio** livré (`#FF8F00`, `#0B0B77`).

## Décisions

| # | Sujet | Choix | Alternative écartée |
|---|---|---|---|
| 1 | Périmètre | Application des comptes seulement. | Thématiser aussi l'écran studio : écarté, son code d'alerte (orange / rouge) doit rester identique partout. |
| 2 | Source du tableau | Le **conducteur du jour** (éditorial). Ligne en cours : référence du connecteur (AntennaLive v3) > déroulé d'antenne > horloge. Fonction pure `dashboardRows` (`packages/shared/src/dashboard.ts`). | File de lecture de l'automation : aucun connecteur ne la remonte (à décider avec AntennaLive, voir `a-faire.md`). |
| 3 | Sans connecteur | Bandeau explicatif ; le bandeau antenne reprend la ligne du conducteur (horloge). Sans conducteur : état antenne seul + lien vers les conducteurs. | Page vide. |
| 4 | Données | Même liaison temps réel que la page Régie (`LiveLink`) et `GET /api/rundowns`, relus toutes les 30 s. Aucune route, aucun droit, aucune migration. | Nouvelle route serveur. |
| 5 | Couleurs d'état | Rouge = à l'antenne, vert = prochain, teintes d'alerte du restant (vert / orange / rouge, seuils des paramètres). Indépendantes du thème. | Reprendre la couleur de marque : confusion possible (orange de Vichy Radio). |
| 6 | Thème | Réglage `theme` = `{ preset, custom }`. Fichier : nom + `primary` + `secondary` (+ `background`, `text` facultatifs), `#RRGGBB` seulement, 4 Ko, contraste texte / fond ≥ 4,5. Teintes dérivées par calcul pur (`packages/shared/src/theme.ts`), appliquées en variables CSS sur la page, retirées en quittant l'application. | CSS libre envoyé par l'admin : injection de style. |
| 7 | Choix à l'installation | Liste des thèmes livrés dans l'assistant (`theme` facultatif dans `POST /api/setup`) ; fichier de la station envoyé ensuite dans _Paramètres_. | Envoi du fichier pendant l'installation (le compte admin n'existe pas encore). |
| 8 | Flux d'écoute | Réglage `listenStreamUrl` : `https://` seulement (page en HTTPS : un flux `http://` serait bloqué), sans identifiant ; `<audio preload="none">` natif. | Lecteur personnalisé. |
| 9 | Page de connexion | Pas thématisée (les réglages exigent un compte). | Réglage public. |

## Réalisation

- **`packages/shared`** : `theme.ts` (schémas, thème Vichy Radio, `themeCssVars`, `parseThemeFile`, contrastes WCAG), `dashboard.ts`, réglages `theme` et `listenStreamUrl`, `theme` dans `setupSchema`.
- **Serveur** : valeurs par défaut des deux réglages ; `POST /api/setup` enregistre le thème livré choisi. Réglages en clé / valeur : aucune migration.
- **Web** : page `/dashboard` (+ redirection de `/`), lien de menu, thème appliqué dans `(app)/+layout.svelte`, sections _Thème_ et _Écoute directe_ des Paramètres, choix du thème à l'installation, textes `fr` / `en`.
- **Documentation** : `docs/themes/` (format, `vichyradio.json`), README (section 14, captures), risques du cahier des charges §9, `a-faire.md`.

## Tests

- `packages/shared` : thème (dérivation, contrastes, fichier Vichy Radio identique au thème livré, fichiers refusés, adresse du flux), tableau de bord (ordre des sources, avant / après l'émission).
- Serveur : `theme.test.ts` (droits, thème invalide, flux https), `setup.test.ts` (thème livré à l'installation).
- e2e `e2e/dashboard.e2e.ts` : accueil, suivi par l'horloge, filtres, simulateur, thème (jamais sur l'écran studio), lecteur du flux, envoi d'un fichier de thème.
- Captures : `tableau-de-bord.png`, `tableau-de-bord-vichy.png`.
