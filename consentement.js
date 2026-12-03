// Panneau « Paramétrer vos choix » : consentement aux services tiers, sans outil externe.
// Rien de ce qui demande un accord ne se charge avant un « oui » pour son usage.
//
// Brancher un service :
//   Script (statistiques) : <script type="text/plain" data-usage="statistiques" data-src="https://…"></script>
//   Vidéo ou carte        : <div class="media-consentement" data-usage="videos" data-src="https://…"
//                                data-titre="Titre de la vidéo" data-fournisseur="YouTube"
//                                data-bouton="Afficher la vidéo"></div>
(() => {
  const VERSION = "2026-12-03";
  const CLE = "consentement-claude-prime";
  const DUREE_MOIS = 6;
  const USAGES = [
    {
      id: "statistiques",
      nom: "Statistiques de visite",
      detail: "Compter les visites pour améliorer le site. Aucun outil n'est installé pour le moment.",
    },
    {
      id: "videos",
      nom: "Vidéos et cartes",
      detail: "Afficher les vidéos YouTube et les cartes. Ces services peuvent déposer leurs propres traceurs.",
    },
  ];

  // --- Mémorisation du choix ---
  const lire = () => {
    try {
      const c = JSON.parse(localStorage.getItem(CLE));
      if (c && c.version === VERSION && Date.parse(c.expire) > Date.now() && c.choix) return c;
    } catch {}
    return null;
  };
  const enregistrer = (choix) => {
    const date = new Date();
    const expire = new Date(date);
    expire.setMonth(expire.getMonth() + DUREE_MOIS);
    const c = { version: VERSION, date: date.toISOString(), expire: expire.toISOString(), choix };
    try { localStorage.setItem(CLE, JSON.stringify(c)); } catch {}
    return c;
  };

  // --- Activation des services acceptés ---
  const charges = new Set();
  const activer = (choix) => {
    for (const s of document.querySelectorAll('script[type="text/plain"][data-usage]')) {
      if (!choix[s.dataset.usage] || charges.has(s)) continue;
      charges.add(s);
      const vrai = document.createElement("script");
      vrai.src = s.dataset.src;
      vrai.async = true;
      s.after(vrai);
    }
    for (const m of document.querySelectorAll(".media-consentement")) {
      if (choix[m.dataset.usage]) afficherMedia(m);
      else preparerMedia(m);
    }
  };

  const afficherMedia = (m) => {
    if (m.dataset.affiche) return;
    m.dataset.affiche = "1";
    const cadre = document.createElement("iframe");
    cadre.src = m.dataset.src;
    cadre.title = m.dataset.titre || "Contenu intégré";
    cadre.loading = "lazy";
    cadre.allowFullscreen = true;
    m.replaceChildren(cadre);
  };

  const preparerMedia = (m) => {
    if (m.dataset.affiche || m.dataset.prepare) return;
    m.dataset.prepare = "1";
    const texte = document.createElement("p");
    texte.textContent = `« ${m.dataset.titre || "Contenu intégré"} » est hébergé par ${m.dataset.fournisseur || "un service externe"}, qui peut déposer des traceurs.`;
    const bouton = document.createElement("button");
    bouton.type = "button";
    bouton.className = "bouton-consentement";
    bouton.textContent = m.dataset.bouton || "Afficher la vidéo";
    // Un clic vaut accord pour ce seul contenu.
    bouton.addEventListener("click", () => afficherMedia(m));
    m.replaceChildren(texte, bouton);
  };

  // --- Panneau ---
  let panneau;
  const construire = () => {
    panneau = document.createElement("dialog");
    panneau.className = "consentement";
    panneau.setAttribute("aria-labelledby", "consentement-titre");
    panneau.innerHTML = `
      <div class="consentement-ecran" data-ecran="accueil">
        <p class="consentement-emoji" aria-hidden="true">🍪</p>
        <h2 id="consentement-titre" tabindex="-1">Paramétrer vos choix</h2>
        <p>Ici, personne ne grignote vos données sans demander. Certains services ne s'allument qu'avec votre accord. <a href="cookies.html">En savoir plus sur les cookies</a></p>
        <div class="consentement-boutons">
          <button type="button" class="bouton-consentement" data-action="refuser">Tout refuser</button>
          <button type="button" class="bouton-consentement" data-action="personnaliser">Personnaliser</button>
          <button type="button" class="bouton-consentement" data-action="accepter">Tout accepter</button>
        </div>
      </div>
      <form class="consentement-ecran" data-ecran="personnaliser" hidden>
        <h2 tabindex="-1">Personnaliser</h2>
        <ul class="consentement-usages"></ul>
        <div class="consentement-boutons">
          <button type="submit" class="bouton-consentement">Enregistrer mes choix</button>
        </div>
      </form>`;

    const liste = panneau.querySelector(".consentement-usages");
    for (const u of USAGES) {
      const li = document.createElement("li");
      li.className = "interrupteur";
      li.innerHTML = `
        <div class="interrupteur-texte">
          <label for="usage-${u.id}"></label>
          <p id="usage-${u.id}-detail" class="consentement-detail"></p>
        </div>
        <input type="checkbox" role="switch" id="usage-${u.id}" name="${u.id}" aria-describedby="usage-${u.id}-detail">
        <span class="interrupteur-etat" aria-hidden="true">Non</span>`;
      li.querySelector("label").textContent = u.nom;
      li.querySelector(".consentement-detail").textContent = u.detail;
      const caseACocher = li.querySelector("input");
      caseACocher.addEventListener("change", () => {
        li.querySelector(".interrupteur-etat").textContent = caseACocher.checked ? "Oui" : "Non";
      });
      liste.append(li);
    }

    panneau.addEventListener("click", (e) => {
      const action = e.target.closest("[data-action]")?.dataset.action;
      if (action === "refuser") decider(tous(false));
      if (action === "accepter") decider(tous(true));
      if (action === "personnaliser") ecran("personnaliser");
    });
    panneau.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      decider(Object.fromEntries(USAGES.map((u) => [u.id, panneau.querySelector(`[name="${u.id}"]`).checked])));
    });
    // Échap = tout refuser
    panneau.addEventListener("cancel", (e) => {
      e.preventDefault();
      decider(tous(false));
    });
    document.body.append(panneau);
  };

  const tous = (valeur) => Object.fromEntries(USAGES.map((u) => [u.id, valeur]));

  const ecran = (nom) => {
    for (const e of panneau.querySelectorAll(".consentement-ecran")) e.hidden = e.dataset.ecran !== nom;
    panneau.querySelector(`[data-ecran="${nom}"] h2`).focus();
  };

  const ouvrir = () => {
    if (!panneau) construire();
    const actuel = lire();
    for (const u of USAGES) {
      const c = panneau.querySelector(`[name="${u.id}"]`);
      c.checked = !!actuel?.choix[u.id];
      c.dispatchEvent(new Event("change"));
    }
    panneau.showModal();
    ecran("accueil");
  };

  const decider = (choix) => {
    const avant = lire()?.choix || {};
    enregistrer(choix);
    panneau.close();
    // Un service déjà chargé ne peut pas être éteint sans recharger la page.
    if (USAGES.some((u) => avant[u.id] && !choix[u.id])) location.reload();
    else activer(choix);
  };

  // --- Démarrage ---
  for (const b of document.querySelectorAll("[data-ouvrir-consentement]")) {
    (b.closest("li") || b).hidden = false;
    b.addEventListener("click", ouvrir);
  }
  const choix = lire();
  if (choix) activer(choix.choix);
  else {
    activer(tous(false));
    ouvrir();
  }
})();
