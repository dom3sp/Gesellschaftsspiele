// Oberfläche für das Stich-Ansage-Spiel: runder Spieltisch – du unten, die anderen oben im Bogen,
// Lotta (zu zweit) mittig an der Seite. Gespielte Karten liegen groß vor dem jeweiligen Platz.
// Keine feste Reihenfolge: jeder legt seine Karte, wann er will.
import { q, esc, modal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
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
const FACE_IMG = 'decks/kaperfahrt/cards/';
export function cardHtml(c, opts = {}) {
  if (!c) return `<div class="sk back${opts.cls ? ` ${opts.cls}` : ''}"></div>`;
  const tag = opts.tag || 'div';
  const attr = opts.attr || '';
  const cls = ['sk', 'img', c.k === 'suit' ? `sk-${c.c}` : `sk-${c.k}`];
  if (opts.can) cls.push('can');
  if (opts.cls) cls.push(opts.cls);
  // Gemalte Kartenbilder: Farbkarten g1…b14, Sonderkarten pirate1…5, escape1…5, mermaid1–2, tigress, king
  const many = SPECIAL[c.k] && SPECIAL[c.k].count > 1;
  const file = c.k === 'suit' ? `${c.c}${c.n}` : many ? `${c.k}${Math.min(c.i || 1, SPECIAL[c.k].count)}` : c.k;
  const as = c.k === 'tigress' && c.as ? `<span class="skas">als ${c.as === 'pirate' ? 'Pirat' : 'Flucht'}</span>` : '';
  return `<${tag} class="${cls.join(' ')}"${attr} style="background-image:url('${FACE_IMG}${file}.jpg')" role="img" aria-label="${esc(cardLabel(c, c.as))}" title="${esc(cardLabel(c, c.as))}">${as}</${tag}>`;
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
        <section id="stable" class="stable-felt"></section>
        <section id="sbar" class="sbar"></section>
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
  const isHost = !!(meP && meP.host);
  const inTrick = (id) => v.played.includes(id);
  const full = v.phase === 'play' && v.seats.length > 0 && v.trick.length === v.seats.length;
  const canPlay = v.phase === 'play' && v.inRound && !inTrick(v.me) && !full;
  return { v, meP, isHost, inTrick, full, canPlay };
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

  renderTable();
  renderBar();
  renderHand();
  renderBlock();

  const logList = q('#logList');
  logList.innerHTML = v.log.map((e) => `<li>${esc(e.text)}</li>`).join('');
  logList.scrollTop = logList.scrollHeight;
  q('#lobby').innerHTML = v.started ? '' : lobbyHtml({ title: ui.deck.name, view: v, minPlayers: ui.deck.minPlayers, maxPlayers: ui.deck.maxPlayers, code: ui.code, isHost: ui.mode === 'host' });
  q('#status').hidden = !ui.lost;
}

// ---------- Tisch ----------
// Plätze: du unten, andere im Bogen oben (links → rechts in Spielreihenfolge), Lotta rechts mittig.
function layout(v) {
  const seats = v.seats.length ? v.seats : [
    ...v.players.map((p) => ({ id: p.id, name: p.name, color: p.color, count: 0, won: 0, bid: null, hasBid: false })),
    ...(v.players.length === 2 ? [{ id: DUMMY, name: 'Lotta', dummy: true, count: 0, won: 0 }] : []),
  ];
  const real = seats.filter((x) => !x.dummy);
  const meIdx = real.findIndex((x) => x.id === v.me);
  // Reihenfolge ab mir im Uhrzeigersinn → die nächsten Spieler links oben beginnend
  const others = meIdx >= 0 ? [...real.slice(meIdx + 1), ...real.slice(0, meIdx)] : real;
  const pos = new Map();
  if (meIdx >= 0) pos.set(v.me, { x: 50, y: 88, cx: 50, cy: 64, side: 'bottom' });
  const m = others.length;
  others.forEach((st, k) => {
    const a = ((180 + ((k + 1) * 180) / (m + 1)) * Math.PI) / 180;
    const x = 50 + 41 * Math.cos(a), y = 50 + 40 * Math.sin(a);
    pos.set(st.id, { x, y: Math.max(y, 9), cx: 50 + (x - 50) * 0.42, cy: 50 + (y - 50) * 0.42, side: 'top' });
  });
  const dummy = seats.find((x) => x.dummy);
  if (dummy) pos.set(DUMMY, { x: 86, y: 46, cx: 66, cy: 44, side: 'right' });
  return { seats, pos };
}

function renderTable() {
  const { v, full } = info();
  const el = q('#stable');
  if (!v.started) { el.innerHTML = ''; return; }
  const { seats, pos } = layout(v);
  const seatHtml = seats.map((st) => {
    const p = pos.get(st.id);
    if (!p) return '';
    if (st.dummy) return dummySeatHtml(v, st, p);
    const pl = v.players.find((x) => x.id === st.id);
    const bid = v.phase === 'bid' ? (st.id === v.me && st.bid != null ? `${st.bid}` : st.hasBid ? '✓' : '…') : (st.bid ?? '–');
    const backs = st.id === v.me ? '' : `<div class="sfan">${Array.from({ length: Math.min(st.count, 10) }, () => cardHtml(null, { cls: 'smini' })).join('')}</div>`;
    return `<div class="sseat s-${p.side}${pl && !pl.connected ? ' off' : ''}${st.id === v.leader && v.phase !== 'deal' && !v.trick.length ? ' lead' : ''}" data-seat="${st.id}" style="left:${p.x}%;top:${p.y}%;--pc:${st.color}">
      ${backs}
      <div class="sname"><span class="dot"></span><b>${esc(st.name)}${st.id === v.me ? ' (du)' : ''}</b></div>
      ${v.seats.length ? `<div class="sstats"><span>Ansage <b>${bid}</b></span><span>Stiche <b>${st.won}</b></span>${(v.bonus && v.bonus[st.id]) ? `<span class="sbonus" title="Eingesammelte Sonderpunkte – zählen nur bei genau getroffener Ansage">⭐ ${v.bonus[st.id]}</span>` : ''}${st.id !== v.me ? `<span class="muted">${st.count}🂠</span>` : ''}</div>` : ''}
    </div>`;
  }).join('');
  // gespielte Karten liegen vor dem jeweiligen Platz
  const played = v.trick.map((c, i) => {
    const p = pos.get(c.who);
    if (!p) return '';
    return `<div class="splay${full && c.who === v.suggest ? ' best' : ''}" style="left:${p.cx}%;top:${p.cy}%;z-index:${10 + i}">${cardHtml(c)}<span class="sorder">${i + 1}</span></div>`;
  }).join('');
  let center = '';
  if (v.phase === 'play' && !v.trick.length) center = `<div class="scenter">${esc(seatName(v, v.leader))} spielt aus</div>`;
  if (v.phase === 'bid') center = '<div class="scenter">Stiche ansagen …</div>';
  if (v.phase === 'deal') center = `<div class="scenter">${v.round ? `Runde ${v.round} ist vorbei` : 'Gleich wird ausgeteilt'}</div>`;
  el.innerHTML = `<div class="sfelt${seats.some((x) => x.dummy) ? ' with-dummy' : ''}">${seatHtml}${played}${center}
    ${v.lastTrick && !v.trick.length && v.phase !== 'deal' ? '<button class="btn ghost small slast" data-act="lastTrick">Letzter Stich</button>' : ''}</div>`;
}

// Platz der Kuh (bei 2 Spielern): Bild + verdeckter Stapel, antippen = Karte aufdecken
function dummySeatHtml(v, st, p) {
  const { inTrick, full } = info();
  const can = v.phase === 'play' && v.seats.length && !inTrick(DUMMY) && !full && st.count > 0;
  const img = C.ui.deck.dummyImage ? `<img class="skuh-img" src="${esc(C.ui.deck.base + C.ui.deck.dummyImage)}" alt="Lotta">` : '<span class="skuh-emoji" aria-hidden="true">🐮</span>';
  return `<div class="sseat s-right sdummy" data-seat="${DUMMY}" style="left:${p.x}%;top:${p.y}%">
    <div class="skuh">${img}
      <button class="skuh-stack${can ? ' can' : ''}" ${can ? 'data-act="dummy"' : 'disabled'} title="${can ? 'Karte von Lotta aufdecken' : ''}">${st.count ? `${cardHtml(null)}<span class="skuh-count">${st.count}</span>` : '<div class="sk slot"></div>'}</button>
    </div>
    <div class="sname"><b>Lotta</b></div>
    ${v.seats.length ? `<div class="sstats"><span>Stiche <b>${st.won}</b></span></div>` : ''}
    ${can ? '<div class="skuh-hint">antippen zum Aufdecken</div>' : ''}
  </div>`;
}

// ---------- Aktionsleiste unter dem Tisch ----------
function renderBar() {
  const { v, full, canPlay } = info();
  const el = q('#sbar');
  if (!v.started) { el.innerHTML = ''; return; }
  if (v.phase === 'deal') {
    const n = Math.min(dealSize ?? v.nextSize, v.maxSize);
    el.innerHTML = `<div class="sbar-row">
        <span class="sbar-label">${v.finished ? 'Spiel beendet – neues Spiel:' : 'Karten pro Person:'}</span>
        <button class="btn" data-size="-1"${n <= 1 ? ' disabled' : ''}>−</button>
        <b class="sdeal-n">${n}</b>
        <button class="btn" data-size="1"${n >= v.maxSize ? ' disabled' : ''}>+</button>
        <button class="btn primary big" data-act="deal" data-n="${n}">Austeilen</button>
      </div>
      <div class="sbar-row small">${v.players.length === 2 ? '<span class="muted">Lotta bekommt genauso viele Karten.</span>' : ''}
        ${v.sheet.length && !v.finished ? '<button class="btn ghost small" data-act="endGame">Spiel beenden & Sieger küren</button>' : ''}</div>`;
    return;
  }
  if (v.phase === 'bid') {
    const mine = v.seats.find((x) => x.id === v.me);
    if (!mine) { el.innerHTML = '<p class="muted">Du spielst ab der nächsten Runde mit.</p>'; return; }
    const waiting = v.seats.filter((x) => !x.dummy && !x.hasBid).map((x) => x.name);
    el.innerHTML = `<div class="sbar-row"><span class="sbar-label">Deine Ansage (${v.size} ${v.size === 1 ? 'Karte' : 'Karten'}):</span>
      <div class="sbids">${Array.from({ length: v.size + 1 }, (_, i) => `<button class="btn${mine.bid === i ? ' on' : ''}" data-bid="${i}">${i}</button>`).join('')}</div></div>
      ${waiting.length ? `<div class="sbar-row small muted">Noch nicht angesagt: ${waiting.map(esc).join(', ')} – die Ansagen werden gezeigt, sobald alle fertig sind.</div>` : ''}`;
    return;
  }
  if (full) {
    el.innerHTML = `<div class="sbar-row"><span class="sbar-label">Stich an:</span>
      ${v.seats.map((st) => `<button class="btn ${st.id === v.suggest ? 'primary' : ''}" data-take="${st.id}">${st.dummy ? '🐮 ' : ''}${esc(st.name)}</button>`).join('')}</div>
      <div class="sbar-row small muted">Vorschlag (gelb markiert): ${esc(seatName(v, v.suggest))}</div>`;
    return;
  }
  const missing = v.seats.filter((x) => !v.played.includes(x.id)).map((x) => x.name);
  el.innerHTML = `<div class="sbar-row small">${canPlay ? '<b>Leg eine Karte</b> – unten antippen.' : v.inRound ? 'Deine Karte liegt.' : ''}
    <span class="muted">${missing.length ? `Fehlt noch: ${missing.map(esc).join(', ')}` : ''}</span></div>`;
}

function renderHand() {
  const { v, canPlay } = info();
  const el = q('#shand');
  if (!v.started || !v.seats.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="shand-row">${v.hand.map((c) => cardHtml(c, { tag: 'button', attr: ` data-card="${c.id}"`, can: canPlay })).join('') || '<span class="muted">Keine Karten auf der Hand</span>'}</div>`;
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
    const extra = c.bonus ? `<small class="sbonus" title="Sonderpunkte">+${c.bonus} ⭐</small>`
      : c.lost ? `<small class="sbonus lost" title="Sonderpunkte verfallen – Ansage nicht getroffen">${c.lost} ⭐</small>` : '';
    return `<td><span class="sbw">${c.won}/${c.bid}</span><b class="${c.pts >= 0 ? 'plus' : 'minus'}">${c.pts > 0 ? '+' : ''}${c.pts}</b>${extra}</td>`;
  }).join('')}${hasDummy ? `<td class="muted">${r.dummy ?? '–'}</td>` : ''}</tr>`).join('');
  el.innerHTML = `<details class="sblock-d"${v.phase === 'deal' && v.sheet.length ? ' open' : ''}><summary><b>Spielblock</b> <span class="muted">${ps.map((p) => `${esc(p.name)} ${v.totals[p.id] ?? 0}`).join(' · ')}</span></summary>
    <div class="sblock-scroll"><table class="stable">
      <thead><tr><th>Runde</th>${ps.map((p) => `<th style="--pc:${p.color}"><span class="dot"></span>${esc(p.name)}</th>`).join('')}${hasDummy ? '<th>🐮</th>' : ''}</tr></thead>
      <tbody>${rows || `<tr><td colspan="${ps.length + 1 + (hasDummy ? 1 : 0)}" class="muted">Noch keine Runde gespielt.</td></tr>`}</tbody>
      <tfoot><tr><th>Summe</th>${ps.map((p) => `<td><b>${v.totals[p.id] ?? 0}</b></td>`).join('')}${hasDummy ? '<td></td>' : ''}</tr></tfoot>
    </table></div>
    <p class="muted small-text">Pro Feld: Stiche/Ansage und Punkte. Genau getroffen: 20 pro Stich · daneben: −10 pro Stich Abweichung · 0 geschafft: 10 × Kartenzahl, sonst −10 × Kartenzahl.<br>
      ⭐ Sonderpunkte: 14 im Stich +10, schwarze 14 +20 · Pirat holt Meerjungfrau +20 · Meerjungfrau holt Kapitän +40 · Kapitän holt Pirat +30. Nur bei genau getroffener Ansage.</p></details>`;
}

// ---------- Bedienung ----------
function playCard(id) {
  const { v, canPlay, inTrick } = info();
  if (!canPlay) {
    if (v.phase === 'bid') return toast('Erst sagen alle ihre Stiche an.', 'error');
    if (v.phase === 'play' && inTrick(v.me)) return toast('Du hast in diesem Stich schon eine Karte gelegt.', 'error');
    if (v.phase === 'play') return toast('Der Stich ist voll – erst vergeben.', 'error');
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
      return modal(`<h2>Letzter Stich</h2><div class="modal-trick">${t.cards.map((c) => `<div class="mplay${c.who === t.who ? ' best' : ''}">${cardHtml(c)}<small>${esc(seatName(v, c.who))}</small></div>`).join('')}</div>
        ${t.bonus ? `<p class="muted small-text">⭐ Sonderpunkte: ${t.bonusParts.map(esc).join(', ')} = +${t.bonus}</p>` : ''}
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
    <p class="muted small-text">Die Website schlägt vor, wer den Stich bekommt, und zählt die Punkte – Reihenfolge und Farbe bedienen haltet ihr selbst ein. Vertan? „↶ Zurück“.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}
function showCards() {
  const ex = [...Object.keys(SUITS).map((c) => ({ k: 'suit', c, n: 14 })), ...Object.keys(SPECIAL).map((k) => ({ k }))];
  modal(`<h2>Die Karten</h2>
    <div class="modal-trick">${ex.map((c) => cardHtml(c)).join('')}</div>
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
    if (sz) { const { v } = info(); dealSize = Math.max(1, Math.min(v.maxSize, (dealSize ?? v.nextSize) + Number(sz.dataset.size))); return renderBar(); }
    const b = t.closest('[data-bid]');
    if (b) return C.act({ type: 'bid', n: Number(b.dataset.bid) });
    const tk = t.closest('[data-take]');
    if (tk) return C.act({ type: 'take', who: tk.dataset.take });
    const card = t.closest('[data-card]');
    if (card) return playCard(card.dataset.card);
  });
}
