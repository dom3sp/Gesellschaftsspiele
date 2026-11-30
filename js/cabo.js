// Verdeckte-Karten-Spiel ("Tiefstapler") – Zustand, läuft nur beim Host.
// Bewusst ohne strenge Regel-Engine: nur die Karten-Grundlage wie am echten Tisch
// (ziehen, anschauen, tauschen, ablegen, aufdecken) plus Zurück und Punktezählung.

import { rid } from './game.js';

const MAX_LOG = 100;
const UNDO_MAX = 40;
const fail = (msg) => new Error(msg);
const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const SEAT_COLORS = ['#f08c00', '#4dabf7', '#69db7c', '#da77f2', '#ff8787', '#ffd43b'];
// Sonderkarten (die Zahl zählt trotzdem)
export const POWER = { 7: 'PEEK', 8: 'PEEK', 9: 'SPY', 10: 'SPY', 11: 'SWAP', 12: 'SWAP' };
export const POWER_TEXT = {
  PEEK: 'Eine eigene Karte anschauen',
  SPY: 'Eine Karte eines Mitspielers anschauen',
  SWAP: 'Eine eigene Karte mit einer fremden tauschen (ohne anzuschauen)',
};
export const RULES = [
  'Ziel: am Ende der Runde eine möglichst niedrige Kartensumme vor sich liegen haben.',
  'Jeder bekommt 4 verdeckte Karten. Zu Beginn darf jeder 2 davon anschauen.',
  'Wer dran ist, zieht eine Karte vom Nachziehstapel (nur du siehst sie) und tauscht sie gegen eine eigene Karte – die alte kommt offen auf die Ablage – oder legt sie direkt ab.',
  'Statt zu ziehen kann man auch die oberste Karte der Ablage nehmen und gegen eine eigene tauschen.',
  'Wird eine 7 oder 8 (PEEK) direkt abgelegt, darf man eine eigene Karte anschauen. 9 oder 10 (SPY): eine fremde Karte anschauen. 11 oder 12 (SWAP): eine eigene mit einer fremden Karte blind tauschen.',
  'Mehrere gleiche Karten darf man gemeinsam gegen eine gezogene tauschen. Lag man falsch, nimmt man sie zurück und eine Strafkarte dazu.',
  'Wer glaubt, die niedrigste Summe zu haben, ruft „Stopp!“. Alle anderen haben noch einen Zug, dann wird aufgedeckt.',
  'Punkte: Jeder bekommt seine Kartensumme. Der Rufer bekommt 0, wenn er die niedrigste (oder gleich niedrige) Summe hat – sonst seine Summe + 10. Genau 100 Punkte → zurück auf 50. Ab über 100 ist das Spiel vorbei: die wenigsten Punkte gewinnen.',
];

function log(s, text) {
  s.log.push({ n: ++s.seq, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}
const P = (s, pid) => s.players.find((p) => p.id === pid);

export function createState(deck, deckId) {
  const s = {
    kind: 'cabo', deckId, variant: 'classic', started: false, finished: false, game: 1, round: 0, seq: 0,
    players: [], cards: {}, deck: [], discard: [], slots: {}, drawn: {}, drawnPublic: {}, up: {}, peek: {},
    caller: null, revealed: false, sums: null, scores: {}, turn: null, starter: 0, log: [], undo: [],
  };
  for (let v = 0; v <= 13; v++) {
    const n = v === 0 || v === 13 ? 2 : 4;
    for (let k = 0; k < n; k++) { let id; do id = rid(5); while (s.cards[id]); s.cards[id] = v; }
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
  s.slots[p.id] = [];
  s.scores[p.id] = 0;
  log(s, `${p.name} ${isHost ? 'hat den Raum erstellt' : 'ist beigetreten'}`);
  if (s.started && !s.revealed) {
    for (let k = 0; k < 4; k++) { const c = drawTop(s); if (c) s.slots[p.id].push(c); }
    log(s, `${p.name} bekommt 4 Karten`);
  }
  return p;
}

export function setConnected(s, pid, on) {
  const p = P(s, pid);
  if (!p || p.connected === on) return;
  p.connected = on;
  log(s, `${p.name} ${on ? 'ist wieder da' : 'hat die Verbindung verloren'}`);
}

function drawTop(s) {
  if (!s.deck.length && s.discard.length > 1) {
    const top = s.discard.pop();
    s.deck = shuffle(s.discard.splice(0));
    s.discard = [top];
    log(s, 'Der Nachziehstapel ist leer – die Ablage wird neu gemischt');
  }
  return s.deck.pop() || null;
}

function newRound(s) {
  s.round++;
  s.deck = shuffle(Object.keys(s.cards));
  s.discard = [];
  s.up = {};
  s.peek = {};
  s.drawn = {};
  s.drawnPublic = {};
  s.caller = null;
  s.revealed = false;
  s.sums = null;
  for (const p of s.players) {
    s.slots[p.id] = [];
    for (let k = 0; k < 4; k++) s.slots[p.id].push(s.deck.pop());
  }
  s.discard.push(s.deck.pop());
  s.turn = s.players[s.starter % s.players.length].id;
  s.undo = [];
  log(s, `Runde ${s.round}: jeder hat 4 verdeckte Karten – schaut euch 2 davon an. ${P(s, s.turn).name} fängt an.`);
}

const nextTurn = (s, pid) => {
  const i = s.players.findIndex((p) => p.id === pid);
  s.turn = s.players[(i + 1) % s.players.length].id;
};
// Anschauen-Markierungen für einen Platz entfernen (z. B. nach Tausch)
function clearPeeks(s, owner, idx) {
  for (const k of Object.keys(s.peek)) s.peek[k] = (s.peek[k] || []).filter((x) => !(x.owner === owner && x.idx === idx));
}

// ---------- Zurück ----------
const SNAP = ['deck', 'discard', 'slots', 'drawn', 'drawnPublic', 'up', 'caller', 'revealed', 'sums', 'scores', 'turn', 'finished', 'round', 'starter'];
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
    if (!s.slots[p.id]) s.slots[p.id] = [];
    if (!(p.id in s.scores)) s.scores[p.id] = 0;
  }
  s.peek = {};
}
const NOT_UNDOABLE = new Set(['undo', 'peek', 'unpeek', 'rename', 'start', 'kick', 'shout']);

export function applyAction(s, deck, pid, a) {
  if (!Array.isArray(s.undo)) s.undo = [];
  s.lastEvents = [];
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
  applyInner(s, deck, pid, a);
  if (undoable && s.seq !== seqBefore) {
    const entry = s.log.find((e) => e.n === seqBefore + 1) || s.log[s.log.length - 1];
    s.undo.push({ pid, snap, label: entry.text });
    if (s.undo.length > UNDO_MAX) s.undo.splice(0, s.undo.length - UNDO_MAX);
  }
  return { events: s.lastEvents };
}

function applyInner(s, deck, pid, a) {
  const me = P(s, pid);
  if (!me) throw fail('Unbekannter Spieler.');
  const N = me.name;
  const needHost = () => { if (!me.host) throw fail('Das darf nur der Host.'); };
  const needRound = () => { if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.'); if (s.revealed) throw fail('Die Runde ist aufgedeckt – startet die nächste Runde.'); };
  const slotRef = (r) => {
    const owner = P(s, r && r.owner);
    const idx = Number(r && r.idx);
    if (!owner || !(idx >= 0) || !s.slots[owner.id] || s.slots[owner.id][idx] == null) throw fail('Diese Karte gibt es nicht (mehr).');
    return { owner, idx, cid: s.slots[owner.id][idx] };
  };
  const where = (r) => (r.owner.id === pid ? `eigene Karte ${r.idx + 1}` : `Karte ${r.idx + 1} von ${r.owner.name}`);
  const val = (cid) => s.cards[cid];

  switch (a && a.type) {
    case 'start': {
      needHost();
      if (!s.started) { s.started = true; newRound(s); }
      break;
    }

    case 'draw': {
      needRound();
      if (s.drawn[pid]) throw fail('Du hast schon eine Karte gezogen.');
      const c = drawTop(s);
      if (!c) throw fail('Keine Karten mehr im Stapel.');
      s.drawn[pid] = c;
      s.drawnPublic[pid] = false;
      log(s, `${N} zieht eine Karte`);
      s.lastEvents.push({ kind: 'cdraw', by: pid, from: 'deck' });
      break;
    }

    case 'takeDiscard': {
      needRound();
      if (s.drawn[pid]) throw fail('Du hast schon eine Karte in der Hand.');
      if (!s.discard.length) throw fail('Die Ablage ist leer.');
      const c = s.discard.pop();
      s.drawn[pid] = c;
      s.drawnPublic[pid] = true;
      log(s, `${N} nimmt die ${val(c)} von der Ablage`);
      s.lastEvents.push({ kind: 'cdraw', by: pid, from: 'discard' });
      break;
    }

    case 'discardDrawn': {
      needRound();
      const c = s.drawn[pid];
      if (!c) throw fail('Du hast keine gezogene Karte.');
      delete s.drawn[pid];
      delete s.drawnPublic[pid];
      s.discard.push(c);
      const pw = POWER[val(c)];
      log(s, `${N} legt die ${val(c)} ab${pw && !a.noPower ? ` – ${pw}: ${POWER_TEXT[pw]}` : ''}`);
      s.lastEvents.push({ kind: 'cplay', by: pid, v: val(c) });
      if (s.turn === pid) nextTurn(s, pid);
      break;
    }

    case 'replace': {
      // gezogene Karte gegen eine (oder mehrere gleiche) eigene Karte(n) tauschen
      needRound();
      const c = s.drawn[pid];
      if (!c) throw fail('Du hast keine gezogene Karte.');
      const idxs = [...new Set((Array.isArray(a.idxs) ? a.idxs : [a.idx]).map(Number))];
      const refs = idxs.map((i) => slotRef({ owner: pid, idx: i }));
      if (!refs.length) throw fail('Wähle eine eigene Karte.');
      const old = refs.map((r) => r.cid);
      for (const r of refs) { clearPeeks(s, pid, r.idx); delete s.up[r.cid]; }
      s.slots[pid][refs[0].idx] = c;
      for (const r of refs.slice(1)) s.slots[pid][r.idx] = null;
      delete s.drawn[pid];
      delete s.drawnPublic[pid];
      s.discard.push(...old);
      const vals = old.map(val);
      const same = vals.every((x) => x === vals[0]);
      log(s, `${N} tauscht ${refs.length > 1 ? `${refs.length} Karten` : `Karte ${refs[0].idx + 1}`} gegen die gezogene und legt ${vals.join(' + ')} ab${refs.length > 1 && !same ? ' – die passen nicht zusammen! (Zurück + Strafkarte)' : ''}`);
      s.lastEvents.push({ kind: 'cplay', by: pid, v: vals[vals.length - 1] });
      s.lastEvents.push({ kind: 'creplace', by: pid, idx: refs[0].idx });
      if (s.turn === pid) nextTurn(s, pid);
      break;
    }

    case 'toDiscard': {
      // eine Karte vom Tisch direkt auf die Ablage (z. B. passende Karte abwerfen)
      needRound();
      const r = slotRef(a);
      clearPeeks(s, r.owner.id, r.idx);
      delete s.up[r.cid];
      s.slots[r.owner.id][r.idx] = null;
      s.discard.push(r.cid);
      log(s, `${N} legt ${where(r)} auf die Ablage: ${val(r.cid)}`);
      s.lastEvents.push({ kind: 'cplay', by: pid, v: val(r.cid) });
      break;
    }

    case 'penalty': {
      needRound();
      const c = drawTop(s);
      if (!c) throw fail('Keine Karten mehr im Stapel.');
      const empty = s.slots[pid].indexOf(null);
      if (empty >= 0) s.slots[pid][empty] = c; else s.slots[pid].push(c);
      log(s, `${N} nimmt eine Strafkarte (verdeckt)`);
      break;
    }

    case 'peek': {
      needRound();
      const r = slotRef(a);
      const list = (s.peek[pid] = s.peek[pid] || []);
      if (!list.some((x) => x.owner === r.owner.id && x.idx === r.idx)) list.push({ owner: r.owner.id, idx: r.idx });
      log(s, `👀 ${N} schaut sich ${where(r)} an`);
      s.lastEvents.push({ kind: 'cpeek', by: pid, owner: r.owner.id, idx: r.idx });
      break;
    }

    case 'unpeek': {
      s.peek[pid] = [];
      break;
    }

    case 'swap': {
      needRound();
      const x = slotRef(a.a), y = slotRef(a.b);
      if (x.owner.id === y.owner.id && x.idx === y.idx) throw fail('Zwei verschiedene Karten wählen.');
      s.slots[x.owner.id][x.idx] = y.cid;
      s.slots[y.owner.id][y.idx] = x.cid;
      clearPeeks(s, x.owner.id, x.idx);
      clearPeeks(s, y.owner.id, y.idx);
      log(s, `🔄 ${N} tauscht ${where(x)} mit ${where(y)}`);
      s.lastEvents.push({ kind: 'cswap', by: pid, a: { owner: x.owner.id, idx: x.idx }, b: { owner: y.owner.id, idx: y.idx } });
      break;
    }

    case 'flip': {
      needRound();
      const r = slotRef(a);
      if (s.up[r.cid]) delete s.up[r.cid]; else s.up[r.cid] = true;
      log(s, s.up[r.cid] ? `${N} deckt ${where(r)} auf: ${val(r.cid)}` : `${N} dreht ${where(r)} wieder um`);
      break;
    }

    case 'passTurn': {
      needRound();
      const t = s.turn || pid;
      nextTurn(s, t);
      log(s, `${P(s, s.turn).name} ist dran`);
      break;
    }

    case 'call': {
      needRound();
      if (s.caller) throw fail(`${P(s, s.caller).name} hat schon „Stopp!“ gerufen.`);
      s.caller = pid;
      log(s, `📣 ${N} ruft „Stopp!“ – alle anderen haben noch einen Zug`);
      s.lastEvents.push({ kind: 'shout', pid, name: N, color: me.color, text: 'Stopp!' });
      if (s.turn === pid) nextTurn(s, pid);
      break;
    }

    case 'reveal': {
      needRound();
      // gezogene, noch nicht abgelegte Karten zurück auf die Ablage
      for (const [who, c] of Object.entries(s.drawn)) if (c) s.discard.push(c);
      s.drawn = {};
      s.drawnPublic = {};
      s.revealed = true;
      s.peek = {};
      const sums = {};
      for (const p of s.players) sums[p.id] = s.slots[p.id].filter((c) => c != null).reduce((n, c) => n + val(c), 0);
      const low = Math.min(...Object.values(sums));
      const pts = {};
      for (const p of s.players) {
        if (p.id === s.caller) pts[p.id] = sums[p.id] <= low ? 0 : sums[p.id] + 10;
        else pts[p.id] = sums[p.id];
      }
      const lines = [];
      for (const p of s.players) {
        let total = s.scores[p.id] + pts[p.id];
        let note = '';
        if (total === 100) { total = 50; note = ' (genau 100 → 50!)'; }
        s.scores[p.id] = total;
        lines.push(`${p.name} ${sums[p.id]}${p.id === s.caller ? (pts[p.id] === 0 ? ' → 0 (Stopp geschafft)' : ' → +10 (Stopp verpasst)') : ''}${note}`);
      }
      s.sums = { sums, pts };
      log(s, `Aufgedeckt! ${lines.join(' · ')}`);
      const over = s.players.filter((p) => s.scores[p.id] > 100);
      if (over.length) {
        const best = Math.min(...s.players.map((p) => s.scores[p.id]));
        const winners = s.players.filter((p) => s.scores[p.id] === best);
        for (const w of winners) w.wins++;
        s.finished = true;
        const names = winners.map((w) => w.name).join(' & ');
        s.lastEvents.push({ kind: 'win', name: names, color: winners[0].color });
        log(s, `🏆 Spiel vorbei (${over.map((p) => p.name).join(', ')} über 100) – ${names} ${winners.length > 1 ? 'gewinnen' : 'gewinnt'} mit ${best} Punkten`);
      }
      break;
    }

    case 'nextRound': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (s.finished) { s.finished = false; s.game++; for (const p of s.players) s.scores[p.id] = 0; s.round = 0; log(s, `${N} startet Spiel ${s.game}`); }
      s.starter = (s.starter + 1) % s.players.length;
      newRound(s);
      break;
    }

    case 'shout': {
      const text = String(a.text || '').trim().slice(0, 30);
      if (!text) break;
      s.lastEvents.push({ kind: 'shout', pid, name: N, color: me.color, text });
      log(s, `${N} ruft: „${text}“`);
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

    case 'resetScores': {
      needHost();
      for (const p of s.players) { s.scores[p.id] = 0; p.wins = 0; }
      log(s, `${N} setzt alle Punkte und Siege auf 0`);
      break;
    }

    case 'kick': {
      needHost();
      const t = P(s, a.pid);
      if (!t) throw fail('Diesen Spieler gibt es nicht.');
      if (t.id === pid) throw fail('Du kannst dich nicht selbst entfernen.');
      s.discard.unshift(...(s.slots[t.id] || []).filter((c) => c != null));
      if (s.drawn[t.id]) s.discard.unshift(s.drawn[t.id]);
      delete s.slots[t.id]; delete s.drawn[t.id]; delete s.scores[t.id]; delete s.peek[t.id];
      if (s.turn === t.id) nextTurn(s, t.id);
      s.players = s.players.filter((p) => p.id !== t.id);
      s.lastEvents.push({ kind: 'kicked', pid: t.id });
      log(s, `${N} entfernt ${t.name} aus dem Raum`);
      break;
    }

    default:
      throw fail('Unbekannte Aktion.');
  }
}

export function viewFor(s, deck, pid) {
  const mine = s.peek[pid] || [];
  const peekers = {};
  for (const [who, list] of Object.entries(s.peek)) for (const x of list || []) (peekers[`${x.owner}:${x.idx}`] = peekers[`${x.owner}:${x.idx}`] || []).push(who);
  const top = s.undo && s.undo.length ? s.undo[s.undo.length - 1] : null;
  return {
    me: pid,
    kind: 'cabo',
    deckId: s.deckId,
    variant: 'classic',
    started: s.started,
    finished: s.finished,
    game: s.game,
    round: s.round,
    turn: s.turn,
    caller: s.caller,
    revealed: s.revealed,
    sums: s.sums,
    players: s.players.map((p) => ({
      id: p.id, name: p.name, host: p.host, color: p.color, connected: p.connected, wins: p.wins, score: s.scores[p.id] || 0,
      slots: (s.slots[p.id] || []).map((c, idx) => {
        if (c == null) return null;
        const open = s.revealed || !!s.up[c];
        const peeked = mine.some((x) => x.owner === p.id && x.idx === idx);
        return { v: open || peeked ? s.cards[c] : null, up: open, peeked, peekers: peekers[`${p.id}:${idx}`] || [] };
      }),
      hasDrawn: !!s.drawn[p.id],
      drawnV: s.drawn[p.id] && (p.id === pid || s.drawnPublic[p.id]) ? s.cards[s.drawn[p.id]] : null,
    })),
    deckCount: s.deck.length,
    discardTop: s.discard.length ? s.cards[s.discard[s.discard.length - 1]] : null,
    discardCount: s.discard.length,
    log: s.log.slice(-60),
    undo: top ? top.label : null,
  };
}
