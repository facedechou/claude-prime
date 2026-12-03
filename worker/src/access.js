// Vérification du jeton Cloudflare Access (Cf-Access-Jwt-Assertion), avec WebCrypto seulement.
// Contrôles : signature RS256 avec les clés publiques de l'équipe, aud, iss, exp et nbf.

const DUREE_CACHE_CLES = 60 * 60 * 1000; // les clés publiques changent rarement
const cacheCles = new Map(); // domaine -> { expire, cles: Map(kid -> CryptoKey) }

export async function verifierAcces(request, env) {
  const domaine = (env.ACCESS_TEAM_DOMAIN || "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const audience = (env.ACCESS_AUD || "").trim();
  if (!domaine || !audience) return { statut: 503, raison: "réglages Access vides" };

  const jeton = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!jeton) return { statut: 401, raison: "jeton absent" };

  try {
    const [h, p, s] = jeton.split(".");
    if (!h || !p || !s) throw new Error("jeton mal formé");
    const entete = JSON.parse(texteBase64Url(h));
    const charge = JSON.parse(texteBase64Url(p));
    if (entete.alg !== "RS256" || !entete.kid) throw new Error("algorithme ou kid invalide");

    const cle = await trouverCle(domaine, entete.kid);
    if (!cle) throw new Error("clé inconnue");
    const valide = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      cle,
      octetsBase64Url(s),
      new TextEncoder().encode(`${h}.${p}`)
    );
    if (!valide) throw new Error("signature invalide");

    const maintenant = Math.floor(Date.now() / 1000);
    const auds = Array.isArray(charge.aud) ? charge.aud : [charge.aud];
    if (!auds.includes(audience)) throw new Error("mauvaise audience");
    if (charge.iss !== `https://${domaine}`) throw new Error("mauvais émetteur");
    if (typeof charge.exp !== "number" || charge.exp <= maintenant) throw new Error("jeton périmé");
    if (typeof charge.nbf === "number" && charge.nbf > maintenant + 60) throw new Error("jeton pas encore valable");
    if (typeof charge.email !== "string" || !charge.email) throw new Error("e-mail absent");

    return { statut: 200, email: charge.email };
  } catch (e) {
    return { statut: 401, raison: e.message };
  }
}

async function trouverCle(domaine, kid) {
  let entree = cacheCles.get(domaine);
  if (!entree || entree.expire < Date.now() || !entree.cles.has(kid)) {
    // Clé inconnue : les clés ont peut-être tourné, on les recharge.
    entree = { expire: Date.now() + DUREE_CACHE_CLES, cles: await chargerCles(domaine) };
    cacheCles.set(domaine, entree);
  }
  return entree.cles.get(kid);
}

async function chargerCles(domaine) {
  const rep = await fetch(`https://${domaine}/cdn-cgi/access/certs`);
  if (!rep.ok) throw new Error(`clés publiques indisponibles (${rep.status})`);
  const { keys = [] } = await rep.json();
  const cles = new Map();
  for (const jwk of keys) {
    if (jwk.kty !== "RSA" || !jwk.kid) continue;
    cles.set(
      jwk.kid,
      await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"])
    );
  }
  return cles;
}

function octetsBase64Url(t) {
  const b = atob(t.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(t.length / 4) * 4, "="));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function texteBase64Url(t) {
  return new TextDecoder().decode(octetsBase64Url(t));
}

// Pour les tests uniquement
export function viderCacheCles() {
  cacheCles.clear();
}
