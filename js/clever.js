// Würfelspiel mit Bereichen und Bonusketten ("Schlaufuchs") – Spielzustand, läuft nur beim Host.
// Gleiche Schnittstelle wie die anderen Spiele.
//
// Ablauf: Der aktive Spieler würfelt bis zu 3-mal, nimmt jeweils einen Würfel (der kommt auf sein
// Würfelfeld), alle niedrigeren Würfel wandern aufs Silbertablett. Danach nehmen alle anderen je
// einen Würfel vom Tablett. Jeder genommene Würfel wird sofort auf dem eigenen Block eingetragen.

import { rid } from './game.js';

const MAX_LOG = 120;
const UNDO_MAX = 30;
const SEAT_COLORS = ['#f08c00', '#4dabf7', '#69db7c', '#da77f2'];
const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const fail = (msg) => new Error(msg);

export const DICE = ['white', 'yellow', 'blue', 'green', 'orange', 'purple'];
export const COLORS = {
  white: { name: 'Weiß' }, yellow: { name: 'Gelb' }, blue: { name: 'Blau' },
  green: { name: 'Grün' }, orange: { name: 'Orange' }, purple: { name: 'Lila' },
};
export const AREAS = ['yellow', 'blue', 'green', 'orange', 'purple'];
const W = 0, BL = 2; // Indizes weißer und blauer Würfel

// ---------- Der Block ----------
// Gelb: 4×4, 0 = schon vorgedruckt angekreuzt
export const YELLOW = [3, 6, 5, 0, 2, 1, 0, 5, 1, 0, 2, 4, 0, 3, 4, 6];
export const YELLOW_COLS = [10, 14, 16, 20];
// Blau: 3×4, Feld 0 ist das Symbol "Blau + Weiß" (zählt als erledigt)
export const BLUE = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const BLUE_PTS = [0, 1, 2, 4, 7, 11, 16, 22, 29, 37, 46, 56];
export const GREEN = [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 6];
export const GREEN_PTS = [0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66];
export const ORANGE_MULT = [1, 1, 1, 2, 1, 1, 2, 1, 2, 1, 3];
export const ACTION_MAX = 7;

// Bonus-Kürzel: rr = Neu würfeln, pl = +1 Extra-Würfel, fox = Fuchs,
// X:<farbe> = ein Feld dieser Farbe ankreuzen, N:<farbe>:<zahl> = Zahl eintragen
export const BONUS = {
  yRow: ['X:blue', 'N:orange:4', 'X:green', 'fox'],
  yDiag: 'pl',
  bRow: ['N:orange:5', 'X:yellow', 'fox'],
  bCol: ['rr', 'X:green', 'N:purple:6', 'pl'],
  green: { 3: 'pl', 5: 'X:blue', 6: 'fox', 8: 'N:purple:6', 9: 'rr' },
  orange: { 2: 'rr', 4: 'X:yellow', 5: 'pl', 7: 'fox', 9: 'N:purple:6' },
  purple: { 2: 'rr', 3: 'X:blue', 4: 'pl', 5: 'X:yellow', 6: 'fox', 7: 'rr', 8: 'X:green', 9: 'N:orange:6', 10: 'pl' },
  round: [null, 'rr', 'pl', 'rr', 'R4'],
};
export const roundsFor = (n) => (n >= 4 ? 4 : n === 3 ? 5 : 6);

export const RULES = [
  'Gespielt werden 6 Runden (1–2 Spieler), 5 Runden (3 Spieler) oder 4 Runden (4 Spieler). In jeder Runde ist jeder einmal aktiver Spieler.',
  'Der aktive Spieler würfelt mit allen 6 Würfeln, nimmt einen davon und trägt ihn sofort im Bereich seiner Farbe ein. Alle Würfel mit einer KLEINEREN Zahl kommen aufs Silbertablett. Mit den übrigen Würfeln wird noch einmal gewürfelt – insgesamt bis zu 3-mal.',
  'Weiß ist ein Joker für jede Farbe. Für Blau zählt immer die Summe aus blauem und weißem Würfel – egal, wo der andere Würfel liegt.',
  'Danach nehmen alle anderen Spieler gleichzeitig je einen Würfel vom Silbertablett (mehrere dürfen denselben nehmen). Passt keiner, darf man einen Würfel vom Würfelfeld des aktiven Spielers nehmen.',
  'Gelb: die Zahl irgendwo ankreuzen. Volle Spalte = Punkte darunter, volle Reihe/Diagonale = Bonus.',
  'Blau: Summe Blau + Weiß irgendwo ankreuzen. Punkte nach Anzahl Kreuzen (oben). Volle Reihe/Spalte = Bonus.',
  'Grün: von links nach rechts, der Würfel muss mindestens die Zahl im Feld zeigen. Punkte nach Anzahl Kreuzen.',
  'Orange: Würfelzahl von links nach rechts eintragen (×2 / ×3 verdoppelt bzw. verdreifacht). Lila: jede Zahl muss größer als die vorige sein – nach einer 6 ist wieder alles erlaubt.',
  'Boni gibt es sofort und sie können Ketten auslösen: farbiges X = ein Feld dieser Farbe ankreuzen (Grün: nächstes Feld), farbige Zahl = diese Zahl eintragen. Zu Beginn der Runden 1–4 gibt es die Boni der Rundenleiste (Runde 4: X oder 6).',
  'Neu würfeln (↻): nur der aktive Spieler, alle gerade geworfenen Würfel noch einmal. Extra-Würfel (+1): am Ende des eigenen Zugs einen beliebigen der 6 Würfel zusätzlich nutzen (jeden Würfel nur einmal pro Zug).',
  'Am Ende zählt jeder Fuchs so viel wie dein schwächster Farbbereich. Die meisten Punkte gewinnen.',
  'Solo: Nach deinem aktiven Zug würfelst du alle 6 Würfel, die 3 niedrigsten kommen aufs Silbertablett und du nimmst als passiver Spieler einen davon.',
];

// ---------- Block-Hilfen (reine Funktionen, auch für die Oberfläche) ----------
export function emptySheet() {
  return {
    y: YELLOW.map((n) => n === 0), b: BLUE.map((n) => n === 0), g: [], o: [], p: [],
    rr: 0, rrUsed: 0, pl: 0, plUsed: 0, fox: 0, got: [], pend: [],
  };
}
const parseBonus = (code) => {
  if (code === 'R4') return { k: 'R4' };
  const [k, c, v] = code.split(':');
  return k === 'X' ? { k: 'X', c } : { k: 'N', c, v: Number(v) };
};

// Wohin darf ein offener Eintrag? Liefert [{ area, i, val }]
export function targets(sh, item) {
  const out = [];
  const add = (area, v, plain) => {
    if (area === 'yellow') YELLOW.forEach((n, i) => { if (!sh.y[i] && (plain ? true : n === v)) out.push({ area, i }); });
    else if (area === 'blue') BLUE.forEach((n, i) => { if (!sh.b[i] && (plain ? true : n === v)) out.push({ area, i }); });
    else if (area === 'green') { const i = sh.g.length; if (i < GREEN.length && (plain || v >= GREEN[i])) out.push({ area, i }); }
    else if (area === 'orange') { const i = sh.o.length; if (i < 11) out.push({ area, i, val: v * ORANGE_MULT[i] }); }
    else if (area === 'purple') {
      const i = sh.p.length; const last = sh.p[i - 1];
      if (i < 11 && (last == null || last === 6 || v > last)) out.push({ area, i, val: v });
    }
  };
  if (item.k === 'die') {
    if (item.c === 'white') { for (const a of ['yellow', 'green', 'orange', 'purple']) add(a, item.v); add('blue', item.bsum); }
    else if (item.c === 'blue') add('blue', item.bsum);
    else add(item.c, item.v);
  } else if (item.k === 'X') add(item.c, 0, true);
  else if (item.k === 'N') add(item.c, item.v);
  else if (item.k === 'R4') { for (const a of ['yellow', 'blue', 'green']) add(a, 0, true); add('orange', 6); add('purple', 6); }
  return out;
}

export function score(sh) {
  if (!sh) return { yellow: 0, blue: 0, green: 0, orange: 0, purple: 0, fox: 0, foxEach: 0, total: 0 };
  const yellow = YELLOW_COLS.reduce((a, pts, c) => a + ([0, 1, 2, 3].every((r) => sh.y[r * 4 + c]) ? pts : 0), 0);
  const blue = BLUE_PTS[sh.b.filter(Boolean).length - 1];
  const green = GREEN_PTS[sh.g.length];
  const orange = sh.o.reduce((a, b) => a + b, 0);
  const purple = sh.p.reduce((a, b) => a + b, 0);
  const foxEach = Math.min(yellow, blue, green, orange, purple);
  const fox = sh.fox * foxEach;
  return { yellow, blue, green, orange, purple, fox, foxEach, total: yellow + blue + green + orange + purple + fox };
}

// Neue Boni nach einem Eintrag. Gibt Liste von Bonus-Kürzeln zurück (jeder Bonus nur einmal).
function newBonuses(sh, area, i) {
  const out = [];
  const take = (key, code) => { if (!sh.got.includes(key)) { sh.got.push(key); out.push(code); } };
  if (area === 'yellow') {
    const r = Math.floor(i / 4), c = i % 4;
    if ([0, 1, 2, 3].every((k) => sh.y[r * 4 + k])) take(`yr${r}`, BONUS.yRow[r]);
    if ([0, 1, 2, 3].every((k) => sh.y[k * 5])) take('yd', BONUS.yDiag);
    void c;
  } else if (area === 'blue') {
    const r = Math.floor(i / 4), c = i % 4;
    if ([0, 1, 2, 3].every((k) => sh.b[r * 4 + k])) take(`br${r}`, BONUS.bRow[r]);
    if ([0, 1, 2].every((k) => sh.b[k * 4 + c])) take(`bc${c}`, BONUS.bCol[c]);
  } else {
    const code = BONUS[area][i];
    if (code) take(`${area[0]}${i}`, code);
  }
  return out;
}
const bonusName = (code) => {
  if (code === 'rr') return 'Neu würfeln';
  if (code === 'pl') return '+1 Extra-Würfel';
  if (code === 'fox') return 'Fuchs';
  if (code === 'R4') return 'X oder 6';
  const b = parseBonus(code);
  return b.k === 'X' ? `${COLORS[b.c].name}es X` : `${COLORS[b.c].name} ${b.v}`;
};

// Bonus einbuchen: Aktionen/Fuchs sofort, Eintrags-Boni vorne in die Warteliste
function grant(sh, codes) {
  const front = [];
  for (const code of codes) {
    if (code === 'rr') sh.rr = Math.min(ACTION_MAX, sh.rr + 1);
    else if (code === 'pl') sh.pl = Math.min(ACTION_MAX, sh.pl + 1);
    else if (code === 'fox') sh.fox++;
    else front.push(parseBonus(code));
  }
  sh.pend.unshift(...front);
  dropImpossible(sh);
}
// Boni ohne passendes Feld verfallen (Würfel-Einträge entscheidet der Spieler selbst)
function dropImpossible(sh) {
  while (sh.pend.length && sh.pend[0].k !== 'die' && !targets(sh, sh.pend[0]).length) sh.pend.shift();
}

// ---------- Zustand ----------
function log(s, text) {
  s.log.push({ n: ++s.seq, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}
const newDice = () => DICE.map((c) => ({ c, v: null, at: 'pool' }));
const P = (s, pid) => s.players.find((p) => p.id === pid);

export function createState(deck, deckId) {
  return {
    kind: 'clever', deckId, started: false, finished: false, game: 1, seq: 0, aseq: 0, tseq: 0,
    players: [], sheets: {}, round: 0, rounds: 6, turn: null, starter: 0,
    phase: 'roll', dice: newDice(), rolled: false, rollNo: 0, need: [], done: {}, took: {}, extra: {},
    log: [], undo: {},
  };
}

export function addPlayer(s, deck, name, token, isHost = false) {
  name = String(name || '').trim().slice(0, 20) || 'Spieler';
  if (token) {
    const ex = s.players.find((p) => p.token === token);
    if (ex) { ex.connected = true; log(s, `${ex.name} ist wieder da`); return ex; }
  }
  if (s.players.length >= deck.maxPlayers) return null;
  if (s.started && !s.finished) return null; // mitten im Spiel kein Einstieg (Runden hängen an der Spielerzahl)
  const used = new Set(s.players.map((p) => p.color));
  const p = {
    id: rid(6), name, token: token || null, host: isHost, connected: true, wins: 0,
    color: SEAT_COLORS.find((c) => !used.has(c)) || SEAT_COLORS[0],
  };
  s.players.push(p);
  s.sheets[p.id] = emptySheet();
  log(s, `${p.name} ${isHost ? 'hat den Raum erstellt' : 'ist beigetreten'}`);
  return p;
}

export function setConnected(s, pid, on) {
  const p = s.players.find((x) => x.id === pid);
  if (!p || p.connected === on) return;
  p.connected = on;
  log(s, `${p.name} ${on ? 'ist wieder da' : 'hat die Verbindung verloren'}`);
}

// Rundenbeginn: Boni der Rundenleiste für alle
function startRound(s) {
  const code = BONUS.round[s.round];
  if (!code) return;
  for (const p of s.players) grant(s.sheets[p.id], [code]);
  log(s, `Runde ${s.round}: alle bekommen den Bonus „${bonusName(code)}“`);
}

function beginTurn(s, idx) {
  const p = s.players[idx];
  s.turn = p.id;
  s.tseq++;
  s.phase = 'roll';
  s.dice = newDice();
  s.rolled = false;
  s.rollNo = 0;
  s.need = [];
  s.done = {};
  s.took = {};
  s.extra = {};
  s.undo = {};
}

function startGame(s) {
  s.started = true;
  s.finished = false;
  s.rounds = roundsFor(s.players.length);
  s.round = 1;
  for (const p of s.players) s.sheets[p.id] = emptySheet();
  s.starter = (s.game - 1) % s.players.length;
  beginTurn(s, s.starter);
  log(s, `Spiel ${s.game} beginnt – ${s.rounds} Runden, ${s.players[s.starter].name} würfelt zuerst`);
  startRound(s);
}

// Würfeln des aktiven Spielers ist vorbei → alle übrigen Würfel aufs Tablett, alle anderen sind dran
function endRolling(s) {
  for (const d of s.dice) if (d.at === 'pool') d.at = 'platter';
  s.rolled = false;
  s.phase = 'after';
  s.need = s.players.map((p) => p.id);
  const plat = s.dice.filter((d) => d.at === 'platter').length;
  log(s, s.players.length > 1
    ? `Silbertablett: ${plat} ${plat === 1 ? 'Würfel' : 'Würfel'} – jetzt nehmen die anderen je einen`
    : 'Würfeln beendet');
}

// Solo: als passiver Spieler alle 6 würfeln, die 3 niedrigsten aufs Tablett
function soloPassive(s) {
  s.phase = 'solo';
  s.tseq++;
  s.dice = newDice();
  for (const d of s.dice) d.v = 1 + randInt(6);
  const order = s.dice.map((d, i) => i).sort((a, b) => s.dice[a].v - s.dice[b].v || a - b);
  s.dice.forEach((d, i) => { d.at = order.indexOf(i) < 3 ? 'platter' : 'off'; });
  s.need = [s.turn];
  s.done = {};
  s.took = {};
  s.extra = {};
  s.undo = {};
  log(s, `Passiv-Wurf: ${s.dice.map((d) => `${COLORS[d.c].name} ${d.v}`).join(' · ')} – die 3 niedrigsten liegen auf dem Tablett`);
  return [{ kind: 'roll', idx: [0, 1, 2, 3, 4, 5] }];
}

function finishGame(s, events) {
  s.finished = true;
  s.turn = null;
  const res = s.players.map((p) => {
    const sc = score(s.sheets[p.id]);
    return { p, total: sc.total, best: Math.max(sc.yellow, sc.blue, sc.green, sc.orange, sc.purple) };
  });
  const top = Math.max(...res.map((r) => r.total));
  let win = res.filter((r) => r.total === top);
  const bestArea = Math.max(...win.map((r) => r.best));
  win = win.filter((r) => r.best === bestArea);
  for (const w of win) w.p.wins++;
  log(s, `🏆 Spielende! ${win.map((w) => w.p.name).join(' & ')} ${win.length > 1 ? 'gewinnen' : 'gewinnt'} mit ${top} Punkten`);
  events.push({ kind: 'win', names: win.map((w) => w.p.name), total: top });
}

// Alle fertig → nächster Spieler / nächste Runde
function advance(s, events) {
  if (s.need.some((id) => !s.done[id])) return;
  if (s.players.length === 1 && s.phase === 'after') { events.push(...soloPassive(s)); return; }
  const idx = s.players.findIndex((p) => p.id === s.turn);
  const next = (idx + 1) % s.players.length;
  if (next === s.starter % s.players.length) {
    if (s.round >= s.rounds) { finishGame(s, events); return; }
    s.round++;
    beginTurn(s, next);
    log(s, `— Runde ${s.round} von ${s.rounds} — ${s.players[next].name} würfelt`);
    startRound(s);
  } else {
    beginTurn(s, next);
    log(s, `${s.players[next].name} würfelt`);
  }
}

// Würfel-Eintrag für einen Spieler vorbereiten
function dieItem(s, idx, from) {
  const d = s.dice[idx];
  return { k: 'die', c: d.c, v: d.v, bsum: s.dice[BL].v + s.dice[W].v, die: idx, from };
}
const dieName = (d) => `${COLORS[d.c].name} ${d.v}`;
const AREA_NAME = { yellow: 'Gelb', blue: 'Blau', green: 'Grün', orange: 'Orange', purple: 'Lila' };

// ---------- Rückgängig ----------
// Pro Spieler: eigener Block + eigene Zug-Daten. Würfel nur, wenn seitdem niemand sonst etwas getan hat.
const UNDOABLE = new Set(['pick', 'take', 'extra', 'mark', 'skip', 'pass', 'done']);
function snapshot(s, pid) {
  return {
    sheet: JSON.parse(JSON.stringify(s.sheets[pid])),
    took: s.took[pid], extra: [...(s.extra[pid] || [])], done: !!s.done[pid],
    tseq: s.tseq, aseq: s.aseq,
    dice: s.turn === pid ? JSON.parse(JSON.stringify({ dice: s.dice, rolled: s.rolled, rollNo: s.rollNo, phase: s.phase, need: s.need })) : null,
  };
}
function restore(s, pid, snap) {
  if (snap.tseq !== s.tseq) throw fail('Das geht nicht mehr zurück – inzwischen ist der nächste Zug dran.');
  if (snap.dice && snap.dice.phase !== s.phase) {
    if (s.aseq !== snap.aseq + 1) throw fail('Das geht nicht mehr zurück – die anderen haben schon Würfel genommen.');
  }
  s.sheets[pid] = snap.sheet;
  if (snap.took === undefined) delete s.took[pid]; else s.took[pid] = snap.took;
  s.extra[pid] = snap.extra;
  if (snap.done) s.done[pid] = true; else delete s.done[pid];
  if (snap.dice) Object.assign(s, snap.dice);
}

export function applyAction(s, deck, pid, a) {
  if (!s.undo || Array.isArray(s.undo)) s.undo = {};
  const me0 = P(s, pid);
  if (a && a.type === 'undo') {
    if (!me0) throw fail('Unbekannter Spieler.');
    const st = s.undo[pid] || [];
    const last = st[st.length - 1];
    if (!last) throw fail('Du hast nichts zum Zurücknehmen.');
    restore(s, pid, last.snap);
    st.pop();
    s.aseq++;
    log(s, `↶ ${me0.name} nimmt zurück: ${last.label}`);
    return { events: [{ kind: 'undo', name: me0.name, label: last.label }] };
  }
  const undoable = me0 && a && UNDOABLE.has(a.type);
  // Wer für einen Offline-Spieler handelt, handelt in dessen Namen
  const who = a && a.for && me0 && me0.host ? a.for : pid;
  const snap = undoable ? snapshot(s, who) : null;
  const seqBefore = s.seq;
  const tseqBefore = s.tseq;
  const res = applyInner(s, deck, pid, a);
  s.aseq++;
  if (undoable && s.seq !== seqBefore && s.tseq === tseqBefore) {
    const entry = s.log.find((e) => e.n === seqBefore + 1) || s.log[s.log.length - 1];
    const st = (s.undo[pid] = s.undo[pid] || []);
    st.push({ snap, label: entry.text });
    if (st.length > UNDO_MAX) st.splice(0, st.length - UNDO_MAX);
  }
  if (a && (a.type === 'roll' || a.type === 'reroll')) delete s.undo[pid];
  return res;
}

function applyInner(s, deck, pid, a) {
  const me = P(s, pid);
  if (!me) throw fail('Unbekannter Spieler.');
  const events = [];
  const needHost = () => { if (!me.host) throw fail('Das darf nur der Host.'); };
  const needRunning = () => {
    if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
    if (s.finished) throw fail('Das Spiel ist vorbei – starte ein neues.');
  };
  // Handelnder Spieler: man selbst oder (Host) ein Spieler, der offline ist
  const actor = () => {
    if (a.for && a.for !== pid) {
      const t = P(s, a.for);
      if (!t || !me.host || t.connected) throw fail('Das darfst du nicht für andere machen.');
      return t;
    }
    return me;
  };
  const needActive = (t) => {
    if (s.turn !== t.id || s.phase !== 'roll') throw fail(s.turn === t.id ? 'Das Würfeln ist schon vorbei.' : `${P(s, s.turn)?.name || 'Jemand'} würfelt gerade.`);
  };
  const sheetOf = (t) => s.sheets[t.id];
  const needFree = (t) => { if (sheetOf(t).pend.length) throw fail('Trage erst deinen offenen Würfel/Bonus ein.'); };

  switch (a && a.type) {
    case 'start': {
      needHost();
      if (!s.started) startGame(s);
      break;
    }

    case 'roll': case 'reroll': {
      needRunning();
      const t = actor();
      needActive(t);
      needFree(t);
      const sh = sheetOf(t);
      if (a.type === 'roll' && s.rolled) throw fail('Erst einen Würfel nehmen.');
      if (a.type === 'reroll') {
        if (!s.rolled) throw fail('Erst würfeln.');
        if (sh.rrUsed >= sh.rr) throw fail('Du hast kein „Neu würfeln“ mehr.');
        sh.rrUsed++;
      } else s.rollNo++;
      const idx = [];
      s.dice.forEach((d, i) => { if (d.at === 'pool') { d.v = 1 + randInt(6); idx.push(i); } });
      s.rolled = true;
      events.push({ kind: 'roll', idx });
      log(s, `${t.name} ${a.type === 'reroll' ? 'würfelt neu (↻)' : `würfelt (${s.rollNo}. Wurf)`}: ${idx.map((i) => dieName(s.dice[i])).join(' · ')}`);
      break;
    }

    case 'pick': {
      needRunning();
      const t = actor();
      needActive(t);
      needFree(t);
      if (!s.rolled) throw fail('Erst würfeln.');
      const i = Number(a.die);
      const d = s.dice[i];
      if (!d || d.at !== 'pool') throw fail('Diesen Würfel kannst du nicht nehmen.');
      d.at = 'field';
      const low = [];
      s.dice.forEach((x) => { if (x.at === 'pool' && x.v < d.v) { x.at = 'platter'; low.push(x); } });
      s.rolled = false;
      sheetOf(t).pend.push(dieItem(s, i, 'pick'));
      log(s, `${t.name} nimmt ${dieName(d)}${low.length ? ` – aufs Tablett: ${low.map(dieName).join(', ')}` : ''}`);
      const left = s.dice.filter((x) => x.at === 'pool').length;
      const field = s.dice.filter((x) => x.at === 'field').length;
      if (field >= 3 || !left || s.rollNo >= 3) endRolling(s);
      break;
    }

    case 'pass': {
      // Kein Würfel aus diesem Wurf passt: Wurf verfällt
      needRunning();
      const t = actor();
      needActive(t);
      needFree(t);
      if (!s.rolled) throw fail('Erst würfeln.');
      const sh = sheetOf(t);
      const usable = s.dice.some((d, i) => d.at === 'pool' && targets(sh, dieItem(s, i)).length);
      if (usable) throw fail('Ein Würfel passt noch – den musst du nehmen.');
      s.rolled = false;
      log(s, `${t.name} kann keinen Würfel aus diesem Wurf nutzen`);
      if (s.rollNo >= 3) endRolling(s);
      break;
    }

    case 'take': {
      // Passiver Spieler nimmt einen Würfel vom Tablett (oder vom Würfelfeld, wenn auf dem Tablett keiner passt)
      needRunning();
      const t = actor();
      const passive = (s.phase === 'after' && t.id !== s.turn) || s.phase === 'solo';
      if (!passive) throw fail('Gerade darfst du keinen Würfel vom Tablett nehmen.');
      if (s.took[t.id] !== undefined) throw fail('Du hast schon einen Würfel genommen.');
      needFree(t);
      const i = Number(a.die);
      const d = s.dice[i];
      if (!d || (d.at !== 'platter' && d.at !== 'field')) throw fail('Diesen Würfel gibt es hier nicht.');
      const sh = sheetOf(t);
      if (d.at === 'field') {
        const ok = s.dice.some((x, k) => x.at === 'platter' && targets(sh, dieItem(s, k)).length);
        if (ok) throw fail('Auf dem Silbertablett passt ein Würfel – den musst du nehmen.');
      }
      s.took[t.id] = i;
      sh.pend.push(dieItem(s, i, 'take'));
      log(s, `${t.name} nimmt ${dieName(d)}${d.at === 'field' ? ' (vom Würfelfeld)' : ' vom Tablett'}`);
      break;
    }

    case 'nothing': {
      // Passiv: gar kein Würfel nutzbar
      needRunning();
      const t = actor();
      const passive = (s.phase === 'after' && t.id !== s.turn) || s.phase === 'solo';
      if (!passive || s.took[t.id] !== undefined) throw fail('Das geht gerade nicht.');
      const sh = sheetOf(t);
      if (s.dice.some((x, k) => (x.at === 'platter' || x.at === 'field') && targets(sh, dieItem(s, k)).length)) throw fail('Ein Würfel passt noch.');
      s.took[t.id] = -1;
      log(s, `${t.name} kann keinen Würfel nutzen`);
      break;
    }

    case 'extra': {
      needRunning();
      const t = actor();
      const sh = sheetOf(t);
      needFree(t);
      const passive = (s.phase === 'after' && t.id !== s.turn) || s.phase === 'solo';
      if (s.phase === 'roll') throw fail('Extra-Würfel gibt es erst am Ende des Zugs.');
      if (passive && s.took[t.id] === undefined) throw fail('Nimm erst deinen Würfel vom Tablett.');
      if (s.done[t.id]) throw fail('Du bist schon fertig.');
      if (sh.plUsed >= sh.pl) throw fail('Du hast keinen Extra-Würfel (+1) mehr.');
      const i = Number(a.die);
      const d = s.dice[i];
      if (!d || d.v == null) throw fail('Diesen Würfel gibt es hier nicht.');
      const used = (s.extra[t.id] = s.extra[t.id] || []);
      if (used.includes(i)) throw fail('Diesen Würfel hast du in diesem Zug schon als Extra genommen.');
      used.push(i);
      sh.plUsed++;
      sh.pend.push(dieItem(s, i, 'extra'));
      log(s, `${t.name} nimmt ${dieName(d)} als Extra-Würfel (+1)`);
      break;
    }

    case 'mark': {
      needRunning();
      const t = actor();
      const sh = sheetOf(t);
      const item = sh.pend[0];
      if (!item) throw fail('Gerade gibt es nichts einzutragen.');
      const tg = targets(sh, item).find((x) => x.area === a.area && x.i === Number(a.i));
      if (!tg) throw fail('Dieses Feld passt nicht.');
      sh.pend.shift();
      let txt;
      if (tg.area === 'yellow') { sh.y[tg.i] = true; txt = `Gelb ${YELLOW[tg.i]}`; }
      else if (tg.area === 'blue') { sh.b[tg.i] = true; txt = `Blau ${BLUE[tg.i]}`; }
      else if (tg.area === 'green') { sh.g.push(true); txt = `Grün (≥${GREEN[tg.i]})`; }
      else if (tg.area === 'orange') { sh.o.push(tg.val); txt = `Orange ${tg.val}`; }
      else { sh.p.push(tg.val); txt = `Lila ${tg.val}`; }
      const got = newBonuses(sh, tg.area, tg.i);
      grant(sh, got);
      const what = item.k === 'die' ? `${COLORS[item.c].name} ${item.v}` : `Bonus ${bonusName(item.k === 'X' ? `X:${item.c}` : item.k === 'R4' ? 'R4' : `N:${item.c}:${item.v}`)}`;
      log(s, `${t.name}: ${what} → ${txt}${got.length ? ` · Bonus: ${got.map(bonusName).join(', ')}` : ''}`);
      break;
    }

    case 'skip': {
      needRunning();
      const t = actor();
      const sh = sheetOf(t);
      const item = sh.pend[0];
      if (!item) throw fail('Gerade gibt es nichts einzutragen.');
      if (targets(sh, item).length) throw fail('Es gibt ein passendes Feld – trage den Würfel ein.');
      sh.pend.shift();
      log(s, `${t.name} kann ${item.k === 'die' ? `${COLORS[item.c].name} ${item.v}` : 'den Bonus'} nirgends eintragen – verfällt`);
      break;
    }

    case 'done': {
      needRunning();
      const t = actor();
      needFree(t);
      if (!s.need.includes(t.id)) throw fail(s.phase === 'roll' ? 'Erst ist das Würfeln dran.' : 'Du musst gerade nichts tun.');
      const passive = (s.phase === 'after' && t.id !== s.turn) || s.phase === 'solo';
      if (passive && s.took[t.id] === undefined) throw fail('Nimm erst einen Würfel vom Silbertablett.');
      if (s.done[t.id]) break;
      s.done[t.id] = true;
      log(s, `${t.name} ist fertig`);
      advance(s, events);
      break;
    }

    case 'forceDone': {
      // Host: Spieler, der offline ist, für diesen Zug überspringen
      needRunning();
      needHost();
      const t = P(s, a.pid);
      if (!t || t.connected) throw fail('Nur Spieler, die offline sind, kann man überspringen.');
      if (!s.need.includes(t.id) || s.done[t.id]) throw fail('Dieser Spieler muss gerade nichts tun.');
      s.sheets[t.id].pend = [];
      if (s.took[t.id] === undefined) s.took[t.id] = -1;
      s.done[t.id] = true;
      log(s, `${me.name} überspringt ${t.name} (offline)`);
      advance(s, events);
      break;
    }

    case 'newGame': {
      if (s.started && !s.finished) needHost();
      s.game++;
      startGame(s);
      break;
    }

    case 'rename': {
      const name = String(a.name || '').trim().slice(0, 20);
      if (!name) throw fail('Der Name darf nicht leer sein.');
      if (name === me.name) break;
      log(s, `${me.name} heißt jetzt ${name}`);
      me.name = name;
      break;
    }

    case 'resetWins': {
      needHost();
      for (const p of s.players) p.wins = 0;
      log(s, `${me.name} setzt alle Siege auf 0`);
      break;
    }

    case 'kick': {
      needHost();
      const t = P(s, a.pid);
      if (!t) throw fail('Diesen Spieler gibt es nicht.');
      if (t.id === pid) throw fail('Du kannst dich nicht selbst entfernen.');
      const i = s.players.indexOf(t);
      const wasTurn = s.turn === t.id;
      s.players.splice(i, 1);
      delete s.sheets[t.id];
      s.need = s.need.filter((x) => x !== t.id);
      events.push({ kind: 'kicked', pid: t.id });
      log(s, `${me.name} entfernt ${t.name} aus dem Raum`);
      if (s.started && !s.finished) {
        if (s.starter >= s.players.length) s.starter = 0;
        if (wasTurn) beginTurn(s, i % s.players.length);
        else if (s.phase !== 'roll') advance(s, events);
      }
      break;
    }

    default:
      throw fail('Unbekannte Aktion.');
  }
  return { events };
}

export function viewFor(s, deck, pid) {
  const mine = s.undo && !Array.isArray(s.undo) ? s.undo[pid] || [] : [];
  return {
    me: pid,
    kind: 'clever',
    deckId: s.deckId,
    started: s.started,
    finished: s.finished,
    game: s.game,
    round: s.round,
    rounds: s.rounds,
    turn: s.turn,
    phase: s.phase,
    dice: s.dice,
    rolled: s.rolled,
    rollNo: s.rollNo,
    need: s.need,
    done: s.done,
    took: s.took,
    extra: s.extra,
    players: s.players.map((p) => ({ id: p.id, name: p.name, host: p.host, color: p.color, connected: p.connected, wins: p.wins })),
    sheets: s.sheets,
    log: s.log.slice(-60),
    undo: mine.length ? mine[mine.length - 1].label : null,
  };
}
