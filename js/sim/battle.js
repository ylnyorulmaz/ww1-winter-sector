import * as THREE from 'three';
import { ALLIED_LIVES, ALLIED_NAMES, CAVALRY_TROOP, ENEMY_LIVES, ENEMY_NAMES, FRIENDS, HALF_MAP, MILLS, MORTAR, RIFLE_RANGE, SQUADS, cavalryUnits, fieldGun, heavyGun, mortars, realNow, setFieldGun, setHeavyGun, setOwnGun, setTankUnit, squads, state, tankUnit, units, onTouch, ownGun, unitHitboxes } from '../core/state.js';
import { COVER_KIND, CRATERS, DUG, FIRE_TRENCHES, GUN_NEST, GroundMarks, HOUSE, bagGeo, biplane, clearLine, clearScenery, coverSpots, fires, flashLight, flat, getRoadCenterX, getTerrainHeight, groundWithoutWorks, insideBuilding, puffTexture, refreshGround, renderer, restoreScenery, sandbagMat, scene, sees, smoke, sniperPosts, updateCamera, woodMat, BARRICADE, buildings, darkWoodMat, glow } from '../world/world.js';
import { HeavyGun, MarkITank, SHOUTS, SQUAD_EXPERIENCE, StokesMortar, wreckLight } from '../units/vehicles.js';
import { BritishCavalry, CAVALRY_SHOUTS } from '../units/cavalry.js';
import { InfantrySoldier, Sniper, crowds, findAttackCoverSpot, findCoverSpot, lossStage, shoutFrom, squadOf } from '../units/soldier.js';
import { around, clearAirEffects, drawBar, footprints, grenades, mortarBombPool, mortarBombs, scorches, setAirWarning, shockRings, spawnAirBomb, spawnBark, spawnExplosion, spawnFlechetteVolley, spawnImpact, spawnMuzzleFlash, spawnTracer, stains, takeShell, tracers, tracks, updateAirBombs, updateFlechettes, barks, shells } from '../render/render.js';
import { btnBomb, closeCtxMenu, dossierTooltip, endBattle, outcomeModal, pathLine, phaseTitle, refreshAimBanner, selectSquads, showToast, updateHUD, wpRing, bombCount, bombLabel, phaseGrip, phaseNote } from '../ui/hud.js';
import { pinCard, raycastAt, raycaster, resetCamera, unitNear } from '../ui/input.js';
import { sfx } from '../audio/sfx.js';
import { beginAtmosphere } from '../world/atmosphere.js';

// =========================================================================
// 9. SPAWN SKIRMISH, PROMOTION LIMITS & BAYONET CHARGE
// =========================================================================
export function clearUnits() {
    for (const u of units) { // free what the last battle put on the graphics card (the soldiers' parts are shared and stay)
        if (u.type === 'cavalry') { u.dispose(); continue; }
        scene.remove(u.root); if (u.type === 'tank') u.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        if (u.type === 'sniper') u.dispose();
        if (u.type === 'tank') { u.leftTreadTex.dispose(); u.rightTreadTex.dispose(); u.root.traverse((o) => { if (o.isMesh && o.material.map && o.material.userData.snowAmount) o.material.map.dispose(); }); }
    }
    pinCard(null); closeCtxMenu(); clearAirEffects();
    units.length = 0; unitHitboxes.length = 0; squads.length = 0; cavalryUnits.length = 0; state.selectedUnits.clear(); for (const crowd of Object.values(crowds)) crowd.reset();
    for (const marks of [scorches, stains, footprints, tracks]) marks.clear();
    smoke.items.length = glow.items.length = 0; wreckLight.intensity = 0; for (let i = fires.length - 1; i >= 0; i--) if (tankUnit && fires[i] === tankUnit.fire) fires.splice(i, 1);
    for (const b of barks) b.el.remove(); barks.length = 0;
    for (const g of grenades) scene.remove(g.mesh); grenades.length = 0; for (const r of shockRings) r.mesh.visible = false;
    for (const sh of shells) scene.remove(sh.mesh); shells.length = tracers.length = 0;
    for (const b of mortarBombs) { scene.remove(b.mesh); mortarBombPool.push(b.mesh); } mortarBombs.length = 0;
}

export function updateRescue(dt) {
    if (state.battleEnded) return;
    for (const u of units) {
        if (u.type !== 'infantry' || u.team !== 'friendly' || !u.alive || u.surrendered || u.panic || u.role || u.dragged || u.wounded) continue;
        const pal = u.friend && u.friend.wounded && !u.friend.rescued && !u.friend.carrier ? u.friend : null;
        if (!pal) continue;
        pal.carrier = u; u.dragged = pal; u.takeOrder();
    }
    for (const u of units) {
        if (!u.dragged) continue;
        const pal = u.dragged;
        if (!u.alive || u.panic || u.surrendered) { pal.carrier = null; u.dragged = null; continue; }
        const gap = Math.hypot(pal.root.position.x - u.root.position.x, pal.root.position.z - u.root.position.z);
        if (gap > 1.4) { u.targetPos = pal.root.position.clone(); u.stateLabel = 'Yaralıya gidiyor'; continue; }
        u.targetPos = null; u.stateLabel = 'Yaralıyı sürüklüyor';
        const step = 1.7 * dt, back = Math.min(1, step / Math.max(0.2, 26 - u.root.position.z));
        u.root.position.z += step; pal.root.position.z += step;
        u.root.position.x += (0 - u.root.position.x) * back * 0.15; pal.root.position.x = u.root.position.x + 0.6;
        pal.root.position.y = getTerrainHeight(pal.root.position.x, pal.root.position.z);
        u.root.position.y = getTerrainHeight(u.root.position.x, u.root.position.z);
        if (u.root.position.z >= 24) { pal.rescued = true; pal.carrier = null; u.dragged = null; pal.stateLabel = 'Geri getirildi'; showToast(`${u.name.split(' ').slice(-1)[0]}, ${pal.name.split(' ').slice(-1)[0]} adlı arkadaşını geri getirdi.`, 2800); }
    }
}
export function rememberSurvivors() {
    return units.filter((u) => u.team === 'friendly' && u.type === 'infantry' && (u.alive && !u.surrendered || u.wounded && u.rescued)).map((u) => ({
        name: u.name, exp: u.experience, rank: u.rankLevel, age: u.age, home: u.home, trade: u.trade, squad: Math.max(0, squads.indexOf(u.squad)), hp: u.wounded ? 48 : Math.max(55, u.hp)
    }));
}
export function hurtFieldGun(dmg) {
    if (!fieldGun || !fieldGun.alive) return;
    fieldGun.hp -= dmg;
    if (fieldGun.hp <= 0) {
        fieldGun.alive = false; fieldGun.root.visible = false;
        spawnExplosion(fieldGun.root.position.clone().add(new THREE.Vector3(0, 0.8, 0)), null, 3.0, 20);
        showToast('Alman 77mm sahra topu imha edildi!', 3000);
    }
}
export function resetFieldGun() {
    const gx = 12.5, gz = -31.5; // Clear, visible northern emplacement east of the farmhouse (never hidden off-map)
    if (!fieldGun) {
        const g = new THREE.Group();
        const iron = new THREE.MeshStandardMaterial({ color: 0x5c665a, roughness: 0.52, metalness: 0.42 });
        const wood = new THREE.MeshStandardMaterial({ color: 0x6b5038, roughness: 0.86 });
        const brass = new THREE.MeshStandardMaterial({ color: 0xc99c42, roughness: 0.35, metalness: 0.7 });
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 2.8, 10), iron); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.95, 0.9); barrel.castShadow = true; g.add(barrel);
        const shield = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.15, 0.1), iron); shield.position.set(0, 0.95, 0.25); shield.castShadow = true; g.add(shield);
        const trail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 2.2), wood); trail.position.set(0, 0.42, -1.0); trail.rotation.x = 0.25; g.add(trail);
        for (const x of [-0.9, 0.9]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.15, 12), wood); w.rotation.z = Math.PI / 2; w.position.set(x, 0.55, 0.05); w.castShadow = true; g.add(w); }
        // Visible low sandbag arc & warm gunner lantern so the emplacement is always readable on the battlefield
        for (let a = -1.6; a <= 1.65; a += 0.55) {
            if (Math.abs(a) < 0.35) continue;
            const bag = new THREE.Mesh(bagGeo, sandbagMat); bag.position.set(Math.sin(a) * 1.95, 0.24, Math.cos(a) * 1.95); bag.rotation.y = a; bag.castShadow = bag.receiveShadow = true; g.add(bag);
            const bag2 = new THREE.Mesh(bagGeo, sandbagMat); bag2.position.set(Math.sin(a) * 1.95, 0.54, Math.cos(a) * 1.95); bag2.rotation.y = a + 0.1; bag2.castShadow = bag2.receiveShadow = true; g.add(bag2);
        }
        const lampMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 8), new THREE.MeshStandardMaterial({ color: 0xffb84d, emissive: 0xff7722, emissiveIntensity: 2.2 }));
        lampMesh.position.set(-1.35, 0.9, 0.6); g.add(lampMesh);
        const ammoCrate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.45, 0.45), brass); ammoCrate.position.set(1.2, 0.24, -0.5); g.add(ammoCrate);
        const hit = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 3.4), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 1.0; g.add(hit);
        scene.add(g);
        setFieldGun({ root: g, hit, alive: true, hp: 90, maxHp: 90, cd: 5.5, team: 'enemy', type: 'gun', surrendered: false, indoors: false, takeDamage(dmg) { hurtFieldGun(dmg); }, scare() {}, exposure() { return 1; } });
        hit.userData.unit = fieldGun; unitHitboxes.push(hit);
    }
    clearScenery(gx, gz, 3.2, 3.2);
    fieldGun.alive = true; fieldGun.hp = 90; fieldGun.cd = 5.5; fieldGun.root.visible = true;
    fieldGun.root.position.set(gx, getTerrainHeight(gx, gz), gz);
    if (fieldGun.hit && !unitHitboxes.includes(fieldGun.hit)) unitHitboxes.push(fieldGun.hit);
}
export function updateFieldGun(dt) {
    if (!fieldGun || !fieldGun.alive || state.battleEnded || state.phase === 'prep' || !tankUnit || !tankUnit.alive) return;
    const dist = fieldGun.root.position.distanceTo(tankUnit.root.position);
    // Only fires when tank enters visible direct-fire range (38m) with clear line of sight
    if (dist > 38) return;
    if (!clearLine(fieldGun.root.position.x, fieldGun.root.position.z, tankUnit.root.position.x, tankUnit.root.position.z, 0.2)) return;
    fieldGun.cd -= dt; if (fieldGun.cd > 0) return; fieldGun.cd = 7.4 + Math.random();
    const from = fieldGun.root.position.clone().add(new THREE.Vector3(0, 1.15, 1.1));
    const aim = tankUnit.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.4, 0.6, (Math.random() - 0.5) * 2.4));
    const mesh = takeShell(0xfca5a5, true);
    mesh.position.copy(from); scene.add(mesh);
    sfx.playCannon(from, true); flashLight(from, 0xffb84d, 26, 20, 0.14); spawnMuzzleFlash(from, 2.8);
    shells.push({ mesh, start: from, target: aim, attacker: null, antiTank: true, t: 0, duration: Math.max(0.35, from.distanceTo(aim) / 38) });
    showToast('Kuzeydeki Alman 77mm sahra topu tanka ateş ediyor!', 2200);
}
export function callArtyAt(cx, cy) {
    const hit = raycastAt(cx, cy).groundHits[0]; state.aimingArty = false; refreshAimBanner();
    if (!hit || state.artyLeft <= 0 || state.phase === 'prep' || state.battleEnded) return;
    state.artyLeft--; state.artyDue = { x: hit.point.x, z: hit.point.z, t: 2.1, whistled: false };
    updateHUD();
    showToast('Topçu ateşi yolda. İki saniye.', 2200);
}
export function updateArty(dt) {
    if (!state.artyDue) return;
    state.artyDue.t -= dt;
    if (!state.artyDue.whistled && state.artyDue.t <= 0.92 && state.artyDue.t > 0) {
        state.artyDue.whistled = true;
        sfx.playShellWhistle({ x: state.artyDue.x, y: 6, z: state.artyDue.z }, 0.9, 3);
    }
    if (state.artyDue.t > 0) return;
    const { x, z } = state.artyDue; state.artyDue = null;
    for (let i = 0; i < 5; i++) { const px = x + around(3.2), pz = z + around(3.2); spawnExplosion(new THREE.Vector3(px, getTerrainHeight(px, pz), pz), null, 5.4, 92); }
    if (fieldGun && fieldGun.alive && Math.hypot(fieldGun.root.position.x - x, fieldGun.root.position.z - z) < 8.5) hurtFieldGun(75);
}
export function drawFieldGunBar() {
    if (!fieldGun || !fieldGun.alive || !fieldGun.root.visible) return;
    drawBar(fieldGun.root.position, 2.3, 1, fieldGun.hp / fieldGun.maxHp, 0xfb7185);
}
export function spawnSkirmish() {
    const carry = state.pending; state.pending = null;
    state.battleNo = carry ? Math.min(5, (state.battleNo || 1) + 1) : 1; beginAtmosphere(state.battleNo);
    clearUnits();
    state.time = 0; state.battleEnded = false; state.endWhy = null; state.stats.shellsFired = 0; state.stats.rallies = 0; state.bayonetCooldown = 0; state.cavalryChargeCooldown = 0;
    state.houseOurs = false; state.wave = 0; state.waveDue = 0; state.waveDeadline = 0; state.reservesIn = false; state.farmLost = 0; state.turnedAt = 0; state.lull = 0;
    state.artyLeft = 2; state.artyDue = null; state.aimingArty = false; state.pointerOnCanvas = true; state.camFocusGoal = null;
    state.bombsLeft = 20;
    state.lossStage = { friendly: 0, enemy: 0 }; state.routTimer = { friendly: 0, enemy: 0 };
    outcomeModal.classList.add('hidden'); outcomeModal.classList.remove('flex');
    clearWorks();
    resetFieldGun();
    resetAlbatrosAI();

    if (!heavyGun) setHeavyGun(new HeavyGun()); heavyGun.reset(true); if (ownGun) { ownGun.hp = 100; ownGun.ready = false; if (ownGun.base) ownGun.base.visible = false; } HOUSE.hits = 0; for (const s of HOUSE.windows) s.user = null;
    resetCamera();
    state.bombCooldown = 0; setBombAim(false);
    const startZ = 20;
    setTankUnit(new MarkITank(getRoadCenterX(startZ), startZ));
    units.push(tankUnit);

    // Elite 5-rider British Cavalry Troop (19th Royal Hussars) staged on the eastern flank clear of barbed wire
    const cavalryOffsets = [[18.5, 25.0], [21.2, 24.5], [23.9, 25.2], [19.8, 27.6], [22.6, 27.8]];
    CAVALRY_TROOP.forEach((spec, idx) => {
        const [cx, cz] = cavalryOffsets[idx];
        const rider = new BritishCavalry(idx, spec, cx, cz);
        units.push(rider);
        cavalryUnits.push(rider);
    });

    const friendlyOffsets = [ // four sections of ten: 2. Merkez (0..9), 1. Sol kanat (10..19), 3. Sağ kanat (20..29), 4. İhtiyat kanat (30..39)
        [-6.5, 21], [-4.5, 20.5], [-8.3, 22], [-5.2, 23.8], [-3.2, 24.2], [5.5, 21], [7.3, 20.8], [3.4, 23.2], [6.2, 24.0], [4.0, 24.6],
        [-10.4, 20.4], [-12.2, 19.6], [-14, 20.6], [-11.2, 22.6], [-13, 23.4], [-15, 22.6], [-10, 24.6], [-12, 25.2], [-14.2, 25], [-16, 20],
        [9.6, 20.2], [11.4, 19.6], [13.2, 20.4], [10.4, 22.4], [12.2, 22.8], [14.2, 22.4], [9, 24.6], [11, 25], [13.2, 24.8], [15.4, 20.4],
        [-6.4, 26.2], [-4.4, 26.4], [-2.4, 26.2], [-0.4, 26.4], [1.6, 26.2], [3.6, 26.4], [5.6, 26.2], [-5.2, 27.6], [-1.2, 27.6], [2.8, 27.6]
    ];
    for (const s of SQUADS) squads.push({ ...s, men: [], leader: null, leaderless: 0, lost: null, loseLeader });
    if (carry && carry.length) {
        carry.forEach((man, idx) => {
            const [ox, oz] = friendlyOffsets[idx % friendlyOffsets.length], u = new InfantrySoldier(`allied_${idx}`, 'friendly', man.name, ox, oz, man.exp); units.push(u);
            u.hp = man.hp; u.age = man.age; u.home = man.home; u.trade = man.trade;
            u.squad = squads[man.squad] || squads[0]; u.squad.men.push(u);
        });
        for (const s of squads) { const lead = s.men.find((u) => u.rankLevel > 0) || s.men[0]; if (lead) lead.takeCommand(lead.rankLevel > 0 ? s.rank : 'Er', false); }
    } else friendlyOffsets.forEach(([ox, oz], idx) => {
        const u = new InfantrySoldier(`allied_${idx}`, 'friendly', ALLIED_NAMES[idx], ox, oz, SQUAD_EXPERIENCE[idx % 10]); units.push(u);
        u.squad = squads[[1, 0, 2, 3][Math.floor(idx / 10)]]; u.squad.men.push(u); if (idx % 10 === 0) u.takeCommand(u.squad.rank, false);
    });

    // Ten riflemen: in the house, in the two fire trenches and behind the barricade. 3 and 7 start outside and run in through the front door.
    const windows = HOUSE.windows, enemyPositions = [
        [windows[0]], [1.2, -18.9], [windows[3]], [-2.6, -23.6, windows[1]], [-0.6, -18.9], // the numbers of the windows: 0, 1 front ground floor, 2 to 4 front upstairs
        [windows[4]], [-11.9, -20.4], [2.4, -23.4, windows[2]], [-5.5, -21.15], [-13.7, -20.4]
    ];
    enemyPositions.forEach((place, idx) => {
        const inside = typeof place[0] === 'object', u = new InfantrySoldier(`enemy_${idx}`, 'enemy', ENEMY_NAMES[idx], inside ? place[0].x : place[0], inside ? place[0].z : place[1], SQUAD_EXPERIENCE[idx]); units.push(u);
        if (inside) u.moveIn(place[0]); else if (place[2]) u.goTo(place[2]);
    });
    units.find(u => u.team === 'enemy' && u.experience === 2).isLeader = true;
    const posts = sniperPosts(), first = posts[state.battleNo % 2 ? 0 : 1];
    units.push(new Sniper(`sniper_${state.battleNo}`, first, state.battleNo % 2 ? 'Gewehr 98' : 'Lee-Enfield'));
    ['gunner', 'loader', 'carrier'].forEach((role, i) => { // and the machine gun team of three
        const at = heavyGun.station(role), u = new InfantrySoldier(`enemy_mg_${role}`, 'enemy', ENEMY_NAMES[10 + i], at.x, at.z, i === 0 ? 2 : 1); u.regiment = '112th Baden, MG Kompanie'; u.role = role; u.atGun = true; units.push(u); heavyGun.crew.push(u);
    });

    const men = units.filter((u) => u.type === 'infantry'), ours = men.filter((u) => u.team === 'friendly'), theirs = men.filter((u) => u.team === 'enemy');
    for (const [list, lives] of [[ours, ALLIED_LIVES], [theirs, ENEMY_LIVES]]) list.forEach((u, i) => { if (!carry || u.team !== 'friendly') [u.age, u.home, u.trade] = lives[i] || lives[i % lives.length]; u.friend = list[Math.floor(i / 10) * 10 + FRIENDS[i % 10]] || list[(i + 1) % list.length] || null; });
    theirs[10].friend = theirs[11]; theirs[11].friend = theirs[10]; theirs[12].friend = null; // the machine gunner and his loader
    if (squads[0]) selectSquads([squads[0]]);
    startPrep();
    updateHUD();
}

// Whoever is fittest to lead: veterans first, then the steadiest. A man in panic leads nobody.
// The man everyone looked to is gone: his ten feel it wherever they stand
export function loseLeader(man) {
    this.leader = null; this.leaderless = 0; this.lost = man;
    for (const u of this.men) if (u !== man && u.alive) u.scare(7);
    if (this.men.some((u) => u.alive && u !== man)) showToast(`${this.no}. manga komutansız kaldı! ${onTouch() ? 'KOMUTAN SEÇ düğmesi' : '[P]'} ile yerine birini seç.`, 4200);
}
// Nobody named a new leader: after a while the steadiest man who has seen the front takes over on his own. Recruits do not, they have to be told.
export const TAKE_OVER = 15;
export function updateSquads(dt) {
    for (const s of squads) {
        if (s.leader || state.battleEnded) continue; s.leaderless += dt;
        if (s.leaderless > TAKE_OVER) { const man = bestLeader(s); if (man && man.experience > 0) { man.takeCommand(1); showToast(`${s.no}. manganın komutasını ${man.name} aldı.`, 3200); } else s.leaderless = TAKE_OVER - 2; }
    }
}
export function bestLeader(squad) { return squad.men.filter((u) => u.alive && !u.panic && !u.surrendered).sort((a, b) => b.experience - a.experience || b.morale - a.morale)[0]; }
// [P]: a squad that lost its leader gets a new one. The man under the pointer if he belongs to it, otherwise the fittest.
export function appointLeader() {
    sfx.init();
    const headless = squads.filter((s) => (!s.leader || !s.leader.alive) && s.men.some((u) => u.alive));
    if (!headless.length) { showToast('Tüm mangaların komutanı başında.', 2200); return; }
    state.pickingLeader = !state.pickingLeader;
    refreshAimBanner();
    showToast(state.pickingLeader ? 'Komutan olacak askere tıkla.' : 'Komutan seçimi kapandı.', 2200);
}
export function appointAt(x, y) {
    const man = unitNear(x, y, 16, (u) => u.team === 'friendly' && u.squad && (!u.squad.leader || !u.squad.leader.alive));
    state.pickingLeader = false; refreshAimBanner();
    if (!man || man.panic) { showToast('Komutansız mangadan bir asker seç.', 2000); return; }
    if (man.takeCommand(1)) showToast(`${man.name} artık ${man.squad.no}. manganın onbaşısı.`);
}

export function triggerBayonetCharge() {
    sfx.init(); if (state.phase === 'prep') return;
    if (state.bayonetCooldown > 0) return;
    const selInf = Array.from(state.selectedUnits).filter(u => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.role);
    if (selInf.length === 0) {
        showToast('Süngü hücumu için önce bir manga seç!', 2400);
        return;
    }
    state.bayonetCooldown = 14.0;
    sfx.playTrenchWhistle(selInf[0].root.position); sfx.playCharge(selInf[selInf.length >> 1].root.position);
    const cries = ['FIX BAYONETS!', 'OVER THE TOP!', 'CHARGE!'];
    selInf.forEach((s, i) => {
        if (s.startBayonetCharge() && i % 3 === 0) spawnBark(s.root.position, cries[i % cries.length], 'gold');
    });
    showToast('SÜNGÜ TAK! Piyadeler yakın dövüş hücumuna geçti!', 3200);
}

// =========================================================================
// 9B. PHASES OF A BATTLE AND WHAT THE PLAYER BUILDS
// =========================================================================
// Before the whistle the men may come up to PREP_LINE, and things can be built between the two lines of the zone.
export const PREP_LINE = 8, SUPPLY = { start: 100, turn: 90 };
export const ZONE = { prep: { x0: -30, x1: 30, z0: 2, z1: 18.5 }, turn: { x0: -28, x1: 28, z0: -44, z1: -32.2 } };
// half and deep: half the length (along x) and half the width; order and letter as on the buttons
export const WORKS = {
    gun: { name: 'Makineli yeri', label: 'MAKİNELİ', key: 'N', cost: 40, half: 2.0, deep: 2.0, labour: 26 },
    trench: { name: 'Siper', label: 'SİPER', key: 'Z', cost: 25, half: 2.7, deep: 1.7, labour: 36 },
    bags: { name: 'Kum torbası', label: 'KUM TORBASI', key: 'X', cost: 10, half: 1.9, deep: 1.0, labour: 16 },
    wire: { name: 'Dikenli tel', label: 'TEL', key: 'V', cost: 10, half: 2.9, deep: 0.5, labour: 16 },
    mortar: { name: 'Stokes havan', label: 'HAVAN', key: 'H', cost: 55, half: 2.2, deep: 2.2, labour: 28 }
}; // labour: seconds of work for one man
export const DIG_PACE = { assault: 1, turn: 3, counter: 1 }, DIGGERS = { assault: 2, turn: 3, counter: 2 };
// The layout for those who would rather fight: placed in this order for as long as the points last
export const LAYOUTS = { prep: [['gun', -3.2, 8], ['trench', -11, 7.5], ['trench', 10, 9], ['bags', -18, 8], ['bags', 18, 8]], turn: [['wire', -1, -40.5], ['trench', -11, -36.2], ['trench', 10.5, -36.4], ['bags', -19, -35.2], ['bags', 19, -35.4], ['gun', 1.2, -34.2]] };
export const works = []; // { kind, x, z, done, cost, at, bags, planks, posts, wire, spots, ditch }

// Everything the player builds is drawn with four objects, filled again when something changes
export const soilMarks = new GroundMarks(60, flat(1, 1), new THREE.MeshBasicMaterial({ map: puffTexture, color: 0x241b14, transparent: true, opacity: 0.9, depthWrite: false }));
export const builtMesh = (geometry, material, max) => { const m = new THREE.InstancedMesh(geometry, material, max); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(m); return m; };
export const builtBags = builtMesh(bagGeo, sandbagMat, 420), builtPlanks = builtMesh(new THREE.BoxGeometry(0.28, 1.35, 0.07), woodMat, 420), builtPosts = builtMesh(new THREE.CylinderGeometry(0.05, 0.065, 1, 5), darkWoodMat, 160);
export const builtWire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9fb0c6, transparent: true, opacity: 0.6 })); builtWire.frustumCulled = false; builtWire.visible = false; scene.add(builtWire);

// The pieces of one work, in the order in which they are put in place
export function makePieces(w) {
    const { x, z } = w, { half } = WORKS[w.kind], jit = (r) => (Math.random() - 0.5) * r, bag = (bx, y, bz, yaw, tilt = 0) => w.bags.push([bx, y, bz, yaw + jit(0.16), tilt, 0.92 + Math.random() * 0.16, 0.8 + Math.random() * 0.4]);
    w.bags = []; w.planks = []; w.posts = []; w.wire = [];
    if (w.kind === 'trench') {
        for (let s = -half + 0.2; s <= half - 0.2; s += 0.31) { const px = x + s; w.planks.push([px, groundWithoutWorks(px, z - 1) - 0.28 + Math.random() * 0.1, z - 0.82, 0, 0, jit(0.07), 0.86], [px, groundWithoutWorks(px, z + 1) - 0.34 + Math.random() * 0.1, z + 0.82, 0, 0, jit(0.07), 0.8], [px, groundWithoutWorks(px, z) - 0.45, z + jit(0.08), 0, Math.PI / 2, 0, 0.85]); }
        for (const row of [0, 1, 2]) for (let s = -half + 0.5; s < half - 0.2; s += 0.96) { const px = x + s + (row ? 0.1 : 0), y = groundWithoutWorks(px, z - 1.2); if (row < 2) bag(px, y + 0.16, z - 1.2 - row * 0.42, 0); else if (s < half - 1) bag(px + 0.35, y + 0.45, z - 1.3, 0, 0.05); }
    } else if (w.kind === 'bags') {
        for (const row of [0, 1, 2]) for (let i = 0; i < 4 - (row > 1 ? 1 : 0); i++) { const px = x - half + 0.5 + i * 0.97 + (row % 2) * 0.45, y = getTerrainHeight(px, z); if (row === 1 && i === 3) continue; if (row === 0) { bag(px, y + 0.16, z - 0.22, 0); bag(px, y + 0.16, z + 0.22, 0); } else bag(px + (row > 1 ? 0.1 : 0), y + 0.16 + row * 0.3, z, 0, 0.03); }
    } else if (w.kind === 'gun') { // a ring of bags, open towards the south, the top row leaves a gap to shoot through
        const y = getTerrainHeight(x, z); for (let row = 0; row < 3; row++) for (let a = -2.0; a <= 2.0; a += 0.5) { const b = a + (row % 2) * 0.24; if (row === 2 && Math.abs(b) < 0.75 || b > 2.05) continue; bag(x + Math.sin(b) * 1.75, y + 0.15 + row * 0.29, z - Math.cos(b) * 1.75, -b); }
    } else if (w.kind === 'mortar') { // a half ring of bags, open to the south so the crew can work the tube
        const y = getTerrainHeight(x, z); for (let row = 0; row < 2; row++) for (let a = -1.7; a <= 1.7; a += 0.48) { const b = a + (row % 2) * 0.22; if (b > 1.75) continue; bag(x + Math.sin(b) * 1.85, y + 0.15 + row * 0.28, z - Math.cos(b) * 1.85, -b); }
    } else if (w.kind === 'wire') {
        for (let o = -half + 0.2; o <= half; o += 1.35) { const y = getTerrainHeight(x + o, z); w.posts.push([x + o, y + 0.42, z, 0.7, 0, 1.2], [x + o, y + 0.42, z, -0.7, 0, 1.2]); }
        for (let i = 0; i < 150; i++) for (const j of [i, i + 1]) { const o = -half + 0.2 + j * (half * 2 - 0.3) / 150, a = j * 0.66; w.wire.push(x + o, getTerrainHeight(x + o, z) + 0.46 + Math.sin(a) * 0.36, z + Math.cos(a) * 0.38); }
    }
}
// Hiding places. The side that looks north is ours; whoever comes from there finds the other side of the bags.
export function makeSpots(w) {
    w.spots = [];
    if (w.kind === 'trench') for (const o of [-1.9, -0.65, 0.65, 1.9]) w.spots.push({ x: w.x + o, z: w.z, kind: COVER_KIND.trench });
    if (w.kind === 'bags') for (const o of [-1.2, 0, 1.2]) for (const [side, dz] of [['enemy', -0.9], ['friendly', 0.9]]) w.spots.push({ x: w.x + o, z: w.z + dz, side, kind: COVER_KIND.bags });
    coverSpots.push(...w.spots);
}
export const pieceDummy = new THREE.Object3D(), pieceTint = new THREE.Color();
export function drawWorks() {
    const fill = (mesh, key, place) => {
        let n = 0;
        for (const w of works) {
            const list = w[key], upTo = Math.ceil(list.length * w.done);
            for (let i = 0; i < upTo && n < mesh.instanceMatrix.count; i++) {
                place(list[i]); pieceDummy.updateMatrix();
                mesh.setMatrixAt(n, pieceDummy.matrix);
                mesh.setColorAt(n++, pieceTint);
            }
        }
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }, d = pieceDummy;
    fill(builtBags, 'bags', ([x, y, z, yaw, tilt, s, shade]) => { d.position.set(x, y, z); d.rotation.set(0, yaw, tilt); d.scale.setScalar(s); pieceTint.setScalar(shade); });
    fill(builtPlanks, 'planks', ([x, y, z, yaw, lay, tilt, s]) => { d.position.set(x, y, z); d.rotation.set(lay, yaw, tilt); d.scale.set(1, s, 1); pieceTint.setScalar(0.9); });
    fill(builtPosts, 'posts', ([x, y, z, tx, tz, len]) => { d.position.set(x, y, z); d.rotation.set(tx, 0, tz); d.scale.set(1, len, 1); pieceTint.setScalar(1); });
    const line = works.filter((w) => w.kind === 'wire').flatMap((w) => w.wire.slice(0, Math.floor(w.wire.length * w.done / 6) * 6)); builtWire.visible = line.length > 0; builtWire.geometry.dispose(); builtWire.geometry = new THREE.BufferGeometry(); if (line.length) builtWire.geometry.setAttribute('position', new THREE.Float32BufferAttribute(line, 3)); builtWire.geometry.computeBoundingSphere();
    soilMarks.clear(); for (const w of works) if (w.kind === 'trench' && w.done > 0.1) for (const o of [-1.8, 0, 1.8]) soilMarks.add(w.x + o, w.z, o, 4.2, 4.0, 0.03);
    renderer.shadowMap.needsUpdate = true;
}
export function setDone(w, done) {
    w.done = done;
    if (w.ditch && Math.abs(w.ditch.deep - done) > 0.2 || w.ditch && done === 1) { w.ditch.deep = done; refreshGround(w.x, w.z); }
    if (done >= 1 && !w.spots) { makeSpots(w); if (w.kind === 'gun') setUpGun(w); if (w.kind === 'mortar') setUpMortar(w); }
    drawWorks();
}
export function addWork(kind, x, z, done = 1) {
    const { half, deep, cost } = WORKS[kind], w = { kind, x, z, done: 0, cost, at: state.phase, spots: null, ditch: null, labour: 0, diggers: [], assignIn: 0 };
    clearScenery(x, z, half, deep); if (kind === 'trench') { w.ditch = { x, z, half: half - 0.2, deep: 0 }; DUG.push(w.ditch); }
    makePieces(w); works.push(w); setDone(w, done); return w;
}
export function digOn(w, seconds) {
    w.labour += seconds; const done = Math.min(1, w.labour / WORKS[w.kind].labour); if (done < 1 && done - w.done < 0.07) return; setDone(w, done); if (done < 1) return;
    for (const u of w.diggers) if (u.alive && u.dig === w) { u.dig = null; if (!u.targetPos && w.kind !== 'gun') { const s = w.spots.find((o) => (!o.side || o.side === 'friendly') && !units.some((k) => k !== u && k.alive && (Math.hypot(k.root.position.x - o.x, k.root.position.z - o.z) < 0.8 || k.targetPos && Math.hypot(k.targetPos.x - o.x, k.targetPos.z - o.z) < 0.8))); if (s) u.targetPos = new THREE.Vector3(s.x, 0, s.z); } }
    w.diggers = []; updateBuildRow();
}
// Who digs: the nearest free men. Once it has begun only men close by are put on it, so that a squad that marched on is not called back.
export function updateSites(dt) {
    for (const w of works) {
        if (w.done >= 1 || (w.assignIn -= dt) > 0) continue; w.assignIn = 0.5; w.diggers = w.diggers.filter((u) => u.alive && !u.panic && u.dig === w);
        const want = DIGGERS[state.phase] - w.diggers.length; if (want <= 0) continue; const reach = w.begun ? 16 : 45, far = (u) => Math.hypot(u.root.position.x - w.x, u.root.position.z - w.z);
        const men = units.filter((u) => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.panic && !u.role && !u.dig && !u.bombOrder && !u.bayonetActive && !u.fallingBack && !u.indoors && !(u.digRest > state.time) && far(u) < reach).sort((a, b) => far(a) + a.rankLevel * 9 - far(b) - b.rankLevel * 9).slice(0, want);
        for (const u of men) { u.release(); u.post = null; u.targetPos = u.focusTarget = null; u.hunt = false; u.dig = w; w.diggers.push(u); } if (men.length && !w.begun) { w.begun = true; shoutFrom(men[0], SHOUTS.dig); }
    }
}
export function removeWork(w) {
    const wi = works.indexOf(w); if (wi >= 0) works.splice(wi, 1);
    if (w.spots) for (const s of w.spots) { const i = coverSpots.indexOf(s); if (i >= 0) coverSpots.splice(i, 1); }
    if (w.kind === 'gun' && ownGun && ownGun.pit === w) packGun();
    if (w.kind === 'mortar') { const pit = mortars.find((m) => m.pit === w); if (pit) pit.pack(); }
    if (w.ditch) { const di = DUG.indexOf(w.ditch); if (di >= 0) DUG.splice(di, 1); refreshGround(w.x, w.z); }
    drawWorks();
}
export function clearWorks() {
    packGun();
    for (const m of mortars) m.pack();
    while (works.length) removeWork(works[0]);
    if (DUG.length) { DUG.length = 0; refreshGround(0, 0, HALF_MAP); }
    restoreScenery();
    setTool(null);
    drawWorks();
}

// Why something cannot be built here, or null
export const overlaps = (x, z, hw, hd, x2, z2, hw2, hd2) => Math.abs(x - x2) < hw + hw2 && Math.abs(z - z2) < hd + hd2;
export function buildProblem(kind, x, z) {
    const { half, deep } = WORKS[kind], zone = ZONE[state.phase];
    if (zone && (x < zone.x0 || x > zone.x1 || z < zone.z0 || z > zone.z1)) return 'Çizilen alanın dışında.';
    if (!zone) {
        if (Math.abs(x) > 34 || z > 20 || z < -46) return 'Çok uzak.'; const men = units.filter((u) => u.type === 'infantry' && u.alive && !u.surrendered), near = (team, r) => men.some((u) => u.team === team && Math.hypot(u.root.position.x - x, u.root.position.z - z) < r);
        if (near('enemy', 9)) return 'Düşmanın burnunun dibinde kazılmaz.'; if (!near('friendly', 20)) return 'Yakında kazacak asker yok.';
    }
    for (const b of buildings) for (const o of [-half, 0, half]) if (insideBuilding(b, x + o, z, deep + 0.35)) return 'Binaya çok yakın.';
    for (const w of works) if (overlaps(x, z, half, deep, w.x, w.z, WORKS[w.kind].half + 0.2, WORKS[w.kind].deep + 0.2)) return 'Burada başka bir şey var.';
    for (const t of FIRE_TRENCHES) if (overlaps(x, z, half, deep, t.x, t.z, t.half + 0.4, 1.8)) return 'Burada zaten siper var.';
    if (overlaps(x, z, half, deep, GUN_NEST.x, GUN_NEST.z, 3.2, 3.2) || overlaps(x, z, half, deep, BARRICADE.x, BARRICADE.z, 3.6, 1.4)) return 'Burada zaten mevzi var.';
    if (kind === 'gun' && ownGun && ownGun.ready) return 'Makinelimiz zaten kurulu.';
    if (kind === 'mortar' && works.filter((w) => w.kind === 'mortar').length >= MORTAR.pits) return 'En fazla iki havan mevzisi kurulur.';
    for (const c of CRATERS) if (Math.hypot(Math.max(0, Math.abs(x - c.x) - half), z - c.z) < (c.burning ? c.r * 0.7 + 1 : kind === 'trench' ? c.r * 0.8 : 0)) return c.burning ? 'Burası yanıyor.' : 'Burası zaten çukur.';
    if (tankUnit && overlaps(x, z, half, deep, tankUnit.root.position.x, tankUnit.root.position.z, 1.8, 3)) return 'Burada tank duruyor.';
    return null;
}
// A finger or a mouse is not exact: if the place is taken, the nearest free one within three metres will do
export function freePlace(kind, x, z) {
    let why = buildProblem(kind, x, z); if (!why) return { x, z };
    for (let r = 0.5; r <= 3; r += 0.5) for (let a = 0; a < 16; a++) { const px = x + Math.cos(a * 0.3927) * r, pz = z + Math.sin(a * 0.3927) * r; if (!buildProblem(kind, px, pz)) return { x: px, z: pz }; }
    return { why };
}
export function build(kind, x, z, quiet = false) {
    const { cost, name } = WORKS[kind];
    if (state.supply < cost) { if (!quiet) showToast(`${name} için ${cost} ikmal gerekir, ${state.supply} kaldı.`, 2200); return null; }
    const at = freePlace(kind, x, z); if (at.why) { if (!quiet) showToast(at.why, 1800); return null; }
    state.supply -= cost; const w = addWork(kind, at.x, at.z, state.phase === 'prep' ? 1 : 0); if (!quiet) sfx.playSnowHit({ x: at.x, y: 0, z: at.z });
    if (state.tool && state.supply < WORKS[state.tool].cost) setTool(null);
    updateBuildRow(); return w;
}
export const canUndo = (w) => w.at === state.phase && (state.phase === 'prep' || w.done < 1);
export function undoWork() { const w = works.findLast(canUndo); if (!w) return; state.supply += w.cost; removeWork(w); updateBuildRow(); }
export function readyMade() { sfx.init(); const before = works.length; for (const [kind, x, z] of LAYOUTS[state.phase] || []) if (state.supply >= WORKS[kind].cost) build(kind, x, z, true); showToast(works.length > before ? 'Hazır düzen kuruldu. Beğenmediğini geri alabilirsin.' : 'Yeni bir şey koyacak ikmal ya da yer kalmadı.', 2600); }

// ---- Our machine gun: two men of the nearest squad leave it and work the Vickers ---
export function setUpGun(w) {
    const at = { x: w.x, z: w.z };
    const firstEver = !ownGun;
    if (!ownGun) setOwnGun(new HeavyGun('friendly', at, Math.PI));
    ownGun.at = at;
    // Never silently restore Vickers HP mid-battle when repositioned (only reset HP on fresh skirmish)
    ownGun.reset(firstEver);
    ownGun.pit = w;
    manGun();
}
export function packGun() { if (!ownGun) return; for (const u of ownGun.crew) { u.role = null; u.atGun = false; } ownGun.crew = []; ownGun.ready = false; ownGun.silentSaid = true; ownGun.base.visible = false; ownGun.pit = null; }
// from: take them from this squad if it has anyone to give
export function manGun(from = null) {
    const g = ownGun; if (!g || !g.ready) return; g.crew = g.crew.filter((u) => u.alive && u.role); const need = ['gunner', 'loader'].filter((r) => !g.crew.some((u) => u.role === r)); if (!need.length) return;
    const fit = (u) => u.type === 'infantry' && u.team === 'friendly' && u.alive && !u.panic && !u.role && !u.rankLevel && !u.surrendered, far = (u) => Math.hypot(u.root.position.x - g.at.x, u.root.position.z - g.at.z) + (u.experience ? 0 : 8) + (from && u.squad !== from ? 40 : 0);
    const men = units.filter(fit).sort((a, b) => far(a) - far(b)); need.forEach((role, i) => { const u = men[i]; if (!u) return; u.takeOrder(); u.targetPos = u.focusTarget = u.post = null; u.hunt = false; u.role = role; g.crew.push(u); });
    g.silentSaid = false; if (g.crew[0]) shoutFrom(g.crew[0], SHOUTS.manGun, 'gold');
}
export function setUpMortar(w) {
    const at = { x: w.x, z: w.z }; let pit = mortars.find((m) => m.pit === w) || mortars.find((m) => !m.ready);
    if (!pit) pit = new StokesMortar(at, w); pit.at = at; pit.pit = w; pit.place(); manMortar(pit);
}
export function manMortar(pit) {
    pit.crew = pit.crew.filter((u) => u.alive && u.role); const need = ['mortarGunner', 'mortarLoader'].filter((r) => !pit.crew.some((u) => u.role === r)); if (!need.length) return;
    const fit = (u) => u.type === 'infantry' && u.team === 'friendly' && u.alive && !u.panic && !u.role && !u.rankLevel && !u.surrendered, far = (u) => Math.hypot(u.root.position.x - pit.at.x, u.root.position.z - pit.at.z);
    const men = units.filter(fit).sort((a, b) => far(a) - far(b)); need.forEach((role, i) => { const u = men[i]; if (!u) return; u.takeOrder(); u.targetPos = u.focusTarget = u.post = null; u.hunt = false; u.role = role; pit.crew.push(u); });
}
export function orderMortar(pit, x, z) {
    if (!pit || !pit.ready) return;
    if (!pit.inRange(x, z)) { showToast(Math.hypot(x - pit.at.x, z - pit.at.z) < MORTAR.min ? 'Havan bu kadar yakına düşmez.' : 'Havan menzili dışında.', 2000); return; }
    pit.barrage = { x, z }; showToast('Havan o bölgeye baskı ateşi açacak.', 2200);
}
export const leaveGun = (u) => { if (!u.role) return; u.role = null; u.atGun = false; if (ownGun) ownGun.crew = ownGun.crew.filter((o) => o !== u); for (const m of mortars) m.crew = m.crew.filter((o) => o !== u); };

// ---- The ghost under the pointer, and the lines around the zone ---
export const ghost = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.52, side: THREE.DoubleSide, depthTest: false, depthWrite: false }));
const ghostBorder = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, 0.04, -0.5), new THREE.Vector3(0.5, 0.04, -0.5), new THREE.Vector3(0.5, 0.04, 0.5), new THREE.Vector3(-0.5, 0.04, 0.5)]), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }));
ghost.add(ghostBorder); ghost.visible = false; ghost.renderOrder = 8; ghost.frustumCulled = false; scene.add(ghost);
export const zoneLine = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 1.1, gapSize: 0.8, transparent: true, opacity: 0.65 })); zoneLine.visible = false; zoneLine.frustumCulled = false; scene.add(zoneLine);
export function drawZone() {
    const q = ZONE[state.phase]; zoneLine.visible = !!q && state.building; if (!zoneLine.visible) return; const pts = [], side = (x1, z1, x2, z2) => { const n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 1.5); for (let i = 0; i < n; i++) { const x = x1 + (x2 - x1) * i / n, z = z1 + (z2 - z1) * i / n; pts.push(new THREE.Vector3(x, getTerrainHeight(x, z) + 0.18, z)); } };
    side(q.x0, q.z0, q.x1, q.z0); side(q.x1, q.z0, q.x1, q.z1); side(q.x1, q.z1, q.x0, q.z1); side(q.x0, q.z1, q.x0, q.z0); zoneLine.geometry.dispose(); zoneLine.geometry = new THREE.BufferGeometry().setFromPoints(pts); zoneLine.computeLineDistances();
}
export function setTool(kind) {
    if (kind && state.supply < WORKS[kind].cost) { showToast(`${WORKS[kind].name} için ${WORKS[kind].cost} ikmal gerekir, ${state.supply} kaldı.`, 2200); kind = null; }
    if (kind) { sfx.init(); setBombAim(false); state.pointerOnCanvas = true; }
    state.tool = kind; ghost.visible = false; updateBuildRow();
    if (kind) {
        updateGhost(true);
        showToast(`${WORKS[kind].name}: ${onTouch() ? 'kurulacağı yere dokun' : 'yerine tıkla, sağ tık vazgeçer'}.`, 2400);
    }
    refreshAimBanner();
}
export function updateGhost(over = true) {
    if (!state.tool) { ghost.visible = false; return; }
    const hit = over && raycastAt(state.mouseScreen.x, state.mouseScreen.y).groundHits[0]; ghost.visible = !!hit; if (!hit) return;
    const at = freePlace(state.tool, hit.point.x, hit.point.z), x = at.why ? hit.point.x : at.x, z = at.why ? hit.point.z : at.z, { half, deep } = WORKS[state.tool];
    ghost.position.set(x, getTerrainHeight(x, z) + 0.28, z); ghost.scale.set(half * 2, 1, deep * 2); ghost.material.color.setHex(at.why ? 0xf87171 : 0x34d399);
    ghostBorder.material.color.setHex(at.why ? 0xfecaca : 0xa7f3d0);
}
export function placeAt(x, y) { const hit = raycastAt(x, y).groundHits[0]; if (hit && state.tool) build(state.tool, hit.point.x, hit.point.z); }
export function updateBuildRow() {
    document.getElementById('supply').textContent = `İKMAL ${state.supply}`;
    for (const [kind, w] of Object.entries(WORKS)) { const b = document.getElementById(`build-${kind}`); b.innerHTML = `<span class="key">[${w.key}] </span>${w.label}<small>${w.cost}</small>`; b.disabled = state.supply < w.cost; b.classList.toggle('on', state.tool === kind); }
    document.getElementById('btn-undo').disabled = !works.some(canUndo);
    const readyMadeBtn = document.getElementById('btn-ready-made');
    if (readyMadeBtn) readyMadeBtn.disabled = !(state.phase === 'prep' || state.phase === 'turn') || state.supply < 10;
    const ordersBtn = document.getElementById('btn-orders');
    if (ordersBtn) ordersBtn.disabled = state.phase === 'prep';
}
export function openBuilding(on) { state.building = on; if (!on) setTool(null); document.body.classList.toggle('building', on); drawZone(); updateBuildRow(); }

// ---- The phases (FPS-independent real-time countdowns via realNow()) ---
export function enterPhase(phase, seconds = 0) {
    state.phase = phase;
    state.phaseSpan = seconds;
    state.phaseLeft = seconds;
    state.phaseDeadline = seconds > 0 ? realNow() + seconds * 1000 : 0;
    for (const p of ['prep', 'turn']) document.body.classList.toggle(p, phase === p);
    showPhase();
    updateHUD();
}
export function showPhase() {
    if (state.phaseDeadline > 0 && state.phase === 'turn') {
        state.phaseLeft = Math.max(0, (state.phaseDeadline - realNow()) / 1000);
    }
    const left = state.phaseLeft > 0 ? ` · ${Math.ceil(state.phaseLeft)} sn` : '';
    const title = `${{ prep: 'HAZIRLIK', assault: 'HÜCUM', turn: 'MEVZİYİ ÇEVİR', counter: 'KARŞI TAARRUZ' }[state.phase]} · ${state.battleNo || 1}/5`;
    const note = { prep: 'Mevzini kur, mangaları yerleştir', assault: 'Kuzeydeki çiftlik evini al', turn: `Almanlar dönmeden kuzeye mevzi kur${left}`, counter: 'Çiftliği tut, dalgaları kır' }[state.phase];
    if (phaseTitle.textContent !== title) phaseTitle.textContent = title;
    if (phaseNote.textContent !== note) phaseNote.textContent = note;
    // Single fixed primary [SPACE] button label (no duplicate HAZIRIM button!)
    const chargeLabel = document.getElementById('btn-charge-label');
    if (chargeLabel) {
        const nextTxt = state.phase === 'prep' ? 'SAVAŞA BAŞLA' : state.phase === 'turn' ? 'HAZIRIM' : state.phase === 'counter' ? 'SAVUNMA' : 'TAARRUZ';
        if (chargeLabel.textContent !== nextTxt) chargeLabel.textContent = nextTxt;
    }
    const timed = (state.phase === 'turn' || state.phase === 'counter') && state.phaseLeft > 0;
    const span = state.phaseSpan || (state.phase === 'turn' ? 45 : 18);
    phaseGrip.style.display = timed ? 'block' : '';
    if (timed) phaseGrip.firstElementChild.style.width = `${Math.max(0, Math.min(100, (1 - state.phaseLeft / span) * 100))}%`;
}
export const nearHouse = (u, reach) => u.indoors || Math.hypot(u.root.position.x - HOUSE.x, u.root.position.z - HOUSE.z) < reach;
export function houseHeldBy(team) {
    const ours = units.filter((u) => u.team === team && u.type === 'infantry' && u.alive && !u.surrendered && nearHouse(u, 8));
    const foes = units.filter((u) => u.team !== team && u.type === 'infantry' && u.alive && !u.surrendered && !u.fled && u.panic !== 'flee' && nearHouse(u, 9));
    return ours.filter((u) => u.panic !== 'flee').length >= 2 && foes.length === 0;
}
export function bringReserves() {
    if (state.reservesIn) return; state.reservesIn = true;
    const born = [];
    for (let i = 0; i < 10; i++) {
        const squad = squads.slice().sort((a, b) => a.men.filter((u) => u.alive).length - b.men.filter((u) => u.alive).length)[0];
        const x = -12 + i * 2.6, z = 29.5 + (i % 2) * 1.4, u = new InfantrySoldier(`reserve_${i}`, 'friendly', ALLIED_NAMES[40 + i], x, z, i === 0 ? 2 : i < 4 ? 1 : 0);
        [u.age, u.home, u.trade] = ALLIED_LIVES[40 + i]; u.squad = squad; squad.men.push(u); units.push(u); born.push(u);
        u.targetPos = new THREE.Vector3(x * 0.4, 0, -18 - (i % 3));
    }
    born.forEach((u, i) => { u.friend = born[i ^ 1]; });
    state.bombsLeft = (state.bombsLeft || 0) + 6;
    updateBombButton();
    showToast('Geriden on kişilik takviye ve +6 el bombası geldi!', 4200);
}
export function beginTurn() {
    if (state.phase !== 'assault' || state.battleEnded || state.houseOurs) return;
    state.houseOurs = true;
    for (const u of squadOf('enemy')) if (u.alive && !u.surrendered && !u.fled) { u.morale = 6; u.routed = true; u.panic = 'flee'; u.panicTime = 0; u.panicGoal = u.fleeGoal(); u.release(); }
    if (heavyGun && heavyGun.ready) heavyGun.wreck('Makineli yuvası sustu');
    enterPhase('turn', 45); state.turnedAt = state.time; state.supply += SUPPLY.turn; bringReserves(); openBuilding(true);
    const line = squadOf('friendly').filter((u) => u.alive); if (line.length) { state.camTarget.set(line.reduce((n, u) => n + u.root.position.x, 0) / line.length, 0, line.reduce((n, u) => n + u.root.position.z, 0) / line.length); updateCamera(); }
    const lead = squads.map((s) => s.leader).find(Boolean); if (lead) shoutFrom(lead, ['Ev bizim! Kuzeye dönün, kazın!', 'Çiftlik alındı, mevziyi çevirin!'], 'gold', true);
    showToast('Çiftlik alındı! Takviye ve ikmal geldi. 45 saniyen var: mevziyi kuzeye çevir.', 7000);
}
export const WAVES = [7, 8, 8];
export function spawnWave() {
    const n = WAVES[state.wave]; if (!n) return;
    for (let i = 0; i < n; i++) {
        const idx = 13 + WAVES.slice(0, state.wave).reduce((n, v) => n + v, 0) + i, x = -14 + i * 4.6 + (state.wave % 2) * 1.2, z = -50 - (i % 3) * 1.3;
        const u = new InfantrySoldier(`wave_${state.wave}_${i}`, 'enemy', ENEMY_NAMES[idx], x, z + 8, i === 0 ? 2 : i < 4 ? 1 : 0);
        [u.age, u.home, u.trade] = ENEMY_LIVES[idx]; u.attacker = true; u.bombs = i % 3 === 0 ? 1 : 0; u.leap = 0; u.friend = null;
        u.targetPos = new THREE.Vector3(x * 0.35, 0, -36); units.push(u);
    }
    if (state.wave < 2) {
        const posts = sniperPosts(), post = posts[state.wave === 0 ? 2 : 3];
        units.push(new Sniper(`sniper_wave_${state.wave}`, post, state.wave === 0 ? 'Gewehr 98' : 'Lee-Enfield'));
    }
    state.wave++;
    state.waveDue = 34;
    state.waveDeadline = realNow() + 34000;
    state.waveAt = realNow();
    state.phaseLeft = 0;
    showToast(`${state.wave}. dalga kuzeyden geliyor.`, 3200);
}
export function startCounter() {
    if (state.phase !== 'turn') return; openBuilding(false); enterPhase('counter');
    state.wave = 0; state.waveDue = 12; state.waveDeadline = realNow() + 12000;
    showToast('Kuzeyden Almanlar geliyor. Çiftliği tut.', 4200);
}
export function updateCounter(dt) {
    if (state.phase !== 'counter' || state.battleEnded) return;
    const coming = squadOf('enemy').filter((u) => u.alive && !u.surrendered && !u.fled && u.panic !== 'flee');
    if (state.wave < WAVES.length) {
        state.waveDue = Math.max(0, (state.waveDeadline - realNow()) / 1000);
        if (state.waveDue <= 0) spawnWave();
    }
    const taken = units.filter((u) => u.team === 'enemy' && u.attacker && u.alive && !u.surrendered && u.panic !== 'flee' && (u.indoors || Math.hypot(u.root.position.x - HOUSE.x, u.root.position.z - HOUSE.z) < 6)).length;
    const held = units.filter((u) => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.surrendered && u.panic !== 'flee' && (u.indoors || u.cover) && Math.hypot(u.root.position.x - HOUSE.x, u.root.position.z - HOUSE.z) < 12).length;
    state.farmLost = taken >= 3 && taken >= held ? (state.farmLost || 0) + dt : 0;
    if (state.wave > 0 && state.farmLost > 2.2) { endBattle(false); return; }
    if (state.wave >= WAVES.length && !coming.length) endBattle(true);
    if (state.wave >= WAVES.length && (realNow() - (state.waveAt || realNow())) > 48000) {
        const ours = units.filter((u) => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.surrendered && u.panic !== 'flee' && nearHouse(u, 10)).length;
        endBattle(ours >= 2 && taken < 2);
    }
}
export function startPrep() {
    state.supply = SUPPLY.start; enterPhase('prep'); openBuilding(true);
    showToast(onTouch() ? 'Siper, torba, tel seç ve yerine dokun. Acelen varsa HAZIR DÜZEN, sonra SAVAŞA BAŞLA.' : 'Siper, kum torbası ve tel seçip yerine tıkla. Acelen varsa HAZIR DÜZEN, sonra SAVAŞA BAŞLA.', 9000);
}
export function startAssault() {
    if (state.phase !== 'prep') return; sfx.init(); openBuilding(false); enterPhase('assault');
    const leaders = squads.map((s) => s.leader).filter(Boolean); if (leaders[0]) { sfx.playTrenchWhistle(leaders[0].root.position); sfx.playCharge(leaders[0].root.position); } for (const u of leaders) { u.gestureTimer = 1.2; shoutFrom(u, SHOUTS.orderMove, 'gold'); }
    showToast(onTouch() ? 'Birliğe dokun, sonra gideceği yere veya düşmana dokun.' : 'Birlik seç ([1]-[4] manga, [5] süvari, [6] tank). Düşmana sol tık: saldır · sağ tık: menü.', 8000);
}
export function updatePhase(dt) {
    showPhase(); updateSites(dt);
    if (state.battleEnded) return;
    if (state.phase === 'assault' && (houseHeldBy('friendly') || !squadOf('enemy').some((u) => u.alive && !u.surrendered && !u.fled))) beginTurn();
    if (state.phase === 'assault') {
        const fit = squadOf('friendly').filter((u) => u.alive && !u.surrendered && u.panic !== 'flee' && u.panic !== 'freeze').length;
        state.assaultStuck = fit < 4 ? (state.assaultStuck || 0) + dt : 0;
        if (state.assaultStuck > 18) { endBattle(false, true); return; }
    }
    if (state.phase === 'turn') {
        state.phaseLeft = Math.max(0, (state.phaseDeadline - realNow()) / 1000);
        if (state.phaseLeft <= 0) startCounter();
    }
    updateCounter(dt);
}

export function standable(x, z) {
    for (const c of CRATERS) if (c.burning) { const d = Math.hypot(x - c.x, z - c.z); if (d < 2.2) { x = c.x + (x - c.x || 0.1) / (d || 0.1) * 2.4; z = c.z + (z - c.z) / (d || 0.1) * 2.4; } }
    x = THREE.MathUtils.clamp(x, -HALF_MAP + 4, HALF_MAP - 4); z = THREE.MathUtils.clamp(z, -HALF_MAP + 4, HALF_MAP - 4);
    for (const b of buildings) if (insideBuilding(b, x, z, 0.5)) { // to the nearer long side
        const dx = x - b.x, dz = z - b.z, lx = dx * b.c - dz * b.s, lz = (dx * b.s + dz * b.c >= 0 ? 1 : -1) * (b.hd + 0.9); x = b.x + lx * b.c + lz * b.s; z = b.z - lx * b.s + lz * b.c;
    }
    return new THREE.Vector3(x, getTerrainHeight(x, z), z);
}
// Where each man goes. Squads keep side by side, in the order they stand now; each fans out in two open ranks facing the way it walks.
// With seekCover, men whose place is near a hole, a wall or a trench take that instead.
export function formation(men, point, seekCover = false) {
    const goals = new Map(); if (!men.length) return goals;
    const mean = (list, axis) => list.reduce((s, u) => s + u.root.position[axis], 0) / list.length;
    let fx = point.x - mean(men, 'x'), fz = point.z - mean(men, 'z'); const len = Math.hypot(fx, fz); if (len < 5) { fx = 0; fz = -1; } else { fx /= len; fz /= len; }
    const along = (x, z) => x * fx + z * fz, across = (x, z) => -x * fz + z * fx;
    const groups = [...new Set(men.map((u) => u.squad))].map((s) => men.filter((u) => u.squad === s)).sort((a, b) => across(mean(a, 'x'), mean(a, 'z')) - across(mean(b, 'x'), mean(b, 'z')));
    const taken = seekCover ? units.filter((u) => u.alive && u.type === 'infantry' && !men.includes(u)).map((u) => u.targetPos || u.root.position) : [];
    groups.forEach((group, g) => {
        const off = (g - (groups.length - 1) / 2) * 11, cx = point.x - fz * off, cz = point.z + fx * off; let left = [...group];
        if (seekCover) {
            const near = coverSpots.filter((s) => (!s.side || s.side === 'friendly') && Math.hypot(s.x - cx, s.z - cz) < 6.5 && along(s.x - cx, s.z - cz) < 4).sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
            for (const s of near) {
                if (!left.length) break; if (taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < 0.9)) continue;
                const u = left.reduce((a, b) => (Math.hypot(a.root.position.x - s.x, a.root.position.z - s.z) <= Math.hypot(b.root.position.x - s.x, b.root.position.z - s.z) ? a : b));
                const spot = new THREE.Vector3(s.x, getTerrainHeight(s.x, s.z), s.z); goals.set(u, spot); taken.push(spot); left = left.filter((o) => o !== u);
            }
        }
        const width = Math.max(1, Math.ceil(left.length / 2)); const ahead = (u) => along(u.root.position.x, u.root.position.z) - (u.rankLevel ? 99 : 0); left.sort((a, b) => ahead(b) - ahead(a)); // the leader walks in the second rank
        for (let row = 0; row * width < left.length; row++) left.slice(row * width, (row + 1) * width).sort((a, b) => across(a.root.position.x, a.root.position.z) - across(b.root.position.x, b.root.position.z)).forEach((u, i, rank) => {
            const side = (i - (rank.length - 1) / 2) * 2.1 + (row % 2) * 1.0 + around(0.35), back = row * 2.8 + around(0.5); goals.set(u, standable(cx - fz * side - fx * back, cz + fx * side - fz * back));
        });
    });
    return goals;
}

// An order runs through a squad from its leader. Without one it takes its time, and each man starts when he makes up his mind.
export function hearOrder(u) { u.orderLag = u.squad && u.squad.leader && !u.squad.leader.panic ? 0.05 + Math.random() * 0.35 : 0.8 + Math.random() * 1.8; }
export const lead = (squad, list) => { if (squad.leader && !squad.leader.panic) { squad.leader.gestureTimer = Math.max(squad.leader.gestureTimer, 0.6); shoutFrom(squad.leader, list, 'gold'); } };

export function issueGroupOrder(point, focusEnemy = null) {
    if (state.phase === 'prep') { focusEnemy = null; point = point.clone(); if (point.z < PREP_LINE) { point.z = PREP_LINE; showToast('Düdükten önce bu çizgiyi geçemezler.', 2000); } }
    const sel = Array.from(state.selectedUnits).filter(u => u.alive);
    if (sel.length === 0) return;
    wpRing.material.color.setHex(focusEnemy ? 0xfb7185 : 0x34d399);
    wpRing.position.set(point.x, getTerrainHeight(point.x, point.z) + 0.14, point.z);
    wpRing.visible = true;

    const men = sel.filter((u) => u.type === 'infantry' && !u.role), goals = focusEnemy ? null : formation(men, point, true);
    let refused = 0;
    for (const u of men) {
        u.post = goals ? goals.get(u) : null; // his place in the squad: a man who was too afraid to come follows once he is himself again
        if (u.panic) { if (refused++ === 0) shoutFrom(u, SHOUTS.refuse, 'panic'); continue; } // a man in panic does not hear orders
        u.takeOrder(); u.focusTarget = focusEnemy; u.targetPos = goals ? u.post.clone() : null; hearOrder(u);
    }
    for (const s of new Set(men.map((u) => u.squad))) if (s) lead(s, focusEnemy ? SHOUTS.orderFire : SHOUTS.orderMove);
    if (tankUnit && tankUnit.selected && tankUnit.alive) {
        tankUnit.fireMode = 'auto';
        tankUnit.focusTarget = focusEnemy;
        tankUnit.targetPos = focusEnemy ? null : point.clone();
        if (!men.length) spawnBark(tankUnit.root.position, 'Tank ilerliyor!', 'friendly');
    }
    const cav = sel.filter((u) => u.type === 'cavalry' && u.alive);
    if (cav.length) {
        const cx = cav.reduce((s, u) => s + u.root.position.x, 0) / cav.length;
        const cz = cav.reduce((s, u) => s + u.root.position.z, 0) / cav.length;
        let fx = point.x - cx, fz = point.z - cz;
        const flen = Math.hypot(fx, fz);
        if (flen < 2) { fx = 0; fz = -1; } else { fx /= flen; fz /= flen; }
        cav.forEach((u, i) => {
            if (u.panic) return;
            u.takeOrder();
            u.focusTarget = focusEnemy;
            if (!focusEnemy) {
                const row = i < 3 ? 0 : 1;
                const col = row === 0 ? (i - 1) : (i - 3.5);
                const side = col * 2.9, back = row * 2.7;
                u.targetPos = standable(point.x - fz * side - fx * back, point.z + fx * side - fz * back);
            } else {
                u.targetPos = null;
            }
        });
        if (!men.length && !tankUnit?.selected) spawnBark(cav[0].root.position, focusEnemy ? 'Süvari hedefe yöneldi!' : 'Süvari dörtnala!', 'friendly');
    }
    if (tankUnit && tankUnit.selected && !focusEnemy) {
        const pts = [];
        for (let i = 0; i <= 12; i++) {
            const t = i / 12, px = THREE.MathUtils.lerp(tankUnit.root.position.x, point.x, t), pz = THREE.MathUtils.lerp(tankUnit.root.position.z, point.z, t);
            pts.push(new THREE.Vector3(px, getTerrainHeight(px, pz) + 0.16, pz));
        }
        pathLine.geometry.setFromPoints(pts); pathLine.computeLineDistances(); pathLine.visible = true;
    }
}

// =========================================================================
// SMART LEFT-CLICK ATTACK & CONTEXTUAL RIGHT-CLICK ATTACK ORDERS
// =========================================================================
function resolveTargetUnit(targetInfo) {
    if (!targetInfo) return null;
    if (targetInfo.unit && targetInfo.unit.alive) return targetInfo.unit;
    if (targetInfo.kind === 'mg' && heavyGun && heavyGun.ready) {
        const gunner = heavyGun.man('gunner') || heavyGun.crew.find((c) => c.alive);
        if (gunner) return gunner;
        return { alive: true, team: 'enemy', type: 'gun', isHard: true, surrendered: false, indoors: false, root: { position: new THREE.Vector3(GUN_NEST.x, getTerrainHeight(GUN_NEST.x, GUN_NEST.z), GUN_NEST.z) }, takeDamage(dmg) { if (heavyGun && heavyGun.ready) heavyGun.blast(GUN_NEST, dmg * 0.7); }, scare() {}, exposure() { return 0.7; } };
    }
    if (targetInfo.kind === 'house') {
        const inEnemy = units.find((u) => u.team === 'enemy' && u.alive && !u.surrendered && u.indoors);
        if (inEnemy) return inEnemy;
        return { alive: true, team: 'enemy', type: 'house', isHard: true, surrendered: false, indoors: false, root: { position: new THREE.Vector3(HOUSE.x, HOUSE.floorY + 1.2, HOUSE.z) }, takeDamage() {}, scare() {}, exposure() { return 0.45; } };
    }
    return null;
}

export function smartAttackTarget(targetInfo) {
    if (state.phase === 'prep' || state.paused || !targetInfo) return;
    sfx.init();
    const target = resolveTargetUnit(targetInfo);
    if (!target) return;
    const pos = target.root.position;
    const sel = Array.from(state.selectedUnits).filter((u) => u.alive);
    if (!sel.length) return;

    wpRing.material.color.setHex(0xfb7185);
    wpRing.position.set(pos.x, getTerrainHeight(pos.x, pos.z) + 0.16, pos.z);
    wpRing.visible = true;

    const men = sel.filter((u) => u.type === 'infantry' && !u.role);
    let refused = 0;
    for (const u of men) {
        u.post = null;
        if (u.panic) { if (refused++ === 0) shoutFrom(u, SHOUTS.refuse, 'panic'); continue; }
        u.takeOrder();
        u.focusTarget = target;
        hearOrder(u);
        const dist = u.root.position.distanceTo(pos);
        const canShootNow = dist <= RIFLE_RANGE - 1 && sees(u, target);
        if (canShootNow) {
            // Already in range & LOS: fire from current cover/position
            u.targetPos = null;
        } else {
            // Advance into range taking the nearest crater, wall, sandbag, or trench cover
            const spot = findAttackCoverSpot(u, pos, RIFLE_RANGE - 1.5);
            u.targetPos = spot || null;
        }
    }
    for (const s of new Set(men.map((u) => u.squad))) if (s) lead(s, SHOUTS.orderFire);

    if (tankUnit && tankUnit.selected && tankUnit.alive) {
        tankUnit.focusTarget = target;
        tankUnit.targetPos = null;
        tankUnit.fireMode = 'auto'; // Hotchkiss vs infantry, 6-pdr cannon vs hard emplacements/house/field gun
        pathLine.visible = false;
        if (!men.length) spawnBark(tankUnit.root.position, targetInfo.hard ? '6-pdr top nişan alıyor!' : 'Makineli hedefe kilitlendi!', 'friendly');
    }

    const cav = sel.filter((u) => u.type === 'cavalry' && u.alive && !u.panic);
    if (cav.length) {
        const avgDist = cav.reduce((s, u) => s + Math.hypot(u.root.position.x - pos.x, u.root.position.z - pos.z), 0) / cav.length;
        const goodChargeTarget = targetInfo.kind === 'sniper' || targetInfo.kind === 'fieldGun' || (targetInfo.kind === 'infantry' && avgDist < 24);
        if (goodChargeTarget && state.cavalryChargeCooldown <= 0) {
            orderCavalryCharge(targetInfo);
            return;
        }
        // Otherwise flank & harass with Lee-Enfield carbines (warn if MG 08 is active!)
        for (const u of cav) {
            u.takeOrder();
            u.focusTarget = target;
            u.harassMode = true;
            u.targetPos = null;
        }
        if (targetInfo.kind === 'mg' && heavyGun && heavyGun.ready && heavyGun.man('gunner')) {
            spawnBark(cav[0].root.position, CAVALRY_SHOUTS.mgDanger[0], 'panic');
        } else if (!men.length && !tankUnit?.selected) {
            spawnBark(cav[0].root.position, CAVALRY_SHOUTS.harass[0], 'friendly');
        }
    }
    showToast(`Hedef: ${targetInfo.label} — ateş emri verildi.`, 2200);
}

export function orderCavalryCharge(targetInfo) {
    if (state.phase === 'prep' || state.paused || !targetInfo) return;
    sfx.init();
    if (state.cavalryChargeCooldown > 0) {
        showToast(`Süvari hücumu için ${Math.ceil(state.cavalryChargeCooldown)} sn bekle.`, 1800);
        return;
    }
    const target = resolveTargetUnit(targetInfo);
    const cav = [...state.selectedUnits].filter((u) => u.type === 'cavalry' && u.alive && !u.panic);
    if (!target || !cav.length) return;

    state.cavalryChargeCooldown = 12.0;
    sfx.playCavalryBugle(cav[0].root.position);
    sfx.playHorseWhinny(cav[cav.length >> 1].root.position, false);

    for (const u of cav) u.startCharge(target);
    const barkLine = targetInfo.kind === 'sniper'
        ? CAVALRY_SHOUTS.sniperHunt[0]
        : targetInfo.kind === 'fieldGun'
            ? CAVALRY_SHOUTS.gunHunt[0]
            : CAVALRY_SHOUTS.charge[0];
    spawnBark(cav[0].root.position, barkLine, 'gold');

    wpRing.material.color.setHex(0xf472b6);
    wpRing.position.set(target.root.position.x, getTerrainHeight(target.root.position.x, target.root.position.z) + 0.16, target.root.position.z);
    wpRing.visible = true;
    showToast(`SÜVARİ HÜCUMU! Hedef: ${targetInfo.label}`, 2800);
}

export function orderCavalryHarass(targetInfo) {
    if (state.phase === 'prep' || state.paused || !targetInfo) return;
    sfx.init();
    const target = resolveTargetUnit(targetInfo);
    const cav = [...state.selectedUnits].filter((u) => u.type === 'cavalry' && u.alive && !u.panic);
    if (!target || !cav.length) return;

    for (const u of cav) {
        u.takeOrder();
        u.focusTarget = target;
        u.harassMode = true;
        u.targetPos = null;
    }
    spawnBark(cav[0].root.position, CAVALRY_SHOUTS.harass[0], 'friendly');
    wpRing.material.color.setHex(0xf472b6);
    wpRing.position.set(target.root.position.x, getTerrainHeight(target.root.position.x, target.root.position.z) + 0.16, target.root.position.z);
    wpRing.visible = true;
    showToast(`Karabina ile taciz: ${targetInfo.label}`, 2400);
}

export function orderSuppressTarget(targetInfo) {
    if (state.phase === 'prep' || state.paused || !targetInfo) return;
    sfx.init();
    const target = resolveTargetUnit(targetInfo);
    const men = pickedMen();
    if (!target || !men.length) return;
    wpRing.material.color.setHex(0xf59e0b);
    wpRing.position.set(target.root.position.x, getTerrainHeight(target.root.position.x, target.root.position.z) + 0.16, target.root.position.z);
    wpRing.visible = true;
    for (const u of men) {
        if (u.panic) continue;
        u.takeOrder();
        u.targetPos = null;
        u.focusTarget = target;
        u.suppressMode = true;
        u.suppressTimer = 9.5;
        hearOrder(u);
    }
    for (const s of new Set(men.map((u) => u.squad))) if (s) lead(s, SHOUTS.suppress);
    showToast(`Baskı ateşi: ${targetInfo.label} yoğun ateş altında!`, 2400);
}

export function orderBayonetTarget(targetInfo) {
    if (state.phase === 'prep' || state.paused || !targetInfo) return;
    sfx.init();
    if (state.bayonetCooldown > 0) { showToast(`Süngü hücumu için ${Math.ceil(state.bayonetCooldown)} sn bekle.`, 1800); return; }
    const target = resolveTargetUnit(targetInfo);
    const men = pickedMen();
    if (!target || !men.length) return;
    state.bayonetCooldown = 14.0;
    sfx.playTrenchWhistle(men[0].root.position);
    sfx.playCharge(men[men.length >> 1].root.position);
    const cries = ['SÜNGÜ TAK!', 'İLERİ HÜCUM!', 'ALLAH ALLAH!'];
    men.forEach((u, i) => {
        if (u.panic) return;
        u.takeOrder();
        u.focusTarget = target;
        u.targetPos = null;
        if (u.startBayonetCharge() && i % 3 === 0) spawnBark(u.root.position, cries[i % cries.length], 'gold');
    });
    wpRing.material.color.setHex(0xef4444);
    wpRing.position.set(target.root.position.x, getTerrainHeight(target.root.position.x, target.root.position.z) + 0.16, target.root.position.z);
    wpRing.visible = true;
    showToast(`SÜNGÜ HÜCUMU! Hedef: ${targetInfo.label}`, 2800);
}

export function orderBombTarget(targetInfo) {
    if (state.phase === 'prep' || state.paused || !targetInfo) return;
    sfx.init();
    if (state.bombCooldown > 0) { showToast(`El bombası için ${Math.ceil(state.bombCooldown)} sn bekle.`, 1800); return; }
    if ((state.bombsLeft || 0) <= 0) { showToast('El bombası kalmadı.', 2000); return; }
    const target = resolveTargetUnit(targetInfo);
    if (!target) return;
    const pt = target.root.position.clone();
    const gun = targetInfo.kind === 'mg';
    let spot = null;
    if (targetInfo.kind === 'house' && HOUSE.windows.length) {
        spot = HOUSE.windows.find((w) => w.user && w.user.team === 'enemy') || HOUSE.windows[0];
        pt.set(spot.x + spot.nx * 0.5, 0, spot.z + spot.nz * 0.5);
    }
    const candidates = bombMen().map((u) => {
        const d = Math.hypot(u.root.position.x - pt.x, u.root.position.z - pt.z);
        return { u, d, over: d - MILLS.range[u.experience] };
    }).sort((a, b) => a.over - b.over);
    const maxThrowers = Math.min(MILLS.throwers, state.bombsLeft || 0);
    const chosen = candidates.filter((m) => m.over <= MILLS.runUp + 6).slice(0, maxThrowers);
    if (!chosen.length) { showToast('Bomba atmak için askerleri hedefe biraz daha yaklaştır.', 2400); return; }
    orderBombs({ point: pt, spot, gun, men: chosen });
    showToast(`${chosen.length} asker ${targetInfo.label} hedefine el bombası atıyor!`, 2400);
}

export function orderTankMode(targetInfo, mode) {
    if (state.phase === 'prep' || state.paused || !targetInfo) return;
    if (!tankUnit || !tankUnit.alive || !tankUnit.selected) return;
    sfx.init();
    const target = resolveTargetUnit(targetInfo);
    if (!target) return;
    tankUnit.focusTarget = target;
    tankUnit.fireMode = mode;
    tankUnit.targetPos = mode === 'crush' ? target.root.position.clone() : null;
    pathLine.visible = false;
    wpRing.material.color.setHex(0xfb923c);
    wpRing.position.set(target.root.position.x, getTerrainHeight(target.root.position.x, target.root.position.z) + 0.16, target.root.position.z);
    wpRing.visible = true;
    const msg = mode === 'cannon_hold'
        ? `Mark I sabit 6-pdr top ateşi açıyor: ${targetInfo.label}`
        : mode === 'mg'
            ? `Mark I Hotchkiss makineliyle tarıyor: ${targetInfo.label}`
            : `Mark I hedefin üzerine sürüyor: ${targetInfo.label}`;
    spawnBark(tankUnit.root.position, mode === 'cannon_hold' ? '6-pdr sabit ateş!' : mode === 'mg' ? 'Makineli tarama!' : 'İleri, ezip geçin!', 'friendly');
    showToast(msg, 2400);
}

// [C]: everyone in the picked squads goes to the nearest hiding place. Whoever finds none lies down where he is and shoots from there, until the next order.
export function pickedMen() {
    return [...state.selectedUnits].filter((u) => u.type === 'infantry' && u.alive && !u.role);
}
export function orderCover() {
    sfx.init(); if (state.phase === 'prep') return; const men = pickedMen(); if (!men.length) { showToast('Önce bir manga seç.', 2000); return; }
    for (const u of men) { u.post = null; if (!u.panic && !u.indoors) { u.takeOrder(); u.targetPos = u.focusTarget = null; } }
    for (const u of men) {
        if (u.panic || u.indoors) continue; hearOrder(u); if (u.cover && u.cover !== COVER_KIND.indoors && !(tankUnit && tankUnit.alive && tankUnit.speed > 0.2 && u.cover.label === 'Tankın arkasında')) continue; // already in a good place
        const spot = findCoverSpot(u, 12); if (spot) u.targetPos = spot; else { u.startDrill('prone', null, Infinity); u.drill.ordered = true; }
    }
    for (const s of new Set(men.map((u) => u.squad))) lead(s, SHOUTS.orderCover);
    wpRing.visible = false; showToast('Siper al! Siper bulamayan yere yatıyor.', 2200);
}

// [R]: the picked squads run back to their own trench and catch their breath there. Even men in panic do this one, except those who cannot move at all.
export function northWindow(u) {
    const free = HOUSE.windows.filter((s) => s.nz < -0.25 && (!s.user || s.user === u || s.user.team === 'enemy'));
    return free.sort((a, b) => Math.hypot(a.x - u.root.position.x, a.z - u.root.position.z) - Math.hypot(b.x - u.root.position.x, b.z - u.root.position.z))[0] || null;
}
export function orderDefend() {
    sfx.init();
    const picked = [...state.selectedUnits].filter((u) => u.type === 'infantry' && u.alive && !u.role);
    const men = picked.length ? picked : squadOf('friendly').filter((u) => u.alive && !u.role);
    for (const u of men) {
        if (u.panic) continue; u.takeOrder(); u.focusTarget = null;
        if (u.indoors) { const s = northWindow(u); if (s) u.goTo(s); continue; }
        const north = coverSpots.filter((s) => (!s.side || s.side === 'friendly') && s.z < -30).sort((a, b) => Math.hypot(a.x - u.root.position.x, a.z - u.root.position.z) - Math.hypot(b.x - u.root.position.x, b.z - u.root.position.z))[0];
        const spot = north ? new THREE.Vector3(north.x, 0, north.z) : null; if (spot) u.targetPos = spot; else u.targetPos = standable(HOUSE.x + around(6), HOUSE.z - 6);
    }
    for (const s of new Set(men.map((u) => u.squad))) if (s) lead(s, SHOUTS.orderCover);
    showToast('Savunma! Siperdekiler kuzeye bakıyor, evdekiler kuzey pencerelerine geçiyor.', 3200);
}
export function orderRetreat() {
    sfx.init(); if (state.phase === 'prep') return;
    const men = pickedMen(), withTank = tankUnit && tankUnit.alive && tankUnit.selected;
    const cav = [...state.selectedUnits].filter((u) => u.type === 'cavalry' && u.alive);
    if (!men.length && !withTank && !cav.length) { showToast('Önce bir birlik seç.', 2000); return; }
    const second = state.phase === 'turn' || state.phase === 'counter';
    const home = coverSpots.filter((s) => s.kind === COVER_KIND.trench && (second ? s.z > 2 && s.z < 18 : s.z > 24)), taken = new Set(); let stubborn = 0;
    if (!home.length) home.push({ x: -8, z: second ? 10 : 27 }, { x: 0, z: second ? 11 : 28 }, { x: 8, z: second ? 10 : 27 });
    for (const s of new Set(men.map((u) => u.squad))) { lead(s, SHOUTS.orderRetreat); if (s.leader) sfx.playTrenchWhistle(s.leader.root.position); }
    for (const u of men) {
        const p = u.root.position; let spot = null, best = Infinity; for (const s of home) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < best && !taken.has(s)) { best = d; spot = s; } } if (!spot) continue;
        if (taken.has(spot)) spot = { x: spot.x + ((taken.size % 5) - 2) * 1.1, z: spot.z + 1.2 };
        taken.add(spot); u.post = new THREE.Vector3(spot.x, 0, spot.z);
        if (u.panic) { if (u.panic !== 'freeze') { u.panic = 'flee'; u.panicTime = 0; u.panicGoal = u.post.clone(); u.release(); u.cheer(6); } continue; }
        leaveGun(u); u.stopBayonetCharge(); u.takeOrder(); hearOrder(u); u.focusTarget = null; u.targetPos = u.post.clone(); u.fallingBack = true;
        if (u.vengeance > 0 || u.mood && u.mood[0] === 'blood') { u.orderLag += 2 + Math.random() * 1.5; if (stubborn++ < 2) shoutFrom(u, u.vengeance > 0 ? SHOUTS.unfinished : SHOUTS.stubborn, 'gold'); } // he does not want to go
    }
    if (withTank) { tankUnit.fireMode = 'auto'; tankUnit.focusTarget = null; tankUnit.targetPos = new THREE.Vector3(getRoadCenterX(19), 0, 19); }
    if (cav.length) {
        cav.forEach((u, i) => {
            u.takeOrder();
            u.focusTarget = null;
            u.fallingBack = true;
            u.targetPos = standable(19 + (i - 2) * 2.8, second ? 14 : 26);
        });
        spawnBark(cav[0].root.position, CAVALRY_SHOUTS.retreat[0], 'friendly');
    }
    wpRing.visible = false;
    showToast(men.length ? (second ? 'Geri çekil! İkinci hatta, eski siperlere.' : 'Geri çekil! Siperde toparlanıyorlar.') : cav.length ? 'Süvari takımı geri çekiliyor.' : 'Tank geri çekiliyor.', 2400);
}

// First press: everyone advances on the strongpoint. Once the line is close, the next press sends them in: trenches, nest and house, room by room.
export function triggerGeneralAssault() {
    if (state.phase === 'prep') { startAssault(); return; }
    if (state.phase === 'turn') { state.phaseLeft = 0; startCounter(); return; }
    if (state.phase === 'counter') { orderDefend(); return; }
    sfx.init();
    const men = [...state.selectedUnits].filter((u) => u.type === 'infantry' && !u.panic && !u.role), tankOn = tankUnit && tankUnit.alive && tankUnit.selected;
    const cav = [...state.selectedUnits].filter((u) => u.type === 'cavalry' && u.alive && !u.panic);
    if (!men.length && !tankOn && !cav.length) { showToast('Önce bir birlik seç.', 2000); return; }
    const close = men.filter((u) => u.root.position.z < 1).length, left = squadOf('enemy').filter((u) => u.alive && !u.surrendered).length;
    if (men.length && (close > men.length * 0.55 || left <= 4 && close)) {
        for (const u of men) { u.takeOrder(); u.targetPos = u.focusTarget = u.post = null; u.hunt = true; }
        if (tankOn) { tankUnit.fireMode = 'auto'; tankUnit.focusTarget = null; tankUnit.targetPos = new THREE.Vector3(-1.5, 0, -8); }
        if (cav.length) {
            cav.forEach((u, i) => { u.takeOrder(); u.targetPos = standable(14 + (i - 2) * 2.6, -12); });
        }
        sfx.playTrenchWhistle(men[0].root.position); sfx.playCharge(men[men.length >> 1].root.position); showToast('SON HAMLE! Siperlere ve eve giriliyor!', 3000); return;
    }
    if (men.length || cav.length) {
        issueGroupOrder(new THREE.Vector3(0, getTerrainHeight(0, -7), -7), null);
        if (men.length) { sfx.playTrenchWhistle(men[0].root.position); sfx.playCharge(men[men.length >> 1].root.position); }
        else if (cav.length) sfx.playCavalryBugle(cav[0].root.position);
    }
    if (tankOn) { tankUnit.fireMode = 'auto'; tankUnit.targetPos = new THREE.Vector3(-1.5, 0, -4.2); } // just out of reach of the bundled grenades
    showToast('Taarruz: seçili birlikler kuzeye ilerliyor.', 3000);
}

// Right click on the house: men go in and take the windows, the rest wait at the front
export function issueHouseOrder() {
    const men = [...state.selectedUnits].filter((u) => u.type === 'infantry' && u.alive && !u.panic && !u.role); if (!men.length) return;
    for (const u of men) { u.takeOrder(); u.focusTarget = u.post = null; }
    const northFirst = state.phase === 'turn' || state.phase === 'counter';
    const free = HOUSE.windows.filter((s) => (!s.user || s.user.team === 'enemy') && (!northFirst || s.nz < -0.2)).concat(northFirst ? HOUSE.windows.filter((s) => s.nz >= -0.2 && (!s.user || s.user.team === 'enemy')) : []); let n = 0; // windows still held by the enemy are taken with the rifle butt
    const rest = []; for (const u of men) { const s = free[n]; if (s) { n++; u.goTo(s); } else rest.push(u); }
    rest.forEach((u, i) => { const door = HOUSE.doors[i % HOUSE.doors.length].out; u.targetPos = standable(door.x + ((i % 5) - 2) * 1.1, door.z + (i % 2) * 0.8); });
    for (const s of new Set(men.map((u) => u.squad))) if (s) lead(s, SHOUTS.intoHouse);
    wpRing.material.color.setHex(0x34d399); wpRing.position.set(HOUSE.doors[0].out.x, getTerrainHeight(HOUSE.doors[0].out.x, HOUSE.doors[0].out.z) + 0.14, HOUSE.doors[0].out.z); wpRing.visible = true;
    showToast(`${n} asker eve giriyor.`, 2400);
}

// ---- Hand grenades: [G] or the button, then a click or a tap on the target --------------------------------
export const aimRing = (hex, inner) => { const m = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthTest: false, depthWrite: false })); m.visible = false; m.renderOrder = 7; scene.add(m); return m; };
export const aimMark = aimRing(0x34d399, 0.9), aimDot = aimRing(0x34d399, 0), aimReach = [0, 1, 2].map(() => aimRing(0xfbbf24, 0.985));
export let bombAim = null; // { point, spot, gun, men, near, far }
export function setBombAim(on) {
    if (on && state.phase === 'prep') return;
    if (on) {
        setTool(null); sfx.init();
        if (state.bombCooldown > 0) on = false;
        else if ((state.bombsLeft || 0) <= 0) { showToast('El bombası kalmadı.', 2200); on = false; }
        else if (!bombMen().length) { showToast('El bombası atmak için önce bir manga seç.', 2400); on = false; }
    }
    state.aimingBomb = on; state.aimDown = false; bombAim = null; for (const m of [aimMark, aimDot, ...aimReach]) m.visible = false; bombLabel.style.display = 'none';
    if (on) { state.hoveredUnit = null; dossierTooltip.style.display = 'none'; showToast('Hedefi göster: yeşil menzilde, sarı koşup atarlar, kırmızı uzak.', 3200); } updateBombButton(); refreshAimBanner();
}
export function bombMen() {
    if ((state.bombsLeft || 0) <= 0) return [];
    const able = (u) => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.panic && !u.surrendered && !u.role && !u.indoors && !u.bombOrder;
    return [...state.selectedUnits].filter(able);
}
// What lies under the pointer, and who could throw at it. Near the nest or a window the mark snaps to it, which helps a finger most.
export function updateBombAim() {
    const { groundHits } = raycastAt(state.mouseScreen.x, state.mouseScreen.y), wall = raycaster.intersectObject(HOUSE.box, false)[0]; let point = null, spot = null, gun = false;
    if (wall) { spot = HOUSE.windows.reduce((a, b) => (Math.hypot(a.x - wall.point.x, a.midY - wall.point.y, a.z - wall.point.z) < Math.hypot(b.x - wall.point.x, b.midY - wall.point.y, b.z - wall.point.z) ? a : b)); point = new THREE.Vector3(spot.x + spot.nx * 0.5, 0, spot.z + spot.nz * 0.5); }
    else if (groundHits.length) { point = groundHits[0].point.clone(); if (Math.hypot(point.x - GUN_NEST.x, point.z - GUN_NEST.z) < 2.9) { point.set(GUN_NEST.x, 0, GUN_NEST.z); gun = true; } }
    if (!point) return;
    const cap = Math.min(MILLS.throwers, state.bombsLeft || 0);
    const list = bombMen().filter((u) => !spot || (u.root.position.x - spot.x) * spot.nx + (u.root.position.z - spot.z) * spot.nz > 1).map((u) => { const d = Math.hypot(u.root.position.x - point.x, u.root.position.z - point.z); return { u, d, over: d - MILLS.range[u.experience] }; }).sort((a, b) => a.over - b.over);
    const inRange = list.filter((m) => m.over <= 0), men = [...inRange.sort((a, b) => b.u.experience - a.u.experience || a.d - b.d), ...list.filter((m) => m.over > 0 && m.over <= MILLS.runUp)].slice(0, cap), ready = Math.min(inRange.length, men.length);
    const own = units.filter((u) => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.indoors && Math.hypot(u.root.position.x - point.x, u.root.position.z - point.z) < MILLS.radius).length;
    bombAim = { point, spot, gun, men };
    const hex = inRange.length ? 0x34d399 : men.length ? 0xfbbf24 : 0xf87171, y = spot ? spot.midY : getTerrainHeight(point.x, point.z) + 0.2;
    aimMark.position.set(point.x, y, point.z); aimMark.scale.setScalar(spot ? 1.1 : MILLS.radius); aimDot.position.copy(aimMark.position); aimDot.scale.setScalar(0.3); for (const m of [aimMark, aimDot]) { m.visible = true; m.material.color.setHex(hex); }
    aimReach.forEach((m, i) => { const t = (men.length ? men : list.slice(0, 1))[i]; m.visible = !!t; if (t) { const r = MILLS.range[t.u.experience], q = t.u.root.position; m.position.set(q.x, q.y + 0.3, q.z); m.scale.set(r, 1, r); m.material.opacity = 0.3; } });
    const first = (men[0] || list[0]), name = gun ? 'Makineli yuvası · ' : spot ? 'Pencere · ' : '';
    bombLabel.textContent = !first ? `${name}atacak kimse yok` : `${name}${Math.round(first.d)} m · ` + (inRange.length ? `menzilde, ${ready} bomba${men.length > ready ? ` + ${men.length - ready} koşan` : ''}` : men.length ? `${men.length} asker koşup atar` : `çok uzak, menzil ${MILLS.range[first.u.experience]} m`) + (own ? ` · dikkat, ${own} askerin yakınında` : '');
    bombLabel.style.color = inRange.length ? '#a7f3d0' : men.length ? '#fde68a' : '#fecaca'; bombLabel.style.border = `1px solid ${own ? '#f87171' : 'rgba(148,163,184,0.5)'}`;
    bombLabel.style.left = `${state.mouseScreen.x}px`; bombLabel.style.top = `${state.mouseScreen.y}px`; bombLabel.style.display = 'block';
}
export function throwAtAim() {
    updateBombAim(); if (!bombAim) return;
    if (!bombAim.men.length) { showToast('Çok uzak. Askerleri biraz daha yaklaştır.', 2400); return; } // stay in aiming mode
    orderBombs(bombAim); setBombAim(false);
}
export function orderBombs({ point, spot, gun, men }) {
    const cap = Math.min(men.length, state.bombsLeft || 0);
    if (cap <= 0) { showToast('El bombası kalmadı.', 2000); return; }
    men.slice(0, cap).forEach(({ u }, i) => { u.takeOrderForBomb({ point: point.clone(), spot, gun, t: -i * 0.35 }); });
    state.bombCooldown = MILLS.wait; updateBombButton();
}
export function updateBombButton() {
    const left = Math.max(0, state.bombsLeft || 0);
    bombCount.textContent = state.aimingBomb ? 'VAZGEÇ' : `BOMBA ×${left}`;
    const cd = document.getElementById('bomb-cd'); if (cd) { cd.textContent = state.bombCooldown > 0 ? `${Math.ceil(state.bombCooldown)}s` : ''; cd.classList.toggle('on', state.bombCooldown > 0); }
    btnBomb.disabled = state.bombCooldown > 0 || left === 0 || state.phase === 'prep' || state.battleEnded;
}
export function tickBombs(dt) {
    if (state.bombCooldown > 0) { state.bombCooldown = Math.max(0, state.bombCooldown - dt); updateBombButton(); }
    if (state.aimingBomb && bombAim) updateBombAim();
}

// =========================================================================
// 9C. AI-CONTROLLED ENEMY ALBATROS D.I AIR STRIKES (1916 Limited Ammo)
// =========================================================================
const _airTracerStart = new THREE.Vector3();
const _airTracerEnd = new THREE.Vector3();

export function resetAlbatrosAI() {
    const a = state.air;
    a.mode = 'patrol';
    a.ammo.strafe = 3;
    a.ammo.flechette = 2;
    a.ammo.bomb = 2;
    a.cooldown = 18 + Math.random() * 7; // First sortie arrives cleanly into battle
    a.timer = 0;
    a.kind = null;
    a.targetX = 0; a.targetZ = 0;
    a.dirX = 0.96; a.dirZ = 0.28;
    a.dive = 0;
    a.burstsDone = 0;
    a.nextBurstAt = 0;
    a.dropped = false;
    a.emptyNotified = false;
    clearAirEffects();
    if (biplane) {
        biplane.position.set(-74, 42, -10);
        biplane.rotation.set(0, Math.atan2(a.dirX, a.dirZ), 0);
    }
}

function pickAlbatrosTarget() {
    const a = state.air;
    const totalAmmo = a.ammo.strafe + a.ammo.flechette + a.ammo.bomb;
    if (totalAmmo <= 0) return null;

    const outdoorMen = units.filter((u) => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.surrendered && !u.indoors && u.root.visible);

    // 1. Static emplacement (manned Vickers, Stokes Mortar, or Mark I Tank) -> Small 1916 Air Bomb
    if (a.ammo.bomb > 0) {
        const liveMortar = mortars.find((m) => m.ready && m.alive && m.man('mortarGunner'));
        if (liveMortar && Math.random() < 0.65) {
            return { kind: 'bomb', x: liveMortar.at.x, z: liveMortar.at.z };
        }
        if (ownGun && ownGun.ready && ownGun.man('gunner') && Math.random() < 0.65) {
            return { kind: 'bomb', x: ownGun.at.x, z: ownGun.at.z };
        }
        if (tankUnit && tankUnit.alive && tankUnit.root.position.z < 18 && Math.random() < 0.45) {
            return { kind: 'bomb', x: tankUnit.root.position.x, z: tankUnit.root.position.z };
        }
    }

    // Find densest cluster of outdoor infantry & most open-ground infantry
    let bestCluster = null, bestClusterScore = 0;
    let bestOpen = null, bestOpenScore = 0;
    for (const u of outdoorMen) {
        let nearAll = 0, nearCover = 0, nearOpen = 0;
        for (const o of outdoorMen) {
            const d = Math.hypot(o.root.position.x - u.root.position.x, o.root.position.z - u.root.position.z);
            if (d < 7.2) {
                nearAll++;
                if (o.cover || o.isProne()) nearCover++; else nearOpen++;
            }
        }
        if (nearAll >= 3 && (nearAll + nearCover * 0.5) > bestClusterScore) {
            bestClusterScore = nearAll + nearCover * 0.5;
            bestCluster = u.root.position;
        }
        if (nearOpen >= 2 && nearOpen > bestOpenScore) {
            bestOpenScore = nearOpen;
            bestOpen = u.root.position;
        }
    }

    // 2. Trenched / grouped infantry -> Steel Fléchette rain
    if (a.ammo.flechette > 0 && bestCluster && (bestClusterScore >= 4.5 || a.ammo.strafe <= 0)) {
        return { kind: 'flechette', x: bestCluster.x, z: bestCluster.z };
    }
    // 3. Infantry in open snow -> Twin Spandau strafing run
    if (a.ammo.strafe > 0 && (bestOpen || bestCluster)) {
        const p = bestOpen || bestCluster;
        return { kind: 'strafe', x: p.x, z: p.z };
    }
    // Fallbacks with whatever ammo remains
    const fallbackPos = bestCluster || bestOpen || (outdoorMen[0] && outdoorMen[0].root.position) || (tankUnit && tankUnit.alive && tankUnit.root.position);
    if (!fallbackPos) return null;
    if (a.ammo.flechette > 0) return { kind: 'flechette', x: fallbackPos.x, z: fallbackPos.z };
    if (a.ammo.bomb > 0) return { kind: 'bomb', x: fallbackPos.x, z: fallbackPos.z };
    if (a.ammo.strafe > 0) return { kind: 'strafe', x: fallbackPos.x, z: fallbackPos.z };
    return null;
}

function applyFlechetteDamage(cx, cz, dirX, dirZ) {
    const yaw = Math.atan2(dirX, dirZ), cos = Math.cos(yaw), sin = Math.sin(yaw);
    const rx = 7.6, rz = 5.6;
    for (const u of units) {
        if (!u.alive || (u.type !== 'infantry' && u.type !== 'cavalry') || u.indoors) continue; // Farmhouse roof completely protects men inside!
        const dx = u.root.position.x - cx, dz = u.root.position.z - cz;
        const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
        const norm = (lx * lx) / (rx * rx) + (lz * lz) / (rz * rz);
        if (norm > 1.0) continue;
        const edge = 1 - norm * 0.45;
        // High damage & heavy panic in the open; trench/prone reduces steel dart exposure
        const coverMult = u.type === 'cavalry' ? 1.15 : (u.cover === COVER_KIND.trench ? 0.42 : u.cover ? 0.58 : u.isProne() ? 0.62 : 1.0);
        u.scare(18 * edge);
        if (u.underFire) u.underFire(1.2);
        if (Math.random() < 0.72 * coverMult) {
            u.takeDamage((38 + Math.random() * 34) * edge * coverMult, null);
        }
    }
}

export function updateAlbatrosAI(dt) {
    updateFlechettes(dt);
    updateAirBombs(dt);
    if (!biplane) return;

    const a = state.air;
    if (!Number.isFinite(biplane.position.x) || !Number.isFinite(biplane.position.y) || !Number.isFinite(biplane.position.z)) {
        biplane.position.set(-74, 42, -10);
    }

    const totalAmmo = a.ammo.strafe + a.ammo.flechette + a.ammo.bomb;
    const combatPhase = !state.battleEnded && (state.phase === 'assault' || state.phase === 'counter');

    if (a.mode === 'patrol' || a.mode === 'recon') {
        a.dive = Math.max(0, a.dive - dt * 1.4);
        setAirWarning(false);
        const speed = 13;
        biplane.position.x += a.dirX * speed * dt;
        biplane.position.z += a.dirZ * speed * dt;
        const targetAlt = a.mode === 'recon' ? 44 : 42;
        biplane.position.y += (targetAlt - biplane.position.y) * Math.min(1, dt * 1.5);
        biplane.position.y = Math.max(41, biplane.position.y);
        biplane.rotation.y = Math.atan2(a.dirX, a.dirZ);
        biplane.rotation.x *= Math.max(0, 1 - dt * 4);
        biplane.rotation.z *= Math.max(0, 1 - dt * 4);

        if (biplane.position.x > 86 || biplane.position.x < -86 || biplane.position.z > 86 || biplane.position.z < -86) {
            a.dirX = 0.96; a.dirZ = 0.28;
            biplane.position.set(-84, targetAlt + Math.random() * 2, -24 + Math.random() * 28);
        }

        if (combatPhase && totalAmmo > 0) {
            a.cooldown -= dt;
            if (a.cooldown <= 0) {
                const pick = pickAlbatrosTarget();
                if (pick) {
                    a.kind = pick.kind;
                    a.targetX = THREE.MathUtils.clamp(pick.x, -34, 34);
                    a.targetZ = THREE.MathUtils.clamp(pick.z, -38, 30);
                    // Pick a dramatic cross-field dive axis (west-north to east-south or vice versa)
                    const fromLeft = Math.random() < 0.5;
                    const ang = fromLeft ? (Math.PI * 0.42 + (Math.random() - 0.5) * 0.35) : (-Math.PI * 0.42 + (Math.random() - 0.5) * 0.35);
                    a.dirX = Math.sin(ang);
                    a.dirZ = Math.cos(ang);
                    // Position aircraft 68m upstream at high altitude so it arrives right after ~2.5s telegraph
                    biplane.position.set(a.targetX - a.dirX * 68, 43, a.targetZ - a.dirZ * 68);
                    biplane.rotation.set(0, Math.atan2(a.dirX, a.dirZ), 0);
                    a.mode = 'telegraph';
                    a.timer = 2.55; // ~2.5s fair reaction window for the player
                    a.burstsDone = 0;
                    a.nextBurstAt = 0;
                    a.dropped = false;
                    // Friendly callout + HUD warning
                    const warnMan = units
                        .filter((u) => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.surrendered)
                        .sort((u1, u2) => Math.hypot(u1.root.position.x - a.targetX, u1.root.position.z - a.targetZ) - Math.hypot(u2.root.position.x - a.targetX, u2.root.position.z - a.targetZ))[0];
                    if (warnMan) shoutFrom(warnMan, SHOUTS.airRaid, 'panic', true);
                    const label = a.kind === 'strafe' ? 'Spandau tarama dalışı' : a.kind === 'flechette' ? 'Fléchette çelik ok yağmuru' : 'Hava bombası';
                    showToast(`⚠ Albatros D.I dalışa geçti (${label}) — siper alın veya eve girin!`, 3200);
                } else {
                    a.cooldown = 8;
                }
            }
        } else if (totalAmmo <= 0 && a.mode !== 'recon') {
            a.mode = 'recon';
        }
        return;
    }

    if (a.mode === 'telegraph') {
        a.timer -= dt;
        a.dive = Math.min(1, a.dive + dt * 0.75);
        const strikeAlt = a.kind === 'strafe' ? 22.5 : a.kind === 'bomb' ? 26 : 30;
        const speed = 23.5;
        biplane.position.x += a.dirX * speed * dt;
        biplane.position.z += a.dirZ * speed * dt;
        biplane.position.y += (strikeAlt - biplane.position.y) * Math.min(1, dt * 1.15);
        biplane.position.y = Math.max(22, biplane.position.y); // Always strictly above trees & farmhouse roof!
        biplane.rotation.y = Math.atan2(a.dirX, a.dirZ);
        biplane.rotation.x = THREE.MathUtils.lerp(biplane.rotation.x, 0.22, dt * 3);
        biplane.rotation.z = THREE.MathUtils.lerp(biplane.rotation.z, 0.14, dt * 3);
        setAirWarning(true, a.kind, a.targetX, a.targetZ, a.dirX, a.dirZ, false);

        if (a.timer <= 0) {
            a.mode = 'strike';
            a.timer = a.kind === 'strafe' ? 1.35 : 0.95;
            a.burstsDone = 0;
            a.nextBurstAt = 0;
            a.dropped = false;
            if (a.ammo[a.kind] > 0) a.ammo[a.kind]--;
        }
        return;
    }

    if (a.mode === 'strike') {
        a.timer -= dt;
        a.dive = 1;
        const speed = 26;
        biplane.position.x += a.dirX * speed * dt;
        biplane.position.z += a.dirZ * speed * dt;
        const minAlt = a.kind === 'strafe' ? 22 : a.kind === 'bomb' ? 25.5 : 29.5;
        biplane.position.y = Math.max(minAlt, biplane.position.y);
        biplane.rotation.y = Math.atan2(a.dirX, a.dirZ);
        biplane.rotation.x = THREE.MathUtils.lerp(biplane.rotation.x, a.kind === 'strafe' ? 0.16 : 0.05, dt * 4);
        setAirWarning(true, a.kind, a.targetX, a.targetZ, a.dirX, a.dirZ, true);

        if (a.kind === 'strafe') {
            a.nextBurstAt -= dt;
            if (a.nextBurstAt <= 0 && a.burstsDone < 10) {
                a.nextBurstAt = 0.12;
                const progress = (a.burstsDone / 9) * 2 - 1; // -1 .. +1 across 18m corridor
                const gx = a.targetX + a.dirX * progress * 9 + (Math.random() - 0.5) * 1.6;
                const gz = a.targetZ + a.dirZ * progress * 9 + (Math.random() - 0.5) * 1.6;
                const gy = getTerrainHeight(gx, gz);
                _airTracerStart.set(biplane.position.x, biplane.position.y - 0.5, biplane.position.z);
                _airTracerEnd.set(gx, gy + 0.15, gz);
                spawnTracer(_airTracerStart, _airTracerEnd, 0xfda4af);
                spawnImpact(gx, gz);
                if (a.burstsDone % 2 === 0) sfx.playAirStrafe(_airTracerEnd);

                // Damage & suppress exposed soldiers and cavalry along strafe line
                for (const u of units) {
                    if (!u.alive || (u.type !== 'infantry' && u.type !== 'cavalry') || u.indoors) continue;
                    const d = Math.hypot(u.root.position.x - gx, u.root.position.z - gz);
                    if (d < 3.4) {
                        u.scare(9);
                        if (u.underFire) u.underFire(0.95);
                        const coverMult = u.type === 'cavalry' ? 1.15 : (u.cover === COVER_KIND.trench ? 0.25 : u.cover ? 0.45 : u.isProne() ? 0.42 : 1.0);
                        if (Math.random() < 0.55 * coverMult) u.takeDamage((28 + Math.random() * 20) * coverMult, null);
                    }
                }
                a.burstsDone++;
            }
        } else if (a.kind === 'flechette' && !a.dropped) {
            a.dropped = true;
            spawnFlechetteVolley(a.targetX, a.targetZ, biplane.position.y - 0.8, a.dirX, a.dirZ, 7.4, 5.4);
            sfx.playFlechetteRain({ x: a.targetX, y: 8, z: a.targetZ });
            applyFlechetteDamage(a.targetX, a.targetZ, a.dirX, a.dirZ);
        } else if (a.kind === 'bomb' && !a.dropped) {
            a.dropped = true;
            spawnAirBomb(biplane.position.x, biplane.position.y - 1.0, biplane.position.z, a.targetX, a.targetZ, (bx, bz) => {
                if (tankUnit && tankUnit.alive && Math.hypot(tankUnit.root.position.x - bx, tankUnit.root.position.z - bz) < 4.8) {
                    tankUnit.takeBlast(110, null);
                }
            });
        }

        if (a.timer <= 0) {
            a.mode = 'climb';
            a.timer = 2.6;
            setAirWarning(false);
        }
        return;
    }

    if (a.mode === 'climb') {
        a.timer -= dt;
        a.dive = Math.max(0, a.dive - dt * 0.9);
        const speed = 22;
        biplane.position.x += a.dirX * speed * dt;
        biplane.position.z += a.dirZ * speed * dt;
        biplane.position.y = Math.min(44, biplane.position.y + 8.5 * dt);
        biplane.rotation.y = Math.atan2(a.dirX, a.dirZ);
        biplane.rotation.x = THREE.MathUtils.lerp(biplane.rotation.x, -0.18, dt * 3);
        biplane.rotation.z = THREE.MathUtils.lerp(biplane.rotation.z, -0.08, dt * 3);

        if (a.timer <= 0) {
            const left = a.ammo.strafe + a.ammo.flechette + a.ammo.bomb;
            if (left <= 0) {
                a.mode = 'recon';
                if (!a.emptyNotified) {
                    a.emptyNotified = true;
                    showToast("Alman Albatros'un mühimmatı tükendi, yüksekten keşif geçişi yapıyor.", 3400);
                }
            } else {
                a.mode = 'patrol';
                a.cooldown = 25 + Math.random() * 10; // 25–35s between sorties
            }
        }
    }
}
