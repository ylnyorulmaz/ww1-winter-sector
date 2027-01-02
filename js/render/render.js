import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { N8AOPostPass } from 'n8ao';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, VignetteEffect, NoiseEffect, ToneMappingEffect, ToneMappingMode, BlendFunction } from 'postprocessing';
import { COVER_KIND, GroundMarks, HOUSE, artilleryLight, bloomMats, camera, fires, flashLight, flickerLights, flat, getTerrainHeight, glowStatic, inHouse, puffTexture, renderer, scene, setFxLightScale, smoke, glow } from '../world/world.js';
import { MILLS, MORTAR, heavyGun, mortars, state, tankUnit, units, ownGun } from '../core/state.js';
import { SHOUTS } from '../units/vehicles.js';
import { barksLayer } from '../ui/hud.js';
import { sfx } from '../audio/sfx.js';
import { shoutFrom } from '../units/soldier.js';
import { syncCanvasBox } from '../ui/input.js';

// =========================================================================
// 7. VISUAL FX: TRACERS, SHELLS, EXPLOSIONS, SPARKS, SMOKE, TRACKS, BARKS
// =========================================================================
export const tracers = [], shells = [], barks = [];
export const BARK_STYLES = {
    friendly: ['rgba(16, 48, 38, 0.9)', '#a7f3d0', 'rgba(52, 211, 153, 0.6)'], gold: ['rgba(120, 53, 15, 0.92)', '#fef3c7', 'rgba(251, 191, 36, 0.8)'],
    enemy: ['rgba(62, 18, 24, 0.9)', '#fecdd3', 'rgba(251, 113, 133, 0.6)'], panic: ['rgba(15, 23, 42, 0.92)', '#e2e8f0', 'rgba(148, 163, 184, 0.75)']
};
// One line per soldier at a time, and not the same line twice on the screen
export function spawnBark(worldPos, text, style = 'friendly', speaker = null, must = false) {
    if (speaker) for (let i = barks.length - 1; i >= 0; i--) if (barks[i].speaker === speaker) { barks[i].el.remove(); barks.splice(i, 1); }
    if (barks.some(b => b.text === text)) return;
    if (barks.length >= 4) { const old = barks.findIndex(b => !b.must); const drop = old >= 0 ? old : 0; barks[drop].el.style.opacity = '0'; barks[drop].el.remove(); barks.splice(drop, 1); }
    const el = document.createElement('div'), [back, color, border] = BARK_STYLES[style] || BARK_STYLES.friendly;
    el.className = 'bark-tag'; el.textContent = text;
    el.style.background = back; el.style.color = color; el.style.border = `1px solid ${border}`;
    if (speaker && speaker.team === 'enemy' && style !== 'enemy') el.style.borderLeft = '4px solid rgba(251, 113, 133, 0.9)';
    barksLayer.appendChild(el);
    barks.push({ el, text, speaker, must, pos: worldPos.clone().add(new THREE.Vector3(0, 2.5, 0)), life: 0, maxLife: 1.7 + text.length * 0.035 });
}

export const C = (hex) => new THREE.Color(hex), DUST = C(0x8fa3bd), DIRT = C(0x1d1712), POWDER = C(0x8593a6), SOOT = C(0x2d2f35), BREATH = C(0xa9bbd2), FLAME = [C(0xffa63d), C(0xff6a14), C(0xff3c05)], SPARK = C(0xffd27a), FLASH = C(0xffdf9e);
export const smokeTints = new Map(), smokeTint = (hex) => { if (!smokeTints.has(hex)) smokeTints.set(hex, C(hex).multiplyScalar(0.55)); return smokeTints.get(hex); };
export const around = (r) => (Math.random() - 0.5) * 2 * r;

export function spawnSmoke(pos, color = 0x4b5563, opacity = 0.45, maxLife = 1.6, scaleSpeed = 2.4) {
    const grow = Math.min(1.15, scaleSpeed * 0.45), life = Math.min(2.6, maxLife * 1.05);
    smoke.add(pos.x, pos.y, pos.z, { vx: 0.55 + around(0.35), vy: 0.45 + Math.random() * 0.35, vz: 0.18 + around(0.28), size: 0.42, grow, life, alpha: Math.min(0.42, opacity * 0.85), color: smokeTint(color), spin: around(0.5), drag: 0.22 });
}

export function spawnRicochetSparks(pos) {
    sfx.playRicochet(pos); sfx.playArmourHit(pos);
    for (let i = 0; i < 7; i++) glow.add(pos.x, pos.y, pos.z, { vx: around(4.5), vy: 2 + Math.random() * 5, vz: around(4.5), gravity: -16, size: 0.22, grow: -0.1, life: 0.25 + Math.random() * 0.2, color: SPARK, ground: true });
}

export const GLINT = C(0xe7f3ff);
export function spawnScopeGlint(pos) {
    glow.add(pos.x, pos.y, pos.z, { size: 0.42, grow: 0.15, life: 0.16, fadeIn: 0.01, color: GLINT });
}
export function spawnMuzzleFlash(pos, big = 1) {
    glow.add(pos.x, pos.y, pos.z, { size: 1.0 * big, grow: 0.5 * big, life: 0.07, fadeIn: 0.01, color: FLASH });
    smoke.add(pos.x, pos.y, pos.z, { vx: 0.5 + around(0.3), vy: 0.35, vz: around(0.3), size: 0.3 * big, grow: 1.1 * big, life: 0.9, alpha: 0.3, color: POWDER });
}

// A bullet that misses throws up snow
export function spawnImpact(x, z) { const y = getTerrainHeight(x, z); sfx.playSnowHit({ x, y, z }); for (let i = 0; i < 2; i++) smoke.add(x, y + 0.1, z, { vx: around(0.5), vy: 1.6 + Math.random(), vz: around(0.5), gravity: -4, size: 0.22, grow: 0.7, life: 0.5, alpha: 0.55, color: DUST }); }

// All tracers are one set of line segments: with forty rifles a line object per shot would be a draw call per shot
export const TRACER_MAX = 160, tracerPos = new THREE.BufferAttribute(new Float32Array(TRACER_MAX * 6), 3), tracerCol = new THREE.BufferAttribute(new Float32Array(TRACER_MAX * 6), 3);
export const tracerLines = (() => {
    const g = new THREE.BufferGeometry(); tracerPos.setUsage(THREE.DynamicDrawUsage); tracerCol.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', tracerPos); g.setAttribute('color', tracerCol); g.setDrawRange(0, 0);
    const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.frustumCulled = false; scene.add(m); return m;
})();
export const tracerTints = new Map();
export function spawnTracer(from, to, color = 0xfef08a, maxLife = 0.085) {
    if (tracers.length >= TRACER_MAX) tracers.shift();
    if (!tracerTints.has(color)) tracerTints.set(color, new THREE.Color(color));
    tracers.push({ from: from.clone(), to: to.clone(), tint: tracerTints.get(color), life: 0, maxLife });
}
export function updateTracers(dt) {
    let n = 0;
    for (const t of tracers) {
        t.life += dt; if (t.life >= t.maxLife) continue;
        const k = 1 - t.life / t.maxLife;
        tracerPos.setXYZ(n * 2, t.from.x, t.from.y, t.from.z); tracerPos.setXYZ(n * 2 + 1, t.to.x, t.to.y, t.to.z);
        for (const i of [0, 1]) tracerCol.setXYZ(n * 2 + i, t.tint.r * k, t.tint.g * k, t.tint.b * k);
        tracers[n++] = t;
    }
    tracers.length = n; tracerLines.geometry.setDrawRange(0, n * 2); tracerPos.needsUpdate = tracerCol.needsUpdate = true;
}

// Marks left on the ground
export const scorchMat = new THREE.MeshBasicMaterial({ map: puffTexture, color: 0x0d0a08, transparent: true, opacity: 0.85, depthWrite: false });
export const scorches = new GroundMarks(60, flat(1, 1), scorchMat);
export const stains = new GroundMarks(24, flat(1, 1), new THREE.MeshBasicMaterial({ map: puffTexture, color: 0x2a0d0a, transparent: true, opacity: 0.6, depthWrite: false }));
export const footprints = new GroundMarks(900, flat(0.15, 0.3), new THREE.MeshBasicMaterial({ color: 0x1b2738, transparent: true, opacity: 0.42, depthWrite: false }));
export const treadTexture = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(4, 0, 56, 64); ctx.fillStyle = 'rgba(0,0,0,0.9)'; for (let y = 2; y < 64; y += 16) ctx.fillRect(2, y, 60, 7);
    return new THREE.CanvasTexture(c);
})();
export const tracks = new GroundMarks(520, flat(0.62, 0.94), new THREE.MeshBasicMaterial({ map: treadTexture, color: 0x1c1a1c, transparent: true, opacity: 0.6, depthWrite: false }));

// Flames, embers and smoke for everything in fires, as many as the time step asks for
export function updateFires(dt) {
    for (const f of fires) {
        f.due = (f.due || 0) + f.rate * dt;
        for (; f.due >= 1; f.due--) {
            const s = f.size;
            glow.add(f.x + around(s * 0.55), f.y, f.z + around(s * 0.55), { vx: 0.25, vy: 1.3 * s + Math.random() * 1.2 * s + 0.4, vz: 0.1, size: s * (0.9 + Math.random() * 0.5), grow: -s * 0.7, life: 0.45 + Math.random() * 0.4, alpha: 0.75, color: pickOne(FLAME), fadeIn: 0.2 });
            if (Math.random() < 0.13) glow.add(f.x + around(s * 0.4), f.y + 0.3, f.z + around(s * 0.4), { vx: 0.9 + around(0.6), vy: 2 + Math.random() * 1.6, vz: around(0.6), size: 0.13, life: 1.5 + Math.random(), color: FLAME[1], drag: 0.3 });
            if (Math.random() < f.smoke / f.rate) smoke.add(f.x + around(s * 0.4), f.y + s * 1.3, f.z + around(s * 0.4), { vx: 0.8, vy: 1.2 + Math.random() * 0.5, vz: 0.25, size: s * 1.3, grow: s * 4.6, life: 4.4, alpha: 0.5, color: SOOT, spin: around(0.4), fadeIn: 0.2 });
        }
    }
}
export const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

// Star shells: now and then one goes up, hangs on its parachute and lights no man's land while it swings down
export const flare = { wait: 7, age: -1, x: 0, z: 0, light: new THREE.PointLight(0xe8f0ff, 0, 70, 0.9) }, FLARE_COLOR = C(0xeaf2ff); scene.add(flare.light);
export const FLARE_BURN = 9;
export function updateFlare(dt) {
    if (flare.age < 0) {
        flare.wait -= dt; if (flare.wait > 0) return;
        flare.age = 0; flare.wait = 13 + Math.random() * 12; flare.x = around(14); flare.z = -6 + around(9); flare.from = Math.random() < 0.6 ? -32 : 30;
    }
    flare.age += dt; const rise = Math.min(1, flare.age / 1.3), burn = (flare.age - 1.3) / FLARE_BURN;
    if (burn >= 1) { flare.age = -1; flare.light.intensity = 0; return; }
    const ease = 1 - (1 - rise) * (1 - rise), swing = Math.sin(flare.age * 1.5) * 0.9 * Math.max(0, burn * 3 > 1 ? 1 : burn * 3);
    const x = flare.x + swing + Math.max(0, burn) * 5, y = ease * 21 - Math.max(0, burn) * 14, z = flare.from + (flare.z - flare.from) * ease;
    const power = burn < 0 ? 0 : Math.min(1, burn * 12) * Math.min(1, (1 - burn) * 4) * (0.88 + Math.sin(state.time * 31) * 0.06 + Math.random() * 0.1);
    flare.light.position.set(x, y, z); flare.light.intensity = power * 26;
    glow.add(x, y, z, { size: burn < 0 ? 0.5 : 1.1, life: 0.05, fadeIn: 0.01, color: FLARE_COLOR });
    if (power > 0) glow.add(x, y, z, { size: 6 * power, life: 0.05, fadeIn: 0.01, alpha: 0.4, color: FLARE_COLOR });
    if (Math.random() < dt * 22) smoke.add(x, y, z, { vx: 0.6, vy: 0.3, size: 0.25, grow: 1.1, life: 2.4, alpha: 0.28, color: POWDER });
}

// Bundled stick grenades, the garrison's answer to a tank in 1916
export const grenades = [], grenadeGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.34, 7), grenadeMat = new THREE.MeshStandardMaterial({ color: 0x3f4a3c, roughness: 0.7 });
export function spawnGrenade(thrower, tank) {
    const mesh = new THREE.Mesh(grenadeGeo, grenadeMat); mesh.scale.setScalar(1.3); mesh.castShadow = true; scene.add(mesh);
    const start = thrower.root.position.clone().add(new THREE.Vector3(0, 1.5, 0)), miss = Math.random() < 0.55 ? 2.6 : 1.1;
    const target = tank.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * miss * 2, 0.2, (Math.random() - 0.5) * miss * 2));
    mesh.position.copy(start); grenades.push({ mesh, start, target, thrower, t: -0.25, duration: 0.55 + start.distanceTo(target) * 0.05 });
}
export function updateGrenades(dt) {
    for (let i = grenades.length - 1; i >= 0; i--) {
        const g = grenades[i];
        if (g.mills) { if (flyMills(g, dt)) { scene.remove(g.mesh); grenades.splice(i, 1); } continue; }
        g.t += dt / g.duration;
        if (g.t < 0) continue;
        if (g.t >= 1) {
            scene.remove(g.mesh); grenades.splice(i, 1);
            spawnExplosion(g.target, g.thrower, 3.4, 45, false, true);
            if (tankUnit && tankUnit.alive) { const d = Math.hypot(tankUnit.root.position.x - g.target.x, tankUnit.root.position.z - g.target.z); if (d < 2.6) tankUnit.takeBlast(d < 1.9 ? 105 + Math.random() * 50 : 40, g.thrower); }
        } else { g.mesh.position.lerpVectors(g.start, g.target, g.t); g.mesh.position.y += Math.sin(g.t * Math.PI) * 2.6; g.mesh.rotation.x += dt * 14; }
    }
}

// A Mills bomb in the air: thrown in an arc, a hop where it lands, and a moment later the fuse is through
export const millsGeo = mergeGeometries([new THREE.SphereGeometry(0.1, 8, 7).scale(0.85, 1.15, 0.85), new THREE.CylinderGeometry(0.035, 0.045, 0.07, 6).translate(0, 0.13, 0)]), millsMat = new THREE.MeshStandardMaterial({ color: 0x2b2f2a, roughness: 0.6, metalness: 0.4 });
export function throwMills(thrower, order) {
    const mesh = new THREE.Mesh(millsGeo, millsMat); mesh.scale.setScalar(1.35); scene.add(mesh);
    const start = thrower.root.position.clone().add(new THREE.Vector3(0, 1.75, 0)), d = Math.hypot(start.x - order.point.x, start.z - order.point.z), miss = (0.6 + d * 0.062) * [1.45, 1.0, 0.7][thrower.experience], a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * miss;
    let target = new THREE.Vector3(order.point.x + Math.cos(a) * r, 0, order.point.z + Math.sin(a) * r), inside = false;
    if (order.spot) { // through a window, or off the wall beside it
        const s = order.spot; inside = Math.random() < [0.5, 0.68, 0.85][thrower.experience] - d * 0.008; const k = inside ? -1.3 : 1.0 + Math.random() * 0.7;
        target.set(s.x + s.nx * (0.42 + k) + around(0.5) * Math.abs(s.nz), 0, s.z + s.nz * (0.42 + k) + around(0.5) * Math.abs(s.nx));
        target.y = inside ? HOUSE.floorY + s.level * HOUSE.upper + 0.1 : getTerrainHeight(target.x, target.z) + 0.1;
    } else { if (inHouse(target.x, target.z, 0.3)) target.set(order.point.x, 0, order.point.z); target.y = getTerrainHeight(target.x, target.z) + 0.1; }
    grenades.push({ mills: true, mesh, start, target, inside, spot: order.spot, thrower, t: 0, duration: 0.55 + d * 0.052, fuse: 0.55 + Math.random() * 0.35, high: 1.6 + d * 0.2, roll: new THREE.Vector3(around(0.5), 0, around(0.5)) });
}
export function flyMills(g, dt) {
    if (g.t < 1) {
        g.t = Math.min(1, g.t + dt / g.duration); g.mesh.position.lerpVectors(g.start, g.target, g.t); g.mesh.position.y += Math.sin(g.t * Math.PI) * g.high * (g.spot ? 0.55 : 1); g.mesh.rotation.x += dt * 13; g.mesh.rotation.z += dt * 5;
        if (Math.random() < dt * 40) smoke.add(g.mesh.position.x, g.mesh.position.y, g.mesh.position.z, { size: 0.1, grow: 0.25, life: 0.5, alpha: 0.35, color: POWDER });
        if (g.t === 1) { // down: whoever sees it lying there
            const seen = units.filter((u) => u.type === 'infantry' && u.alive && !u.surrendered && u.indoors === g.inside && u.root.position.distanceTo(g.target) < MILLS.radius + 1);
            const foe = seen.find((u) => u.team === 'enemy' && !u.panic); if (foe) shoutFrom(foe, SHOUTS.bombSeen, 'panic', true);
            for (const u of seen) if (u.team === 'friendly' && !u.indoors && !u.bayonetActive && !u.panic && !u.bombOrder) u.startDrill('prone', null, 1.3);
        }
        return false;
    }
    g.fuse -= dt; const hop = Math.max(0, Math.sin(Math.min(1, (0.9 - g.fuse) / 0.3) * Math.PI)) * 0.18; g.mesh.position.set(g.target.x + g.roll.x * Math.min(0.5, 0.9 - g.fuse), g.target.y + hop, g.target.z + g.roll.z * Math.min(0.5, 0.9 - g.fuse)); g.mesh.rotation.x += dt * 6;
    if (g.fuse > 0) return false;
    spawnExplosion(g.target, g.thrower, MILLS.radius, MILLS.damage, true); return true;
}
// The pressure wave: a bright ring racing outwards over the snow
export const shockRings = Array.from({ length: 4 }, () => { const g = new THREE.RingGeometry(0.5, 1, 56, 6).rotateX(-Math.PI / 2), n = g.attributes.position.count, tint = new Float32Array(n * 3); for (let i = 0; i < n; i++) tint.fill(Math.pow(Math.sin(Math.floor(i / 57) / 6 * Math.PI), 2), i * 3, i * 3 + 3); g.setAttribute('color', new THREE.BufferAttribute(tint, 3)); // brightest in the middle, no hard edge
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffd9a0, vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); m.visible = false; m.renderOrder = 4; scene.add(m); return { mesh: m, age: 1, size: 1 }; });
export function updateShockRings(dt) { for (const r of shockRings) { if (!r.mesh.visible) continue; r.age += dt / 0.34; if (r.age >= 1) { r.mesh.visible = false; continue; } const s = r.size * (0.15 + 0.85 * (1 - (1 - r.age) ** 2)); r.mesh.scale.set(s, 1, s); r.mesh.material.opacity = 0.5 * (1 - r.age) ** 1.5; } }

export const BRICK = C(0x6e3a2e);
export function spawnExplosion(pos, attacker, radius = 6.2, damage = 140, mills = false, isGrenade = mills, silentSfx = false) {
    const walled = inHouse(pos.x, pos.z), atHouse = inHouse(pos.x, pos.z, 1.3);
    if (!silentSfx) {
        if (isGrenade) sfx.playGrenadeBlast(pos, walled, mills ? 1 : 1.15); else sfx.playExplosion(pos, radius < 4 ? 0.8 : 1);
    }
    const k = THREE.MathUtils.clamp(radius / 4.6, 0.5, 1.3), { x, y, z } = pos;
    flashLight(pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xff8a33, 46 * k, 30, 0.45);
    glow.add(x, y + 0.5, z, { size: 5.5 * k, grow: 3 * k, life: 0.16, fadeIn: 0.01, color: FLASH });
    for (let i = 0; i < 7; i++) glow.add(x + around(0.6 * k), y + 0.4, z + around(0.6 * k), { vx: around(3.2), vy: 1.5 + Math.random() * 3.5, vz: around(3.2), size: 1.5 * k, grow: 1.6 * k, life: 0.28 + Math.random() * 0.25, fadeIn: 0.05, color: pickOne(FLAME), drag: 2 });
    for (let i = 0; i < 12; i++) glow.add(x, y + 0.3, z, { vx: around(8), vy: 4 + Math.random() * 8, vz: around(8), gravity: -17, size: 0.2, life: 0.5 + Math.random() * 0.5, color: FLAME[0], ground: true });
    // earth goes up in a column and falls back as clods, snow and dust roll out along the ground, smoke hangs
    for (let i = 0; i < 24; i++) smoke.add(x + around(0.6), y + 0.2, z + around(0.6), { vx: around(3.0 * k), vy: (5 + Math.random() * 10) * k, vz: around(3.0 * k), gravity: -14, size: 0.8 * k, grow: 2.0 * k, life: 1.0 + Math.random() * 0.6, alpha: 0.95, color: DIRT });
    for (let i = 0; i < 12; i++) smoke.add(x, y + 0.3, z, { vx: around(7 * k), vy: 4 + Math.random() * 7, vz: around(7 * k), gravity: -18, size: 0.26, life: 0.9 + Math.random() * 0.4, alpha: 1, fadeIn: 0.01, color: DIRT, ground: true });
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28 + Math.random(); smoke.add(x + Math.cos(a) * 0.8, y + 0.35, z + Math.sin(a) * 0.8, { vx: Math.cos(a) * 5.5 * k, vy: 0.4, vz: Math.sin(a) * 5.5 * k, size: 0.9 * k, grow: 2.2 * k, life: 1.1, alpha: 0.5, color: DUST, drag: 2.4 }); }
    for (let i = 0; i < 8; i++) smoke.add(x + around(0.9), y + 0.9 + Math.random(), z + around(0.9), { vx: 0.6 + around(0.4), vy: 0.9 + Math.random() * 0.9, vz: around(0.3), size: 2.0 * k, grow: 4.0 * k, life: 3.4 + Math.random() * 2, alpha: 0.62, color: i % 2 ? SOOT : DIRT, spin: around(0.4) });
    if (!walled) scorches.add(x, z, Math.random() * 6.28, 5.2 * k, 5.2 * k, 0.06);
    if (atHouse) { // bricks and plaster fly, dust pours out of the windows
        HOUSE.hits++; for (let i = 0; i < 16; i++) smoke.add(x + around(0.8), y + 0.6, z + around(0.8), { vx: around(4), vy: 2 + Math.random() * 6, vz: 1 + Math.random() * 5, gravity: -15, size: 0.24, life: 1.0 + Math.random() * 0.4, alpha: 1, fadeIn: 0.01, color: BRICK, ground: true });
        for (const s of HOUSE.windows) if (Math.hypot(s.x - x, s.z - z) < 3.6 && Math.abs(s.midY - y) < 2.4) for (let i = 0; i < 4; i++) { smoke.add(s.x + s.nx * 0.5, s.midY, s.z + s.nz * 0.5, { vx: s.nx * (1.5 + Math.random() * 2.5), vy: 0.5, vz: s.nz * (1.5 + Math.random() * 2.5), size: 0.7, grow: 2.2, life: 1.8, alpha: 0.6, color: i % 2 ? DUST : SOOT, drag: 1.6 }); if (i < 2) glow.add(s.x + s.nx * 0.4, s.midY, s.z + s.nz * 0.4, { size: 2.2, life: 0.16, fadeIn: 0.01, color: FLAME[0] }); }
    }
    if (mills) { // a white-hot core, splinters flung out flat and glowing, a ring of snow and a tall thin plume
        const ring = shockRings.reduce((a, b) => (a.age > b.age ? a : b)); ring.mesh.position.set(x, y + 0.25, z); ring.size = radius * 1.35; ring.age = 0; ring.mesh.visible = !walled;
        glow.add(x, y + 0.5, z, { size: 7.5, grow: 2, life: 0.1, fadeIn: 0.01, color: FLARE_COLOR }); glow.add(x, y + 0.9, z, { size: 3.4, grow: 2.6, life: 0.5, fadeIn: 0.03, color: FLAME[1] });
        for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, v = 9 + Math.random() * 13; glow.add(x, y + 0.35, z, { vx: Math.cos(a) * v, vy: 1 + Math.random() * 6, vz: Math.sin(a) * v, gravity: -13, drag: 1.1, size: 0.24, grow: -0.14, life: 0.35 + Math.random() * 0.5, color: i % 3 ? SPARK : FLASH, ground: true }); }
        for (let i = 0; i < 18; i++) { const a = i / 18 * 6.28; smoke.add(x + Math.cos(a) * 0.5, y + 0.2, z + Math.sin(a) * 0.5, { vx: Math.cos(a) * 9, vy: 0.7 + Math.random() * 0.8, vz: Math.sin(a) * 9, size: 0.5, grow: 1.9, life: 0.9, alpha: 0.6, color: DUST, drag: 3.4 }); }
        for (let i = 0; i < 6; i++) smoke.add(x + around(0.25), y + 0.8 + i * 0.45, z + around(0.25), { vx: 0.5, vy: 2.4 - i * 0.2, size: 0.9, grow: 2.6, life: 2.6 + i * 0.25, alpha: 0.55, color: i % 2 ? POWDER : SOOT, drag: 0.7, spin: around(0.5) });
    }
    for (const gun of [heavyGun, ownGun]) if (gun) gun.blast(pos, mills ? 78 : damage > 80 ? 48 : 15);
    for (const pit of mortars) pit.blast(pos, mills ? 62 : damage > 80 ? 40 : 14);
    state.shake = Math.min(1, state.shake + 0.55 * k);

    for (const u of units) {
        if (!u.alive || u.type === 'tank' || u.type === 'mortar') continue;
        const d = Math.hypot(u.root.position.x - pos.x, u.root.position.z - pos.z, (u.root.position.y - pos.y) * 0.8), wall = walled !== !!u.indoors ? 0.3 : 1; // a wall between them takes most of it
        if (d < radius * 1.8) u.scare(15 * (1 - d / (radius * 2)) * (wall < 1 ? 0.6 : 1));
        if (d < radius) u.takeDamage(damage * (1 - d / (radius * 1.15)) * wall * (u.cover && !(mills && d < 1.35) ? (u.cover === COVER_KIND.nest ? 0.3 : 0.6) : 1) * (u.isProne && u.isProne() ? 0.6 : 1) * (mills && attacker && u.team === attacker.team ? 0.5 : mills && u.team === 'friendly' && (!attacker || attacker.team === 'friendly') ? 0.5 : 1), attacker);
    }
}

// Stokes bomb: a high arc, a thin smoke thread, then a blast between a Mills bomb and a field shell
export const mortarBombs = [], mortarBombPool = [];
export const mortarBombGeo = new THREE.CylinderGeometry(0.055, 0.072, 0.3, 6);
export const mortarBombMat = new THREE.MeshStandardMaterial({ color: 0x3c4338, roughness: 0.55, metalness: 0.4 });
export const mortarFrom = new THREE.Vector3(), mortarTo = new THREE.Vector3();
export function launchMortarBomb(from, x, z, attacker) {
    const mesh = mortarBombPool.pop() || new THREE.Mesh(mortarBombGeo, mortarBombMat);
    mesh.castShadow = true; scene.add(mesh); mesh.position.copy(from);
    mortarTo.set(x, getTerrainHeight(x, z) + 0.08, z);
    const dist = Math.hypot(x - from.x, z - from.z);
    mortarBombs.push({ mesh, sx: from.x, sy: from.y, sz: from.z, tx: mortarTo.x, ty: mortarTo.y, tz: mortarTo.z, t: 0, duration: 1.35 + dist * 0.02, high: 8.5 + dist * 0.16, attacker, whistled: false });
}
export function updateMortarBombs(dt) {
    for (let i = mortarBombs.length - 1; i >= 0; i--) {
        const b = mortarBombs[i]; b.t += dt / b.duration;
        if (b.t >= 1) {
            scene.remove(b.mesh); mortarBombPool.push(b.mesh); mortarBombs.splice(i, 1);
            mortarTo.set(b.tx, b.ty, b.tz); spawnMortarBlast(mortarTo, b.attacker); continue;
        }
        const k = b.t;
        b.mesh.position.set(b.sx + (b.tx - b.sx) * k, b.sy + (b.ty - b.sy) * k + Math.sin(k * Math.PI) * b.high, b.sz + (b.tz - b.sz) * k);
        b.mesh.rotation.x = -0.6 + k * 1.4;
        if (Math.random() < dt * 28) smoke.add(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z, { size: 0.12, grow: 0.35, life: 0.55, alpha: 0.32, color: POWDER });
        if (!b.whistled && k > 0.62) { b.whistled = true; mortarTo.set(b.tx, b.ty + 4, b.tz); sfx.playMortarWhistle(mortarTo, Math.max(0.28, (1 - k) * b.duration)); }
    }
}
export function spawnMortarBlast(pos, attacker) {
    const { x, y, z } = pos, k = 0.92;
    sfx.playMortarBlast(pos);
    flashLight(mortarFrom.set(x, y + 1.1, z), 0xff8a33, 38, 24, 0.38);
    glow.add(x, y + 0.45, z, { size: 4.6, grow: 2.4, life: 0.15, fadeIn: 0.01, color: FLASH });
    for (let i = 0; i < 6; i++) glow.add(x + around(0.45), y + 0.35, z + around(0.45), { vx: around(2.6), vy: 1.4 + Math.random() * 2.8, vz: around(2.6), size: 1.25, grow: 1.3, life: 0.26 + Math.random() * 0.2, fadeIn: 0.04, color: pickOne(FLAME), drag: 2 });
    for (let i = 0; i < 16; i++) smoke.add(x + around(0.45), y + 0.15, z + around(0.45), { vx: around(2.4), vy: (4.2 + Math.random() * 7) * k, vz: around(2.4), gravity: -14, size: 0.62, grow: 1.6, life: 0.9 + Math.random() * 0.45, alpha: 0.9, color: DIRT });
    for (let i = 0; i < 8; i++) smoke.add(x, y + 0.25, z, { vx: around(5.5), vy: 3.2 + Math.random() * 5, vz: around(5.5), gravity: -16, size: 0.22, life: 0.75, alpha: 1, color: DIRT, ground: true });
    for (let i = 0; i < 6; i++) smoke.add(x + around(0.7), y + 0.7 + Math.random() * 0.6, z + around(0.7), { vx: 0.5, vy: 0.8 + Math.random() * 0.6, vz: around(0.25), size: 1.5, grow: 3.2, life: 2.8 + Math.random(), alpha: 0.55, color: i % 2 ? SOOT : DIRT, spin: around(0.35) });
    scorches.add(x, z, Math.random() * 6.28, 3.4, 3.4, 0.05);
    state.shake = Math.min(1, state.shake + 0.42);
    for (const gun of [heavyGun, ownGun]) if (gun) gun.blast(pos, 36);
    for (const pit of mortars) pit.blast(pos, 28);
    if (heavyGun && heavyGun.ready && Math.hypot(heavyGun.position.x - x, heavyGun.position.z - z) < MORTAR.radius + 1.2) for (const u of heavyGun.crew) if (u.alive) u.underFire(0.85);
    for (const u of units) {
        if (!u.alive || u.type === 'tank' || u.type === 'mortar' || u.surrendered) continue;
        const d = Math.hypot(u.root.position.x - x, u.root.position.z - z);
        if (d < MORTAR.radius * 1.7 && u.underFire) u.underFire(0.55 * (1 - d / (MORTAR.radius * 1.7)));
        if (d < MORTAR.radius * 1.8 && u.scare) u.scare(12 * (1 - d / (MORTAR.radius * 2)));
        if (d < MORTAR.radius && u.takeDamage) {
            const wall = u.indoors ? 0.35 : 1, cover = u.cover ? 0.62 : 1, prone = u.isProne && u.isProne() ? 0.6 : 1, friend = u.team === 'friendly' ? 0.45 : 1;
            u.takeDamage(MORTAR.damage * (1 - d / (MORTAR.radius * 1.15)) * wall * cover * prone * friend, attacker);
        }
    }
}

export function spawnTwinTracks(tankPos, yaw) {
    for (const side of [-0.92, 0.92]) tracks.add(tankPos.x + Math.cos(yaw) * side - Math.sin(yaw) * 1.6, tankPos.z - Math.sin(yaw) * side - Math.cos(yaw) * 1.6, yaw);
}

// Bars over the men and rings under them: one draw call per kind however many men there are. Filled again every frame.
export class InstancedOverlay {
    constructor(geometry, material, max) {
        this.max = max; this.n = 0; this.dummy = new THREE.Object3D(); this.tint = new THREE.Color();
        this.mesh = new THREE.InstancedMesh(geometry, material, max); this.mesh.frustumCulled = false; this.mesh.count = 0;
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.setColorAt(0, this.tint); scene.add(this.mesh);
    }
    begin() { this.n = 0; }
    add(x, y, z, sx, sy, sz, hex, quaternion = null) {
        if (this.n >= this.max) return;
        const d = this.dummy; d.position.set(x, y, z); d.scale.set(sx, sy, sz); if (quaternion) d.quaternion.copy(quaternion); else d.quaternion.identity();
        d.updateMatrix(); this.mesh.setMatrixAt(this.n, d.matrix); this.mesh.setColorAt(this.n++, this.tint.setHex(hex));
    }
    end() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true; }
}
export const barkProj = new THREE.Vector3();
export const barField = new InstancedOverlay(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 340);
export const ringField = new InstancedOverlay(new THREE.RingGeometry(0.42, 0.56, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }), 160);
export const camRight = new THREE.Vector3(), camBack = new THREE.Vector3();
export function drawBar(pos, y, height, ratio, hex) {
    const w = 0.95, full = w - 0.06, part = Math.max(0.01, ratio) * full, off = (part - full) / 2;
    barField.add(pos.x, pos.y + y, pos.z, w, 0.14 * height, 1, 0x0f172a, camera.quaternion);
    barField.add(pos.x + camRight.x * off + camBack.x * 0.02, pos.y + y + camBack.y * 0.02, pos.z + camRight.z * off + camBack.z * 0.02, part, 0.09 * height, 1, hex, camera.quaternion);
}

// =========================================================================
// ALBATROS D.I AIR STRIKE VISUALS (Pre-allocated pools, zero per-frame alloc)
// =========================================================================
const airWarnRing = new THREE.Mesh(
    new THREE.RingGeometry(0.86, 1.0, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
);
const airWarnFill = new THREE.Mesh(
    new THREE.CircleGeometry(0.86, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
);
const airWarnStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 18.5).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
);
const airWarnStripBorder = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-1.7, 0.03, -9.25), new THREE.Vector3(1.7, 0.03, -9.25),
        new THREE.Vector3(1.7, 0.03, 9.25), new THREE.Vector3(-1.7, 0.03, 9.25)
    ]),
    new THREE.LineBasicMaterial({ color: 0xfca5a5, transparent: true, opacity: 0.88, depthTest: false })
);
airWarnStrip.add(airWarnStripBorder);
for (const m of [airWarnRing, airWarnFill, airWarnStrip]) { m.visible = false; m.renderOrder = 6; m.frustumCulled = false; scene.add(m); }

export function setAirWarning(visible, kind, x, z, dirX, dirZ, urgent = false) {
    if (!visible) { airWarnRing.visible = airWarnFill.visible = airWarnStrip.visible = false; return; }
    const y = getTerrainHeight(x, z) + 0.22;
    const pulse = 0.72 + Math.sin(state.time * 13) * 0.25;
    if (kind === 'strafe') {
        airWarnRing.visible = airWarnFill.visible = false;
        airWarnStrip.visible = true;
        airWarnStrip.position.set(x, y, z);
        airWarnStrip.rotation.y = Math.atan2(dirX, dirZ);
        airWarnStrip.material.color.setHex(urgent ? 0xef4444 : 0xf59e0b);
        airWarnStrip.material.opacity = (urgent ? 0.26 : 0.17) * pulse;
        airWarnStripBorder.material.color.setHex(urgent ? 0xfca5a5 : 0xfde68a);
    } else {
        airWarnStrip.visible = false;
        airWarnRing.visible = airWarnFill.visible = true;
        const rx = kind === 'flechette' ? 7.6 : 4.8;
        const rz = kind === 'flechette' ? 5.6 : 4.8;
        const yaw = kind === 'flechette' ? Math.atan2(dirX, dirZ) : 0;
        airWarnRing.position.set(x, y, z); airWarnRing.rotation.y = yaw; airWarnRing.scale.set(rx, 1, rz);
        airWarnFill.position.set(x, y, z); airWarnFill.rotation.y = yaw; airWarnFill.scale.set(rx, 1, rz);
        airWarnRing.material.color.setHex(urgent ? 0xf87171 : 0xfbbf24);
        airWarnRing.material.opacity = 0.78 * pulse;
        airWarnFill.material.color.setHex(urgent ? 0xef4444 : 0xf59e0b);
        airWarnFill.material.opacity = (urgent ? 0.22 : 0.13) * pulse;
    }
}

// Pre-allocated InstancedMesh for gleaming 1916 steel Fléchette darts
const MAX_FLECHETTES = 96;
const flechetteGeo = new THREE.CylinderGeometry(0.022, 0.005, 1.35, 4);
const flechetteMat = new THREE.MeshBasicMaterial({ color: 0xe2f2ff, transparent: true, opacity: 0.9 });
const flechetteMesh = new THREE.InstancedMesh(flechetteGeo, flechetteMat, MAX_FLECHETTES);
flechetteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
flechetteMesh.count = 0; flechetteMesh.frustumCulled = false; scene.add(flechetteMesh);
const flechetteDummy = new THREE.Object3D();
const flechettePool = Array.from({ length: MAX_FLECHETTES }, () => ({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, groundY: 0, delay: 0, stuck: 0 }));

export function spawnFlechetteVolley(cx, cz, alt, dirX, dirZ, rx = 7.4, rz = 5.4) {
    const yaw = Math.atan2(dirX, dirZ), cos = Math.cos(yaw), sin = Math.sin(yaw);
    let spawned = 0;
    for (let i = 0; i < MAX_FLECHETTES && spawned < 76; i++) {
        const f = flechettePool[i];
        if (f.active) continue;
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
        const lx = Math.cos(a) * r * rx, lz = Math.sin(a) * r * rz;
        const tx = cx + lx * cos + lz * sin, tz = cz - lx * sin + lz * cos;
        const gy = getTerrainHeight(tx, tz);
        f.active = true;
        f.delay = Math.random() * 0.52;
        f.x = tx - dirX * 4.5 + (Math.random() - 0.5) * 1.4;
        f.y = alt + Math.random() * 4;
        f.z = tz - dirZ * 4.5 + (Math.random() - 0.5) * 1.4;
        const fallT = 0.65 + Math.random() * 0.25;
        f.vx = (tx - f.x) / fallT;
        f.vy = -(f.y - gy) / fallT;
        f.vz = (tz - f.z) / fallT;
        f.groundY = gy;
        f.stuck = 0;
        spawned++;
    }
}

export function updateFlechettes(dt) {
    let n = 0;
    for (let i = 0; i < MAX_FLECHETTES; i++) {
        const f = flechettePool[i];
        if (!f.active) continue;
        if (f.delay > 0) { f.delay -= dt; continue; }
        if (f.stuck > 0) {
            f.stuck -= dt;
            if (f.stuck <= 0) { f.active = false; continue; }
            flechetteDummy.position.set(f.x, f.groundY + 0.14, f.z);
            flechetteDummy.rotation.set(0.15, 0, 0.1);
            flechetteDummy.scale.set(0.75, 0.36, 0.75);
            flechetteDummy.updateMatrix();
            flechetteMesh.setMatrixAt(n++, flechetteDummy.matrix);
            continue;
        }
        f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
        if (f.y <= f.groundY + 0.05) {
            f.y = f.groundY;
            f.stuck = 0.85 + Math.random() * 0.55;
            if (Math.random() < 0.35) {
                smoke.add(f.x, f.groundY + 0.08, f.z, { vx: around(0.7), vy: 0.9 + Math.random() * 0.8, vz: around(0.7), gravity: -6, size: 0.22, grow: 0.4, life: 0.32, alpha: 0.55, color: DUST });
            }
        }
        flechetteDummy.position.set(f.x, f.y, f.z);
        flechetteDummy.rotation.set(0.14, 0, 0.08);
        flechetteDummy.scale.set(1, 1.35, 1);
        flechetteDummy.updateMatrix();
        flechetteMesh.setMatrixAt(n++, flechetteDummy.matrix);
    }
    flechetteMesh.count = n;
    flechetteMesh.visible = n > 0;
    if (n > 0) flechetteMesh.instanceMatrix.needsUpdate = true;
}

// Pre-allocated small 1916 finned aerial bombs (2–4 max)
const airBombGeo = mergeGeometries([
    new THREE.SphereGeometry(0.18, 8, 7).scale(0.85, 1.65, 0.85),
    new THREE.CylinderGeometry(0.05, 0.22, 0.28, 4).translate(0, 0.34, 0)
]);
const airBombMat = new THREE.MeshStandardMaterial({ color: 0x333b38, roughness: 0.5, metalness: 0.55 });
const airBombSlots = Array.from({ length: 4 }, () => {
    const m = new THREE.Mesh(airBombGeo, airBombMat);
    m.visible = false; m.castShadow = true; scene.add(m);
    return { active: false, mesh: m, sx: 0, sy: 0, sz: 0, tx: 0, ty: 0, tz: 0, t: 0, dur: 0.92, onImpact: null };
});
const airBlastPos = new THREE.Vector3();

export function spawnAirBomb(sx, sy, sz, tx, tz, onImpact) {
    const b = airBombSlots.find((o) => !o.active);
    if (!b) return;
    b.active = true;
    b.sx = sx; b.sy = sy; b.sz = sz;
    b.tx = tx; b.ty = getTerrainHeight(tx, tz) + 0.1; b.tz = tz;
    b.t = 0; b.dur = 0.92;
    b.onImpact = onImpact || null;
    b.mesh.position.set(sx, sy, sz);
    b.mesh.visible = true;
    sfx.playAirBombWhistle({ x: tx, y: 12, z: tz }, b.dur);
}

export function updateAirBombs(dt) {
    for (const b of airBombSlots) {
        if (!b.active) continue;
        b.t += dt / b.dur;
        if (b.t >= 1) {
            b.active = false; b.mesh.visible = false;
            airBlastPos.set(b.tx, b.ty, b.tz);
            sfx.playAirBombBlast(airBlastPos);
            spawnExplosion(airBlastPos, null, 4.9, 112, true, false, true);
            if (b.onImpact) b.onImpact(b.tx, b.tz);
        } else {
            const p = b.t;
            // Gravity curve: horizontal velocity carries smoothly while vertical accelerates downward
            const x = b.sx + (b.tx - b.sx) * p;
            const z = b.sz + (b.tz - b.sz) * p;
            const y = b.sy + (b.ty - b.sy) * (p * p);
            b.mesh.position.set(x, y, z);
            b.mesh.rotation.set(0.35 + p * 0.65, 0, 0);
            if (Math.random() < dt * 26) {
                smoke.add(x, y + 0.25, z, { size: 0.14, grow: 0.3, life: 0.4, alpha: 0.3, color: POWDER });
            }
        }
    }
}

export function clearAirEffects() {
    setAirWarning(false);
    for (const f of flechettePool) f.active = false;
    flechetteMesh.count = 0; flechetteMesh.visible = false;
    for (const b of airBombSlots) { b.active = false; b.mesh.visible = false; b.onImpact = null; }
}

// The Mark I model (mark1.glb). The box tank built in code stays as the placeholder until it loads, and as the fallback.
export const TANK_LENGTH = 5.6;     // hull length in world units
export const TANK_BREAKDOWN_CHANCE = 0.1;
export const TANK_GUNS = ['Zylinder.002', 'Zylinder.010'], TANK_TRACKS = ['Zylinder.005', 'Zylinder.004'], TANK_BEAM = 'Würfel';
export const nodeKey = (name) => THREE.PropertyBinding.sanitizeNodeName(name);
export let tankModel = null;        // { scene, custom } used for the current tank and for every restart

// Plate texture coordinates in world units, taken from the side each triangle faces, so rivets keep their size on the whole hull
export function projectPlateUVs(geometry, size) {
    const pos = geometry.attributes.position, nor = geometry.attributes.normal, uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
        const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
        const x = pos.getX(i) / size, y = pos.getY(i) / size, z = pos.getZ(i) / size;
        if (ax > ay && ax > az) { uv[i * 2] = z; uv[i * 2 + 1] = y; } else if (ay > az) { uv[i * 2] = x; uv[i * 2 + 1] = z; } else { uv[i * 2] = x; uv[i * 2 + 1] = y; }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export const shellPool = [], shellGeo = new THREE.SphereGeometry(0.18, 6, 6), shellGeoSmall = new THREE.SphereGeometry(0.16, 6, 6);
export function takeShell(color, small) {
    const mesh = shellPool.pop() || new THREE.Mesh(shellGeo, new THREE.MeshBasicMaterial());
    mesh.geometry = small ? shellGeoSmall : shellGeo;
    mesh.material.color.setHex(color);
    if (state.fx === 'high') { mesh.material.color.multiplyScalar(2.2); mesh.material.toneMapped = false; } else mesh.material.toneMapped = true;
    scene.add(mesh); return mesh;
}
export const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
export const n8aoPass = new N8AOPostPass(scene, camera, window.innerWidth, window.innerHeight);
n8aoPass.configuration.aoRadius = 2.2;
n8aoPass.configuration.distanceFalloff = 1.0;
n8aoPass.configuration.intensity = 2.2;
n8aoPass.configuration.halfRes = true;
n8aoPass.configuration.transparencyAware = true;
n8aoPass.configuration.gammaCorrection = false;
n8aoPass.configuration.screenSpaceRadius = false;
export const bloomPass = new EffectPass(camera, new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.25, luminanceSmoothing: 0.2, intensity: 0.55, radius: 0.7 }));
export const tonePass = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
export const finalPass = new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM }), new VignetteEffect({ offset: 0.35, darkness: 0.45 }), new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: true }), tonePass);
finalPass.effects[2].blendMode.opacity.value = 0.035;
composer.addPass(new RenderPass(scene, camera));
composer.addPass(n8aoPass);
composer.addPass(bloomPass);
composer.addPass(finalPass);
export const vignetteEl = document.querySelector('.vignette');
export function syncFxSize() {
    const w = window.innerWidth, h = window.innerHeight;
    composer.setSize(w, h);
    n8aoPass.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
}
export function applyBloomLook(on) {
    for (const item of bloomMats) { item.mat.emissiveIntensity = on ? item.high : item.low; item.mat.toneMapped = !on; }
    glow.material.uniforms.boost.value = on ? 2.2 : 1;
    glowStatic.material.uniforms.boost.value = on ? 2.2 : 1;
}
export function applyLightScale(scale) {
    setFxLightScale(scale);
    scene.traverse((o) => {
        if (!o.isLight || o === artilleryLight) return;
        if (o.userData.baseIntensity == null) o.userData.baseIntensity = o.intensity;
        o.intensity = o.userData.baseIntensity * scale;
    });
    for (const fl of flickerLights) { if (fl.base0 == null) fl.base0 = fl.base; fl.base = fl.base0 * scale; }
}
export function applyFxMode(mode) {
    state.fx = mode;
    const on = mode !== 'off', bloom = mode === 'high';
    bloomPass.enabled = bloom;
    n8aoPass.enabled = mode === 'high';
    n8aoPass.configuration.aoSamples = 16;
    n8aoPass.configuration.denoiseSamples = 8;
    applyBloomLook(bloom);
    applyLightScale(on ? 1.16 : 1);
    renderer.toneMapping = on ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    if (vignetteEl) vignetteEl.style.display = on ? 'none' : '';
    const btn = document.getElementById('btn-fx');
    if (btn) btn.textContent = `Grafik: ${{ high: 'YÜKSEK', low: 'DÜŞÜK', off: 'KAPALI' }[mode] || mode.toUpperCase()}`;
    try { localStorage.setItem('ww1-fx', mode); } catch (e) {}
    if (on) syncFxSize();
}
export function drawFrame() { if (state.fx === 'off') renderer.render(scene, camera); else composer.render(); }
export const savedFx = (() => { try { return localStorage.getItem('ww1-fx'); } catch (e) { return null; } })();
applyFxMode(savedFx === 'high' || savedFx === 'low' || savedFx === 'off' ? savedFx : 'low');
document.getElementById('btn-fx').addEventListener('click', () => applyFxMode(state.fx === 'high' ? 'low' : state.fx === 'low' ? 'off' : 'high'));

window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); syncCanvasBox(); if (state.fx !== 'off') syncFxSize(); });
