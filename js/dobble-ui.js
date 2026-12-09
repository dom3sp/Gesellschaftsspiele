// Oberfläche für das Reaktionsspiel "Doppelblick": runde Karten.
// Querformat: links die Karte in der Mitte, rechts deine oberste Karte – beide so groß wie möglich.
// Oben nur die Mitspieler mit Kartenanzahl (ihre Karten sieht man nicht). Hochkant: untereinander.
// Platzhalter-Karten: das doppelte Symbol antippen. Bildkarten (eingescannt): eigene Karte antippen bzw. „Gefunden!“.
import { q, esc, modal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
import { common } from './dobble.js';

let C = null; // { ui, act, copyLink, leave, openRename }
export function initDobbleUI(ctx) { C = ctx; }

let lockUntil = 0;   // kurze Sperre nach falschem Tipp
let veilUntil = 0;   // Countdown nach dem Austeilen
let veilTimer = null;

export function onDobbleEvent(ev) {
  if (!C || !C.ui.view || C.ui.view.kind !== 'dobble') return;
  if (ev.kind === 'dbDeal') startCountdown();
  if (ev.kind === 'dbHit') hitFx(ev);
}
function startCountdown() {
  veilUntil = Date.now() + 3000;
  clearInterval(veilTimer);
  const tick = () => {
    const el = q('#dbveil');
    const left = Math.ceil((veilUntil - Date.now()) / 1000);
    if (left <= 0) { clearInterval(veilTimer); if (el) el.hidden = true; q('#game.dobble-game')?.classList.remove('veiled'); return; }
    if (el) { el.hidden = false; el.innerHTML = `<b>${left}</b>`; }
    q('#game.dobble-game')?.classList.add('veiled');
  };
  tick();
  veilTimer = setInterval(tick, 200);
}
function hitFx(ev) {
  const wrap = q('.dbcenter');
  if (!wrap) return;
  const fx = document.createElement('div');
  fx.className = 'dbhit';
  fx.style.setProperty('--pc', ev.color || '#fff');
  fx.innerHTML = `${ev.sym ? `<span class="dbhit-sym">${esc(ev.sym)}</span>` : ''}<span class="dbhit-name">${esc(ev.pid === C.ui.view.me ? 'Du!' : ev.name)}</span>`;
  wrap.appendChild(fx);
  setTimeout(() => fx.remove(), 1100);
}

// ---------- Karten ----------
// fester Zufall pro Karte, damit die Symbole beim Neuzeichnen nicht springen
function rng(seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
function layout(c) {
  const r = rng(c.id);
  const n = c.sym.length;
  const ring = n - 1;
  const off = r() * 360;
  return c.sym.map((sym, i) => {
    const size = 0.14 + r() * 0.1; // Anteil am Kartendurchmesser
    let x = 50, y = 50;
    if (i > 0) {
      const ang = ((off + (i - 1) * (360 / ring)) * Math.PI) / 180;
      const rad = 31 + r() * 4;
      x = 50 + Math.cos(ang) * rad;
      y = 50 + Math.sin(ang) * rad;
    }
    return { sym, x, y, size: i === 0 ? size + 0.03 : size, rot: Math.round(r() * 360) };
  });
}
export function cardHtml(c, o = {}) {
  const cls = ['dbk'];
  if (o.cls) cls.push(o.cls);
  if (!c) return `<div class="${cls.join(' ')} empty"></div>`;
  if (c.back) return `<div class="${cls.join(' ')} back"><span>👀</span></div>`;
  const rot = `style="--rot:${c.rot || 0}deg"`;
  if (c.img) return `<div class="${cls.join(' ')} img" ${rot}><img src="${esc(C.ui.deck.base + c.img)}" alt="" draggable="false"></div>`;
  const syms = (c.sym ? layout(c) : []).map((s) => `<button class="dbs" data-sym="${esc(s.sym)}" style="left:${s.x.toFixed(1)}%;top:${s.y.toFixed(1)}%;--s:${s.size.toFixed(3)};--r:${s.rot}deg" tabindex="-1">${esc(s.sym)}</button>`).join('');
  return `<div class="${cls.join(' ')}" ${rot}><div class="dbface">${syms}</div></div>`;
}

// ---------- Aufbau ----------
function skeleton() {
  return `
  <div id="game" class="game dobble-game">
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
      <div class="dbbody">
        <section id="dbopps" class="dbopps"></section>
        <section id="dbtable" class="dbtable"></section>
      </div>
      <aside id="log" class="log"><div class="log-head">Verlauf <button class="icon-btn" data-act="log" aria-label="Schließen">✕</button></div><ol id="logList"></ol></aside>
    </div>
    <div id="dbveil" class="dbveil" hidden></div>
    <div id="lobby"></div>
  </div>`;
}

const info = () => {
  const v = C.ui.view;
  const meP = v.players.find((p) => p.id === v.me);
  const isHost = !!(meP && meP.host);
  return { v, meP, isHost };
};

export function render() {
  const ui = C.ui;
  const v = ui.view;
  if (!v || !ui.deck) return;
  let g = q('#game.dobble-game');
  if (!g) {
    document.getElementById('app').innerHTML = skeleton();
    g = q('#game.dobble-game');
    bind(g);
    new ResizeObserver(fit).observe(q('.dbbody', g));
  }
  applyLog(ui);
  q('#codeBtn b').textContent = ui.code || '';
  q('#deckName').textContent = `${ui.deck.name} · Runde ${v.game}`;
  const undoBtn = q('#undoBtn');
  undoBtn.disabled = !v.undo;
  undoBtn.title = v.undo ? `Zurücknehmen: ${v.undo}` : 'Nichts zum Zurücknehmen';

  renderOpps();
  renderTable();
  fit();

  const logList = q('#logList');
  logList.innerHTML = v.log.map((e) => `<li>${esc(e.text)}</li>`).join('');
  logList.scrollTop = logList.scrollHeight;
  q('#lobby').innerHTML = v.started ? '' : lobbyHtml({ title: ui.deck.name, view: v, minPlayers: ui.deck.minPlayers, maxPlayers: ui.deck.maxPlayers, code: ui.code, isHost: ui.mode === 'host' });
  q('#status').hidden = !ui.lost;
}

function renderOpps() {
  const { v } = info();
  const el = q('#dbopps');
  if (!v.started) { el.innerHTML = ''; return; }
  const meIdx = v.players.findIndex((p) => p.id === v.me);
  const others = meIdx >= 0 ? [...v.players.slice(meIdx + 1), ...v.players.slice(0, meIdx)] : v.players;
  el.innerHTML = others.map((p) => `<div class="dbopp${p.connected ? '' : ' off'}${v.last && v.last.by === p.id ? ' hit' : ''}" style="--pc:${p.color}">
      <span class="dot"></span><b>${esc(p.name)}</b>
      ${p.playing ? `<span class="dbstack">${'<i></i>'.repeat(Math.min(p.left, 4))}</span><span class="dbleft">${p.left}</span>` : '<span class="muted small-text">nächste Runde</span>'}
      <span class="muted">🏆${p.wins}</span></div>`).join('') || '<div class="opp-empty">Noch keine Mitspieler – teile den Raum-Code!</div>';
}

function renderTable() {
  const { v, meP } = info();
  const el = q('#dbtable');
  if (!v.started || !meP) { el.innerHTML = ''; return; }
  if (v.phase === 'setup') {
    el.innerHTML = `<div class="dbpanel"><h3>${esc(C.ui.deck.name)}</h3>
      <p class="muted">Eine Karte kommt in die Mitte, die übrigen werden gleichmäßig verteilt.</p>
      <button class="btn primary big" data-act="deal">Mischen & austeilen</button></div>`;
    return;
  }
  const imgMode = !!(v.mine && !v.mine.sym) || !!(v.center && !v.center.sym);
  const over = v.phase === 'over';
  const winner = over && v.finish.length ? v.players.find((p) => p.id === v.finish[0]) : null;
  const mineHtml = v.mine
    ? cardHtml(v.mine, { cls: `mine${imgMode ? ' tap' : ''}` })
    : `<div class="dbk empty done"><span>${v.inGame ? '✓ alle Karten los!' : 'spielt nächste Runde mit'}</span></div>`;
  el.innerHTML = `
    <div class="dbside dbcenter">
      <div class="dbwrap">${cardHtml(v.center, { cls: 'center' })}${v.centerCount > 1 ? '<div class="dbunder"></div>' : ''}</div>
      <div class="dblabel">Mitte <span class="muted">· ${v.centerCount}</span></div>
    </div>
    <div class="dbside dbmine">
      <div class="dbwrap">${mineHtml}${v.myLeft > 1 ? '<div class="dbunder"></div>' : ''}</div>
      <div class="dblabel" style="--pc:${meP.color}"><span class="dot"></span> Deine Karte <span class="muted">· noch ${v.myLeft}</span>
        ${imgMode && v.mine && !over ? '<button class="btn primary small" data-act="found">Gefunden!</button>' : ''}</div>
    </div>
    ${over ? `<div class="dbpanel overlay-panel"><h3>🏆 ${esc(winner ? (winner.id === v.me ? 'Du hast' : `${winner.name} hat`) : '?')} gewonnen!</h3>
      <button class="btn primary big" data-act="deal">Nochmal austeilen</button></div>` : ''}`;
}

// Kartengröße: zwei Kreise nebeneinander (quer) oder untereinander (hoch), so groß wie möglich
function fit() {
  const body = q('.dbbody');
  const table = q('#dbtable');
  if (!body || !table) return;
  const W = table.clientWidth;
  const H = table.clientHeight;
  const lab = 44;
  const side = W >= H * 1.05;
  table.classList.toggle('stack', !side);
  const d = side ? Math.min((W - 40) / 2, H - lab - 10) : Math.min(W - 20, (H - 2 * lab - 20) / 2);
  body.style.setProperty('--d', `${Math.max(120, Math.floor(d))}px`);
}

// ---------- Bedienung ----------
function claim(sym) {
  const { v } = info();
  if (v.phase !== 'play' || !v.mine || !v.center) return;
  if (Date.now() < veilUntil) return;
  if (Date.now() < lockUntil) return toast('Kurz warten …');
  const both = common(v.mine, v.center);
  if (both && sym != null && sym !== both) {
    lockUntil = Date.now() + 1200;
    const el = q('.dbk.mine');
    if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
    return toast('Nicht doppelt! (1 Sekunde Pause)', 'error');
  }
  C.act({ type: 'claim', top: v.center.id, sym: sym ?? undefined });
}

function onAct(name) {
  switch (name) {
    case 'undo': return C.act({ type: 'undo' });
    case 'log': return toggleLog(C.ui);
    case 'menu': return openMenu();
    case 'copy': return C.copyLink();
    case 'start': return C.act({ type: 'start' });
    case 'leave': return C.leave();
    case 'deal': return C.act({ type: 'deal' });
    case 'found': return claim(null);
  }
}

function openMenu() {
  const { v, isHost } = info();
  const items = [['Spielregeln', showRules]];
  if (isHost && v.phase === 'play') items.push(['Runde abbrechen & neu austeilen', () => confirmModal('Runde abbrechen?', 'Alle Karten werden eingesammelt und neu verteilt.', () => C.act({ type: 'deal' }))]);
  items.push(['Meinen Namen ändern', C.openRename], ['Einladungslink kopieren', C.copyLink]);
  if (isHost) for (const p of v.players) if (p.id !== v.me) items.push([`${p.name} aus dem Raum entfernen`, () => confirmModal(`${p.name} entfernen?`, 'Seine Karten kommen aus dem Spiel.', () => C.act({ type: 'kick', pid: p.id })), 'danger']);
  items.push([C.ui.mode === 'host' ? 'Raum schließen' : 'Raum verlassen', C.leave, 'danger']);
  listModal('Menü', items);
}
function showRules() {
  const rules = C.ui.deck.rules || [];
  modal(`<h2>Spielregeln: ${esc(C.ui.deck.name)}</h2><ul class="rules">${rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}

function bind(g) {
  g.addEventListener('click', (e) => {
    const t = e.target;
    const a = t.closest('[data-act]');
    if (a) { if (!a.disabled) onAct(a.dataset.act); return; }
    if (t.closest('#codeBtn')) return C.copyLink();
    const s = t.closest('.dbk .dbs');
    if (s && t.closest('.dbk.mine, .dbk.center')) return claim(s.dataset.sym);
    if (t.closest('.dbk.mine.tap')) return claim(null);
  });
}
