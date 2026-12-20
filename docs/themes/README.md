# Thèmes graphiques

Un thème habille l'application web des comptes (tableau de bord, scripts, conducteurs,
administration). **L'écran studio n'est jamais thématisé** : son code couleur d'alerte
(orange = bientôt, rouge = maintenant) reste le même pour toutes les stations.

Choix à l'installation (thème livré), puis _Paramètres_ → Thème : choisir un thème livré ou
**envoyer un fichier JSON**.

```json
{
  "name": "Ma station",
  "colors": {
    "primary": "#FF8F00",
    "secondary": "#0B0B77"
  }
}
```

| Champ | Obligatoire | Rôle |
|---|---|---|
| `name` | oui | Nom affiché (40 caractères au plus). |
| `colors.primary` | oui | Couleur de marque : boutons, repères, liens. |
| `colors.secondary` | oui | Couleur de fond de marque : le fond de page et les cartes en sont déduits (teintes plus sombres). |
| `colors.background` | non | Fond de page imposé. |
| `colors.text` | non | Texte imposé. Le contraste avec le fond doit être d'au moins 4,5. |

Couleurs en `#RRGGBB` uniquement ; tout autre champ ou valeur est refusé. Les teintes
manquantes (cartes, bordures, texte atténué, couleur des liens) sont calculées pour rester lisibles.

Thèmes fournis : `vichyradio.json` (aussi livré dans l'application).
