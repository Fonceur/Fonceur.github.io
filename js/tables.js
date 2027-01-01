// Les tables en ligne qui attendent des joueurs (tables.html, tables-fr.html). Lit les neuf listes de
// salons de Firebase sans connexion (depot romi-as : docs/WEBSITE_LOBBY_LIST_PLAN.md). Jamais de flux
// (EventSource, SDK) : il prendrait une des 100 connexions simultanees reservees aux joueurs.
// Les fonctions pures et le suivi sont testes par tools/test_tables.js (node --test).
(function () {
  "use strict";

  var BASE = "https://admob-app-id-6221493825.firebaseio.com/";
  var LISTES = ["lobbies", "lobbies-maxi", "lobbies-express", "lobbies-v2", "lobbies-maxi-v2", "lobbies-express-v2",
    "lobbies-v3", "lobbies-maxi-v3", "lobbies-express-v3"];

  var MINUTE = 60 * 1000;
  // Les deux bornes de FirebaseManager.fusionneLobbies.
  var AGE_MAX = 60 * MINUTE, AVANCE_MAX = 5 * MINUTE;
  var PERIODE = MINUTE, INACTIVITE_MAX = 10 * MINUTE, DELAI_REQUETE = 15 * 1000;

  // Les libelles des puces sont ceux des apps (strings.xml, values et values-fr).
  var TEXTES = {
    en: {
      niveaux: ["Beginner", "Intermediate", "Expert"],
      reglements: { 1: "12–13–1", 2: "Sabra" },
      frimes: { 1: "Jokers: None", 2: "Jokers: For all", 3: "Special jokers (Twist)" },
      jeux: ["Rummy 45", "American", "Okey", "101 Okey", "International", "Rummy 500"], defausse: "Discard",
      ouverture: "Opening: ", sansMinimum: "No minimum",
      frimesGelees: "Frozen jokers (players)", attente: "Wait a turn after opening", tuileLibreDiscrete: "Wild tile not highlighted",
      identiques: "Same-suit groups", troisiemePaquet: " (3rd deck)",
      multicolores: "Mixed-suit runs", cinqAHuit: " (5–8 players)",
      minutes: function (n) { return "Time limit: " + n + " min"; }, penalite: "Time limit penalty",
      nip: "PIN protected", sansNom: "(no name)",
      sieges: function (n, max) { return n + "/" + max + " players"; },
      depuis: function (n) { return n < 1 ? "just opened" : "waiting for " + n + " min"; },
      apps: { express: "Romi Express", maxi: "Big table: Romi or Romi Maxi", autre: "Romi, Romi Lite or Romi Maxi" },
      recente: "needs a recent version",
      chargement: "Loading…",
      nombre: function (n) { return n === 0 ? "No table is waiting right now." : n === 1 ? "1 table is waiting." : n + " tables are waiting."; },
      incomplet: "Part of the list couldn't be loaded, so tables may be missing.",
      echec: "The list couldn't be loaded. Check your connection, then try again.",
      pause: "Automatic updates are paused. Press Refresh to start them again.",
      aJour: "Updated at "
    },
    fr: {
      niveaux: ["Débutant", "Intermédiaire", "Expert"],
      reglements: { 1: "12–13–1", 2: "Sabra" },
      frimes: { 1: "Frimes : Aucune", 2: "Frimes : Pour tous", 3: "Frimes spéciales (Twist)" },
      jeux: ["Rummy 45", "American", "Okey", "101 Okey", "International", "Rummy 500"], defausse: "Défausse",
      ouverture: "Ouverture : ", sansMinimum: "Aucun minimum",
      frimesGelees: "Frimes gelées (joueurs)", attente: "Attendre un tour après l'ouverture", tuileLibreDiscrete: "Tuile libre non signalée",
      identiques: "Groupes d'une couleur", troisiemePaquet: " (3e paquet)",
      multicolores: "Suites multicolores", cinqAHuit: " (5–8 joueurs)",
      minutes: function (n) { return "Limite de temps : " + n + " min"; }, penalite: "Pénalité après la limite",
      nip: "Protégé par NIP", sansNom: "(sans nom)",
      sieges: function (n, max) { return n + "/" + max + " joueurs"; },
      depuis: function (n) { return n < 1 ? "vient d'ouvrir" : "attend depuis " + n + " min"; },
      apps: { express: "Romi Express", maxi: "Grande table : Romi ou Romi Maxi", autre: "Romi, Romi Lite ou Romi Maxi" },
      recente: "demande une version récente",
      chargement: "Chargement…",
      nombre: function (n) { return n === 0 ? "Aucune table n'attend en ce moment." : n === 1 ? "1 table attend." : n + " tables attendent."; },
      incomplet: "Une partie de la liste n'a pas pu être chargée : il peut manquer des tables.",
      echec: "La liste n'a pas pu être chargée. Vérifiez votre connexion, puis réessayez.",
      pause: "La mise à jour automatique est en pause. Appuyez sur Actualiser pour la reprendre.",
      aJour: "Mise à jour à "
    }
  };

  function entier(v, defaut) { return typeof v === "number" && isFinite(v) ? Math.floor(v) : defaut; }

  // Une annonce lue sous sa cle, ou null si elle est illisible ou nomme une autre partie
  // (FirebaseManager.annonceSousSaCle). Un champ absent prend la valeur par defaut de FirebaseLobby.
  function lireAnnonce(liste, cle, a) {
    if (!a || typeof a !== "object" || a.gameId !== cle || typeof a.createdAt !== "number") return null;
    return {
      id: cle, liste: liste, creee: a.createdAt,
      hote: typeof a.hostName === "string" ? a.hostName.trim().slice(0, 100) : "",
      joueurs: entier(a.playerCount, 1), sieges: entier(a.maxPlayers, 4),
      niveau: entier(a.niveau, 0), ouverture: entier(a.pointsOuverture, 30),
      reglement: typeof a.reglement === "number" ? a.reglement : a.extended === true ? 1 : 0,
      frimes: entier(a.frimes, 0), limite: entier(a.limite, 0),
      variante: entier(a.variante, 0), jeuDefausse: entier(a.jeuDefausse, 0),
      penalite: a.penalite === true, nip: a.hasPin === true, frimesGelees: a.frimesGelees === true,
      attente: a.attenteOuverture === true, tuileLibreDiscrete: a.tuileLibreDiscrete === true,
      identiques: a.identiquesUneCouleur === true,
      multicolores: a.suitesMulticolores === true
    };
  }

  // `reponses` : { liste: son contenu JSON (null si vide) }. Comme fusionneLobbies, sans cacher par
  // version ni par taille : la page dit quelle app peut s'y joindre.
  function fusionner(reponses, maintenant) {
    var parPartie = new Map();
    Object.keys(reponses).forEach(function (liste) {
      var contenu = reponses[liste];
      if (!contenu || typeof contenu !== "object") return;
      Object.keys(contenu).forEach(function (cle) {
        var t = lireAnnonce(liste, cle, contenu[cle]);
        if (!t || maintenant - t.creee > AGE_MAX || t.creee - maintenant > AVANCE_MAX) return;
        var deja = parPartie.get(cle);
        if (!deja || t.creee > deja.creee) parPartie.set(cle, t);
      });
    });
    return Array.from(parPartie.values()).sort(function (a, b) { return b.creee - a.creee; });
  }

  function app(t, textes) {
    var express = t.liste.indexOf("lobbies-express") === 0, maxi = t.liste.indexOf("lobbies-maxi") === 0;
    var nom = textes.apps[express ? "express" : maxi ? "maxi" : "autre"];
    return /-v3$/.test(t.liste) ? nom + " (" + textes.recente + ")" : nom;
  }

  // Dans l'ordre de la liste des parties des apps (HostListItem) ; un index inconnu n'a pas de puce.
  function puces(t, textes) {
    var express = t.liste.indexOf("lobbies-express") === 0, p = [];
    p.push(textes.niveaux[t.niveau]);
    if (t.variante === 2) p.push(textes.jeux[t.jeuDefausse] || textes.defausse);
    // 0 : le jeu n'a pas d'ouverture (Okey, ou rien ne se pose).
    if (t.ouverture !== 0) p.push(textes.ouverture + (t.ouverture === 1 ? textes.sansMinimum : t.ouverture));
    p.push(textes.reglements[t.reglement]);
    p.push(textes.frimes[t.frimes]);
    if (t.frimesGelees) p.push(textes.frimesGelees);
    if (t.attente) p.push(textes.attente);
    // L'ecart au defaut seulement : l'hote joue sans la dorure de la tuile libre dans la main (Okey, 101 Okey).
    if (t.tuileLibreDiscrete) p.push(textes.tuileLibreDiscrete);
    if (t.identiques) p.push(textes.identiques + (express ? "" : textes.troisiemePaquet));
    if (t.multicolores) p.push(textes.multicolores + (express ? "" : textes.cinqAHuit));
    if (t.limite > 0) {
      p.push(textes.minutes(t.limite));
      if (t.penalite) p.push(textes.penalite);
    }
    return p.filter(Boolean);
  }

  function attente(t, maintenant) { return Math.max(0, Math.floor((maintenant - t.creee) / MINUTE)); }

  // Quand recharger : toutes les 60 s, seulement onglet visible, et plus rien apres 10 minutes sans
  // geste. `charger` rend une promesse ; `surPause(vrai|faux)` montre ou retire l'avis de pause.
  function creerSuivi(charger, visible, surPause) {
    var minuterie = null, enCours = false, dernier = -Infinity, geste = Date.now(), pause = false;

    function planifier() {
      clearTimeout(minuterie);
      minuterie = null;
      if (enCours || pause || !visible()) return;
      minuterie = setTimeout(echeance, Math.max(0, dernier + PERIODE - Date.now()));
    }
    function echeance() {
      minuterie = null;
      if (Date.now() - geste >= INACTIVITE_MAX) {
        pause = true;
        surPause(true);
      } else {
        lancer();
      }
    }
    function lancer() {
      if (enCours) return;
      clearTimeout(minuterie);
      enCours = true;
      dernier = Date.now();
      function fini() { enCours = false; planifier(); }
      charger().then(fini, fini);
    }
    function reprendre() {
      geste = Date.now();
      if (pause) { pause = false; surPause(false); }
    }
    return {
      demarrer: planifier,
      noterGeste: function () { geste = Date.now(); },
      actualiser: function () { reprendre(); lancer(); },
      // Revenir a l'onglet est un geste : la liste repart, sans devancer la periode.
      visibiliteChangee: function () { if (visible()) reprendre(); planifier(); }
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { LISTES: LISTES, TEXTES: TEXTES, fusionner: fusionner, app: app, puces: puces, attente: attente, creerSuivi: creerSuivi };
    return;
  }

  // ---- La page ----

  var textes = TEXTES[document.documentElement.lang] || TEXTES.en;
  var ul = document.getElementById("tables"), etat = document.getElementById("etat"), avis = document.getElementById("avis");
  var heure = document.getElementById("heure"), bouton = document.getElementById("actualiser");

  // Tout passe par textContent : hostName est une saisie libre.
  function element(balise, classe, texte) {
    var e = document.createElement(balise);
    if (classe) e.className = classe;
    if (texte !== undefined) e.textContent = texte;
    return e;
  }

  function dire(ou, texte) { if (ou.textContent !== texte) ou.textContent = texte; }

  function rangee(t, maintenant) {
    var li = element("li", "table"), tete = element("div", "tete"), nom = element("b");
    nom.appendChild(element("bdi", "", t.hote || textes.sansNom));
    tete.appendChild(nom);
    tete.appendChild(element("span", "sieges", textes.sieges(t.joueurs, t.sieges)));
    li.appendChild(tete);
    li.appendChild(element("div", "detail", app(t, textes) + " · " + textes.depuis(attente(t, maintenant))));
    var liste = element("ul", "puces");
    if (t.nip) liste.appendChild(element("li", "nip", textes.nip));
    puces(t, textes).forEach(function (p) { liste.appendChild(element("li", "", p)); });
    li.appendChild(liste);
    return li;
  }

  function lireListe(liste) {
    var coupe = new AbortController(), delai = setTimeout(function () { coupe.abort(); }, DELAI_REQUETE);
    return fetch(BASE + liste + ".json", { cache: "no-store", credentials: "omit", signal: coupe.signal })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .finally(function () { clearTimeout(delai); });
  }

  function charger() {
    bouton.disabled = true;
    return Promise.allSettled(LISTES.map(lireListe)).then(function (resultats) {
      var reponses = {}, echecs = 0, maintenant = Date.now();
      resultats.forEach(function (r, i) { if (r.status === "fulfilled") reponses[LISTES[i]] = r.value; else echecs++; });
      var tables = fusionner(reponses, maintenant);
      ul.replaceChildren.apply(ul, tables.map(function (t) { return rangee(t, maintenant); }));
      if (echecs === LISTES.length) dire(etat, textes.echec);
      else if (echecs) dire(etat, (tables.length ? textes.nombre(tables.length) + " " : "") + textes.incomplet);
      else dire(etat, textes.nombre(tables.length));
      heure.textContent = echecs === LISTES.length ? "" :
        textes.aJour + new Date(maintenant).toLocaleTimeString(document.documentElement.lang, { hour: "2-digit", minute: "2-digit" });
    }).finally(function () { bouton.disabled = false; });
  }

  var suivi = creerSuivi(charger, function () { return document.visibilityState === "visible"; },
    function (enPause) { dire(avis, enPause ? textes.pause : ""); });

  ["pointerdown", "pointermove", "keydown", "scroll"].forEach(function (g) {
    window.addEventListener(g, suivi.noterGeste, { passive: true });
  });
  document.addEventListener("visibilitychange", suivi.visibiliteChangee);
  bouton.addEventListener("click", suivi.actualiser);
  bouton.hidden = false;
  dire(etat, textes.chargement);
  suivi.demarrer();
})();
