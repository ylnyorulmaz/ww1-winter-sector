import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HALF_MAP, SQUADS, ZOOM_NEAR, fieldGun, mortars, squads, state, tankUnit, units, viewStart, ZOOM_FAR, onTouch, ownGun, unitHitboxes } from '../core/state.js';
import { HOUSE, camera, fogObj, getTerrainHeight, renderer, scene, snowPoints, updateCamera } from '../world/world.js';
import { WORKS, appointAt, appointLeader, callArtyAt, issueGroupOrder, issueHouseOrder, manGun, openBuilding, orderCover, orderMortar, orderRetreat, placeAt, readyMade, setBombAim, setTool, spawnSkirmish, startAssault, startCounter, throwAtAim, triggerBayonetCharge, triggerGeneralAssault, undoWork, updateBombAim } from '../sim/battle.js';
import { btnBayonet, btnBomb, btnPromote, container, dossierTooltip, dropOverlay, glbInput, isPicked, marqueeBox, refreshAimBanner, select, selectByFilter, selectSquads, showToast, updateDossierTooltip } from './hud.js';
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

// The soldier or tank under the pointer, or failing that the closest one within a few pixels: from above a man is only a dozen pixels wide
export const onScreen = new THREE.Vector3();
export function unitNear(x, y, reach, fits = () => true) {
    const hits = raycastAt(x, y).unitHits.map((h) => h.object.userData.unit).filter((u) => u && u.alive && fits(u)), man = hits.find((u) => u.type === 'infantry'); if (man) return man;
    let best = null, bestD = reach;
    for (const u of units) {
        if (!u.alive || !fits(u) || !u.root.visible || u.type === 'tank') continue;
        onScreen.copy(u.root.position); onScreen.y += 0.9; onScreen.project(camera); const d = Math.hypot((onScreen.x * 0.5 + 0.5) * window.innerWidth - x, (-onScreen.y * 0.5 + 0.5) * window.innerHeight - y);
        if (d < bestD) { best = u; bestD = d; }
    }
    if (best) return best;
    for (const m of mortars) {
        if (!m.ready || !m.alive || !m.root.visible || !fits(m)) continue;
        onScreen.copy(m.root.position); onScreen.y += 0.8; onScreen.project(camera); const d = Math.hypot((onScreen.x * 0.5 + 0.5) * window.innerWidth - x, (-onScreen.y * 0.5 + 0.5) * window.innerHeight - y);
        if (d < bestD) { best = m; bestD = d; }
    }
    return best || hits[0] || null; // men walking beside the tank come before the tank
}


// What a click or a tap on the map tells the picked squads to do
export function orderAt(x, y) {
    const foe = unitNear(x, y, onTouch() ? 20 : 8, (u) => u.team === 'enemy' && !u.surrendered), { groundHits } = raycastAt(x, y);
    const gunHit = fieldGun && fieldGun.alive && groundHits[0] && Math.hypot(groundHits[0].point.x - fieldGun.root.position.x, groundHits[0].point.z - fieldGun.root.position.z) < 2.6;
    if (state.pickedMortar && state.pickedMortar.ready && groundHits[0] && state.phase !== 'prep') { orderMortar(state.pickedMortar, groundHits[0].point.x, groundHits[0].point.z); return; }
    if (gunHit && state.phase !== 'prep') issueGroupOrder(fieldGun.root.position, fieldGun);
    else if (foe && state.phase !== 'prep') issueGroupOrder(foe.root.position, foe);
    else if (state.phase !== 'prep' && raycaster.intersectObject(HOUSE.box, false).length) issueHouseOrder();
    else if (groundHits.length && ownGun && ownGun.ready && Math.hypot(groundHits[0].point.x - ownGun.at.x, groundHits[0].point.z - ownGun.at.z) < 2.4 && !(ownGun.man('gunner') && ownGun.man('loader'))) manGun(squads.find(isPicked));
    else if (groundHits.length) issueGroupOrder(groundHits[0].point, null);
}

// ---- Fingers: a tap picks or orders, a held finger opens a soldier's card, one finger drags the map, two fingers zoom and turn it -----
export const fingers = new Map(), HOLD = 420; let tap = null, pinch = null;
export const pinchNow = () => { const [a, b] = [...fingers.values()]; return { far: Math.hypot(a.x - b.x, a.y - b.y) || 1, turn: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
export function dragMap(dx, dy) { // the ground stays under the finger
    const s = 2 * 76 * state.camZoom * 1.1 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / window.innerHeight, sin = Math.sin(state.camYaw), cos = Math.cos(state.camYaw), up = s * 1.5;
    state.camTarget.x = THREE.MathUtils.clamp(state.camTarget.x - cos * dx * s - sin * dy * up, -42, 42); state.camTarget.z = THREE.MathUtils.clamp(state.camTarget.z + sin * dx * s - cos * dy * up, -42, 42);
}
export function pinCard(u) { state.pinned = !!u; state.hoveredUnit = u; dossierTooltip.classList.toggle('pinned', !!u); updateDossierTooltip(); }
export function touchDown(e) {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) {
        const own = tap = { x: e.clientX, y: e.clientY, moved: false, held: false };
        setTimeout(() => { if (tap !== own || own.moved) return; const u = unitNear(own.x, own.y, 30); if (u) { own.held = true; pinCard(u); } }, HOLD);
    } else { tap = null; pinch = fingers.size === 2 ? pinchNow() : null; }
}
export function touchMove(e) {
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
    const t = tap; if (!fingers.size) tap = null; if (!t || t.moved || t.held || e.type === 'pointercancel') return;
    if (state.pickingLeader) { appointAt(t.x, t.y); return; }
    if (state.aimingArty) { callArtyAt(t.x, t.y); return; }
    if (state.tool) { placeAt(t.x, t.y); return; }
    const pit = unitNear(t.x, t.y, 22, (o) => o.type === 'mortar');
    if (pit) { state.pickedMortar = pit; showToast('Havan seçildi. Baskı için yere dokun.', 2000); return; }
    const u = unitNear(t.x, t.y, 22, (o) => o.team === 'friendly' && o.type !== 'mortar');
    if (u) {
        const only = u.squad && isPicked(u.squad) && squads.filter(isPicked).length === 1; // the second tap on a picked squad opens the card of the man under the finger
        if (only) pinCard(u); else { pinCard(null); if (u.squad) selectSquads([u.squad]); else select([u]); }
        return;
    }
    if (state.pinned) { pinCard(null); return; } // the first tap beside an open card only closes it
    if (state.selectedUnits.size) orderAt(t.x, t.y); else showToast('Önce bir mangaya dokun.', 1800);
}


export let hoverAt = 0;





export function resetCamera() {
    const v = viewStart(); state.camTarget.set(v.x, 0, v.z); state.camYaw = Math.PI * 0.22; state.camZoom = v.zoom; state.shake = 0; updateCamera();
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

export function bindInput() {
    syncCanvasBox();
    // Unlock Web Audio cleanly on the very first tap, click, or keypress anywhere (desktop & mobile Safari/Chrome)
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
    renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    renderer.domElement.addEventListener('pointerdown', (e) => {
        sfx.init();
        if (e.pointerType === 'touch' && !state.aimingBomb) { e.preventDefault(); touchDown(e); return; }
        if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
            state.isCamDrag = true; state.camDragMode = e.shiftKey ? 'orbit' : 'pan';
            state.dragStart = { x: e.clientX, y: e.clientY }; container.style.cursor = 'grabbing'; return;
        }
        if (state.aimingArty && e.button === 0) { callArtyAt(e.clientX, e.clientY); return; }
        if (state.pickingLeader && e.button === 0) { appointAt(e.clientX, e.clientY); return; }
        if (state.pickingLeader && e.button === 2) { state.pickingLeader = false; refreshAimBanner(); return; }
        if (state.aimingArty && e.button === 2) { state.aimingArty = false; refreshAimBanner(); return; }
        if (state.tool && e.button === 0) { placeAt(e.clientX, e.clientY); return; } if (state.tool && e.button === 2) { setTool(null); return; }
        if (e.button === 0 && state.aimingBomb) { state.aimDown = true; state.mouseScreen.x = e.clientX; state.mouseScreen.y = e.clientY; updateBombAim(); return; }
        if (e.button === 0) {
            const pit = unitNear(e.clientX, e.clientY, 14, (o) => o.type === 'mortar');
            if (pit) { state.pickedMortar = pit; state.isMarquee = false; showToast('Havan seçildi. Sağ tıkla baskı ateşi ver.', 2200); return; }
            state.pickedMortar = null; state.isMarquee = true; state.marqueeStart = { x: e.clientX, y: e.clientY };
        }
        else if (e.button === 2) {
            if (state.aimingBomb) { setBombAim(false); return; }
            orderAt(e.clientX, e.clientY);
        }
    });
    window.addEventListener('pointermove', (e) => {
        if (fingers.has(e.pointerId)) { touchMove(e); return; }
        state.mouseScreen.x = e.clientX; state.mouseScreen.y = e.clientY;
        if (state.isCamDrag) {
            const dx = e.clientX - state.dragStart.x, dy = e.clientY - state.dragStart.y;
            state.dragStart = { x: e.clientX, y: e.clientY };
            if (state.camDragMode === 'orbit') state.camYaw -= dx * 0.006;
            else {
                const s = 0.085 * state.camZoom;
                state.camTarget.addScaledVector(new THREE.Vector3(Math.cos(state.camYaw), 0, -Math.sin(state.camYaw)), -dx * s);
                state.camTarget.addScaledVector(new THREE.Vector3(-Math.sin(state.camYaw), 0, -Math.cos(state.camYaw)), dy * s);
                state.camTarget.x = THREE.MathUtils.clamp(state.camTarget.x, -42, 42); state.camTarget.z = THREE.MathUtils.clamp(state.camTarget.z, -42, 42);
            }
            updateCamera(); return;
        }
        if (state.isMarquee) {
            const dx = Math.abs(e.clientX - state.marqueeStart.x), dy = Math.abs(e.clientY - state.marqueeStart.y);
            if (dx > 6 || dy > 6) {
                marqueeBox.style.display = 'block';
                marqueeBox.style.left = `${Math.min(e.clientX, state.marqueeStart.x)}px`;
                marqueeBox.style.top = `${Math.min(e.clientY, state.marqueeStart.y)}px`;
                marqueeBox.style.width = `${dx}px`; marqueeBox.style.height = `${dy}px`;
            }
            return;
        }
        if (state.aimingBomb) { updateBombAim(); return; }
        if (e.pointerType === 'touch') return;
        if (state.tool) { state.pointerOnCanvas = e.target === renderer.domElement; return; }
        if (state.pinned) pinCard(null);
        if (e.target !== renderer.domElement) { state.hoveredUnit = null; updateDossierTooltip(); return; }
        const now = performance.now(); if (now - hoverAt < 40) return; hoverAt = now;
        state.hoveredUnit = unitNear(e.clientX, e.clientY, 10);
        updateDossierTooltip();
    });
    renderer.domElement.addEventListener('pointerleave', () => { if (!state.pinned) { state.hoveredUnit = null; updateDossierTooltip(); } });
    window.addEventListener('pointercancel', (e) => { touchUp(e); state.aimDown = state.isMarquee = state.isCamDrag = false; marqueeBox.style.display = 'none'; });
    window.addEventListener('pointerup', (e) => {
        if (fingers.has(e.pointerId)) { touchUp(e); return; }
        if (state.isCamDrag) { state.isCamDrag = false; container.style.cursor = 'crosshair'; return; }
        if (state.aimDown) { state.aimDown = false; state.mouseScreen.x = e.clientX; state.mouseScreen.y = e.clientY; throwAtAim(); return; }
        if (state.isMarquee) {
            state.isMarquee = false; marqueeBox.style.display = 'none';
            const dx = Math.abs(e.clientX - state.marqueeStart.x), dy = Math.abs(e.clientY - state.marqueeStart.y);
            if (dx > 8 || dy > 8) {
                const minX = Math.min(e.clientX, state.marqueeStart.x), maxX = Math.max(e.clientX, state.marqueeStart.x);
                const minY = Math.min(e.clientY, state.marqueeStart.y), maxY = Math.max(e.clientY, state.marqueeStart.y);
                const inBox = (u) => { const p = u.root.position.clone().project(camera), sx = (p.x * 0.5 + 0.5) * window.innerWidth, sy = (-p.y * 0.5 + 0.5) * window.innerHeight; return sx >= minX && sx <= maxX && sy >= minY && sy <= maxY; };
                const caught = units.filter((u) => u.team === 'friendly' && u.alive && inBox(u)); // a box picks every squad that has a man in it
                select(units.filter((u) => caught.includes(u) || u.squad && caught.some((o) => o.squad === u.squad)), e.ctrlKey || e.metaKey);
            } else {
                const u = unitNear(e.clientX, e.clientY, 12, (o) => o.team === 'friendly');
                if (!u) select([]); else if (u.squad) selectSquads([u.squad], e.ctrlKey || e.metaKey); else select([u], e.ctrlKey || e.metaKey);
            }
        }
    });
    renderer.domElement.addEventListener('wheel', (e) => {
        e.preventDefault(); state.camZoom = THREE.MathUtils.clamp(state.camZoom + e.deltaY * 0.0008, ZOOM_NEAR, ZOOM_FAR); updateCamera();
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
        sfx.init(); state.keys[e.code] = true;
        if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
        const squadKey = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code); if (squadKey >= 0 && squads[squadKey]) selectSquads([squads[squadKey]], e.shiftKey || e.ctrlKey);
        if (e.code === 'Digit4') selectByFilter('tank');
        if (e.code === 'Digit5') selectByFilter('all');
        if (e.ctrlKey || e.metaKey) return; // the browser's own shortcuts
        if (e.code === 'KeyP') appointLeader();
        if (e.code === 'KeyB') triggerBayonetCharge();
        if (e.code === 'KeyC') orderCover();
        if (e.code === 'KeyR') orderRetreat();
        if (e.code === 'KeyG') setBombAim(!state.aimingBomb);
        if (e.code === 'Escape') { setBombAim(false); setTool(null); state.aimingArty = false; state.pickingLeader = false; state.pickedMortar = null; refreshAimBanner(); }
        if (e.code === 'KeyF' && state.phase !== 'prep') openBuilding(!state.building);
        const buildKey = ['KeyN', 'KeyZ', 'KeyX', 'KeyV', 'KeyH'].indexOf(e.code); if (buildKey >= 0 && state.building) { const kind = Object.keys(WORKS)[buildKey]; if (kind) setTool(state.tool === kind ? null : kind); }
        if (e.code === 'Space') { e.preventDefault(); triggerGeneralAssault(); }
    });
    window.addEventListener('keyup', (e) => { state.keys[e.code] = false; });
    document.getElementById('squad-tank').addEventListener('click', () => selectByFilter('tank'));
    for (const { no } of SQUADS) document.getElementById(`squad-${no}`).addEventListener('click', (e) => selectSquads([squads[no - 1]], e.shiftKey || e.ctrlKey || e.metaKey));
    document.getElementById('btn-sel-all').addEventListener('click', () => selectByFilter('all'));
    document.getElementById('btn-charge').addEventListener('click', triggerGeneralAssault);
    btnBayonet.addEventListener('click', triggerBayonetCharge);
    document.getElementById('btn-cover').addEventListener('click', orderCover); document.getElementById('btn-retreat').addEventListener('click', orderRetreat);
    btnBomb.addEventListener('click', () => setBombAim(!state.aimingBomb));
    btnPromote.addEventListener('click', appointLeader);
    document.getElementById('btn-restart').addEventListener('click', spawnSkirmish);
    for (const kind of Object.keys(WORKS)) document.getElementById(`build-${kind}`).addEventListener('click', () => setTool(state.tool === kind ? null : kind));
    document.getElementById('btn-undo').addEventListener('click', undoWork); document.getElementById('btn-ready-made').addEventListener('click', readyMade);
    document.getElementById('btn-dig').addEventListener('click', () => openBuilding(true)); document.getElementById('btn-orders').addEventListener('click', () => openBuilding(false));
    document.getElementById('btn-arty').addEventListener('click', () => { if (state.phase === 'prep') { showToast('Topçu, savaş başlayınca çağrılır.', 2000); return; } if (state.artyLeft <= 0) { showToast('Bu savaşta topçu hakkı bitti.', 2000); return; } state.aimingArty = !state.aimingArty; refreshAimBanner(); if (state.aimingArty) showToast('Topçunun vuracağı yere tıkla ya da dokun.', 2400); });
    document.getElementById('btn-begin').addEventListener('click', () => startAssault());
    document.getElementById('btn-audio').addEventListener('click', (e) => {
        sfx.init(); sfx.muted = !sfx.muted;
        e.target.textContent = `Audio: ${sfx.muted ? 'OFF' : 'ON'}`;
        e.target.className = `btn-mil rounded-lg px-2.5 py-2 text-[11px] font-mono-tech ${sfx.muted ? 'text-slate-400' : 'text-emerald-300'}`;
    });
    document.getElementById('btn-weather').addEventListener('click', (e) => {
        state.weatherEnabled = !state.weatherEnabled; snowPoints.visible = state.weatherEnabled;
        scene.fog = state.weatherEnabled ? fogObj : null; e.target.textContent = `Snow: ${state.weatherEnabled ? 'ON' : 'OFF'}`;
    });
    document.getElementById('btn-reset-cam').addEventListener('click', () => resetCamera());
    document.getElementById('btn-ready').addEventListener('click', () => { if (state.phase === 'turn') { state.phaseLeft = 0; startCounter(); } });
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
