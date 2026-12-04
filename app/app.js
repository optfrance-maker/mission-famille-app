// Mission Famille — version web (iPhone et autres) pour les adultes de la famille.
// Même serveur que l'appli Android : uniquement les fonctions contrôlées famille_*.
"use strict";
const SUPA = "https://xdhluxjayvlyiywqfxke.supabase.co";
const CLE = "sb_publishable_Fb0VoVR8JbRKnnhWhZXtWg_7wSPhJ8z"; // clé publique, pas un secret
const BASE = location.origin + location.pathname.replace(/app\/[^/]*$/, "");
const LIEN_INVIT = (j) => BASE + "?t=" + j;

const ROLES = { proprietaire: "Propriétaire", coadmin: "Co-admin", parent: "Parent", proche: "Proche", enfant: "Enfant" };

// ---------- Stockage (sur ce téléphone uniquement) ----------
let S = {};
try { S = JSON.parse(localStorage.getItem("mf") || "{}"); } catch (e) { S = {}; }
const sauver = () => { try { localStorage.setItem("mf", JSON.stringify(S)); } catch (e) {} };
const effacer = () => { S = {}; try { localStorage.removeItem("mf"); } catch (e) {} };
const connecte = () => !!(S.email && S.familleId);
const estAdmin = () => S.role === "proprietaire" || S.role === "coadmin";

// ---------- Outils ----------
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (sel) => document.querySelector(sel);
const jetonDe = (texte) => ((texte || "").match(/[0-9a-fA-F]{48}/) || [""])[0].toLowerCase() || null;
const estIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const estInstallee = () => window.navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const ms = (iso) => (iso ? Date.parse(iso) : 0);
function ilYa(t) {
  if (!t) return "";
  const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  if (m < 1440) return `il y a ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
  return `il y a ${Math.floor(m / 1440)} j`;
}
const heure = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
function distance(a, b, c, d) {
  const r = 6371000, x = (c - a) * Math.PI / 180, y = (d - b) * Math.PI / 180;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a * Math.PI / 180) * Math.cos(c * Math.PI / 180) * Math.sin(y / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
const zoneDe = (p, enfantId, zones) => zones.filter((z) => z.statut === "active" && (!z.enfant_id || z.enfant_id === enfantId))
  .find((z) => distance(p.lat, p.lng, z.lat, z.lng) <= z.rayon_m);
const herosImg = (avatar) => (avatar || "").replace("heros:", "") === "comete" ? "heros_comete.svg" : "heros_eclair.svg";

// ---------- Serveur ----------
class ErreurApi extends Error { constructor(code, msg) { super(msg); this.code = code; } }
async function envoyer(url, corps, entetes = {}) {
  let r;
  try { r = await fetch(url, { method: "POST", headers: { apikey: CLE, "Content-Type": "application/json", ...entetes }, body: JSON.stringify(corps) }); }
  catch (e) { throw new ErreurApi(0, "reseau"); }
  const texte = await r.text();
  if (!r.ok) {
    let m = texte; try { const o = JSON.parse(texte); m = o.message || o.erreur || o.error_description || texte; } catch (e) {}
    throw new ErreurApi(r.status, m);
  }
  return texte ? JSON.parse(texte) : null;
}
function garderSession(o) {
  S.access = o.access_token; S.refresh = o.refresh_token;
  S.expire = o.expires_at ? o.expires_at * 1000 : Date.now() + (o.expires_in || 3600) * 1000; sauver();
}
let enCours = null;
async function jeton() {
  if (S.access && S.expire - 60000 > Date.now()) return S.access;
  if (enCours) return enCours;
  enCours = (async () => {
    try {
      if (S.refresh) {
        try { garderSession(await envoyer(`${SUPA}/auth/v1/token?grant_type=refresh_token`, { refresh_token: S.refresh })); return S.access; } catch (e) {}
      }
      if (!S.email || !S.mdp) throw new ErreurApi(401, "non_connecte");
      garderSession(await envoyer(`${SUPA}/auth/v1/token?grant_type=password`, { email: S.email, password: S.mdp }));
      return S.access;
    } finally { enCours = null; }
  })();
  return enCours;
}
const rpc = async (nom, params = {}) => envoyer(`${SUPA}/rest/v1/rpc/${nom}`, params, { Authorization: "Bearer " + (await jeton()) });
async function compte(fonction, corps, prenom) {
  const o = await envoyer(`${SUPA}/functions/v1/${fonction}`, corps);
  Object.assign(S, { email: o.email, mdp: o.mot_de_passe, membreId: o.membre_id, familleId: o.famille_id, familleNom: o.famille_nom, prenom });
  garderSession(o);
}
async function majRole() {
  const tab = await rpc("famille_mes_familles");
  const moi = (tab || []).find((x) => x.membre_id === S.membreId) || (tab || []).find((x) => x.famille_id === S.familleId);
  if (moi) { S.role = moi.role; S.statut = moi.statut; S.membreId = moi.membre_id; S.familleNom = moi.nom; sauver(); }
  return moi;
}
function message(e) {
  const m = (e && e.message) || "";
  if (m.includes("invitation_invalide")) return "Ce lien n'est plus valable. Demande un nouveau lien.";
  if (m.includes("limite_telephone")) return "Ce téléphone a déjà 3 familles. Supprimes-en une pour en créer une nouvelle.";
  if (e && e.code === 429) return "Trop de créations depuis cette connexion. Réessaie demain.";
  if (m.includes("reserve_au_proprietaire")) return "Seul le propriétaire peut faire ça.";
  if (m.includes("code_invalide")) return "Le code doit faire 4 à 8 chiffres.";
  if (m.includes("trop_d_appels")) return "Trop d'appels cette heure-ci. Réessaie plus tard.";
  if (m.includes("trop_d_invitations")) return "Trop d'invitations aujourd'hui. Réessaie demain.";
  if (m.includes("deja_utilisee")) return "Cette personne a déjà utilisé son lien.";
  if (m.includes("trop_d_abonnements")) return "Trop de téléphones abonnés aux alertes. Désactive-les sur un ancien téléphone.";
  if (e && e.code === 0) return "Pas de connexion internet.";
  return "Oups, le serveur a refusé. Réessaie.";
}

// ---------- Navigation ----------
const V = { avertiIos: (() => { try { return localStorage.getItem("mf_averti_ios") === "1"; } catch (e) { return false; } })(), ecran: "choix", onglet: "carte", sous: null, etat: null, erreur: null, jeton: null, timer: null, carte: null };
function aller(ecran) { V.ecran = ecran; V.erreur = null; rendre(); }
function rendre() {
  clearInterval(V.timer); V.timer = null;
  if (V.carte) { V.carte.remove(); V.carte = null; }
  const f = ECRANS[V.ecran] || ECRANS.choix;
  f();
  bandeauInstallation();
  window.scrollTo(0, 0);
}
function dialogue(html, actions) {
  const d = $("#dialogue");
  d.innerHTML = `<div class="fond"><div class="boite">${html}<div class="actions">${actions.map((a, i) => `<button data-i="${i}" class="${a.danger ? "danger" : ""}">${esc(a.texte)}</button>`).join("")}</div></div></div>`;
  d.querySelectorAll(".actions button").forEach((b) => b.onclick = () => { const a = actions[+b.dataset.i]; d.innerHTML = ""; a.action && a.action(); });
}
function copier(texte) {
  if (navigator.clipboard) navigator.clipboard.writeText(texte).then(() => toast("Copié ✔"), () => dialogue(`<p>Copie ce texte :</p><textarea rows="4">${esc(texte)}</textarea>`, [{ texte: "Fermer" }]));
  else dialogue(`<p>Copie ce texte :</p><textarea rows="4">${esc(texte)}</textarea>`, [{ texte: "Fermer" }]);
}
function toast(t) {
  const el = document.createElement("div");
  el.textContent = t; el.style.cssText = "position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 14px);transform:translateX(-50%);background:#1B1B3A;color:#FFD23F;padding:10px 18px;border-radius:14px;z-index:3000;font-weight:700";
  document.body.appendChild(el); setTimeout(() => el.remove(), 1800);
}

// ---------- Bandeau « installe l'appli » (iPhone, dans Safari) ----------
// Safari 26 (iOS 26) : le bouton Partager est rangé dans le menu « ⋯ » en bas à droite.
// Attention : Safari 26 annonce « iPhone OS 18_6 » ; seul « Version/26 » est fiable.
const versionSafari = () => +((navigator.userAgent.match(/Version\/(\d+)/) || [])[1] || 0);
const safariNouveau = () => versionSafari() >= 26;
const etapesInstallation = () => safariNouveau()
  ? `<div class="t">📲 INSTALLE L'APPLI (3 APPUIS)</div>
    <div>1. Touche <span class="k">⋯</span> en bas à droite</div>
    <div>2. Puis <b>Partager</b> <span class="k">⬆</span></div>
    <div>3. Puis <b>« Sur l'écran d'accueil »</b> ➕ (fais défiler si besoin)</div>`
  : `<div class="t">📲 INSTALLE L'APPLI (2 APPUIS)</div>
    <div>1. Touche <b>Partager</b> <span class="k">⬆</span> en bas de l'écran</div>
    <div>2. Puis <b>« Sur l'écran d'accueil »</b> ➕</div>`;
function bandeauInstallation() {
  const b = $("#installation");
  let ferme = false; try { ferme = localStorage.getItem("mf_install_ferme") === "1"; } catch (e) {}
  if (!estIOS() || estInstallee() || V.masquerInstall || (ferme && V.ecran === "parent")) { b.innerHTML = ""; return; }
  b.innerHTML = `<div class="installation${safariNouveau() ? " droite" : ""}" id="bandeau-installation">
    <button class="fermer" aria-label="Fermer">✕</button>
    ${etapesInstallation()}
    <div class="petit" style="margin-top:6px;opacity:.85">Ensuite, ouvre Mission Famille depuis l'icône.</div></div>`;
  b.querySelector(".fermer").onclick = () => { V.masquerInstall = true; try { localStorage.setItem("mf_install_ferme", "1"); } catch (e) {} b.innerHTML = ""; };
}

// Sur iPhone, Safari et l'icône de l'écran d'accueil ne partagent pas leurs données :
// on rejoint la famille DEPUIS l'icône, sinon il faudrait se reconnecter ensuite.
const doitInstaller = () => estIOS() && !estInstallee() && !V.forcerSafari;
const blocInstaller = (suite = "ton invitation y sera.") => `<div class="carte" style="background:var(--jaune)"><div class="gras">📲 D'abord, installe l'appli</div>
  <div class="petit">Suis le bandeau en bas (${safariNouveau() ? 3 : 2} appuis), puis ouvre <b>Mission Famille</b> depuis l'icône de ton écran d'accueil : ${suite}</div></div>
  <button class="lien" id="safari">Continuer dans Safari quand même</button>`;

// ---------- Écrans d'accueil ----------
const ECRANS = {};
ECRANS.choix = () => {
  $("#app").innerHTML = `<div class="ecran points-violet">
    <div class="titre" style="font-size:52px">MISSION<br>FAMILLE</div>
    <div class="carte centre gras">Bienvenue ! Que veux-tu faire ?</div>
    <button class="bouton" id="b-invit">🎟️ J'AI UNE INVITATION<span class="sous">(lien reçu d'un parent)</span></button>
    <button class="bouton blanc" id="b-creer">👑 CRÉER MA FAMILLE<span class="sous">(je suis le parent qui organise)</span></button>
    <button class="lien" id="b-secours">🆘 J'ai un code de secours</button>
  </div>`;
  $("#b-invit").onclick = () => aller("coller");
  $("#b-creer").onclick = () => aller("creation");
  $("#b-secours").onclick = () => aller("secoursEntree");
};
ECRANS.coller = () => {
  $("#app").innerHTML = `<div class="ecran points-violet">
    <button class="lien" id="retour" style="margin:0">‹ Retour</button>
    <div class="titre">TON INVITATION</div>
    <div class="carte"><label for="lien">Colle ici le lien reçu</label><textarea id="lien" rows="3" placeholder="https://…?t=…"></textarea></div>
    ${V.erreur ? `<div class="erreur">${esc(V.erreur)}</div>` : ""}
    <button class="bouton" id="ok">CONTINUER ➜</button></div>`;
  $("#retour").onclick = () => aller("choix");
  $("#ok").onclick = () => { const j = jetonDe($("#lien").value); if (!j) { V.erreur = "Lien non reconnu."; rendre(); return; } V.jeton = j; aller("invitation"); };
};
ECRANS.invitation = () => {
  $("#app").innerHTML = `<div class="ecran points-violet">
    <div class="titre" style="font-size:44px">BIENVENUE !</div>
    <div class="carte centre gras">Ta famille t'invite dans « Mission Famille »</div>
    <div class="carte"><label for="prenom">Ton prénom</label><input id="prenom" type="text" maxlength="40" placeholder="Ex. : Maman" autocomplete="given-name"></div>
    ${V.erreur ? `<div class="erreur">${esc(V.erreur)}</div>` : ""}
    ${doitInstaller() ? blocInstaller() : '<button class="bouton" id="ok">✔ REJOINDRE LA FAMILLE</button>'}
    <p class="petit centre" style="color:#fff">L'appli ne lit ni tes messages, ni tes photos, ni tes appels.</p></div>`;
  if ($("#safari")) $("#safari").onclick = () => { V.forcerSafari = true; V.masquerInstall = true; rendre(); };
  const ok = $("#ok"); if (!ok) return;
  ok.onclick = async () => {
    const prenom = $("#prenom").value.trim(); if (!prenom) return;
    ok.disabled = true; ok.textContent = "⏳ UN INSTANT…";
    try {
      await compte("famille-inscription", { jeton: V.jeton, prenom }, prenom);
      V.jeton = null; history.replaceState(null, "", location.pathname);
      await majRole();
      aller(S.role === "enfant" ? "enfantIphone" : S.statut === "actif" ? "secours" : "attente");
    } catch (e) { V.erreur = message(e); if (String(e.message).includes("invitation_invalide")) V.jeton = null; rendre(); }
  };
};
ECRANS.creation = () => {
  $("#app").innerHTML = `<div class="ecran points-violet">
    <button class="lien" id="retour" style="margin:0">‹ Retour</button>
    <div class="titre">CRÉER<br>MA FAMILLE</div>
    <div class="carte"><label for="nom">Nom de la famille</label><input id="nom" type="text" maxlength="60" placeholder="Ex. : Famille Martin">
      <label for="prenom">Ton prénom</label><input id="prenom" type="text" maxlength="40" placeholder="Ex. : Maman">
      <p class="petit" style="margin-top:8px">Tu deviens propriétaire : tu invites les enfants et les adultes ensuite.</p></div>
    <label class="case"><input type="checkbox" id="accord"> J'accepte la politique de confidentialité</label>
    <button class="lien" id="lire" style="color:var(--jaune)">Lire la politique</button>
    ${V.erreur ? `<div class="erreur">${esc(V.erreur)}</div>` : ""}
    ${doitInstaller() ? blocInstaller("tu pourras y créer ta famille.") : '<button class="bouton" id="ok">✔ CRÉER MA FAMILLE</button>'}</div>`;
  $("#retour").onclick = () => aller("choix");
  $("#lire").onclick = () => dialogue(`<h3>Confidentialité</h3><div class="petit" style="white-space:pre-wrap">${esc(POLITIQUE)}</div>`, [{ texte: "Fermer" }, { texte: "J'ai lu et j'accepte", action: () => { $("#accord").checked = true; } }]);
  if ($("#safari")) $("#safari").onclick = () => { V.forcerSafari = true; V.masquerInstall = true; rendre(); };
  const ok = $("#ok"); if (!ok) return;
  ok.onclick = async () => {
    const nom = $("#nom").value.trim(), prenom = $("#prenom").value.trim();
    if (!nom || !prenom) { V.erreur = "Remplis le nom de la famille et ton prénom."; rendre(); return; }
    if (!$("#accord").checked) { V.erreur = "Coche l'accord sur la confidentialité."; rendre(); return; }
    if (!S.appareil) { S.appareil = "web-" + crypto.getRandomValues(new Uint32Array(4)).join("-"); sauver(); }
    ok.disabled = true; ok.textContent = "⏳ UN INSTANT…";
    try {
      const app = S.appareil;
      await compte("famille-creation", { nom, prenom, accord: true, appareil: app }, prenom);
      S.appareil = app; await majRole(); aller("secours");
    } catch (e) { V.erreur = message(e); rendre(); }
  };
};
ECRANS.secoursEntree = () => {
  $("#app").innerHTML = `<div class="ecran points-violet">
    <button class="lien" id="retour" style="margin:0">‹ Retour</button>
    <div class="titre">CODE DE SECOURS</div>
    <div class="carte"><label for="code">Colle ton code de secours (commence par MF1:)</label><textarea id="code" rows="3"></textarea></div>
    ${V.erreur ? `<div class="erreur">${esc(V.erreur)}</div>` : ""}
    <button class="bouton" id="ok">🔓 RETROUVER MA FAMILLE</button></div>`;
  $("#retour").onclick = () => aller("choix");
  $("#ok").onclick = async () => {
    const m = ($("#code").value.match(/MF1:([A-Za-z0-9+/=]+)/) || [])[1];
    try {
      if (!m) throw new Error("code");
      const brut = atob(m); const i = brut.indexOf(":"); if (i <= 0) throw new Error("code");
      const appareil = S.appareil; effacer(); S.appareil = appareil;
      S.email = brut.slice(0, i); S.mdp = brut.slice(i + 1); sauver();
      const tab = await rpc("famille_mes_familles");
      const moi = (tab || [])[0]; if (!moi) throw new Error("code");
      Object.assign(S, { familleId: moi.famille_id, familleNom: moi.nom, membreId: moi.membre_id, role: moi.role, statut: moi.statut }); sauver();
      aller(S.role === "enfant" ? "enfantIphone" : S.statut === "actif" ? "parent" : "attente");
    } catch (e) { effacer(); V.erreur = "Code de secours non reconnu."; rendre(); }
  };
};
const codeSecours = () => "MF1:" + btoa(`${S.email}:${S.mdp}`);
ECRANS.secours = () => {
  $("#app").innerHTML = `<div class="ecran points-jaune centre">
    <div style="font-size:56px">🆘</div><div class="titre blanc" style="font-size:36px">TON CODE DE SECOURS</div>
    <div class="carte">Si tu perds ton téléphone, ce code est le seul moyen de retrouver ta famille. Range-le en lieu sûr (gestionnaire de mots de passe, note privée). Ne le donne à personne.</div>
    <button class="bouton" id="copier">📋 COPIER MON CODE</button>
    <button class="bouton blanc" id="suite" disabled>J'AI RANGÉ MON CODE ➜</button></div>`;
  $("#copier").onclick = () => { copier(codeSecours()); $("#suite").disabled = false; $("#copier").textContent = "✔ CODE COPIÉ"; };
  $("#suite").onclick = () => aller("parent");
};
ECRANS.attente = () => {
  $("#app").innerHTML = `<div class="ecran points-turq centre" style="display:flex;flex-direction:column;justify-content:center">
    <div class="titre blanc">${esc((S.prenom || "").toUpperCase())}</div>
    <div class="carte" style="background:var(--jaune)"><div class="gras" style="font-size:20px">⏳ En attente d'un parent…</div>
    <div id="msg">Un administrateur de la famille doit accepter ton entrée.</div></div></div>`;
  const verifier = async () => {
    try {
      const moi = await majRole();
      if (!moi) { $("#msg").textContent = "Ton entrée n'a pas été acceptée."; clearInterval(V.timer); return; }
      if (S.statut === "actif") aller(S.role === "enfant" ? "enfantIphone" : "parent");
    } catch (e) { $("#msg").textContent = message(e); }
  };
  verifier(); V.timer = setInterval(verifier, 10000);
};
ECRANS.enfantIphone = () => {
  $("#app").innerHTML = `<div class="ecran points-turq centre">
    <div class="titre blanc">${esc((S.prenom || "").toUpperCase())}</div>
    <div class="carte">Pour partager sa position, un enfant a besoin de l'appli <b>Android</b> pour l'instant. La version iPhone pour les enfants arrive plus tard.</div>
    <p class="petit">Demande à un parent de t'inviter depuis un téléphone Android.</p></div>`;
};

// ---------- Appli adulte ----------
ECRANS.parent = () => {
  const o = V.sous || V.onglet;
  const titres = { carte: ["QG FAMILLE (CARTE)", "var(--violet)"], journee: ["JOURNÉE", "var(--turq)"], lieux: ["BASES (LIEUX HABITUELS)", "var(--orange)"],
    famille: ["FAMILLE", "var(--violet)"], inviter: ["INVITER", "var(--violet)"], ajouter: ["AJOUTER UNE BASE (ADRESSE)", "var(--orange)"] };
  const [titre, couleur] = titres[o];
  $("#app").innerHTML = `<div class="entete" style="background:${couleur}">${V.sous ? '<button class="retour" id="retour" aria-label="Retour">‹</button>' : ""}<span>${titre}</span></div>
    <div class="zone-contenu" id="contenu"><div class="liste"><p class="centre">Chargement…</p></div></div>
    ${V.sous ? "" : `<nav class="nav">${[["carte", "🗺️", "Carte"], ["journee", "🕑", "Journée"], ["lieux", "🏰", "Lieux"], ["famille", "👨‍👩‍👦", "Famille"]]
      .map(([k, i, t]) => `<button data-o="${k}" class="${k === V.onglet ? "actif" : ""}"><span>${i}</span>${t}</button>`).join("")}</nav>`}`;
  if (V.sous) $("#retour").onclick = () => { V.sous = null; rendre(); };
  document.querySelectorAll(".nav button").forEach((b) => b.onclick = () => { V.onglet = b.dataset.o; rendre(); });
  const encore = () => V.ecran === "parent" && (V.sous || V.onglet) === o; // l'utilisateur n'a pas changé d'onglet entre-temps
  const charger = async () => {
    try {
      const etat = await rpc("famille_etat", { p_famille: S.familleId });
      V.etat = etat; S.role = etat.mon_role; sauver();
      if (encore()) ONGLETS[o]();
    } catch (e) {
      if (String(e.message).includes("interdit")) { effacer(); aller("choix"); return; }
      if (!encore()) return;
      if (V.etat) ONGLETS[o](); else $("#contenu").innerHTML = `<div class="liste"><div class="erreur">${esc(message(e))}</div></div>`;
    }
  };
  if (o === "inviter" || o === "ajouter") { ONGLETS[o](); return; }
  charger(); if (o === "carte") V.timer = setInterval(charger, 30000);
};

function nouvelleCarte(el) {
  const c = L.map(el, { zoomControl: false, attributionControl: true }).setView([46.6, 2.4], 5);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(c);
  return c;
}
function dessiner(c, enfants, zones, trajet) {
  c.eachLayer((l) => { if (!(l instanceof L.TileLayer)) c.removeLayer(l); });
  const pts = [];
  zones.filter((z) => z.statut === "active").forEach((z) => {
    L.circle([z.lat, z.lng], { radius: z.rayon_m, color: "#1B1B3A", weight: 3, fillColor: "#16C2B4", fillOpacity: .25 }).addTo(c).bindTooltip(esc(z.nom)); pts.push([z.lat, z.lng]);
  });
  if (trajet && trajet.length > 1) { L.polyline(trajet, { color: "#FF4F8B", weight: 6 }).addTo(c); pts.push(...trajet); }
  enfants.forEach((e) => {
    L.marker([e.lat, e.lng], { icon: L.divIcon({ className: "marqueur", html: `<img src="${herosImg(e.avatar)}" alt="">`, iconSize: [46, 46], iconAnchor: [23, 23] }) })
      .addTo(c).bindTooltip(esc(e.prenom)); pts.push([e.lat, e.lng]);
  });
  if (pts.length === 1) c.setView(pts[0], 16);
  else if (pts.length > 1) c.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
}

const ONGLETS = {};
ONGLETS.carte = () => {
  const e = V.etat, enfants = e.membres.filter((m) => m.role === "enfant" && m.statut === "actif");
  const attente = e.membres.filter((m) => m.statut === "en_attente").length;
  const admin = e.mon_role === "proprietaire" || e.mon_role === "coadmin";
  const alarmes = ["proprietaire", "coadmin", "parent"].includes(e.mon_role);
  const prenomDe = (id) => ((e.membres.find((m) => m.id === id) || {}).prenom) || "Un enfant";
  let cartes = "";
  (e.alertes_ouvertes || []).forEach((a) => {
    const qui = esc(prenomDe(a.enfant_id)), rep = a.je_vais_bien_at;
    cartes += `<div class="carte" style="background:${rep ? "var(--turqc)" : "#FFD6D6"}"><div class="gras">🚨 ${qui} a quitté ${a.zone_nom ? `« ${esc(a.zone_nom)} »` : "un lieu habituel"} à ${heure(ms(a.declenchee_at))}</div>
      <div class="petit">${rep ? `✅ ${qui} a répondu « Tout va bien » à ${heure(ms(rep))}` : `⏳ Pas encore de réponse de ${qui}`}</div>
      ${alarmes ? `<button class="lien sombre" data-clore="${a.id}">✔ J'ai vu (retirer l'alerte)</button>` : ""}</div>`;
  });
  if (alarmes && !pushActif() && pushPossible()) cartes += `<div class="carte cliquable" id="vers-alarmes" style="background:var(--jaune)">🔔 Recevoir les alertes sur ce téléphone ›</div>`;
  if (alarmes && estIOS() && pushActif() && !V.avertiIos) cartes += `<div class="carte" id="averti-ios" style="background:#FFE08A"><div class="gras">⚠️ iPhone en silencieux = alerte sans sonnerie</div>
    <div class="petit">C'est une limite d'Apple. La nuit, garde le son activé, ou qu'au moins un adulte reçoive les alarmes sur un téléphone Android (il sonne même en silencieux).</div>
    <button class="lien sombre" id="ok-ios">J'ai compris</button></div>`;
  if (admin && attente) cartes += `<div class="carte cliquable" id="vers-famille" style="background:var(--jaune)">🔔 ${attente} demande(s) pour rejoindre la famille ›</div>`;
  if (!enfants.length) cartes += `<div class="carte">Aucun enfant pour l'instant. Onglet Famille → Inviter.</div>`;
  enfants.forEach((m, i) => {
    const p = e.positions.find((x) => x.enfant_id === m.id); const t = p ? ms(p.enregistre_at) : 0;
    const vieux = p && Date.now() - t > 600000;
    const lieu = p ? ((zoneDe(p, m.id, e.zones) || {}).nom || "En mission (hors des lieux habituels)") : "";
    cartes += `<div class="carte ${vieux ? "vieux" : ""}" style="background:${i % 2 ? "var(--orangec)" : "var(--turqc)"}"><div class="ligne">
      <img src="${herosImg(m.avatar_url)}" alt=""><div class="grand"><div class="gras">${esc(m.prenom)}</div>
      <div class="petit">${p ? `${esc(lieu)} · ${ilYa(t)}` : "Pas encore de position"}</div>
      ${vieux ? '<div class="alerte-rouge">⚠️ Pas de nouvelles depuis plus de 10 min</div>' : ""}</div>
      ${p && p.batterie != null ? `<div class="gras">🔋 ${p.batterie} %</div>` : ""}</div>
      ${alarmes ? `<div id="appel-${m.id}">${blocAppel(m)}</div>` : ""}</div>`;
  });
  $("#contenu").innerHTML = `<div class="carte-map" id="map"></div><div class="liste">${cartes}</div>`;
  if ($("#vers-famille")) $("#vers-famille").onclick = () => { V.onglet = "famille"; rendre(); };
  if ($("#vers-alarmes")) $("#vers-alarmes").onclick = () => activerPush();
  if ($("#ok-ios")) $("#ok-ios").onclick = () => { V.avertiIos = true; try { localStorage.setItem("mf_averti_ios", "1"); } catch (e) {} $("#averti-ios").remove(); };
  document.querySelectorAll("[data-clore]").forEach((b) => b.onclick = async () => {
    try { await rpc("famille_clore_alerte", { p_alerte: b.dataset.clore }); } catch (er) { toast(message(er)); }
    V.etat = await rpc("famille_etat", { p_famille: S.familleId }).catch(() => V.etat); rendre();
  });
  brancherAppels(enfants);
  if (V.carte) V.carte.remove();
  V.carte = nouvelleCarte($("#map"));
  dessiner(V.carte, enfants.map((m) => { const p = e.positions.find((x) => x.enfant_id === m.id); return p && { lat: p.lat, lng: p.lng, avatar: m.avatar_url, prenom: m.prenom }; }).filter(Boolean), e.zones);
};
// ---------- 📇 Fiches par personne (invitations suivies) ----------
const ETATS_FICHE = { envoyee: "⏳ Lien envoyé", en_attente: "🙋 A rejoint : à accepter", actif: "✅ Dans la famille", retire: "Retiré", expiree: "⌛ Lien expiré", annulee: "✕ Annulée", rejoint: "A rejoint" };
async function afficherFiches() {
  let f = [];
  try { f = await rpc("famille_fiches", { p_famille: S.familleId }); } catch (e) { return; }
  const el = $("#fiches"); if (!el || !f.length) return;
  const utiles = f.filter((x) => x.etat !== "annulee");
  el.innerHTML = `<div class="gras" style="margin-top:14px">📇 Fiches d'invitation</div>` + utiles.map((x) => `<div class="carte ligne"><div class="grand">
    <div class="gras">${esc(x.prenom)} · ${ROLES[x.role] || ""}</div><div class="petit">${ETATS_FICHE[x.etat] || x.etat}${x.etat === "envoyee" ? ` · encore ${Math.max(1, Math.round((ms(x.expire_at) - Date.now()) / 3600000))} h` : ""}</div></div>
    ${x.etat === "envoyee" || x.etat === "expiree" ? `<button class="puce" data-renvoyer="${x.id}">↻ Renvoyer</button>` : ""}
    ${x.etat === "envoyee" ? `<button class="puce" data-annuler="${x.id}" aria-label="Annuler">✕</button>` : ""}</div>`).join("");
  el.querySelectorAll("[data-renvoyer]").forEach((b) => b.onclick = async () => {
    const x = f.find((y) => y.id === b.dataset.renvoyer);
    try { const j = await rpc("famille_renouveler_fiche", { p_invitation: x.id }); V.invit = { role: x.role, jeton: j, prenom: x.prenom }; V.sous = "inviter"; rendre(); }
    catch (er) { toast(message(er)); }
  });
  el.querySelectorAll("[data-annuler]").forEach((b) => b.onclick = () => dialogue(`<h3>Annuler cette invitation ?</h3><p>Le lien envoyé ne marchera plus.</p>`,
    [{ texte: "Non" }, { texte: "Annuler l'invitation", danger: true, action: async () => { try { await rpc("famille_annuler_fiche", { p_invitation: b.dataset.annuler }); } catch (er) { toast(message(er)); } afficherFiches(); } }]));
}

// ---------- 🦸 Appel des Héros ----------
function blocAppel(m) {
  const ap = ((V.etat && V.etat.appels) || []).find((a) => a.enfant_id === m.id);
  let etat = "";
  if (ap && ap.ouvert && !ap.recu_at) etat = `<div class="gras">📡 Appel des Héros envoyé…</div>`;
  else if (ap && ap.ouvert) etat = `<div class="gras" style="color:var(--rouge)">🔊 Ça sonne chez ${esc(m.prenom)} (depuis ${heure(ms(ap.recu_at))})</div>`;
  else if (ap && ap.je_vais_bien_at) etat = `<div class="gras">✅ ${esc(m.prenom)} va bien (${heure(ms(ap.je_vais_bien_at))})</div>`;
  const bouton = ap && ap.ouvert
    ? `<button class="bouton blanc" data-arreter="${ap.id}">⏹ ARRÊTER L'APPEL</button>`
    : `<button class="bouton rouge" data-appeler="${m.id}">🦸 APPEL DES HÉROS</button>`;
  return `<div style="margin-top:10px">${etat}${bouton}</div>`;
}
function brancherAppels(enfants, suivre = true) {
  document.querySelectorAll("[data-appeler]").forEach((b) => b.onclick = () => {
    const m = enfants.find((x) => x.id === b.dataset.appeler);
    dialogue(`<h3>🦸 Appel des Héros</h3><p>Faire sonner le téléphone de ${esc(m.prenom)} ? Il sonnera fort, même en silencieux, avec la lampe qui clignote, jusqu'à ce que ${esc(m.prenom)} appuie sur « Je vais bien » (15 min maximum). Sa position sera envoyée toutes les 10 secondes.</p>`,
      [{ texte: "Annuler" }, { texte: "Faire sonner", danger: true, action: async () => {
        try { await rpc("famille_appel_heros", { p_enfant: m.id }); } catch (er) { toast(message(er)); }
        suivreAppels(enfants);
      } }]);
  });
  document.querySelectorAll("[data-arreter]").forEach((b) => b.onclick = async () => {
    try { await rpc("famille_appel_arreter", { p_appel: b.dataset.arreter }); } catch (er) { toast(message(er)); }
    suivreAppels(enfants);
  });
  if (suivre && ((V.etat && V.etat.appels) || []).some((a) => a.ouvert)) suivreAppels(enfants);
}
/** Pendant un appel : état relu toutes les 3 s, seuls les blocs d'appel changent (la carte ne bouge pas). */
function suivreAppels(enfants) {
  clearTimeout(V.suiviAppels);
  const tour = async () => {
    if (V.ecran !== "parent" || V.onglet !== "carte" || V.sous) return;
    try { V.etat = await rpc("famille_etat", { p_famille: S.familleId }); } catch (e) { /* on réessaie */ }
    enfants.forEach((m) => { const el = document.getElementById("appel-" + m.id); if (el) el.innerHTML = blocAppel(m); });
    brancherAppels(enfants, false);
    if ((V.etat.appels || []).some((a) => a.ouvert)) V.suiviAppels = setTimeout(tour, 3000);
  };
  tour();
}
// ---------- Notifications (alertes de sortie, « Je vais bien ») ----------
const pushPossible = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const clePush = () => "mf_push_" + (S.familleId || "");
const pushActif = () => { try { return localStorage.getItem(clePush()) === "1" && Notification.permission === "granted"; } catch (e) { return false; } };
/** Déconnexion / suppression : ce téléphone ne reçoit plus les alertes de cette famille. */
async function desabonnerPush() {
  try {
    localStorage.removeItem(clePush());
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
    const abo = reg && await reg.pushManager.getSubscription();
    if (abo) await rpc("famille_desabonner_push_famille", { p_endpoint: abo.endpoint, p_famille: S.familleId });
  } catch (e) { /* hors ligne : l'abonnement sera ignoré une fois le membre retiré */ }
}
function base64VersOctets(b64) {
  const p = "=".repeat((4 - (b64.length % 4)) % 4), s = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function activerPush() {
  if (estIOS() && !estInstallee()) { dialogue(`<h3>🔔 Alertes sur iPhone</h3><p>Apple n'envoie les alertes qu'à l'appli installée sur l'écran d'accueil. Installe-la (bandeau en bas), puis ouvre-la depuis l'icône et réappuie ici.</p>`, [{ texte: "OK" }]); return; }
  if (!pushPossible()) { toast("Ce navigateur ne reçoit pas les alertes"); return; }
  try {
    const ok = await Notification.requestPermission();
    if (ok !== "granted") { toast("Alertes refusées dans les réglages"); return; }
    const reg = await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    const cle = await rpc("famille_cle_push_publique", {});
    let abo = await reg.pushManager.getSubscription();
    if (!abo) abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64VersOctets(cle) });
    const j = abo.toJSON();
    await rpc("famille_abonner_push", { p_famille: S.familleId, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    try { localStorage.setItem(clePush(), "1"); } catch (e) {}
    dialogue(`<h3>✅ Alertes activées</h3><p>Ce téléphone recevra les alertes de sortie de lieu et les réponses des enfants.</p>${estIOS() ? '<p class="petit">Sur iPhone, en mode silencieux, l\'alerte s\'affiche sans sonnerie forte (limite d\'Apple).</p>' : ""}`, [{ texte: "OK" }]);
    rendre();
  } catch (e) { toast("Impossible d'activer les alertes"); }
}

ONGLETS.journee = () => {
  const e = V.etat, enfants = e.membres.filter((m) => m.role === "enfant" && m.statut === "actif");
  if (!V.choixEnfant || !enfants.find((m) => m.id === V.choixEnfant)) V.choixEnfant = enfants[0] && enfants[0].id;
  V.jour = V.jour || 0;
  $("#contenu").innerHTML = `<div class="liste" style="padding-bottom:0">
    <div class="puces">${enfants.map((m) => `<button class="puce ${m.id === V.choixEnfant ? "choisie" : ""}" data-e="${m.id}">${esc(m.prenom)}</button>`).join("") || '<span class="petit">Aucun enfant pour l\'instant.</span>'}</div>
    <div class="puces">${["Aujourd'hui", "Hier", "Avant-hier"].map((t, i) => `<button class="puce ${i === V.jour ? "choisie" : ""}" data-j="${i}">${t}</button>`).join("")}</div></div>
    <div class="carte-map" id="map" style="min-height:260px"></div><div class="liste" id="lignes"><p class="centre">Chargement…</p></div>`;
  document.querySelectorAll("[data-e]").forEach((b) => b.onclick = () => { V.choixEnfant = b.dataset.e; ONGLETS.journee(); });
  document.querySelectorAll("[data-j]").forEach((b) => b.onclick = () => { V.jour = +b.dataset.j; ONGLETS.journee(); });
  if (V.carte) V.carte.remove();
  V.carte = nouvelleCarte($("#map"));
  if (!V.choixEnfant) { $("#lignes").innerHTML = ""; dessiner(V.carte, [], e.zones); return; }
  const d = new Date(Date.now() - V.jour * 86400000).toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
  const zoneLignes = $("#lignes"), carteJour = V.carte; // si on change d'onglet pendant le chargement, on ne touche plus à rien
  rpc("famille_historique", { p_enfant: V.choixEnfant, p_jour: d }).then((pts) => {
    if (!zoneLignes.isConnected || V.carte !== carteJour) return;
    pts = (pts || []).map((p) => ({ ...p, t: ms(p.at) }));
    const m = enfants.find((x) => x.id === V.choixEnfant);
    const dernier = pts[pts.length - 1];
    dessiner(V.carte, dernier ? [{ lat: dernier.lat, lng: dernier.lng, avatar: m.avatar_url, prenom: m.prenom }] : [], e.zones, pts.map((p) => [p.lat, p.lng]));
    if (!pts.length) { $("#lignes").innerHTML = '<p class="petit">Aucune position ce jour-là.</p>'; return; }
    const lignes = []; let avant, premier = true;
    pts.forEach((p) => {
      const z = zoneDe(p, V.choixEnfant, e.zones);
      if (premier) { lignes.push([p.t, z ? `📍 À ${z.nom}` : "🚶 En mission (hors des lieux habituels)"]); premier = false; }
      else if ((z && z.id) !== (avant && avant.id)) lignes.push([p.t, z ? `➡️ Arrivé à ${z.nom}` : `⬅️ Parti de ${avant.nom}`]);
      avant = z;
    });
    $("#lignes").innerHTML = lignes.map(([t, x]) => `<div class="carte ligne" style="padding:8px 12px;margin:8px 0"><b style="width:52px">${heure(t)}</b><span>${esc(x)}</span></div>`).join("");
  }).catch((er) => { if (zoneLignes.isConnected) zoneLignes.innerHTML = `<div class="erreur">${esc(message(er))}</div>`; });
};
ONGLETS.lieux = () => {
  const e = V.etat, admin = e.mon_role === "proprietaire" || e.mon_role === "coadmin";
  const prenom = (id) => ((e.membres.find((m) => m.id === id) || {}).prenom) || "tous les enfants";
  const propose = (z) => z.source === "apprise" && z.statut === "observation";
  const proposes = e.zones.filter(propose), connus = e.zones.filter((z) => !propose(z));
  $("#contenu").innerHTML = `<div class="liste">
    ${proposes.length ? '<div class="gras">💡 Lieux appris tout seuls (proposés)</div>' : ""}
    ${proposes.map((z) => `<div class="carte ${admin ? "cliquable" : ""}" ${admin ? `data-propose="${z.id}"` : ""} style="background:#FFE08A"><div class="gras">${esc(z.nom)}</div>
      <div class="petit">${esc(z.enfant_id ? prenom(z.enfant_id) : "Les enfants")} y passe du temps : ≈ ${Math.max(1, Math.round(z.apprise_heures || 0))} h sur ${z.apprise_jours || 0} jours (14 derniers jours)</div>
      ${admin ? '<div class="petit gras">Appuie pour le voir, le nommer et activer l\'alarme ›</div>' : ""}</div>`).join("")}
    ${connus.length ? "" : '<div class="carte">Aucun lieu pour l\'instant. Ajoute l\'école, le sport, la maison…</div>'}
    ${connus.map((z) => `<div class="carte ligne" style="${z.statut === "observation" ? "background:#FFE08A" : ""}"><div class="grand"><div class="gras">${esc(z.nom)}</div>
      <div class="petit">${z.source === "manuelle" ? "Ajouté par un adulte" : "Appris tout seul"} · pour ${esc(z.enfant_id ? prenom(z.enfant_id) : "tous les enfants")} · ${Math.round(z.rayon_m)} m · ${z.statut === "observation" ? "en observation" : "alarme active"}</div></div>
      ${admin ? `<button class="puce" data-z="${z.id}" aria-label="Retirer">🗑</button>` : ""}</div>`).join("")}
    ${admin ? '<button class="bouton" id="ajouter">➕ AJOUTER UNE BASE (ADRESSE)</button>' : ""}
    <p class="petit centre">Mission Famille observe les trajets pendant 14 jours, puis propose ici les lieux fréquents. Rien ne sonne tant qu'un adulte ne les a pas activés.</p></div>`;
  if ($("#ajouter")) $("#ajouter").onclick = () => { V.sous = "ajouter"; rendre(); };
  document.querySelectorAll("[data-propose]").forEach((b) => b.onclick = () => {
    const z = e.zones.find((x) => x.id === b.dataset.propose);
    V.iconeLieu = "🏠";
    dialogue(`<h3>Lieu proposé</h3><div id="mini-carte" style="height:180px;border-radius:12px;border:3px solid var(--encre);margin:8px 0"></div>
      <p class="petit">Quel est ce lieu ?</p><div id="icones-lieu">${["🏠", "🏫", "🏀", "⚽", "🏊", "👵", "⭐"].map((i) => `<button class="puce" data-ic="${i}">${i}</button>`).join("")}</div>
      <input id="nom-lieu" type="text" maxlength="30" placeholder="Ex. : Maison, École, Mamie" style="margin-top:8px">
      <p class="petit">Ignoré, il ne sera plus proposé.</p>`,
      [{ texte: "Ignorer", danger: true, action: async () => { try { await rpc("famille_changer_zone", { p_zone: z.id, p_statut: "desactivee" }); } catch (er) { toast(message(er)); } rendre(); } },
       { texte: "Annuler" },
       { texte: "Activer l'alarme", action: async () => {
         const nom = (V.nomLieu || "").trim(); if (!nom) { toast("Donne un nom au lieu"); return; }
         try { await rpc("famille_activer_lieu", { p_zone: z.id, p_nom: V.iconeLieu + " " + nom }); } catch (er) { toast(message(er)); } rendre(); } }]);
    V.nomLieu = "";
    $("#nom-lieu").oninput = (ev) => { V.nomLieu = ev.target.value; };
    document.querySelectorAll("[data-ic]").forEach((x) => x.onclick = () => {
      V.iconeLieu = x.dataset.ic; document.querySelectorAll("[data-ic]").forEach((y) => y.style.background = y === x ? "var(--jaune)" : "");
    });
    const mc = L.map($("#mini-carte"), { zoomControl: false, attributionControl: false }).setView([z.lat, z.lng], 16);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(mc);
    L.circle([z.lat, z.lng], { radius: z.rayon_m, color: "#1B1B3A", weight: 3, fillColor: "#FFD23F", fillOpacity: .35 }).addTo(mc);
  });
  document.querySelectorAll("[data-z]").forEach((b) => b.onclick = () => {
    const z = e.zones.find((x) => x.id === b.dataset.z);
    dialogue(`<h3>Retirer « ${esc(z.nom)} » ?</h3><p>Il n'y aura plus d'alarme pour ce lieu.</p>`, [{ texte: "Annuler" },
      { texte: "Retirer", danger: true, action: async () => { try { await rpc("famille_changer_zone", { p_zone: z.id, p_statut: "desactivee" }); } catch (er) { toast(message(er)); } rendre(); } }]);
  });
};
ONGLETS.ajouter = () => {
  const enfants = ((V.etat && V.etat.membres) || []).filter((m) => m.role === "enfant" && m.statut === "actif");
  const A = V.ajout = V.ajout || { icone: "🏫", pour: null, rayon: 150, lieu: null, resultats: [] };
  $("#contenu").innerHTML = `<div class="liste">
    <label>Nom du lieu</label><div class="puces">${["🏠", "🏫", "🏀", "⚽", "🏊", "👵", "⭐"].map((i) => `<button class="puce ${i === A.icone ? "choisie" : ""}" data-i="${i}">${i}</button>`).join("")}</div>
    <input id="nom" type="text" maxlength="30" placeholder="Ex. : École, Basket, Maison" value="${esc(A.nom || "")}">
    <label>Adresse</label><input id="adresse" type="text" placeholder="Ex. : 12 rue de la Paix, Mulhouse" value="${esc(A.adresse || "")}">
    <button class="bouton blanc" id="chercher">🔍 CHERCHER L'ADRESSE</button>
    <div id="resultats">${A.resultats.map((r, i) => `<div class="carte cliquable petit ${r === A.lieu ? "gras" : ""}" data-r="${i}" style="${r === A.lieu ? "background:var(--turqc)" : ""}">${esc(r.display_name)}</div>`).join("")}</div>
    ${A.lieu ? `<div class="carte-map petite" id="map"></div><label>Taille du cercle : <span id="v-rayon">${A.rayon}</span> m</label><input class="slider" id="rayon" type="range" min="50" max="800" step="10" value="${A.rayon}">` : ""}
    <label>Pour qui ?</label><div class="puces"><button class="puce ${!A.pour ? "choisie" : ""}" data-p="">Tous les enfants</button>${enfants.map((m) => `<button class="puce ${A.pour === m.id ? "choisie" : ""}" data-p="${m.id}">${esc(m.prenom)}</button>`).join("")}</div>
    <div id="msg"></div><button class="bouton" id="enregistrer" ${A.lieu ? "" : "disabled"}>✔ ENREGISTRER</button></div>`;
  const lire = () => { A.nom = $("#nom").value; A.adresse = $("#adresse").value; };
  document.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => { lire(); A.icone = b.dataset.i; ONGLETS.ajouter(); });
  document.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => { lire(); A.pour = b.dataset.p || null; ONGLETS.ajouter(); });
  document.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => { lire(); A.lieu = A.resultats[+b.dataset.r]; ONGLETS.ajouter(); });
  $("#chercher").onclick = async () => {
    lire(); if ((A.adresse || "").length < 4) return;
    $("#chercher").disabled = true; $("#chercher").textContent = "⏳ RECHERCHE…";
    try {
      const r = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=fr&q=" + encodeURIComponent(A.adresse));
      A.resultats = await r.json(); A.lieu = A.resultats[0] || null;
      if (!A.lieu) { ONGLETS.ajouter(); $("#msg").innerHTML = '<div class="erreur">Adresse introuvable. Ajoute la ville.</div>'; return; }
    } catch (er) { A.resultats = []; }
    ONGLETS.ajouter();
  };
  if (A.lieu) {
    if (V.carte) V.carte.remove();
    V.carte = nouvelleCarte($("#map"));
    let cercle;
    const maj = () => { if (cercle) V.carte.removeLayer(cercle); cercle = L.circle([+A.lieu.lat, +A.lieu.lon], { radius: A.rayon, color: "#1B1B3A", weight: 3, fillColor: "#16C2B4", fillOpacity: .25 }).addTo(V.carte); V.carte.fitBounds(cercle.getBounds(), { padding: [20, 20] }); };
    maj();
    $("#rayon").oninput = (ev) => { A.rayon = +ev.target.value; $("#v-rayon").textContent = A.rayon; maj(); };
  }
  $("#enregistrer").onclick = async () => {
    lire(); if (!A.lieu) return;
    if (!(A.nom || "").trim()) { $("#msg").innerHTML = '<div class="erreur">Donne un nom au lieu.</div>'; return; }
    $("#enregistrer").disabled = true;
    try {
      await rpc("famille_ajouter_zone", { p_famille: S.familleId, p_enfant: A.pour, p_nom: `${A.icone} ${A.nom.trim()}`, p_lat: +A.lieu.lat, p_lng: +A.lieu.lon, p_rayon: A.rayon, p_source: "manuelle" });
      V.ajout = null; V.sous = null; V.onglet = "lieux"; rendre();
    } catch (er) { $("#msg").innerHTML = `<div class="erreur">${esc(message(er))}</div>`; $("#enregistrer").disabled = false; }
  };
};
ONGLETS.famille = () => {
  const e = V.etat, admin = e.mon_role === "proprietaire" || e.mon_role === "coadmin", proprio = e.mon_role === "proprietaire";
  const ordre = ["proprietaire", "coadmin", "parent", "enfant", "proche"];
  const icone = { proprietaire: "👑", coadmin: "⭐", parent: "👩", proche: "👥" };
  const attente = e.membres.filter((m) => m.statut === "en_attente");
  const actifs = e.membres.filter((m) => m.statut === "actif").sort((a, b) => ordre.indexOf(a.role) - ordre.indexOf(b.role));
  $("#contenu").innerHTML = `<div class="liste">
    ${attente.map((m) => `<div class="carte ligne" style="background:var(--jaune)"><div class="grand"><div class="gras">🔔 ${esc(m.prenom)} veut rejoindre</div><div class="petit">Rôle : ${ROLES[m.role]}</div></div>
      <button class="puce" style="background:var(--vert);color:#fff" data-ok="${m.id}">✔</button><button class="puce" style="background:var(--rouge);color:#fff" data-non="${m.id}">✕</button></div>`).join("")}
    ${actifs.map((m) => { const moi = m.id === e.mon_membre_id, modif = admin && !moi && m.role !== "proprietaire";
      return `<div class="carte ligne ${modif ? "cliquable" : ""}" ${modif ? `data-m="${m.id}"` : ""} style="${m.role === "enfant" ? "background:var(--turqc)" : ""}">
      ${m.role === "enfant" ? `<img src="${herosImg(m.avatar_url)}" alt="">` : `<span style="font-size:28px">${icone[m.role]}</span>`}
      <div class="grand"><div class="gras">${esc(m.prenom)}${moi ? " (toi)" : ""}</div><div class="petit">${ROLES[m.role]}</div></div>${modif ? "<b>›</b>" : ""}</div>`; }).join("")}
    ${admin ? '<button class="bouton" id="inviter">➕ INVITER QUELQU\'UN</button><div id="fiches"></div><div class="carte cliquable centre" id="code">🔒 Code parent (pour arrêter le partage)</div>' : ""}
    ${["proprietaire", "coadmin", "parent"].includes(e.mon_role) && pushPossible() ? `<div class="carte cliquable centre" id="alertes-push">${pushActif() ? "🔔 Alertes activées sur ce téléphone ✔" : "🔔 Recevoir les alertes sur ce téléphone"}</div>` : ""}
    <div class="carte cliquable centre" id="secours">🆘 Mon code de secours (si je perds mon téléphone)</div>
    ${proprio ? '<button class="lien rouge" id="supprimer">🗑 Supprimer la famille</button>' : ""}
    <button class="lien sombre" id="deco">Se déconnecter de ce téléphone</button>
    <p class="petit centre" style="color:#888">Version web 1.0</p></div>`;
  const agir = async (f) => { try { await f(); } catch (er) { toast(message(er)); } rendre(); };
  document.querySelectorAll("[data-ok]").forEach((b) => b.onclick = () => agir(() => rpc("famille_valider_membre", { p_membre: b.dataset.ok, p_accepter: true })));
  document.querySelectorAll("[data-non]").forEach((b) => b.onclick = () => agir(() => rpc("famille_valider_membre", { p_membre: b.dataset.non, p_accepter: false })));
  document.querySelectorAll("[data-m]").forEach((b) => b.onclick = () => {
    const m = e.membres.find((x) => x.id === b.dataset.m);
    const roles = [...(proprio ? ["coadmin"] : []), "parent", "proche", "enfant"].filter((r) => r !== m.role && (m.role !== "coadmin" || proprio));
    dialogue(`<h3>${esc(m.prenom)}</h3><p>Rôle actuel : ${ROLES[m.role]}</p>`, [
      ...roles.map((r) => ({ texte: "→ " + ROLES[r], action: () => agir(() => rpc("famille_changer_role", { p_membre: m.id, p_role: r })) })),
      ...(m.role !== "coadmin" || proprio ? [{ texte: "🗑 Retirer", danger: true, action: () => agir(() => rpc("famille_retirer_membre", { p_membre: m.id })) }] : []),
      { texte: "Fermer" }]);
  });
  if ($("#inviter")) $("#inviter").onclick = () => { V.sous = "inviter"; V.invit = null; rendre(); };
  if ($("#alertes-push")) $("#alertes-push").onclick = () => activerPush();
  if ($("#fiches")) afficherFiches();
  if ($("#code")) $("#code").onclick = () => {
    dialogue(`<h3>Code parent</h3><p class="petit">4 à 8 chiffres. Les enfants en auront besoin pour arrêter le partage : ne le leur donne pas.</p><input id="nouveau-code" type="password" inputmode="numeric" maxlength="8">`,
      [{ texte: "Annuler" }, { texte: "Enregistrer", action: () => { const c = ($("#nouveau-code") || {}).value || V.codeTape; agir(() => rpc("famille_definir_code", { p_famille: S.familleId, p_code: c })); } }]);
    $("#nouveau-code").oninput = (ev) => { V.codeTape = ev.target.value.replace(/\D/g, ""); ev.target.value = V.codeTape; };
  };
  $("#secours").onclick = () => dialogue(`<h3>Code de secours</h3><p>Garde ce code en lieu sûr. Avec lui, tu retrouves ton accès sur un nouveau téléphone. Ne le partage avec personne.</p>`,
    [{ texte: "Fermer" }, { texte: "Copier le code", action: () => copier(codeSecours()) }]);
  if ($("#supprimer")) $("#supprimer").onclick = () => dialogue(`<h3>Supprimer la famille ?</h3><p>Plus personne n'aura accès : enfants, parents, proches. Les positions et les lieux seront effacés. C'est définitif.</p>`,
    [{ texte: "Annuler" }, { texte: "Supprimer définitivement", danger: true, action: async () => { try { await desabonnerPush(); await rpc("famille_supprimer", { p_famille: S.familleId }); const a = S.appareil; effacer(); S.appareil = a; sauver(); aller("choix"); } catch (er) { toast(message(er)); } } }]);
  $("#deco").onclick = () => dialogue(`<h3>Se déconnecter ?</h3><p>Pour revenir, il te faudra ton code de secours.</p>`,
    [{ texte: "Annuler" }, { texte: "Copier mon code d'abord", action: () => copier(codeSecours()) }, { texte: "Se déconnecter", danger: true, action: async () => { await desabonnerPush(); const a = S.appareil; effacer(); S.appareil = a; sauver(); aller("choix"); } }]);
};
ONGLETS.inviter = () => {
  const I = V.invit = V.invit || { role: "enfant", jeton: null, prenom: "" };
  const desc = { enfant: "Son téléphone (Android) partagera sa position.", parent: "Voit tout et recevra les alarmes.", proche: "Voit les positions, sans alarmes ni réglages." };
  let bas = "";
  if (!I.jeton) bas = `<input id="prenom-fiche" type="text" maxlength="40" placeholder="Son prénom (ex. : Léo, Mamie)" value="${esc(I.prenom)}">
    <button class="bouton" id="creer">📇 CRÉER SA FICHE ET LE LIEN</button>`;
  else {
    const lien = LIEN_INVIT(I.jeton);
    const qr = qrcode(0, "M"); qr.addData(lien); qr.make();
    bas = `<p class="gras">Fiche de ${esc(I.prenom)} (${ROLES[I.role]})</p><div class="qr">${qr.createSvgTag({ cellSize: 4, margin: 1, scalable: true })}</div>
      <p class="centre petit">Fais scanner ce code avec l'appareil photo de son téléphone</p><p class="centre petit">ou</p>
      <button class="bouton" id="whatsapp" style="background:#25D366;color:#fff">💬 ENVOYER SUR WHATSAPP</button>
      <button class="bouton blanc" id="envoyer">📤 AUTRE APPLICATION</button><button class="lien sombre" id="copier-lien">Copier le lien</button>
      <p class="centre petit">⏱ Valable 48 h · une seule utilisation · tu devras accepter la personne · suivi dans Famille → Fiches</p>`;
  }
  $("#contenu").innerHTML = `<div class="liste centre"><p class="gras">Qui invites-tu ?</p>
    <div class="puces" style="justify-content:center">${[["enfant", "🦸 Enfant"], ["parent", "👩 Parent"], ["proche", "👥 Proche"]].map(([r, t]) => `<button class="puce ${I.role === r ? "choisie" : ""}" data-r="${r}">${t}</button>`).join("")}</div>
    <p class="petit">${desc[I.role]}</p>${bas}<div id="msg"></div></div>`;
  document.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => { I.role = b.dataset.r; I.jeton = null; ONGLETS.inviter(); });
  if ($("#prenom-fiche")) $("#prenom-fiche").oninput = (ev) => { I.prenom = ev.target.value; };
  if ($("#creer")) $("#creer").onclick = async () => {
    const prenom = (I.prenom || "").trim();
    if (!prenom) { $("#msg").innerHTML = '<div class="erreur">Écris son prénom.</div>'; return; }
    $("#creer").disabled = true;
    try { I.jeton = await rpc("famille_creer_fiche", { p_famille: S.familleId, p_role: I.role, p_prenom: prenom }); ONGLETS.inviter(); }
    catch (er) { $("#msg").innerHTML = `<div class="erreur">${esc(message(er))}</div>`; $("#creer").disabled = false; }
  };
  if ($("#envoyer")) {
    const lien = LIEN_INVIT(I.jeton);
    const texte = `${I.prenom ? I.prenom + ", rejoins" : "Rejoins"} « Mission Famille » 🛡️\nTouche ce lien, installe l'appli, puis ouvre ton invitation :\n${lien}`;
    // WhatsApp : on choisit le contact dans WhatsApp ; aucun numéro n'est envoyé à notre serveur
    $("#whatsapp").onclick = () => { window.location.href = "https://wa.me/?text=" + encodeURIComponent(texte); };
    $("#envoyer").onclick = () => { if (navigator.share) navigator.share({ text: texte }).catch(() => {}); else copier(texte); };
    $("#copier-lien").onclick = () => copier(lien);
  }
};


const POLITIQUE = `Mission Famille permet aux membres d'une même famille de voir la position des enfants de cette famille, de recevoir une alarme quand un enfant sort de ses lieux habituels, et de faire sonner le téléphone d'un enfant (« Appel des Héros »).
Données : prénom et rôle des membres ; pour les enfants uniquement, position, batterie et heure, environ une fois par minute (toutes les 10 secondes pendant un Appel des Héros, 15 min au plus) ; lieux habituels, lieux fréquents proposés après 14 jours (jamais activés sans un adulte), alertes et appels ; adresse technique de notification des adultes qui l'activent ; prénom des personnes invitées. L'appli ne lit ni messages, ni photos, ni appels, ni carnet d'adresses.
Seuls les membres acceptés par un administrateur de la famille voient ses données. Aucune donnée vendue, aucune publicité.
Positions conservées 30 jours, alertes et appels 90 jours. Hébergement : Supabase, Union européenne.
Inscription d'un enfant uniquement par invitation d'un adulte de la famille, avec l'accord des titulaires de l'autorité parentale.
Droits d'accès, rectification, effacement : contactez le responsable [à compléter].
(Brouillon du 04/12/2026, à faire relire.)`;

// ---------- Démarrage ----------
(function demarrer() {
  const j = jetonDe(new URLSearchParams(location.search).get("t"));
  if (connecte()) {
    if (S.role === "enfant") V.ecran = "enfantIphone";
    else V.ecran = S.statut === "actif" || !S.statut ? "parent" : "attente";
  } else if (j) { V.jeton = j; V.ecran = "invitation"; }
  rendre();
})();
