// Oberfläche für das Stich-Ansage-Spiel: Plätze, Stich in der Mitte, Hand, Ansage, Spielblock.
import { q, esc, modal, closeModal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
import { RULES, SUITS, SPECIAL, DUMMY, cardLabel } from './stich.js';

let C = null; // { ui, act, copyLink, leave, openRename }
export function initStichUI(ctx) { C = ctx; }

let dealSize = null; // gewählte Kartenanzahl vor dem Austeilen (lokal)
let lastRound = 0;

export function onStichEvent(ev) {
  if (ev.kind === 'stTake') setTimeout(() => flash(`[data-seat="${ev.who}"]`), 30);
}
function flash(sel0) {
  const el = q(sel0);
  if (!el) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

// ---------- Karten ----------
export function cardHtml(c, opts = {}) {
  if (!c) return '<div class="sk back"><span>🏴‍☠️</span></div>';
  const tag = opts.tag || 'div';
  const attr = opts.attr || '';
  const cls = ['sk', c.k === 'suit' ? `sk-${c.c}` : `sk-${c.k}`];
  if (opts.small) cls.push('small');
  if (opts.can) cls.push('can');
  let inner;
  if (c.k === 'suit') {
    const s = SUITS[c.c];
    inner = `<span class="skn">${c.n}</span><span class="skc">${c.n}</span><span class="ski">${s.icon}</span><span class="skl">${esc(s.name)}</span>`;
  } else {
    const d = SPECIAL[c.k];
    const as = c.k === 'tigress' && c.as ? `<span class="skas">als ${c.as === 'pirate' ? 'Pirat' : 'Flucht'}</span>` : '';
    inner = `<span class="ski big">${d.icon}</span><span class="skl">${esc(d.name)}</span>${as}`;
  }
  return `<${tag} class="${cls.join(' ')}"${attr} title="${esc(cardLabel(c, c.as))}">${inner}</${tag}>`;
}

// ---------- Aufbau ----------
function skeleton() {
  return `
  <div id="game" class="game stich-game">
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
      <div class="xmain smain">
        <section id="sseats" class="sseats"></section>
        <section id="strick" class="strick"></section>
        <section id="spanel" class="tray spanel"></section>
        <section id="shand" class="shand"></section>
        <section id="sblock" class="sblock"></section>
      </div>
      <aside id="log" class="log"><div class="log-head">Verlauf <button class="icon-btn" data-act="log" aria-label="Schließen">✕</button></div><ol id="logList"></ol></aside>
    </div>
    <div id="lobby"></div>
  </div>`;
}

const info = () => {
  const v = C.ui.view;
  const meP = v.players.find((p) => p.id === v.me);
  const turnSeat = v.seats.find((x) => x.id === v.turn) || null;
  const turnP = v.players.find((p) => p.id === v.turn) || null;
  const isHost = !!(meP && meP.host);
  // selbst dran – oder als Host für jemanden, der offline ist
  const canPlay = v.phase === 'play' && !!turnP && turnP.id === v.me;
  return { v, meP, isHost, turnSeat, turnP, canPlay };
};
const seatName = (v, id) => v.seats.find((x) => x.id === id)?.name || v.players.find((p) => p.id === id)?.name || '?';

export function render() {
  const ui = C.ui;
  const v = ui.view;
  if (!v || !ui.deck) return;
  let g = q('#game.stich-game');
  if (!g) {
    document.getElementById('app').innerHTML = skeleton();
    g = q('#game.stich-game');
    bind(g);
  }
  if (v.round !== lastRound) { lastRound = v.round; dealSize = null; }

  applyLog(ui);
  q('#codeBtn b').textContent = ui.code || '';
  q('#deckName').textContent = `${ui.deck.name} · Spiel ${v.game}${v.round ? ` · Runde ${v.round}` : ''}`;
  const undoBtn = q('#undoBtn');
  undoBtn.disabled = !v.undo;
  undoBtn.title = v.undo ? `Zurücknehmen: ${v.undo}` : 'Nichts zum Zurücknehmen';

  renderSeats();
  renderTrick();
  renderPanel();
  renderHand();
  renderBlock();

  const logList = q('#logList');
  logList.innerHTML = v.log.map((e) => `<li>${esc(e.text)}</li>`).join('');
  logList.scrollTop = logList.scrollHeight;
  q('#lobby').innerHTML = v.started ? '' : lobbyHtml({ title: ui.deck.name, view: v, minPlayers: ui.deck.minPlayers, maxPlayers: ui.deck.maxPlayers, code: ui.code, isHost: ui.mode === 'host' });
  q('#status').hidden = !ui.lost;
}

function renderSeats() {
  const { v } = info();
  const el = q('#sseats');
  if (!v.seats.length) {
    el.innerHTML = v.players.map((p) => `<div class="sseat" style="--pc:${p.color}"><div class="sseat-head"><span class="dot"></span><b>${esc(p.name)}${p.id === v.me ? ' (du)' : ''}</b></div><div class="muted small-text">🏆 ${p.wins}</div></div>`).join('')
      + (v.players.length === 2 ? dummySeatHtml(v, { id: DUMMY, name: 'Kuh', count: 0, won: 0 }) : '');
    return;
  }
  el.innerHTML = v.seats.map((st) => {
    if (st.dummy) return dummySeatHtml(v, st);
    const p = v.players.find((x) => x.id === st.id);
    const cur = st.id === v.turn;
    const bid = v.phase === 'bid' ? (st.id === v.me && st.bid != null ? `${st.bid} (nur du siehst es)` : st.hasBid ? '✓' : '…') : st.bid;
    return `<div class="sseat${cur ? ' cur' : ''}${p && !p.connected ? ' off' : ''}" data-seat="${st.id}" style="--pc:${st.color}">
      <div class="sseat-head"><span class="dot"></span><b>${esc(st.name)}${st.id === v.me ? ' (du)' : ''}</b>${cur ? '<span class="tag">dran</span>' : ''}${st.id === v.dealer ? '<span class="sdealer" title="Geber">🂠 gibt</span>' : ''}</div>
      <div class="sstats"><span>Ansage <b>${bid ?? '–'}</b></span><span>Stiche <b>${st.won}</b></span><span class="muted">${st.count} 🂠</span></div>
    </div>`;
  }).join('');
}

// Platz der Kuh (bei 2 Spielern): Bild + verdeckter Stapel
function dummySeatHtml(v, st) {
  const { canPlay } = info();
  void canPlay;
  const cur = st.id === v.turn;
  const img = C.ui.deck.dummyImage ? `<img class="skuh-img" src="${esc(C.ui.deck.base + C.ui.deck.dummyImage)}" alt="Kuh">` : '<span class="skuh-emoji" aria-hidden="true">🐮</span>';
  return `<div class="sseat sdummy${cur ? ' cur' : ''}" data-seat="${DUMMY}">
    <div class="skuh">${img}
      <div class="skuh-stack">${st.count ? `${cardHtml(null)}<span class="skuh-count">${st.count}</span>` : '<div class="sk slot"></div>'}</div>
    </div>
    <div class="sseat-head"><b>Kuh</b>${cur ? '<span class="tag">dran</span>' : ''}<span class="muted small-text">spielt mit, sagt nichts an</span></div>
    <div class="sstats"><span>Stiche <b>${st.won}</b></span></div>
    ${cur && v.phase === 'play' ? '<button class="btn primary small" data-act="dummy">🐮 Karte der Kuh aufdecken</button>' : ''}
  </div>`;
}

function renderTrick() {
  const { v } = info();
  const el = q('#strick');
  if (!v.started || !v.seats.length) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  const full = v.trick.length && v.trick.length === v.seats.length && v.phase === 'play';
  const cards = v.trick.map((c) => `<div class="splay${full && c.who === v.suggest ? ' best' : ''}">${cardHtml(c)}<small>${esc(seatName(v, c.who))}</small></div>`).join('');
  let foot = '';
  if (full) {
    foot = `<div class="stake"><p>Wer bekommt den Stich? ${v.suggest ? `Vorschlag: <b>${esc(seatName(v, v.suggest))}</b>` : ''}</p>
      <div class="row">${v.seats.map((st) => `<button class="btn ${st.id === v.suggest ? 'primary' : ''} small" data-take="${st.id}">${st.dummy ? '🐮 ' : ''}${esc(st.name)}</button>`).join('')}</div></div>`;
  } else if (v.phase === 'play') {
    foot = `<p class="muted strick-hint">${v.trick.length ? `${esc(seatName(v, v.turn))} ist dran …` : `${esc(seatName(v, v.leader))} spielt aus`}</p>`;
  } else if (v.phase === 'bid') {
    foot = '<p class="muted strick-hint">Erst sagen alle ihre Stiche an.</p>';
  }
  el.innerHTML = `<div class="strick-cards">${cards || '<div class="strick-empty">Stich</div>'}</div>${foot}
    ${v.lastTrick && !v.trick.length ? '<button class="btn ghost small slast" data-act="lastTrick">Letzten Stich ansehen</button>' : ''}`;
}

function renderPanel() {
  const { v, meP, canPlay } = info();
  const el = q('#spanel');
  if (!v.started) { el.innerHTML = ''; return; }
  if (v.phase === 'deal') {
    const n = Math.min(dealSize ?? v.nextSize, v.maxSize);
    const done = v.sheet.length ? v.sheet[v.sheet.length - 1] : null;
    el.innerHTML = `${done ? `<p class="tray-hint">Runde ${done.round} ist vorbei – die Punkte stehen im Spielblock unten.</p>` : ''}
      ${v.finished ? '<p class="tray-hint"><b>Das Spiel ist beendet.</b> Mit „Austeilen“ geht es mit einem neuen Spiel weiter – oder im Menü „Neues Spiel“ für einen leeren Block.</p>' : ''}
      <h3 class="ptitle">Wie viele Karten pro Person?</h3>
      <div class="sdeal">
        <button class="btn" data-size="-1"${n <= 1 ? ' disabled' : ''}>−</button>
        <b class="sdeal-n">${n}</b>
        <button class="btn" data-size="1"${n >= v.maxSize ? ' disabled' : ''}>+</button>
        <button class="btn primary big" data-act="deal" data-n="${n}">Austeilen</button>
      </div>
      <p class="tray-hint small">Üblich: Runde 1 → 1 Karte, Runde 2 → 2 Karten … bis 10. ${v.players.length === 2 ? 'Die Kuh bekommt genauso viele.' : ''}</p>
      ${v.sheet.length && !v.finished ? '<button class="btn ghost small" data-act="endGame">Spiel beenden & Sieger küren</button>' : ''}`;
    return;
  }
  if (v.phase === 'bid') {
    const mine = v.seats.find((x) => x.id === v.me);
    if (!mine) { el.innerHTML = '<p class="tray-hint">Du spielst ab der nächsten Runde mit.</p>'; return; }
    const waiting = v.seats.filter((x) => !x.dummy && !x.hasBid).map((x) => x.name);
    el.innerHTML = `<h3 class="ptitle">Wie viele Stiche machst du? (${v.size} ${v.size === 1 ? 'Karte' : 'Karten'})</h3>
      <div class="sbids">${Array.from({ length: v.size + 1 }, (_, i) => `<button class="btn${mine.bid === i ? ' on' : ''}" data-bid="${i}">${i}</button>`).join('')}</div>
      <p class="tray-hint small">${waiting.length ? `Noch nicht angesagt: ${waiting.map(esc).join(', ')}. Die Ansagen werden gezeigt, sobald alle fertig sind.` : ''}</p>`;
    return;
  }
  // Spielen
  el.innerHTML = `<p class="tray-hint">${canPlay ? '<b>Du bist dran</b> – tippe unten eine Karte an, um sie auszuspielen.' : v.turn ? `${esc(seatName(v, v.turn))} ist dran.` : 'Der Stich ist voll – vergebt ihn oben.'}</p>
    <p class="tray-hint small">Farbe bedienen müsst ihr selbst beachten – die Website prüft das nicht. Vertan? „↶ Zurück“.</p>`;
  void meP;
}

function renderHand() {
  const { v, canPlay, turnP } = info();
  const el = q('#shand');
  if (!v.started || !v.seats.length) { el.innerHTML = ''; return; }
  // Als Host für einen Offline-Spieler: dessen Karten kennen wir nicht – wir zeigen nur die eigenen.
  const own = v.hand;
  const playable = canPlay && turnP && turnP.id === v.me;
  el.innerHTML = `<div class="phand-bar"><b>Deine Karten (${own.length})</b></div>
    <div class="shand-row">${own.map((c) => cardHtml(c, { tag: 'button', attr: ` data-card="${c.id}"`, can: playable })).join('') || '<span class="muted">Keine Karten</span>'}</div>`;
}

function renderBlock() {
  const { v } = info();
  const el = q('#sblock');
  if (!v.started) { el.innerHTML = ''; return; }
  const ps = v.players;
  const hasDummy = v.sheet.some((r) => r.dummy != null);
  const rows = v.sheet.map((r) => `<tr><th>${r.round}<small>${r.size} K.</small></th>${ps.map((p) => {
    const c = r.cells[p.id];
    if (!c) return '<td class="muted">–</td>';
    return `<td><span class="sbw">${c.won}/${c.bid}</span><b class="${c.pts >= 0 ? 'plus' : 'minus'}">${c.pts > 0 ? '+' : ''}${c.pts}</b></td>`;
  }).join('')}${hasDummy ? `<td class="muted">${r.dummy ?? '–'}</td>` : ''}</tr>`).join('');
  el.innerHTML = `<h3 class="ptitle">Spielblock</h3>
    <div class="sblock-scroll"><table class="stable">
      <thead><tr><th>Runde</th>${ps.map((p) => `<th style="--pc:${p.color}"><span class="dot"></span>${esc(p.name)}</th>`).join('')}${hasDummy ? '<th>🐮</th>' : ''}</tr></thead>
      <tbody>${rows || `<tr><td colspan="${ps.length + 1 + (hasDummy ? 1 : 0)}" class="muted">Noch keine Runde gespielt.</td></tr>`}</tbody>
      <tfoot><tr><th>Summe</th>${ps.map((p) => `<td><b>${v.totals[p.id] ?? 0}</b></td>`).join('')}${hasDummy ? '<td></td>' : ''}</tr></tfoot>
    </table></div>
    <p class="muted small-text">Pro Feld: Stiche/Ansage und Punkte. Genau getroffen: 20 pro Stich · daneben: −10 pro Stich Abweichung · 0 geschafft: 10 × Kartenzahl, sonst −10 × Kartenzahl.</p>`;
}

// ---------- Bedienung ----------
function playCard(id) {
  const { v, canPlay } = info();
  if (!canPlay) {
    if (v.phase === 'bid') return toast('Erst sagen alle ihre Stiche an.', 'error');
    if (v.phase === 'play' && v.turn) return toast(`${seatName(v, v.turn)} ist dran.`, 'error');
    return;
  }
  const c = v.hand.find((x) => x.id === id);
  if (!c) return;
  if (c.k === 'tigress') {
    return listModal('Seeräuberin spielen als …', [
      ['⚔️ Pirat (schlägt Farbkarten und Meerjungfrauen)', () => C.act({ type: 'play', cid: id, as: 'pirate' })],
      ['🏳️ Flucht (verliert den Stich)', () => C.act({ type: 'play', cid: id, as: 'escape' })],
    ]);
  }
  C.act({ type: 'play', cid: id });
}

function onAct(name, el) {
  const { v } = info();
  switch (name) {
    case 'undo': return C.act({ type: 'undo' });
    case 'log': return toggleLog(C.ui);
    case 'menu': return openMenu();
    case 'copy': return C.copyLink();
    case 'start': return C.act({ type: 'start' });
    case 'leave': return C.leave();
    case 'deal': return C.act({ type: 'deal', size: Number(el.dataset.n) });
    case 'dummy': return C.act({ type: 'dummy' });
    case 'endGame': return confirmModal('Spiel beenden?', 'Wer im Spielblock die meisten Punkte hat, gewinnt.', () => C.act({ type: 'endGame' }));
    case 'lastTrick': {
      const t = v.lastTrick;
      return modal(`<h2>Letzter Stich</h2><div class="strick-cards modal-trick">${t.cards.map((c) => `<div class="splay${c.who === t.who ? ' best' : ''}">${cardHtml(c)}<small>${esc(seatName(v, c.who))}</small></div>`).join('')}</div>
        <p class="muted">Ging an <b>${esc(seatName(v, t.who))}</b>.</p><div class="row end"><button class="btn primary" data-close>OK</button></div>`);
    }
  }
}

function openMenu() {
  const { v, isHost } = info();
  const items = [['Spielregeln', showRules], ['Alle Karten', showCards]];
  items.push(['Neues Spiel (Spielblock leeren)', () => confirmModal('Neues Spiel starten?', 'Der Spielblock wird geleert, es geht wieder bei Runde 1 los.', () => C.act({ type: 'newGame' }))]);
  items.push(['Meinen Namen ändern', C.openRename], ['Einladungslink kopieren', C.copyLink]);
  if (isHost) for (const p of v.players) if (p.id !== v.me) items.push([`${p.name} aus dem Raum entfernen`, () => confirmModal(`${p.name} entfernen?`, 'Läuft gerade eine Runde, wird sie neu ausgeteilt.', () => C.act({ type: 'kick', pid: p.id })), 'danger']);
  items.push([C.ui.mode === 'host' ? 'Raum schließen' : 'Raum verlassen', C.leave, 'danger']);
  listModal('Menü', items);
}
function showRules() {
  modal(`<h2>Spielregeln: ${esc(C.ui.deck.name)}</h2><ul class="rules">${RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p class="muted small-text">Die Website schlägt vor, wer den Stich bekommt, und zählt die Punkte – Farbe bedienen müsst ihr selbst beachten. Vertan? „↶ Zurück“.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}
function showCards() {
  const ex = [
    ...Object.keys(SUITS).map((c) => ({ k: 'suit', c, n: 14 })),
    ...Object.keys(SPECIAL).map((k) => ({ k })),
  ];
  modal(`<h2>Die Karten</h2>
    <div class="strick-cards modal-trick">${ex.map((c) => cardHtml(c)).join('')}</div>
    <ul class="rules">
      <li>4 Farben mit je 1–14 (56 Karten). Schwarz (Piratenflagge) ist Trumpf.</li>
      <li>5 Piraten · 5 Flucht · 2 Meerjungfrauen · 1 Seeräuberin · 1 Kapitän – zusammen 70 Karten, jede nur einmal.</li>
    </ul><div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}

function bind(g) {
  g.addEventListener('click', (e) => {
    const t = e.target;
    const a = t.closest('[data-act]');
    if (a) { if (!a.disabled) onAct(a.dataset.act, a); return; }
    if (t.closest('#codeBtn')) return C.copyLink();
    const sz = t.closest('[data-size]');
    if (sz) { const { v } = info(); dealSize = Math.max(1, Math.min(v.maxSize, (dealSize ?? v.nextSize) + Number(sz.dataset.size))); return renderPanel(); }
    const b = t.closest('[data-bid]');
    if (b) return C.act({ type: 'bid', n: Number(b.dataset.bid) });
    const tk = t.closest('[data-take]');
    if (tk) return C.act({ type: 'take', who: tk.dataset.take });
    const card = t.closest('[data-card]');
    if (card) return playCard(card.dataset.card);
  });
}
void closeModal;
