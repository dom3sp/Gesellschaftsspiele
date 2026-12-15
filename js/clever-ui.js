// Oberfläche für das Bereichs-Würfelspiel ("Schlaufuchs"): Würfel, Silbertablett und digitaler Block.
import { q, esc, modal, listModal, confirmModal, lobbyHtml, toggleLog, applyLog, toast } from './ui.js';
import { faceInner } from './dice-ui.js';
import {
  COLORS, RULES, YELLOW, YELLOW_COLS, BLUE, BLUE_PTS, GREEN, GREEN_PTS, ORANGE_MULT, BONUS, ACTION_MAX,
  targets, score,
} from './clever.js';

let C = null; // { ui, act, copyLink, leave, openRename }
export function initCleverUI(ctx) { C = ctx; }

const randInt = (n) => Math.floor(Math.random() * n);
const anim = { idx: new Set(), until: 0, timer: null };
const animating = () => anim.idx.size > 0 && performance.now() < anim.until;
let extraMode = false; // +1 gewählt: nächster Würfel-Klick ist ein Extra-Würfel

export function onCleverEvent(ev) {
  if (ev.kind === 'roll') { anim.idx = new Set(ev.idx); anim.until = performance.now() + 850; }
  // Achtung: showEvent ruft ALLE Spiel-Handler auf – das 'win'-Ereignis der anderen
  // Spiele hat kein ev.names. Ohne diese Pruefung bricht hier deren Siegeintrag ab.
  if (ev.kind === 'win' && Array.isArray(ev.names)) toast(`🏆 ${ev.names.join(' & ')} ${ev.names.length > 1 ? 'gewinnen' : 'gewinnt'} mit ${ev.total} Punkten!`);
}

function skeleton() {
  return `
  <div id="game" class="game cross-game clever-game">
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
      <div class="xmain">
        <section id="gtray" class="tray xtray gtray"></section>
        <section id="gme" class="gme"></section>
        <section id="gopps" class="gopps"></section>
      </div>
      <aside id="log" class="log"><div class="log-head">Verlauf <button class="icon-btn" data-act="log" aria-label="Schließen">✕</button></div><ol id="logList"></ol></aside>
    </div>
    <div id="lobby"></div>
  </div>`;
}

function info() {
  const v = C.ui.view;
  const meP = v.players.find((p) => p.id === v.me);
  const turnP = v.players.find((p) => p.id === v.turn) || null;
  const isHost = !!(meP && meP.host);
  const running = v.started && !v.finished;
  // Für wen handle ich? Ich selbst – oder als Host für den aktiven Spieler, wenn der offline ist
  const proxy = running && isHost && turnP && turnP.id !== v.me && !turnP.connected && v.phase === 'roll' ? turnP : null;
  return { v, meP, turnP, isHost, running, proxy };
}
const act = (a, forP) => C.act(forP ? { ...a, for: forP.id } : a);

export function render() {
  const ui = C.ui;
  const v = ui.view;
  if (!v || !ui.deck) return;
  let g = q('#game.clever-game');
  if (!g) {
    document.getElementById('app').innerHTML = skeleton();
    g = q('#game.clever-game');
    bind(g);
    new ResizeObserver(fitSheet).observe(q('.xmain', g));
  }
  applyLog(ui);
  q('#codeBtn b').textContent = ui.code || '';
  q('#deckName').textContent = `${ui.deck.name} · Spiel ${v.game}${v.started && !v.finished ? ` · Runde ${v.round}/${v.rounds}` : ''}`;
  const undoBtn = q('#undoBtn');
  undoBtn.disabled = !v.undo;
  undoBtn.title = v.undo ? `Zurücknehmen: ${v.undo}` : 'Du hast nichts zum Zurücknehmen';

  renderTray();
  renderMe();
  renderOpps();
  fitSheet();

  const logList = q('#logList');
  logList.innerHTML = v.log.map((e) => `<li>${esc(e.text)}</li>`).join('');
  logList.scrollTop = logList.scrollHeight;

  q('#lobby').innerHTML = v.started ? '' : lobbyHtml({
    title: ui.deck.name, view: v, minPlayers: ui.deck.minPlayers, maxPlayers: ui.deck.maxPlayers,
    code: ui.code, isHost: ui.mode === 'host',
  });
  q('#status').hidden = !ui.lost;

  if (animating() && !anim.timer) {
    anim.timer = setInterval(() => {
      if (!animating()) { clearInterval(anim.timer); anim.timer = null; anim.idx.clear(); render(); return; }
      document.querySelectorAll('.gdie.rolling .face').forEach((el) => { el.innerHTML = faceInner(1 + randInt(6), 6); });
    }, 70);
  }
}

// Breit/quer: der eigene Block wird so skaliert, dass er ganz ohne Scrollen in den
// freien Platz links neben den Wuerfeln passt. --cs ist die Kantenlaenge eines Kaestchens;
// weil im Block alles von --cs abhaengt, genuegt eine Messung mit einem Probewert.
const WIDE = '(min-width: 900px) and (orientation: landscape)';
function fitSheet() {
  const g = q('#game.clever-game');
  if (!g) return;
  const main = q('.xmain', g);
  const box = q('#gme', g);
  const sheet = box && q('.gsheet', box);
  if (!main || !sheet) return;
  if (!window.matchMedia(WIDE).matches) { g.style.removeProperty('--gcs'); return; }

  const cs = getComputedStyle(main);
  const opps = q('#gopps', g);
  const gap = parseFloat(cs.rowGap) || 12;
  let probe = 40;
  for (let pass = 0; pass < 3; pass++) {
    g.style.setProperty('--gcs', `${probe}px`);
    // Eigenbreite messen: sonst fuellt der Block den Platz immer aus und die Breite begrenzt nie.
    sheet.style.width = 'max-content';
    const w = sheet.offsetWidth;
    sheet.style.width = '';
    const h = sheet.offsetHeight;
    const extras = box.scrollHeight - h;                            // Ueberschrift "Dein Block" usw.
    const oppsH = opps && opps.offsetHeight ? opps.offsetHeight + gap : 0;
    const availH = main.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - extras - oppsH - 14;
    // Die linke Spalte ist inhaltsbreit – sonst wuerde sich die Messung selbst einholen.
    const tray = q('#gtray', g);
    const colGap = parseFloat(cs.columnGap) || 16;
    const availW = main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      - (tray ? tray.offsetWidth + colGap : 0);
    if (h <= 0 || w <= 0 || availH <= 0 || availW <= 0) return;
    probe = Math.max(12, Math.min(64, probe * Math.min(availH / h, availW / w) * 0.99));
  }
  g.style.setProperty('--gcs', `${probe.toFixed(1)}px`);
}

// ---------- Symbole ----------
function bIcon(code, cls = '') {
  if (!code) return '';
  if (code === 'rr') return `<span class="gi rr ${cls}" title="Neu würfeln">↻</span>`;
  if (code === 'pl') return `<span class="gi pl ${cls}" title="Extra-Würfel">+1</span>`;
  if (code === 'fox') return `<span class="gi fox ${cls}" title="Fuchs">🦊</span>`;
  if (code === 'R4') return `<span class="gi blk ${cls}" title="X oder 6">X|6</span>`;
  const [k, c, n] = code.split(':');
  return `<span class="gi g-${c} ${cls}" title="${k === 'X' ? `${COLORS[c].name}es Kreuz` : `${COLORS[c].name} ${n}`}">${k === 'X' ? '✕' : n}</span>`;
}
function itemText(it) {
  if (it.k === 'die') return `${COLORS[it.c].name} ${it.v}${it.c === 'blue' || it.c === 'white' ? ` <small>(Blau+Weiß = ${it.bsum})</small>` : ''}`;
  if (it.k === 'X') return `Bonus: ein Kreuz in ${COLORS[it.c].name}`;
  if (it.k === 'N') return `Bonus: ${it.v} in ${COLORS[it.c].name}`;
  return 'Runden-Bonus: ein Kreuz in Gelb/Blau/Grün oder eine 6 in Orange/Lila';
}

// ---------- Würfel / Tablett ----------
function dieHtml(v, i, clickable, cls = '') {
  const d = v.dice[i];
  const roll = animating() && anim.idx.has(i);
  const style = roll ? ` style="--spin:${(randInt(2) ? 1 : -1) * (300 + randInt(260))}deg;--dur:${0.6 + Math.random() * 0.25}s"` : '';
  return `<button class="die gdie gc-${d.c}${roll ? ' rolling' : ''}${d.v == null ? ' blank' : ''}${clickable ? ' can' : ''} ${cls}"${clickable ? ` data-die="${i}"` : ' disabled'}${style}
    aria-label="${COLORS[d.c].name}: ${d.v ?? '–'}"><span class="face">${faceInner(roll ? 1 + randInt(6) : d.v, 6)}</span></button>`;
}

function renderTray() {
  const { v, meP, turnP, isHost, running, proxy } = info();
  const el = q('#gtray');
  if (v.finished) {
    const res = v.players.map((p) => ({ p, sc: score(v.sheets[p.id]) })).sort((a, b) => b.sc.total - a.sc.total);
    const best = res.length ? res[0].sc.total : 0;
    el.innerHTML = `<div class="results">
      <div class="trophy-big">🏆</div>
      <h2>Spiel ${v.game} ist vorbei</h2>
      <ol class="ranking">${res.map((r) => `<li class="${r.sc.total === best ? 'win' : ''}" style="--pc:${r.p.color}"><span class="dot"></span><b>${esc(r.p.name)}</b><span class="pts">${r.sc.total}</span></li>`).join('')}</ol>
      <div class="tray-actions"><button class="btn primary big" data-act="newGame">Neues Spiel</button></div>
    </div>`;
    return;
  }
  if (!running || !meP) { el.innerHTML = ''; return; }
  const rolling = animating();
  const me = proxy || meP;
  const sh = v.sheets[me.id];
  const pend = sh.pend[0];
  const isActive = v.turn === me.id;
  const passive = (v.phase === 'after' && !isActive) || v.phase === 'solo';
  const tookNow = v.took[me.id] !== undefined;
  const canExtra = v.phase !== 'roll' && v.need.includes(me.id) && !v.done[me.id] && (!passive || tookNow) && sh.pl > sh.plUsed && !pend;
  if (!canExtra) extraMode = false;
  const usedExtra = new Set(v.extra[me.id] || []);

  // Welche Würfel sind gerade anklickbar?
  const clickable = (i) => {
    if (rolling || pend) return false;
    const d = v.dice[i];
    if (extraMode) return d.v != null && !usedExtra.has(i);
    if (isActive && v.phase === 'roll') return v.rolled && d.at === 'pool';
    if (passive && !tookNow) {
      if (d.at === 'platter') return true;
      if (d.at === 'field') return !v.dice.some((x, k) => x.at === 'platter' && targets(sh, dieItem(v, k)).length);
    }
    return false;
  };
  const zone = (title, at, cls) => {
    const idx = v.dice.map((d, i) => i).filter((i) => v.dice[i].at === at);
    return `<div class="gzone ${cls}"><div class="gzone-t">${title}</div><div class="gzone-d">${idx.map((i) => dieHtml(v, i, clickable(i), usedExtra.has(i) ? 'used' : '')).join('') || '<span class="gzone-empty">–</span>'}</div></div>`;
  };
  const owner = turnP ? (turnP.id === v.me ? 'Dein Würfelfeld' : `Würfelfeld von ${esc(turnP.name)}`) : 'Würfelfeld';
  const zones = v.phase === 'solo'
    ? `${zone('Silbertablett', 'platter', 'plat')}${zone('Übrige Würfel', 'off', 'off')}`
    : `${v.phase === 'roll' ? zone(v.rolled ? 'Gewürfelt' : 'Würfel', 'pool', 'pool') : ''}${zone(owner, 'field', 'field')}${zone('Silbertablett', 'platter', 'plat')}`;

  const head = turnP ? `<div class="turn" style="--pc:${turnP.color}"><span class="dot"></span><b>${v.phase === 'solo' ? 'Passiver Wurf' : turnP.id === v.me ? 'Du bist aktiv!' : `${esc(turnP.name)} ist aktiv`}</b><span class="muted"> · Runde ${v.round}/${v.rounds}${v.phase === 'roll' ? ` · Wurf ${v.rollNo}/3` : ''}</span></div>` : '';

  let hint = '';
  const btns = [];
  if (pend) {
    const can = targets(sh, pend).length;
    hint = `<span class="gpend">Eintragen: <b>${itemText(pend)}</b></span> – ${can ? 'tippe ein leuchtendes Feld auf deinem Block.' : 'passt nirgends.'}`;
    if (!can) btns.push('<button class="btn" data-act="skip">Verfällt – weiter</button>');
  } else if (extraMode) {
    hint = 'Extra-Würfel: tippe einen beliebigen der 6 Würfel an.';
    btns.push('<button class="btn ghost" data-act="extraOff">Abbrechen</button>');
  } else if (isActive && v.phase === 'roll') {
    if (proxy) hint = `${esc(proxy.name)} ist offline – du würfelst für ${esc(proxy.name)}. `;
    if (!v.rolled) { btns.push(`<button class="btn primary big roll-btn" data-act="roll"${rolling ? ' disabled' : ''}>🎲 Würfeln (${v.rollNo + 1}. Wurf)</button>`); hint += 'Würfle mit den übrigen Würfeln.'; }
    else {
      const usable = v.dice.some((d, i) => d.at === 'pool' && targets(sh, dieItem(v, i)).length);
      hint += 'Nimm einen Würfel – alle kleineren kommen aufs Silbertablett.';
      if (sh.rr > sh.rrUsed) btns.push(`<button class="btn" data-act="reroll"${rolling ? ' disabled' : ''}>↻ Neu würfeln (${sh.rr - sh.rrUsed})</button>`);
      if (!usable && !rolling) btns.push('<button class="btn" data-act="pass">Kein Würfel passt</button>');
    }
  } else if (passive && !tookNow) {
    const any = v.dice.some((d, k) => (d.at === 'platter' || d.at === 'field') && targets(sh, dieItem(v, k)).length);
    hint = any ? 'Nimm einen Würfel vom Silbertablett.' : 'Kein Würfel passt für dich.';
    if (!any) btns.push('<button class="btn" data-act="nothing">Keinen nehmen</button>');
  } else if (v.need.includes(me.id) && !v.done[me.id]) {
    hint = sh.pl > sh.plUsed ? 'Fertig? Du kannst noch Extra-Würfel (+1) nutzen.' : 'Alles eingetragen?';
    btns.push('<button class="btn primary" data-act="done">Fertig ✓</button>');
  } else if (v.phase === 'roll') hint = `Warte, bis ${esc(turnP ? turnP.name : '')} fertig gewürfelt hat.`;
  else {
    const wait = v.need.filter((id) => !v.done[id]).map((id) => v.players.find((p) => p.id === id)?.name).filter(Boolean);
    hint = `Warte auf ${wait.map(esc).join(', ')} …`;
  }
  if (canExtra && !extraMode) btns.push(`<button class="btn" data-act="extra">+1 Extra-Würfel (${sh.pl - sh.plUsed})</button>`);
  // Host: Spieler, die offline sind, überspringen
  if (isHost && v.phase !== 'roll') {
    for (const p of v.players) if (!p.connected && v.need.includes(p.id) && !v.done[p.id]) btns.push(`<button class="btn ghost small" data-skipp="${p.id}">${esc(p.name)} überspringen (offline)</button>`);
  }
  el.innerHTML = `${head}<div class="gzones">${zones}</div>
    ${btns.length ? `<div class="tray-actions">${btns.join('')}</div>` : ''}
    <p class="tray-hint">${hint}</p>`;
}
function dieItem(v, i) {
  const d = v.dice[i];
  return { k: 'die', c: d.c, v: d.v, bsum: (v.dice[2].v || 0) + (v.dice[0].v || 0) };
}

// ---------- Block ----------
function sheetHtml(p, interactive) {
  const { v } = info();
  const sh = v.sheets[p.id];
  const sc = score(sh);
  const pend = interactive && sh.pend[0];
  const tg = pend ? targets(sh, pend) : [];
  const isT = (area, i) => tg.some((t) => t.area === area && t.i === i);
  const cell = (area, i, inner, cls = '') => {
    const t = isT(area, i);
    return `<button class="gc ${cls}${t ? ' tgt' : ''}"${t ? ` data-mark="${area}:${i}"` : ' tabindex="-1"'}>${inner}</button>`;
  };
  const X = '<span class="gx">✕</span>';

  // Rundenleiste + Aktionen
  const rounds = Array.from({ length: 6 }, (_, k) => {
    const r = k + 1;
    const cls = r > v.rounds ? 'na' : r < v.round || v.finished ? 'past' : r === v.round ? 'cur' : '';
    return `<div class="grd ${cls}"><b>${r}</b>${bIcon(BONUS.round[r])}</div>`;
  }).join('');
  const track = (n, used, icon) => `<div class="gtrack">${icon}${Array.from({ length: ACTION_MAX }, (_, k) => `<i class="${k < used ? 'used' : k < n ? 'have' : ''}"></i>`).join('')}</div>`;

  // Gelb
  const yRows = [0, 1, 2, 3].map((r) => {
    const cells = [0, 1, 2, 3].map((c) => {
      const i = r * 4 + c;
      const pre = YELLOW[i] === 0;
      return cell('yellow', i, pre ? X : `${sh.y[i] ? X : ''}<span class="gn">${YELLOW[i]}</span>`, `${sh.y[i] ? 'on' : ''}${pre ? ' pre' : ''}${r === c ? ' diag' : ''}`);
    }).join('');
    return `${cells}<div class="gb${sh.got.includes(`yr${r}`) ? ' got' : ''}">${bIcon(BONUS.yRow[r])}</div>`;
  }).join('');
  const yFoot = YELLOW_COLS.map((pts, c) => `<div class="gpts${[0, 1, 2, 3].every((r) => sh.y[r * 4 + c]) ? ' got' : ''}">${pts}</div>`).join('') + `<div class="gb${sh.got.includes('yd') ? ' got' : ''}">${bIcon(BONUS.yDiag)}</div>`;

  // Blau
  const bCount = sh.b.filter(Boolean).length - 1;
  const bTrack = BLUE_PTS.slice(1).map((pts, k) => `<div class="gbt${k < bCount ? ' got' : ''}"><b>${pts}</b><small>${k + 1}</small></div>`).join('');
  const bRows = [0, 1, 2].map((r) => {
    const cells = [0, 1, 2, 3].map((c) => {
      const i = r * 4 + c;
      if (i === 0) return '<div class="gc icon"><span class="gdot gc-blue"></span>+<span class="gdot gc-white"></span></div>';
      return cell('blue', i, `${sh.b[i] ? X : ''}<span class="gn">${BLUE[i]}</span>`, sh.b[i] ? 'on' : '');
    }).join('');
    return `${cells}<div class="gb${sh.got.includes(`br${r}`) ? ' got' : ''}">${bIcon(BONUS.bRow[r])}</div>`;
  }).join('');
  const bFoot = BONUS.bCol.map((code, c) => `<div class="gb${sh.got.includes(`bc${c}`) ? ' got' : ''}">${bIcon(code)}</div>`).join('') + '<div></div>';

  // Grün / Orange / Lila
  const line = (area, n, fn) => Array.from({ length: n }, (_, i) => {
    const code = BONUS[area][i];
    return `<div class="glcell">${fn(i)}${code ? bIcon(code, sh.got.includes(`${area[0]}${i}`) ? 'got' : '') : ''}</div>`;
  }).join('');
  const green = line('green', 11, (i) => `<div class="gstar${i === sh.g.length - 1 ? ' got' : ''}">${GREEN_PTS[i + 1]}</div>${cell('green', i, i < sh.g.length ? X : `<span class="gn">≥${GREEN[i]}</span>`, i < sh.g.length ? 'on' : '')}`);
  const orange = line('orange', 11, (i) => cell('orange', i, i < sh.o.length ? `<span class="gv">${sh.o[i]}</span>` : ORANGE_MULT[i] > 1 ? `<span class="gm">×${ORANGE_MULT[i]}</span>` : '', i < sh.o.length ? 'on' : ''));
  const purple = line('purple', 11, (i) => `${i ? '<span class="glt">&lt;</span>' : ''}${cell('purple', i, i < sh.p.length ? `<span class="gv">${sh.p[i]}</span>` : '', i < sh.p.length ? 'on' : '')}`);

  const res = [['yellow', sc.yellow], ['blue', sc.blue], ['green', sc.green], ['orange', sc.orange], ['purple', sc.purple]]
    .map(([c, n]) => `<div class="gres g-${c}"><b>${n}</b></div>`).join('<span class="op">+</span>');

  return `<div class="gsheet${interactive ? ' interactive' : ''}${pend ? ' marking' : ''}" data-owner="${p.id}">
    <div class="gtop">
      <div class="grounds">${rounds}</div>
      <div class="gacts">${track(sh.rr, sh.rrUsed, '<span class="gi rr">↻</span>')}${track(sh.pl, sh.plUsed, '<span class="gi pl">+1</span>')}</div>
    </div>
    <div class="gmid">
      <div class="garea yellow"><div class="ygrid">${yRows}${yFoot}</div></div>
      <div class="garea blue"><div class="gbtrack">${bTrack}</div><div class="bgrid">${bRows}${bFoot}</div></div>
    </div>
    <div class="garea green gline">${'<span class="garrow">➜</span>'}<div class="glcells">${green}</div></div>
    <div class="garea orange gline"><span class="garrow">➜</span><div class="glcells">${orange}</div></div>
    <div class="garea purple gline"><span class="garrow">➜</span><div class="glcells">${purple}</div></div>
    <div class="gresult">${res}<span class="op">+</span><div class="gres fox"><b>${sc.fox}</b><small>🦊 ${sh.fox} × ${sc.foxEach}</small></div><span class="op">=</span><div class="gres total"><b>${sc.total}</b><small>Punkte</small></div></div>
  </div>`;
}

function renderMe() {
  const { v, meP, proxy } = info();
  const el = q('#gme');
  if (!meP || !v.sheets[meP.id]) { el.innerHTML = ''; return; }
  const extra = proxy && v.sheets[proxy.id].pend.length
    ? `<div class="xme-head" style="--pc:${proxy.color}"><span class="dot"></span><b>Block von ${esc(proxy.name)} (offline – du trägst ein)</b></div>${sheetHtml(proxy, true)}` : '';
  el.innerHTML = `${extra}<div class="xme-head" style="--pc:${meP.color}"><span class="dot"></span><b>Dein Block</b><span class="muted">🏆 ${meP.wins}</span></div>${sheetHtml(meP, true)}`;
}

function renderOpps() {
  const { v } = info();
  const others = v.players.filter((p) => p.id !== v.me);
  const el = q('#gopps');
  if (!others.length) { el.innerHTML = ''; return; }
  el.innerHTML = others.map((p) => {
    const sc = score(v.sheets[p.id]);
    const state = v.turn === p.id && !v.finished ? 'aktiv' : v.need.includes(p.id) && !v.done[p.id] ? 'wählt' : '';
    return `<details class="gopp${p.connected ? '' : ' off'}${v.turn === p.id ? ' cur' : ''}" style="--pc:${p.color}">
      <summary class="xopp-head"><span class="dot"></span><b>${esc(p.name)}</b>${state ? `<span class="tag">${state}</span>` : ''}<span class="spacer"></span>
        <span class="gmini-sc"><i class="g-yellow">${sc.yellow}</i><i class="g-blue">${sc.blue}</i><i class="g-green">${sc.green}</i><i class="g-orange">${sc.orange}</i><i class="g-purple">${sc.purple}</i><i>🦊${v.sheets[p.id].fox}</i></span>
        <b class="gopp-total">${sc.total}</b><span class="muted">🏆 ${p.wins}</span></summary>
      <div class="gopp-sheet">${sheetHtml(p, false)}</div>
    </details>`;
  }).join('');
}

// ---------- Bedienung ----------
function onAct(name) {
  const { v, proxy } = info();
  const forP = proxy || null;
  switch (name) {
    case 'undo': return C.act({ type: 'undo' });
    case 'log': return toggleLog(C.ui);
    case 'menu': return openMenu();
    case 'copy': return C.copyLink();
    case 'start': return C.act({ type: 'start' });
    case 'leave': return C.leave();
    case 'roll': if (!animating()) act({ type: 'roll' }, forP); return;
    case 'reroll': if (!animating()) act({ type: 'reroll' }, forP); return;
    case 'pass': return act({ type: 'pass' }, forP);
    case 'skip': return act({ type: 'skip' }, forP && v.sheets[forP.id].pend.length ? forP : null);
    // (Für den eigenen Block: forP ist nur gesetzt, solange der Offline-Spieler würfelt)
    case 'nothing': return C.act({ type: 'nothing' });
    case 'done': return C.act({ type: 'done' });
    case 'extra': extraMode = true; return render();
    case 'extraOff': extraMode = false; return render();
    case 'newGame': return C.act({ type: 'newGame' });
  }
}

function onDie(i) {
  const { v, meP, proxy } = info();
  const me = proxy || meP;
  if (extraMode) { extraMode = false; return act({ type: 'extra', die: i }, proxy); }
  if (v.turn === me.id && v.phase === 'roll') return act({ type: 'pick', die: i }, proxy);
  return C.act({ type: 'take', die: i });
}

function openMenu() {
  const { v, isHost } = info();
  const items = [['Spielregeln', showRules]];
  if (isHost || v.finished) items.push(['Neues Spiel', () => confirmModal('Neues Spiel starten?', v.finished ? 'Alle Blöcke werden geleert.' : 'Das laufende Spiel wird abgebrochen und alle Blöcke werden geleert.', () => C.act({ type: 'newGame' }))]);
  items.push(['Meinen Namen ändern', C.openRename]);
  items.push(['Einladungslink kopieren', C.copyLink]);
  if (isHost) {
    items.push(['Siege zurücksetzen', () => confirmModal('Siege zurücksetzen?', 'Alle Siege werden auf 0 gesetzt.', () => C.act({ type: 'resetWins' }))]);
    for (const p of v.players) {
      if (p.id !== v.me) items.push([`${p.name} aus dem Raum entfernen`, () => confirmModal(`${p.name} entfernen?`, 'Der Block von diesem Spieler wird gelöscht.', () => C.act({ type: 'kick', pid: p.id })), 'danger']);
    }
  }
  items.push([C.ui.mode === 'host' ? 'Raum schließen' : 'Raum verlassen', C.leave, 'danger']);
  listModal('Menü', items);
}

function showRules() {
  modal(`<h2>Spielregeln: ${esc(C.ui.deck.name)}</h2><ul class="rules">${RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p class="muted small-text">Würfel antippen = nehmen. Danach leuchten auf deinem Block die Felder, in die er passt – eins antippen. Boni, Füchse und Punkte rechnet die Website aus. Vertippt? „↶ Zurück“ nimmt deinen letzten Schritt zurück.</p>
    <div class="row end"><button class="btn primary" data-close>OK</button></div>`);
}

function bind(g) {
  g.addEventListener('click', (e) => {
    const t = e.target;
    const a = t.closest('[data-act]');
    if (a) { if (!a.disabled) onAct(a.dataset.act); return; }
    if (t.closest('#codeBtn')) return C.copyLink();
    const d = t.closest('[data-die]');
    if (d) return onDie(Number(d.dataset.die));
    const sk = t.closest('[data-skipp]');
    if (sk) return C.act({ type: 'forceDone', pid: sk.dataset.skipp });
    const m = t.closest('[data-mark]');
    if (m) {
      const [area, i] = m.dataset.mark.split(':');
      const { v } = info();
      const owner = m.closest('.gsheet').dataset.owner;
      return C.act({ type: 'mark', area, i: Number(i), ...(owner !== v.me ? { for: owner } : {}) });
    }
  });
}
