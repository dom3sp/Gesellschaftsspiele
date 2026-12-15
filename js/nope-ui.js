// Oberfläche für das Ablege-Kartenspiel "Nö!": runder Tisch – Mitspieler oben, in der Mitte Ziehstapel
// und Ablage, unten groß deine Hand. Keine Regelprüfung: antippen = auswählen (mehrere möglich, Reihenfolge
// zählt), dann auf die Ablage tippen oder ziehen. Durchblick-Karten (Auge) liegen auf der Ablage nach unten
// versetzt, damit man die Karte darunter sieht – die gilt dann weiter.
import { q, esc, modal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
import { cardText, COLOR_NAMES } from './nope.js';

let C = null; // { ui, act, copyLink, leave, openRename }
export function initNopeUI(ctx) { C = ctx; }

let sel = [];          // gewählte Handkarten (in Reihenfolge)
let dealPick = null;   // gewählte Kartenzahl fürs Austeilen (lokal)
let order = [];        // eigene Reihenfolge der Handkarten (nur lokal)

export function onNopeEvent(ev) {
  if (!C || !C.ui.view || C.ui.view.kind !== 'nope') return;
  const me = C.ui.view.me;
  if (ev.kind === 'nPlay') {
    setTimeout(() => pop('.npdisc'), 30);
    if (ev.eye) toast('👁 Durchblick – die Karte darunter gilt nochmal!');
  }
  if (ev.kind === 'nDraw') setTimeout(() => pop('.npdraw'), 30);
  if (ev.kind === 'nShuffle' || ev.kind === 'nDeal') setTimeout(() => shuffleFx(), 30);
  if (ev.kind === 'nTurn' && ev.pid === me) toast('Du bist dran!');
}
function pop(selector) {
  const el = q(selector);
  if (!el) return;
  el.classList.remove('nppop');
  void el.offsetWidth;
  el.classList.add('nppop');
}
function shuffleFx() {
  const el = q('.npdraw');
  if (!el) return;
  el.classList.remove('npshuf');
  void el.offsetWidth;
  el.classList.add('npshuf');
}

// ---------- Karten ----------
const COL = { r: '#e03131', y: '#f5b100', g: '#2f9e44', b: '#1c7ed6' };
const EYE = '<svg viewBox="0 0 60 36" class="npeye" aria-hidden="true"><path d="M2 18C12 4 48 4 58 18C48 32 12 32 2 18Z" fill="#fff" stroke="currentColor" stroke-width="4"/><circle cx="30" cy="18" r="10" fill="currentColor"/><circle cx="34" cy="14" r="3.5" fill="#fff"/></svg>';

function faceStyle(c) {
  const cs = (c.c || []).map((x) => COL[x] || '#888');
  if (c.k === 'joker' || (c.k === 'num' && !cs.length)) return `background:conic-gradient(${COL.r} 0 25%, ${COL.y} 0 50%, ${COL.g} 0 75%, ${COL.b} 0)`;
  if (cs.length >= 2) return `background:linear-gradient(135deg, ${cs[0]} 0 50%, ${cs[1]} 50% 100%);--nc:${cs[0]}`;
  if (cs.length === 1) return `background:${cs[0]};--nc:${cs[0]}`;
  return '';
}

export function cardHtml(c, o = {}) {
  const cls = ['nk'];
  if (o.cls) cls.push(o.cls);
  if (!c) {
    const back = C.ui.deck.back;
    return back
      ? `<div class="${cls.join(' ')} back img"><img src="${esc(C.ui.deck.base + back)}" alt="" draggable="false"></div>`
      : `<div class="${cls.join(' ')} back"><span class="nkb">NÖ!</span></div>`;
  }
  cls.push(`nk-${c.k}`);
  const attr = `${o.attr || ''} title="${esc(cardText(c))}"`;
  if (c.img) return `<div class="${cls.join(' ')} img"${attr}><img src="${esc(C.ui.deck.base + c.img)}" alt="" draggable="false"></div>`;
  let inner = '';
  if (c.k === 'num') inner = `<span class="nkc">${c.n}</span><span class="nkmid"><b>${c.n}</b></span><span class="nkc nkc2">${c.n}</span>`;
  else if (c.k === 'joker') inner = `<span class="nkmid"><b>★</b></span><span class="nklab">Joker</span>`;
  else if (c.k === 'eye') inner = `<span class="nkmid eye">${EYE}</span><span class="nklab">Durchblick</span>`;
  else if (c.k === 'reset') inner = `<span class="nkmid"><b>↻</b></span><span class="nklab">Neustart</span>`;
  else if (c.k === 'pick') inner = `<span class="nkmid"><b>☝</b></span><span class="nkpick">1 · 2 · 3</span><span class="nklab">Auswahl</span>`;
  return `<div class="${cls.join(' ')}" style="${faceStyle(c)}"${attr}>${inner}</div>`;
}
const slotHtml = (t = '') => `<div class="nk slot">${t}</div>`;

// ---------- Aufbau ----------
function skeleton() {
  return `
  <div id="game" class="game nope-game">
    <header class="topbar">
      <button id="codeBtn" class="room-code" title="Einladungslink kopieren">Raum <b></b></button>
      <span id="deckName" class="deck-name"></span>
      <span class="spacer"></span>
      <button id="undoBtn" class="btn small undo" data-act="undo">↶ Zurück</button>
      <button class="btn ghost small" data-act="log">Verlauf</button>
      <button class="btn ghost small" data-act="menu">Menü</button>
    </header>
    <div id="status" class="status" hidden>Verbindung unterbrochen – verbinde neu …</div>
    <div class="xbody">
      <div class="xmain npmain">
        <div class="npfelt">
          <section id="npopps" class="npopps"></section>
          <section id="npcenter" class="npcenter"></section>
          <section id="npme" class="npme"></section>
        </div>
        <section id="npbar" class="npbar"></section>
      </div>
      <aside id="log" class="log"><div class="log-head">Verlauf <button class="icon-btn" data-act="log" aria-label="Schließen">✕</button></div><ol id="logList"></ol></aside>
    </div>
    <div id="lobby"></div>
  </div>`;
}

const info = () => {
  const v = C.ui.view;
  const meP = v.players.find((p) => p.id === v.me);
  const isHost = !!(meP && meP.host);
  const myTurn = v.phase === 'play' && v.turn === v.me;
  return { v, meP, isHost, myTurn };
};
const pName = (v, id) => v.players.find((p) => p.id === id)?.name || '?';

export function render() {
  const ui = C.ui;
  const v = ui.view;
  if (!v || !ui.deck) return;
  let g = q('#game.nope-game');
  if (!g) {
    document.getElementById('app').innerHTML = skeleton();
    g = q('#game.nope-game');
    bind(g);
  }
  const ids = new Set(v.hand.map((c) => c.id));
  sel = sel.filter((id) => ids.has(id));

  applyLog(ui);
  q('#codeBtn b').textContent = ui.code || '';
  q('#deckName').textContent = `${ui.deck.name} · Runde ${v.game}`;
  const undoBtn = q('#undoBtn');
  undoBtn.disabled = !v.undo;
  undoBtn.title = v.undo ? `Zurücknehmen: ${v.undo}` : 'Nichts zum Zurücknehmen';

  renderOpps();
  renderCenter();
  renderMe();
  renderBar();

  const logList = q('#logList');
  logList.innerHTML = v.log.map((e) => `<li>${esc(e.text)}</li>`).join('');
  logList.scrollTop = logList.scrollHeight;
  q('#lobby').innerHTML = v.started ? '' : lobbyHtml({ title: ui.deck.name, view: v, minPlayers: ui.deck.minPlayers, maxPlayers: ui.deck.maxPlayers, code: ui.code, isHost: ui.mode === 'host' });
  q('#status').hidden = !ui.lost;
}

// ---------- Mitspieler oben ----------
function renderOpps() {
  const { v } = info();
  const el = q('#npopps');
  const meIdx = v.players.findIndex((p) => p.id === v.me);
  const others = meIdx >= 0 ? [...v.players.slice(meIdx + 1), ...v.players.slice(0, meIdx)] : v.players;
  const m = others.length;
  el.className = `npopps n${Math.min(m, 5)}`;
  if (!v.started) { el.innerHTML = ''; return; }
  const lift = (k) => (m >= 3 ? Math.round((Math.abs(k - (m - 1) / 2) / ((m - 1) / 2)) * 26) : 0);
  el.innerHTML = others.map((p, k) => {
    const cur = v.phase === 'play' && v.turn === p.id;
    const n = p.handCount;
    const shown = Math.min(n, 10);
    const fan = Array.from({ length: shown }, (_, i) => {
      const r = shown > 1 ? (i - (shown - 1) / 2) * (40 / shown) : 0;
      return `<div class="npfan-c" style="--r:${r.toFixed(1)}deg;--i:${i}">${cardHtml(null)}</div>`;
    }).join('');
    return `<div class="npopp${cur ? ' cur' : ''}${p.connected ? '' : ' off'}" style="--pc:${p.color};--lift:${lift(k)}px">
      <div class="nphead"><span class="dot"></span><b>${esc(p.name)}</b>${cur ? '<span class="tag">dran</span>' : ''}<span class="spacer"></span><span class="muted">🏆${p.wins}</span></div>
      ${p.playing
        ? `<div class="npfan" style="--n:${Math.max(shown, 1)}">${fan || '<span class="muted small-text">keine Karten</span>'}</div><div class="npcount">✋ ${n}</div>`
        : '<div class="muted small-text">spielt ab der nächsten Runde mit</div>'}
    </div>`;
  }).join('') || '<div class="opp-empty">Noch keine Mitspieler – teile den Raum-Code!</div>';
}

// ---------- Mitte: Ziehstapel und Ablage ----------
// Kleine, feste "Unordnung" pro Karte, damit die Ablage wie ein echter Stapel aussieht.
function jitter(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { r: ((h % 17) - 8) * 0.9, x: (((h >> 5) % 9) - 4) * 1.2 };
}
function discardHtml(v) {
  const d = v.discard;
  if (!d.length) return { html: slotHtml('Ablage'), steps: 0 };
  // Von oben: alle Durchblick-Karten + die Karte, die durch sie gilt, + eine Karte darunter als "Stapel"
  let i = d.length - 1;
  while (i > 0 && d[i].k === 'eye') i--;
  const ref = d[d.length - 1].k === 'eye' && d[i].k !== 'eye' ? i : -1;
  const start = Math.max(0, i - 1);
  let steps = 0;
  const cards = [];
  for (let j = start; j < d.length; j++) {
    if (j > start && d[j].k === 'eye') steps++;
    const jt = jitter(d[j].id);
    const top = j === d.length - 1;
    const by = top && d[j].by ? ` · gelegt von ${pName(v, d[j].by)}` : '';
    cards.push(`<div class="npdc${j === ref ? ' ref' : ''}${top ? ' top' : ''}" style="--y:${steps};--r:${jt.r}deg;--x:${jt.x}px" title="${esc(cardText(d[j]) + by)}">${cardHtml(d[j])}</div>`);
  }
  return { html: cards.join(''), steps, ref: ref >= 0 ? d[ref] : null };
}
function renderCenter() {
  const { v } = info();
  const el = q('#npcenter');
  if (!v.started) { el.innerHTML = ''; return; }
  const play = v.phase === 'play';
  const can = play && sel.length > 0;
  const dis = discardHtml(v);
  const lp = v.lastPlay && v.lastPlay.n > 1 ? `<small class="nplast">${esc(pName(v, v.lastPlay.by))} hat ${v.lastPlay.n} Karten gelegt</small>` : '';
  el.innerHTML = `<div class="npcircle">
      <div class="nppiles">
        <div class="nppile">
          <div class="npdraw${play && v.drawCount ? ' can' : ''}"${play ? ' data-act="draw"' : ''} title="Ziehstapel – antippen zum Ziehen">
            ${v.drawCount ? `${v.drawCount > 1 ? '<div class="npunder">' + cardHtml(null) + '</div>' : ''}${cardHtml(null)}` : slotHtml('leer')}
            <span class="npnum">${v.drawCount}</span>
          </div>
          <div class="nplabel">Ziehstapel <button class="icon-btn npmore" data-act="pileMenu" title="Mischen …">⋯</button></div>
        </div>
        <div class="nppile">
          <div class="npdisc${can ? ' ok' : ''}" data-drop="discard" style="--steps:${dis.steps}" title="Ablagestapel">
            ${dis.html}
            ${v.discardCount > 1 ? `<span class="npnum">${v.discardCount}</span>` : ''}
          </div>
          <div class="nplabel">Ablage${dis.ref ? ` · gilt: <b>${esc(cardText(dis.ref))}</b>` : ''}</div>
          ${lp}
        </div>
      </div>
    </div>`;
}

// ---------- Du unten ----------
function sortedHand(v) {
  const ids = v.hand.map((c) => c.id);
  order = order.filter((id) => ids.includes(id));
  for (const id of ids) if (!order.includes(id)) order.push(id);
  const byId = Object.fromEntries(v.hand.map((c) => [c.id, c]));
  return order.map((id) => byId[id]);
}
function renderMe() {
  const { v, meP, myTurn } = info();
  const el = q('#npme');
  if (!meP || !v.started) { el.innerHTML = ''; return; }
  const turnTxt = myTurn ? '<span class="tag">du bist dran</span>' : v.phase === 'play' && v.turn ? `<span class="muted">${esc(pName(v, v.turn))} ist dran</span>` : '';
  if (!meP.playing && v.phase === 'play') {
    el.innerHTML = `<div class="nphead npmehead" style="--pc:${meP.color}"><span class="dot"></span><b>Du</b>${turnTxt}<span class="spacer"></span><span class="muted">🏆 ${meP.wins}</span></div>
      <p class="muted" style="text-align:center">Du spielst ab der nächsten Runde mit.</p>`;
    return;
  }
  const hand = sortedHand(v);
  const big = hand.length > 14 ? ' many' : '';
  const cards = hand.map((c) => {
    const k = sel.indexOf(c.id);
    return `<div class="nphc${k >= 0 ? ' sel' : ''}" data-hc="${c.id}">${cardHtml(c)}${k >= 0 && sel.length > 1 ? `<span class="npord">${k + 1}</span>` : ''}</div>`;
  }).join('');
  const play = v.phase === 'play';
  el.innerHTML = `
    <div class="nphead npmehead" style="--pc:${meP.color}"><span class="dot"></span><b>Du</b>${turnTxt}
      <span class="spacer"></span><span class="muted">✋ ${hand.length} · 🏆 ${meP.wins}</span></div>
    <div class="nphand${big}">${cards || '<span class="muted">Keine Handkarten</span>'}</div>
    ${play ? `<div class="npacts">
      ${sel.length ? `<button class="btn primary" data-act="play">${sel.length === 1 ? 'Karte ablegen' : `${sel.length} Karten ablegen`}</button><button class="btn ghost small" data-act="clearSel">Auswahl aufheben</button>` : ''}
      <button class="btn npshout" data-act="shout">Nö!</button>
      ${myTurn ? '<button class="btn" data-act="next">Zug beenden →</button>' : ''}
      ${hand.length > 1 ? '<button class="btn ghost small" data-act="sort">Sortieren</button>' : ''}
      <button class="btn npwin" data-act="won">🏆 Gewonnen</button>
    </div>` : ''}`;
}

// ---------- Leiste unter dem Tisch ----------
function renderBar() {
  const { v, isHost } = info();
  const el = q('#npbar');
  if (!v.started) { el.innerHTML = ''; return; }
  if (v.phase !== 'play') {
    const n = Math.max(1, Math.min(dealPick ?? v.defaultDeal, v.maxDeal));
    el.innerHTML = `<div class="sbar-row">
        <span class="sbar-label">${v.phase === 'over' ? 'Neue Runde – ' : ''}Karten pro Spieler:</span>
        <button class="btn" data-deal="-1"${n <= 1 ? ' disabled' : ''}>−</button>
        <b class="sdeal-n">${n}</b>
        <button class="btn" data-deal="1"${n >= v.maxDeal ? ' disabled' : ''}>+</button>
        <button class="btn primary big" data-act="deal" data-n="${n}">Mischen & austeilen</button>
      </div>`;
    return;
  }
  const t = v.players.find((p) => p.id === v.turn);
  if (isHost && t && !t.connected && t.id !== v.me) {
    el.innerHTML = `<div class="sbar-row small"><span>${esc(t.name)} ist offline.</span><button class="btn small" data-act="next">Zug weitergeben</button></div>`;
    return;
  }
  el.innerHTML = '';
}

// ---------- Bedienung ----------
function playSel(ids = sel) {
  if (!ids.length) { toast('Erst Handkarten antippen.'); return; }
  const cids = [...ids];
  sel = [];
  C.act({ type: 'play', cids });
}
function sortHand() {
  const { v } = info();
  const rank = (c) => {
    const kinds = { num: 0, joker: 1, eye: 2, pick: 3, reset: 4 };
    const ci = 'rygb'.indexOf((c.c || [])[0] || 'z');
    const c2 = 'rygb'.indexOf((c.c || [])[1] || 'z');
    return [kinds[c.k] ?? 9, ci < 0 ? 9 : ci, (c.c || []).length, c2 < 0 ? 9 : c2, c.n || 0];
  };
  const cmp = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  order = [...v.hand].sort(cmp).map((c) => c.id);
  renderMe();
}

function onAct(name, el) {
  switch (name) {
    case 'undo': sel = []; return C.act({ type: 'undo' });
    case 'log': return toggleLog(C.ui);
    case 'menu': return openMenu();
    case 'copy': return C.copyLink();
    case 'start': return C.act({ type: 'start' });
    case 'leave': return C.leave();
    case 'deal': dealPick = Number(el.dataset.n); return C.act({ type: 'deal', n: dealPick });
    case 'draw': return C.act({ type: 'draw' });
    case 'play': return playSel();
    case 'clearSel': sel = []; return render();
    case 'shout': return C.act({ type: 'shout', text: 'Nö!' });
    case 'next': return C.act({ type: 'next' });
    case 'sort': return sortHand();
    case 'won': return claimWin();
    case 'pileMenu': return pileMenu();
  }
}

// „Gewonnen“: Rueckfrage, dann Sieg eintragen – danach steht die Leiste
// fuer die naechste Runde wieder auf „Karten pro Spieler … Mischen & austeilen“.
function claimWin() {
  const { v } = info();
  if (v.phase !== 'play') return toast('Gerade läuft keine Runde.');
  confirmModal('Dein Gegner hat keine Karten mehr? Herzlichen Glückwunsch',
    'Die Runde wird für dich als Sieg eingetragen. Danach wählt ihr wieder, wie viele Karten ausgeteilt werden.',
    () => C.act({ type: 'win', pid: v.me }), 'Ja', 'Nein');
}

function pileMenu() {
  const { v } = info();
  if (v.phase !== 'play') return toast('Erst austeilen.');
  const items = [
    ['Ziehstapel mischen', () => C.act({ type: 'shuffle' })],
    ['Ablage unter den Ziehstapel mischen (oberste bleibt liegen)', () => C.act({ type: 'recycle' })],
    ['Oberste Ablagekarte auf meine Hand nehmen', () => C.act({ type: 'take' })],
  ];
  listModal('Stapel', items);
}

function openMenu() {
  const { v, isHost } = info();
  const items = [['Spielregeln', showRules], ['Die Karten', showCards]];
  if (v.phase === 'play') {
    items.push(['Stapel: mischen / Ablage unter­mischen', pileMenu]);
    items.push(['Wer ist dran? (festlegen)', () => listModal('Wer ist dran?', v.players.filter((p) => p.playing).map((p) => [p.id === v.me ? `Ich (${p.name})` : p.name, () => C.act({ type: 'setTurn', pid: p.id })]))]);
    items.push(['🏆 Sieg eintragen', () => listModal('Wer hat die Runde gewonnen?', v.players.map((p) => [p.id === v.me ? `Ich (${p.name})` : p.name, () => C.act({ type: 'win', pid: p.id })]))]);
    if (isHost) items.push(['Runde abbrechen & neu austeilen', () => confirmModal('Runde abbrechen?', 'Alle Karten werden eingesammelt und gemischt, danach wird neu ausgeteilt.', () => C.act({ type: 'newRound' }))]);
  }
  items.push(['Meinen Namen ändern', C.openRename], ['Einladungslink kopieren', C.copyLink]);
  if (isHost) for (const p of v.players) if (p.id !== v.me) items.push([`${p.name} aus dem Raum entfernen`, () => confirmModal(`${p.name} entfernen?`, 'Seine Handkarten kommen unter den Ziehstapel.', () => C.act({ type: 'kick', pid: p.id })), 'danger']);
  items.push([C.ui.mode === 'host' ? 'Raum schließen' : 'Raum verlassen', C.leave, 'danger']);
  listModal('Menü', items);
}
function showRules() {
  const rules = C.ui.deck.rules || [];
  modal(`<h2>Spielregeln: ${esc(C.ui.deck.name)}</h2><ul class="rules">${rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p class="muted small-text">Die Website prüft keine Regeln – ihr spielt wie am echten Tisch. Vertan? „↶ Zurück“.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}
function showCards() {
  const ex = [
    { k: 'num', c: ['r'], n: 1 }, { k: 'num', c: ['y'], n: 2 }, { k: 'num', c: ['g', 'b'], n: 3 }, { k: 'num', c: ['r', 'y'], n: 2 },
    { k: 'joker', c: [] }, { k: 'eye', c: ['b'] }, { k: 'reset', c: [] }, { k: 'pick', c: [] },
  ];
  const total = (C.ui.deck.cards || []).reduce((a, d) => a + (Number(d.count) || 1), 0);
  modal(`<h2>Die Karten</h2><div class="np-cards">${ex.map((c) => cardHtml(c)).join('')}</div>
    <ul class="rules">
      <li>${total} Karten. Zahlenkarten 1–3 in ${Object.values(COLOR_NAMES).join(', ')} – einfarbig oder zweifarbig.</li>
      <li>Joker (alle Farben), Durchblick mit Auge (in jeder Farbe), Neustart und Auswahl.</li>
      <li>Liegt ein Durchblick oben auf der Ablage, ist er nach unten versetzt – die Karte darunter gilt nochmal.</li>
    </ul>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}

function bind(g) {
  g.addEventListener('pointerdown', onDown);
  g.addEventListener('click', (e) => {
    if (drag.justDropped) return;
    const t = e.target;
    const a = t.closest('[data-act]');
    if (a) { if (!a.disabled) onAct(a.dataset.act, a); return; }
    if (t.closest('#codeBtn')) return C.copyLink();
    const dl = t.closest('[data-deal]');
    if (dl) { const { v } = info(); dealPick = Math.max(1, Math.min(v.maxDeal, (dealPick ?? v.defaultDeal) + Number(dl.dataset.deal))); return renderBar(); }
    const { v } = info();
    if (t.closest('[data-drop="discard"]')) {
      if (v.phase !== 'play') return;
      if (sel.length) return playSel();
      return toast('Erst Handkarten antippen, dann hier ablegen.');
    }
    const hc = t.closest('[data-hc]');
    if (hc) {
      if (v.phase !== 'play') return;
      const id = hc.dataset.hc;
      const k = sel.indexOf(id);
      if (k >= 0) sel.splice(k, 1); else sel.push(id);
      renderMe();
      renderCenter();
      return;
    }
    if (sel.length && !t.closest('.nk')) { sel = []; render(); }
  });
}

// ---------- Ziehen: Handkarte auf die Ablage, oder in der Hand umsortieren ----------
const drag = { el: null, id: null, x0: 0, y0: 0, pid: null, on: false, ghost: null, hot: null, justDropped: false };
function onDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  const el = e.target.closest('#npme [data-hc]');
  if (!el || info().v.phase !== 'play') return;
  Object.assign(drag, { el: el.querySelector('.nk'), id: el.dataset.hc, x0: e.clientX, y0: e.clientY, pid: e.pointerId, on: false, hot: null });
}
function dropAt(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  return el.closest('[data-drop="discard"]') || el.closest('#npme [data-hc]');
}
function onMove(e) {
  if (!drag.el || e.pointerId !== drag.pid) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
    const r = drag.el.getBoundingClientRect();
    const gh = drag.el.cloneNode(true);
    gh.classList.add('npghost');
    gh.style.width = `${r.width}px`;
    gh.style.height = `${r.height}px`;
    document.body.appendChild(gh);
    Object.assign(drag, { on: true, ghost: gh, w: r.width, h: r.height });
    drag.el.classList.add('dragging');
    document.body.classList.add('is-dragging');
  }
  e.preventDefault();
  drag.ghost.style.transform = `translate(${e.clientX - drag.w / 2}px, ${e.clientY - drag.h / 2}px) rotate(4deg)`;
  let t = dropAt(e.clientX, e.clientY);
  if (t && t.dataset.hc === drag.id) t = null;
  if (t !== drag.hot) {
    drag.hot?.classList.remove('drop-hot');
    t?.classList.add('drop-hot');
    drag.hot = t;
  }
}
function endDrag(e, cancelled) {
  if (!drag.el || e.pointerId !== drag.pid) return;
  const d = { ...drag };
  Object.assign(drag, { el: null, on: false, ghost: null, hot: null });
  if (!d.on) return;
  d.ghost.remove();
  d.el.classList.remove('dragging');
  d.hot?.classList.remove('drop-hot');
  document.body.classList.remove('is-dragging');
  drag.justDropped = true;
  setTimeout(() => { drag.justDropped = false; }, 60);
  const t = cancelled ? null : dropAt(e.clientX, e.clientY);
  if (!t) return render();
  if (t.dataset.drop === 'discard') {
    // Ist die gezogene Karte Teil der Auswahl, wird die ganze Auswahl gelegt – die gezogene zuletzt (oben).
    const ids = sel.includes(d.id) ? [...sel.filter((x) => x !== d.id), d.id] : [d.id];
    return playSel(ids);
  }
  if (t.dataset.hc && t.dataset.hc !== d.id) {
    // in der Hand umsortieren: vor die Zielkarte setzen
    order = order.filter((x) => x !== d.id);
    order.splice(order.indexOf(t.dataset.hc), 0, d.id);
  }
  render();
}
window.addEventListener('pointermove', onMove, { passive: false });
window.addEventListener('pointerup', (e) => endDrag(e, false));
window.addEventListener('pointercancel', (e) => endDrag(e, true));
