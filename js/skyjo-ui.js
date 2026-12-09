// Oberfläche für das Auslage-Spiel "Tiefflieger" – gebaut fürs Querformat (Mac, iPad):
// links die Gegner (Auslage um 180° gedreht, also zum Gegner hin), in der Mitte Ziehstapel/Ablage/gezogene Karte,
// rechts groß deine 3 × 4 Karten. Hochkant/schmal: untereinander.
// Bedienung: Stapel antippen = ziehen/nehmen, dann eigene Karte antippen = tauschen,
// oder (nur gezogene Karte) auf die Ablage = abwerfen und eine verdeckte Karte aufdecken. Ziehen per Finger/Maus geht auch.
import { q, esc, modal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
import { GOAL, COUNTS } from './skyjo.js';

let C = null; // { ui, act, copyLink, leave, openRename }
export function initSkyjoUI(ctx) { C = ctx; }

export function onSkyjoEvent(ev) {
  if (!C || !C.ui.view || C.ui.view.kind !== 'skyjo') return;
  const me = C.ui.view.me;
  if (ev.kind === 'skTurn' && ev.pid === me) toast('Du bist dran!');
  if (ev.kind === 'skLast') toast(`${ev.name} hat alles aufgedeckt – letzte Runde!`);
  if (ev.kind === 'skDraw') setTimeout(() => pop('.tfhold .tf'), 30);
  if (ev.kind === 'skSwap') setTimeout(() => pop(`[data-p="${ev.pid}"] [data-i="${ev.i}"] .tf`), 30);
  if (ev.kind === 'skCols') {
    const p = C.ui.view.players.find((x) => x.id === ev.pid);
    toast(`${ev.pid === me ? 'Du hast' : `${p ? p.name : '?'} hat`} 3 gleiche – Spalte fliegt raus!`);
  }
  if (ev.kind === 'skDeal') setTimeout(() => pop('.tfdraw .tf'), 30);
}
function pop(selector) {
  const el = q(selector);
  if (!el) return;
  el.classList.remove('tfpop');
  void el.offsetWidth;
  el.classList.add('tfpop');
}

// ---------- Karten ----------
const fmt = (v) => (v < 0 ? `−${-v}` : String(v));
const tone = (v) => (v < 0 ? 'neg' : v === 0 ? 'zero' : v <= 4 ? 'low' : v <= 8 ? 'mid' : 'high');
function imgFor(v) {
  const imgs = C.ui.deck.images || {};
  return v == null ? C.ui.deck.back : imgs[String(v)];
}
export function cardHtml(c, o = {}) {
  const cls = ['tf'];
  if (o.cls) cls.push(o.cls);
  const v = c && c.up !== false ? c.v : null;
  const img = c ? imgFor(v) : null;
  if (!c) return `<div class="${cls.join(' ')} gone"></div>`;
  if (img) return `<div class="${cls.join(' ')} img${v == null ? ' back' : ''}"><img src="${esc(C.ui.deck.base + img)}" alt="" draggable="false"></div>`;
  if (v == null) return `<div class="${cls.join(' ')} back"><span class="tfb">✈</span></div>`;
  return `<div class="${cls.join(' ')} t-${tone(v)}"><span class="tfc">${fmt(v)}</span><span class="tfn">${fmt(v)}</span><span class="tfc tfc2">${fmt(v)}</span></div>`;
}
const slotHtml = (t = '') => `<div class="tf slot">${t}</div>`;

// ---------- Aufbau ----------
function tfeleton() {
  return `
  <div id="game" class="game skyjo-game">
    <header class="topbar">
      <button id="codeBtn" class="room-code" title="Einladungslink kopieren">Raum <b></b></button>
      <span id="deckName" class="deck-name"></span>
      <span class="spacer"></span>
      <button id="undoBtn" class="btn small undo" data-act="undo">↶ Zurück</button>
      <button class="btn ghost small" data-act="scores">Punkte</button>
      <button class="btn ghost small" data-act="log">Verlauf</button>
      <button class="btn ghost small" data-act="menu">Menü</button>
    </header>
    <div id="status" class="status" hidden>Verbindung unterbrochen – verbinde neu …</div>
    <div class="xbody">
      <div class="tfbody">
        <section id="tfopps" class="tfopps"></section>
        <section id="tfcenter" class="tfcenter"></section>
        <section id="tfme" class="tfme"></section>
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
  let g = q('#game.skyjo-game');
  if (!g) {
    document.getElementById('app').innerHTML = tfeleton();
    g = q('#game.skyjo-game');
    bind(g);
    new ResizeObserver(fit).observe(q('.tfbody', g));
  }
  applyLog(ui);
  q('#codeBtn b').textContent = ui.code || '';
  q('#deckName').textContent = `${ui.deck.name} · Spiel ${v.game}${v.round ? ` · Runde ${v.round}` : ''}`;
  const undoBtn = q('#undoBtn');
  undoBtn.disabled = !v.undo;
  undoBtn.title = v.undo ? `Zurücknehmen: ${v.undo}` : 'Nichts zum Zurücknehmen';

  renderOpps();
  renderCenter();
  renderMe();
  fit();

  const logList = q('#logList');
  logList.innerHTML = v.log.map((e) => `<li>${esc(e.text)}</li>`).join('');
  logList.scrollTop = logList.scrollHeight;
  q('#lobby').innerHTML = v.started ? '' : lobbyHtml({ title: ui.deck.name, view: v, minPlayers: ui.deck.minPlayers, maxPlayers: ui.deck.maxPlayers, code: ui.code, isHost: ui.mode === 'host' });
  q('#status').hidden = !ui.lost;
}

function gridHtml(p, o = {}) {
  return `<div class="tfgrid${o.cls ? ` ${o.cls}` : ''}" data-p="${p.id}">${p.grid.map((c, i) => {
    const t = o.target ? o.target(c, i) : '';
    return `<div class="tfcell${t ? ` ${t}` : ''}" data-i="${i}">${c ? cardHtml(c) : slotHtml()}</div>`;
  }).join('')}</div>`;
}
const others = (v) => {
  const meIdx = v.players.findIndex((p) => p.id === v.me);
  return meIdx >= 0 ? [...v.players.slice(meIdx + 1), ...v.players.slice(0, meIdx)] : v.players;
};

// ---------- Gegner links (gedreht) ----------
function renderOpps() {
  const { v } = info();
  const el = q('#tfopps');
  if (!v.started) { el.innerHTML = ''; return; }
  const list = others(v).filter((p) => p.playing || v.phase === 'setup');
  el.innerHTML = list.map((p) => {
    const cur = v.phase === 'play' && v.turn === p.id;
    const last = v.ender && v.ender === p.id;
    return `<div class="tfopp${cur ? ' cur' : ''}${p.connected ? '' : ' off'}" style="--pc:${p.color}">
      <div class="tfhead"><span class="dot"></span><b>${esc(p.name)}</b>${cur ? '<span class="tag">dran</span>' : ''}${last ? '<span class="tag">fertig</span>' : ''}
        <span class="spacer"></span><span class="muted">offen ${p.open} · gesamt ${p.total}</span></div>
      ${p.grid.length ? gridHtml(p, { cls: 'flip' }) : '<p class="muted small-text">wartet aufs Austeilen</p>'}
    </div>`;
  }).join('') || '<div class="opp-empty">Noch keine Mitspieler – teile den Raum-Code!</div>';
}

// ---------- Mitte ----------
function renderCenter() {
  const { v, myTurn } = info();
  const el = q('#tfcenter');
  if (!v.started) { el.innerHTML = ''; return; }
  if (v.phase === 'setup') {
    el.innerHTML = `<div class="tfpanel"><h3>${esc(C.ui.deck.name)}</h3><p class="muted">Jeder bekommt 12 Karten in 3 Reihen à 4.</p>
      <button class="btn primary big" data-act="deal">Mischen & austeilen</button></div>`;
    return;
  }
  if (v.phase === 'roundOver' || v.phase === 'gameOver') {
    const r = v.lastRound;
    const rows = v.players.filter((p) => p.playing).sort((a, b) => a.total - b.total).map((p) => {
      const sc = r ? r.scores[p.id] : 0;
      const dbl = r && r.doubled && r.ender === p.id;
      return `<tr style="--pc:${p.color}"><td><span class="dot"></span> ${esc(p.name)}${r && r.ender === p.id ? ' <small class="muted">(beendet)</small>' : ''}</td>
        <td class="num">${sc}${dbl ? ' <small class="tfdbl">×2</small>' : ''}</td><td class="num"><b>${p.total}</b></td></tr>`;
    }).join('');
    const over = v.phase === 'gameOver';
    const best = Math.min(...v.players.filter((p) => p.playing).map((p) => p.total));
    el.innerHTML = `<div class="tfpanel">
      <h3>${over ? `🏆 ${esc(v.players.filter((p) => p.playing && p.total === best).map((p) => p.name).join(' & '))} gewinnt!` : `Runde ${v.round} vorbei`}</h3>
      <table class="tftable"><tr><th></th><th>Runde</th><th>Gesamt</th></tr>${rows}</table>
      ${!over ? `<p class="muted small-text">Spielende, sobald jemand ${GOAL} Punkte erreicht.</p>` : ''}
      <button class="btn primary big" data-act="deal">${over ? 'Neues Spiel' : 'Nächste Runde austeilen'}</button></div>`;
    return;
  }
  const hold = v.hold;
  const holdFromDraw = hold && hold.from === 'draw';
  const canPick = myTurn && !hold && !v.mustFlip;
  const turnName = pName(v, v.turn);
  let hint = '';
  if (v.phase === 'reveal') {
    const me = v.players.find((p) => p.id === v.me);
    const waiting = v.players.filter((p) => p.playing && p.flipped < 2).map((p) => (p.id === v.me ? 'dir' : p.name));
    hint = me && me.playing && me.flipped < 2 ? `Decke ${2 - me.flipped} deiner Karten auf (antippen).` : `Warte auf ${waiting.join(', ')} …`;
  } else if (myTurn) {
    hint = v.mustFlip ? 'Decke eine deiner verdeckten Karten auf.'
      : !hold ? 'Ziehstapel oder Ablage antippen.'
      : holdFromDraw ? 'Tippe eine deiner Karten zum Tauschen – oder die Ablage zum Abwerfen.'
      : 'Tippe eine deiner Karten zum Tauschen.';
  } else {
    hint = `${esc(turnName)} ist dran${hold ? ` und hat eine ${fmt(hold.v)} ${hold.from === 'draw' ? 'gezogen' : 'genommen'}` : ''}.`;
  }
  const lastTxt = v.ender ? `<div class="tflast">Letzte Runde – ${esc(pName(v, v.ender))} hat alles aufgedeckt</div>` : '';
  el.innerHTML = `<div class="tfmid">
      ${lastTxt}
      <div class="tfholdwrap"><div class="tfhold${hold ? ' on' : ''}${myTurn && hold ? ' mine' : ''}"${myTurn && hold ? ' data-drag="hold"' : ''}>${hold ? cardHtml({ v: hold.v }) : slotHtml()}</div>
        <small class="tflabel">${hold ? (hold.from === 'draw' ? 'gezogen' : 'von der Ablage') : '&nbsp;'}</small></div>
      <div class="tfpiles">
        <div class="tfpile">
          <div class="tfdraw${canPick ? ' can' : ''}"${canPick ? ' data-act="draw"' : ''} title="Ziehstapel">
            ${v.drawCount ? `<div class="tfunder">${cardHtml({ up: false })}</div>${cardHtml({ up: false })}` : slotHtml('leer')}
            <span class="tfnum">${v.drawCount}</span></div>
          <small class="tflabel">Ziehstapel</small>
        </div>
        <div class="tfpile">
          <div class="tfdisc${canPick && v.discardTop != null ? ' can' : ''}${myTurn && holdFromDraw && !v.mustFlip ? ' drop' : ''}" data-act="disc"${canPick && v.discardTop != null ? ' data-drag="disc"' : ''} title="Ablage">
            ${v.discardTop != null ? cardHtml({ v: v.discardTop }) : slotHtml('Ablage')}</div>
          <small class="tflabel">Ablage</small>
        </div>
      </div>
      <p class="tfhint${myTurn || (v.phase === 'reveal') ? ' you' : ''}">${hint}</p>
    </div>`;
}

// ---------- Du rechts ----------
function renderMe() {
  const { v, meP, myTurn } = info();
  const el = q('#tfme');
  if (!meP || !v.started) { el.innerHTML = ''; return; }
  if (!meP.playing && v.phase !== 'setup') {
    el.innerHTML = `<div class="tfhead" style="--pc:${meP.color}"><span class="dot"></span><b>Du</b></div><p class="muted">Du spielst ab dem nächsten Spiel mit.</p>`;
    return;
  }
  const target = (c) => {
    if (!c) return '';
    if (v.phase === 'reveal' && meP.flipped < 2 && !c.up) return 'pick';
    if (!myTurn) return '';
    if (v.mustFlip) return c.up ? '' : 'pick';
    if (v.hold) return 'pick';
    return '';
  };
  const cur = myTurn;
  el.innerHTML = `<div class="tfmine${cur ? ' cur' : ''}" style="--pc:${meP.color}">
    <div class="tfhead"><span class="dot"></span><b>Du</b>${cur ? '<span class="tag">du bist dran</span>' : ''}${v.ender === v.me ? '<span class="tag">fertig</span>' : ''}
      <span class="spacer"></span><span class="muted">offen <b>${meP.open}</b> · gesamt <b>${meP.total}</b></span></div>
    ${meP.grid.length ? gridHtml(meP, { cls: 'mine', target }) : '<p class="muted">Gleich wird ausgeteilt …</p>'}
  </div>`;
}

// ---------- Größen: alles passt ohne Scrollen ins Fenster ----------
const STACKED = '(max-width: 759px), (orientation: portrait) and (max-width: 1100px)';
function fit() {
  const body = q('.tfbody');
  if (!body) return;
  const { v } = info();
  const stacked = window.matchMedia(STACKED).matches;
  body.classList.toggle('stacked', stacked);
  const cs = getComputedStyle(body);
  const W = body.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const H = body.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const n = Math.max(1, others(v).filter((p) => p.playing || v.phase === 'setup').length);
  const R = 1.4; // Kartenhöhe / -breite
  const head = 30;
  // Karte so groß, dass ein 4×3-Raster in w × h passt (Abstand = 8 % der Kartenbreite)
  const cardFor = (w, h) => Math.max(14, Math.min((w - 12) / (4 + 3 * 0.08), (h - head - 14) / (3 * R + 2 * 0.08)));
  const oppFit = (w, h) => {
    let best = { cw: 0, k: 1 };
    for (let k = 1; k <= Math.min(n, 4); k++) {
      const rows = Math.ceil(n / k);
      const cw = cardFor((w - (k - 1) * 12) / k, (h - (rows - 1) * 10) / rows);
      if (cw > best.cw) best = { cw, k };
    }
    return best;
  };
  let me, opp, pile;
  if (!stacked) {
    const centerW = Math.min(280, Math.max(190, W * 0.2));
    const rest = W - centerW - 40;
    me = cardFor(rest * 0.52, H);
    opp = oppFit(rest * 0.48, H);
    opp.cw = Math.min(opp.cw, me * 0.92);
    pile = Math.min(me * 0.95, (centerW - 16) / 2.15, (H - 120) / (2 * R + 0.3));
    body.style.setProperty('--center', `${Math.round(centerW)}px`);
  } else {
    me = Math.min(cardFor(W, H * 0.42), 120);
    opp = oppFit(W, H * 0.3);
    opp.cw = Math.min(opp.cw, me * 0.8);
    pile = Math.min(me * 0.9, (W - 40) / 3.4, 100);
  }
  body.style.setProperty('--mw', `${Math.floor(me)}px`);
  body.style.setProperty('--ow', `${Math.floor(opp.cw)}px`);
  body.style.setProperty('--ok', String(opp.k));
  body.style.setProperty('--pw', `${Math.floor(pile)}px`);
}

// ---------- Bedienung ----------
function onCell(i) {
  const { v, meP, myTurn } = info();
  const c = meP.grid[i];
  if (!c) return;
  if (v.phase === 'reveal') {
    if (!meP.playing) return;
    if (c.up) return toast('Die Karte liegt schon offen.');
    if (meP.flipped >= 2) return toast('Du hast schon 2 Karten aufgedeckt.');
    return C.act({ type: 'reveal', i });
  }
  if (v.phase !== 'play') return;
  if (!myTurn) return toast(`${pName(v, v.turn)} ist dran.`);
  if (v.mustFlip) {
    if (c.up) return toast('Wähle eine verdeckte Karte.');
    return C.act({ type: 'flip', i });
  }
  if (!v.hold) return toast('Zieh zuerst eine Karte (Ziehstapel oder Ablage antippen).');
  return C.act({ type: 'swap', i });
}
function onDisc() {
  const { v, myTurn } = info();
  if (v.phase !== 'play' || !myTurn) return;
  if (v.mustFlip) return toast('Decke eine deiner verdeckten Karten auf.');
  if (!v.hold) { if (v.discardTop != null) C.act({ type: 'take' }); return; }
  if (v.hold.from !== 'draw') return toast('Eine Karte von der Ablage musst du tauschen.');
  return C.act({ type: 'drop' });
}

function onAct(name) {
  switch (name) {
    case 'undo': return C.act({ type: 'undo' });
    case 'log': return toggleLog(C.ui);
    case 'menu': return openMenu();
    case 'scores': return showScores();
    case 'copy': return C.copyLink();
    case 'start': return C.act({ type: 'start' });
    case 'leave': return C.leave();
    case 'deal': return C.act({ type: 'deal' });
    case 'draw': return C.act({ type: 'draw' });
    case 'disc': return onDisc();
    case 'skipTurn': return C.act({ type: 'skipTurn' });
  }
}

function openMenu() {
  const { v, isHost } = info();
  const items = [['Spielregeln', showRules], ['Die Karten', showCards], ['Punkteliste', showScores]];
  const t = v.players.find((p) => p.id === v.turn);
  if (isHost && v.phase === 'play' && t && !t.connected && t.id !== v.me) items.push([`Zug von ${t.name} weitergeben (offline)`, () => C.act({ type: 'skipTurn' })]);
  if (isHost && ['reveal', 'play'].includes(v.phase)) items.push(['Spiel abbrechen & neu starten', () => confirmModal('Spiel abbrechen?', 'Alle Punkte werden gelöscht, danach wird neu ausgeteilt.', () => C.act({ type: 'newGame' }))]);
  items.push(['Meinen Namen ändern', C.openRename], ['Einladungslink kopieren', C.copyLink]);
  if (isHost) for (const p of v.players) if (p.id !== v.me) items.push([`${p.name} aus dem Raum entfernen`, () => confirmModal(`${p.name} entfernen?`, 'Seine Karten kommen unter den Ziehstapel.', () => C.act({ type: 'kick', pid: p.id })), 'danger']);
  items.push([C.ui.mode === 'host' ? 'Raum schließen' : 'Raum verlassen', C.leave, 'danger']);
  listModal('Menü', items);
}
function showRules() {
  const rules = C.ui.deck.rules || [];
  modal(`<h2>Spielregeln: ${esc(C.ui.deck.name)}</h2><ul class="rules">${rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p class="muted small-text">Die Website achtet auf den Zugablauf, entfernt Spalten mit 3 gleichen Karten und rechnet die Punkte. Vertan? „↶ Zurück“.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}
function showCards() {
  const vals = Object.keys(COUNTS).map(Number).sort((a, b) => a - b);
  modal(`<h2>Die Karten</h2><div class="tf-cards">${vals.map((x) => `<div>${cardHtml({ v: x })}<small>${COUNTS[x]}×</small></div>`).join('')}</div>
    <p class="muted small-text">150 Karten von −2 bis 12.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}
function showScores() {
  const { v } = info();
  const ps = v.players.filter((p) => p.playing);
  if (!v.rounds.length) { modal('<h2>Punkteliste</h2><p class="muted">Noch keine Runde gewertet.</p><div class="row end"><button class="btn primary" data-close>OK</button></div>'); return; }
  const head = `<tr><th>Runde</th>${ps.map((p) => `<th style="color:${p.color}">${esc(p.name)}</th>`).join('')}</tr>`;
  const body = v.rounds.map((r, i) => `<tr><td>${i + 1}</td>${ps.map((p) => `<td class="num">${r.scores[p.id] ?? '–'}${r.doubled && r.ender === p.id ? ' <small class="tfdbl">×2</small>' : ''}</td>`).join('')}</tr>`).join('');
  const foot = `<tr class="sum"><td>Gesamt</td>${ps.map((p) => `<td class="num"><b>${p.total}</b></td>`).join('')}</tr>`;
  modal(`<h2>Punkteliste</h2><div class="sblock-scroll"><table class="tftable full">${head}${body}${foot}</table></div>
    <p class="muted small-text">Spielende, sobald jemand ${GOAL} Punkte hat – wer dann am wenigsten hat, gewinnt.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}

function bind(g) {
  g.addEventListener('pointerdown', onDown);
  g.addEventListener('click', (e) => {
    if (drag.justDropped) return;
    const t = e.target;
    const a = t.closest('[data-act]');
    if (a) { if (!a.disabled) onAct(a.dataset.act); return; }
    if (t.closest('#codeBtn')) return C.copyLink();
    const cell = t.closest('#tfme [data-i]');
    if (cell) return onCell(Number(cell.dataset.i));
  });
}

// ---------- Ziehen: gezogene Karte / Ablagekarte auf eine eigene Karte, gezogene Karte auf die Ablage ----------
const drag = { el: null, kind: null, x0: 0, y0: 0, pid: null, on: false, ghost: null, hot: null, justDropped: false };
function onDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  const el = e.target.closest('[data-drag]');
  if (!el) return;
  Object.assign(drag, { el: el.querySelector('.tf:last-of-type') || el.querySelector('.tf'), kind: el.dataset.drag, x0: e.clientX, y0: e.clientY, pid: e.pointerId, on: false, hot: null });
}
function dropAt(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  const cell = el.closest('#tfme [data-i]');
  if (cell) return cell;
  const { v } = info();
  if (drag.kind === 'hold' && v.hold && v.hold.from === 'draw') return el.closest('.tfdisc');
  return null;
}
function onMove(e) {
  if (!drag.el || e.pointerId !== drag.pid) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
    const r = drag.el.getBoundingClientRect();
    const gh = drag.el.cloneNode(true);
    gh.classList.add('tfghost');
    gh.style.width = `${r.width}px`;
    gh.style.height = `${r.height}px`;
    document.body.appendChild(gh);
    Object.assign(drag, { on: true, ghost: gh, w: r.width, h: r.height });
    drag.el.classList.add('dragging');
    document.body.classList.add('is-dragging');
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
  if (!t) return;
  if (t.classList.contains('tfdisc')) return C.act({ type: 'drop' });
  const i = Number(t.dataset.i);
  if (d.kind === 'disc') { C.act({ type: 'take' }); C.act({ type: 'swap', i }); return; }
  C.act({ type: 'swap', i });
}
window.addEventListener('pointermove', onMove, { passive: false });
window.addEventListener('pointerup', (e) => endDrag(e, false));
window.addEventListener('pointercancel', (e) => endDrag(e, true));
