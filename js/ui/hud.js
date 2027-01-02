import * as THREE from 'three';
import { MG, MOODS, MOOD_TONE, MORALE_SHAKEN, MORALE_BREAK } from '../units/vehicles.js';
import { CAVALRY_COLOR, HALF_MAP, MORTAR, SQUADS, TANK_COLOR, cavalryUnits, fieldGun, heavyGun, mortars, ownGun, squads, state, tankUnit, units } from '../core/state.js';
import { TAKE_OVER, beginTurn, houseHeldBy, rememberSurvivors, updateBombButton, works } from '../sim/battle.js';
import { CRATERS, FIRE_TRENCHES, GUN_NEST, HOUSE, biplane, camera, getRoadCenterX, scene, updateCamera } from '../world/world.js';
import { squadMood, squadOf } from '../units/soldier.js';
import { sfx } from '../audio/sfx.js';

export const container = document.getElementById('canvas-container');
export const marqueeBox = document.getElementById('marquee-box');
export const barksLayer = document.getElementById('barks-layer');
export const unitBadgesLayer = document.getElementById('unit-badges-layer');
export const dossierTooltip = document.getElementById('dossier-tooltip');
export const cmdTooltip = document.getElementById('cmd-tooltip');
export const cmdTipTitle = document.getElementById('cmd-tip-title');
export const cmdTipBody = document.getElementById('cmd-tip-body');
export const ctxMenuEl = document.getElementById('ctx-menu');
export const toastEl = document.getElementById('toast');
export const hudFriendlyInf = document.getElementById('hud-friendly-inf');
export const hudEnemyInf = document.getElementById('hud-enemy-inf');
export const hudTankHpBar = document.getElementById('hud-tank-hp-bar');
export const hudTankHpTxt = document.getElementById('hud-tank-hp-txt');
export const selSummaryEl = document.getElementById('sel-summary');
export const btnBayonet = document.getElementById('btn-bayonet');
export const bayonetLabel = document.getElementById('bayonet-label'), bombCount = document.getElementById('bomb-count');
export const btnPause = document.getElementById('btn-pause');
export const pauseModal = document.getElementById('pause-modal');
export const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

document.getElementById('squad-cards').innerHTML =
    SQUADS.map((s) =>
        `<button id="squad-${s.no}" class="squad-card" style="--squad:${s.css}" data-tip-title="[${s.no}] ${s.no}. MANGA (${s.place})" data-tip-body="Tıkla: seç · Çift tıkla veya [${s.no}] çift bas: kamerayı odakla.">` +
        `<span class="card-head"><span style="color:${s.css}">${s.no}. MANGA</span><span id="squad-${s.no}-count" class="text-slate-100"></span></span>` +
        `<span id="squad-${s.no}-pips" class="pips"></span>` +
        `<span id="squad-${s.no}-leader" class="card-leader"></span>` +
        `<span id="squad-${s.no}-doing" class="card-doing"></span>` +
        `</button>`
    ).join('') +
    `<button id="squad-cavalry" class="squad-card" style="--squad:${CAVALRY_COLOR.css}" data-tip-title="[5] İNGİLİZ SÜVARİ TAKIMI (Hussars)" data-tip-body="Tıkla: seç · Çift tıkla veya [5] çift bas: kamerayı odakla. Hızlı kanat hücumu, nişancı ve sahra topu avcısı. MG 08 ve dikenli telden kaçın!">` +
    `<span class="card-head"><span style="color:${CAVALRY_COLOR.css}">SÜVARİ</span><span id="squad-cavalry-count" class="text-slate-100">5/5</span></span>` +
    `<span id="squad-cavalry-pips" class="pips"></span>` +
    `<span id="squad-cavalry-leader" class="card-leader">19. Hussars</span>` +
    `<span id="squad-cavalry-doing" class="card-doing">Emir bekliyor</span>` +
    `</button>` +
    `<button id="squad-tank" class="squad-card" style="--squad:${TANK_COLOR.css}" data-tip-title="[6] MARK I TANKI (Iron Duke)" data-tip-body="Tıkla: seç · Çift tıkla veya [6] çift bas: kamerayı tanka odakla. Zırhlı 6-pdr top ve Hotchkiss makineli.">` +
    `<span class="card-head"><span style="color:${TANK_COLOR.css}">MARK I</span><span id="squad-tank-count" class="text-slate-100">100%</span></span>` +
    `<span class="card-leader">Iron Duke · Zırhlı</span>` +
    `<span id="squad-tank-doing" class="card-doing">Bekliyor</span>` +
    `</button>`;

export const phaseTitle = document.getElementById('phase-title'), phaseNote = document.getElementById('phase-note'), phaseGrip = document.getElementById('phase-grip');
export const btnBomb = document.getElementById('btn-bomb'), bombLabel = document.getElementById('bomb-label'), hudGun = document.getElementById('hud-mg');
export const btnPromote = document.getElementById('btn-promote');
export const outcomeModal = document.getElementById('outcome-modal');
export const dropOverlay = document.getElementById('drop-overlay');
export const glbInput = document.getElementById('glb-input');

// Floating 3D-projected identity badges for selected squads (1..4), SÜVARİ, and TANK
const badgeEls = new Map();
function ensureBadge(key, text, color) {
    let el = badgeEls.get(key);
    if (!el && unitBadgesLayer) {
        el = document.createElement('div');
        el.className = 'unit-badge';
        el.textContent = text;
        el.style.setProperty('--badge-color', color);
        unitBadgesLayer.appendChild(el);
        badgeEls.set(key, el);
    }
    return el;
}
const badgeProj = new THREE.Vector3();
export function updateUnitBadges() {
    if (!unitBadgesLayer) return;
    for (const s of squads) {
        const el = ensureBadge(`squad-${s.no}`, String(s.no), s.css);
        if (!el) continue;
        const picked = isPicked(s);
        const alive = s.men.filter((u) => u.alive && u.root.visible);
        if (!picked || !alive.length) { el.style.display = 'none'; continue; }
        let cx = 0, cy = 0, cz = 0;
        for (const u of alive) { cx += u.root.position.x; cy += u.root.position.y; cz += u.root.position.z; }
        badgeProj.set(cx / alive.length, cy / alive.length + 3.1, cz / alive.length).project(camera);
        if (badgeProj.z > 1) { el.style.display = 'none'; continue; }
        const sx = (badgeProj.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-badgeProj.y * 0.5 + 0.5) * window.innerHeight;
        el.style.display = 'inline-flex';
        el.style.left = `${sx}px`;
        el.style.top = `${sy}px`;
    }
    const cEl = ensureBadge('cavalry', 'SÜVARİ', CAVALRY_COLOR.css);
    if (cEl) {
        const aliveCav = cavalryUnits.filter((u) => u.alive && u.selected);
        if (aliveCav.length) {
            let cx = 0, cy = 0, cz = 0;
            for (const u of aliveCav) { cx += u.root.position.x; cy += u.root.position.y; cz += u.root.position.z; }
            badgeProj.set(cx / aliveCav.length, cy / aliveCav.length + 3.6, cz / aliveCav.length).project(camera);
            if (badgeProj.z <= 1) {
                cEl.style.display = 'inline-flex';
                cEl.style.left = `${(badgeProj.x * 0.5 + 0.5) * window.innerWidth}px`;
                cEl.style.top = `${(-badgeProj.y * 0.5 + 0.5) * window.innerHeight}px`;
            } else cEl.style.display = 'none';
        } else {
            cEl.style.display = 'none';
        }
    }
    const tEl = ensureBadge('tank', 'TANK', TANK_COLOR.css);
    if (tEl) {
        if (tankUnit && tankUnit.alive && tankUnit.selected) {
            badgeProj.set(tankUnit.root.position.x, tankUnit.root.position.y + 3.4, tankUnit.root.position.z).project(camera);
            if (badgeProj.z <= 1) {
                tEl.style.display = 'inline-flex';
                tEl.style.left = `${(badgeProj.x * 0.5 + 0.5) * window.innerWidth}px`;
                tEl.style.top = `${(-badgeProj.y * 0.5 + 0.5) * window.innerHeight}px`;
            } else tEl.style.display = 'none';
        } else {
            tEl.style.display = 'none';
        }
    }
}

// =========================================================================
// CONTEXTUAL RIGHT-CLICK ATTACK MENU
// =========================================================================
let ctxMenuHandlers = [];
export function isCtxMenuOpen() {
    return !!(ctxMenuEl && ctxMenuEl.classList.contains('open'));
}
export function closeCtxMenu() {
    if (!ctxMenuEl) return;
    ctxMenuEl.classList.remove('open');
    ctxMenuEl.innerHTML = '';
    ctxMenuHandlers = [];
}
export function openCtxMenu(x, y, title, sections) {
    if (!ctxMenuEl || state.paused) return;
    closeCtxMenu();
    hideCmdTooltip();
    let html = `<div class="ctx-head"><span>⚔ ${title}</span><span class="text-[9px] text-slate-400">Esc</span></div>`;
    let idx = 0;
    sections.forEach((sec, sIdx) => {
        if (sIdx > 0) html += `<div class="ctx-sep"></div>`;
        if (sec.label) html += `<div class="ctx-sec">${sec.label}</div>`;
        for (const item of sec.items) {
            ctxMenuHandlers.push(item.action);
            html += `<button type="button" class="ctx-item" data-ctx-idx="${idx}" ${item.disabled ? 'disabled' : ''}><span>${item.label}</span>${item.sub ? `<span class="ctx-sub">${item.sub}</span>` : ''}</button>`;
            idx++;
        }
    });
    ctxMenuEl.innerHTML = html;
    ctxMenuEl.classList.add('open');

    // Clamp cleanly inside viewport so the popup never overflows any screen edge
    const mw = ctxMenuEl.offsetWidth || 240;
    const mh = ctxMenuEl.offsetHeight || 180;
    const pad = 10;
    const left = Math.max(pad, Math.min(window.innerWidth - mw - pad, x + 8));
    const top = Math.max(pad, Math.min(window.innerHeight - mh - pad, y + 6));
    ctxMenuEl.style.left = `${left}px`;
    ctxMenuEl.style.top = `${top}px`;

    ctxMenuEl.querySelectorAll('.ctx-item').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const fn = ctxMenuHandlers[Number(btn.dataset.ctxIdx)];
            closeCtxMenu();
            if (fn && !state.paused) fn();
        });
    });
}

// =========================================================================
// RICH COMMAND & BUILD TOOLTIPS
// =========================================================================
export function hideCmdTooltip() {
    if (cmdTooltip) cmdTooltip.style.display = 'none';
}
export function bindTooltips() {
    if (!cmdTooltip) return;
    const show = (el) => {
        if (isCtxMenuOpen()) return;
        const title = el.dataset.tipTitle, body = el.dataset.tipBody;
        if (!title && !body) return;
        cmdTipTitle.textContent = title || '';
        cmdTipBody.textContent = body || '';
        cmdTooltip.style.display = 'block';
        const r = el.getBoundingClientRect();
        const tw = cmdTooltip.offsetWidth || 260, th = cmdTooltip.offsetHeight || 54;
        let left = r.left + r.width / 2 - tw / 2;
        left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
        let top = r.top - th - 10;
        if (top < 8) top = r.bottom + 10;
        cmdTooltip.style.left = `${left}px`;
        cmdTooltip.style.top = `${top}px`;
    };
    document.querySelectorAll('[data-tip-body]').forEach((el) => {
        el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') show(el); });
        el.addEventListener('pointerleave', hideCmdTooltip);
        el.addEventListener('pointerdown', hideCmdTooltip);
    });
}

// =========================================================================
// FULL PAUSE SYSTEM (Freezes sim, real-time clocks, plane, audio & map input)
// =========================================================================
export function setPaused(on) {
    const next = !!on;
    if (state.paused === next) return;
    state.paused = next;
    if (next) {
        state.pauseStartedAt = performance.now();
        state.isCamDrag = state.isMarquee = state.aimDown = false;
        state.hoveredUnit = null;
        if (marqueeBox) marqueeBox.style.display = 'none';
        closeCtxMenu();
        updateDossierTooltip();
        hideCmdTooltip();
        for (const k of Object.keys(state.keys)) state.keys[k] = false;
    } else if (state.pauseStartedAt > 0) {
        state.pausedMs += Math.max(0, performance.now() - state.pauseStartedAt);
        state.pauseStartedAt = 0;
    }
    sfx.setPaused(next);
    if (btnPause) {
        btnPause.textContent = next ? '▶ Devam Et' : '⏸ Duraklat';
        btnPause.classList.toggle('paused', next);
    }
    if (pauseModal) {
        pauseModal.classList.toggle('hidden', !next);
        pauseModal.classList.toggle('flex', next);
    }
}
export function togglePause() {
    if (state.battleEnded) return;
    setPaused(!state.paused);
}

// =========================================================================
// INTERACTIVE 2D TACTICAL MINI-MAP (Bottom-Left, 190x190px)
// =========================================================================
const MINI_RANGE = 54; // covers -54..+54m around the battlefield
export function minimapToWorld(clientX, clientY) {
    if (!minimapCanvas) return null;
    const r = minimapCanvas.getBoundingClientRect();
    const nx = THREE.MathUtils.clamp((clientX - r.left) / (r.width || 1), 0, 1);
    const ny = THREE.MathUtils.clamp((clientY - r.top) / (r.height || 1), 0, 1);
    return { x: (nx * 2 - 1) * MINI_RANGE, z: (ny * 2 - 1) * MINI_RANGE };
}
const mmRay = new THREE.Raycaster(), mmPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), mmHit = new THREE.Vector3(), mmNDC = new THREE.Vector2();
export function drawMinimap() {
    if (!minimapCtx || !minimapCanvas) return;
    const c = minimapCtx, W = minimapCanvas.width, H = minimapCanvas.height;
    const toX = (wx) => ((wx / MINI_RANGE) * 0.5 + 0.5) * W;
    const toY = (wz) => ((wz / MINI_RANGE) * 0.5 + 0.5) * H;
    const sc = W / (MINI_RANGE * 2);

    // Cold winter snow background + subtle tactical grid
    c.fillStyle = '#0e1726';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    c.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
        const p = (W * g) / 4;
        c.beginPath(); c.moveTo(p, 0); c.lineTo(p, H); c.moveTo(0, p); c.lineTo(W, p); c.stroke();
    }

    // Muddy north-south road
    c.strokeStyle = 'rgba(100, 90, 78, 0.72)';
    c.lineWidth = Math.max(4, 5.2 * sc);
    c.lineCap = 'round';
    c.beginPath();
    for (let z = -MINI_RANGE; z <= MINI_RANGE; z += 4) {
        const px = toX(getRoadCenterX(z)), py = toY(z);
        if (z === -MINI_RANGE) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.stroke();

    // Craters
    for (const cr of CRATERS) {
        c.fillStyle = cr.burning ? 'rgba(234, 88, 12, 0.35)' : 'rgba(51, 65, 85, 0.5)';
        c.beginPath(); c.arc(toX(cr.x), toY(cr.z), Math.max(2.5, cr.r * sc), 0, Math.PI * 2); c.fill();
    }

    // Southern allied trench line
    c.strokeStyle = '#64748b';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(toX(-46), toY(28)); c.lineTo(toX(-6), toY(28));
    c.moveTo(toX(5), toY(28)); c.lineTo(toX(46), toY(28));
    c.stroke();

    // Northern enemy fire trenches
    c.strokeStyle = '#9f6b58';
    c.lineWidth = 2.5;
    for (const t of FIRE_TRENCHES) {
        c.beginPath(); c.moveTo(toX(t.x - t.half), toY(t.z)); c.lineTo(toX(t.x + t.half), toY(t.z)); c.stroke();
    }

    // Player-built works (trenches, sandbags, wire, gun pit)
    for (const w of works) {
        c.strokeStyle = w.kind === 'wire' ? '#94a3b8' : w.kind === 'gun' ? '#34d399' : '#d6b478';
        c.lineWidth = w.kind === 'trench' ? 2.6 : 1.8;
        c.beginPath();
        c.moveTo(toX(w.x - 2.4), toY(w.z));
        c.lineTo(toX(w.x + 2.4), toY(w.z));
        c.stroke();
    }

    // Farmhouse strongpoint (center north)
    c.save();
    c.translate(toX(HOUSE.x), toY(HOUSE.z));
    c.rotate(-HOUSE.rot);
    c.fillStyle = state.houseOurs ? '#166534' : '#7f1d1d';
    c.strokeStyle = state.houseOurs ? '#4ade80' : '#fca5a5';
    c.lineWidth = 1.4;
    const hw = HOUSE.w * sc, hd = HOUSE.d * sc;
    c.fillRect(-hw / 2, -hd / 2, hw, hd);
    c.strokeRect(-hw / 2, -hd / 2, hw, hd);
    c.restore();

    // Enemy MG 08 nest & visible Northern Field Gun
    if (heavyGun && heavyGun.ready) {
        c.fillStyle = '#fb7185';
        c.fillRect(toX(GUN_NEST.x) - 3, toY(GUN_NEST.z) - 3, 6, 6);
    }
    if (fieldGun && fieldGun.alive) {
        const fx = toX(fieldGun.root.position.x), fy = toY(fieldGun.root.position.z);
        c.fillStyle = '#ef4444';
        c.strokeStyle = '#fef08a';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(fx, fy - 4.5); c.lineTo(fx + 4.5, fy + 3.5); c.lineTo(fx - 4.5, fy + 3.5); c.closePath();
        c.fill(); c.stroke();
    }

    // Friendly Vickers MG & Stokes Mortars
    if (ownGun && ownGun.ready) {
        c.fillStyle = '#34d399';
        c.fillRect(toX(ownGun.at.x) - 2.5, toY(ownGun.at.z) - 2.5, 5, 5);
    }
    for (const m of mortars) {
        if (!m.ready) continue;
        c.fillStyle = state.pickedMortar === m ? '#fef08a' : '#2dd4bf';
        c.fillRect(toX(m.at.x) - 2.5, toY(m.at.z) - 2.5, 5, 5);
    }

    // Infantry & revealed sniper dots (allied in exact squad colors, enemy in red)
    for (const u of units) {
        if (!u.alive || !u.root.visible) continue;
        if (u.type === 'sniper') {
            if (!u.revealed) continue;
            const sx = toX(u.root.position.x), sy = toY(u.root.position.z);
            c.strokeStyle = '#fbbf24'; c.fillStyle = '#ef4444'; c.lineWidth = 1.1;
            c.beginPath(); c.arc(sx, sy, 2.7, 0, Math.PI * 2); c.fill(); c.stroke();
            continue;
        }
        if (u.type !== 'infantry') continue;
        const ux = toX(u.root.position.x), uy = toY(u.root.position.z);
        if (u.team === 'friendly') {
            c.fillStyle = u.squad ? u.squad.css : '#38bdf8';
            c.beginPath(); c.arc(ux, uy, u.selected ? 2.8 : 2.1, 0, Math.PI * 2); c.fill();
            if (u.selected) {
                c.strokeStyle = '#ffffff'; c.lineWidth = 0.8; c.stroke();
            }
        } else {
            c.fillStyle = '#f43f5e';
            c.beginPath(); c.arc(ux, uy, 2.3, 0, Math.PI * 2); c.fill();
        }
    }

    // British Cavalry: bright rose-pink (#f472b6) directional diamonds
    for (const u of cavalryUnits) {
        if (!u.alive || !u.root.visible) continue;
        const cx = toX(u.root.position.x), cy = toY(u.root.position.z);
        c.save();
        c.translate(cx, cy);
        c.rotate(-u.root.rotation.y);
        c.fillStyle = CAVALRY_COLOR.css;
        c.strokeStyle = u.selected ? '#ffffff' : '#0f172a';
        c.lineWidth = u.selected ? 1.2 : 0.8;
        c.beginPath();
        c.moveTo(0, -4.0); c.lineTo(2.8, 0); c.lineTo(0, 3.2); c.lineTo(-2.8, 0); c.closePath();
        c.fill(); c.stroke();
        c.restore();
    }

    // Mark I Tank: bright orange square
    if (tankUnit) {
        const tx = toX(tankUnit.root.position.x), ty = toY(tankUnit.root.position.z);
        c.save();
        c.translate(tx, ty);
        c.rotate(-tankUnit.root.rotation.y);
        c.fillStyle = tankUnit.alive ? TANK_COLOR.css : '#475569';
        c.strokeStyle = tankUnit.selected ? '#ffffff' : '#0f172a';
        c.lineWidth = tankUnit.selected ? 1.5 : 1;
        c.fillRect(-4, -5.5, 8, 11);
        c.strokeRect(-4, -5.5, 8, 11);
        c.restore();
    }

    // Enemy Albatros D.I & Active Air Strike Warning Zone on Minimap
    const air = state.air;
    if (air && (air.mode === 'telegraph' || air.mode === 'strike')) {
        const ax = toX(air.targetX), ay = toY(air.targetZ);
        const rad = air.kind === 'flechette' ? 7.5 * sc : air.kind === 'bomb' ? 4.8 * sc : 6.0 * sc;
        c.save();
        c.strokeStyle = air.mode === 'strike' ? 'rgba(248, 113, 113, 0.95)' : 'rgba(251, 191, 36, 0.92)';
        c.fillStyle = air.mode === 'strike' ? 'rgba(239, 68, 68, 0.24)' : 'rgba(245, 158, 11, 0.18)';
        c.lineWidth = 1.4;
        c.beginPath(); c.arc(ax, ay, Math.max(5, rad), 0, Math.PI * 2); c.fill(); c.stroke();
        c.restore();
    }
    if (biplane && Math.abs(biplane.position.x) <= MINI_RANGE + 8 && Math.abs(biplane.position.z) <= MINI_RANGE + 8) {
        const px = toX(biplane.position.x), py = toY(biplane.position.z);
        c.save();
        c.translate(px, py);
        c.rotate(-biplane.rotation.y + Math.PI);
        c.strokeStyle = '#fb7185';
        c.lineWidth = 1.7;
        c.beginPath();
        c.moveTo(0, -4.5); c.lineTo(0, 4.5);
        c.moveTo(-5, -1); c.lineTo(5, -1);
        c.moveTo(-2.2, 3.5); c.lineTo(2.2, 3.5);
        c.stroke();
        c.restore();
    }

    // Camera viewport polygon / white rectangle
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const pts = [];
    for (const [nx, ny] of corners) {
        mmNDC.set(nx, ny);
        mmRay.setFromCamera(mmNDC, camera);
        if (mmRay.ray.intersectPlane(mmPlane, mmHit)) {
            pts.push([THREE.MathUtils.clamp(toX(mmHit.x), 1, W - 1), THREE.MathUtils.clamp(toY(mmHit.z), 1, H - 1)]);
        }
    }
    if (pts.length === 4) {
        c.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) c.lineTo(pts[i][0], pts[i][1]);
        c.closePath();
        c.stroke();
    }
}

export let toastTimer = null;
export function showToast(msg, dur = 3000) {
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, dur);
}

// =========================================================================
// 10. HOVER DOSSIER, HUD & ORDERS
// =========================================================================
export const moraleColor = (m, panic) => panic || m < MORALE_BREAK ? '#f87171' : m < MORALE_SHAKEN ? '#fbbf24' : m < 70 ? '#93c5fd' : '#6ee7b7';
export const moraleWord = (m, panic) => panic ? 'Panikte' : m < MORALE_SHAKEN ? 'Sarsıldı' : m < 70 ? 'Ayakta' : 'Sağlam';

export function updateMoraleHUD() {
    for (const [team, bar, txt] of [['friendly', 'hud-morale-bar', 'hud-morale-txt'], ['enemy', 'hud-enemy-morale-bar', 'hud-enemy-morale-txt']]) {
        const men = squadOf(team).filter(u => u.alive), panicking = men.filter(u => u.panic).length, m = men.length ? men.reduce((n, u) => n + u.morale, 0) / men.length : 0;
        const barEl = document.getElementById(bar), txtEl = document.getElementById(txt);
        barEl.style.width = `${Math.round(m)}%`; barEl.style.background = moraleColor(m, false);
        txtEl.textContent = panicking ? `${panicking} panikte` : '';
    }
    const line = (g, el, name, silent, color) => {
        const manned = g.man('gunner');
        const hp = Math.max(0, Math.min(100, Math.round(g.hp)));
        el.textContent = !g.ready
            ? `${name}: parçalandı`
            : !manned
                ? `${name}: ${silent}`
                : `${name}: %${hp} sağlam · ${g.reloading > 0 ? 'şerit takıyor' : `${g.rounds} mermi`}`;
        el.style.color = !g.ready || !manned ? '#94a3b8' : g.reloading > 0 ? '#fde68a' : color;
    };
    if (heavyGun) line(heavyGun, hudGun, 'MG 08', 'susturuldu', '#fb7185');
    const own = document.getElementById('hud-own-mg');
    if (ownGun && ownGun.base.visible) line(ownGun, own, 'Vickers', 'boşta', '#6ee7b7'); else own.textContent = '';
    const mortarHud = document.getElementById('hud-own-mortar');
    if (mortarHud) {
        const live = mortars.filter((m) => m.ready);
        mortarHud.textContent = live.length ? live.map((m) => `Havan: %${Math.max(0, Math.round((m.hp / m.maxHp) * 100))} sağlam · ${m.stateLabel}`).join(' · ') : '';
        mortarHud.style.color = '#6ee7b7';
    }
}

export let cardShown = '';
export function updateDossierTooltip() {
    const u = state.hoveredUnit;
    if (!u || !u.alive || state.paused) { dossierTooltip.style.display = 'none'; dossierTooltip.classList.remove('pinned'); state.pinned = false; state.hoveredUnit = null; return; }

    let html = '';
    if (u.type === 'gun') {
        const hpPct = Math.max(0, Math.round((u.hp / u.maxHp) * 100));
        html = `
            <div class="flex items-center justify-between border-b border-slate-700/80 pb-1.5 mb-2">
                <div>
                    <div class="text-rose-300 font-bold text-xs">Alman 77mm Sahra Topu</div>
                    <div class="text-[10px] text-slate-400">Kuzey Tanksavar Mevzisi</div>
                </div>
                <span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">${hpPct}%</span>
            </div>
            <div class="text-[11px] text-slate-300">Mark I tankına doğrudan ateş eder. Piyade, topçu veya tank ateşiyle susturulabilir.</div>
        `;
    } else if (u.type === 'cavalry') {
        const hpPct = Math.max(0, Math.round((u.hp / u.maxHp) * 100));
        const horseStatus = u.inWire ? 'Dikenli telde yaralı!' : u.chargeActive ? 'Dörtnala hücumda' : u.hp < u.maxHp * 0.5 ? 'Yaralı / Yorgun' : 'Dinç & Sağlam';
        const chargeTxt = state.cavalryChargeCooldown > 0 ? `${Math.ceil(state.cavalryChargeCooldown)} sn` : 'Hazır';
        html = `
            <div class="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                <div>
                    <div class="font-bold text-[13px]" style="color:${CAVALRY_COLOR.css}">${u.rank} ${u.name}</div>
                    <div class="text-[10px] text-amber-300">İngiliz Süvarisi · Kılıç & Karabina</div>
                    <div class="text-[10px] text-slate-400">${u.regiment}</div>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-pink-900/60 text-pink-200">SÜVARİ</span>
            </div>
            <div class="text-[10px] mb-2 space-y-0.5">
                <div class="text-slate-400">${u.age} yaşında, ${u.home}, ${u.trade}</div>
                <div class="text-slate-300">At: <strong class="text-amber-200">“${u.horseName}”</strong> · <span class="${u.inWire ? 'text-rose-300 font-bold' : 'text-emerald-300'}">${horseStatus}</span></div>
            </div>
            <div class="flex justify-between text-[10px]"><span class="text-slate-400">Sağlık (Binici & At)</span><span class="text-slate-400">Vurduğu: <strong class="text-amber-300">${u.kills}</strong></span></div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full" style="width:${hpPct}%;background:${CAVALRY_COLOR.css}"></div></div>
            <div class="flex justify-between text-[10px]">
                <span class="text-slate-400">Moral</span><strong style="color:${moraleColor(u.morale, u.panic)}">${Math.round(u.morale)} · ${moraleWord(u.morale, u.panic)}</strong>
            </div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full" style="width:${Math.round(u.morale)}%;background:${moraleColor(u.morale, u.panic)}"></div></div>
            ${u.moraleFactors.slice(0, 3).map(([label, v]) => `<div class="flex justify-between text-[10px]"><span class="text-slate-400">${label}</span><span class="${v > 0 ? 'text-emerald-300' : 'text-rose-300'}">${v > 0 ? '+' : ''}${v}</span></div>`).join('')}
            <div class="mt-1.5 pt-1.5 border-t border-slate-700/60 flex justify-between text-[10px] text-slate-400">
                <span>Şu an: <strong class="text-slate-100">${u.stateLabel}</strong></span>
                <span>Hücum: <strong class="text-pink-300">${chargeTxt}</strong></span>
            </div>
        `;
    } else if (u.type === 'tank') {
        const hpPct = Math.max(0, Math.round((u.hp / u.maxHp) * 100));
        html = `
            <div class="flex items-center justify-between border-b border-slate-700/80 pb-1.5 mb-2">
                <div>
                    <div class="text-orange-300 font-bold text-xs">${u.name}</div>
                    <div class="text-[10px] text-slate-400">Ağır Zırhlı Bölük · Mark I</div>
                </div>
                <span class="px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 text-[10px] font-bold">${hpPct}%</span>
            </div>
            <div class="text-[10px] text-slate-400 uppercase mb-1">Mürettebat (5) • Vurduğu: <span class="text-amber-200 font-bold">${u.kills}</span></div>
            <div class="space-y-1 text-[11px]">
                ${u.crew.map(c => `<div class="flex justify-between"><span class="text-slate-400">${c.role}:</span><span class="text-slate-100">${c.rank} ${c.name}</span></div>`).join('')}
            </div>
        `;
    } else if (u.type === 'mortar') {
        const hpPct = Math.round((u.hp / u.maxHp) * 100);
        html = `
            <div class="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                <div>
                    <div class="text-emerald-300 font-bold text-[13px]">Stokes Havan Mevzisi</div>
                    <div class="text-[10px] text-amber-300">Dolaylı ateş · ${MORTAR.min}–${MORTAR.max} m</div>
                    <div class="text-[10px] text-slate-400">4. Royal Fusiliers, havan takımı</div>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/70 text-emerald-200">BİZDEN</span>
            </div>
            <div class="flex justify-between text-[10px]"><span class="text-slate-400">Sağlık</span><span class="text-slate-200">${Math.max(0, Math.round(u.hp))}</span></div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full bg-emerald-400" style="width:${hpPct}%"></div></div>
            <div class="mt-1.5 pt-1.5 border-t border-slate-700/60 text-[10px] text-slate-400">Şu an: <strong class="text-slate-100">${u.stateLabel}</strong></div>
            <div class="text-[10px] text-slate-400">Menzil: <strong class="text-slate-100">${MORTAR.min}–${MORTAR.max} m</strong></div>
        `;
    } else if (u.type === 'sniper') {
        const hpPct = Math.round((u.hp / u.maxHp) * 100);
        html = `
            <div class="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                <div>
                    <div class="text-rose-300 font-bold text-[13px]">${u.name}</div>
                    <div class="text-[10px] text-amber-300">Keskin Nişancı · ${u.rifle}</div>
                    <div class="text-[10px] text-slate-400">112. Baden Piyade Alayı</div>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-900/70 text-rose-200">DÜŞMAN</span>
            </div>
            <div class="flex justify-between text-[10px]"><span class="text-slate-400">Sağlık</span><span class="text-slate-400">Vurduğu: <strong class="text-amber-300">${u.kills}</strong></span></div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full bg-rose-400" style="width:${hpPct}%"></div></div>
            <div class="mt-1.5 pt-1.5 border-t border-slate-700/60 text-[10px] text-slate-400">Şu an: <strong class="text-slate-100">${u.stateLabel}</strong></div>
        `;
    } else {
        const isF = u.team === 'friendly', hpPct = Math.max(0, Math.round((u.hp / u.maxHp) * 100)), pal = u.friend;
        const unit = u.squad ? `<span style="color:${u.squad.css}">${u.squad.no}. Manga</span> · 4. Royal Fusiliers` : u.role ? '112. Baden Alayı, makineli bölüğü' : '112. Baden Piyade Alayı';
        const mood = u.mood && MOODS[u.mood[0]], lines = mood && mood.lines(u), line = lines && lines[(u.age + u.name.length) % lines.length];
        const friendLine = !pal ? '' : `<div class="text-slate-400">Arkadaşı: <span class="${pal.alive ? 'text-slate-200' : 'text-rose-300'}">${pal.name}${pal.fled ? ' (kaçtı)' : pal.alive ? '' : ' †'}</span></div>`;
        html = `
            <div class="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                <div>
                    <div class="${isF ? 'text-emerald-300' : 'text-rose-300'} font-bold text-[13px]">${u.name}</div>
                    <div class="text-[10px] text-amber-300">${u.getRankTitle()}</div>
                    <div class="text-[10px] text-slate-400">${unit}</div>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded ${isF ? 'bg-emerald-900/70 text-emerald-200' : 'bg-rose-900/70 text-rose-200'}">${isF ? 'BİZDEN' : 'DÜŞMAN'}</span>
            </div>
            <div class="text-[10px] mb-2"><div class="text-slate-400">${u.age} yaşında, ${u.home}, ${u.trade}</div>${friendLine}</div>
            ${mood ? `<div class="rounded-md px-2 py-1.5 mb-2" style="background:rgba(30,41,59,0.75);border-left:3px solid ${MOOD_TONE[mood.tone]}"><div class="text-[11px] font-bold" style="color:${MOOD_TONE[mood.tone]}">${mood.title}</div><div class="text-[11px] text-slate-100 italic my-0.5">“${line}”</div><div class="text-[10px] text-slate-400">${u.mood[1]}</div></div>` : ''}
            <div class="flex justify-between text-[10px]"><span class="text-slate-400">Sağlık</span><span class="text-slate-400">Vurduğu: <strong class="text-amber-300">${u.kills}</strong></span></div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full ${isF ? 'bg-emerald-400' : 'bg-rose-400'}" style="width:${hpPct}%"></div></div>
            <div class="flex justify-between text-[10px]">
                <span class="text-slate-400">Moral</span><strong style="color:${moraleColor(u.morale, u.panic)}">${Math.round(u.morale)} · ${moraleWord(u.morale, u.panic)}</strong>
            </div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full" style="width:${Math.round(u.morale)}%;background:${moraleColor(u.morale, u.panic)}"></div></div>
            ${u.moraleFactors.slice(0, 3).map(([label, v]) => `<div class="flex justify-between text-[10px]"><span class="text-slate-400">${label}</span><span class="${v > 0 ? 'text-emerald-300' : 'text-rose-300'}">${v > 0 ? '+' : ''}${v}</span></div>`).join('')}
            <div class="mt-1.5 pt-1.5 border-t border-slate-700/60 text-[10px] text-slate-400">Şu an: <strong class="text-slate-100">${u.stateLabel}</strong></div>
        `;
    }

    if (html !== cardShown) { dossierTooltip.innerHTML = cardShown = html; dossierTooltip.dataset.w = ''; }
    dossierTooltip.style.display = 'block';
    if (!dossierTooltip.dataset.w) { dossierTooltip.dataset.w = String(dossierTooltip.offsetWidth); dossierTooltip.dataset.h = String(dossierTooltip.offsetHeight); }
    const pad = 16, w = +dossierTooltip.dataset.w, h = +dossierTooltip.dataset.h;
    let lx = state.mouseScreen.x + pad, ly = state.mouseScreen.y + pad;
    if (lx + w > window.innerWidth - 6) lx = state.mouseScreen.x - w - pad;
    ly = Math.max(6, Math.min(ly, window.innerHeight - h - 6));
    dossierTooltip.style.left = '0px';
    dossierTooltip.style.top = '0px';
    if (!state.pinned) dossierTooltip.style.transform = `translate(${lx}px, ${ly}px)`;
}

export const wpGeo = new THREE.RingGeometry(0.55, 0.85, 24); wpGeo.rotateX(-Math.PI / 2);
export const wpRing = new THREE.Mesh(wpGeo, new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
wpRing.visible = false; scene.add(wpRing);

export const pathLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineDashedMaterial({ color: 0xfb923c, dashSize: 0.8, gapSize: 0.5, transparent: true, opacity: 0.72 })
);
pathLine.visible = false; scene.add(pathLine);

export function updateHUD() {
    const alliedAlive = units.filter(u => u.team === 'friendly' && u.type === 'infantry' && u.alive).length;
    const enemyAlive = units.filter(u => u.team === 'enemy' && u.alive && !(u.type === 'sniper' && !u.revealed)).length;
    const enemyTotal = units.filter(u => u.team === 'enemy' && (u.type === 'infantry' || (u.type === 'sniper' && (u.revealed || !u.alive)))).length;
    hudFriendlyInf.textContent = `${alliedAlive} / ${squadOf('friendly').length}`;
    hudEnemyInf.textContent = `${enemyAlive} / ${enemyTotal}`;

    const selArr = Array.from(state.selectedUnits);
    const hasTank = selArr.some(u => u.type === 'tank');
    const selCav = selArr.filter(u => u.type === 'cavalry');
    const selInf = selArr.filter(u => u.type === 'infantry');

    const chosen = squads.filter(isPicked).map((s) => `${s.no}.`), parts = [
        ...(chosen.length === squads.length && squads.length > 0 ? ['Bütün mangalar'] : chosen.length ? [`${chosen.join(' ve ')} manga`] : []),
        ...(selCav.length ? [`Süvari (${selCav.length} atlı)`] : []),
        ...(hasTank ? ['Mark I "Iron Duke"'] : [])
    ];
    const doing = squads.filter(isPicked).map((s) => squadDoing(s)[0]).filter((v, i, a) => a.indexOf(v) === i).join(', ');
    if (state.pickedMortar && state.pickedMortar.ready) {
        selSummaryEl.textContent = `Stokes Havan Topu · ${state.pickedMortar.stateLabel} · hedefe tıkla`;
    } else {
        const countPart = selInf.length ? ` · ${selInf.length} piyade` : '';
        selSummaryEl.textContent = parts.length ? `${parts.join(' + ')}${countPart}${doing ? ' · ' + doing : ''}` : 'Bir manga, süvari veya tank seç.';
    }
    updateSquadCards();

    // Disable (never hide!) infantry-only buttons when only tank/cavalry is selected -> zero layout shift
    const noInf = selInf.length === 0;
    const coverBtn = document.getElementById('btn-cover');
    if (coverBtn) coverBtn.disabled = noInf || state.phase === 'prep';
    const retreatBtn = document.getElementById('btn-retreat');
    if (retreatBtn) retreatBtn.disabled = (!hasTank && noInf && selCav.length === 0) || state.phase === 'prep';
    btnPromote.disabled = !squads.some((s) => (!s.leader || !s.leader.alive) && s.men.some((u) => u.alive));
    btnBayonet.disabled = noInf || state.bayonetCooldown > 0 || state.phase === 'prep';
    const artyBtn = document.getElementById('btn-arty');
    if (artyBtn) {
        artyBtn.textContent = `TOPÇU ${state.artyLeft ?? 0}`;
        artyBtn.disabled = (state.artyLeft ?? 0) <= 0 || state.phase === 'prep' || state.battleEnded;
    }
    updateBombButton();
    refreshAimBanner();
}

export function refreshAimBanner() {
    const on = !!(state.tool || state.aimingBomb || state.aimingArty || state.pickingLeader);
    document.body.classList.toggle('aiming', on);
    const banner = document.getElementById('aim-banner');
    if (banner) banner.textContent = state.pickingLeader ? 'Komutan olacak askere tıkla · Esc vazgeç' : 'Haritaya sol tıkla · sağ tık veya Esc vazgeç';
    document.getElementById('btn-bomb')?.classList.toggle('armed', !!state.aimingBomb);
    document.getElementById('btn-arty')?.classList.toggle('armed', !!state.aimingArty);
    document.getElementById('btn-promote')?.classList.toggle('armed', !!state.pickingLeader);
}

export function checkBattleOutcome() {
    if (state.battleEnded) return;
    const alliedAlive = units.some(u => u.team === 'friendly' && (u.type === 'infantry' || u.type === 'cavalry') && u.alive && !u.surrendered);
    const enemyAlive = units.some(u => u.team === 'enemy' && u.alive && !u.surrendered && !u.fled);
    if (!alliedAlive) { endBattle(false); return; }
    if (state.phase === 'assault') { if (!enemyAlive || houseHeldBy('friendly')) beginTurn(); return; }
    if (state.phase === 'turn') return;
    if (state.phase === 'counter') return;
    if (!enemyAlive) endBattle(true);
}

export let outcomeTimer = null;
export function endBattle(victory, rout = false) {
    if (state.battleEnded) return;
    if (state.paused) setPaused(false);
    state.battleEnded = true; state.endWhy = victory ? 'win' : rout ? 'rout' : 'lose';
    const allies = squadOf('friendly'), garrison = squadOf('enemy');
    const dead = (men) => men.filter(u => !u.alive && !u.fled).length, gone = (men) => men.filter(u => u.fled || u.surrendered).length;
    document.getElementById('outcome-badge').textContent = victory ? 'BÖLGE GÜVENDE' : 'TAARRUZ KIRILDI';
    document.getElementById('outcome-title').textContent = victory ? 'ZAFER' : 'YENİLGİ';
    const notes = [victory ? (rout ? 'Garnizonun sinirleri dayanmadı, kalanlar silah bıraktı.' : state.houseOurs ? 'Çiftlik tutuldu, karşı taarruz kırıldı.' : 'Kuzeydeki çiftlik evi elimizde.') : (rout ? 'Birlik dağıldı, ayakta savaşacak kimse kalmadı.' : state.houseOurs ? 'Çiftlik elden gitti.' : 'Taarruz kırıldı, çiftlik evi düşmanda.')];
    if (gone(garrison)) notes.push(`${gone(garrison)} düşman kaçtı ya da teslim oldu.`);
    if (tankUnit && !tankUnit.alive) notes.push('Mark I sahada kaldı.');
    if (state.stats.rallies) notes.push(`Korkan askerlere ${state.stats.rallies} kez cesaret verildi.`);
    const saved = allies.filter((u) => u.wounded && u.rescued).length, hurt = allies.filter((u) => u.wounded).length;
    if (hurt) notes.push(`${hurt} kişi yaralandı, ${saved} tanesi geri getirildi.`);
    const survivors = rememberSurvivors();
    if (victory && state.battleNo < 5 && survivors.length) { state.pending = survivors; notes.push(`Sefer sürüyor. Sonraki savaşa ${survivors.length} kişi geçecek.`); }
    else { state.pending = null; notes.push(victory && state.battleNo >= 5 ? 'Beş savaş bitti, sefer tamam.' : 'Sefer burada bitti.'); }
    document.getElementById('btn-restart').textContent = state.pending ? 'SONRAKİ SAVAŞ' : 'YENİ SEFER';
    document.getElementById('outcome-sub').textContent = notes.join(' ');
    document.getElementById('stat-allied-lost').textContent = dead(allies);
    document.getElementById('stat-enemy-lost').textContent = dead(garrison);
    document.getElementById('stat-shells').textContent = state.stats.shellsFired;
    clearTimeout(outcomeTimer); outcomeTimer = setTimeout(() => { if (state.battleEnded) { outcomeModal.classList.remove('hidden'); outcomeModal.classList.add('flex'); } }, 2400);
}

// mode: 'all', 'tank', 'cavalry', 'infantry'
export function selectByFilter(mode) {
    select(units.filter((u) => mode === 'all' || u.type === mode));
}
export function select(list, add = false) {
    if (!add) { for (const u of state.selectedUnits) u.selected = false; state.selectedUnits.clear(); }
    for (const u of list) if (u.team === 'friendly' && u.alive && !u.surrendered) { u.selected = true; state.selectedUnits.add(u); }
    updateHUD();
}
export const isPicked = (squad) => squad.men.some((u) => u.selected);

export function focusCameraOn(x, z) {
    state.camFocusGoal = { x: THREE.MathUtils.clamp(x, -42, 42), z: THREE.MathUtils.clamp(z, -42, 42) };
}
export function lookAtSquad(squad) {
    const men = squad.men.filter((u) => u.alive); if (!men.length) return;
    focusCameraOn(men.reduce((n, u) => n + u.root.position.x, 0) / men.length, men.reduce((n, u) => n + u.root.position.z, 0) / men.length);
}
export function lookAtCavalry() {
    const riders = cavalryUnits.filter((u) => u.alive); if (!riders.length) return;
    focusCameraOn(riders.reduce((n, u) => n + u.root.position.x, 0) / riders.length, riders.reduce((n, u) => n + u.root.position.z, 0) / riders.length);
}
export function lookAtTank() {
    if (!tankUnit) return;
    focusCameraOn(tankUnit.root.position.x, tankUnit.root.position.z);
}
export function selectSquads(list, add = false) {
    select(list.flatMap((s) => s.men), add);
}

export function squadDoing(squad) {
    const men = squad.men.filter((u) => u.alive), n = (test) => men.filter(test).length, half = men.length / 2, afraid = n((u) => u.panic && u.panic !== 'blaze');
    if (!men.length) return ['Kimse kalmadı', true];
    if (!squad.leader) return [men.some((u) => u.experience && !u.panic) ? `Komutansız! ${Math.ceil(TAKE_OVER - squad.leaderless)}s` : 'Komutansız!', true];
    if (afraid > men.length * 0.3) return [`${afraid} asker panikte`, true];
    if (n((u) => u.fallingBack || u.panic === 'flee') >= half) return ['Geri çekiliyor', false];
    if (n((u) => u.bayonetActive) >= half) return ['Süngü hücumunda', false];
    if (n((u) => u.drill && !u.drill.ordered) >= half) return ['Ateş altında', true];
    if (n((u) => u.targetPos) >= half) return ['İlerliyor', false];
    if (n((u) => state.time - u.firedAt < 4) >= half) return ['Ateş ediyor', false];
    return [n((u) => u.cover || u.isProne()) >= half ? 'Siperde' : 'Emir bekliyor', false];
}

export function updateSquadCards() {
    for (const s of squads) {
        const el = (part) => document.getElementById(`squad-${s.no}${part}`), alive = s.men.filter((u) => u.alive).length, [doing, alarm] = squadDoing(s);
        el('').className = `squad-card${isPicked(s) ? ' on' : ''}${alive ? '' : ' gone'}`;
        el('-count').textContent = `${alive}/${s.men.length}`;
        const pips = el('-pips'); if (pips.childElementCount !== s.men.length) pips.innerHTML = s.men.map(() => '<i></i>').join('');
        s.men.forEach((u, i) => { const pip = pips.children[i], color = u.alive ? moraleColor(u.morale, u.panic) : '#334155'; if (pip.style.background !== color) pip.style.background = color; });
        el('-leader').textContent = s.leader ? `${s.leader.rankLevel === 2 ? 'Çvş.' : 'Onb.'} ${s.leader.name}` : s.lost ? `† ${s.lost.name}` : '—';
        const mood = alarm ? null : squadMood(s), doingEl = el('-doing'), doingText = mood ? `${doing} · ${mood.short}` : doing;
        if (doingEl.textContent !== doingText) doingEl.textContent = doingText;
        doingEl.className = `card-doing${alarm ? ' alarm' : ''}`;
        if (mood && !alarm) doingEl.style.color = MOOD_TONE[mood.tone]; else doingEl.style.color = '';
    }
    const cavCard = document.getElementById('squad-cavalry');
    if (cavCard) {
        const aliveCav = cavalryUnits.filter((u) => u.alive);
        const pickedCav = aliveCav.some((u) => u.selected);
        cavCard.className = `squad-card${pickedCav ? ' on' : ''}${aliveCav.length ? '' : ' gone'}`;
        const cCount = document.getElementById('squad-cavalry-count');
        if (cCount) cCount.textContent = `${aliveCav.length}/${cavalryUnits.length || 5}`;
        const cPips = document.getElementById('squad-cavalry-pips');
        if (cPips) {
            if (cPips.childElementCount !== cavalryUnits.length) cPips.innerHTML = cavalryUnits.map(() => '<i></i>').join('');
            cavalryUnits.forEach((u, i) => {
                const pip = cPips.children[i];
                if (!pip) return;
                const col = u.alive ? moraleColor(u.morale, u.panic) : '#334155';
                if (pip.style.background !== col) pip.style.background = col;
            });
        }
        const cLeader = document.getElementById('squad-cavalry-leader');
        if (cLeader) {
            const lead = aliveCav[0];
            cLeader.textContent = lead ? `${lead.rank} ${lead.name.split(' ').slice(-1)[0]} · Hussars` : 'Takım dağıldı';
        }
        const cDoing = document.getElementById('squad-cavalry-doing');
        if (cDoing) {
            let txt = 'Emir bekliyor', alarm = false;
            if (!aliveCav.length) { txt = 'Şehit düştü'; alarm = true; }
            else if (aliveCav.some((u) => u.inWire)) { txt = 'Telde takıldı!'; alarm = true; }
            else if (aliveCav.some((u) => u.panic)) { txt = 'Panikte'; alarm = true; }
            else if (aliveCav.some((u) => u.chargeActive)) { txt = 'Süvari hücumu!'; }
            else if (aliveCav.some((u) => u.fallingBack)) { txt = 'Geri çekiliyor'; }
            else if (aliveCav.some((u) => u.harassMode)) { txt = 'Karabina taciz'; }
            else if (aliveCav.some((u) => u.speed > 4)) { txt = 'Dörtnala'; }
            else if (state.cavalryChargeCooldown > 0) { txt = `Hücum ${Math.ceil(state.cavalryChargeCooldown)}s`; }
            if (cDoing.textContent !== txt) cDoing.textContent = txt;
            cDoing.className = `card-doing${alarm ? ' alarm' : ''}`;
        }
    }
    const tankCard = document.getElementById('squad-tank');
    if (tankCard && tankUnit) {
        tankCard.className = `squad-card${tankUnit.selected ? ' on' : ''}${tankUnit.alive ? '' : ' gone'}`;
        const hp = document.getElementById('squad-tank-count'), label = tankUnit.alive ? `${Math.max(0, Math.round(tankUnit.hp / tankUnit.maxHp * 100))}%` : 'Devre dışı';
        if (hp.textContent !== label) hp.textContent = label;
        const tDoing = document.getElementById('squad-tank-doing');
        if (tDoing) {
            const trState = { Idle: 'Bekliyor', Advancing: 'İlerliyor', 'Engaging Enemy': 'Ateş ediyor', 'Advancing & Firing': 'İlerleyip ateş ediyor', 'Devre dışı': 'Devre dışı' }[tankUnit.stateLabel] || tankUnit.stateLabel;
            if (tDoing.textContent !== trState) tDoing.textContent = trState;
        }
    }
}
