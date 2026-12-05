// Oberfläche für das Aufbau-Stapel-Spiel: runder Tisch – Mitspieler oben, in der Mitte ein Kreis
// mit 4 Stapel-Plätzen, unten du mit Spielerstapel, 4 Hilfsstapeln und deiner Hand.
// Bedienung: Karte antippen → Ziel antippen, oder Karte direkt aufs Ziel ziehen.
import { q, esc, modal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
import { RULES, cardText } from './stapel.js';

let C = null; // { ui, act, copyLink, leave, openRename }
export function initStapelUI(ctx) { C = ctx; }

let sel = null;        // { from: 'hand', cid } | { from: 'stock' } | { from: 'side', i }
let stockPick = null;  // gewählte Größe des Spielerstapels vor dem Austeilen (lokal)

export function onStapelEvent(ev) {
  if (ev.kind === 'spDone') setTimeout(() => doneFx(ev.to), 30);
  if (ev.kind === 'spPlay') setTimeout(() => pop(`[data-build="${ev.to}"]`), 30);
  if (ev.kind === 'spTurn' && C && C.ui.view && ev.pid === C.ui.view.me) toast('Du bist dran – erst ziehen!');
}
function pop(selector) {
  const el = q(selector);
  if (!el) return;
  el.classList.remove('hspop');
  void el.offsetWidth;
  el.classList.add('hspop');
}
function doneFx(i) {
  const el = q(`[data-build="${i}"]`);
  if (!el) return;
  const fx = document.createElement('div');
  fx.className = 'hs-donefx';
  fx.textContent = '12 ✓';
  el.appendChild(fx);
  setTimeout(() => fx.remove(), 1300);
}

// ---------- Karten ----------
const colOf = (c) => (c.j ? 'j' : c.n <= 4 ? 'b' : c.n <= 8 ? 'g' : 'r');
function cardHtml(c, o = {}) {
  const cls = ['hsk'];
  if (o.cls) cls.push(o.cls);
  if (!c) return `<div class="${cls.join(' ')} back"><span class="hsb">★</span></div>`;
  cls.push(`hs-${colOf(c)}`);
  if (o.sel) cls.push('sel');
  const sym = c.j ? '★' : c.n;
  const as = c.j && o.as ? `<span class="hsas">= ${o.as}</span>` : '';
  return `<div class="${cls.join(' ')}"${o.attr || ''} title="${esc(cardText(c))}"><span class="hsn">${sym}</span><span class="hsc">${sym}</span><span class="hsc2">${sym}</span>${as}</div>`;
}
const slotHtml = (extra = '') => `<div class="hsk hs-slot">${extra}</div>`;

// ---------- Aufbau ----------
function skeleton() {
  return `
  <div id="game" class="game stapel-game">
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
      <div class="xmain hsmain">
        <div class="hsfelt">
          <section id="hsopps" class="hsopps"></section>
          <section id="hscenter" class="hscenter"></section>
          <section id="hsme" class="hsme"></section>
        </div>
        <section id="hsbar" class="hsbar"></section>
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
  let g = q('#game.stapel-game');
  if (!g) {
    document.getElementById('app').innerHTML = skeleton();
    g = q('#game.stapel-game');
    bind(g);
  }
  if (!validSel()) sel = null;

  applyLog(ui);
  q('#codeBtn b').textContent = ui.code || '';
  q('#deckName').textContent = `${ui.deck.name} · Spiel ${v.game}`;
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

// Ist die Auswahl noch gültig?
function validSel() {
  const { v, meP, myTurn } = info();
  if (!sel || !myTurn || !meP) return false;
  if (sel.from === 'hand') return v.hand.some((c) => c.id === sel.cid);
  if (sel.from === 'stock') return !!meP.stockTop;
  if (sel.from === 'side') return meP.side[sel.i] && meP.side[sel.i].length > 0;
  return false;
}
function selCard() {
  const { v, meP } = info();
  if (!sel) return null;
  if (sel.from === 'hand') return v.hand.find((c) => c.id === sel.cid) || null;
  if (sel.from === 'stock') return meP.stockTop;
  const sp = meP.side[sel.i];
  return sp[sp.length - 1];
}
const fits = (c, pile) => !!c && (c.j || c.n === pile.count + 1);

// ---------- Mitspieler oben ----------
function renderOpps() {
  const { v } = info();
  const el = q('#hsopps');
  const meIdx = v.players.findIndex((p) => p.id === v.me);
  const others = meIdx >= 0 ? [...v.players.slice(meIdx + 1), ...v.players.slice(0, meIdx)] : v.players;
  const m = others.length;
  el.className = `hsopps n${Math.min(m, 4)}`;
  if (!v.started) { el.innerHTML = ''; return; }
  const lift = (k) => (m >= 3 ? Math.round((Math.abs(k - (m - 1) / 2) / ((m - 1) / 2)) * 30) : 0);
  el.innerHTML = others.map((p, k) => {
    const cur = v.phase === 'play' && v.turn === p.id;
    const side = p.side.map((sp) => {
      const top = sp[sp.length - 1];
      return `<div class="hspile">${top ? cardHtml(top) : slotHtml()}${sp.length > 1 ? `<span class="hscount">${sp.length}</span>` : ''}</div>`;
    }).join('');
    return `<div class="hsopp${cur ? ' cur' : ''}${p.connected ? '' : ' off'}" style="--pc:${p.color};--lift:${lift(k)}px">
      <div class="hshead"><span class="dot"></span><b>${esc(p.name)}</b>${cur ? '<span class="tag">dran</span>' : ''}<span class="spacer"></span><span class="muted">✋${p.handCount} · 🏆${p.wins}</span></div>
      ${p.playing ? `<div class="hsrow">
        <div class="hspile hsstock">${p.stockTop ? cardHtml(p.stockTop) : slotHtml('✓')}<span class="hscount big">${p.stockCount}</span></div>
        <div class="hsside">${side}</div>
      </div>` : '<div class="muted small-text">spielt ab dem nächsten Spiel mit</div>'}
    </div>`;
  }).join('') || '<div class="opp-empty">Noch keine Mitspieler – teile den Raum-Code!</div>';
}

// ---------- Kreis in der Mitte ----------
function renderCenter() {
  const { v, myTurn } = info();
  const el = q('#hscenter');
  if (!v.started) { el.innerHTML = ''; return; }
  const c = selCard();
  const slots = v.build.map((pl, i) => {
    const ok = myTurn && c && fits(c, pl);
    const inner = pl.top ? cardHtml(pl.top, { as: pl.top.j ? pl.count : null }) : slotHtml();
    return `<div class="hsbuild${ok ? ' ok' : ''}${myTurn && c && !ok ? ' no' : ''}" data-build="${i}">${inner}${pl.count ? `<span class="hsneed">${pl.count < 12 ? `→ ${pl.count + 1}` : ''}</span>` : ''}</div>`;
  }).join('');
  const left = v.drawCount + v.doneCount;
  const drawPile = `<div class="hsdrawpile${v.mustDraw ? ' must' : ''}"${v.mustDraw ? ' data-act="draw"' : ''} title="Nachziehstapel">
      ${left ? cardHtml(null) : slotHtml()}<span class="hscount">${v.drawCount}</span>
      <small class="hslabel">Ziehen</small></div>`;
  el.innerHTML = `<div class="hscircle">
      <div class="hsbuilds">${drawPile}<span class="hssep"></span>${slots}</div>
    </div>`;
}

// ---------- Du unten ----------
function renderMe() {
  const { v, meP, myTurn } = info();
  const el = q('#hsme');
  if (!meP || !v.started) { el.innerHTML = ''; return; }
  if (!meP.playing) {
    el.innerHTML = `<div class="hshead hsmehead" style="--pc:${meP.color}"><span class="dot"></span><b>Du</b><span class="spacer"></span><span class="muted">🏆 ${meP.wins}</span></div>
      <p class="muted" style="text-align:center">${v.phase === 'play' ? 'Du spielst ab dem nächsten Spiel mit.' : ''}</p>`;
    return;
  }
  const isSel = (from, x) => sel && sel.from === from && (from !== 'hand' || sel.cid === x) && (from !== 'side' || sel.i === x);
  const handSel = sel && sel.from === 'hand';
  const stock = `<div class="hspile hsstock mine${isSel('stock') ? ' sel' : ''}"${meP.stockTop && myTurn ? ' data-src="stock"' : ''}>
      ${meP.stockTop ? cardHtml(meP.stockTop, { sel: isSel('stock') }) : slotHtml('✓')}<span class="hscount big">${meP.stockCount}</span>
      <small class="hslabel">Spielerstapel</small></div>`;
  const side = meP.side.map((sp, i) => {
    const show = sp.slice(-5);
    const cards = show.map((c, k) => {
      const top = k === show.length - 1;
      return `<div class="hsfan-card" style="--k:${k}">${cardHtml(c, { sel: top && isSel('side', i) })}</div>`;
    }).join('');
    const src = sp.length && myTurn ? ` data-src="side:${i}"` : '';
    return `<div class="hspile hsfan${handSel ? ' target' : ''}" data-side="${i}"${src} style="--n:${Math.max(show.length, 1)}">
      ${sp.length ? cards : slotHtml()}${sp.length > 5 ? `<span class="hscount">${sp.length}</span>` : ''}</div>`;
  }).join('');
  const hand = v.hand.map((c) => `<div class="hshandc${isSel('hand', c.id) ? ' sel' : ''}"${myTurn ? ` data-src="hand:${c.id}"` : ''}>${cardHtml(c, { sel: isSel('hand', c.id) })}</div>`).join('');
  el.innerHTML = `
    <div class="hshead hsmehead" style="--pc:${meP.color}"><span class="dot"></span><b>Du</b>
      ${myTurn ? '<span class="tag">du bist dran</span>' : v.phase === 'play' ? `<span class="muted">${esc(pName(v, v.turn))} ist dran</span>` : ''}
      <span class="spacer"></span><span class="muted">🏆 ${meP.wins}</span></div>
    <div class="hsrow mine">${stock}<div class="hsside mine">${side}</div></div>
    <div class="hshand${myTurn ? ' can' : ''}">${hand || '<span class="muted">Keine Handkarten</span>'}</div>`;
}

// ---------- Leiste unter dem Tisch ----------
function renderBar() {
  const { v, isHost } = info();
  const el = q('#hsbar');
  if (!v.started) { el.innerHTML = ''; return; }
  if (v.phase === 'setup') {
    const n = Math.min(stockPick ?? v.defaultStock, v.maxStock);
    el.innerHTML = `<div class="sbar-row">
        <span class="sbar-label">Spielerstapel:</span>
        <button class="btn" data-stock="-5"${n <= 5 ? ' disabled' : ''}>−5</button>
        <button class="btn" data-stock="-1"${n <= 1 ? ' disabled' : ''}>−</button>
        <b class="sdeal-n">${n}</b>
        <button class="btn" data-stock="1"${n >= v.maxStock ? ' disabled' : ''}>+</button>
        <button class="btn" data-stock="5"${n >= v.maxStock ? ' disabled' : ''}>+5</button>
        <button class="btn primary big" data-act="deal" data-n="${n}">Austeilen</button>
      </div>`;
    return;
  }
  if (v.phase === 'over') {
    el.innerHTML = `<div class="sbar-row"><span class="sbar-label">🏆 ${esc(pName(v, v.winner))} hat gewonnen!</span>
      <button class="btn primary big" data-act="again">Nochmal spielen</button></div>`;
    return;
  }
  const t = v.players.find((p) => p.id === v.turn);
  if (isHost && t && !t.connected && t.id !== v.me) {
    el.innerHTML = `<div class="sbar-row small"><span>${esc(t.name)} ist offline.</span><button class="btn small" data-act="skipTurn">Zug weitergeben</button></div>`;
    return;
  }
  el.innerHTML = '';
}

// ---------- Bedienung ----------
function srcFrom(str) {
  if (str === 'stock') return { from: 'stock' };
  if (str.startsWith('side:')) return { from: 'side', i: Number(str.slice(5)) };
  if (str.startsWith('hand:')) return { from: 'hand', cid: str.slice(5) };
  return null;
}
function sameSrc(a, b) { return a && b && a.from === b.from && a.cid === b.cid && a.i === b.i; }

function playTo(src, bi) {
  const { v } = info();
  const pile = v.build[bi];
  const saved = sel;
  sel = src;
  const c = selCard();
  sel = saved;
  if (!c) return;
  if (!fits(c, pile)) { toast(pile.count ? `Hier passt nur eine ${pile.count + 1} (oder ein Joker).` : 'Ein Stapel beginnt mit einer 1 (oder einem Joker).', 'error'); return; }
  sel = null;
  C.act({ type: 'play', from: src.from, cid: src.cid, i: src.i, to: bi });
}
function discardTo(src, i) {
  if (!src || src.from !== 'hand') { toast('Auf die Hilfsstapel kommen nur Karten von der Hand.', 'error'); return; }
  sel = null;
  C.act({ type: 'discard', cid: src.cid, i });
}

function onAct(name, el) {
  const { v } = info();
  switch (name) {
    case 'undo': sel = null; return C.act({ type: 'undo' });
    case 'log': return toggleLog(C.ui);
    case 'menu': return openMenu();
    case 'copy': return C.copyLink();
    case 'start': return C.act({ type: 'start' });
    case 'leave': return C.leave();
    case 'deal': stockPick = Number(el.dataset.n); return C.act({ type: 'deal', size: stockPick });
    case 'again': return C.act({ type: 'newGame' });
    case 'skipTurn': return C.act({ type: 'skipTurn' });
    case 'draw': sel = null; return C.act({ type: 'draw' });
  }
  void v;
}

function openMenu() {
  const { v, isHost } = info();
  const items = [['Spielregeln', showRules], ['Die Karten', showCards]];
  if (v.phase === 'play' && isHost) items.push(['Spiel abbrechen & neu austeilen', () => confirmModal('Spiel abbrechen?', 'Alle Karten werden eingesammelt, danach wird neu ausgeteilt.', () => C.act({ type: 'newGame' }))]);
  items.push(['Meinen Namen ändern', C.openRename], ['Einladungslink kopieren', C.copyLink]);
  if (isHost) for (const p of v.players) if (p.id !== v.me) items.push([`${p.name} aus dem Raum entfernen`, () => confirmModal(`${p.name} entfernen?`, 'Seine Karten kommen zu den fertigen Stapeln.', () => C.act({ type: 'kick', pid: p.id })), 'danger']);
  items.push([C.ui.mode === 'host' ? 'Raum schließen' : 'Raum verlassen', C.leave, 'danger']);
  listModal('Menü', items);
}
function showRules() {
  modal(`<h2>Spielregeln: ${esc(C.ui.deck.name)}</h2><ul class="rules">${RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p class="muted small-text">Die Website prüft nur, ob eine Karte auf einen Mittelstapel passt, und dass erst gezogen wird. Vertan? „↶ Zurück“.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}
function showCards() {
  const ex = [1, 4, 5, 8, 9, 12].map((n) => ({ n }));
  modal(`<h2>Die Karten</h2><div class="modal-trick hs-cards">${ex.map((c) => cardHtml(c)).join('')}${cardHtml({ j: true })}</div>
    <ul class="rules"><li>Zahlen 1–12, jede 12× (144 Karten). Die Farben (1–4 blau, 5–8 grün, 9–12 rot) dienen nur der Übersicht.</li>
    <li>18 Joker (★) – zählen als jede Zahl.</li></ul>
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
    const st = t.closest('[data-stock]');
    if (st) { const { v } = info(); stockPick = Math.max(1, Math.min(v.maxStock, (stockPick ?? v.defaultStock) + Number(st.dataset.stock))); return renderBar(); }
    const { v, myTurn } = info();
    const b = t.closest('[data-build]');
    if (b) {
      if (!sel) { if (myTurn) toast('Erst eine Karte antippen.'); return; }
      return playTo(sel, Number(b.dataset.build));
    }
    const side = t.closest('[data-side]');
    if (side && sel && sel.from === 'hand') return discardTo(sel, Number(side.dataset.side));
    const src = t.closest('[data-src]');
    if (src && v.mustDraw) { toast('Zieh zuerst vom Nachziehstapel.'); return pop('.hsdrawpile'); }
    if (src) {
      const s = srcFrom(src.dataset.src);
      sel = sameSrc(sel, s) ? null : s;
      return render();
    }
    if (v.phase === 'play' && !myTurn && t.closest('#hsme .hsk:not(.hs-slot)')) return toast(`${pName(v, v.turn)} ist dran.`);
    if (sel && !t.closest('.hsk')) { sel = null; render(); }
  });
}

// ---------- Ziehen (Karte aufs Ziel ziehen) ----------
const drag = { el: null, src: null, x0: 0, y0: 0, pid: null, on: false, ghost: null, hot: null, justDropped: false };
function onDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  const el = e.target.closest('#hsme [data-src]');
  if (!el || !info().myTurn) return;
  if (info().v.mustDraw) return;
  const card = el.querySelector('.hsfan-card:last-child .hsk') || el.querySelector('.hsk');
  Object.assign(drag, { el: card, src: srcFrom(el.dataset.src), x0: e.clientX, y0: e.clientY, pid: e.pointerId, on: false, hot: null });
}
function dropAt(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  return el.closest('[data-build]') || (drag.src.from === 'hand' ? el.closest('#hsme [data-side]') : null);
}
function onMove(e) {
  if (!drag.el || e.pointerId !== drag.pid) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
    const r = drag.el.getBoundingClientRect();
    const gh = drag.el.cloneNode(true);
    gh.classList.add('hsghost');
    gh.classList.remove('sel');
    gh.style.width = `${r.width}px`;
    gh.style.height = `${r.height}px`;
    document.body.appendChild(gh);
    Object.assign(drag, { on: true, ghost: gh, w: r.width, h: r.height });
    drag.el.classList.add('dragging');
    document.body.classList.add('is-dragging');
    sel = drag.src;
    renderCenter();
  }
  e.preventDefault();
  drag.ghost.style.transform = `translate(${e.clientX - drag.w / 2}px, ${e.clientY - drag.h / 2}px) rotate(4deg)`;
  const t = dropAt(e.clientX, e.clientY);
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
  if (!t) { sel = null; render(); return; }
  if (t.dataset.build != null) playTo(d.src, Number(t.dataset.build));
  else discardTo(d.src, Number(t.dataset.side));
  sel = null;
  render();
}
window.addEventListener('pointermove', onMove, { passive: false });
window.addEventListener('pointerup', (e) => endDrag(e, false));
window.addEventListener('pointercancel', (e) => endDrag(e, true));
