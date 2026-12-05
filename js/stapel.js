// Aufbau-Stapel-Spiel ("Hochstapler") – Zustand, läuft nur beim Host.
// Bewusst schlanke Engine: austeilen, Karten auf die 4 Stapel in der Mitte legen (1 → 12),
// eigene Hilfsstapel, vom Nachziehstapel auf 5 auffüllen, Zug weitergeben, Zurück.
// Geprüft wird nur das Nötigste: auf einen Mittelstapel passt die nächste Zahl oder ein Joker.

import { rid } from './game.js';

const MAX_LOG = 100;
const UNDO_MAX = 80;
const HAND = 5;
const fail = (msg) => new Error(msg);
const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const SEAT_COLORS = ['#f08c00', '#4dabf7', '#69db7c', '#da77f2', '#ff8787', '#ffd43b'];

export const VARIANTS = {
  classic: { name: 'Classic', text: '144 Zahlenkarten (1–12, je 12×) und 18 Joker' },
};

export const RULES = [
  'Ziel: Als Erster den eigenen Spielerstapel komplett abbauen. Von ihm liegt immer die oberste Karte offen.',
  'In der Mitte gibt es bis zu 4 Stapel. Jeder beginnt mit einer 1 (oder einem Joker) und wird aufsteigend bis 12 gebaut. Liegt die 12, ist der Stapel fertig und verschwindet.',
  'Ein Joker (★) zählt als jede beliebige Zahl.',
  'Wer dran ist, zieht zuerst vom Nachziehstapel (Stapel in der Mitte antippen), bis er 5 Handkarten hat. Dann darf er beliebig viele Karten in die Mitte legen – von der Hand, von der Spielerstapel-Spitze oder von der Spitze eines eigenen Hilfsstapels.',
  'Wer alle Handkarten in der Mitte loswird, zieht sofort 5 neue und spielt weiter.',
  'Der Zug endet, indem man eine Handkarte auf einen der 4 eigenen Hilfsstapel legt. Dort ist jede Zahl erlaubt, aber nur die oberste Karte ist spielbar.',
  'Von Spielerstapel und Hilfsstapeln darf man nur in die Mitte legen – nie auf die Hand oder auf einen anderen Hilfsstapel.',
  'Spielerstapel: 30 Karten bei 2–4 Spielern, 20 Karten bei 5–6 Spielern (vor dem Austeilen frei wählbar). Ist der Nachziehstapel leer, werden die fertigen Mittelstapel neu gemischt.',
];

function log(s, text) {
  s.log.push({ n: ++s.seq, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}
const P = (s, pid) => s.players.find((p) => p.id === pid);
export const cardText = (k) => (!k ? 'leer' : k.j ? 'Joker' : String(k.n));
export const defaultStock = (n) => (n >= 5 ? 20 : 30);

export function createState(deck, deckId, variant) {
  const s = {
    kind: 'stapel', deckId, variant: VARIANTS[variant] ? variant : 'classic',
    started: false, finished: false, game: 1, seq: 0,
    players: [], cards: {}, drew: false, phase: 'setup', stockSize: null, starter: -1, turn: null, winner: null,
    draw: [], done: [], build: [[], [], [], []], stock: {}, hands: {}, side: {}, seats: [],
    log: [], undo: [],
  };
  const add = (card) => { let id; do id = rid(5); while (s.cards[id]); s.cards[id] = card; };
  for (let n = 1; n <= 12; n++) for (let i = 0; i < 12; i++) add({ n });
  for (let i = 0; i < 18; i++) add({ j: true });
  return s;
}

function emptySeat(s, pid) {
  s.stock[pid] = [];
  s.hands[pid] = [];
  s.side[pid] = [[], [], [], []];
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
  emptySeat(s, p.id);
  log(s, `${p.name} ${isHost ? 'hat den Raum erstellt' : 'ist beigetreten'}${s.phase === 'play' ? ' – spielt ab dem nächsten Spiel mit' : ''}`);
  return p;
}

export function setConnected(s, pid, on) {
  const p = P(s, pid);
  if (!p || p.connected === on) return;
  p.connected = on;
  log(s, `${p.name} ${on ? 'ist wieder da' : 'hat die Verbindung verloren'}`);
}

// Oberste Karte vom Nachziehstapel – ist er leer, werden die fertigen Mittelstapel neu gemischt.
function drawOne(s) {
  if (!s.draw.length && s.done.length) {
    s.draw = shuffle(s.done.splice(0));
    log(s, 'Der Nachziehstapel ist leer – die fertigen Stapel werden neu gemischt');
  }
  return s.draw.pop() || null;
}
function refill(s, pid) {
  const h = s.hands[pid];
  let n = 0;
  while (h.length < HAND) { const c = drawOne(s); if (!c) break; h.push(c); n++; }
  return n;
}

function nextTurn(s) {
  const seats = s.seats.filter((id) => P(s, id));
  if (!seats.length) { s.turn = null; return; }
  const i = seats.indexOf(s.turn);
  s.turn = seats[(i + 1) % seats.length];
  s.drew = false;
  log(s, `${P(s, s.turn).name} ist dran`);
}
// Muss der Spieler am Zug erst nachziehen? (Hand unter 5 und noch nicht gezogen)
function mustDraw(s, pid) {
  return s.phase === 'play' && s.turn === pid && !s.drew && (s.hands[pid] || []).length < HAND && (s.draw.length + s.done.length) > 0;
}

function deal(s, size) {
  const n = s.players.length;
  const max = Math.min(30, Math.floor((Object.keys(s.cards).length - n * HAND - 10) / Math.max(n, 1)));
  if (!(Number.isInteger(size) && size >= 1 && size <= max)) throw fail(`Spielerstapel: 1 bis ${max} Karten.`);
  const pool = shuffle(Object.keys(s.cards));
  s.seats = s.players.map((p) => p.id);
  for (const p of s.players) {
    emptySeat(s, p.id);
    s.stock[p.id] = pool.splice(0, size);
  }
  s.draw = pool;
  s.done = [];
  s.build = [[], [], [], []];
  s.stockSize = size;
  s.winner = null;
  s.finished = false;
  s.starter = ((s.starter ?? -1) + 1) % n;
  s.turn = s.players[s.starter].id;
  s.phase = 'play';
  s.drew = false;
  log(s, `Spiel ${s.game}: jeder bekommt ${size} Karten als Spielerstapel – ${P(s, s.turn).name} fängt an`);
}

// ---------- Zurück ----------
const SNAP = ['phase', 'drew', 'stockSize', 'starter', 'turn', 'winner', 'draw', 'done', 'build', 'stock', 'hands', 'side', 'seats', 'finished', 'game'];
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
    if (!s.stock[p.id]) emptySeat(s, p.id);
  }
}
const NOT_UNDOABLE = new Set(['undo', 'rename', 'start', 'kick']);

export function applyAction(s, deck, pid, a) {
  if (!Array.isArray(s.undo)) s.undo = [];
  if (!s.seats) s.seats = [];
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
  const needTurn = () => {
    if (s.phase !== 'play') throw fail('Gerade läuft kein Spiel.');
    if (s.turn !== pid) throw fail(`${P(s, s.turn)?.name || 'Jemand anderes'} ist dran.`);
  };

  switch (a && a.type) {
    case 'start': {
      needHost();
      if (!s.started) { s.started = true; log(s, 'Das Spiel beginnt – wählt die Größe der Spielerstapel'); }
      break;
    }

    case 'deal': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (s.phase === 'play') throw fail('Das Spiel läuft noch.');
      deal(s, Number(a.size));
      events.push({ kind: 'spDeal' });
      break;
    }

    // Vom Nachziehstapel auf 5 Handkarten auffüllen
    case 'draw': {
      needTurn();
      if (!mustDraw(s, pid)) throw fail(s.hands[pid].length >= HAND ? 'Du hast schon 5 Handkarten.' : (s.draw.length + s.done.length) ? 'Du hast schon gezogen.' : 'Es gibt keine Karten mehr zum Ziehen.');
      const got = refill(s, pid);
      s.drew = true;
      log(s, `${N} zieht ${got} ${got === 1 ? 'Karte' : 'Karten'}`);
      events.push({ kind: 'spDraw', pid });
      break;
    }

    // Karte in die Mitte: von der Hand, vom Spielerstapel oder von einem Hilfsstapel
    case 'play': {
      needTurn();
      if (mustDraw(s, pid)) throw fail('Zieh zuerst vom Nachziehstapel.');
      const bi = Number(a.to);
      const pile = s.build[bi];
      if (!pile) throw fail('Diesen Stapel gibt es nicht.');
      let cid, take;
      if (a.from === 'hand') {
        const h = s.hands[pid];
        const i = h.indexOf(a.cid);
        if (i < 0) throw fail('Diese Karte ist nicht (mehr) auf deiner Hand.');
        cid = a.cid; take = () => h.splice(i, 1);
      } else if (a.from === 'stock') {
        const st = s.stock[pid];
        if (!st.length) throw fail('Dein Spielerstapel ist leer.');
        cid = st[st.length - 1]; take = () => st.pop();
      } else if (a.from === 'side') {
        const sp = s.side[pid][Number(a.i)];
        if (!sp || !sp.length) throw fail('Dieser Hilfsstapel ist leer.');
        cid = sp[sp.length - 1]; take = () => sp.pop();
      } else throw fail('Woher kommt die Karte?');
      const k = s.cards[cid];
      const need = pile.length + 1;
      if (!k.j && k.n !== need) throw fail(need === 1 ? 'Ein Stapel beginnt mit einer 1 (oder einem Joker).' : `Hier passt nur eine ${need} (oder ein Joker).`);
      take();
      pile.push(cid);
      const from = a.from === 'stock' ? ' vom Spielerstapel' : a.from === 'side' ? ' vom Hilfsstapel' : '';
      log(s, `${N} legt ${k.j ? `Joker (als ${need})` : need}${from} in die Mitte`);
      events.push({ kind: 'spPlay', to: bi });
      if (pile.length === 12) {
        s.done.push(...pile.splice(0));
        log(s, `Stapel bis 12 fertig – er wird abgeräumt`);
        events.push({ kind: 'spDone', to: bi });
      }
      if (a.from === 'stock' && !s.stock[pid].length) {
        s.phase = 'over';
        s.finished = true;
        s.winner = pid;
        s.turn = null;
        me.wins++;
        log(s, `🏆 ${N} hat den Spielerstapel abgebaut und gewinnt!`);
        events.push({ kind: 'win', name: N, color: me.color });
        break;
      }
      if (!s.hands[pid].length) {
        s.drew = false;
        log(s, `${N} hat alle Handkarten gelegt und darf 5 neue ziehen`);
      }
      break;
    }

    // Zug beenden: Handkarte auf einen eigenen Hilfsstapel
    case 'discard': {
      needTurn();
      if (mustDraw(s, pid)) throw fail('Zieh zuerst vom Nachziehstapel.');
      const h = s.hands[pid];
      const i = h.indexOf(a.cid);
      if (i < 0) throw fail('Diese Karte ist nicht (mehr) auf deiner Hand.');
      const sp = s.side[pid][Number(a.i)];
      if (!sp) throw fail('Diesen Hilfsstapel gibt es nicht.');
      h.splice(i, 1);
      sp.push(a.cid);
      log(s, `${N} legt ${cardText(s.cards[a.cid])} auf Hilfsstapel ${Number(a.i) + 1} – Zug beendet`);
      nextTurn(s);
      events.push({ kind: 'spTurn', pid: s.turn });
      break;
    }

    // Für einen Spieler ohne Verbindung den Zug weitergeben (nur Host)
    case 'skipTurn': {
      needHost();
      if (s.phase !== 'play') throw fail('Gerade läuft kein Spiel.');
      const t = P(s, s.turn);
      if (!t || t.connected) throw fail('Das geht nur, wenn der Spieler keine Verbindung hat.');
      log(s, `${N} gibt den Zug von ${t.name} weiter`);
      nextTurn(s);
      events.push({ kind: 'spTurn', pid: s.turn });
      break;
    }

    case 'newGame': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (s.phase === 'play' && !me.host) throw fail('Ein laufendes Spiel kann nur der Host abbrechen.');
      s.game++;
      s.phase = 'setup';
      s.turn = null; s.winner = null; s.finished = false; s.drew = false;
      s.draw = []; s.done = []; s.build = [[], [], [], []]; s.seats = [];
      for (const p of s.players) emptySeat(s, p.id);
      log(s, `${N} startet Spiel ${s.game}`);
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
      const wasTurn = s.turn === t.id;
      if (wasTurn) nextTurn(s);
      // Karten des Spielers kommen zu den fertigen Stapeln (werden später neu gemischt)
      if (s.stock[t.id]) s.done.push(...s.stock[t.id], ...s.hands[t.id], ...s.side[t.id].flat());
      s.players = s.players.filter((p) => p.id !== t.id);
      s.seats = s.seats.filter((id) => id !== t.id);
      delete s.stock[t.id]; delete s.hands[t.id]; delete s.side[t.id];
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
  const last = (arr) => (arr && arr.length ? arr[arr.length - 1] : null);
  const seats = s.seats || [];
  return {
    me: pid,
    kind: 'stapel',
    deckId: s.deckId,
    variant: s.variant,
    started: s.started,
    finished: s.finished,
    game: s.game,
    phase: s.phase,
    turn: s.turn,
    winner: s.winner,
    stockSize: s.stockSize,
    defaultStock: defaultStock(s.players.length),
    maxStock: Math.min(30, Math.floor((Object.keys(s.cards).length - s.players.length * HAND - 10) / Math.max(s.players.length, 1))),
    inGame: seats.includes(pid),
    players: s.players.map((p) => ({
      id: p.id, name: p.name, host: p.host, color: p.color, connected: p.connected, wins: p.wins,
      playing: seats.includes(p.id),
      stockCount: (s.stock[p.id] || []).length,
      stockTop: card(last(s.stock[p.id])),
      handCount: (s.hands[p.id] || []).length,
      side: (s.side[p.id] || [[], [], [], []]).map((sp) => sp.map(card)),
    })),
    build: s.build.map((pl) => ({ count: pl.length, top: card(last(pl)) })),
    drawCount: s.draw.length,
    mustDraw: mustDraw(s, pid),
    doneCount: s.done.length,
    hand: (s.hands[pid] || []).map(card),
    log: s.log.slice(-60),
    undo: top ? top.label : null,
  };
}
