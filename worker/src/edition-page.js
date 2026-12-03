// Page de modération servie sous /edition/ (même origine que l'API, donc protégée par Access).

export const PAGE = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex">
  <title>Modération des commentaires – Claude Prime</title>
  <style>
    :root { color-scheme: light dark; --lien: #9c3b1f; --bord: #d6d6d0; --focus: #1a56db; }
    @media (prefers-color-scheme: dark) { :root { --lien: #f2a283; --bord: #3d3d3d; --focus: #8ab4ff; } }
    body { margin: 0 auto; max-width: 48rem; padding: 1rem; font-family: system-ui, sans-serif; line-height: 1.5; }
    ol { padding: 0; list-style: none; }
    li { border: 1px solid var(--bord); border-radius: 8px; padding: 0.75rem; margin-bottom: 0.75rem; }
    label { display: block; font-weight: 600; }
    textarea { width: 100%; box-sizing: border-box; font: inherit; }
    button { font: inherit; padding: 0.3rem 0.9rem; margin: 0.4rem 0.4rem 0 0; cursor: pointer; }
    :focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
    a { color: var(--lien); }
  </style>
  <script src="/edition/edition.js" defer></script>
</head>
<body>
  <h1>Modération des commentaires</h1>
  <p>Modifiez ou supprimez les commentaires de la page des outils. Chaque action est enregistrée.</p>
  <p id="statut" role="status"></p>
  <ol id="liste"></ol>
  <button type="button" id="plus" hidden>Afficher des commentaires plus anciens</button>
</body>
</html>`;

export const SCRIPT = `(() => {
  const liste = document.getElementById("liste");
  const statut = document.getElementById("statut");
  const plus = document.getElementById("plus");
  const dateFr = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });
  let suivant = null;

  const appel = async (url, options) => {
    const rep = await fetch(url, { credentials: "same-origin", ...options });
    if (!rep.ok && rep.status !== 204) throw new Error((await rep.json().catch(() => ({}))).erreur || "Erreur " + rep.status);
    return rep.status === 204 ? null : rep.json();
  };

  const element = (c) => {
    const li = document.createElement("li");
    const meta = document.createElement("p");
    meta.textContent = c.auteur + ", le " + dateFr.format(new Date(c.cree_le)) + " (outil : " + c.outil_id + ", n° " + c.id + ")";
    const label = document.createElement("label");
    label.htmlFor = "texte-" + c.id;
    label.textContent = "Texte du commentaire n° " + c.id;
    const zone = document.createElement("textarea");
    zone.id = "texte-" + c.id;
    zone.rows = 3;
    zone.maxLength = 1000;
    zone.value = c.texte;
    const enregistrer = document.createElement("button");
    enregistrer.type = "button";
    enregistrer.textContent = "Enregistrer la modification du n° " + c.id;
    enregistrer.addEventListener("click", async () => {
      try {
        await appel("/edition/commentaires/" + c.id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texte: zone.value }) });
        statut.textContent = "Commentaire n° " + c.id + " modifié.";
      } catch (e) { statut.textContent = e.message; }
    });
    const supprimer = document.createElement("button");
    supprimer.type = "button";
    supprimer.textContent = "Supprimer le n° " + c.id;
    supprimer.addEventListener("click", async () => {
      if (!confirm("Supprimer définitivement le commentaire n° " + c.id + " ?")) return;
      try {
        await appel("/edition/commentaires/" + c.id, { method: "DELETE" });
        li.remove();
        statut.textContent = "Commentaire n° " + c.id + " supprimé.";
      } catch (e) { statut.textContent = e.message; }
    });
    li.append(meta, label, zone, enregistrer, supprimer);
    return li;
  };

  const charger = async () => {
    statut.textContent = "Chargement…";
    try {
      const d = await appel("/edition/commentaires" + (suivant ? "?avant=" + suivant : ""));
      liste.append(...d.commentaires.map(element));
      suivant = d.suivant;
      plus.hidden = !suivant;
      statut.textContent = liste.children.length ? "" : "Aucun commentaire.";
    } catch (e) { statut.textContent = e.message; }
  };
  plus.addEventListener("click", charger);
  charger();
})();`;
