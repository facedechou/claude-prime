# Claude Prime

Site publié sur https://claude-prime-2kr.pages.dev/

© 2026 Compagnie Isabelle SERVAIS. Tous droits réservés.

## Traceurs

Ce que le site dépose chez les visiteurs (détail public : `cookies.html`).

| Usage | Traceur | Durée | Accord |
|---|---|---|---|
| Mémoriser le choix de consentement | `consentement-claude-prime` (stockage local) : version `2026-12-03`, date du choix, date limite | 6 mois | Non requis (indispensable) |
| Statistiques de visite | Aucun outil installé pour le moment | – | Requis (`statistiques`) |
| Vidéos et cartes | Traceurs de YouTube et du service de cartes, seulement après accord | Fixée par le fournisseur | Requis (`videos`) ou clic sur « Afficher la vidéo » |

Les commentaires (Worker Cloudflare) ne déposent aucun traceur.

### Brancher un service soumis à accord

Tout passe par `consentement.js`, sans outil externe. Rien ne se charge avant un « oui » pour l'usage concerné.

- Script de statistiques :
  `<script type="text/plain" data-usage="statistiques" data-src="https://exemple/script.js"></script>`
- Vidéo ou carte (remplacée par un bouton tant que l'usage `videos` n'est pas accepté) :
  `<div class="media-consentement" data-usage="videos" data-src="https://www.youtube-nocookie.com/embed/IDENTIFIANT" data-titre="Titre de la vidéo" data-fournisseur="YouTube" data-bouton="Afficher la vidéo"></div>`

Changer `VERSION` dans `consentement.js` redemande le choix à tous les visiteurs.

## Espace d'édition (branche `feat/acces-edition`)

Le Worker propose `/edition/` pour modérer les commentaires (modifier, supprimer). Cet espace est protégé par Cloudflare Access, et le Worker vérifie lui-même le jeton `Cf-Access-Jwt-Assertion` (signature RS256, `aud`, `iss`, `exp`, `nbf`), sans bibliothèque externe.

- Réglages dans `worker/wrangler.jsonc` : `ACCESS_TEAM_DOMAIN` (ex. `mon-equipe.cloudflareaccess.com`) et `ACCESS_AUD` (Application Audience Tag). Ce ne sont pas des secrets. Vides : l'espace répond 503.
- Chaque modification est notée dans la table `journal_edition` avec l'e-mail de la personne, jamais affiché ; le journal est purgé après 12 mois.
- Tests : `cd worker && npm test`.
