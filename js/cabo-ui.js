// Oberfläche für das Verdeckte-Karten-Spiel: Tisch mit 4 verdeckten Karten pro Spieler, Stapel, Ablage.
import { q, esc, modal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
import { POWER, RULES } from './cabo.js';

let C = null; // { ui, act, copyLink, leave, openRename }
export function initCaboUI(ctx) { C = ctx; }

// ---------- lokale Zustände ----------
let sel = null;          // { kind: 'slot', owner, idx } | { kind: 'drawn' }
let mode = null;         // 'swap' (nächste angetippte Karte = Tauschpartner) | 'multi' (mehrere eigene wählen)
let multi = new Set();   // gewählte eigene Plätze für "mehrere gleiche tauschen"
let peekTimer = null;

export function onCaboEvent(ev) {
  if (ev.kind === 'cplay') flash('#cdiscard');
  if (ev.kind === 'cdraw') flash(ev.from === 'deck' ? '#cdeck' : '#cdiscard');
  // Der neue Zustand kommt direkt nach dem Ereignis – kurz warten, bis er gezeichnet ist
  if (ev.kind === 'cswap') setTimeout(() => animateSwap(ev), 40);
  if (ev.kind === 'creplace') setTimeout(() => pulse(`[data-slot="${ev.by}:${ev.idx}"]`), 40);
}

// Tausch sichtbar machen: beide Karten fliegen über Kreuz an ihren neuen Platz und leuchten kurz auf
function animateSwap(ev) {
  const slotA = q(`[data-slot="${ev.a.owner}:${ev.a.idx}"]`);
  const slotB = q(`[data-slot="${ev.b.owner}:${ev.b.idx}"]`);
  if (!slotA || !slotB || document.hidden) return;
  const cardA = slotA.querySelector('.ccard'), cardB = slotB.querySelector('.ccard');
  const ra = cardA.getBoundingClientRect(), rb = cardB.getBoundingClientRect();
  const fly = (card, from, to) => {
    const gh = card.cloneNode(true);
    gh.classList.add('cghost', 'cswapfly');
    gh.style.width = `${to.width}px`;
    gh.style.height = `${to.height}px`;
    gh.style.transformOrigin = '50% 50%';
    // Mitte auf Mitte, damit Größenwechsel (kleine ↔ große Karten) und Drehung sauber aussehen
    const at = (r) => `translate(${r.left + r.width / 2 - to.width / 2}px, ${r.top + r.height / 2 - to.height / 2}px)`;
    gh.style.transform = `${at(from)} scale(${from.width / to.width})`;
    document.body.appendChild(gh);
    void gh.offsetWidth;
    gh.style.transition = 'transform 650ms cubic-bezier(.45,.05,.3,1)';
    gh.style.transform = `${at(to)} scale(1) rotate(360deg)`;
    setTimeout(() => gh.remove(), 700);
  };
  // Karte, die jetzt bei A liegt, kam von B – und umgekehrt
  fly(cardA, rb, ra);
  fly(cardB, ra, rb);
  cardA.style.visibility = 'hidden';
  cardB.style.visibility = 'hidden';
  setTimeout(() => {
    cardA.style.visibility = '';
    cardB.style.visibility = '';
    pulse(`[data-slot="${ev.a.owner}:${ev.a.idx}"]`);
    pulse(`[data-slot="${ev.b.owner}:${ev.b.idx}"]`);
  }, 660);
}
function pulse(selector) {
  const el = q(selector);
  if (!el) return;
  el.classList.remove('cswapped');
  void el.offsetWidth;
  el.classList.add('cswapped');
  setTimeout(() => el.classList.remove('cswapped'), 1600);
}
function flash(sel0) {
  const el = q(sel0);
  if (!el) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

// ---------- Karten zeichnen ----------
function cardClass(v) {
  if (v === 0) return 'c0';
  if (v === 13) return 'c13';
  if (POWER[v] === 'PEEK') return 'cpeek';
  if (POWER[v] === 'SPY') return 'cspy';
  if (POWER[v] === 'SWAP') return 'cswap';
  return 'cnum';
}
// Gemalte Kartenvorderseiten: decks/tiefstapler/cards/<wert>.jpg (Originale in quellbilder/karten/tiefstapler)
const FACE_IMG = 'decks/tiefstapler/cards/';
function cardHtml(v, attrs = '', extra = '') {
  if (v == null) return `<div class="ccard back"${attrs}>${extra}</div>`;
  return `<div class="ccard img ${cardClass(v)}" style="background-image:url('${FACE_IMG}${v}.jpg')" role="img" aria-label="${v}${POWER[v] ? ' ' + POWER[v] : ''}"${attrs}>${extra}</div>`;
}

// ---------- Aufbau ----------
function skeleton() {
  return `
  <div id="game" class="game cabo-game">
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
      <div class="xmain cmain">
        <div class="cfelt">
          <section id="copps" class="copps"></section>
          <section id="ccenter" class="ccenter"></section>
          <section id="cme" class="cme"></section>
        </div>
      </div>
      <aside id="log" class="log"><div class="log-head">Verlauf <button class="icon-btn" data-act="log" aria-label="Schließen">✕</button></div><ol id="logList"></ol></aside>
    </div>
    <div id="cbar" class="selbar cbar" hidden></div>
    <div id="lobby"></div>
  </div>`;
}

const info = () => {
  const v = C.ui.view;
  const meP = v.players.find((p) => p.id === v.me);
  return { v, meP, isHost: !!(meP && meP.host), running: v.started && !v.revealed };
};
const pName = (v, id) => v.players.find((p) => p.id === id)?.name || '?';

export function render() {
  const ui = C.ui;
  const v = ui.view;
  if (!v || !ui.deck) return;
  let g = q('#game.cabo-game');
  if (!g) {
    document.getElementById('app').innerHTML = skeleton();
    g = q('#game.cabo-game');
    bind(g);
  }
  // Auswahl prüfen
  const meP = v.players.find((p) => p.id === v.me);
  if (sel && sel.kind === 'slot') { const pl = v.players.find((p) => p.id === sel.owner); if (!pl || !pl.slots[sel.idx]) { sel = null; mode = null; } }
  if (sel && sel.kind === 'drawn' && !(meP && meP.hasDrawn)) sel = null;
  for (const i of [...multi]) if (!meP || !meP.slots[i]) multi.delete(i);
  if (!v.started || v.revealed) { sel = null; mode = null; multi.clear(); }

  applyLog(ui);
  q('#codeBtn b').textContent = ui.code || '';
  q('#deckName').textContent = `${ui.deck.name} · Spiel ${v.game}${v.round ? ` · Runde ${v.round}` : ''}`;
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

  // Angeschaute Karten nach einigen Sekunden automatisch wieder zudecken
  const anyPeek = meP && v.players.some((p) => p.slots.some((s) => s && s.peeked));
  if (anyPeek && !peekTimer) peekTimer = setTimeout(() => { peekTimer = null; C.act({ type: 'unpeek' }); }, 6000);
  if (!anyPeek && peekTimer) { clearTimeout(peekTimer); peekTimer = null; }
}

function slotHtml(v, p, s, idx, big) {
  const key = `${p.id}:${idx}`;
  if (!s) return `<div class="cslot empty" data-drop="slot:${key}"></div>`;
  const cls = ['cslot'];
  if (sel && sel.kind === 'slot' && sel.owner === p.id && sel.idx === idx) cls.push('sel');
  if (p.id === v.me && multi.has(idx)) cls.push('multi');
  if (s.peeked) cls.push('peeked');
  if (s.up) cls.push('open');
  if (mode === 'swap') cls.push('pickable');
  const eyes = s.peekers.filter((w) => w !== v.me).map((w) => `<span class="ceye" title="${esc(pName(v, w))} schaut">👀</span>`).join('');
  const badge = (s.peeked && !s.up ? '<span class="cbadge">nur du siehst sie</span>' : '') + (eyes ? `<span class="ceyes">${eyes}</span>` : '');
  return `<div class="${cls.join(' ')}${big ? ' big' : ''}" data-slot="${key}" data-drop="slot:${key}" data-drag="slot:${key}">${cardHtml(s.v, '', badge)}<span class="cnum-label">${idx + 1}</span></div>`;
}

function renderOpps() {
  const { v } = info();
  // Reihenfolge wie am runden Tisch: ab dem Spieler nach mir, von links nach rechts
  const meIdx = v.players.findIndex((p) => p.id === v.me);
  const others = meIdx >= 0 ? [...v.players.slice(meIdx + 1), ...v.players.slice(0, meIdx)] : v.players;
  const m = others.length;
  const box = q('#copps');
  box.className = `copps n${Math.min(m, 4)}`;
  // ab 3 Mitspielern leicht gebogen (äußere Plätze tiefer) – wie um einen Tisch herum
  const lift = (k) => (m >= 3 ? Math.round((Math.abs(k - (m - 1) / 2) / ((m - 1) / 2)) * 34) : 0);
  box.innerHTML = others.map((p, k) => `
    <div class="copp${p.id === v.turn && !v.revealed ? ' cur' : ''}${p.connected ? '' : ' off'}" style="--pc:${p.color};--lift:${lift(k)}px">
      <div class="copp-head"><span class="dot"></span><b>${esc(p.name)}</b>
        ${p.id === v.turn && !v.revealed ? '<span class="tag">dran</span>' : ''}${p.id === v.caller ? '<span class="tag stop">Stopp!</span>' : ''}
        <span class="spacer"></span><span class="muted">${p.score} P.</span></div>
      <div class="cgrid small">${p.slots.map((s, i) => slotHtml(v, p, s, i, false)).join('')}</div>
      ${p.hasDrawn ? `<div class="cdrawn-other">hat gezogen: <span class="ctiny">${cardHtml(p.drawnV != null ? p.drawnV : null)}</span></div>` : ''}
      ${v.revealed && v.sums && v.sums.sums[p.id] != null ? `<div class="csum">Summe ${v.sums.sums[p.id]} → +${v.sums.pts[p.id]}</div>` : ''}
    </div>`).join('') || '<div class="opp-empty">Noch keine Mitspieler – teile den Raum-Code!</div>';
}

function renderCenter() {
  const { v, meP, running } = info();
  const myDrawn = meP && meP.hasDrawn ? meP.drawnV : null;
  q('#ccenter').innerHTML = `
    <div class="cpile">
      <div id="cdeck" class="cstack${running && meP && !meP.hasDrawn ? ' can' : ''}" data-act="draw" title="Karte ziehen">${cardHtml(null)}<span class="ccount">${v.deckCount}</span></div>
      <span class="cpile-label">Nachziehstapel</span>
    </div>
    <div class="cpile">
      <div id="cdiscard" class="cstack" data-act="discardTap" data-drop="discard" ${v.discardTop != null && running && meP && !meP.hasDrawn ? 'data-drag="discard"' : ''}>${v.discardTop != null ? cardHtml(v.discardTop) : '<div class="ccard slot"></div>'}<span class="ccount">${v.discardCount}</span></div>
      <span class="cpile-label">Ablage</span>
    </div>
    ${meP && meP.hasDrawn ? `<div class="cpile cmine">
      <div class="cstack drawn${sel && sel.kind === 'drawn' ? ' sel' : ''}" data-drawn="1" data-drag="drawn">${cardHtml(myDrawn)}</div>
      <span class="cpile-label">Gezogen</span>
      <div class="row"><button class="btn small" data-act="discardDrawn">Ablegen</button></div>
    </div>` : ''}
    ${v.revealed ? `<div class="cpile cround">
      <b>Runde ${v.round} aufgedeckt</b>
      <button class="btn primary" data-act="nextRound">${v.finished ? 'Neues Spiel' : 'Nächste Runde'}</button>
    </div>` : ''}`;
}

function renderMe() {
  const { v, meP, running } = info();
  const el = q('#cme');
  if (!meP || !v.started) { el.innerHTML = ''; return; }
  const myTurn = v.turn === v.me && running;
  el.innerHTML = `
    <div class="cme-head" style="--pc:${meP.color}"><span class="dot"></span><b>Deine Karten</b>
      ${myTurn ? '<span class="tag">du bist dran</span>' : v.turn && running ? `<span class="muted">${esc(pName(v, v.turn))} ist dran</span>` : ''}
      ${meP.id === v.caller ? '<span class="tag stop">Stopp!</span>' : ''}
      <span class="spacer"></span><span class="muted">${meP.score} Punkte · 🏆 ${meP.wins}</span></div>
    <div class="cgrid">${meP.slots.map((s, i) => slotHtml(v, meP, s, i, true)).join('')}</div>
    ${v.revealed && v.sums ? `<div class="csum big">Deine Summe: ${v.sums.sums[meP.id]} → +${v.sums.pts[meP.id]} Punkte</div>` : ''}
    ${running ? `<div class="cactions">
      ${mode === 'multi' ? `<button class="btn primary" data-act="multiDo"${multi.size >= 1 ? '' : ' disabled'}>${multi.size} gleiche gegen die gezogene tauschen</button><button class="btn ghost" data-act="cancelMode">Abbrechen</button>` : `
      <button class="btn shout" data-act="call" style="--sc:#ff6b6b"${v.caller ? ' disabled' : ''}>📣 Stopp!</button>
      <button class="btn small" data-act="passTurn">Zug weitergeben</button>
      <button class="btn small" data-act="penalty">Strafkarte</button>
      <button class="btn small" data-act="reveal">Alle aufdecken & zählen</button>`}
    </div>` : ''}`;
}

// Leiste mit Möglichkeiten für die angetippte Karte
function renderBar() {
  const { v, meP } = info();
  const el = q('#cbar');
  if (mode === 'swap' && sel) {
    el.hidden = false;
    el.innerHTML = `<div class="selbar-title">Tauschen: tippe jetzt die zweite Karte an</div><div class="selbar-btns"><button class="btn ghost small" data-act="cancelMode">Abbrechen</button></div>`;
    return;
  }
  if (!sel || mode) { el.hidden = true; el.innerHTML = ''; return; }
  const btns = [];
  let title = '';
  if (sel.kind === 'drawn') {
    title = 'Deine gezogene Karte';
    btns.push(['Ablegen', 'discardDrawn']);
    btns.push(['Mehrere gleiche tauschen …', 'multiStart']);
  } else {
    const p = v.players.find((x) => x.id === sel.owner);
    const s = p.slots[sel.idx];
    const own = p.id === v.me;
    title = own ? `Deine Karte ${sel.idx + 1}` : `Karte ${sel.idx + 1} von ${p.name}`;
    btns.push([own ? '👀 Anschauen' : '👀 Anschauen (Spy)', 'peek']);
    if (own && meP.hasDrawn) btns.push(['↔ Gegen gezogene tauschen', 'replace']);
    btns.push(['🔄 Tauschen mit …', 'swapStart']);
    if (own) btns.push([s.up ? 'Wieder umdrehen' : 'Aufdecken (für alle)', 'flip']);
    btns.push(['Auf die Ablage legen', 'toDiscard']);
  }
  el.hidden = false;
  el.innerHTML = `<div class="selbar-title">${esc(title)}</div><div class="selbar-btns">${btns.map(([t, a]) => `<button class="btn small" data-act="${a}">${esc(t)}</button>`).join('')}<button class="btn ghost small" data-act="cancelSel">Abbrechen</button></div>`;
}

// ---------- Bedienung ----------
function onAct(name) {
  const { v, meP } = info();
  const ref = sel && sel.kind === 'slot' ? { owner: sel.owner, idx: sel.idx } : null;
  const done = () => { sel = null; mode = null; render(); };
  switch (name) {
    case 'undo': sel = null; mode = null; return C.act({ type: 'undo' });
    case 'log': return toggleLog(C.ui);
    case 'menu': return openMenu();
    case 'copy': return C.copyLink();
    case 'start': return C.act({ type: 'start' });
    case 'leave': return C.leave();
    case 'draw': if (meP?.hasDrawn) return toast('Du hast schon eine Karte gezogen.', 'error'); return C.act({ type: 'draw' });
    case 'discardTap': if (meP?.hasDrawn) return C.act({ type: 'discardDrawn' }); return C.act({ type: 'takeDiscard' });
    case 'discardDrawn': sel = null; return C.act({ type: 'discardDrawn' });
    case 'peek': done(); return C.act({ type: 'peek', ...ref });
    case 'replace': done(); return C.act({ type: 'replace', idx: ref.idx });
    case 'flip': done(); return C.act({ type: 'flip', ...ref });
    case 'toDiscard': done(); return C.act({ type: 'toDiscard', ...ref });
    case 'swapStart': mode = 'swap'; return render();
    case 'multiStart': sel = null; mode = 'multi'; multi.clear(); toast('Tippe die gleichen Karten an, die du tauschen willst.'); return render();
    case 'multiDo': { const idxs = [...multi]; multi.clear(); mode = null; return C.act({ type: 'replace', idxs }); }
    case 'cancelMode': case 'cancelSel': multi.clear(); return done();
    case 'call': return confirmModal('„Stopp!“ rufen?', 'Alle anderen haben danach noch einen Zug, dann wird aufgedeckt.', () => C.act({ type: 'call' }));
    case 'passTurn': return C.act({ type: 'passTurn' });
    case 'penalty': return confirmModal('Strafkarte nehmen?', 'Du bekommst eine verdeckte Karte vom Stapel dazu.', () => C.act({ type: 'penalty' }));
    case 'reveal': return confirmModal('Alle Karten aufdecken?', 'Die Runde endet, die Summen werden gezählt und eingetragen.', () => C.act({ type: 'reveal' }));
    case 'nextRound': return C.act({ type: 'nextRound' });
  }
  void v;
}
function openMenu() {
  const { v, isHost } = info();
  const items = [['Spielregeln', showRules], ['Punktestand', showScores], ['Meinen Namen ändern', C.openRename], ['Einladungslink kopieren', C.copyLink]];
  if (isHost) {
    items.push(['Punkte & Siege zurücksetzen', () => confirmModal('Alles auf 0 setzen?', 'Punkte und Siege aller Spieler werden zurückgesetzt.', () => C.act({ type: 'resetScores' }))]);
    for (const p of v.players) if (p.id !== v.me) items.push([`${p.name} aus dem Raum entfernen`, () => confirmModal(`${p.name} entfernen?`, 'Die Karten kommen auf die Ablage.', () => C.act({ type: 'kick', pid: p.id })), 'danger']);
  }
  items.push([C.ui.mode === 'host' ? 'Raum schließen' : 'Raum verlassen', C.leave, 'danger']);
  listModal('Menü', items);
}
function showRules() {
  modal(`<h2>Spielregeln: ${esc(C.ui.deck.name)}</h2><ul class="rules">${RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p class="muted small-text">Die Website prüft keine Regeln – ihr spielt wie am echten Tisch. Angeschaute Karten sieht nur, wer schaut (die anderen sehen 👀). Vertan? „↶ Zurück“.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}
function showScores() {
  const { v } = info();
  const list = [...v.players].sort((a, b) => a.score - b.score);
  modal(`<h2>Punktestand</h2><ol class="ranking">${list.map((p) => `<li style="--pc:${p.color}"><span class="dot"></span><b>${esc(p.name)}</b><span class="pts">${p.score}</span></li>`).join('')}</ol>
    <p class="muted small-text">Wenige Punkte sind gut. Über 100 → Spielende.</p><div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}

function clickSlot(key) {
  const { v, running } = info();
  if (!running) return;
  const [owner, idxS] = key.split(':');
  const idx = Number(idxS);
  if (mode === 'multi') {
    if (owner !== v.me) return toast('Nur eigene Karten.', 'error');
    if (multi.has(idx)) multi.delete(idx); else multi.add(idx);
    return render();
  }
  if (mode === 'swap' && sel) {
    const a = sel.kind === 'slot' ? { owner: sel.owner, idx: sel.idx } : null;
    sel = null; mode = null;
    if (a && !(a.owner === owner && a.idx === idx)) return C.act({ type: 'swap', a, b: { owner, idx } });
    return render();
  }
  sel = sel && sel.kind === 'slot' && sel.owner === owner && sel.idx === idx ? null : { kind: 'slot', owner, idx };
  render();
}

// ---------- Ziehen & Ablegen per Maus/Finger ----------
const drag = { el: null, src: null, x0: 0, y0: 0, pid: null, on: false, ghost: null, hot: null, justDropped: false };
function onDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  const el = e.target.closest('[data-drag]');
  if (!el || !info().running) return;
  Object.assign(drag, { el, src: el.dataset.drag, x0: e.clientX, y0: e.clientY, pid: e.pointerId, on: false, hot: null });
}
function onMove(e) {
  if (!drag.el || e.pointerId !== drag.pid) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
    const card = drag.el.querySelector('.ccard') || drag.el;
    const r = card.getBoundingClientRect();
    const gh = card.cloneNode(true);
    gh.classList.add('cghost');
    gh.style.width = `${r.width}px`;
    gh.style.height = `${r.height}px`;
    document.body.appendChild(gh);
    Object.assign(drag, { on: true, ghost: gh, w: r.width, h: r.height });
    drag.el.classList.add('dragging');
    document.body.classList.add('is-dragging');
  }
  e.preventDefault();
  drag.ghost.style.transform = `translate(${e.clientX - drag.w / 2}px, ${e.clientY - drag.h / 2}px) rotate(4deg)`;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const t = el ? el.closest('[data-drop]') : null;
  if (t !== drag.hot) { drag.hot?.classList.remove('drop-hot'); t?.classList.add('drop-hot'); drag.hot = t; }
}
function onUp(e, cancelled) {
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
  if (cancelled) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const t = el ? el.closest('[data-drop]') : null;
  if (!t) return;
  const { v } = info();
  const target = t.dataset.drop;
  const src = d.src;
  sel = null; mode = null;
  const slotOf = (str) => { const [, owner, idx] = str.split(':'); return { owner, idx: Number(idx) }; };
  if (src === 'drawn') {
    if (target === 'discard') return C.act({ type: 'discardDrawn' });
    const s = slotOf(target);
    if (s.owner !== v.me) return toast('Die gezogene Karte kannst du nur gegen eine eigene Karte tauschen.', 'error');
    return C.act({ type: 'replace', idx: s.idx });
  }
  if (src === 'discard') {
    if (target === 'discard') return;
    const s = slotOf(target);
    if (s.owner !== v.me) return toast('Nur gegen eine eigene Karte tauschen.', 'error');
    C.act({ type: 'takeDiscard' });
    C.act({ type: 'replace', idx: s.idx });
    return;
  }
  if (src.startsWith('slot:')) {
    const a = slotOf(src);
    if (target === 'discard') return C.act({ type: 'toDiscard', ...a });
    const b = slotOf(target);
    if (a.owner === b.owner && a.idx === b.idx) return;
    return C.act({ type: 'swap', a, b });
  }
}
window.addEventListener('pointermove', onMove, { passive: false });
window.addEventListener('pointerup', (e) => onUp(e, false));
window.addEventListener('pointercancel', (e) => onUp(e, true));

function bind(g) {
  g.addEventListener('pointerdown', onDown);
  g.addEventListener('click', (e) => {
    if (drag.justDropped) return;
    const t = e.target;
    const a = t.closest('[data-act]');
    if (a) { if (!a.disabled) onAct(a.dataset.act); return; }
    if (t.closest('#codeBtn')) return C.copyLink();
    const dr = t.closest('[data-drawn]');
    if (dr) { sel = sel && sel.kind === 'drawn' ? null : { kind: 'drawn' }; mode = null; return render(); }
    const sl = t.closest('[data-slot]');
    if (sl) return clickSlot(sl.dataset.slot);
    if (sel && !t.closest('#cbar')) { sel = null; mode = null; render(); }
  });
}
