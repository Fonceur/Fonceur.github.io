// node --test tools/test_tables.js : js/tables.js sur du JSON fixe et une horloge simulee, sans reseau.
const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const T = require("../js/tables.js");

const MIN = 60000, H = 1.8e12;
const annonce = (id, plus) => ({ gameId: id, hostName: "H", playerCount: 1, maxPlayers: 4, createdAt: H, pointsOuverture: 30, niveau: 0, ...plus });
const ids = (r) => T.fusionner(r, H).map((t) => t.id);
const table = (plus, liste = "lobbies") => T.fusionner({ [liste]: { a: annonce("a", plus) } }, H)[0];

test("un gameId different de la cle est ecarte", () => assert.deepEqual(ids({ lobbies: { a: annonce("b"), c: annonce("c") } }), ["c"]));

test("les bornes de date : 60 minutes d'age, 5 d'avance", () => assert.deepEqual(ids({ lobbies: {
  vieux: annonce("vieux", { createdAt: H - 60 * MIN - 1 }), limite: annonce("limite", { createdAt: H - 60 * MIN }),
  avance: annonce("avance", { createdAt: H + 5 * MIN }), forge: annonce("forge", { createdAt: H + 5 * MIN + 1 }) } }), ["avance", "limite"]));

test("la plus recente d'une meme partie, puis du plus recent au plus ancien", () => {
  const r = T.fusionner({ lobbies: { x: annonce("x", { createdAt: H - 5 }), y: annonce("y", { createdAt: H - 3 }) },
    "lobbies-maxi": { x: annonce("x", { createdAt: H - 1, maxPlayers: 6 }) } }, H);
  assert.deepEqual(r.map((t) => [t.id, t.sieges]), [["x", 6], ["y", 4]]);
});

test("une annonce malformee ne vide pas la liste", () => assert.deepEqual(ids({ "lobbies-v2": null, "lobbies-v3": "x", lobbies: {
  a: null, b: 5, c: { gameId: "c" }, d: annonce("d", { createdAt: "demain" }), e: annonce("e", { hostName: 5, niveau: "x" }) } }), ["e"]));

test("les puces d'une table ordinaire, en anglais et en francais", () => {
  const t = table({ frimes: 1, limite: 2, niveau: 1 });
  assert.deepEqual(T.puces(t, T.TEXTES.en), ["Intermediate", "Opening: 30", "Jokers: None", "Time limit: 2 min"]);
  assert.deepEqual(T.puces(t, T.TEXTES.fr), ["Intermédiaire", "Ouverture : 30", "Frimes : Aucune", "Limite de temps : 2 min"]);
});

test("reglement, et extended quand il est absent", () => {
  assert.ok(T.puces(table({ extended: true }), T.TEXTES.en).includes("12–13–1"));
  assert.ok(T.puces(table({ reglement: 2, extended: false }), T.TEXTES.en).includes("Sabra"));
  assert.deepEqual(T.puces(table({ reglement: 9, frimes: 9, niveau: 9 }), T.TEXTES.en), ["Opening: 30"]);
});

test("les autres puces, et l'ouverture sans minimum", () => {
  const t = table({ pointsOuverture: 1, frimesGelees: true, attenteOuverture: true, identiquesUneCouleur: true, suitesMulticolores: true, limite: 1, penalite: true }, "lobbies-maxi-v3");
  assert.deepEqual(T.puces(t, T.TEXTES.en), ["Beginner", "Opening: No minimum", "Frozen jokers (players)", "Wait a turn after opening",
    "Same-suit groups (3rd deck)", "Mixed-suit runs (5–8 players)", "Time limit: 1 min", "Time limit penalty"]);
  assert.ok(T.puces(table({ suitesMulticolores: true }, "lobbies-express-v3"), T.TEXTES.en).includes("Mixed-suit runs"));
  assert.ok(!T.puces(table({ penalite: true }), T.TEXTES.en).includes("Time limit penalty"));
});

test("la tuile libre non signalee : une puce apres l'attente, seulement quand l'hote l'a choisie", () => {
  const t = table({ variante: 2, jeuDefausse: 2, pointsOuverture: 0, attenteOuverture: true, tuileLibreDiscrete: true, identiquesUneCouleur: true });
  assert.deepEqual(T.puces(t, T.TEXTES.en), ["Beginner", "Okey", "Wait a turn after opening", "Wild tile not highlighted", "Same-suit groups (3rd deck)"]);
  assert.ok(T.puces(t, T.TEXTES.fr).includes("Tuile libre non signalée"));
  for (const absent of [{}, { tuileLibreDiscrete: false }, { tuileLibreDiscrete: 1 }])
    assert.ok(!T.puces(table(absent), T.TEXTES.en).includes("Wild tile not highlighted"));
});

// L'ordre est celui de JeuDeDefausse (romi-as, enumerations/Autres.kt).
test("les six jeux a defausse par leur index, dans les deux langues ; un index inconnu dit Discard", () => {
  for (const [l, inconnu] of [["en", "Discard"], ["fr", "Défausse"]])
    ["Rummy 45", "American", "Okey", "101 Okey", "International", "Rummy 500", inconnu].forEach((nom, i) =>
      assert.equal(T.puces(table({ variante: 2, jeuDefausse: i }), T.TEXTES[l])[1], nom));
  assert.deepEqual(T.puces(table({ jeuDefausse: 2 }), T.TEXTES.en), ["Beginner", "Opening: 30"]);
});

test("l'Okey, sans ouverture, n'a pas de puce d'ouverture", () =>
  assert.deepEqual(T.puces(table({ variante: 2, jeuDefausse: 2, pointsOuverture: 0 }), T.TEXTES.en), ["Beginner", "Okey"]));

test("chacune des neuf listes nomme son app, et les v3 demandent une version recente", () => {
  assert.equal(T.LISTES.length, 9);
  for (const l of T.LISTES) {
    const nom = T.app(table({}, l), T.TEXTES.en);
    assert.match(nom, l.includes("express") ? /^Romi Express/ : l.includes("maxi") ? /^Big table/ : /^Romi, Romi Lite/, l);
    assert.equal(/recent version/.test(nom), l.endsWith("-v3"), l);
  }
});

test("l'attente en minutes, jamais negative", () => {
  assert.equal(T.attente({ creee: H - 5.9 * MIN }, H), 5);
  assert.equal(T.attente({ creee: H + MIN }, H), 0);
});

test("les deux langues ont les memes cles", () => assert.deepEqual(Object.keys(T.TEXTES.fr), Object.keys(T.TEXTES.en)));

// Avance l'horloge seconde par seconde, en laissant les promesses se resoudre.
async function avancer(ms) { for (let i = 0; i < ms; i += 1000) { mock.timers.tick(1000); await null; await null; await null; } }

function suiviSimule(charger) {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: H });
  const s = { appels: 0, visible: true, pauses: [] };
  s.suivi = T.creerSuivi(() => { s.appels++; return charger ? charger() : Promise.resolve(); }, () => s.visible, (p) => s.pauses.push(p));
  s.suivi.demarrer();
  return s;
}

test("un chargement au depart puis un par minute, meme apres un echec", async (t) => {
  t.after(() => mock.timers.reset());
  const s = suiviSimule(() => Promise.reject(new Error("reseau")));
  await avancer(1000); assert.equal(s.appels, 1);
  await avancer(3 * MIN); assert.equal(s.appels, 4);
});

test("onglet cache : aucune requete, puis une au retour", async (t) => {
  t.after(() => mock.timers.reset());
  const s = suiviSimule();
  await avancer(1000);
  s.visible = false; s.suivi.visibiliteChangee();
  await avancer(5 * MIN); assert.equal(s.appels, 1);
  s.visible = true; s.suivi.visibiliteChangee();
  await avancer(1000); assert.equal(s.appels, 2);
  // Des allers-retours rapides ne devancent pas la periode.
  for (let i = 0; i < 5; i++) { s.visible = false; s.suivi.visibiliteChangee(); s.visible = true; s.suivi.visibiliteChangee(); }
  await avancer(5000); assert.equal(s.appels, 2);
});

test("dix minutes sans geste : pause, et Actualiser reprend ; un geste repousse la pause", async (t) => {
  t.after(() => mock.timers.reset());
  const s = suiviSimule();
  await avancer(5 * MIN); s.suivi.noterGeste();
  await avancer(9 * MIN); assert.deepEqual(s.pauses, []);
  await avancer(2 * MIN); assert.deepEqual(s.pauses, [true]);
  const n = s.appels;
  await avancer(30 * MIN); assert.equal(s.appels, n);
  s.suivi.actualiser(); assert.equal(s.appels, n + 1); assert.deepEqual(s.pauses, [true, false]);
  await avancer(2 * MIN); assert.equal(s.appels, n + 3);
});
