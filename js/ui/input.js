import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HALF_MAP, SQUADS, ZOOM_NEAR, cavalryUnits, fieldGun, heavyGun, mortars, squads, state, tankUnit, units, viewStart, ZOOM_FAR, onTouch, ownGun, unitHitboxes } from '../core/state.js';
import { GUN_NEST, HOUSE, camera, fogObj, getTerrainHeight, renderer, scene, snowPoints, updateCamera } from '../world/world.js';
import { WORKS, appointAt, appointLeader, callArtyAt, issueGroupOrder, issueHouseOrder, manGun, openBuilding, orderBayonetTarget, orderBombTarget, orderCavalryCharge, orderCavalryHarass, orderCover, orderMortar, orderRetreat, orderSuppressTarget, orderTankMode, placeAt, readyMade, setBombAim, setTool, smartAttackTarget, spawnSkirmish, startAssault, startCounter, throwAtAim, triggerBayonetCharge, triggerGeneralAssault, undoWork, updateBombAim } from '../sim/battle.js';
import { bindTooltips, btnBayonet, btnBomb, btnPause, btnPromote, closeCtxMenu, container, ctxMenuEl, dossierTooltip, dropOverlay, glbInput, hideCmdTooltip, isCtxMenuOpen, isPicked, lookAtCavalry, lookAtSquad, lookAtTank, marqueeBox, minimapCanvas, minimapToWorld, openCtxMenu, refreshAimBanner, select, selectByFilter, selectSquads, setPaused, showToast, togglePause, updateDossierTooltip } from './hud.js';
import { sfx } from '../audio/sfx.js';
import { useTankModel } from '../units/vehicles.js';

// =========================================================================
// 11. INPUT HANDLERS
// =========================================================================
export const raycaster = new THREE.Raycaster(), mouseNDC = new THREE.Vector2();
export const canvasBox = { left: 0, top: 0, width: 1, height: 1 };
export function syncCanvasBox() { const r = renderer.domElement.getBoundingClientRect(); canvasBox.left = r.left; canvasBox.top = r.top; canvasBox.width = r.width || 1; canvasBox.height = r.height || 1; }
export const groundHit = { point: new THREE.Vector3() };
export function pickGround() {
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    if (d.y > -0.02) return null;
    let prevT = 0, prev = o.y - getTerrainHeight(o.x, o.z);
    for (let i = 1; i <= 64; i++) {
        const t = i * 3.2, x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t, above = y - getTerrainHeight(x, z);
        if (prev > 0 && above <= 0) {
            let a = prevT, b = t;
            for (let k = 0; k < 7; k++) { const m = (a + b) * 0.5, mx = o.x + d.x * m, my = o.y + d.y * m, mz = o.z + d.z * m; if (my - getTerrainHeight(mx, mz) > 0) a = m; else b = m; }
            const hx = o.x + d.x * b, hz = o.z + d.z * b;
            if (Math.abs(hx) > HALF_MAP || Math.abs(hz) > HALF_MAP) return null;
            groundHit.point.set(hx, getTerrainHeight(hx, hz), hz); return groundHit;
        }
        prevT = t; prev = above;
    }
    return null;
}
export function raycastAt(cx, cy) {
    mouseNDC.x = ((cx - canvasBox.left) / canvasBox.width) * 2 - 1;
    mouseNDC.y = -((cy - canvasBox.top) / canvasBox.height) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    const ground = pickGround();
    return { unitHits: raycaster.intersectObjects(unitHitboxes, false), groundHits: ground ? [ground] : [] };
}

// The soldier, cavalryman, tank, mortar, or field gun under the pointer, or the closest visible unit within a few pixels
export const onScreen = new THREE.Vector3();
export function unitNear(x, y, reach, fits = () => true) {
    const hits = raycastAt(x, y).unitHits.map((h) => h.object.userData.unit).filter((u) => u && u.alive && fits(u));
    const man = hits.find((u) => u.type === 'infantry' || u.type === 'cavalry');
    if (man) return man;
    let best = null, bestD = reach;
    for (const u of units) {
        if (!u.alive || !fits(u) || !u.root.visible || u.type === 'tank') continue;
        if (u.type === 'sniper' && !u.revealed) continue;
        onScreen.copy(u.root.position); onScreen.y += u.type === 'cavalry' ? 1.3 : 0.9; onScreen.project(camera); const d = Math.hypot((onScreen.x * 0.5 + 0.5) * window.innerWidth - x, (-onScreen.y * 0.5 + 0.5) * window.innerHeight - y);
        if (d < bestD) { best = u; bestD = d; }
    }
    if (best) return best;
    for (const m of mortars) {
        if (!m.ready || !m.alive || !m.root.visible || !fits(m)) continue;
        onScreen.copy(m.root.position); onScreen.y += 0.8; onScreen.project(camera); const d = Math.hypot((onScreen.x * 0.5 + 0.5) * window.innerWidth - x, (-onScreen.y * 0.5 + 0.5) * window.innerHeight - y);
        if (d < bestD) { best = m; bestD = d; }
    }
    return best || hits[0] || null;
}

// Detects any enemy soldier, revealed sniper, MG 08 nest, 77mm field gun, or enemy-held farmhouse under cursor
export function pickEnemyTarget(x, y, reach = onTouch() ? 22 : 12) {
    const foe = unitNear(x, y, reach, (u) => u.team === 'enemy' && !u.surrendered && !(u.type === 'sniper' && !u.revealed));
    const { groundHits } = raycastAt(x, y);
    const gPt = groundHits[0] ? groundHits[0].point : null;

    if (fieldGun && fieldGun.alive && ((foe && foe === fieldGun) || (gPt && Math.hypot(gPt.x - fieldGun.root.position.x, gPt.z - fieldGun.root.position.z) < 3.0))) {
        return { kind: 'fieldGun', label: '77mm Sahra Topu', unit: fieldGun, hard: true };
    }
    if (heavyGun && heavyGun.ready && ((foe && foe.atGun) || (gPt && Math.hypot(gPt.x - GUN_NEST.x, gPt.z - GUN_NEST.z) < 2.8))) {
        const gunner = heavyGun.man('gunner') || heavyGun.crew.find((c) => c.alive) || foe || null;
        return { kind: 'mg', label: 'Alman MG 08 Yuvası', unit: gunner, hard: true };
    }
    if (raycaster.intersectObject(HOUSE.box, false).length) {
        const enemyInside = units.find((u) => u.team === 'enemy' && u.alive && !u.surrendered && u.indoors);
        if (enemyInside) return { kind: 'house', label: 'Düşman Dolu Çiftlik Evi', unit: enemyInside, hard: true };
    }
    if (foe) {
        const label = foe.type === 'sniper' ? 'Alman Keskin Nişancı' : foe.atGun ? 'MG 08 Nişancısı' : foe.experience === 2 ? 'Kıdemli Düşman Askeri' : 'Düşman Piyadesi';
        return { kind: foe.type === 'sniper' ? 'sniper' : 'infantry', label, unit: foe, hard: !!foe.atGun || !!foe.indoors };
    }
    return null;
}

function targetCoords(targetInfo) {
    if (targetInfo.unit && targetInfo.unit.root) return targetInfo.unit.root.position;
    if (targetInfo.kind === 'mg') return GUN_NEST;
    if (targetInfo.kind === 'house') return HOUSE;
    return null;
}

function openEnemyContextMenu(x, y, targetInfo) {
    const sel = Array.from(state.selectedUnits).filter((u) => u.alive);
    const hasInf = sel.some((u) => u.type === 'infantry' && !u.role);
    const hasCav = sel.some((u) => u.type === 'cavalry');
    const hasTank = !!(tankUnit && tankUnit.alive && tankUnit.selected);
    const hasMortar = !!(state.pickedMortar && state.pickedMortar.ready && state.pickedMortar.alive);
    const sections = [];

    if (hasInf) {
        const bombs = Math.max(0, state.bombsLeft || 0);
        const bombSub = state.bombCooldown > 0 ? `${Math.ceil(state.bombCooldown)} sn` : `×${bombs}`;
        const baySub = state.bayonetCooldown > 0 ? `${Math.ceil(state.bayonetCooldown)} sn` : 'Yakın dövüş';
        sections.push({
            label: 'Piyade Mangası',
            items: [
                { label: '🎯 Tüfekle Ateş Et', sub: 'Siper & menzil', action: () => smartAttackTarget(targetInfo) },
                { label: '💣 El Bombası At', sub: bombSub, disabled: bombs <= 0 || state.bombCooldown > 0, action: () => orderBombTarget(targetInfo) },
                { label: '⚔ Süngü Hücumu', sub: baySub, disabled: state.bayonetCooldown > 0, action: () => orderBayonetTarget(targetInfo) },
                { label: '🔥 Baskı Ateşi', sub: 'Moral kırar', action: () => orderSuppressTarget(targetInfo) }
            ]
        });
    }
    if (hasCav) {
        const chgSub = state.cavalryChargeCooldown > 0 ? `${Math.ceil(state.cavalryChargeCooldown)} sn` : 'Mızrak & şok';
        sections.push({
            label: 'İngiliz Süvari Takımı',
            items: [
                { label: '⚔ Süvari Hücumu (Kılıç)', sub: chgSub, disabled: state.cavalryChargeCooldown > 0, action: () => orderCavalryCharge(targetInfo) },
                { label: '🎯 Karabina ile Taciz', sub: 'Hareketli ateş', action: () => orderCavalryHarass(targetInfo) },
                { label: '↩ Geri Çekil', sub: 'Hattına dön', action: () => orderRetreat() }
            ]
        });
    }
    if (hasTank) {
        sections.push({
            label: 'Mark I Tankı',
            items: [
                { label: '💥 6-Pdr Top Ateşi (Sabit)', sub: 'Sabit ateş', action: () => orderTankMode(targetInfo, 'cannon_hold') },
                { label: '🔫 Makineliyle Tara', sub: 'Hotchkiss', action: () => orderTankMode(targetInfo, 'mg') },
                { label: '🛡 Üzerine İlerle & Ez', sub: 'Tam taarruz', action: () => orderTankMode(targetInfo, 'crush') }
            ]
        });
    }
    if (hasMortar) {
        const pt = targetCoords(targetInfo);
        const pit = state.pickedMortar;
        const inRng = pt ? pit.inRange(pt.x, pt.z) : false;
        sections.push({
            label: 'Stokes Havan Topu',
            items: [
                { label: '💣 Bölgeyi Bombala', sub: inRng ? 'Dolaylı ateş' : 'Menzil dışı', disabled: !pt || !inRng, action: () => pt && orderMortar(pit, pt.x, pt.z) }
            ]
        });
    }
    if (sections.length) openCtxMenu(x, y, targetInfo.label, sections);
}

// What a click or a tap on the map tells the picked squads / tank / mortar to do
export function orderAt(x, y, allowContextMenu = false) {
    if (state.paused) return;
    const hasMortar = !!(state.pickedMortar && state.pickedMortar.ready && state.pickedMortar.alive);
    if (state.phase !== 'prep' && (state.selectedUnits.size > 0 || hasMortar)) {
        const targetInfo = pickEnemyTarget(x, y);
        if (targetInfo) {
            if (allowContextMenu) { openEnemyContextMenu(x, y, targetInfo); return; }
            if (hasMortar) {
                const pt = targetCoords(targetInfo);
                if (pt) orderMortar(state.pickedMortar, pt.x, pt.z);
            }
            if (state.selectedUnits.size > 0) smartAttackTarget(targetInfo);
            return;
        }
    }
    closeCtxMenu();
    const { groundHits } = raycastAt(x, y);
    if (hasMortar && groundHits[0] && state.phase !== 'prep') { orderMortar(state.pickedMortar, groundHits[0].point.x, groundHits[0].point.z); return; }
    if (state.phase !== 'prep' && raycaster.intersectObject(HOUSE.box, false).length) issueHouseOrder();
    else if (groundHits.length && ownGun && ownGun.ready && Math.hypot(groundHits[0].point.x - ownGun.at.x, groundHits[0].point.z - ownGun.at.z) < 2.4 && !(ownGun.man('gunner') && ownGun.man('loader'))) manGun(squads.find(isPicked));
    else if (groundHits.length) issueGroupOrder(groundHits[0].point, null);
}

// ---- Fingers: a tap picks or orders, a held finger opens a soldier's card, one finger drags the map, two fingers zoom and turn it -----
export const fingers = new Map(), HOLD = 420; let tap = null, pinch = null;
export const pinchNow = () => { const [a, b] = [...fingers.values()]; return { far: Math.hypot(a.x - b.x, a.y - b.y) || 1, turn: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
export function dragMap(dx, dy) {
    state.camFocusGoal = null;
    const s = 2 * 76 * state.camZoom * 1.1 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / window.innerHeight, sin = Math.sin(state.camYaw), cos = Math.cos(state.camYaw), up = s * 1.5;
    state.camTarget.x = THREE.MathUtils.clamp(state.camTarget.x - cos * dx * s - sin * dy * up, -42, 42); state.camTarget.z = THREE.MathUtils.clamp(state.camTarget.z + sin * dx * s - cos * dy * up, -42, 42);
}
export function pinCard(u) { state.pinned = !!u; state.hoveredUnit = u; dossierTooltip.classList.toggle('pinned', !!u); updateDossierTooltip(); }
export function touchDown(e) {
    if (state.paused) return;
    closeCtxMenu();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) {
        const own = tap = { x: e.clientX, y: e.clientY, moved: false, held: false };
        setTimeout(() => { if (tap !== own || own.moved || state.paused) return; const u = unitNear(own.x, own.y, 30); if (u) { own.held = true; pinCard(u); } }, HOLD);
    } else { tap = null; pinch = fingers.size === 2 ? pinchNow() : null; }
}
export function touchMove(e) {
    if (state.paused) return;
    const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (tap && !tap.moved) { if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 9) return; tap.moved = true; }
    f.x = e.clientX; f.y = e.clientY;
    if (fingers.size === 1) dragMap(dx, dy);
    else if (pinch) {
        const now = pinchNow(); let turn = now.turn - pinch.turn; if (turn > Math.PI) turn -= 2 * Math.PI; if (turn < -Math.PI) turn += 2 * Math.PI;
        state.camZoom = THREE.MathUtils.clamp(state.camZoom * pinch.far / now.far, ZOOM_NEAR, ZOOM_FAR); state.camYaw += turn; dragMap(now.x - pinch.x, now.y - pinch.y); pinch = now;
    }
    updateCamera();
}
export function touchUp(e) {
    if (!fingers.delete(e.pointerId)) return; pinch = fingers.size === 2 ? pinchNow() : null;
    const t = tap; if (!fingers.size) tap = null; if (state.paused || !t || t.moved || t.held || e.type === 'pointercancel') return;
    if (state.pickingLeader) { appointAt(t.x, t.y); return; }
    if (state.aimingArty) { callArtyAt(t.x, t.y); return; }
    if (state.tool) { placeAt(t.x, t.y); return; }
    const pit = unitNear(t.x, t.y, 22, (o) => o.type === 'mortar');
    if (pit) { state.pickedMortar = pit; showToast('Havan seçildi. Baskı için yere dokun.', 2000); return; }
    const u = unitNear(t.x, t.y, 22, (o) => o.team === 'friendly' && o.type !== 'mortar');
    if (u) {
        const only = u.squad && isPicked(u.squad) && squads.filter(isPicked).length === 1;
        if (only) pinCard(u); else { pinCard(null); if (u.squad) selectSquads([u.squad]); else if (u.type === 'cavalry') select(cavalryUnits); else select([u]); }
        return;
    }
    if (state.pinned) { pinCard(null); return; }
    if (state.selectedUnits.size) orderAt(t.x, t.y, false); else showToast('Önce bir mangaya dokun.', 1800);
}

export let hoverAt = 0;

export function resetCamera() {
    const v = viewStart(); state.camFocusGoal = null; state.camTarget.set(v.x, 0, v.z); state.camYaw = Math.PI * 0.22; state.camZoom = v.zoom; state.shake = 0; updateCamera();
}
export const devMode = new URLSearchParams(location.search).get('dev') === '1';

// Optional GLB Loader
export const gltfLoader = new GLTFLoader();
export function loadCustomGLB(file) {
    if (!file || !tankUnit) return;
    const url = URL.createObjectURL(file);
    gltfLoader.load(url, (gltf) => {
        useTankModel(gltf.scene, true);
        showToast(`✓ ${file.name} Mark I şasisine yüklendi!`); URL.revokeObjectURL(url);
    }, undefined, () => { showToast('GLB yüklenemedi.'); URL.revokeObjectURL(url); });
}

export function clearHover() {
    state.hoverDirty = false;
    if (state.hoveredUnit && !state.pinned) {
        state.hoveredUnit = null;
        updateDossierTooltip();
    }
}

export function bindInput() {
    syncCanvasBox();
    bindTooltips();

    // Unlock Web Audio cleanly on the very first tap, click, or keypress anywhere (desktop & mobile)
    const unlockAudio = () => {
        sfx.init();
        if (sfx.ctx && sfx.ctx.state === 'running') {
            window.removeEventListener('pointerdown', unlockAudio, true);
            window.removeEventListener('touchstart', unlockAudio, true);
            window.removeEventListener('keydown', unlockAudio, true);
        }
    };
    window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
    window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { capture: true, passive: true });

    // Close contextual menu whenever clicking anywhere outside #ctx-menu
    window.addEventListener('pointerdown', (e) => {
        if (isCtxMenuOpen() && ctxMenuEl && !ctxMenuEl.contains(e.target)) {
            closeCtxMenu();
        }
    }, true);

    // Double-tap tracker for 1..5 unit focus
    const lastKeyTap = {};
    const handleDoubleTap = (code, onFocus) => {
        const now = performance.now();
        if (now - (lastKeyTap[code] || 0) < 380) {
            lastKeyTap[code] = 0;
            onFocus();
        } else {
            lastKeyTap[code] = now;
        }
    };

    // --- Interactive Mini-Map (Left click/drag: pan camera, Right click: issue order) ---
    let minimapDragging = false;
    const panFromMinimap = (e) => {
        const w = minimapToWorld(e.clientX, e.clientY);
        if (!w) return;
        state.camFocusGoal = null;
        state.camTarget.x = THREE.MathUtils.clamp(w.x, -42, 42);
        state.camTarget.z = THREE.MathUtils.clamp(w.z, -42, 42);
        updateCamera();
    };
    if (minimapCanvas) {
        minimapCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
        minimapCanvas.addEventListener('pointerdown', (e) => {
            sfx.init();
            if (state.paused) return;
            closeCtxMenu();
            e.stopPropagation();
            if (e.button === 0) {
                minimapDragging = true;
                if (minimapCanvas.setPointerCapture) minimapCanvas.setPointerCapture(e.pointerId);
                panFromMinimap(e);
            } else if (e.button === 2) {
                const w = minimapToWorld(e.clientX, e.clientY);
                if (!w) return;
                const pt = new THREE.Vector3(w.x, getTerrainHeight(w.x, w.z), w.z);
                if (state.selectedUnits.size) issueGroupOrder(pt, null);
                else showToast('Önce bir manga veya tank seç.', 1800);
            }
        });
        minimapCanvas.addEventListener('pointermove', (e) => {
            if (!minimapDragging || state.paused) return;
            panFromMinimap(e);
        });
        const stopMiniDrag = (e) => {
            if (!minimapDragging) return;
            minimapDragging = false;
            if (minimapCanvas.releasePointerCapture) { try { minimapCanvas.releasePointerCapture(e.pointerId); } catch (_) {} }
        };
        minimapCanvas.addEventListener('pointerup', stopMiniDrag);
        minimapCanvas.addEventListener('pointercancel', stopMiniDrag);
    }

    // --- Main 3D Canvas Input ---
    renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    renderer.domElement.addEventListener('pointerdown', (e) => {
        sfx.init();
        if (state.paused) return;
        state.pointerOnCanvas = true;
        if (e.pointerType === 'touch' && !state.aimingBomb) { e.preventDefault(); touchDown(e); return; }
        if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
            closeCtxMenu();
            state.isCamDrag = true; state.camDragMode = e.shiftKey ? 'orbit' : 'pan';
            state.camFocusGoal = null;
            state.dragStart = { x: e.clientX, y: e.clientY }; container.style.cursor = 'grabbing'; clearHover(); return;
        }
        if (state.aimingArty && e.button === 0) { callArtyAt(e.clientX, e.clientY); return; }
        if (state.pickingLeader && e.button === 0) { appointAt(e.clientX, e.clientY); return; }
        if (state.pickingLeader && e.button === 2) { state.pickingLeader = false; refreshAimBanner(); return; }
        if (state.aimingArty && e.button === 2) { state.aimingArty = false; refreshAimBanner(); return; }
        if (state.tool && e.button === 0) { placeAt(e.clientX, e.clientY); return; }
        if (state.tool && e.button === 2) { setTool(null); return; }
        if (e.button === 0 && state.aimingBomb) { state.aimDown = true; state.mouseScreen.x = e.clientX; state.mouseScreen.y = e.clientY; updateBombAim(); return; }
        if (e.button === 0) {
            const pit = unitNear(e.clientX, e.clientY, 14, (o) => o.type === 'mortar');
            if (pit) { state.pickedMortar = pit; state.isMarquee = false; clearHover(); showToast('Stokes havan seçildi. Düşmana sol tık: bombala · sağ tık: menü.', 2400); return; }
            state.isMarquee = true; state.marqueeStart = { x: e.clientX, y: e.clientY }; clearHover();
        }
        else if (e.button === 2) {
            if (state.aimingBomb) { setBombAim(false); return; }
            orderAt(e.clientX, e.clientY, true);
        }
    });

    window.addEventListener('pointermove', (e) => {
        state.mouseScreen.x = e.clientX; state.mouseScreen.y = e.clientY;
        const onCanvas = e.target === renderer.domElement;
        state.pointerOnCanvas = onCanvas;

        if (state.paused) { clearHover(); return; }
        if (fingers.has(e.pointerId)) { touchMove(e); return; }
        if (state.isCamDrag) {
            const dx = e.clientX - state.dragStart.x, dy = e.clientY - state.dragStart.y;
            state.dragStart = { x: e.clientX, y: e.clientY };
            state.camFocusGoal = null;
            if (state.camDragMode === 'orbit') state.camYaw -= dx * 0.006;
            else {
                const s = 0.085 * state.camZoom;
                state.camTarget.addScaledVector(new THREE.Vector3(Math.cos(state.camYaw), 0, -Math.sin(state.camYaw)), -dx * s);
                state.camTarget.addScaledVector(new THREE.Vector3(-Math.sin(state.camYaw), 0, -Math.cos(state.camYaw)), dy * s);
                state.camTarget.x = THREE.MathUtils.clamp(state.camTarget.x, -42, 42); state.camTarget.z = THREE.MathUtils.clamp(state.camTarget.z, -42, 42);
            }
            updateCamera(); clearHover(); return;
        }
        if (state.isMarquee) {
            const dx = Math.abs(e.clientX - state.marqueeStart.x), dy = Math.abs(e.clientY - state.marqueeStart.y);
            if (dx > 6 || dy > 6) {
                marqueeBox.style.display = 'block';
                marqueeBox.style.left = `${Math.min(e.clientX, state.marqueeStart.x)}px`;
                marqueeBox.style.top = `${Math.min(e.clientY, state.marqueeStart.y)}px`;
                marqueeBox.style.width = `${dx}px`; marqueeBox.style.height = `${dy}px`;
            }
            clearHover(); return;
        }
        if (state.aimingBomb) { clearHover(); updateBombAim(); return; }
        if (e.pointerType === 'touch') return;
        if (!onCanvas || state.tool || state.aimingArty || state.pickingLeader || isCtxMenuOpen()) {
            clearHover();
            return;
        }
        if (state.pinned) pinCard(null);
        // Mark hover dirty so animate() ALWAYS evaluates the final resting pointer position (never stuck!)
        state.hoverDirty = true;
    });

    renderer.domElement.addEventListener('pointerleave', () => { state.pointerOnCanvas = false; clearHover(); });
    window.addEventListener('blur', () => { state.pointerOnCanvas = false; clearHover(); hideCmdTooltip(); closeCtxMenu(); for (const k of Object.keys(state.keys)) state.keys[k] = false; });
    window.addEventListener('pointercancel', (e) => { touchUp(e); state.aimDown = state.isMarquee = state.isCamDrag = false; marqueeBox.style.display = 'none'; clearHover(); });
    window.addEventListener('pointerup', (e) => {
        if (fingers.has(e.pointerId)) { touchUp(e); return; }
        if (state.isCamDrag) { state.isCamDrag = false; container.style.cursor = 'crosshair'; return; }
        if (state.paused) { state.aimDown = state.isMarquee = false; marqueeBox.style.display = 'none'; return; }
        if (state.aimDown) { state.aimDown = false; state.mouseScreen.x = e.clientX; state.mouseScreen.y = e.clientY; throwAtAim(); return; }
        if (state.isMarquee) {
            state.isMarquee = false; marqueeBox.style.display = 'none';
            const dx = Math.abs(e.clientX - state.marqueeStart.x), dy = Math.abs(e.clientY - state.marqueeStart.y);
            if (dx > 8 || dy > 8) {
                state.pickedMortar = null;
                const minX = Math.min(e.clientX, state.marqueeStart.x), maxX = Math.max(e.clientX, state.marqueeStart.x);
                const minY = Math.min(e.clientY, state.marqueeStart.y), maxY = Math.max(e.clientY, state.marqueeStart.y);
                const inBox = (u) => { const p = u.root.position.clone().project(camera), sx = (p.x * 0.5 + 0.5) * window.innerWidth, sy = (-p.y * 0.5 + 0.5) * window.innerHeight; return sx >= minX && sx <= maxX && sy >= minY && sy <= maxY; };
                const caught = units.filter((u) => u.team === 'friendly' && u.alive && inBox(u));
                const caughtCav = caught.some((o) => o.type === 'cavalry');
                select(units.filter((u) => caught.includes(u) || (u.squad && caught.some((o) => o.squad === u.squad)) || (caughtCav && u.type === 'cavalry')), e.ctrlKey || e.metaKey);
            } else {
                // Friendly left-click still selects friendly squad/cavalry/tank; enemy left-click with units/mortar selected issues Smart Default Attack!
                const u = unitNear(e.clientX, e.clientY, 12, (o) => o.team === 'friendly' && o.type !== 'mortar');
                if (u) {
                    state.pickedMortar = null;
                    if (u.squad) selectSquads([u.squad], e.ctrlKey || e.metaKey);
                    else if (u.type === 'cavalry') select(cavalryUnits, e.ctrlKey || e.metaKey);
                    else select([u], e.ctrlKey || e.metaKey);
                } else if (state.phase !== 'prep' && (state.selectedUnits.size > 0 || (state.pickedMortar && state.pickedMortar.ready))) {
                    const enemyTarget = pickEnemyTarget(e.clientX, e.clientY, 12);
                    if (enemyTarget) {
                        if (state.pickedMortar && state.pickedMortar.ready) {
                            const pt = targetCoords(enemyTarget);
                            if (pt) orderMortar(state.pickedMortar, pt.x, pt.z);
                        }
                        if (state.selectedUnits.size > 0) smartAttackTarget(enemyTarget);
                    } else {
                        state.pickedMortar = null;
                        select([]);
                    }
                } else {
                    state.pickedMortar = null;
                    select([]);
                }
            }
        }
    });

    renderer.domElement.addEventListener('wheel', (e) => {
        if (state.paused) return;
        e.preventDefault(); state.camZoom = THREE.MathUtils.clamp(state.camZoom + e.deltaY * 0.0008, ZOOM_NEAR, ZOOM_FAR); updateCamera();
        state.hoverDirty = true;
    }, { passive: false });

    // --- Keyboard Controls (Pause: Esc / Pause; never conflicts with [P] or [Space]) ---
    window.addEventListener('keydown', (e) => {
        sfx.init();
        if (e.code === 'Pause' || e.key === 'Pause') {
            e.preventDefault();
            togglePause();
            return;
        }
        if (e.code === 'Escape') {
            e.preventDefault();
            if (state.paused) { setPaused(false); return; }
            if (isCtxMenuOpen()) { closeCtxMenu(); return; }
            if (state.aimingBomb || state.tool || state.aimingArty || state.pickingLeader || state.pickedMortar) {
                setBombAim(false); setTool(null); state.aimingArty = false; state.pickingLeader = false; state.pickedMortar = null; refreshAimBanner();
                return;
            }
            togglePause();
            return;
        }
        if (state.paused) return;

        state.keys[e.code] = true;
        if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
        const squadKey = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
        if (squadKey >= 0 && squads[squadKey]) {
            state.pickedMortar = null;
            selectSquads([squads[squadKey]], e.shiftKey || e.ctrlKey);
            handleDoubleTap(e.code, () => lookAtSquad(squads[squadKey]));
        }
        if (e.code === 'Digit5') {
            state.pickedMortar = null;
            select(cavalryUnits, e.shiftKey || e.ctrlKey);
            handleDoubleTap('Digit5', lookAtCavalry);
        }
        if (e.code === 'Digit6') {
            state.pickedMortar = null;
            selectByFilter('tank');
            handleDoubleTap('Digit6', lookAtTank);
        }
        if (e.code === 'Digit7') { state.pickedMortar = null; selectByFilter('all'); }
        if (e.ctrlKey || e.metaKey) return;
        if (e.code === 'KeyP') appointLeader();
        if (e.code === 'KeyB') triggerBayonetCharge();
        if (e.code === 'KeyC') orderCover();
        if (e.code === 'KeyR') orderRetreat();
        if (e.code === 'KeyG') setBombAim(!state.aimingBomb);
        if (e.code === 'KeyF' && state.phase !== 'prep') openBuilding(!state.building);
        const buildKey = ['KeyN', 'KeyZ', 'KeyX', 'KeyV', 'KeyH'].indexOf(e.code);
        if (buildKey >= 0 && state.building) { const kind = Object.keys(WORKS)[buildKey]; if (kind) setTool(state.tool === kind ? null : kind); }
        if (e.code === 'Space') { e.preventDefault(); triggerGeneralAssault(); }
    });
    window.addEventListener('keyup', (e) => { state.keys[e.code] = false; });

    // --- Squad, Cavalry & Tank Card Click + Double-Click Focus ---
    const cavBtn = document.getElementById('squad-cavalry');
    if (cavBtn) {
        cavBtn.addEventListener('click', (e) => { if (!state.paused) select(cavalryUnits, e.shiftKey || e.ctrlKey || e.metaKey); });
        cavBtn.addEventListener('dblclick', () => { if (!state.paused) { select(cavalryUnits); lookAtCavalry(); } });
    }
    const tankBtn = document.getElementById('squad-tank');
    tankBtn.addEventListener('click', () => { if (!state.paused) selectByFilter('tank'); });
    tankBtn.addEventListener('dblclick', () => { if (!state.paused) { selectByFilter('tank'); lookAtTank(); } });
    for (const { no } of SQUADS) {
        const card = document.getElementById(`squad-${no}`);
        card.addEventListener('click', (e) => { if (!state.paused && squads[no - 1]) selectSquads([squads[no - 1]], e.shiftKey || e.ctrlKey || e.metaKey); });
        card.addEventListener('dblclick', () => { if (!state.paused && squads[no - 1]) { selectSquads([squads[no - 1]]); lookAtSquad(squads[no - 1]); } });
    }

    // --- Command & Build Deck Buttons ---
    document.getElementById('btn-sel-all').addEventListener('click', () => { if (!state.paused) selectByFilter('all'); });
    document.getElementById('btn-charge').addEventListener('click', () => { if (!state.paused) triggerGeneralAssault(); });
    btnBayonet.addEventListener('click', () => { if (!state.paused) triggerBayonetCharge(); });
    document.getElementById('btn-cover').addEventListener('click', () => { if (!state.paused) orderCover(); });
    document.getElementById('btn-retreat').addEventListener('click', () => { if (!state.paused) orderRetreat(); });
    btnBomb.addEventListener('click', () => { if (!state.paused) setBombAim(!state.aimingBomb); });
    btnPromote.addEventListener('click', () => { if (!state.paused) appointLeader(); });
    document.getElementById('btn-restart').addEventListener('click', () => { setPaused(false); spawnSkirmish(); });
    for (const kind of Object.keys(WORKS)) document.getElementById(`build-${kind}`).addEventListener('click', () => { if (!state.paused) setTool(state.tool === kind ? null : kind); });
    document.getElementById('btn-undo').addEventListener('click', () => { if (!state.paused) undoWork(); });
    document.getElementById('btn-ready-made').addEventListener('click', () => { if (!state.paused) readyMade(); });
    document.getElementById('btn-dig').addEventListener('click', () => { if (!state.paused) openBuilding(true); });
    document.getElementById('btn-orders').addEventListener('click', () => { if (!state.paused && state.phase !== 'prep') openBuilding(false); });
    document.getElementById('btn-arty').addEventListener('click', () => {
        if (state.paused) return;
        if (state.phase === 'prep') { showToast('Topçu, savaş başlayınca çağrılır.', 2000); return; }
        if (state.artyLeft <= 0) { showToast('Bu savaşta topçu hakkı bitti.', 2000); return; }
        state.aimingArty = !state.aimingArty; refreshAimBanner();
        if (state.aimingArty) showToast('Topçunun vuracağı yere tıkla ya da dokun.', 2400);
    });

    // --- Pause Menu Buttons & Top Utility Buttons ---
    if (btnPause) btnPause.addEventListener('click', togglePause);
    const btnResume = document.getElementById('btn-resume');
    if (btnResume) btnResume.addEventListener('click', () => setPaused(false));
    const btnPauseRestart = document.getElementById('btn-pause-restart');
    if (btnPauseRestart) btnPauseRestart.addEventListener('click', () => { setPaused(false); state.pending = null; spawnSkirmish(); });

    document.getElementById('btn-audio').addEventListener('click', (e) => {
        sfx.init(); sfx.muted = !sfx.muted;
        e.target.textContent = `Ses: ${sfx.muted ? 'KAPALI' : 'AÇIK'}`;
        e.target.className = `btn-mil rounded-lg px-2.5 py-2 text-[11px] font-mono-tech ${sfx.muted ? 'text-slate-400' : 'text-emerald-300'}`;
    });
    document.getElementById('btn-weather').addEventListener('click', (e) => {
        state.weatherEnabled = !state.weatherEnabled; snowPoints.visible = state.weatherEnabled;
        scene.fog = state.weatherEnabled ? fogObj : null; e.target.textContent = `Kar: ${state.weatherEnabled ? 'AÇIK' : 'KAPALI'}`;
    });
    document.getElementById('btn-reset-cam').addEventListener('click', () => resetCamera());

    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => b.blur()));
    document.body.classList.toggle('dev', devMode);
    if (!devMode) { const load = document.querySelector('label[for="glb-input"]'); if (load) load.style.display = 'none'; }
    glbInput.addEventListener('change', (e) => { if (e.target.files?.[0]) { loadCustomGLB(e.target.files[0]); e.target.value = ''; } });
    window.addEventListener('dragover', (e) => { e.preventDefault(); dropOverlay.classList.add('active'); });
    window.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) dropOverlay.classList.remove('active'); });
    window.addEventListener('drop', (e) => {
        e.preventDefault(); dropOverlay.classList.remove('active');
        const f = e.dataTransfer?.files?.[0];
        if (f && (f.name.toLowerCase().endsWith('.glb') || f.name.toLowerCase().endsWith('.gltf'))) loadCustomGLB(f);
    });
}
