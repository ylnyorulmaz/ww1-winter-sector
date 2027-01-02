import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COVER_KIND, GONE, GUN_NEST, HOUSE, clearLine, coverSpots, getRoadCenterX, getTerrainHeight, insideBuilding, leaderBadgeMats, moraleBadgeMats, paintedPart, planWay, scene, sees, smoke, withSnow, buildings } from '../world/world.js';
import { DIG_PACE, beginTurn, digOn, leaveGun, loseLeader, standable, updateBombButton, works } from '../sim/battle.js';
import { EXPERIENCE, LOSS_STAGES, MOODS, MORALE_SHAKEN, PANIC, RALLY_RANGE, SHOUTS, firstName, ago, MORALE_BREAK, MORALE_RECOVER, RALLY_RANGE_NCO } from './vehicles.js';
import { GRENADE_RANGE, HALF_MAP, MILLS, RANK_BONUS, RIFLE_RANGE, fieldGun, heavyGun, mortars, state, tankUnit, units, RIFLE_DAMAGE, RIFLE_HIT, ownGun, unitHitboxes } from '../core/state.js';
import { around, drawBar, footprints, ringField, spawnBark, spawnGrenade, spawnImpact, spawnMuzzleFlash, spawnScopeGlint, spawnTracer, stains, throwMills, BREATH, DIRT, DUST } from '../render/render.js';
import { checkBattleOutcome, endBattle, showToast, updateHUD } from '../ui/hud.js';
import { sfx } from '../audio/sfx.js';

export function readMood(u) {
    const us = lossShare(u.team), them = lossShare(u.team === 'friendly' ? 'enemy' : 'friendly'), pal = u.friend, squadLeft = u.squad ? u.squad.men.filter((o) => o.alive).length : 10, percent = (v) => `%${Math.round(v * 100)}`;
    const palWhy = pal && u.friendLostAt ? `${pal.name} ${ago(u.friendLostAt)} ${pal.fled ? 'kaçtı' : 'vuruldu'}` : '';
    if (u.panic) return [u.panic, palWhy && state.time - u.friendLostAt < 60 ? palWhy : us >= 0.5 ? `Birliğin ${percent(us)} kadarı gitti` : u.alone ? 'Yanında kimse yok' : 'Gördükleri ağır geldi'];
    if (u.vengeance > 0) return ['revenge', palWhy];
    if (u.dig) return ['digging', u.dig.kind === 'trench' ? 'Siper kazıyor, tüfeği yerde' : 'Mevzi kuruyor, elleri kürekte'];
    if (state.phase === 'counter' && u.team === 'friendly' && units.some((o) => o.attacker && o.alive && o.root.position.distanceTo(u.root.position) < 28)) return ['coming', 'Kuzeyden yeni Almanlar iniyor'];
    if (state.houseOurs && u.team === 'friendly' && state.time - state.turnedAt < 50 && (u.indoors || Math.hypot(u.root.position.x - HOUSE.x, u.root.position.z - HOUSE.z) < 14)) return ['taken', 'Çiftlik az önce alındı'];
    if (state.phase === 'turn' && u.team === 'friendly' && !u.targetPos && u.experience === 2) return ['smoke', 'Bir dakikalık sessizlik, son sigara'];
    if (state.phase === 'turn' && u.team === 'friendly' && !u.targetPos && !u.dig) return ['letter', 'Almanlar dönmeden bir satır yazacak'];
    if (u.suppression > 0.35) return ['fire', 'Makineli onu tarıyor'];
    if (u.hp < 50) return ['hurt', `Vuruldu, gücünün ${percent(u.hp / u.maxHp)} kadarı kaldı`];
    if (u.friendLostAt && !pal.fled && state.time - u.friendLostAt < 45) return ['grief', palWhy];
    if (u.kills >= 2 && state.time - u.lastKillAt < 30 && u.morale >= 55) return ['blood', `${u.kills} düşman vurdu, sonuncusu ${ago(u.lastKillAt)}`];
    if (state.time - u.ralliedAt < 15 && u.ralliedBy && u.morale >= MORALE_SHAKEN) return ['rallied', `${u.ralliedBy.name} onu ayağa kaldırdı`];
    if (u.alone) return ['alone', 'En yakın arkadaşı 11 metreden uzakta'];
    if (u.morale < 78 && (us >= 0.5 && us > them || u.squad && squadLeft <= 4)) return ['losing', u.squad && squadLeft <= 4 ? `Mangasından ${squadLeft} kişi kaldı` : `Birliğin ${percent(us)} kadarı gitti`];
    if (u.squad && !u.squad.leader && u !== u.squad.leader) return ['lost', u.squad.lost ? `${u.squad.lost.name} vuruldu, yerine geçen yok` : 'Başında komutan yok'];
    if (u.experience === 0 && (u.morale < 62 || u.firedAt < 0)) return ['green', u.firedAt < 0 ? 'İlk çatışması, daha hiç ateş etmedi' : 'İlk çatışması'];
    if (u.morale < MORALE_SHAKEN) return ['scared', u.cover ? 'Siperde ama siniri bozuk' : 'Açıkta kaldı'];
    if (them >= 0.5 && them > us) return ['winning', `Karşı tarafın ${percent(them)} kadarı gitti`];
    if (u.resting && u.firedAt > 0) return ['rest', 'Kendi siperinde'];
    if (u.team === 'friendly' && tankUnit && tankUnit.alive && u.root.position.distanceTo(tankUnit.root.position) < 7) return ['tank', 'Mark I hemen yanında'];
    if (u.morale >= 74) return ['ready', u.experience === 2 ? 'Kıdemli, bunu çok gördü' : u.nearLeader ? 'Komutanı yanında' : 'Arkadaşları yanında'];
    return ['tense', u.team === 'enemy' ? 'Sisin içinden ne çıkacağını bilmiyor' : 'Ne zaman emir gelecek diye bekliyor'];
}
// The mood most of a squad shares, if at least a third of it does
export function squadMood(squad) {
    const count = new Map(); for (const u of squad.men) if (u.alive && u.mood) count.set(u.mood[0], (count.get(u.mood[0]) || 0) + 1);
    const top = [...count].sort((a, b) => b[1] - a[1])[0], alive = squad.men.filter((u) => u.alive).length; return top && top[1] * 3 >= alive ? { ...MOODS[top[0]], n: top[1], alive } : null;
}

// His best friend fell. Those who still have their nerve want blood for it, the others go to pieces a little.
export function friendLost(u, lost) {
    u.friendLostAt = state.time; if (lost.fled) return;
    if (!u.panic && u.morale >= [86, 68, 45][u.experience]) { u.vengeance = 25; u.cheer(12); shoutFrom(u, [`${firstName(lost)}! Ulan sizi...`, `${firstName(lost)} gitti lan! Geberteceğim sizi!`], 'gold', true); }
    else { u.scare(14); shoutFrom(u, [`${firstName(lost)}! Hayır, hayır...`, `${firstName(lost)} vuruldu! Kalk oğlum!`], 'panic', true); }
}

export const pick = (list) => list[Math.floor(Math.random() * list.length)];

// What a soldier can hide behind right now: { label, bonus, hit } where hit is the share of shots that still find them
export function coverAt(u) {
    if (u.indoors) return u.atPost ? COVER_KIND.window : COVER_KIND.indoors;
    const x = u.root.position.x, z = u.root.position.z;
    if (Math.hypot(x - GUN_NEST.x, z - GUN_NEST.z) < GUN_NEST.r - 0.2) return COVER_KIND.nest;
    if (ownGun && ownGun.ready && Math.hypot(x - ownGun.at.x, z - ownGun.at.z) < 1.9) return COVER_KIND.gunpit;
    if (mortars.some((m) => m.ready && Math.hypot(x - m.at.x, z - m.at.z) < 2.1)) return COVER_KIND.mortarPit;
    if (tankUnit && u.team === 'friendly') {
        const d = Math.hypot(x - tankUnit.root.position.x, z - tankUnit.root.position.z);
        if (d < 4.6 && z > tankUnit.root.position.z - 1.5) return { label: tankUnit.alive ? 'Tankın arkasında' : 'Enkazın arkasında', bonus: 16, hit: 0.45 };
    }
    let best = null;
    for (const s of coverSpots) {
        if (s.side && s.side !== u.team) continue;
        if (Math.hypot(x - s.x, z - s.z) < 1.5 && (!best || s.kind.bonus > best.bonus)) best = s.kind;
    }
    return best;
}

export function findCoverSpot(u, maxDist) {
    const x = u.root.position.x, z = u.root.position.z, spots = [];
    if (tankUnit && !tankUnit.alive && u.team === 'friendly') for (const [ox, oz] of [[-1.5, 3.9], [0, 4.1], [1.5, 3.9], [-2.9, 2.6], [2.9, 2.6], [-3, 0.9], [3, 0.9]]) spots.push({ x: tankUnit.root.position.x + ox, z: tankUnit.root.position.z + oz });
    for (const s of coverSpots) if (!s.side || s.side === u.team) spots.push(s);
    let best = null, bestD = maxDist;
    for (const s of spots) {
        const d = Math.hypot(x - s.x, z - s.z);
        if (d >= bestD) continue;
        if (units.some(o => o !== u && o.alive && o.type === 'infantry' && (Math.hypot(o.root.position.x - s.x, o.root.position.z - s.z) < 0.8 || (o.targetPos && Math.hypot(o.targetPos.x - s.x, o.targetPos.z - s.z) < 0.8) || (o.drill && o.drill.spot && Math.hypot(o.drill.spot.x - s.x, o.drill.spot.z - s.z) < 0.8)))) continue;
        best = s; bestD = d;
    }
    return best ? new THREE.Vector3(best.x, 0, best.z) : null;
}

// Finds the closest free cover spot (crater, wall, sandbag, trench) within rifle range of a target
export function findAttackCoverSpot(u, targetPos, maxRange = RIFLE_RANGE - 1.5) {
    const ux = u.root.position.x, uz = u.root.position.z;
    const spots = [];
    if (tankUnit && !tankUnit.alive && u.team === 'friendly') {
        for (const [ox, oz] of [[-1.5, 3.9], [0, 4.1], [1.5, 3.9], [-2.9, 2.6], [2.9, 2.6]]) {
            spots.push({ x: tankUnit.root.position.x + ox, z: tankUnit.root.position.z + oz });
        }
    }
    for (const s of coverSpots) if (!s.side || s.side === u.team) spots.push(s);
    let best = null, bestScore = Infinity;
    for (const s of spots) {
        const toTarget = Math.hypot(targetPos.x - s.x, targetPos.z - s.z);
        if (toTarget > maxRange || toTarget < 4.5) continue;
        const fromMe = Math.hypot(ux - s.x, uz - s.z);
        if (fromMe > 24) continue;
        if (units.some(o => o !== u && o.alive && o.type === 'infantry' && (
            Math.hypot(o.root.position.x - s.x, o.root.position.z - s.z) < 0.85 ||
            (o.targetPos && Math.hypot(o.targetPos.x - s.x, o.targetPos.z - s.z) < 0.85) ||
            (o.drill && o.drill.spot && Math.hypot(o.drill.spot.x - s.x, o.drill.spot.z - s.z) < 0.85)
        ))) continue;
        const score = fromMe + toTarget * 0.25;
        if (score < bestScore) { bestScore = score; best = s; }
    }
    return best ? new THREE.Vector3(best.x, 0, best.z) : null;
}

// For the garrison: the nearest free window, one that looks towards the attackers if there is one
export function freeWindow(u, maxDist) {
    const p = u.root.position, foe = u.nearestEnemy ? u.nearestEnemy.root.position : { x: 0, z: 10 }; let best = null, score = Infinity;
    for (const s of HOUSE.windows) {
        if (s.user) continue; const d = Math.hypot(s.x - p.x, s.z - p.z); if (d > maxDist) continue;
        const dx = foe.x - s.x, dz = foe.z - s.z, v = d + ((dx * s.nx + dz * s.nz) / (Math.hypot(dx, dz) || 1) < 0.4 ? 9 : 0) + s.level * 1.5; if (v < score) { score = v; best = s; }
    }
    return best;
}
// A window or a piece of cover from which at least one attacker can be seen and shot at
export function placeWithView(u) {
    const p = u.root.position, foes = units.filter((o) => o.team !== u.team && o.alive && !o.surrendered); let best = null, bestD = 22;
    const taken = (s) => s.user || units.some((o) => o !== u && o.alive && o.type === 'infantry' && !o.indoors && Math.hypot(o.root.position.x - s.x, o.root.position.z - s.z) < 0.9);
    for (const s of [...HOUSE.windows, ...coverSpots]) {
        if (s.side && s.side !== u.team || s.z > -12) continue; const d = Math.hypot(s.x - p.x, s.z - p.z) + (s.level === undefined ? 3 : 0); if (d >= bestD || d < 1) continue;
        const view = foes.some((o) => { const q = o.root.position, dx = q.x - s.x, dz = q.z - s.z, far = Math.hypot(dx, dz); return far < RIFLE_RANGE - 1 && far > 3 && !o.indoors && (s.level === undefined ? clearLine(s.x, s.z, q.x, q.z, 0) : (dx * s.nx + dz * s.nz) / far > 0.4); });
        if (view && !taken(s)) { best = s; bestD = d; }
    }
    return best;
}

export const squadOf = (team) => units.filter(u => u.team === team && u.type === 'infantry');
export const lossShare = (team) => { const all = squadOf(team); return all.length ? all.filter(u => !u.alive).length / all.length : 0; };
export const lossStage = (share) => LOSS_STAGES.reduce((n, s, i) => share >= s.at - 1e-6 ? i + 1 : n, 0);

export function shoutFrom(u, list, style, must = false) {
    if (!units.includes(u)) return;
    if (list !== SHOUTS.alone && !sfx.tooSoon('voices', 0.72)) {
        const isWarn = list === SHOUTS.contact?.friendly || list === SHOUTS.contact?.enemy || list === SHOUTS.bombSeen || list === SHOUTS.mgProne || list === SHOUTS.mgCover || list === SHOUTS.mgTank || list === SHOUTS.leaderLost || list === SHOUTS.tankLost || list === SHOUTS.tankTerror;
        const mood = style === 'panic' ? 'panic' : isWarn ? 'warning' : 'order';
        const pitch = (u.voicePitch || 1) * (u.team === 'enemy' ? 0.94 : 1);
        sfx.playShout(u.root.position, pitch, style === 'panic' ? 0.85 : isWarn ? 0.82 : 0.72, mood);
    }
    spawnBark(u.root.position, pick(list), style || u.team, u, must);
}

// Someone on this side died or ran: the men who saw it are shaken, and passing 50, 60 and 70 percent losses scares everyone at once
export function onSquadLoss(lost, witnessShock = 9) {
    const mates = squadOf(lost.team).filter(u => u.alive), wasLeader = lost.rankLevel > 0 || lost.isLeader;
    for (const u of mates) {
        const d = u.root.position.distanceTo(lost.root.position);
        if (d < 11) u.scare(witnessShock * (wasLeader ? 1.7 : 1) * (1 - d / 22));
    }
    for (const u of units) if (u.alive && u.type === 'infantry' && u.team !== lost.team && u.root.position.distanceTo(lost.root.position) < 27) u.cheer(1.6);
    if (wasLeader && mates.length) shoutFrom(pick(mates), SHOUTS.leaderLost);
    if (lost.friend && lost.friend.alive && !lost.friend.surrendered) friendLost(lost.friend, lost);
    const stage = lossStage(lossShare(lost.team));
    if (stage > state.lossStage[lost.team]) {
        state.lossStage[lost.team] = stage;
        for (const u of mates) u.scare(LOSS_STAGES[stage - 1].shock);
        if (mates.length) shoutFrom(pick(mates), SHOUTS.loss[stage - 1], 'panic');
        if (lost.team === 'friendly') showToast(LOSS_STAGES[stage - 1].toast, 3600);
    }
}

// A side that has nobody left able to fight has lost, even if some of them still breathe. Without this a few frozen men would hold up the battle forever.
export function checkRout(dt) {
    if (state.battleEnded) return;
    for (const team of ['friendly', 'enemy']) {
        const left = squadOf(team).filter(u => u.alive);
        const beaten = left.length > 0 && left.every(u => u.panic && u.panic !== 'blaze') && !(team === 'friendly' && tankUnit && tankUnit.alive);
        state.routTimer[team] = beaten ? state.routTimer[team] + dt : 0;
        if (state.routTimer[team] > 6) {
            left.forEach((u, i) => { u.surrender(); if (i < 2) shoutFrom(u, SHOUTS.surrender, 'panic'); });
            updateHUD();
            if (team === 'enemy' && state.phase === 'assault') { beginTurn(); return; }
            if (team === 'enemy' && (state.phase === 'turn' || state.phase === 'counter')) return;
            endBattle(team === 'enemy', true); return;
        }
    }
}

// =========================================================================
// 8C. INFANTRY: MODEL, POSES, SOLDIER
// =========================================================================
export const SOLDIER_COLORS = {
    friendly: { coat: 0x8b8159, dark: 0x6d6546, helmet: 0x666a48, strap: 0x9a8a5f, pack: 0x766b45, legs: 0x7d7350 },
    enemy:    { coat: 0x66747a, dark: 0x4f5b60, helmet: 0x4a555b, strap: 0x3a2c20, pack: 0x5a4a38, legs: 0x59666b }
};
export const soldierMat = withSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.04 }), 0.3, { moving: true });
export const bayonetSteelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.15, emissive: 0x38bdf8, emissiveIntensity: 0.25 });

export const boxPart = (w, h, d, hex, ...at) => paintedPart(new THREE.BoxGeometry(w, h, d), hex, ...at);

// Every body part is one merged mesh in vertex colours, so all soldiers share a single material
export function buildSoldierParts(team) {
    const c = SOLDIER_COLORS[team], skin = 0xd6b192, boot = 0x2a1f18, wood = 0x5a3d26, steel = 0x59636b, allied = team === 'friendly';
    const torso = [
        boxPart(0.42, 0.42, 0.25, c.coat, 0, 0.33, 0), boxPart(0.38, 0.14, 0.24, c.coat, 0, 0.10, 0),
        boxPart(0.45, 0.24, 0.29, c.dark, 0, -0.05, 0), boxPart(0.43, 0.055, 0.28, c.strap, 0, 0.09, 0),
        boxPart(0.20, 0.07, 0.20, c.dark, 0, 0.56, 0),
        boxPart(0.045, 0.44, 0.27, c.strap, -0.12, 0.33, 0), boxPart(0.045, 0.44, 0.27, c.strap, 0.12, 0.33, 0),
        boxPart(0.12, 0.10, 0.07, c.strap, -0.12, 0.13, 0.15), boxPart(0.12, 0.10, 0.07, c.strap, 0.12, 0.13, 0.15),
        boxPart(0.30, 0.32, 0.14, c.pack, 0, 0.34, -0.19),
        paintedPart(new THREE.CylinderGeometry(0.07, 0.07, 0.38, 7), c.dark, 0, 0.53, -0.20, 0, Math.PI / 2)
    ];
    torso.push(allied ? boxPart(0.16, 0.18, 0.08, c.pack, 0.16, 0.02, -0.17) : paintedPart(new THREE.CylinderGeometry(0.065, 0.065, 0.24, 8), 0x46504a, 0.16, 0.0, -0.18));
    const head = [paintedPart(new THREE.SphereGeometry(0.125, 9, 8), skin, 0, 0.13, 0.01), boxPart(0.13, 0.09, 0.12, skin, 0, 0.03, 0), boxPart(0.04, 0.05, 0.04, 0xc99f80, 0, 0.12, 0.14)];
    if (allied) head.push(
        paintedPart(new THREE.CylinderGeometry(0.225, 0.245, 0.03, 14), c.helmet, 0, 0.20, 0), paintedPart(new THREE.SphereGeometry(0.16, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), c.helmet, 0, 0.205, 0));
    else head.push(
        paintedPart(new THREE.SphereGeometry(0.168, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), c.helmet, 0, 0.17, 0), paintedPart(new THREE.CylinderGeometry(0.17, 0.205, 0.10, 12), c.helmet, 0, 0.13, -0.015), boxPart(0.24, 0.025, 0.09, c.helmet, 0, 0.16, 0.17));
    return {
        torso: mergeGeometries(torso), head: mergeGeometries(head),
        upperArm: mergeGeometries([boxPart(0.13, 0.30, 0.14, c.coat, 0, -0.13, 0)]),
        foreArm: mergeGeometries([boxPart(0.11, 0.24, 0.12, c.coat, 0, -0.10, 0), boxPart(0.085, 0.09, 0.09, skin, 0, -0.25, 0)]),
        thigh: mergeGeometries([boxPart(0.17, 0.33, 0.19, c.legs, 0, -0.14, 0)]),
        shin: mergeGeometries([boxPart(0.13, 0.26, 0.14, allied ? c.strap : boot, 0, -0.12, 0), boxPart(0.145, 0.09, 0.25, boot, 0, -0.275, 0.04)]),
        rifle: mergeGeometries([
            boxPart(0.045, 0.075, 0.62, wood, 0, 0, 0.16), boxPart(0.045, 0.13, 0.20, wood, 0, -0.045, -0.22),
            paintedPart(new THREE.CylinderGeometry(0.016, 0.018, 0.50, 6), steel, 0, 0.03, 0.60, Math.PI / 2), boxPart(0.10, 0.02, 0.02, steel, -0.04, 0.03, -0.02)
        ]),
        shovel: mergeGeometries([paintedPart(new THREE.CylinderGeometry(0.02, 0.02, 0.85, 6), wood, 0, 0, 0.18, Math.PI / 2), boxPart(0.13, 0.025, 0.03, wood, 0, 0, -0.25), boxPart(0.21, 0.025, 0.27, 0x8d979e, 0, -0.01, 0.72)])
    };
}
export const SOLDIER_PARTS = { friendly: buildSoldierParts('friendly'), enemy: buildSoldierParts('enemy') };

// All soldiers of a side are drawn together, one instanced mesh per body part. The bones of each man are plain objects outside the scene;
// once a frame their places are copied here. Forty men cost fewer draw calls this way than ten did as separate meshes.
export const SQUAD_MAX = { friendly: 56, enemy: 48 };
export const bayonetGeo = new THREE.BoxGeometry(0.025, 0.04, 0.48);
export class SoldierCrowd {
    constructor(team) {
        const p = SOLDIER_PARTS[team]; this.size = SQUAD_MAX[team]; this.used = 0; this.meshes = {};
        for (const [key, geometry, copies, material] of [['torso', p.torso, 1], ['head', p.head, 1], ['upperArm', p.upperArm, 2], ['foreArm', p.foreArm, 2], ['thigh', p.thigh, 2], ['shin', p.shin, 2], ['rifle', p.rifle, 1], ['shovel', p.shovel, 1], ['bayonet', bayonetGeo, 1, bayonetSteelMat]]) {
            const m = new THREE.InstancedMesh(geometry, material || soldierMat, this.size * copies);
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = true; m.frustumCulled = false; m.count = 0; m.userData.copies = copies; scene.add(m); this.meshes[key] = m;
        }
    }
    take() { const slot = this.used++; for (const m of Object.values(this.meshes)) m.count = this.used * m.userData.copies; return slot; }
    place(slot, key, copy, matrix) { const m = this.meshes[key]; m.setMatrixAt(slot * m.userData.copies + copy, matrix); }
    flush() { for (const m of Object.values(this.meshes)) m.instanceMatrix.needsUpdate = true; }
    reset() { this.used = 0; for (const m of Object.values(this.meshes)) m.count = 0; }
}
export const crowds = { friendly: new SoldierCrowd('friendly'), enemy: new SoldierCrowd('enemy') };
export const SOLDIER_HITBOX = new THREE.BoxGeometry(0.9, 1.8, 0.9), HIDDEN = new THREE.MeshBasicMaterial({ visible: false });

// A pose is a row of numbers, so two poses can be blended. Lengths in world units, angles in radians, hands relative to the torso.
// Legs: negative thigh swings forward, positive shin folds back. grip 1: the hand holds the rifle, 0: it goes to (hx, hy, hz).
export const POSE_KEYS = ['hip', 'torso', 'head', 'thL', 'thR', 'shL', 'shR', 'rx', 'ry', 'rz', 'rPitch', 'rYaw', 'gripL', 'gripR', 'hLx', 'hLy', 'hLz', 'hRx', 'hRy', 'hRz'];
export const K = Object.fromEntries(POSE_KEYS.map((k, i) => [k, i]));
export const STAND = { hip: 0.62, torso: 0.04, head: 0, thL: 0.03, thR: -0.06, shL: 0.02, shR: 0.06, rx: -0.10, ry: 0.86, rz: 0.24, rPitch: 0.32, rYaw: 0.5, gripL: 1, gripR: 1, hLx: 0.3, hLy: 0.05, hLz: 0.1, hRx: -0.3, hRy: 0.05, hRz: 0.1 };
export const pose = (changes) => { const p = { ...STAND, ...changes }; return Float32Array.from(POSE_KEYS, (k) => p[k]); };
export const POSES = {
    stand: pose({}),
    aim: pose({ hip: 0.60, torso: 0.10, head: 0.08, thL: -0.32, shL: 0.22, thR: 0.25, shR: 0.12, rx: -0.10, ry: 1.13, rz: 0.24, rPitch: 0, rYaw: 0 }),
    kneel: pose({ hip: 0.37, torso: 0.12, head: 0.06, thL: -1.45, shL: 1.42, thR: 0.20, shR: 1.38, rx: -0.10, ry: 0.89, rz: 0.24, rPitch: 0, rYaw: 0 }),
    run: pose({ hip: 0.60, torso: 0.26, head: -0.12, rx: -0.04, ry: 0.84, rz: 0.30, rPitch: -0.15, rYaw: 0.75 }),
    charge: pose({ hip: 0.58, torso: 0.36, head: -0.22, rx: -0.20, ry: 0.84, rz: 0.36, rPitch: -0.02, rYaw: 0.05 }),
    flee: pose({ hip: 0.60, torso: 0.42, head: -0.25, rx: -0.36, ry: 0.55, rz: 0.10, rPitch: 0.15, rYaw: 0, gripL: 0, hLx: 0.27, hLy: 0.28, hLz: 0.28 }),
    freeze: pose({ hip: 0.52, torso: 0.38, head: 0.38, thL: -0.62, shL: 0.95, thR: -0.42, shR: 0.80, rx: -0.03, ry: 0.55, rz: 0.24, rPitch: -1.42, rYaw: 0 }),
    cower: pose({ hip: 0.17, torso: 0.62, head: 0.75, thL: -2.25, shL: 2.15, thR: -2.05, shR: 2.0, rx: -0.44, ry: 0.06, rz: 0.10, rPitch: 0, rYaw: 0.5, gripL: 0, gripR: 0, hLx: 0.11, hLy: 0.80, hLz: 0.16, hRx: -0.11, hRy: 0.80, hRz: 0.16 }),
    rally: pose({ torso: 0.02, head: -0.05, thL: -0.25, shL: 0.1, thR: 0.2, rx: -0.34, ry: 0.72, rz: 0.14, rPitch: -0.9, rYaw: 0, gripL: 0, hLx: 0.34, hLy: 0.98, hLz: 0.12 }),
    throwing: pose({ torso: -0.18, thL: -0.5, shL: 0.3, thR: 0.35, rx: 0.16, ry: 0.72, rz: 0.2, rPitch: 0.3, gripR: 0, hRx: -0.36, hRy: 0.90, hRz: -0.22 }),
    prone: pose({ hip: 0.15, torso: 1.36, head: -1.12, thL: 1.50, thR: 1.66, shL: 0.06, shR: 0.10, rx: -0.10, ry: 0.30, rz: 0.70, rPitch: 0, rYaw: 0 }),
    digDown: pose({ hip: 0.52, torso: 0.72, head: -0.1, thL: -0.75, shL: 0.7, thR: 0.15, shR: 0.35, rx: 0.02, ry: 0.52, rz: 0.42, rPitch: 0.75, rYaw: 0.1 }),
    digUp: pose({ hip: 0.58, torso: 0.30, head: 0.0, thL: -0.55, shL: 0.45, thR: 0.2, shR: 0.3, rx: -0.14, ry: 0.86, rz: 0.36, rPitch: -0.35, rYaw: -0.55 }),
    sneak: pose({ hip: 0.47, torso: 0.55, head: -0.30, rx: -0.04, ry: 0.66, rz: 0.36, rPitch: -0.1, rYaw: 0.55 }),
    gunner: pose({ hip: 0.33, torso: 0.20, head: 0.02, thL: -1.30, shL: 1.30, thR: -0.5, shR: 1.75, rx: 0.18, ry: 0.55, rz: -0.25, rPitch: -1.3, rYaw: 0, gripL: 0, gripR: 0, hLx: 0.09, hLy: 0.42, hLz: 0.40, hRx: -0.09, hRy: 0.42, hRz: 0.40 }),
    loader: pose({ hip: 0.33, torso: 0.34, head: 0.12, thL: -1.45, shL: 1.42, thR: 0.1, shR: 1.45, rx: 0.1, ry: 0.6, rz: -0.24, rPitch: -1.35, rYaw: 0, gripL: 0, gripR: 0, hLx: 0.16, hLy: 0.30, hLz: 0.44, hRx: -0.02, hRy: 0.22, hRz: 0.42 }),
    loaderReach: pose({ hip: 0.30, torso: 0.66, head: 0.2, thL: -1.45, shL: 1.42, thR: 0.1, shR: 1.45, rx: 0.1, ry: 0.6, rz: -0.24, rPitch: -1.35, rYaw: 0, gripL: 0, gripR: 0, hLx: 0.20, hLy: 0.10, hLz: 0.42, hRx: -0.2, hRy: 0.02, hRz: 0.36 }),
    startled: pose({ hip: 0.50, torso: -0.16, head: -0.14, thL: -0.9, shL: 0.95, thR: -0.1, shR: 0.7, rx: 0.1, ry: 0.6, rz: -0.24, rPitch: -1.35, rYaw: 0, gripL: 0, gripR: 0, hLx: 0.36, hLy: 0.62, hLz: 0.28, hRx: -0.36, hRy: 0.62, hRz: 0.28 }),
    surrender: pose({ hip: 0.35, torso: 0.02, head: 0.3, thL: 0, thR: 0, shL: 1.45, shR: 1.45, rx: -0.55, ry: 0.06, rz: 0.35, rPitch: 0, rYaw: 1.2, gripL: 0, gripR: 0, hLx: 0.33, hLy: 0.98, hLz: 0.05, hRx: -0.33, hRy: 0.98, hRz: 0.05 }),
    dead: pose({ hip: 0.60, torso: 0.05, head: 0.15, thL: -0.35, shL: 0.7, thR: 0.15, shR: 0.25, rx: -0.55, ry: 0.5, rz: 0.12, rPitch: 0, rYaw: 0.9, gripL: 0, gripR: 0, hLx: 0.48, hLy: 0.66, hLz: 0.05, hRx: -0.42, hRy: 0.20, hRz: 0.10 })
};
export const ARM_UPPER = 0.27, ARM_FORE = 0.28, DOWN = new THREE.Vector3(0, -1, 0);
export const ikA = new THREE.Vector3(), ikT = new THREE.Vector3(), ikDir = new THREE.Vector3(), ikPole = new THREE.Vector3(), ikE = new THREE.Vector3(), gripPoint = new THREE.Vector3();

export class InfantrySoldier {
    constructor(id, team, name, x, z, experience = 1) {
        this.id = id; this.type = 'infantry'; this.team = team;
        this.name = name;
        this.regiment = team === 'friendly' ? '4th Royal Fusiliers' : '112th Baden Infantry';
        this.rankLevel = 0; // 0: Private, 1: Corporal (Onbaşı), 2: Sergeant (Çavuş)
        this.experience = experience; // 0: recruit, 1: has seen the front, 2: veteran
        this.isLeader = false;        // the garrison's sergeant, who can rally like a promoted soldier
        this.maxHp = 100; this.hp = 100; this.kills = 0;
        this.alive = true; this.selected = false; this.fled = false; this.surrendered = false;
        this.stateLabel = team === 'enemy' ? 'Siperde' : 'Bekliyor';

        this.morale = EXPERIENCE[experience].base + 8; this.moraleTarget = this.morale; this.routed = false;
        this.moraleFactors = []; this.cover = null; this.alone = false; this.nearLeader = false;
        this.panic = null; this.panicTime = 0; this.panicGoal = null;
        this.thinkTimer = Math.random() * 0.4; this.rallyCD = 2 + Math.random() * 2; this.gestureTimer = 0;
        this.boltTimer = 0; this.breathTimer = Math.random() * 3; this.throwCD = 5 + Math.random() * 8; this.throwTimer = 0; this.settleTimer = 0; this.aloneShoutCD = 0; this.ralliedAt = -99;

        this.root = new THREE.Group();
        this.root.position.set(x, getTerrainHeight(x, z), z);
        this.root.rotation.y = team === 'friendly' ? Math.PI : 0;
        scene.add(this.root);
        this.buildBody();

        this.fallingBack = false; // running back to his own trench on the player's order
        [this.age, this.home, this.trade] = [25, '', '']; this.friend = null; // the man he joined up with
        this.mood = null; this.friendLostAt = 0; this.vengeance = 0; this.lastKillAt = -99; this.ralliedBy = null;
        this.post = null; this.orderLag = 0; // his place in the last order, and how long before he moves
        this.squad = null;  // one of the three squads, for the attackers
        this.auraColor = 0; // ring of a squad leader

        // Floating Rank Chevron Badge, and the badge that shows how a shaken soldier is doing
        this.rankSprite = new THREE.Sprite(leaderBadgeMats[0][1]);
        this.rankSprite.scale.set(1.2, 1.5, 1);
        this.rankSprite.position.y = 2.9;
        this.rankSprite.visible = false;
        this.root.add(this.rankSprite);
        this.moraleSprite = new THREE.Sprite(moraleBadgeMats.shaken);
        this.moraleSprite.scale.set(0.62, 0.62, 1); this.moraleSprite.visible = false;
        this.root.add(this.moraleSprite);

        this.hitbox = new THREE.Mesh(SOLDIER_HITBOX, HIDDEN);
        this.hitbox.position.y = 0.9; this.hitbox.userData.unit = this;
        this.root.add(this.hitbox); unitHitboxes.push(this.hitbox);

        this.attacker = false; this.role = null; this.atGun = false; // machine gun team: gunner, loader, carrier
        this.indoors = false; this.level = null; this.claim = this.atPost = null; this.path = null; // the floor of the house he is on, and the window that is his
        this.nearestEnemy = this.target = null; this.scanIn = Math.random() * 0.25; this.lastSeen = 0; this.postIn = 2 + Math.random() * 2;
        this.suppression = 0; this.drill = null; this.drillGrace = 0; this.crawl = 0; this.hunt = false;
        this.dig = null; this.digRest = 0; // the work he was told to dig, and how long he is left alone after another order
        this.bombs = team === 'friendly' ? MILLS.carried : 0; this.bombOrder = null;
        this.targetPos = null; this.focusTarget = null;
        this.fireCD = 0.5 + Math.random() * 1.2;
        this.meleeCD = 0; this.recoilTimer = 0; this.firedAt = -99;
        this.bayonetActive = false; this.bayonetTimer = 0;
        this.flinchTimer = 0; this.deathProgress = 0;
        this.barkCD = 2 + Math.random() * 16;
        this.voicePitch = 0.80 + Math.random() * 0.42;
    }

    buildBody() {
        this.crowd = crowds[this.team]; this.slot = this.crowd.take(); this.bones = []; this.settled = 0;
        const bone = (key, copy, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); this.bones.push([key, copy, o]); return o; };
        this.frame = new THREE.Object3D(); // stands where the root stands, but outside the scene
        this.bodyRig = new THREE.Group(); this.frame.add(this.bodyRig);
        this.hips = new THREE.Group(); this.bodyRig.add(this.hips);
        this.torso = bone('torso', 0, this.hips);
        this.head = bone('head', 0, this.torso, 0, 0.58, 0.01);
        this.armL = [bone('upperArm', 0, this.torso), bone('foreArm', 0, this.torso)];
        this.armR = [bone('upperArm', 1, this.torso), bone('foreArm', 1, this.torso)];
        this.legL = bone('thigh', 0, this.hips, 0.105, 0.0, 0); this.shinL = bone('shin', 0, this.legL, 0, -0.30, 0);
        this.legR = bone('thigh', 1, this.hips, -0.105, 0.0, 0); this.shinR = bone('shin', 1, this.legR, 0, -0.30, 0);

        // Articulated Rifle + Gleaming Steel Bayonet
        this.rifleGroup = new THREE.Group(); this.rifleBone = bone('rifle', 0, this.rifleGroup);
        this.bayonetBlade = bone('bayonet', 0, this.rifleGroup, 0, 0.01, 1.06); this.bayonetBlade.visible = false; this.shovelBone = bone('shovel', 0, this.rifleGroup); this.shovelBone.visible = false;
        this.bodyRig.add(this.rifleGroup);

        this.poseName = 'stand'; this.poseNow = POSES.stand.slice(); this.gait = 0; this.tremble = 0;
        this.stridePhase = Math.random() * 6.28; this.idlePhase = Math.random() * 6.28;
        this.fall = null;
    }

    // Copies the bones into the crowd. A man who has lain still for a while keeps the place he has.
    drawBody() {
        if (this.settled > 1.5) return;
        this.frame.position.copy(this.root.position); this.frame.rotation.y = this.root.rotation.y; this.frame.updateMatrixWorld(true);
        for (const [key, copy, o] of this.bones) this.crowd.place(this.slot, key, copy, o && this.root.visible && o.visible ? o.matrixWorld : GONE);
        if (!this.root.visible) this.settled = 9;
    }

    // Two-bone arm: shoulder, elbow bent down and outwards, hand on the target (all in torso space)
    placeArm(arm, side, tx, ty, tz) {
        ikA.set(side * 0.24, 0.48, 0); ikT.set(tx, ty, tz); ikDir.subVectors(ikT, ikA);
        const d = THREE.MathUtils.clamp(ikDir.length(), 0.08, ARM_UPPER + ARM_FORE - 0.004); ikDir.normalize();
        const along = (ARM_UPPER * ARM_UPPER + d * d - ARM_FORE * ARM_FORE) / (2 * d), out = Math.sqrt(Math.max(0, ARM_UPPER * ARM_UPPER - along * along));
        ikPole.set(side * 0.7, -1, -0.25); ikPole.addScaledVector(ikDir, -ikPole.dot(ikDir)).normalize();
        ikE.copy(ikA).addScaledVector(ikDir, along).addScaledVector(ikPole, out);
        arm[0].position.copy(ikA); arm[1].position.copy(ikE);
        ikT.copy(ikA).addScaledVector(ikDir, d).sub(ikE).normalize(); arm[1].quaternion.setFromUnitVectors(DOWN, ikT);
        ikE.sub(ikA).normalize(); arm[0].quaternion.setFromUnitVectors(DOWN, ikE);
    }

    applyPose(dt, name, moving = false, stride = 0.6) {
        const goal = POSES[name], p = this.poseNow, k = 1 - Math.exp(-dt * (name === 'dead' ? 7 : 11));
        for (let i = 0; i < p.length; i++) p[i] += (goal[i] - p[i]) * k;
        this.poseName = name;
        this.gait += ((moving ? 1 : 0) - this.gait) * (1 - Math.exp(-dt * 10));
        const g = this.gait, s = Math.sin(this.stridePhase), c = Math.cos(this.stridePhase), calm = 1 - g;
        this.legL.rotation.x = p[K.thL] * calm - g * (s * stride + 0.12); this.shinL.rotation.x = p[K.shL] * calm + g * (0.18 + Math.max(0, c) * stride * 1.5);
        this.legR.rotation.x = p[K.thR] * calm + g * (s * stride - 0.12); this.shinR.rotation.x = p[K.shR] * calm + g * (0.18 + Math.max(0, -c) * stride * 1.5);

        if (name === 'prone' && this.crawl) { const w = Math.sin(this.stridePhase) * 0.3; this.legL.rotation.x -= Math.max(0, w) * 1.4; this.legR.rotation.x += Math.min(0, w) * 1.4; this.shinL.rotation.x += Math.max(0, w) * 2.6; this.shinR.rotation.x -= Math.min(0, w) * 2.6; }
        const breath = Math.sin(state.time * 2.1 + this.idlePhase), shake = this.tremble ? Math.sin(state.time * 47 + this.idlePhase) * this.tremble : 0;
        const hip = p[K.hip] + g * (Math.abs(c) * 0.07 - 0.03), kick = this.recoilTimer > 0 && !this.bayonetActive ? 1 : 0;
        let pitch = p[K.torso] + breath * 0.012 - kick * 0.07 - (this.flinchTimer > 0 ? 0.35 : 0);
        this.hips.position.set(shake * 0.012, hip, 0); this.hips.rotation.y = g * s * 0.12;
        this.torso.rotation.set(pitch, -g * s * 0.2, shake * 0.05);
        this.head.rotation.set(p[K.head] + shake * 0.06, this.alive && !this.panic && !moving ? Math.sin(state.time * 0.7 + this.idlePhase) * 0.18 : 0, 0);

        const bolt = this.boltTimer > 0.1 && this.boltTimer < 0.55 && this.alive && !this.panic ? Math.sin((0.55 - this.boltTimer) / 0.45 * Math.PI) : 0; // working the bolt after a shot
        const lunge = this.recoilTimer > 0 && this.bayonetActive ? 0.34 : 0;
        this.rifleGroup.position.set(p[K.rx] + shake * 0.01, p[K.ry] + (hip - p[K.hip]) + breath * 0.006, p[K.rz] + lunge - kick * 0.09);
        this.rifleGroup.rotation.set(p[K.rPitch] - kick * 0.06 - bolt * 0.16, p[K.rYaw], bolt * 0.25);

        const cp = Math.cos(pitch), sp = Math.sin(pitch), swing = g * s * 0.16;
        const hand = (arm, side, grip, hx, hy, hz, along) => {
            gripPoint.set(0, -0.03, along).applyEuler(this.rifleGroup.rotation).add(this.rifleGroup.position); gripPoint.y -= hip;
            const gy = gripPoint.y * cp + gripPoint.z * sp, gz = -gripPoint.y * sp + gripPoint.z * cp; // body space to leaning torso space
            this.placeArm(arm, side, hx + (gripPoint.x - hx) * grip, hy + (gy - hy) * grip, hz + (gz - hz) * grip);
        };
        const wave = name === 'rally' ? Math.sin(state.time * 13) * 0.13 : 0;
        hand(this.armL, 1, p[K.gripL], p[K.hLx], p[K.hLy] + wave, p[K.hLz] - swing * 1.6, 0.30);
        hand(this.armR, -1, p[K.gripR], p[K.hRx], p[K.hRy], p[K.hRz] + swing * 1.6, -0.06 - bolt * 0.16);
    }

    getRankTitle() {
        const exp = EXPERIENCE[this.experience].label;
        if (this.role) return `${{ gunner: 'Makineli nişancısı', loader: 'Şeritçi', carrier: 'Cephaneci', mortarGunner: 'Havan nişancısı', mortarLoader: 'Havan doldurucusu' }[this.role]} · ${exp}`;
        if (this.team === 'enemy') return this.isLeader ? 'Çavuş (Unteroffizier)' : `Er (Schütze) · ${exp}`;
        if (this.rankLevel === 2) return `Çavuş (Sergeant) · ${exp}`;
        if (this.rankLevel === 1) return `Onbaşı (Corporal) · ${exp}`;
        return `Er (Private) · ${exp}`;
    }

    // Puts him at the head of his squad. At the start of a battle it is simply so; in battle the others see it happen.
    takeCommand(rank, inBattle = true) {
        if (!this.alive || !this.squad) return false;
        const more = RANK_BONUS[rank] - RANK_BONUS[this.rankLevel]; this.maxHp += more; this.hp = Math.min(this.maxHp, this.hp + more);
        this.rankLevel = rank; this.squad.leader = this; this.squad.leaderless = 0;
        this.rankSprite.material = leaderBadgeMats[this.squad.no - 1][rank]; this.rankSprite.visible = true; this.auraColor = this.squad.color;
        if (!inBattle) return true;
        this.cheer(35); this.rallyCD = Math.min(this.rallyCD, 1);
        for (const u of this.squad.men) if (u !== this && u.alive && u.root.position.distanceTo(this.root.position) < 14) u.cheer(8);
        sfx.playPromotionChime(); shoutFrom(this, SHOUTS.takeCommand, 'gold', true);
        updateHUD();
        return true;
    }

    startBayonetCharge() {
        if (!this.alive) return false;
        this.cheer(16); // the whistle carries everyone a little
        if (this.panic) { if (Math.random() < 0.5) shoutFrom(this, SHOUTS.refuse, 'panic'); return false; }
        this.bayonetActive = true; this.drill = this.bombOrder = this.dig = null; this.hunt = this.fallingBack = false; this.release();
        this.bayonetTimer = 9.0; this.post = null;
        this.bayonetBlade.visible = true;
        this.targetPos = null;
        this.focusTarget = null;
        return true;
    }

    stopBayonetCharge() { this.bayonetActive = false; this.bayonetBlade.visible = false; }

    takeDamage(dmg, attacker) {
        if (!this.alive || this.surrendered) return;
        this.hp -= dmg;
        this.flinchTimer = 0.16;
        if (this.hp > 0) {
            if (Math.random() < 0.65) sfx.playPain(this.root.position, false, this.voicePitch);
            this.scare(5 + dmg * 0.12);
            return;
        }
        this.hp = 0;
        sfx.playPain(this.root.position, true, this.voicePitch);
        if (Math.random() < 0.72) { this.wound(); return; }
        if (attacker) { attacker.kills = (attacker.kills || 0) + 1; attacker.lastKillAt = state.time; if (attacker.cheer) attacker.cheer(5); }
        if (this.team === 'enemy' && attacker && attacker.type === 'infantry' && Math.random() < 0.3) shoutFrom(attacker, SHOUTS.kill);
        this.fall = pick([[-1, 0], [1, 0], [-0.9, 0.5], [0.3, 1], [0.3, -1]]); // which way the body drops: pitch, roll
        this.leaveFight();
    }

    wound() {
        this.wounded = true; this.rescued = false; this.carrier = null;
        this.fall = pick([[-1, 0], [1, 0], [-0.9, 0.5], [0.3, 1], [0.3, -1]]);
        this.leaveFight(); this.stateLabel = 'Yaralı';
    }

    // Dead or gone: out of the selection and the count, then the others react
    leaveFight() {
        this.alive = false; this.selected = false; this.panic = null; this.tremble = 0; this.atGun = false; this.drill = this.bombOrder = this.dig = null; this.release();
        this.stopBayonetCharge();
        state.selectedUnits.delete(this);
        this.moraleSprite.visible = this.rankSprite.visible = false;
        if (this.squad && this.squad.leader === this) this.squad.loseLeader(this);
        onSquadLoss(this, this.fled ? 6 : 9);
        updateHUD();
        checkBattleOutcome();
    }

    surrender() {
        if (!this.alive) return;
        this.surrendered = true; this.panic = null; this.tremble = 0; this.selected = false; state.selectedUnits.delete(this);
        this.stopBayonetCharge(); this.moraleSprite.visible = false; this.stateLabel = 'Teslim oldu';
    }

    // ---- Morale -----------------------------------------------------------

    scare(amount) {
        if (!this.alive || this.surrendered) return;
        const steel = (this.vengeance > 0 ? 0.6 : this.mood && this.mood[0] === 'blood' ? 0.75 : 1) * (this.cover ? 0.75 : 1) * (this.bayonetActive ? 0.5 : 1) * (this.nearLeader ? 0.85 : 1) * (1 - this.rankLevel * 0.15);
        this.morale = Math.max(0, this.morale - amount * EXPERIENCE[this.experience].nerve * steel * (0.7 + Math.random() * 0.6));
    }
    cheer(amount) { if (this.alive) this.morale = Math.min(100, this.morale + amount); }

    // Where this soldier's morale is heading, with the reasons (the dossier shows them)
    think() {
        const f = []; let goal = EXPERIENCE[this.experience].base;
        const add = (label, v) => { if (Math.abs(v) >= 1) { f.push([label, Math.round(v)]); goal += v; } };
        let friends = 0, nearest = Infinity; this.nearLeader = false;
        for (const u of units) {
            if (u === this || !u.alive || u.team !== this.team || u.type !== 'infantry') continue;
            const d = this.root.position.distanceTo(u.root.position);
            nearest = Math.min(nearest, d); if (d < 9 && u.panic !== 'flee') friends++;
            if (d < 9 && (u.rankLevel > 0 || u.isLeader) && !u.panic) this.nearLeader = true;
        }
        this.alone = nearest > 11; this.cover = coverAt(this);
        if (this.rankLevel || this.isLeader) add('Rütbesinin sorumluluğu', 8);
        if (this.squad && !this.squad.leader) add('Mangası komutansız', -12);
        if (this.vengeance > 0) add('Öç ateşi', 10); else if (this.friendLostAt && !this.friend.fled && state.time - this.friendLostAt < 45) add('Arkadaşı vuruldu', -22);
        if (this.alone) add('Tek başına', -26); else add('Birliğiyle birlikte', Math.min(4, friends) * 4);
        if (this.cover) add(this.cover.label, this.cover.bonus);
        if (this.nearLeader) add('Komutanı yanında', 7);
        this.resting = this.team === 'friendly' && !!this.cover && this.root.position.z > 24; if (this.resting) add('Kendi siperinde, nefes alıyor', 14);
        const stage = lossStage(lossShare(this.team)); if (stage) add(`Kayıp %${Math.round(lossShare(this.team) * 100)}`, LOSS_STAGES[stage - 1].pressure);
        add('Yaralı', -(1 - this.hp / this.maxHp) * 18);
        if (tankUnit) {
            const d = this.root.position.distanceTo(tankUnit.root.position);
            if (this.team === 'friendly') { if (!tankUnit.alive) add('Tank devre dışı', -12); else if (d < 14) add('Tank yanında', 8); }
            else if (tankUnit.alive && d < 24) {
                add('Üstüne tank geliyor', -12);
                if (!this.sawTank) { this.sawTank = true; this.scare(6); if (this.experience < 2 && Math.random() < 0.5) shoutFrom(this, SHOUTS.tankTerror); }
            }
        }
        this.moraleTarget = THREE.MathUtils.clamp(goal, 0, 100);
        this.moraleFactors = f.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
        this.mood = readMood(this);
        if (friends === 0 && this.morale < 60 && this.aloneShoutCD <= 0) { this.aloneShoutCD = 14; shoutFrom(this, SHOUTS.alone, 'panic'); }
    }

    updateMorale(dt) {
        this.thinkTimer -= dt; this.aloneShoutCD -= dt; if (this.vengeance > 0) this.vengeance -= dt;
        if (this.thinkTimer <= 0) { this.thinkTimer = 0.4; this.think(); }
        const exp = EXPERIENCE[this.experience], diff = this.moraleTarget - this.morale;
        this.morale += diff > 0 ? Math.min(diff, 2.6 * exp.recover * (this.nearLeader ? 1.5 : 1) * (this.resting ? 2 : 1) * dt) : Math.max(diff, -3 * exp.nerve * (this.alone ? 2 : 1) * dt);

        if (!this.panic && this.morale < MORALE_BREAK) this.startPanic();
        else if (this.panic) {
            this.panicTime += dt;
            if (!this.routed && this.panicTime > 2.2 && this.morale > MORALE_RECOVER) this.endPanic();
            else if (this.panic === 'blaze' && this.panicTime > 14) { this.panic = 'cower'; this.panicTime = 0; } // rage burns out, what is left is fear
        }
        this.updateRally(dt);
    }

    startPanic() {
        const stage = lossStage(lossShare(this.team)), kinds = Object.keys(PANIC);
        const weights = kinds.map((k) => PANIC[k].weights[this.experience] * (k === 'flee' ? 1 + stage * 0.5 + (this.alone ? 0.6 : 0) : k === 'cower' && this.cover ? 1.5 : 1));
        let roll = Math.random() * weights.reduce((a, b) => a + b, 0), kind = 'cower';
        for (let i = 0; i < kinds.length; i++) { roll -= weights[i]; if (roll <= 0) { kind = kinds[i]; break; } }
        if (this.team === 'friendly' && kind === 'flee') leaveGun(this);
        this.panic = kind; this.panicTime = 0; this.panicGoal = null; this.fallingBack = false; this.stopBayonetCharge(); this.targetPos = null; this.focusTarget = null; this.drill = this.bombOrder = this.dig = null; this.atGun = false; if (kind === 'flee') this.release();
        if (kind === 'cower' && !this.cover) this.panicGoal = findCoverSpot(this, 9);
        if (kind === 'flee') this.panicGoal = this.fleeGoal();
        shoutFrom(this, SHOUTS[kind], 'panic');
        updateHUD();
    }

    endPanic() {
        this.panic = null; this.tremble = 0; this.panicGoal = null; this.fireCD = 0.4 + Math.random() * 0.5;
        if (this.post && this.root.position.distanceTo(this.post) > 2.5) { this.targetPos = this.post.clone(); this.path = null; } // after his squad
        if (state.time - this.ralliedAt < 8) setTimeout(() => { if (this.alive && !this.panic) shoutFrom(this, SHOUTS.rallied); }, 900);
        updateHUD();
    }

    // Allies run back to their own trench, the garrison runs past the house into the dark and is gone
    fleeGoal() {
        const { x, z } = this.root.position;
        if (this.team === 'friendly') { const s = findCoverSpot({ team: 'friendly', root: { position: new THREE.Vector3(x, 0, 27) } }, 14); return s && s.z > z + 3 ? s : new THREE.Vector3(x, 0, Math.min(HALF_MAP - 5, z + 12)); }
        return new THREE.Vector3(THREE.MathUtils.clamp(x * 1.15 + around(3), -40, 40), 0, -50);
    }

    // Sergeants, corporals and steady veterans get the worst-off man near them back on his feet
    updateRally(dt) {
        this.rallyCD -= dt; this.gestureTimer = Math.max(0, this.gestureTimer - dt);
        const nco = this.rankLevel > 0 || this.isLeader;
        if (this.rallyCD > 0 || this.panic || this.bayonetActive || !(nco || this.experience === 2) || this.morale < 40) return;
        let worst = null;
        for (const u of units) {
            if (u === this || !u.alive || u.team !== this.team || u.type !== 'infantry' || u.surrendered || u.panic === 'blaze') continue;
            if (!(u.panic ? u.panicTime > 1.4 : u.morale < 32) || (worst && worst.morale <= u.morale)) continue;
            if (this.root.position.distanceTo(u.root.position) < (nco ? RALLY_RANGE_NCO : RALLY_RANGE)) worst = u;
        }
        if (!worst) { this.rallyCD = 0.5; return; }
        this.rallyCD = nco ? 4.5 : 7; this.gestureTimer = 1.3;
        this.root.rotation.y = Math.atan2(worst.root.position.x - this.root.position.x, worst.root.position.z - this.root.position.z);
        shoutFrom(this, SHOUTS.rally, 'gold'); state.stats.rallies++;
        const wasPanicking = worst.panic;
        worst.cheer(this.rankLevel === 2 || this.isLeader ? 38 : nco ? 32 : 25); worst.ralliedAt = state.time; worst.ralliedBy = this;
        if (wasPanicking && worst.morale > MORALE_RECOVER) worst.endPanic();
    }

    hasNearbyOfficer() {
        if (this.team !== 'friendly') return false;
        for (const u of units) {
            if (u !== this && u.alive && u.team === 'friendly' && u.type === 'infantry' && u.rankLevel > 0) {
                if (this.root.position.distanceTo(u.root.position) < 7.5) return true;
            }
        }
        return false;
    }

    // ---- Movement and fire --------------------------------------------------

    stepTowards(x, z, dist, speed, dt) {
        const dx = x - this.root.position.x, dz = z - this.root.position.z, go = Math.min(1, speed * dt / dist);
        this.root.rotation.y = Math.atan2(dx, dz); this.atPost = null;
        this.root.position.x += dx * go; this.root.position.z += dz * go;
        if (!this.indoors) for (const b of buildings) if (insideBuilding(b, this.root.position.x, this.root.position.z, 0.42)) {
            const ddx = this.root.position.x - b.x, ddz = this.root.position.z - b.z, lx = ddx * b.c - ddz * b.s, lz = ddx * b.s + ddz * b.c, ex = b.hw + 0.55 - Math.abs(lx), ez = b.hd + 0.55 - Math.abs(lz);
            const mx = ex < ez ? Math.sign(lx || 1) * ex : 0, mz = ex < ez ? 0 : Math.sign(lz || 1) * ez;
            this.root.position.x += mx * b.c + mz * b.s; this.root.position.z += -mx * b.s + mz * b.c;
        }
        const before = Math.floor(this.stridePhase / Math.PI); this.stridePhase += dt * (4 + speed * 1.9);
        if (!this.indoors && Math.floor(this.stridePhase / Math.PI) !== before) { // one print for each step that lands
            const yaw = this.root.rotation.y, side = before % 2 ? 0.11 : -0.11, px = this.root.position.x + Math.cos(yaw) * side, pz = this.root.position.z - Math.sin(yaw) * side;
            if (Math.abs(px - getRoadCenterX(pz)) > 2.6) { footprints.add(px, pz, yaw); if (speed > 5) smoke.add(px, this.root.position.y + 0.08, pz, { vx: around(0.4), vy: 0.9, vz: around(0.4), gravity: -2.5, size: 0.2, grow: 0.6, life: 0.5, alpha: 0.4, color: DUST }); }
        }
    }

    // Walks towards a place, around buildings and through the doors. level: null in the open, 0 or 1 for a floor of the house. False once he is there.
    navTo(goal, level, speed, stopDist, dt) {
        if (!this.path || this.path.level !== level || Math.abs(this.path.x - goal.x) + Math.abs(this.path.z - goal.z) > 1.3) this.path = { level, x: goal.x, z: goal.z, points: planWay(this, goal, level) };
        for (const points = this.path.points; points.length;) {
            const w = points[0], last = points.length === 1, x = last ? goal.x : w.x, z = last ? goal.z : w.z, d = Math.hypot(x - this.root.position.x, z - this.root.position.z);
            if (w.during !== undefined) this.level = w.during;
            if (d > (last ? stopDist : 0.3)) { this.stepTowards(x, z, d, speed, dt); return true; }
            this.indoors = w.indoors; this.level = w.level; if (last) return false;
            points.shift();
        }
        return false;
    }

    groundY() {
        if (!this.indoors) return getTerrainHeight(this.root.position.x, this.root.position.z);
        const up = this.level === 0.5 ? THREE.MathUtils.clamp(Math.hypot(this.root.position.x - HOUSE.foot.x, this.root.position.z - HOUSE.foot.z) / 3, 0, 1) : this.level;
        return HOUSE.floorY + 0.04 + up * HOUSE.upper;
    }

    // A place that is his: a window, so that two men do not share one
    release() { if (this.claim) this.claim.user = null; this.claim = this.atPost = null; }
    goTo(spot) { this.release(); if (spot.level !== undefined) { this.claim = spot; spot.user = this; } this.targetPos = Object.assign(new THREE.Vector3(spot.x, 0, spot.z), { spot }); }
    moveIn(spot) { this.release(); this.claim = this.atPost = spot; spot.user = this; this.indoors = true; this.level = spot.level; this.root.position.set(spot.x, this.groundY(), spot.z); this.root.rotation.y = spot.yaw; }
    takeOrderForBomb(order) { this.release(); this.dig = null; this.drill = null; this.bombOrder = order; this.path = null; }
    takeOrder() { this.release(); if (this.dig) { this.dig = null; this.digRest = state.time + 12; } this.hunt = this.fallingBack = false; this.suppressMode = false; this.suppressTimer = 0; this.bombOrder = null; this.drill = null; this.drillGrace = Math.max(this.drillGrace, 1.4); this.path = null; }

    floorOf(u) { return u.indoors ? (u.level ? 1 : 0) : null; }
    reaches(u, dist) { return !!this.indoors === !!u.indoors && Math.abs(this.root.position.y - u.root.position.y) < 1.4 && this.root.position.distanceTo(u.root.position) <= dist; }
    isProne() { return !!this.drill && this.drill.kind === 'prone'; }

    // ---- Under machine gun fire ----------------------------------------------
    // Not panic: soldiers doing what they were taught. Down on the ground, or into cover and shoot back, or slowly on behind the tank. Then up and on again.

    // A bullet passed close by. This alone shakes them but never breaks them: it takes dead friends to do that.
    underFire(amount) {
        if (this.panic) return;
        this.suppression = Math.min(2.5, this.suppression + amount);
        const floor = [25, 31, 40][this.experience]; if (this.morale > floor) this.morale = Math.max(floor, this.morale - amount * 5 * EXPERIENCE[this.experience].nerve * (this.cover ? 0.6 : 1) * (this.nearLeader ? 0.8 : 1));
        if (this.bayonetActive) { // a charge across open ground into a machine gun does not get through; the last few steps do
            const foe = this.nearestEnemy; if (this.suppression > [0.45, 0.75, 1.3][this.experience] && !(foe && this.root.position.distanceTo(foe.root.position) < 9)) { this.stopBayonetCharge(); this.hunt = true; this.drillGrace = 0; this.startDrill('prone', null, 2.5 + Math.random() * 2); if (Math.random() < 0.3) shoutFrom(this, SHOUTS.mgProne); }
            return;
        }
        if (this.suppression > 0.28) this.react();
    }
    react() {
        if (this.role || this.team === 'enemy' && !this.attacker) return; // crews stay at their gun, the garrison at its post
        if (this.drill || this.fallingBack || this.drillGrace > 0 || this.bayonetActive || (this.bombOrder && this.bombOrder.wind !== undefined) || this.panic || this.indoors || (this.cover && !this.targetPos)) return;
        const p = this.root.position, tank = tankUnit && tankUnit.alive && tankUnit.hasShelter() ? p.distanceTo(tankUnit.root.position) : Infinity, spot = findCoverSpot(this, 7);
        const odds = [['prone', 0.5], ['cover', spot ? 0.45 + this.experience * 0.15 : 0], ['tank', tank < 15 ? (tank < 9 ? 0.75 : 0.4) + this.experience * 0.12 : 0]];
        let roll = Math.random() * odds.reduce((n, o) => n + o[1], 0), kind = 'prone'; for (const [k, v] of odds) { roll -= v; if (roll <= 0) { kind = k; break; } }
        if (this.bombOrder) kind = 'prone'; // he crawls on with his bomb
        this.startDrill(kind, kind === 'cover' ? spot : null, kind === 'prone' ? 3.2 + Math.random() * 3.2 : 4 + Math.random() * 3);
        if (Math.random() < 0.3) shoutFrom(this, SHOUTS[{ prone: 'mgProne', cover: 'mgCover', tank: 'mgTankWalk' }[kind]]);
    }
    startDrill(kind, spot, hold) { this.drill = { kind, spot, hold, t: 0, still: 0, there: false }; }
    endDrill() {
        this.drill = null; this.drillGrace = 1.5 + this.experience * 0.5 + Math.random() * 1.2; // long enough to run a stretch
        if (this.targetPos && Math.random() < 0.18) shoutFrom(this, SHOUTS.mgUp);
    }
    updateDrill(dt) {
        this.suppression = Math.max(0, this.suppression - dt * 0.4); this.drillGrace -= dt; this.orderLag -= dt;
        const d = this.drill; if (!d) return;
        if (d.ordered) return; // told to stay down
        d.t += dt; const foeGun = this.team === 'friendly' ? heavyGun : ownGun, quiet = !(foeGun && foeGun.firing(4));
        if (d.kind === 'prone') { if (d.t > d.hold && (this.suppression < 0.6 || d.t > d.hold + 3) || quiet && d.t > Math.min(1.8, d.hold)) this.endDrill(); }
        else if (d.kind === 'cover') { if (d.there) d.still += dt; if (d.still > d.hold || d.t > 12 || quiet && d.still > 1) this.endDrill(); }
        else { // behind the tank: for as long as it rolls on and the gun can still fire
            d.still = tankUnit.alive && tankUnit.speed < 0.15 ? d.still + dt : 0;
            if (!tankUnit.alive || d.still > 3.5 || quiet && d.t > 5) this.endDrill();
        }
    }

    // ---- Hand grenade on the player's order: run up if he must, pull the pin, throw, get down ---
    updateBomb(dt) {
        const o = this.bombOrder, range = MILLS.range[this.experience], d = Math.hypot(o.point.x - this.root.position.x, o.point.z - this.root.position.z); o.t += dt;
        if (o.wind === undefined) {
            if (o.t > 15 || (o.gun && !heavyGun.ready)) { this.bombOrder = null; return false; }
            if (d > range - 0.2) { this.stateLabel = 'Bomba atmaya koşuyor'; const low = this.isProne(); this.crawl = low ? 1 : 0; this.navTo(o.point, null, low ? 1.0 : 4.6, range - 0.5, dt); this.applyPose(dt, low ? 'prone' : 'run', !low, 0.8); return true; }
            o.wind = 0.8; this.drill = null; sfx.playPin(this.root.position); shoutFrom(this, SHOUTS.bombThrow, 'gold', true);
        }
        o.wind -= dt; this.stateLabel = 'El bombası atıyor';
        let turn = Math.atan2(o.point.x - this.root.position.x, o.point.z - this.root.position.z) - this.root.rotation.y; while (turn > Math.PI) turn -= Math.PI * 2; while (turn < -Math.PI) turn += Math.PI * 2; this.root.rotation.y += turn * Math.min(1, dt * 12);
        if (o.wind < 0.28 && !o.gone) {
            o.gone = true;
            if (this.team === 'friendly') state.bombsLeft = Math.max(0, (state.bombsLeft || 0) - 1);
            else this.bombs = Math.max(0, this.bombs - 1);
            throwMills(this, o);
            updateBombButton();
        }
        this.applyPose(dt, o.gone ? 'charge' : 'throwing');
        if (o.wind <= 0) { this.bombOrder = null; if (!this.cover && !this.indoors) this.startDrill('prone', null, 1.5); }
        return true;
    }

    // ---- Digging: both hands on the shovel, no rifle, no cover until it is finished ---
    updateDig(dt) {
        const w = this.dig; if (!works.includes(w) || w.done >= 1) { this.dig = null; return false; } if (this.drill) return false; // under fire he lies down first
        const n = w.diggers.indexOf(this), at = { x: w.x + (n - 1) * 1.5 + 0.75, z: w.z + (w.kind === 'trench' ? 0.1 : w.kind === 'gun' ? 0.5 : 0.95) };
        this.keepClearOfTank(dt);
        if (this.navTo(at, null, 4.6, 0.35, dt)) { this.stateLabel = 'Kazmaya gidiyor'; this.applyPose(dt, 'run', true, 0.7); return true; }
        this.stateLabel = w.kind === 'trench' ? 'Siper kazıyor' : w.kind === 'wire' ? 'Tel geriyor' : 'Kum torbası diziyor'; this.rifleBone.visible = false; this.shovelBone.visible = w.kind !== 'wire';
        let turn = Math.PI + (n - 0.5) * 0.5 - this.root.rotation.y; while (turn > Math.PI) turn -= Math.PI * 2; while (turn < -Math.PI) turn += Math.PI * 2; this.root.rotation.y += turn * Math.min(1, dt * 8);
        this.digBeat = (this.digBeat || 0) + dt * 1.15; const up = this.digBeat % 1 > 0.5; if (up && !this.dugUp && w.kind !== 'wire') { const p = this.root.position; for (let i = 0; i < 3; i++) smoke.add(p.x + around(0.4), p.y + 0.6, p.z - 0.8, { vx: around(0.8), vy: 2.2 + Math.random(), vz: -1.6, gravity: -8, size: 0.2, grow: 0.5, life: 0.6, alpha: 0.8, color: DIRT }); sfx.playSnowHit(p); } this.dugUp = up;
        this.applyPose(dt, this.gestureTimer > 0 ? 'rally' : up ? 'digUp' : 'digDown'); digOn(w, dt * DIG_PACE[state.phase]); return true;
    }

    // ---- The garrison's own judgement: into the house when it gets hot outside, out of it when it comes down, somewhere else when there is nothing to shoot at
    updatePost(dt) {
        this.suppression = Math.max(0, this.suppression - dt * 0.4);
        if (this.attacker) { this.updateRush(dt); return; }
        if ((this.postIn -= dt) > 0 || this.targetPos || this.role) return;
        this.postIn = 0.8 + Math.random() * 0.6;
        const close = this.nearestEnemy && this.nearestEnemy.type === 'infantry' ? this.root.position.distanceTo(this.nearestEnemy.root.position) : Infinity;
        if (tankUnit && tankUnit.alive && this.experience > 0 && !this.isLeader && state.houseGap <= 0 && close > 16 && squadOf('friendly').filter((u) => u.alive && !u.panic && u.root.position.distanceTo(tankUnit.root.position) < 16).length <= 3) { // a tank without infantry around it is blind: go and get it
            const t = tankUnit.root.position, dx = this.root.position.x - t.x, dz = this.root.position.z - t.z, n = Math.hypot(dx, dz);
            if (n > GRENADE_RANGE - 1.5) { this.release(); this.targetPos = new THREE.Vector3(t.x + dx / n * (GRENADE_RANGE - 3), 0, t.z + dz / n * (GRENADE_RANGE - 3)); this.throwCD = Math.min(this.throwCD, 2); this.postIn = 5; state.houseGap = 3.5; shoutFrom(this, SHOUTS.tankAlone); return; }
        }
        if (!this.indoors && state.houseGap <= 0 && (close < 8.5 || this.hp < 55 || this.morale < MORALE_SHAKEN || state.lossStage.enemy > 0) && Math.random() < 0.5) {
            const spot = freeWindow(this, 15); if (spot) { this.goTo(spot); state.houseGap = 1.5; if (Math.random() < 0.6) shoutFrom(this, SHOUTS.intoHouse); return; }
        }
        if (this.indoors && HOUSE.hits >= 3 && this.hp < 60 && state.houseGap <= 0 && Math.random() < 0.25) {
            const spot = coverSpots.filter((s) => s.side === 'enemy' && s.z < -20).sort(() => Math.random() - 0.5)[0]; if (spot) { this.goTo(spot); state.houseGap = 4; shoutFrom(this, SHOUTS.outOfHouse, 'panic'); return; }
        }
        if (state.time - this.lastSeen > 5 && Math.random() < 0.5) { const spot = placeWithView(this); if (spot) this.goTo(spot); this.lastSeen = state.time - 2; }
    }

    // Counter-attack: run a stretch, drop, fire, run again. Close in, throw, then the bayonet.
    updateRush(dt) {
        if (this.role || this.indoors) return;
        this.leap = (this.leap || 0) - dt;
        const house = Math.hypot(this.root.position.x - HOUSE.x, this.root.position.z - HOUSE.z);
        const foe = this.nearestEnemy, close = foe ? this.root.position.distanceTo(foe.root.position) : Infinity;
        if (this.bombs > 0 && this.throwCD <= 0 && foe && close < MILLS.range[this.experience] && close > 6) {
            this.takeOrderForBomb({ point: foe.root.position.clone(), spot: null, gun: false, t: 0 }); return;
        }
        if (house < 7 && close < 9 && !this.bayonetActive) { this.startBayonetCharge(); return; }
        this.stuck = (this.stuck || 0) + dt; if (this._z !== undefined && Math.abs(this.root.position.z - this._z) > 0.4) this.stuck = 0; this._z = this.root.position.z;
        if (this.stuck > 5) { this.stuck = 0; this.drill = null; this.targetPos = standable(HOUSE.x + around(4), HOUSE.z - 5); this.leap = 3; return; }
        if (this.leap > 0 && this.targetPos) return;
        if (this.leap > 0) return;
        if (this.suppression > 0.7 || (close < 14 && Math.random() < 0.28)) { this.leap = 1.2 + Math.random(); this.targetPos = null; this.startDrill('prone', null, this.leap); return; }
        const goalZ = house > 12 ? Math.min(this.root.position.z + 6, HOUSE.z - 6) : HOUSE.z + 0.4, goalX = THREE.MathUtils.lerp(this.root.position.x, HOUSE.x, 0.4);
        this.targetPos = standable(goalX, goalZ); this.leap = 3.1 + Math.random(); this.drill = null;
    }

    // Nobody gets run over or stands inside the hull: men in its way are pushed aside
    keepClearOfTank(dt) {
        if (!tankUnit || this.indoors) return;
        const t = tankUnit.root, dx = this.root.position.x - t.position.x, dz = this.root.position.z - t.position.z, c = Math.cos(t.rotation.y), s = Math.sin(t.rotation.y);
        const lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) >= 1.95 || Math.abs(lz) >= 3.2) return;
        const ex = 1.95 - Math.abs(lx), ez = 3.2 - Math.abs(lz), k = Math.min(1, dt * 9), mx = ex < ez ? (lx < 0 ? -ex : ex) * k : 0, mz = ex < ez ? 0 : (lz < 0 ? -ez : ez) * k;
        let nx = this.root.position.x + mx * c + mz * s, nz = this.root.position.z - mx * s + mz * c;
        const blocked = (x, z) => buildings.some((b) => insideBuilding(b, x, z, 0.5));
        if (blocked(nx, nz)) { // the hull is against a wall: slide along it instead of being pressed into the brick
            const rx = c, rz = -s, side = lx >= 0 ? 1 : -1, step = Math.max(0.28, ex + 0.15);
            nx = this.root.position.x + rx * side * step; nz = this.root.position.z + rz * side * step;
            if (blocked(nx, nz)) { nx = this.root.position.x - rx * side * step; nz = this.root.position.z - rz * side * step; }
            if (blocked(nx, nz)) { const out = standable(this.root.position.x, this.root.position.z); nx = out.x; nz = out.z; }
        }
        this.root.position.x = nx; this.root.position.z = nz;
    }

    faceTarget(target, dt) {
        let diff = Math.atan2(target.root.position.x - this.root.position.x, target.root.position.z - this.root.position.z) - this.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
        this.root.rotation.y += diff * Math.min(1, dt * 12);
    }

    fireAt(target, moving, wild = false) {
        const shaken = this.morale < MORALE_SHAKEN, exp = EXPERIENCE[this.experience];
        const auraBoost = this.hasNearbyOfficer() ? 0.93 : 1.0, rankBoost = 1 - this.rankLevel * 0.15;
        const sup = !!this.suppressMode && !wild;
        this.fireCD = wild ? 0.45 + Math.random() * 0.4 : ((this.team === 'friendly' ? 1.15 : 1.3) + Math.random() * 0.65) * auraBoost * rankBoost * (shaken ? 1.35 : 1) * (this.vengeance > 0 ? 0.85 : 1) * (this.team === 'enemy' && this.suppression > 0.4 ? 1.6 : 1) * (this.attacker ? 1.25 : 1) * (sup ? 0.62 : 1); // with a Vickers on their window they keep their heads down; a counter-attack shot is hurried
        this.recoilTimer = 0.1; this.firedAt = state.time;
        const muzzle = new THREE.Vector3(0, 0.03, 0.9).applyMatrix4(this.rifleGroup.matrixWorld); sfx.playRifle(muzzle, this.team === 'enemy', this.indoors);
        const spread = wild ? 3.4 : sup ? 1.45 : moving ? 1.3 : shaken ? 1.0 : 0.6;
        const dest = target.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, wild ? 0.6 + Math.random() * 1.8 : 0.9, (Math.random() - 0.5) * spread));
        spawnTracer(muzzle, dest, this.team === 'friendly' ? 0xfef08a : 0xfda4af);
        spawnMuzzleFlash(muzzle, 0.85); this.boltTimer = 0.75;
        if (this.isProne()) this.fireCD *= 1.3; else if (this.drill && this.drill.kind === 'tank') this.fireCD *= 1.5;
        const hitChance = (this.team === 'friendly' ? RIFLE_HIT.friendly + this.rankLevel * 0.12 : RIFLE_HIT.enemy) * exp.aim * (this.root.position.distanceTo(target.root.position) < 8 ? 1.45 : 1) * (wild ? 0.25 : sup ? 0.55 : shaken ? 0.65 : 1) * (target.exposure ? target.exposure(this) : 1);
        if (Math.random() < hitChance) { if (target.takeDamage) target.takeDamage(RIFLE_DAMAGE + this.rankLevel * 6 + Math.random() * 8, this); }
        else { if (target.scare) target.scare(sup ? 3.4 : 1.5); spawnImpact(dest.x + around(0.6), dest.z + around(0.6)); } // it cracked past their ear
        if (sup) {
            for (const o of units) {
                if (o.team === this.team || !o.alive || o.surrendered || o.type !== 'infantry') continue;
                if (o.root.position.distanceTo(target.root.position) < 4.2) {
                    o.scare(2.2);
                    if (o.underFire) o.underFire(0.55);
                }
            }
        }
    }

    // Share of aimed shots that can reach this soldier
    exposure(from = null) {
        const still = this.gait < 0.4;
        if (from && this.cover && this.cover.flank) { const p = from.root.position; if (Math.abs(Math.atan2(p.x - GUN_NEST.x, p.z - GUN_NEST.z)) > 1.35) return this.cover.flank; } // the nest is open at the back
        if (this.indoors) return (this.atPost ? COVER_KIND.window.hit : COVER_KIND.indoors.hit) * (this.panic === 'cower' ? 0.5 : 1);
        return (this.cover && (still || this.drill) ? this.cover.hit : 1) * (this.panic === 'cower' && still ? 0.5 : 1) * (this.isProne() ? 0.42 : 1);
    }

    throwGrenades(tank) {
        state.grenadeGap = 1.5 + Math.random() * 1.2; this.throwCD = 8 + Math.random() * 5; this.throwTimer = 0.55;
        if (Math.random() < 0.6) shoutFrom(this, SHOUTS.grenade);
        spawnGrenade(this, tank);
    }

    updateBars() {
        const shaken = this.morale < MORALE_SHAKEN, close = this.selected && state.selectedUnits.size <= 8, showHp = close || this.hp < this.maxHp, showMorale = close || shaken || !!this.panic; // thirty full bars would only hide the men
        const at = this.root.position;
        if (this.selected) {
            const pulse = 1.42 + Math.sin(state.time * 5.2) * 0.08;
            ringField.add(at.x, at.y + 0.09, at.z, pulse, 1, pulse, this.squad ? this.squad.color : 0x38bdf8);
        }
        if (this.auraColor) { const s = 1.34 + Math.sin(state.time * 3.5) * 0.08; ringField.add(at.x, at.y + 0.06, at.z, s, 1, s, this.auraColor); }
        if (showHp) drawBar(at, 1.85, 1, this.hp / this.maxHp, this.team === 'friendly' ? (this.hp / this.maxHp > 0.4 ? 0x34d399 : 0xfbbf24) : 0xfb7185);
        if (showMorale) drawBar(at, 1.72, 0.7, this.morale / 100, this.panic ? 0xef4444 : shaken ? 0xf59e0b : 0x60a5fa);
        this.moraleSprite.visible = shaken || !!this.panic;
        if (this.moraleSprite.visible) {
            this.moraleSprite.material = moraleBadgeMats[this.panic || 'shaken'];
            const beat = this.panic ? 1 + Math.abs(Math.sin(state.time * 5 + this.idlePhase)) * 0.18 : 0.8;
            this.moraleSprite.scale.set(0.62 * beat, 0.62 * beat, 1); this.moraleSprite.position.y = this.rankSprite.visible ? 4.0 : 2.3;
        }
    }

    updatePanic(dt, target, dist) {
        this.stateLabel = PANIC[this.panic].label; this.fireCD -= dt;
        let moving = false, poseName = this.panic;
        this.tremble += ((this.panic === 'blaze' ? 0.35 : 1) - this.tremble) * Math.min(1, dt * 3);
        if (this.panicGoal) {
            moving = this.navTo(this.panicGoal, null, this.panic === 'flee' ? 5.4 : 4.6, 0.5, dt);
            if (!moving) {
                this.panicGoal = null;
                if (this.panic === 'flee' && this.team === 'enemy') {
                    if (this.root.position.z < -48) { this.fled = true; this.root.visible = false; this.leaveFight(); return; }
                    this.panicGoal = this.fleeGoal();
                } else if (this.panic === 'flee') this.panic = 'cower';
            }
        }
        if (this.panic === 'blaze') {
            poseName = this.cover ? 'kneel' : 'aim';
            if (target && dist < 30) { this.faceTarget(target, dt); if (this.fireCD <= 0) this.fireAt(target, false, true); } else if (this.fireCD <= 0) this.fireCD = 0.5;
        } else if (moving) poseName = 'flee';
        this.applyPose(dt, poseName, moving, 0.85);
    }

    update(dt) {
        if (!this.alive) {
            if (this.fled || !this.fall) return;
            if (this.deathProgress === 1) this.settled += dt;
            if (this.deathProgress < 1) {
                this.deathProgress = Math.min(1, this.deathProgress + dt * 2.1);
                const t = this.deathProgress * this.deathProgress * (1 + 0.12 * Math.sin(this.deathProgress * Math.PI));
                this.bodyRig.rotation.set(t * this.fall[0] * Math.PI / 2, 0, t * this.fall[1] * Math.PI / 2);
                this.bodyRig.position.y = Math.sin(Math.min(1, t) * Math.PI / 2) * 0.11;
                this.flinchTimer = 0; this.recoilTimer = 0;
                this.applyPose(dt, 'dead');
                if (this.deathProgress === 1) { const a = this.root.rotation.y, side = this.fall[0]; stains.add(this.root.position.x + Math.sin(a) * side * 0.8, this.root.position.z + Math.cos(a) * side * 0.8, a, 1.2, 1.5, 0.05); smoke.add(this.root.position.x, this.root.position.y + 0.15, this.root.position.z, { size: 0.8, grow: 1.2, life: 0.7, alpha: 0.45, color: DUST }); }
            }
            return;
        }
        this.rifleBone.visible = !(this.atGun && this.role !== 'carrier'); this.shovelBone.visible = false;
        if (this.surrendered) { this.applyPose(dt, 'surrender'); return; }

        // Bayonet timer
        if (this.bayonetActive) {
            this.bayonetTimer -= dt;
            if (this.bayonetTimer <= 0) this.stopBayonetCharge();
        }
        if (this.suppressTimer > 0) {
            this.suppressTimer -= dt;
            if (this.suppressTimer <= 0) this.suppressMode = false;
        }
        if (this.flinchTimer > 0) this.flinchTimer -= dt;
        if (this.recoilTimer > 0) this.recoilTimer -= dt;
        if (this.boltTimer > 0) this.boltTimer -= dt;
        if ((this.breathTimer -= dt) <= 0) { // breath in the cold, quicker when afraid or running
            this.breathTimer = this.panic || this.gait > 0.5 ? 1.0 : 2.6; const yaw = this.root.rotation.y, h = this.root.position.y + this.poseNow[K.hip] + 0.68;
            smoke.add(this.root.position.x + Math.sin(yaw) * 0.25, h, this.root.position.z + Math.cos(yaw) * 0.25, { vx: Math.sin(yaw) * 0.5 + 0.25, vy: 0.22, vz: Math.cos(yaw) * 0.5, size: 0.14, grow: 0.5, life: 1.0, alpha: 0.3, color: BREATH });
        }
        this.barkCD -= dt;

        // Who is there to shoot at. Looked up four times a second. Riflemen know their bullets do little to a tank, so it counts as farther away than it is.
        this.scanIn -= dt;
        if (state.phase === 'prep') this.target = this.nearestEnemy = null;
        else if (this.scanIn <= 0 || (this.target && (!this.target.alive || this.target.surrendered))) {
            this.scanIn = 0.22 + Math.random() * 0.08; this.target = this.nearestEnemy = null; let score = Infinity, close = Infinity;
            for (const u of units) {
                if (u.team === this.team || !u.alive || u.surrendered) continue;
                if (u.type === 'sniper' && !u.revealed) { if (this.team === 'friendly' && this.root.position.distanceTo(u.root.position) < 15) u.spot(); else continue; }
                const d = this.root.position.distanceTo(u.root.position), s = d + (u.type === 'tank' ? 14 : 0) + (u.panic === 'flee' ? 8 : 0), c = s + (!!u.indoors !== !!this.indoors ? 4 : 0);
                if (c < close) { close = c; this.nearestEnemy = u; }
                if (d < RIFLE_RANGE + 8 && s < score && sees(this, u)) { score = s; this.target = u; }
            }
            if (this.team === 'friendly' && fieldGun && fieldGun.alive) { const d = this.root.position.distanceTo(fieldGun.root.position); if (d < RIFLE_RANGE + 10 && (!this.target || d < this.root.position.distanceTo(this.target.root.position))) this.target = fieldGun; }
            if (this.target) this.lastSeen = state.time;
        }
        const nearestEnemy = this.target, nearestDist = nearestEnemy ? this.root.position.distanceTo(nearestEnemy.root.position) : Infinity;

        this.updateMorale(dt);
        this.root.position.y = this.groundY();
        if (this.panic) { this.updatePanic(dt, nearestEnemy, nearestDist); return; }
        if (this.role === 'mortarGunner' || this.role === 'mortarLoader') { const pit = mortars.find((m) => m.crew.includes(this)); if (pit && pit.work(this, dt)) return; this.role = null; this.atGun = false; }
        if (this.role && (this.team === 'friendly' ? ownGun : heavyGun) && (this.team === 'friendly' ? ownGun : heavyGun).work(this, dt)) return;
        if (this.team === 'friendly') this.updateDrill(dt); else this.updatePost(dt);
        if (this.bombOrder && this.updateBomb(dt)) return;
        if (this.dig && this.updateDig(dt)) return;

        const focus = this.focusTarget && this.focusTarget.alive && !this.focusTarget.surrendered ? this.focusTarget : null, seesFocus = focus && sees(this, focus);
        if (!focus && this.suppressMode) { this.suppressMode = false; this.suppressTimer = 0; }
        let target = this.bayonetActive ? focus || this.nearestEnemy : (focus && (seesFocus || this.suppressMode)) ? focus : nearestDist <= RIFLE_RANGE + (this.level === 1 ? 4 : 0) ? nearestEnemy : null;

        // Where to, and how fast
        const drill = this.drill, order = this.orderLag > 0 ? null : this.targetPos; let goal = null, level = null, speed = 3.9, stop = 0.45, walk = 'run', stride = 0.65;
        const towards = (u, dist) => { goal = u.root.position; level = this.floorOf(u); stop = dist; };
        if (this.bayonetActive) { if (target) { towards(target, 1.35); speed = this.root.position.distanceTo(target.root.position) > 13 ? 5.2 : 7.1; walk = 'charge'; stride = 0.95; } // nobody sprints the whole way in boots and snow
            if (this.team === 'friendly' && heavyGun.firing(1.3) && !heavyGun.behindSteel(this) && this.root.position.z > GUN_NEST.z) this.underFire(dt * 0.85); }
        else if (drill && drill.kind === 'tank') { const slot = tankUnit.shelterSlot(this); if (slot) { goal = slot; const d = Math.hypot(slot.x - this.root.position.x, slot.z - this.root.position.z); speed = d > 2 ? 4.5 : Math.max(1.3, tankUnit.speed + 0.5); stop = 0.3; walk = d > 2.5 ? 'run' : 'sneak'; stride = d > 2.5 ? 0.65 : 0.42; } else this.drill = null; }
        else if (drill && drill.kind === 'cover') { goal = drill.spot; speed = 5; }
        else if (order) { if (this.fallingBack) speed = 5.3; goal = order; level = order.spot && order.spot.level !== undefined ? order.spot.level : null; if (drill) speed = 0.95; }
        else if (focus && !this.suppressMode && (!seesFocus || this.root.position.distanceTo(focus.root.position) > RIFLE_RANGE - 2)) { towards(focus, 1.4); if (drill) speed = 0.95; }
        else if (this.hunt && this.nearestEnemy && (!target || nearestDist > 9)) { towards(this.nearestEnemy, 1.4); speed = drill ? 0.95 : 4.4; }
        const moving = goal ? this.navTo(goal, level, speed, stop, dt) : false, prone = this.isProne();
        if (goal && !moving) {
            if (drill && drill.kind === 'cover') drill.there = true;
            else if (goal === order) { this.fallingBack = false; if (order.spot && order.spot.level !== undefined) this.atPost = order.spot; this.targetPos = null; }
        }
        this.keepClearOfTank(dt);
        if (this.atPost && !target) { let t = this.atPost.yaw - this.root.rotation.y; while (t > Math.PI) t -= Math.PI * 2; while (t < -Math.PI) t += Math.PI * 2; this.root.rotation.y += t * Math.min(1, dt * 6); }

        // State Label for Dossier
        if (this.bayonetActive) this.stateLabel = (target && nearestDist < 2.2) ? 'Göğüs göğüse!' : 'Süngü hücumu!';
        else if (this.suppressMode && target) this.stateLabel = 'Baskı ateşi açıyor';
        else if (drill) this.stateLabel = drill.kind === 'prone' ? (moving ? 'Sürünerek ilerliyor' : target ? 'Yere yattı, ateş ediyor' : 'Yerde yatıyor') : drill.kind === 'cover' ? (drill.there ? 'Siper aldı, ateş ediyor' : 'Sipere koşuyor') : 'Tankın arkasında ilerliyor';
        else if (this.fallingBack) this.stateLabel = 'Geri çekiliyor';
        else if (moving) this.stateLabel = order && order.spot && order.spot.level !== undefined ? 'Eve giriyor' : 'İlerliyor';
        else if (target) this.stateLabel = this.morale < MORALE_SHAKEN ? 'Sarsıldı, zor ateş ediyor' : this.atPost ? 'Pencereden ateş ediyor' : 'Ateş ediyor';
        else this.stateLabel = this.cover ? this.cover.label : 'Bekliyor';

        const steady = this.cover && !this.indoors || this.experience === 2 && !this.indoors || this.morale < MORALE_SHAKEN && !this.indoors || (drill && drill.kind === 'tank');
        let poseName = prone ? 'prone' : moving ? walk : this.bayonetActive ? 'charge' : target ? (steady ? 'kneel' : 'aim') : this.atPost ? 'aim' : drill && drill.kind === 'tank' ? 'kneel' : 'stand';
        if (this.throwTimer > 0) { this.throwTimer -= dt; poseName = 'throwing'; }
        else if (this.gestureTimer > 0 && !moving && !prone) poseName = 'rally';
        this.tremble = this.morale < MORALE_SHAKEN ? 0.3 : 0; this.crawl = prone && moving ? 1 : 0;
        this.applyPose(dt, poseName, moving && !prone, stride);

        // Melee or Ranged Combat
        this.fireCD -= dt; this.meleeCD -= dt; this.throwCD -= dt;

        if (this.bayonetActive && target && this.reaches(target, 1.85)) {
            this.faceTarget(target, dt);
            if (this.meleeCD <= 0) {
                this.meleeCD = 0.65;
                this.recoilTimer = 0.18; // Lunge thrust forward
                sfx.playBayonetClash(this.root.position);
                if (Math.random() < 0.62) target.takeDamage(40 + Math.random() * 20 + this.rankLevel * 20, this);
            }
            return;
        }

        // Anyone who still has his nerve fights back when the steel reaches him
        if (target && target.type === 'infantry' && !moving && !this.isProne() && this.reaches(target, 1.9)) {
            this.faceTarget(target, dt); this.stateLabel = 'Göğüs göğüse!';
            if (this.meleeCD <= 0) { this.meleeCD = 0.9 + Math.random() * 0.4; this.recoilTimer = 0.1; sfx.playBayonetClash(this.root.position); if (Math.random() < 0.6 * EXPERIENCE[this.experience].aim) target.takeDamage(40 + Math.random() * 20, this); }
            return;
        }

        // Old hands do not stand in the open: when nobody has told them where to go they look for cover on their own
        this.settleTimer = moving || this.cover || !target || this.bayonetActive || this.drill || this.hunt || this.suppressMode ? 0 : this.settleTimer + dt;
        if (this.settleTimer > 1.2 && (this.experience === 2 || this.team === 'friendly' && this.experience === 1)) { this.settleTimer = -4; const spot = findCoverSpot(this, 6); if (spot) { this.targetPos = spot; return; } }

        if (this.team === 'enemy' && tankUnit && tankUnit.alive && this.throwCD <= 0 && state.grenadeGap <= 0 && this.experience > 0 && (!this.indoors || this.atPost && sees(this, tankUnit)) && !this.role && this.root.position.distanceTo(tankUnit.root.position) < GRENADE_RANGE) { this.faceTarget(tankUnit, 1); this.throwGrenades(tankUnit); return; }

        if (target && !this.bayonetActive && !this.fallingBack && this.throwTimer <= 0 && this.gestureTimer <= 0 && !(this.drill && this.drill.kind === 'tank' && moving && this.experience === 0) && (!this.indoors || this.atPost || target.indoors)) {
            const d = this.root.position.distanceTo(target.root.position);
            const maxFireDist = RIFLE_RANGE + (this.level === 1 ? 4 : 0) + (this.suppressMode ? 5 : 0);
            if (d <= maxFireDist) {
                if (!moving) this.faceTarget(target, dt);
                if (this.barkCD <= 0 && Math.random() < 0.08) { this.barkCD = 20 + Math.random() * 20; shoutFrom(this, SHOUTS.contact[this.team]); }
                if (this.fireCD <= 0) this.fireAt(target, moving);
            }
        }
    }
}

const SNIPER_CAPE = new THREE.ConeGeometry(0.62, 1.15, 7);
const SNIPER_BODY = new THREE.BoxGeometry(0.42, 0.7, 0.28);
const SNIPER_HEAD = new THREE.SphereGeometry(0.16, 8, 6);
const SNIPER_RIFLE = new THREE.BoxGeometry(0.06, 0.06, 1.35);
const SNIPER_SCOPE = new THREE.CylinderGeometry(0.045, 0.045, 0.28, 8);
const SNIPER_MARK = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#fb7185'; g.lineWidth = 5; g.beginPath(); g.arc(32, 32, 18, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(32, 6); g.lineTo(32, 20); g.moveTo(32, 44); g.lineTo(32, 58); g.moveTo(6, 32); g.lineTo(20, 32); g.moveTo(44, 32); g.lineTo(58, 32); g.stroke();
    const t = new THREE.CanvasTexture(c); return t;
})();
const SNIPER_LINES = {
    roof: ['Çatıdan sıkıyor!', 'Keskin nişancı! Yatın!'],
    tree: ['Ağaçların arasında biri var!', 'Keskin nişancı! Yatın!'],
    brush: ['Siper köşesinden sıkıyor!', 'Keskin nişancı! Yatın!']
};

export class Sniper {
    constructor(id, post, rifle) {
        this.id = id; this.type = 'sniper'; this.team = 'enemy';
        this.name = rifle === 'Gewehr 98' ? 'Otto Scharf' : 'Emil Fernrohr';
        this.rifle = rifle; this.postKind = post.kind;
        this.maxHp = 46; this.hp = 46; this.kills = 0;
        this.alive = true; this.selected = false; this.surrendered = false; this.fled = false;
        this.revealed = false; this.spotted = false; this.revealUntil = 0;
        this.aim = 0; this.fireCD = 1.4 + Math.random(); this.target = null;
        this.stateLabel = 'Kamufle';
        this.root = new THREE.Group();
        const y = post.y == null ? getTerrainHeight(post.x, post.z) : post.y;
        this.root.position.set(post.x, y, post.z);
        this.root.rotation.y = Math.PI;
        scene.add(this.root);
        this.capeMat = new THREE.MeshStandardMaterial({ color: 0xd5dde6, roughness: 0.92, transparent: true, opacity: 0.2, depthWrite: false });
        this.clothMat = new THREE.MeshStandardMaterial({ color: 0xb7c0c8, roughness: 0.88, transparent: true, opacity: 0.22, depthWrite: false });
        this.steelMat = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.45, metalness: 0.35, transparent: true, opacity: 0.28, depthWrite: false });
        const cape = new THREE.Mesh(SNIPER_CAPE, this.capeMat); cape.position.y = 0.62; cape.castShadow = true;
        const body = new THREE.Mesh(SNIPER_BODY, this.clothMat); body.position.y = 0.72;
        const head = new THREE.Mesh(SNIPER_HEAD, this.capeMat); head.position.y = 1.18;
        this.rifle = new THREE.Mesh(SNIPER_RIFLE, this.steelMat); this.rifle.position.set(0.16, 0.95, 0.55);
        const scope = new THREE.Mesh(SNIPER_SCOPE, this.steelMat); scope.rotation.x = Math.PI / 2; scope.position.set(0.16, 1.04, 0.42);
        this.root.add(cape, body, head, this.rifle, scope);
        this.mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: SNIPER_MARK, transparent: true, depthTest: false }));
        this.mark.scale.set(1.15, 1.15, 1); this.mark.position.y = 2.15; this.mark.visible = false; this.root.add(this.mark);
        this.hitbox = new THREE.Mesh(SOLDIER_HITBOX, HIDDEN);
        this.hitbox.position.y = 0.9; this.hitbox.userData.unit = this; this.hitbox.visible = false;
        this.root.add(this.hitbox); unitHitboxes.push(this.hitbox);
        this.muzzle = new THREE.Vector3(); this.dest = new THREE.Vector3();
        this.glintIn = 0;
    }

    dispose() {
        this.capeMat.dispose(); this.clothMat.dispose(); this.steelMat.dispose(); this.mark.material.dispose();
    }

    spot() {
        if (!this.alive || this.spotted) return;
        this.spotted = true; this.reveal(99);
    }

    reveal(seconds) {
        this.revealed = true; this.revealUntil = state.time + seconds;
        this.hitbox.visible = true; this.mark.visible = true;
        this.capeMat.opacity = this.clothMat.opacity = 1; this.steelMat.opacity = 1;
        this.capeMat.depthWrite = this.clothMat.depthWrite = true;
        if (!this.spotted) this.stateLabel = this.aim > 0 ? 'Nişan alıyor' : 'Açığa çıktı';
        else this.stateLabel = 'Açığa çıktı';
    }

    hide() {
        if (this.spotted || !this.alive) return;
        this.revealed = false; this.hitbox.visible = false; this.mark.visible = false;
        this.capeMat.opacity = 0.18; this.clothMat.opacity = 0.2; this.steelMat.opacity = 0.24;
        this.capeMat.depthWrite = this.clothMat.depthWrite = false;
        this.stateLabel = 'Kamufle';
    }

    exposure() { return this.revealed ? 1 : 0.15; }

    takeDamage(dmg, attacker) {
        if (!this.alive) return;
        this.hp -= dmg; this.spot();
        if (this.hp > 0) return;
        this.hp = 0; this.alive = false; this.mark.visible = false; this.hitbox.visible = false;
        this.root.rotation.z = 1.15; this.stateLabel = 'Vuruldu';
        if (attacker) attacker.kills = (attacker.kills || 0) + 1;
        updateHUD(); checkBattleOutcome();
    }

    scare() {}

    pickTarget() {
        let best = null, score = Infinity;
        for (const u of units) {
            if (u.team !== 'friendly' || (u.type !== 'infantry' && u.type !== 'cavalry') || !u.alive || u.surrendered || u.panic === 'flee') continue;
            const d = Math.hypot(u.root.position.x - this.root.position.x, u.root.position.z - this.root.position.z);
            if (d > 62 || d < 8 || !(this.postKind === 'roof' || sees(this, u))) continue;
            const open = u.cover || u.indoors || u.isProne && u.isProne() ? 8 : 0;
            const lead = u.rankLevel > 0 || u.isLeader ? -14 : 0;
            const s = d + open + lead;
            if (s < score) { score = s; best = u; }
        }
        return best;
    }

    shoutHit(victim) {
        const squad = victim.squad; if (!squad) return;
        const speaker = squad.men.find((u) => u.alive && !u.panic) || victim;
        shoutFrom(speaker, SNIPER_LINES[this.postKind] || SNIPER_LINES.brush, 'panic', true);
        for (const u of squad.men) if (u.alive) u.scare(u === victim ? 16 : 9);
    }

    updateBars() {
        if (!this.revealed || !this.alive) return;
        drawBar(this.root.position, 1.7, 1, this.hp / this.maxHp, 0xfb7185);
    }

    update(dt) {
        if (!this.alive) return;
        if (tankUnit && tankUnit.alive && tankUnit.root.position.distanceTo(this.root.position) < 15) this.spot();
        if (this.revealed && !this.spotted && state.time > this.revealUntil && this.aim <= 0) this.hide();
        if (state.phase === 'prep' || state.phase === 'turn') { this.target = null; this.aim = 0; return; }
        this.fireCD -= dt;
        if (this.aim > 0) {
            this.aim -= dt; this.stateLabel = 'Nişan alıyor';
            this.glintIn -= dt;
            if (this.glintIn <= 0) { this.glintIn = 0.18; this.muzzle.set(0.16, 1.08, 0.55).applyMatrix4(this.root.matrixWorld); spawnScopeGlint(this.muzzle); }
            if (this.aim <= 0 && this.target && this.target.alive) this.shoot(this.target);
            return;
        }
        if (this.fireCD > 0) return;
        this.target = this.pickTarget();
        if (!this.target) { this.fireCD = 0.6; return; }
        this.aim = 0.7; this.glintIn = 0; this.reveal(6.2);
        const dx = this.target.root.position.x - this.root.position.x, dz = this.target.root.position.z - this.root.position.z;
        this.root.rotation.y = Math.atan2(dx, dz);
    }

    shoot(target) {
        this.muzzle.set(0.16, 1.05, 1.15).applyMatrix4(this.root.matrixWorld);
        this.dest.copy(target.root.position); this.dest.y += 0.95;
        sfx.playSniper(this.muzzle); spawnMuzzleFlash(this.muzzle, 1.05);
        spawnTracer(this.muzzle, this.dest, 0xfff1f2, 0.24);
        this.fireCD = 4.4 + Math.random() * 0.6; this.revealUntil = state.time + 5.5;
        const hit = Math.random() < (target.cover || target.indoors ? 0.42 : 0.72);
        if (hit) { target.takeDamage(58 + Math.random() * 16, this); this.shoutHit(target); }
        else { target.scare(6); spawnImpact(this.dest.x + around(0.8), this.dest.z + around(0.8)); this.shoutHit(target); }
        this.stateLabel = 'Açığa çıktı';
    }
}

