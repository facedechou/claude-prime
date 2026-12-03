// Espace d'édition, protégé par Cloudflare Access : tout ce qui modifie des contenus est sous /edition/.
//   GET    /edition/                       page de modération
//   GET    /edition/edition.js             script de la page
//   GET    /edition/commentaires[?avant=]  20 derniers commentaires, tous outils
//   PATCH  /edition/commentaires/{id}      { "texte": "..." }
//   DELETE /edition/commentaires/{id}
// Chaque modification est notée dans journal_edition avec l'e-mail de la personne (jamais renvoyé).

import { verifierAcces } from "./access.js";
import { PAGE, SCRIPT } from "./edition-page.js";

const PAR_PAGE = 20;
const TEXTE_MAX = 1000;
const CURSEUR = /^(\d{1,15})_(\d{1,15})$/;
const ID = /^\/edition\/commentaires\/(\d{1,15})$/;

export async function edition(request, env) {
  const acces = await verifierAcces(request, env);
  if (acces.statut !== 200) {
    console.log(`Accès refusé à ${new URL(request.url).pathname} : ${acces.raison}`);
    return json({ erreur: acces.statut === 503 ? "Espace d'édition non configuré." : "Accès refusé." }, acces.statut);
  }

  const url = new URL(request.url);
  const origine = request.headers.get("Origin");
  // Pas d'appel depuis un autre site (le navigateur enverrait le cookie Access).
  if (origine && origine !== url.origin) return json({ erreur: "Origine non autorisée." }, 403);

  const chemin = url.pathname;
  if (request.method === "GET" && (chemin === "/edition" || chemin === "/edition/")) {
    return new Response(PAGE, { headers: enTetesPage("text/html; charset=utf-8") });
  }
  if (request.method === "GET" && chemin === "/edition/edition.js") {
    return new Response(SCRIPT, { headers: enTetesPage("text/javascript; charset=utf-8") });
  }
  if (request.method === "GET" && chemin === "/edition/commentaires") return lister(url, env);

  const route = chemin.match(ID);
  if (route) {
    const id = Number(route[1]);
    if (request.method === "PATCH") return modifier(request, env, id, acces.email);
    if (request.method === "DELETE") return supprimer(env, id, acces.email);
    return json({ erreur: "Méthode non autorisée." }, 405, { Allow: "PATCH, DELETE" });
  }
  return json({ erreur: "Adresse inconnue." }, 404);
}

async function lister(url, env) {
  const avant = url.searchParams.get("avant");
  let requete;
  if (avant === null) {
    requete = env.DB.prepare(
      "SELECT id, outil_id, texte, auteur, cree_le FROM commentaires ORDER BY cree_le DESC, id DESC LIMIT ?1"
    ).bind(PAR_PAGE + 1);
  } else {
    const c = avant.match(CURSEUR);
    if (!c) return json({ erreur: "Curseur de pagination invalide." }, 400);
    requete = env.DB.prepare(
      "SELECT id, outil_id, texte, auteur, cree_le FROM commentaires WHERE cree_le < ?1 OR (cree_le = ?1 AND id < ?2) ORDER BY cree_le DESC, id DESC LIMIT ?3"
    ).bind(Number(c[1]), Number(c[2]), PAR_PAGE + 1);
  }
  const { results } = await requete.all();
  const page = results.slice(0, PAR_PAGE);
  const dernier = page[page.length - 1];
  return json({
    commentaires: page.map((l) => ({ ...l, cree_le: new Date(l.cree_le).toISOString() })),
    suivant: results.length > PAR_PAGE ? `${dernier.cree_le}_${dernier.id}` : null,
  });
}

async function modifier(request, env, id, email) {
  let donnees;
  try {
    donnees = await request.json();
  } catch {
    return json({ erreur: "JSON invalide." }, 400);
  }
  const texte = typeof donnees?.texte === "string" ? donnees.texte.trim() : "";
  if (!texte) return json({ erreur: "Le commentaire est vide." }, 400);
  if (texte.length > TEXTE_MAX) return json({ erreur: `Le commentaire dépasse ${TEXTE_MAX} caractères.` }, 400);

  // Modification et journal dans la même transaction
  const [maj] = await env.DB.batch([
    env.DB.prepare("UPDATE commentaires SET texte = ?1 WHERE id = ?2").bind(texte, id),
    env.DB.prepare(
      "INSERT INTO journal_edition (commentaire_id, action, email, fait_le) SELECT ?1, 'modification', ?2, ?3 WHERE changes() > 0"
    ).bind(id, email, Date.now()),
  ]);
  if (!maj.meta.changes) return json({ erreur: "Commentaire introuvable." }, 404);
  return json({ id, texte });
}

async function supprimer(env, id, email) {
  const [sup] = await env.DB.batch([
    env.DB.prepare("DELETE FROM commentaires WHERE id = ?1").bind(id),
    env.DB.prepare(
      "INSERT INTO journal_edition (commentaire_id, action, email, fait_le) SELECT ?1, 'suppression', ?2, ?3 WHERE changes() > 0"
    ).bind(id, email, Date.now()),
  ]);
  if (!sup.meta.changes) return json({ erreur: "Commentaire introuvable." }, 404);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

function enTetesPage(type) {
  return {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
}

function json(donnees, statut = 200, enTetes = {}) {
  return new Response(JSON.stringify(donnees), {
    status: statut,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...enTetes },
  });
}
