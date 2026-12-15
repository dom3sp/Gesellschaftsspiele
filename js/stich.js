// Stich-Ansage-Spiel ("Kaperfahrt") – Zustand, läuft nur beim Host.
// Bewusst ohne strenge Regel-Engine: Karten austeilen, Stiche ansagen, Karten ausspielen,
// Stich vergeben (mit Vorschlag), Spielblock mit automatischer Punktezählung, Zurück.
// Bei 2 Spielern spielt Lotta als dritter, neutraler Platz mit (ohne Ansage, ohne Punkte).

import { rid } from './game.js';

const MAX_LOG = 100;
const UNDO_MAX = 60;
const fail = (msg) => new Error(msg);
const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export const DUMMY = 'kuh';
export const DUMMY_NAME = 'Lotta';
const SEAT_COLORS = ['#f08c00', '#4dabf7', '#69db7c', '#da77f2', '#ff8787', '#ffd43b', '#38d9a9', '#a9e34b'];

// Farben: Schwarz (Piratenflagge) ist Trumpf
export const SUITS = {
  g: { name: 'Papagei', icon: '🦜' },
  y: { name: 'Schatztruhe', icon: '💰' },
  p: { name: 'Schatzkarte', icon: '🗺️' },
  b: { name: 'Piratenflagge', icon: '☠️' },
};
export const SPECIAL = {
  pirate: { name: 'Pirat', icon: '⚔️', count: 5 },
  escape: { name: 'Flucht', icon: '🏳️', count: 5 },
  mermaid: { name: 'Meerjungfrau', icon: '🧜‍♀️', count: 2 },
  tigress: { name: 'Seeräuberin', icon: '🎭', count: 1 },
  king: { name: 'Kapitän', icon: '👑', count: 1 },
};

export const RULES = [
  'Runde 1: jeder bekommt 1 Karte, Runde 2: 2 Karten usw. (die Anzahl kann man vor dem Austeilen auch frei wählen).',
  'Vor dem Ausspielen sagt jeder an, wie viele Stiche er machen will. Die Ansagen werden erst gezeigt, wenn alle angesagt haben.',
  'Jede Runde fängt ein anderer Spieler an (Lotta nie). Danach spielt jeder eine Karte – die Reihenfolge haltet ihr selbst ein, die Website gibt sie nicht vor. Wer den Stich bekommt, spielt als Nächstes aus.',
  'Farbe bedienen: Die erste Farbkarte bestimmt die Farbe. Wer sie hat, muss sie bedienen – Sonderkarten darf man aber immer spielen. Schwarz (Piratenflagge) ist Trumpf.',
  'Flucht (5×) verliert immer. Piraten (5×) schlagen alle Farbkarten und Meerjungfrauen. Meerjungfrauen (2×) schlagen alle Farbkarten und den Kapitän. Der Kapitän (1×) schlägt alles außer den Meerjungfrauen.',
  'Seeräuberin (1×): beim Ausspielen wählen – als Pirat oder als Flucht.',
  'Liegen Kapitän, Pirat und Meerjungfrau im selben Stich, gewinnt die Meerjungfrau. Bei mehreren gleichen Sonderkarten gewinnt die zuerst gespielte.',
  'Punkte: Ansage genau getroffen → 20 pro Stich. Daneben → –10 pro Stich Abweichung. 0 angesagt und geschafft → 10 × Kartenanzahl der Runde, sonst –10 × Kartenanzahl.',
  'Sonderpunkte: jede 14 im gewonnenen Stich +10, die schwarze 14 +20. Pirat holt Meerjungfrau +20, Meerjungfrau holt den Kapitän +40, Kapitän holt einen Piraten +30 (je Karte). Sie zählen nur, wenn die Ansage am Rundenende genau stimmt – sonst verfallen sie.',
  'Zu zweit spielt Lotta mit: Sie bekommt genauso viele Karten, ihre oberste Karte wird aufgedeckt, wenn sie an der Reihe ist. Sie sagt nichts an und bekommt keine Punkte – ihre Stiche fehlen einfach den anderen.',
];

function log(s, text) {
  s.log.push({ n: ++s.seq, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}
const P = (s, pid) => s.players.find((p) => p.id === pid);
const seatName = (s, id) => (id === DUMMY ? DUMMY_NAME : P(s, id)?.name || '?');

export function cardLabel(k, as) {
  if (k.k === 'suit') return `${SUITS[k.c].name} ${k.n}`;
  if (k.k === 'tigress' && as) return `Seeräuberin (als ${as === 'pirate' ? 'Pirat' : 'Flucht'})`;
  return SPECIAL[k.k].name;
}

export function createState(deck, deckId) {
  const s = {
    kind: 'stich', deckId, variant: 'classic', started: false, finished: false, game: 1, seq: 0,
    players: [], cards: {}, hands: {}, seats: [], phase: 'deal', round: 0, size: 0, dealer: -1, starter: -1,
    bids: {}, won: {}, bonus: {}, trick: [], leader: null, turn: null, lastTrick: null, sheet: [], nextSize: 1,
    log: [], undo: [],
  };
  const add = (card) => { let id; do id = rid(5); while (s.cards[id]); s.cards[id] = card; };
  for (const c of Object.keys(SUITS)) for (let n = 1; n <= 14; n++) add({ k: 'suit', c, n });
  for (const [k, d] of Object.entries(SPECIAL)) for (let i = 0; i < d.count; i++) add({ k, i: i + 1 }); // i = welches Bild (Pirat 1–5 …)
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
  log(s, `${p.name} ${isHost ? 'hat den Raum erstellt' : 'ist beigetreten'}${s.started && s.phase !== 'deal' ? ' – spielt ab der nächsten Runde mit' : ''}`);
  return p;
}

export function setConnected(s, pid, on) {
  const p = P(s, pid);
  if (!p || p.connected === on) return;
  p.connected = on;
  log(s, `${p.name} ${on ? 'ist wieder da' : 'hat die Verbindung verloren'}`);
}

// ---------- Wer gewinnt den Stich? (nur ein Vorschlag – vergeben wird per Knopf) ----------
// plays: [{ who, k: Karte, as }]
export function trickWinner(plays) {
  if (!plays.length) return null;
  const kind = (x) => (x.k.k === 'tigress' ? (x.as === 'escape' ? 'escape' : 'pirate') : x.k.k);
  const first = (t) => plays.find((x) => kind(x) === t);
  const king = first('king'), pirate = first('pirate'), mermaid = first('mermaid');
  if (king && mermaid) return mermaid.who;
  if (king) return king.who;
  if (pirate) return pirate.who;
  if (mermaid) return mermaid.who;
  const suits = plays.filter((x) => x.k.k === 'suit');
  if (!suits.length) return plays[0].who; // nur Fluchtkarten → wer ausgespielt hat
  const trumps = suits.filter((x) => x.k.c === 'b');
  const lead = suits[0].k.c;
  const pool = trumps.length ? trumps : suits.filter((x) => x.k.c === lead);
  return pool.reduce((best, x) => (x.k.n > best.k.n ? x : best)).who;
}

// ---------- Bonuspunkte (Sonderpunkte) ----------
// Sie zaehlen nur, wenn die Ansage am Rundenende genau getroffen wurde.
export const BONUS = {
  fourteen: 10,   // je 14 im Stich
  blackFourteen: 20, // die schwarze 14 (Piratenflagge) statt 10
  mermaidByPirate: 20, // Pirat holt eine Meerjungfrau
  kingByMermaid: 40,   // Meerjungfrau holt den Kapitaen
  pirateByKing: 30,    // Kapitaen holt einen Piraten
};

// Bonus fuer einen Stich: was hat der Gewinner mit dieser Karte eingesammelt?
// plays: [{ who, k: Karte, as }], winner: Platz, der den Stich bekommt
export function trickBonus(plays, winner) {
  const kind = (x) => (x.k.k === 'tigress' ? (x.as === 'escape' ? 'escape' : 'pirate') : x.k.k);
  const parts = [];
  let pts = 0;
  for (const x of plays) {
    if (x.k.k !== 'suit' || x.k.n !== 14) continue;
    const v = x.k.c === 'b' ? BONUS.blackFourteen : BONUS.fourteen;
    pts += v;
    parts.push(`${SUITS[x.k.c].name} 14 +${v}`);
  }
  const win = plays.find((x) => x.who === winner);
  if (win) {
    const wk = kind(win);
    if (wk === 'pirate') {
      const n = plays.filter((x) => kind(x) === 'mermaid').length;
      if (n) { pts += n * BONUS.mermaidByPirate; parts.push(`${n > 1 ? `${n}× ` : ''}Meerjungfrau +${n * BONUS.mermaidByPirate}`); }
    } else if (wk === 'mermaid') {
      if (plays.some((x) => kind(x) === 'king')) { pts += BONUS.kingByMermaid; parts.push(`Kapitän +${BONUS.kingByMermaid}`); }
    } else if (wk === 'king') {
      const n = plays.filter((x) => kind(x) === 'pirate').length;
      if (n) { pts += n * BONUS.pirateByKing; parts.push(`${n > 1 ? `${n}× ` : ''}Pirat +${n * BONUS.pirateByKing}`); }
    }
  }
  return { pts, parts };
}

// Punkte einer Runde für einen Spieler
export function roundPoints(bid, won, size) {
  if (bid === 0) return won === 0 ? 10 * size : -10 * size;
  return won === bid ? 20 * bid : -10 * Math.abs(won - bid);
}


function deal(s, size) {
  const seats = s.players.map((p) => p.id);
  if (s.players.length === 2) seats.push(DUMMY);
  const max = Math.floor(Object.keys(s.cards).length / seats.length);
  if (!(size >= 1 && size <= max)) throw fail(`Bei ${seats.length} Plätzen gehen 1 bis ${max} Karten pro Person.`);
  const pool = shuffle(Object.keys(s.cards));
  s.seats = seats;
  s.hands = {};
  for (const id of seats) s.hands[id] = pool.splice(0, size);
  for (const p of s.players) if (!s.hands[p.id]) s.hands[p.id] = [];
  s.round++;
  s.size = size;
  // Wer anfängt, wechselt jede Runde reihum zwischen den echten Spielern – Lotta fängt nie an.
  s.starter = ((s.starter ?? -1) + 1) % s.players.length;
  s.bids = {};
  s.won = Object.fromEntries(seats.map((id) => [id, 0]));
  s.bonus = Object.fromEntries(seats.map((id) => [id, 0]));
  s.trick = [];
  s.lastTrick = null;
  s.leader = s.players[s.starter].id;
  s.turn = null;
  s.phase = 'bid';
  log(s, `Runde ${s.round}: ${size} ${size === 1 ? 'Karte' : 'Karten'} für jeden${seats.includes(DUMMY) ? ' (Lotta spielt mit)' : ''} – jetzt Stiche ansagen`);
}

function finishRound(s, events) {
  const row = { round: s.round, size: s.size, cells: {} };
  const parts = [];
  for (const p of s.players) {
    if (!s.seats.includes(p.id)) continue;
    const bid = s.bids[p.id], won = s.won[p.id] || 0;
    const base = roundPoints(bid, won, s.size);
    // Sonderpunkte gibt es nur, wenn die Ansage genau stimmt – sonst verfallen sie.
    const gathered = s.bonus[p.id] || 0;
    const bonus = won === bid ? gathered : 0;
    row.cells[p.id] = { bid, won, pts: base + bonus, base, bonus, lost: gathered - bonus };
    parts.push(`${p.name} ${won}/${bid} → ${base > 0 ? '+' : ''}${base}${bonus ? ` +${bonus} Bonus` : ''}${gathered && !bonus ? ` (${gathered} Bonus verfallen)` : ''}`);
  }
  if (s.seats.includes(DUMMY)) row.dummy = s.won[DUMMY] || 0;
  s.sheet.push(row);
  s.phase = 'deal';
  s.turn = null;
  s.nextSize = Math.min(s.size + 1, Math.floor(Object.keys(s.cards).length / Math.max(s.seats.length, 3)));
  log(s, `Runde ${s.round} vorbei: ${parts.join(' · ')}${row.dummy != null ? ` · Lotta ${row.dummy} Stich${row.dummy === 1 ? '' : 'e'}` : ''}`);
  events.push({ kind: 'stRound', round: s.round });
}

export function totals(s) {
  const t = Object.fromEntries(s.players.map((p) => [p.id, 0]));
  for (const r of s.sheet) for (const [pid, c] of Object.entries(r.cells)) if (pid in t) t[pid] += c.pts;
  return t;
}

// ---------- Zurück ----------
const SNAP = ['hands', 'seats', 'phase', 'round', 'size', 'dealer', 'starter', 'bids', 'won', 'bonus', 'trick', 'leader', 'turn', 'lastTrick', 'sheet', 'nextSize', 'finished', 'game'];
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
const NOT_UNDOABLE = new Set(['undo', 'rename', 'start', 'kick']);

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
  const needStarted = () => { if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.'); };

  // Karte von einem Platz in den Stich legen
  const playFrom = (who, cid, as) => {
    const h = s.hands[who];
    const i = h.indexOf(cid);
    if (i < 0) throw fail('Diese Karte ist nicht (mehr) auf der Hand.');
    const k = s.cards[cid];
    if (k.k === 'tigress') {
      if (who === DUMMY) as = 'pirate';
      if (as !== 'pirate' && as !== 'escape') throw fail('Seeräuberin: als Pirat oder als Flucht spielen?');
    } else as = undefined;
    h.splice(i, 1);
    s.trick.push({ who, cid, as });
    log(s, `${who === DUMMY ? '🐮 Lotta deckt auf' : `${seatName(s, who)} spielt`}: ${cardLabel(k, as)}`);
    events.push({ kind: 'stPlay', who });
  };

  switch (a && a.type) {
    case 'start': {
      needHost();
      if (!s.started) { s.started = true; log(s, 'Das Spiel beginnt – wählt, wie viele Karten ausgeteilt werden'); }
      break;
    }

    case 'deal': {
      needStarted();
      if (s.phase !== 'deal') throw fail('Die Runde läuft noch.');
      if (s.finished) { s.finished = false; }
      deal(s, Number(a.size));
      break;
    }

    case 'bid': {
      needStarted();
      if (s.phase !== 'bid') throw fail('Gerade wird nicht angesagt.');
      if (!s.seats.includes(pid)) throw fail('Du spielst diese Runde nicht mit.');
      const n = Number(a.n);
      if (!(Number.isInteger(n) && n >= 0 && n <= s.size)) throw fail(`Ansage zwischen 0 und ${s.size}.`);
      const had = pid in s.bids;
      s.bids[pid] = n;
      const real = s.seats.filter((id) => id !== DUMMY);
      const all = real.every((id) => id in s.bids);
      log(s, `${N} ${had ? 'ändert die Ansage' : 'hat angesagt'}${all ? '' : ' (verdeckt)'}`);
      if (all) {
        s.phase = 'play';
        s.turn = null;
        log(s, `Alle haben angesagt: ${real.map((id) => `${seatName(s, id)} ${s.bids[id]}`).join(' · ')} – ${seatName(s, s.leader)} spielt aus`);
        events.push({ kind: 'stBids' });
      }
      break;
    }

    // Keine feste Reihenfolge: jeder Platz legt eine Karte pro Stich, wann er will.
    case 'play': {
      needStarted();
      if (s.phase !== 'play') throw fail(s.phase === 'bid' ? 'Erst sagen alle ihre Stiche an.' : 'Gerade wird nicht gespielt.');
      if (!s.seats.includes(pid)) throw fail('Du spielst diese Runde nicht mit.');
      if (s.trick.some((x) => x.who === pid)) throw fail('Du hast in diesem Stich schon eine Karte gelegt.');
      playFrom(pid, a.cid, a.as);
      break;
    }

    case 'dummy': {
      needStarted();
      if (s.phase !== 'play' || !s.seats.includes(DUMMY)) throw fail('Gerade kann Lotta nicht spielen.');
      if (s.trick.some((x) => x.who === DUMMY)) throw fail('Lotta hat in diesem Stich schon eine Karte gelegt.');
      const h = s.hands[DUMMY];
      if (!h.length) throw fail('Lotta hat keine Karten mehr.');
      playFrom(DUMMY, h[0]);
      void N;
      break;
    }

    case 'take': {
      needStarted();
      if (s.phase !== 'play') throw fail('Gerade wird nicht gespielt.');
      if (s.trick.length < s.seats.length) throw fail('Es haben noch nicht alle eine Karte gespielt.');
      const who = a.who;
      if (!s.seats.includes(who)) throw fail('Diesen Platz gibt es nicht.');
      s.won[who] = (s.won[who] || 0) + 1;
      const plays = s.trick.map((x) => ({ who: x.who, as: x.as, k: s.cards[x.cid] }));
      const bon = trickBonus(plays, who);
      if (bon.pts) {
        s.bonus[who] = (s.bonus[who] || 0) + bon.pts;
        log(s, `⭐ Bonus für ${seatName(s, who)}: ${bon.parts.join(', ')} = +${bon.pts}`);
      }
      s.lastTrick = { cards: s.trick, who, bonus: bon.pts, bonusParts: bon.parts };
      s.trick = [];
      s.leader = who;
      log(s, `🏴 Der Stich geht an ${seatName(s, who)}${who === DUMMY ? ' 🐮' : ''} (${s.won[who]} ${s.won[who] === 1 ? 'Stich' : 'Stiche'})`);
      events.push({ kind: 'stTake', who });
      if (s.seats.every((id) => !s.hands[id].length)) finishRound(s, events);
      break;
    }

    case 'newGame': {
      needStarted();
      s.game++;
      s.round = 0; s.sheet = []; s.phase = 'deal'; s.nextSize = 1; s.starter = -1;
      s.hands = Object.fromEntries(s.players.map((p) => [p.id, []]));
      s.seats = []; s.trick = []; s.turn = null; s.bids = {}; s.won = {}; s.bonus = {}; s.lastTrick = null; s.finished = false;
      log(s, `${N} startet Spiel ${s.game}`);
      break;
    }

    case 'endGame': {
      needStarted();
      if (s.phase !== 'deal' || !s.sheet.length) throw fail('Erst die laufende Runde zu Ende spielen.');
      const t = totals(s);
      const best = Math.max(...s.players.map((p) => t[p.id]));
      const winners = s.players.filter((p) => t[p.id] === best);
      for (const w of winners) w.wins++;
      s.finished = true;
      const names = winners.map((w) => w.name).join(' & ');
      events.push({ kind: 'win', name: names, color: winners[0].color });
      log(s, `🏆 ${names} ${winners.length > 1 ? 'gewinnen' : 'gewinnt'} mit ${best} Punkten`);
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
      s.players = s.players.filter((p) => p.id !== t.id);
      delete s.hands[t.id];
      if (s.seats.includes(t.id)) {
        // laufende Runde abbrechen – sonst stimmt die Reihenfolge nicht mehr
        s.seats = []; s.trick = []; s.turn = null; s.phase = 'deal'; s.bids = {}; s.won = {}; s.bonus = {};
        for (const p of s.players) s.hands[p.id] = [];
        s.round = Math.max(0, s.round - 1);
        s.starter = Math.max(-1, Math.min(s.starter ?? -1, s.players.length - 1) - 1);
        log(s, `${N} entfernt ${t.name} – die Runde wird neu ausgeteilt`);
      } else log(s, `${N} entfernt ${t.name} aus dem Raum`);
      events.push({ kind: 'kicked', pid: t.id });
      break;
    }

    default:
      throw fail('Unbekannte Aktion.');
  }
}

export function viewFor(s, deck, pid) {
  const top = s.undo && s.undo.length ? s.undo[s.undo.length - 1] : null;
  const card = (cid) => ({ id: cid, ...s.cards[cid] });
  const real = s.seats.filter((id) => id !== DUMMY);
  const bidsOpen = s.phase !== 'bid';
  const plays = s.trick.map((x) => ({ who: x.who, as: x.as, k: s.cards[x.cid] }));
  const seatView = (id) => ({
    id, name: seatName(s, id), dummy: id === DUMMY,
    color: id === DUMMY ? '#f8f9fa' : P(s, id)?.color,
    count: (s.hands[id] || []).length,
    bid: id === DUMMY ? null : (bidsOpen || id === pid ? (s.bids[id] ?? null) : null),
    hasBid: id in s.bids,
    won: s.won[id] || 0,
  });
  return {
    me: pid,
    kind: 'stich',
    deckId: s.deckId,
    variant: 'classic',
    started: s.started,
    finished: s.finished,
    game: s.game,
    round: s.round,
    size: s.size,
    nextSize: s.nextSize,
    maxSize: Math.floor(Object.keys(s.cards).length / Math.max(s.players.length === 2 ? 3 : s.players.length, 1)),
    phase: s.phase,
    turn: s.turn,
    leader: s.leader,
    starter: s.players[s.starter]?.id || null,
    played: s.trick.map((x) => x.who),
    seats: s.seats.map(seatView),
    inRound: s.seats.includes(pid),
    allBid: real.length > 0 && real.every((id) => id in s.bids),
    players: s.players.map((p) => ({ id: p.id, name: p.name, host: p.host, color: p.color, connected: p.connected, wins: p.wins })),
    hand: (s.hands[pid] || []).map(card),
    trick: s.trick.map((x) => ({ who: x.who, as: x.as, ...card(x.cid) })),
    suggest: s.trick.length === s.seats.length && s.seats.length ? trickWinner(plays) : null,
    bonus: s.bonus || {},
    lastTrick: s.lastTrick ? { who: s.lastTrick.who, bonus: s.lastTrick.bonus || 0, bonusParts: s.lastTrick.bonusParts || [], cards: s.lastTrick.cards.map((x) => ({ who: x.who, as: x.as, ...card(x.cid) })) } : null,
    sheet: s.sheet,
    totals: totals(s),
    log: s.log.slice(-60),
    undo: top ? top.label : null,
  };
}
