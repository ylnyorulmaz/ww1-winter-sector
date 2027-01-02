import './core/state.js';
import './audio/sfx.js';
import './world/world.js';
import './render/render.js';
import './units/soldier.js';
import './units/vehicles.js';
import './units/cavalry.js';
import './ui/hud.js';
import './sim/battle.js';
import './ui/input.js';
import { ctx, attach, cavalryUnits, ownGun, squads } from './core/state.js';
import * as THREE from 'three';
import { SHELL, fieldGun, heavyGun, mortars, state, tankUnit, units } from './core/state.js';
import { SNOW_COUNT, albatros, artilleryLight, balloonAnchor, balloonGroup, bigFlakes, biplane, camera, flickerLights, fogObj, fxLightScale, glowStatic, mist, moonLight, prop, renderer, scene, searchlightPivot, smoke, snowBig, snowGeo, tetherEnd, tetherLine, updateCamera, updateFlashLights, windTime, chimneySources, glow, snowPos, snowSpd, windowGlowMat } from './world/world.js';
import { barField, barkProj, camRight, drawBar, drawFrame, ringField, shellPool, spawnExplosion, spawnSmoke, syncFxSize, updateFires, updateFlare, updateGrenades, updateMortarBombs, updateShockRings, updateTracers, barks, camBack, shells, tonePass } from './render/render.js';
import { bayonetLabel, btnBayonet, drawMinimap, hudTankHpBar, hudTankHpTxt, isCtxMenuOpen, updateDossierTooltip, updateMoraleHUD, updateSquadCards, updateUnitBadges, wpRing } from './ui/hud.js';
import { checkRout, crowds } from './units/soldier.js';
import { drawFieldGunBar, hurtFieldGun, manMortar, tickBombs, updateAlbatrosAI, updateArty, updateFieldGun, updateGhost, updatePhase, updateRescue, updateSquads, beginTurn, ghost, houseHeldBy, orderDefend, orderRetreat, readyMade, spawnSkirmish, startAssault, startCounter, triggerGeneralAssault } from './sim/battle.js';
import { sfx } from './audio/sfx.js';
import { bindInput, unitNear } from './ui/input.js';
import { atmosphereDrift, atmosphereFall, atmosphereFog, atmosphereSnow, atmosphereWind, setAtmosphere, updateAtmosphere } from './world/atmosphere.js';

export const clock = new THREE.Clock();
// On a slow graphics card draw fewer pixels instead of fewer frames: below ~38 fps for two seconds the resolution goes down a step
export const pace = { time: 0, frames: 0, ratio: renderer.getPixelRatio(), snow: SNOW_COUNT, shadows: true };
export function keepSmooth(frame) {
    if (frame > 0.25) { pace.time = pace.frames = 0; return; } // the tab was in the background
    pace.time += frame; pace.frames++;
    if (pace.time < 0.6) return;
    const avg = pace.time / pace.frames; pace.time = pace.frames = 0;
    if (avg < 0.02) return;
    if (pace.ratio > 1) { pace.ratio = Math.max(1, pace.ratio - 0.25); renderer.setPixelRatio(pace.ratio); if (state.fx !== 'off') syncFxSize(); return; }
    if (pace.snow > 700) { pace.snow = Math.max(700, pace.snow - 350); const big = Math.min(snowBig, Math.floor(pace.snow * 0.16)); bigFlakes.setDrawRange(0, big); snowGeo.setDrawRange(big, pace.snow - big); return; }
    if (pace.shadows) { pace.shadows = false; renderer.shadowMap.enabled = false; moonLight.castShadow = false; }
}
export let simHold = false;
export const perfClock = { sim: 0, hud: 0, draw: 0 };
export let frameDt = 0.016, simAcc = 0, shadowTick = 0;
export const SIM_STEP = 1 / 30;
export function stepBattle(dt) {
    state.time += dt;
    if (state.bayonetCooldown > 0) state.bayonetCooldown = Math.max(0, state.bayonetCooldown - dt);
    if (state.cavalryChargeCooldown > 0) state.cavalryChargeCooldown = Math.max(0, state.cavalryChargeCooldown - dt);
    tickBombs(dt);
    heavyGun.update(dt); if (ownGun) ownGun.update(dt); for (const m of mortars) { if (m.ready && (!m.man('mortarGunner') || !m.man('mortarLoader'))) manMortar(m); m.update(dt); } state.houseGap -= dt;
    updateSquads(dt); updatePhase(dt); updateRescue(dt); updateFieldGun(dt); updateArty(dt);
    updateAlbatrosAI(dt);
    for (const u of units) u.update(dt);
    state.grenadeGap -= dt; updateGrenades(dt); updateMortarBombs(dt); checkRout(dt);
    for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i]; s.t += dt / s.duration;
        if (s.antiTank && !s.whistled && s.t >= 0.35 && s.t < 1) { s.whistled = true; sfx.playShellWhistle(s.target, Math.max(0.28, (1 - s.t) * s.duration), 1); }
        if (s.t >= 1) { scene.remove(s.mesh); shellPool.push(s.mesh); spawnExplosion(s.target, s.attacker, SHELL.radius, SHELL.damage); shells.splice(i, 1); }
        else { s.mesh.position.lerpVectors(s.start, s.target, s.t); s.mesh.position.y += Math.sin(s.t * Math.PI) * 1.4; }
        if (s.t >= 1 && s.antiTank && tankUnit && tankUnit.alive && tankUnit.root.position.distanceTo(s.target) < 5.5) tankUnit.takeDamage(480, null);
        if (s.t >= 1 && fieldGun && fieldGun.alive && fieldGun.root.position.distanceTo(s.target) < 4.2) hurtFieldGun(46);
    }
}
const tankAudioInfo = { x: 0, y: 0, z: 0, speed: 0, alive: false };
export function animate() {
    requestAnimationFrame(animate);
    const frame = clock.getDelta(); frameDt = frame;

    // Full Pause Freeze: stops simulation, Albatros, falling bombs/fléchettes, timers, snow, and audio cleanly
    if (state.paused) {
        drawMinimap();
        updateUnitBadges();
        drawFrame();
        return;
    }

    keepSmooth(frame);
    if (simHold) { drawMinimap(); updateUnitBadges(); drawFrame(); return; }
    simAcc += Math.min(frame, 0.5);
    let steps = 0;
    const simT = performance.now();
    while (simAcc >= SIM_STEP && steps < 8) { stepBattle(SIM_STEP); simAcc -= SIM_STEP; steps++; }
    if (steps === 8) simAcc = 0;
    perfClock.sim = performance.now() - simT;
    const hudT = performance.now();
    const dt = Math.min(frame, 0.25);

    const bayonetText = state.bayonetCooldown > 0 ? `SÜNGÜ ${Math.ceil(state.bayonetCooldown)}s` : 'SÜNGÜ';
    if (bayonetLabel.textContent !== bayonetText) bayonetLabel.textContent = bayonetText;
    if (btnBayonet) {
        const hasInf = Array.from(state.selectedUnits).some((u) => u.type === 'infantry' && u.alive);
        btnBayonet.disabled = !hasInf || state.bayonetCooldown > 0 || state.phase === 'prep';
    }
    fogObj.density = atmosphereFog() / Math.max(1, state.camZoom); // from higher up the haze would hide the men

    // Camera Pan/Rotate + Smooth Double-Click/Double-Tap Unit Focus
    const panSpd = 26 * state.camZoom * dt;
    camRight.set(Math.cos(state.camYaw), 0, -Math.sin(state.camYaw));
    camBack.set(-Math.sin(state.camYaw), 0, -Math.cos(state.camYaw));
    const right = camRight, fwd = camBack;
    let camMoved = false;
    if (state.keys['KeyW'] || state.keys['ArrowUp']) { state.camTarget.addScaledVector(fwd, panSpd); camMoved = true; }
    if (state.keys['KeyS'] || state.keys['ArrowDown']) { state.camTarget.addScaledVector(fwd, -panSpd); camMoved = true; }
    if (state.keys['KeyD'] || state.keys['ArrowRight']) { state.camTarget.addScaledVector(right, panSpd); camMoved = true; }
    if (state.keys['KeyA'] || state.keys['ArrowLeft']) { state.camTarget.addScaledVector(right, -panSpd); camMoved = true; }
    if (state.keys['KeyQ']) { state.camYaw -= 1.35 * dt; camMoved = true; }
    if (state.keys['KeyE']) { state.camYaw += 1.35 * dt; camMoved = true; }
    if (camMoved) state.camFocusGoal = null;
    else if (state.camFocusGoal) {
        const k = 1 - Math.exp(-dt * 9);
        state.camTarget.x += (state.camFocusGoal.x - state.camTarget.x) * k;
        state.camTarget.z += (state.camFocusGoal.z - state.camTarget.z) * k;
        if (Math.hypot(state.camFocusGoal.x - state.camTarget.x, state.camFocusGoal.z - state.camTarget.z) < 0.15) {
            state.camTarget.x = state.camFocusGoal.x;
            state.camTarget.z = state.camFocusGoal.z;
            state.camFocusGoal = null;
        }
        camMoved = true;
    }
    if (camMoved) {
        state.camTarget.x = THREE.MathUtils.clamp(state.camTarget.x, -42, 42);
        state.camTarget.z = THREE.MathUtils.clamp(state.camTarget.z, -42, 42);
        updateCamera();
    }

    camera.updateMatrixWorld(); camRight.setFromMatrixColumn(camera.matrixWorld, 0); camBack.setFromMatrixColumn(camera.matrixWorld, 2);
    sfx.listen(camera.position, state.camTarget, camRight);
    barField.begin(); ringField.begin();
    for (const u of units) { if ((u.type === 'infantry' || u.type === 'sniper' || u.type === 'cavalry') && (u.alive || u.surrendered)) u.updateBars(); if (u.drawBody) u.drawBody(); }
    crowds.friendly.flush(); crowds.enemy.flush();
    drawFieldGunBar(); for (const m of mortars) if (m.ready && m.root.visible) drawBar(m.root.position, 1.7, 1, m.hp / m.maxHp, 0x6ee7b7); barField.end(); ringField.end();
    state.moraleHudTimer -= dt; if (state.moraleHudTimer <= 0) { state.moraleHudTimer = 0.3; updateMoraleHUD(); updateSquadCards(); }

    updateTracers(dt); updateShockRings(dt);
    updateFires(dt); updateFlare(dt); updateFlashLights(dt);
    for (const field of [smoke, glow, glowStatic, mist]) field.update(dt);
    for (const m of mist.items) if (m.x > 58) { m.x = -58; m.z = (Math.random() - 0.5) * 104; }
    windTime.value = state.time; updateAtmosphere(dt);
    if (state.shake > 0) { // blasts shake the picture, less so from far away
        state.shake = Math.max(0, state.shake - dt * 1.9); updateCamera(); const a = state.shake * state.shake * 0.55;
        camera.position.x += Math.sin(state.time * 61) * a; camera.position.y += Math.sin(state.time * 73 + 1) * a;
    }
    // Floating Barks
    for (let i = barks.length - 1; i >= 0; i--) {
        const b = barks[i]; b.life += dt;
        if (b.life >= b.maxLife) { b.el.remove(); barks.splice(i, 1); }
        else {
            b.pos.y += dt * 0.45; barkProj.copy(b.pos).project(camera); const proj = barkProj;
            b.x = (proj.x * 0.5 + 0.5) * window.innerWidth; b.y = (-proj.y * 0.5 + 0.5) * window.innerHeight; b.w ??= b.el.offsetWidth;
            for (let n = 0; n < 4; n++) { const hit = barks.slice(i + 1).find(o => Math.abs(o.x - b.x) < (o.w + b.w) / 2 + 4 && Math.abs(o.y - b.y) < 22); if (!hit) break; b.y = hit.y - 23; } // stack lines that would cover each other
            b.el.style.transform = `translate(${b.x}px, ${b.y}px) translate(-50%, -100%)`;
            if (b.life > b.maxLife * 0.7) b.el.style.opacity = '0';
        }
    }

    // Chimney smoke & Living Background
    state.chimneyTimer += dt;
    if (state.chimneyTimer >= 1.1) { state.chimneyTimer = 0; const src = chimneySources[Math.floor(Math.random() * chimneySources.length)]; if (src) spawnSmoke(src, 0x6b7788, 0.28, 2.2, 1.3); }
    if (searchlightPivot) searchlightPivot.rotation.y = Math.sin(state.time * 0.42) * 0.85;

    state.artilleryTimer -= dt;
    if (state.artilleryTimer <= 0) { state.artilleryTimer = 6 + Math.random() * 7; state.artilleryFlash = 1.6; sfx.playDistantArtillery(); }
    if (state.artilleryFlash > 0) { state.artilleryFlash = Math.max(0, state.artilleryFlash - dt * 4); artilleryLight.intensity = state.artilleryFlash * fxLightScale; }

    balloonGroup.position.x = balloonAnchor.x + Math.sin(state.time * 0.6) * 1.3;
    balloonGroup.position.y = balloonAnchor.y + 21 + Math.cos(state.time * 0.9) * 0.6;
    tetherEnd.set(balloonGroup.position.x, balloonGroup.position.y - 4, balloonGroup.position.z);
    tetherLine.geometry.setFromPoints([balloonAnchor, tetherEnd]);

    // Albatros D.I propeller + spatialized engine/dive audio (flight AI runs in stepBattle so Pause freezes it)
    const airDive = state.air ? state.air.dive : 0;
    if (albatros) albatros.update(dt, 1 + airDive * 0.45); else prop.rotation.z += (30 + airDive * 18) * dt;
    const planeDist = Math.max(1, biplane.position.distanceTo(state.camTarget));
    const dxPlane = state.air ? state.air.dirX : 0.96, dzPlane = state.air ? state.air.dirZ : 0.28;
    const planeClosing = (dxPlane * (state.camTarget.x - biplane.position.x) + dzPlane * (state.camTarget.z - biplane.position.z)) / planeDist;
    if (tankUnit) {
        tankAudioInfo.x = tankUnit.root.position.x;
        tankAudioInfo.y = tankUnit.root.position.y + 1;
        tankAudioInfo.z = tankUnit.root.position.z;
        tankAudioInfo.speed = tankUnit.speed;
        tankAudioInfo.alive = tankUnit.alive;
    }
    sfx.updateContinuous(tankUnit ? tankAudioInfo : null, biplane.position, planeClosing, airDive);

    for (const fl of flickerLights) fl.light.intensity = fl.base * (1 + Math.sin(state.time * 7.5 + fl.phase) * 0.07 + Math.sin(state.time * 17.3 + fl.phase * 3) * 0.05);
    if (wpRing.visible) wpRing.scale.setScalar(0.85 + Math.sin(state.time * 7) * 0.15);

    if (state.weatherEnabled) {
        const arr = snowPos, gust = atmosphereWind(state.time), drift = atmosphereDrift(), fall = atmosphereFall(), n = Math.min(pace.snow, atmosphereSnow()), big = Math.min(snowBig, Math.floor(n * 0.16));
        bigFlakes.setDrawRange(0, big); snowGeo.setDrawRange(big, Math.max(0, n - big));
        for (let i = 0; i < n; i++) {
            const k = i * 3; arr[k] += gust * (0.7 + (i % 7) * 0.1) * dt; arr[k + 1] -= snowSpd[i] * fall * dt; arr[k + 2] += drift * dt;
            if (arr[k + 1] < 0) { arr[k + 1] = 33; arr[k] = state.camTarget.x + (Math.random() - 0.5) * 100; arr[k + 2] = state.camTarget.z + (Math.random() - 0.5) * 100; }
        }
        snowGeo.attributes.position.needsUpdate = true;
    }

    if (tankUnit) {
        const pct = Math.max(0, Math.round((tankUnit.hp / tankUnit.maxHp) * 100)), label = tankUnit.alive ? `${pct}%` : 'Devre dışı';
        if (hudTankHpTxt.textContent !== label) { hudTankHpBar.style.width = `${pct}%`; hudTankHpTxt.textContent = label; }
    }
    if (state.tool) updateGhost(state.pointerOnCanvas !== false);

    // Bulletproof hover evaluation: clears immediately when cursor leaves a soldier onto snow or HUD
    if (!state.pinned) {
        if (!state.pointerOnCanvas || state.tool || state.aimingBomb || state.aimingArty || state.pickingLeader || state.isCamDrag || state.isMarquee || isCtxMenuOpen()) {
            if (state.hoveredUnit) { state.hoveredUnit = null; updateDossierTooltip(); }
        } else if (state.hoverDirty || state.hoveredUnit) {
            state.hoverDirty = false;
            const next = unitNear(state.mouseScreen.x, state.mouseScreen.y, 10);
            if (next !== state.hoveredUnit || next) { state.hoveredUnit = next; updateDossierTooltip(); }
        }
    } else if (state.hoveredUnit) {
        updateDossierTooltip();
    }

    drawMinimap();
    updateUnitBadges();
    if ((shadowTick++ & 1) === 0) renderer.shadowMap.needsUpdate = true;
    perfClock.hud = performance.now() - hudT;

    const drawT = performance.now();
    drawFrame();
    perfClock.draw = performance.now() - drawT;
}

attach({
    state, units, squads, scene, camera, renderer,
    tank: () => tankUnit, heavyGun: () => heavyGun, ownGun: () => ownGun, fieldGun: () => fieldGun
});
window.oyun = {
    state: ctx.state,
    get units() { return ctx.units; },
    get squads() { return ctx.squads; },
    get cavalry() { return cavalryUnits; },
    get mortars() { return mortars; },
    setAtmosphere,
    spawnSkirmish, startAssault, beginTurn, startCounter, houseHeldBy, readyMade, orderDefend, orderRetreat, triggerGeneralAssault,
    step(sec) {
        simHold = true;
        for (let t = 0; t < sec; t += 0.05) {
            if (state.phaseDeadline > 0) state.phaseDeadline -= 50;
            if (state.waveDeadline > 0) state.waveDeadline -= 50;
            stepBattle(0.05);
        }
        simHold = false;
    },
    fxInfo() { return { mode: state.fx, window: windowGlowMat.emissiveIntensity, windowTone: windowGlowMat.toneMapped, boost: glow.material.uniforms.boost.value, toneMapping: renderer.toneMapping, exposureSet: Object.prototype.hasOwnProperty.call(tonePass, 'exposure') }; },
    perf() { const p = ghost.visible ? ghost.position.clone().project(camera) : null; return { ...perfClock, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ghost: p ? { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight } : null }; }
};
bindInput();
window.onload = () => { spawnSkirmish(); animate(); };
