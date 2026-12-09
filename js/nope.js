// Ablege-Kartenspiel "Nö!" – Zustand, läuft nur beim Host.
// Bewusst OHNE Regel-Engine (wie am echten Tisch): Die Website verwaltet nur Ziehstapel, Ablagestapel,
// Hände, Mischen, Austeilen, wer dran ist und Zurück. Was gelegt werden darf, entscheiden die Spieler.
// Die Karten stehen in decks/<id>/deck.json unter "cards" (Art, Farben, Zahl, Anzahl, optional Bild).

import { rid } from './game.js';

const MAX_LOG = 100;
const UNDO_MAX = 80;
const SHOW = 8; // so viele oberste Karten der Ablage bekommen die Mitspieler zu sehen
const fail = (msg) => new Error(msg);
const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const SEAT_COLORS = ['#f08c00', '#4dabf7', '#69db7c', '#da77f2', '#ff8787', '#ffd43b'];
export const COLOR_NAMES = { r: 'Rot', y: 'Gelb', g: 'Grün', b: 'Blau' };
export const KIND_NAMES = { num: '', joker: 'Joker', eye: 'Durchblick', reset: 'Neustart', pick: 'Auswahl' };

export function cardText(k) {
  if (!k) return 'leer';
  const cols = (k.c || []).map((c) => COLOR_NAMES[c] || c).join('/');
  if (k.k === 'num') return `${cols} ${k.n}`;
  if (k.k === 'eye') return `Durchblick ${cols}`.trim();
  return KIND_NAMES[k.k] || 'Karte';
}

function log(s, text) {
  s.log.push({ n: ++s.seq, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}
const P = (s, pid) => s.players.find((p) => p.id === pid);
export const defaultDeal = (n) => (n <= 2 ? 8 : 7);

export function createState(deck, deckId) {
  const s = {
    kind: 'nope', deckId, started: false, game: 1, seq: 0,
    players: [], cards: {}, phase: 'setup', starter: -1, turn: null,
    draw: [], discard: [], hands: {}, seats: [], lastPlay: null,
    log: [], undo: [],
  };
  for (const d of deck.cards || []) {
    const n = Math.max(1, Number(d.count) || 1);
    for (let i = 0; i < n; i++) {
      let id; do id = rid(5); while (s.cards[id]);
      s.cards[id] = { k: d.kind || 'num', c: d.colors || [], n: d.number ?? null, img: d.image || null };
    }
  }
  return s;
}

export function addPlayer(s, deck, name, token, isHost = false) {
  name = String(name || '').trim().slice(0, 20) || 'Spieler';
  if (token) {
    const ex = s.players.find((p) => p.token === token);
    if (ex) { ex.connected = true; log(s, `${ex.name} ist wieder da`); return ex; }
  }
  if (s.players.length >= deck.maxPlayers) return null;
  const used = new Set(s.players.map((p) => p.color));
  const p = { id: rid(6), name, token: token || null, host: isHost, connected: true, wins: 0, color: SEAT_COLORS.find((c) => !used.has(c)) || SEAT_COLORS[0] };
  s.players.push(p);
  s.hands[p.id] = [];
  log(s, `${p.name} ${isHost ? 'hat den Raum erstellt' : 'ist beigetreten'}${s.phase === 'play' ? ' – spielt ab der nächsten Runde mit' : ''}`);
  return p;
}

export function setConnected(s, pid, on) {
  const p = P(s, pid);
  if (!p || p.connected === on) return;
  p.connected = on;
  log(s, `${p.name} ${on ? 'ist wieder da' : 'hat die Verbindung verloren'}`);
}

function nextTurn(s) {
  const seats = s.seats.filter((id) => P(s, id));
  if (!seats.length) { s.turn = null; return; }
  const i = seats.indexOf(s.turn);
  s.turn = seats[(i + 1) % seats.length];
  log(s, `${P(s, s.turn).name} ist dran`);
}

function collectAll(s) {
  s.draw = shuffle(Object.keys(s.cards));
  s.discard = [];
  for (const id of Object.keys(s.hands)) s.hands[id] = [];
  s.lastPlay = null;
}

// ---------- Zurück ----------
const SNAP = ['phase', 'starter', 'turn', 'draw', 'discard', 'hands', 'seats', 'game', 'lastPlay'];
function snapshot(s) {
  const o = {};
  for (const k of SNAP) o[k] = s[k];
  o.wins = Object.fromEntries(s.players.map((p) => [p.id, p.wins]));
  return JSON.parse(JSON.stringify(o));
}
function restore(s, snap) {
  for (const k of SNAP) s[k] = snap[k];
  for (const p of s.players) {
    if (p.id in snap.wins) p.wins = snap.wins[p.id];
    if (!s.hands[p.id]) s.hands[p.id] = [];
  }
}
const NOT_UNDOABLE = new Set(['undo', 'rename', 'start', 'kick', 'shout']);

export function applyAction(s, deck, pid, a) {
  if (!Array.isArray(s.undo)) s.undo = [];
  const me0 = P(s, pid);
  if (a && a.type === 'undo') {
    if (!me0) throw fail('Unbekannter Spieler.');
    const last = s.undo.pop();
    if (!last) throw fail('Es gibt nichts zum Zurücknehmen.');
    restore(s, last.snap);
    log(s, `↶ ${me0.name} nimmt zurück: ${last.label}`);
    return { events: [{ kind: 'undo', name: me0.name, label: last.label }] };
  }
  const undoable = me0 && a && !NOT_UNDOABLE.has(a.type);
  const snap = undoable ? snapshot(s) : null;
  const seqBefore = s.seq;
  const events = [];
  applyInner(s, deck, pid, a, events);
  if (undoable && s.seq !== seqBefore) {
    const entry = s.log.find((e) => e.n === seqBefore + 1) || s.log[s.log.length - 1];
    s.undo.push({ pid, snap, label: entry.text });
    if (s.undo.length > UNDO_MAX) s.undo.splice(0, s.undo.length - UNDO_MAX);
  }
  return { events };
}

function applyInner(s, deck, pid, a, events) {
  const me = P(s, pid);
  if (!me) throw fail('Unbekannter Spieler.');
  const N = me.name;
  const needHost = () => { if (!me.host) throw fail('Das darf nur der Host.'); };
  const needPlay = () => { if (s.phase !== 'play') throw fail('Gerade läuft keine Runde – erst austeilen.'); };
  const hand = () => s.hands[pid] || (s.hands[pid] = []);

  switch (a && a.type) {
    case 'start': {
      needHost();
      if (!s.started) {
        s.started = true;
        collectAll(s);
        log(s, 'Das Spiel beginnt – Karten austeilen');
      }
      break;
    }

    // Alles einsammeln, mischen, jedem n Karten geben, oberste Karte offen auf die Ablage
    case 'deal': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (s.phase === 'play' && !me.host) throw fail('Eine laufende Runde kann nur der Host neu austeilen.');
      const n = Number(a.n);
      const total = Object.keys(s.cards).length;
      const max = Math.floor((total - 10) / Math.max(s.players.length, 1));
      if (!(Number.isInteger(n) && n >= 1 && n <= max)) throw fail(`Austeilen: 1 bis ${max} Karten pro Spieler.`);
      collectAll(s);
      s.seats = s.players.map((p) => p.id);
      for (let i = 0; i < n; i++) for (const id of s.seats) s.hands[id].push(s.draw.pop());
      s.discard = [{ cid: s.draw.pop(), by: null }];
      s.starter = ((s.starter ?? -1) + 1) % s.seats.length;
      s.turn = s.seats[s.starter];
      s.phase = 'play';
      log(s, `Runde ${s.game}: jeder bekommt ${n} Karten – ${P(s, s.turn).name} fängt an`);
      events.push({ kind: 'nDeal' });
      break;
    }

    // Oberste Karte vom Ziehstapel auf die eigene Hand
    case 'draw': {
      needPlay();
      if (!s.draw.length) throw fail('Der Ziehstapel ist leer – mische die Ablage unter (⋯ am Ziehstapel).');
      const cid = s.draw.pop();
      hand().push(cid);
      log(s, `${N} zieht eine Karte`);
      events.push({ kind: 'nDraw', pid });
      break;
    }

    // Eine oder mehrere Handkarten auf die Ablage (in der gewählten Reihenfolge, die letzte liegt oben)
    case 'play': {
      needPlay();
      const ids = Array.isArray(a.cids) ? a.cids.map(String) : [];
      if (!ids.length) throw fail('Keine Karte gewählt.');
      const h = hand();
      if (new Set(ids).size !== ids.length || ids.some((id) => !h.includes(id))) throw fail('Diese Karte ist nicht (mehr) auf deiner Hand.');
      for (const id of ids) {
        h.splice(h.indexOf(id), 1);
        s.discard.push({ cid: id, by: pid });
      }
      s.lastPlay = { by: pid, n: ids.length };
      const top = s.cards[ids[ids.length - 1]];
      log(s, `${N} legt ${ids.length === 1 ? cardText(top) : `${ids.length} Karten (oben: ${cardText(top)})`}${h.length ? '' : ' – keine Handkarten mehr!'}`);
      events.push({ kind: 'nPlay', pid, n: ids.length, eye: top.k === 'eye', empty: !h.length });
      break;
    }

    // Oberste Ablagekarte zurück auf die Hand (z. B. Strafkarte oder falsch gelegt)
    case 'take': {
      needPlay();
      if (s.discard.length < 1) throw fail('Die Ablage ist leer.');
      const e = s.discard.pop();
      hand().push(e.cid);
      log(s, `${N} nimmt ${cardText(s.cards[e.cid])} von der Ablage auf die Hand`);
      break;
    }

    // Ziehstapel mischen
    case 'shuffle': {
      needPlay();
      if (s.draw.length < 2) throw fail('Zu wenige Karten zum Mischen.');
      shuffle(s.draw);
      log(s, `${N} mischt den Ziehstapel`);
      events.push({ kind: 'nShuffle' });
      break;
    }

    // Ablage (bis auf die oberste Karte) gemischt unter den Ziehstapel
    case 'recycle': {
      needPlay();
      if (s.discard.length < 2) throw fail('Auf der Ablage liegt nur eine Karte.');
      const keep = s.discard.pop();
      const back = shuffle(s.discard.map((e) => e.cid));
      s.draw = [...back, ...s.draw];
      s.discard = [keep];
      log(s, `${N} mischt die Ablage (${back.length} Karten) unter den Ziehstapel`);
      events.push({ kind: 'nShuffle' });
      break;
    }

    // Zug beenden → der Nächste ist dran (wer dran ist, oder der Host für jemanden ohne Verbindung)
    case 'next': {
      needPlay();
      if (s.turn !== pid && !me.host) throw fail(`${P(s, s.turn)?.name || 'Jemand anderes'} ist dran.`);
      const was = P(s, s.turn);
      log(s, was && was.id !== pid ? `${N} beendet den Zug für ${was.name}` : `${N} beendet den Zug`);
      nextTurn(s);
      events.push({ kind: 'nTurn', pid: s.turn });
      break;
    }

    // Wer dran ist, frei festlegen (falls die Reihenfolge durcheinandergeraten ist)
    case 'setTurn': {
      needPlay();
      const t = P(s, a.pid);
      if (!t || !s.seats.includes(t.id)) throw fail('Dieser Spieler spielt nicht mit.');
      s.turn = t.id;
      log(s, `${N}: ${t.name} ist jetzt dran`);
      events.push({ kind: 'nTurn', pid: s.turn });
      break;
    }

    case 'shout': {
      const text = String(a.text || 'Nö!').slice(0, 20);
      log(s, `${N} ruft „${text}“`);
      events.push({ kind: 'shout', name: N, text, color: me.color });
      break;
    }

    // Sieg eintragen (wer hat die Runde gewonnen?)
    case 'win': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      const t = P(s, a.pid);
      if (!t) throw fail('Diesen Spieler gibt es nicht.');
      t.wins++;
      s.phase = 'over';
      s.turn = null;
      log(s, `🏆 ${t.name} gewinnt Runde ${s.game}${t.id === pid ? '' : ` (eingetragen von ${N})`}`);
      s.game++;
      events.push({ kind: 'win', name: t.name, color: t.color });
      break;
    }

    // Runde abbrechen / neue Runde: alles einsammeln, zurück zum Austeilen
    case 'newRound': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (s.phase === 'play' && !me.host) throw fail('Eine laufende Runde kann nur der Host abbrechen.');
      collectAll(s);
      if (s.phase === 'play') s.game++;
      s.phase = 'setup';
      s.turn = null;
      s.seats = [];
      log(s, `${N} sammelt alle Karten ein und mischt`);
      events.push({ kind: 'nShuffle' });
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

    case 'kick': {
      needHost();
      const t = P(s, a.pid);
      if (!t) throw fail('Diesen Spieler gibt es nicht.');
      if (t.id === pid) throw fail('Du kannst dich nicht selbst entfernen.');
      if (s.turn === t.id) nextTurn(s);
      // Seine Handkarten kommen gemischt unter den Ziehstapel
      s.draw = [...shuffle(s.hands[t.id] || []), ...s.draw];
      s.players = s.players.filter((p) => p.id !== t.id);
      s.seats = s.seats.filter((id) => id !== t.id);
      delete s.hands[t.id];
      if (s.phase === 'play' && !s.seats.length) { s.phase = 'setup'; s.turn = null; }
      log(s, `${N} entfernt ${t.name} aus dem Raum`);
      events.push({ kind: 'kicked', pid: t.id });
      break;
    }

    default:
      throw fail('Unbekannte Aktion.');
  }
}

export function viewFor(s, deck, pid) {
  const top = s.undo && s.undo.length ? s.undo[s.undo.length - 1] : null;
  const card = (cid) => (cid ? { id: cid, ...s.cards[cid] } : null);
  const seats = s.seats || [];
  const total = Object.keys(s.cards).length;
  return {
    me: pid,
    kind: 'nope',
    deckId: s.deckId,
    started: s.started,
    game: s.game,
    phase: s.phase,
    turn: s.turn,
    defaultDeal: defaultDeal(s.players.length),
    maxDeal: Math.floor((total - 10) / Math.max(s.players.length, 1)),
    inGame: seats.includes(pid),
    players: s.players.map((p) => ({
      id: p.id, name: p.name, host: p.host, color: p.color, connected: p.connected, wins: p.wins,
      playing: seats.includes(p.id),
      handCount: (s.hands[p.id] || []).length,
    })),
    drawCount: s.draw.length,
    discardCount: s.discard.length,
    // oberste Karten der Ablage, unterste zuerst
    discard: s.discard.slice(-SHOW).map((e) => ({ ...card(e.cid), by: e.by })),
    lastPlay: s.lastPlay,
    hand: (s.hands[pid] || []).map(card),
    log: s.log.slice(-60),
    undo: top ? top.label : null,
  };
}
