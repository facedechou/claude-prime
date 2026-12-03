// Tests de l'espace d'édition protégé par Cloudflare Access.
// Base D1 locale (wrangler) et fausse équipe Access dont on génère les clés.
// Lancer : npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { getPlatformProxy } from "wrangler";
import worker from "../src/index.js";
import { viderCacheCles } from "../src/access.js";

const EQUIPE = "equipe-test.cloudflareaccess.com";
const AUD = "aud-test-0123456789";
const EMAIL = "moderatrice@example.org";
const SITE = "https://claude-prime-2kr.pages.dev";
const BASE = "https://claude-prime-commentaires.example.workers.dev";

let proxy, env, cle, clePirate, idCommentaire;
const fetchOriginal = globalThis.fetch;

const b64url = (octets) => Buffer.from(octets).toString("base64url");
async function signer(charge, { cle: k = cle, kid = "cle-1", alg = "RS256" } = {}) {
  const h = b64url(JSON.stringify({ alg, kid, typ: "JWT" }));
  const p = b64url(JSON.stringify(charge));
  const s = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k.privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(s))}`;
}
const maintenant = () => Math.floor(Date.now() / 1000);
const chargeValide = (modif = {}) => ({
  aud: [AUD], email: EMAIL, iss: `https://${EQUIPE}`, iat: maintenant(), nbf: maintenant(), exp: maintenant() + 3600, type: "app", ...modif,
});
const appel = (chemin, { jeton, methode = "GET", corps, origine, e = env } = {}) => {
  const headers = {};
  if (jeton) headers["Cf-Access-Jwt-Assertion"] = jeton;
  if (corps !== undefined) headers["Content-Type"] = "application/json";
  if (origine) headers["Origin"] = origine;
  return worker.fetch(new Request(BASE + chemin, { method: methode, headers, body: corps === undefined ? undefined : JSON.stringify(corps) }), e);
};
const journal = async () => (await env.DB.prepare("SELECT commentaire_id, action, email FROM journal_edition ORDER BY id").all()).results;

before(async () => {
  proxy = await getPlatformProxy();
  const algo = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
  cle = await crypto.subtle.generateKey(algo, true, ["sign", "verify"]);
  clePirate = await crypto.subtle.generateKey(algo, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", cle.publicKey)), kid: "cle-1", alg: "RS256", use: "sig" };
  // Seule l'adresse des clés de l'équipe est simulée ; le reste passe au vrai fetch.
  globalThis.fetch = async (url, ...reste) =>
    String(url) === `https://${EQUIPE}/cdn-cgi/access/certs` ? Response.json({ keys: [jwk] }) : fetchOriginal(url, ...reste);
  env = { ...proxy.env, ACCESS_TEAM_DOMAIN: EQUIPE, ACCESS_AUD: AUD };

  await env.DB.batch([env.DB.prepare("DELETE FROM commentaires"), env.DB.prepare("DELETE FROM journal_edition")]);
  const rep = await worker.fetch(
    new Request(`${BASE}/api/outils/claude-code/commentaires`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, body: JSON.stringify({ texte: "Texte d'origine", auteur: "Isa" }),
    }), env);
  assert.equal(rep.status, 201);
  idCommentaire = (await rep.json()).id;
});

after(async () => {
  globalThis.fetch = fetchOriginal;
  await proxy?.dispose();
});

test("réglages vides : 503", async () => {
  for (const vide of [{ ACCESS_AUD: "" }, { ACCESS_TEAM_DOMAIN: "" }]) {
    const rep = await appel("/edition/commentaires", { jeton: await signer(chargeValide()), e: { ...env, ...vide } });
    assert.equal(rep.status, 503);
  }
});

test("sans jeton : 401", async () => {
  assert.equal((await appel("/edition/")).status, 401);
  assert.equal((await appel(`/edition/commentaires/${idCommentaire}`, { methode: "DELETE" })).status, 401);
});

test("faux jeton : 401", async () => {
  for (const faux of ["n-importe-quoi", "a.b.c", "eyJhbGciOiJub25lIn0.eyJ9.xx"]) {
    assert.equal((await appel("/edition/commentaires", { jeton: faux })).status, 401, faux);
  }
});

test("signature d'une autre clé (même kid) : 401", async () => {
  assert.equal((await appel("/edition/commentaires", { jeton: await signer(chargeValide(), { cle: clePirate }) })).status, 401);
});

test("clé inconnue (kid) : 401", async () => {
  viderCacheCles();
  assert.equal((await appel("/edition/commentaires", { jeton: await signer(chargeValide(), { kid: "inconnue" }) })).status, 401);
});

test("algorithme autre que RS256 : 401", async () => {
  assert.equal((await appel("/edition/commentaires", { jeton: await signer(chargeValide(), { alg: "HS256" }) })).status, 401);
});

test("mauvaise audience : 401", async () => {
  assert.equal((await appel("/edition/commentaires", { jeton: await signer(chargeValide({ aud: ["autre-application"] })) })).status, 401);
});

test("mauvais émetteur : 401", async () => {
  assert.equal((await appel("/edition/commentaires", { jeton: await signer(chargeValide({ iss: "https://pirate.cloudflareaccess.com" })) })).status, 401);
});

test("jeton périmé : 401", async () => {
  assert.equal((await appel("/edition/commentaires", { jeton: await signer(chargeValide({ exp: maintenant() - 10 })) })).status, 401);
});

test("jeton pas encore valable (nbf) : 401", async () => {
  assert.equal((await appel("/edition/commentaires", { jeton: await signer(chargeValide({ nbf: maintenant() + 3600 })) })).status, 401);
});

test("refus : aucune modification en base", async () => {
  const jeton = await signer(chargeValide({ exp: maintenant() - 10 }));
  await appel(`/edition/commentaires/${idCommentaire}`, { jeton, methode: "PATCH", corps: { texte: "piraté" } });
  const ligne = await env.DB.prepare("SELECT texte FROM commentaires WHERE id = ?1").bind(idCommentaire).first();
  assert.equal(ligne.texte, "Texte d'origine");
  assert.deepEqual(await journal(), []);
});

test("bon jeton : page, liste, modification, suppression, journal", async () => {
  const jeton = await signer(chargeValide());

  const page = await appel("/edition/", { jeton });
  assert.equal(page.status, 200);
  assert.match(page.headers.get("Content-Type"), /text\/html/);
  assert.match(page.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);

  const liste = await appel("/edition/commentaires", { jeton });
  assert.equal(liste.status, 200);
  const corpsListe = await liste.text();
  assert.ok(corpsListe.includes("Texte d'origine"));

  const modif = await appel(`/edition/commentaires/${idCommentaire}`, { jeton, methode: "PATCH", corps: { texte: "  Texte corrigé  " } });
  assert.equal(modif.status, 200);
  const corpsModif = await modif.text();
  const ligne = await env.DB.prepare("SELECT texte FROM commentaires WHERE id = ?1").bind(idCommentaire).first();
  assert.equal(ligne.texte, "Texte corrigé");

  const sup = await appel(`/edition/commentaires/${idCommentaire}`, { jeton, methode: "DELETE" });
  assert.equal(sup.status, 204);
  assert.equal(await env.DB.prepare("SELECT id FROM commentaires WHERE id = ?1").bind(idCommentaire).first(), null);

  assert.deepEqual(await journal(), [
    { commentaire_id: idCommentaire, action: "modification", email: EMAIL },
    { commentaire_id: idCommentaire, action: "suppression", email: EMAIL },
  ]);
  // L'e-mail est noté mais jamais renvoyé
  for (const corps of [corpsListe, corpsModif, await page.text()]) assert.ok(!corps.includes(EMAIL));

  // Commentaire déjà supprimé : 404, rien de plus dans le journal
  const encore = await appel(`/edition/commentaires/${idCommentaire}`, { jeton, methode: "DELETE" });
  assert.equal(encore.status, 404);
  assert.equal((await journal()).length, 2);
});

test("bon jeton mais appel depuis un autre site : 403", async () => {
  const rep = await appel("/edition/commentaires", { jeton: await signer(chargeValide()), origine: "https://pirate.example" });
  assert.equal(rep.status, 403);
});

test("pas de CORS sur /edition/", async () => {
  const rep = await appel("/edition/commentaires", { methode: "OPTIONS", origine: SITE });
  assert.equal(rep.headers.get("Access-Control-Allow-Origin"), null);
});

test("les routes publiques restent ouvertes sans jeton", async () => {
  assert.equal((await appel("/api/outils/claude-code/commentaires")).status, 200);
  assert.equal((await appel("/api/commentaires/compteurs")).status, 200);
});

test("purge : journal de plus de 12 mois supprimé", async () => {
  const vieux = Date.now() - 400 * 86400000;
  await env.DB.prepare("INSERT INTO journal_edition (commentaire_id, action, email, fait_le) VALUES (?1, 'suppression', ?2, ?3)").bind(999, EMAIL, vieux).run();
  const attentes = [];
  await worker.scheduled({ scheduledTime: Date.now(), cron: "17 3 * * *" }, env, { waitUntil: (p) => attentes.push(p) });
  await Promise.all(attentes);
  assert.equal((await journal()).filter((l) => l.commentaire_id === 999).length, 0);
  assert.equal((await journal()).length, 2);
});
