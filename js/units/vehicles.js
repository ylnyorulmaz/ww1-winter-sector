import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GUN_NEST, HOUSE, clearLine, createArmorTexture, createTreadTexture, fires, flashLight, getTerrainHeight, insideBuilding, paintedPart, scene, sees, smoke, tankObstacles, withSnow, buildings, glow } from '../world/world.js';
import { MORTAR, SHELL, TANK_COLOR, TANK_CREW, heavyGun, mortars, state, tankUnit, units, TANK_MG, ownGun, unitHitboxes } from '../core/state.js';
import { TANK_BREAKDOWN_CHANCE, TANK_GUNS, TANK_LENGTH, around, launchMortarBomb, nodeKey, projectPlateUVs, spawnExplosion, spawnImpact, spawnMuzzleFlash, spawnRicochetSparks, spawnSmoke, spawnTracer, spawnTwinTracks, takeShell, tankModel, BREATH, DUST, FLAME, FLASH, POWDER, SPARK, TANK_BEAM, TANK_TRACKS, shells } from '../render/render.js';
import { boxPart, findCoverSpot, pick, shoutFrom, squadOf } from './soldier.js';
import { WORKS, build, manGun, orderCover, orderRetreat, works } from '../sim/battle.js';
import { checkBattleOutcome, pathLine, showToast, updateHUD } from '../ui/hud.js';
import { sfx } from '../audio/sfx.js';

export function projectTrackUVs(geometry, steps = 32) {
    const pos = geometry.attributes.position, uv = geometry.attributes.uv, ring = [], out = new Float32Array(uv.count * 2);
    const step = (i) => Math.round(uv.getX(i) * steps);
    for (let i = 0; i < uv.count; i++) if (!ring[step(i)]) ring[step(i)] = new THREE.Vector3(0, pos.getY(i), pos.getZ(i));
    const along = [0];
    for (let k = 1; k <= steps; k++) along[k] = along[k - 1] + (ring[k] && ring[k - 1] ? ring[k].distanceTo(ring[k - 1]) : 0);
    for (let i = 0; i < uv.count; i++) { out[i * 2] = uv.getY(i) * 2; out[i * 2 + 1] = along[step(i)] / (along[steps] || 1); }
    geometry.setAttribute('uv', new THREE.BufferAttribute(out, 2));
}

// Called once per loaded file: size, ground, centre, geometry in world axes, guns as separate pivots
export function prepareTankModel(gltfScene, custom) {
    const root = new THREE.Group(); root.add(gltfScene);
    const box = new THREE.Box3().setFromObject(gltfScene), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const longest = Math.max(size.x, size.y, size.z), fit = longest > 0 ? (custom ? 5.0 : TANK_LENGTH) / longest : 1;
    gltfScene.scale.multiplyScalar(fit);
    gltfScene.position.set(-centre.x * fit, -box.min.y * fit, -centre.z * fit);
    root.updateMatrixWorld(true);
    const guns = TANK_GUNS.map((n) => gltfScene.getObjectByName(nodeKey(n)));
    const known = guns.every(Boolean) && TANK_TRACKS.every((n) => gltfScene.getObjectByName(nodeKey(n)));
    root.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    if (!known) return { root, known, custom };
    const baked = new THREE.Group(), trackNames = TANK_TRACKS.map(nodeKey), gunNames = TANK_GUNS.map(nodeKey);
    root.traverse((o) => {
        if (!o.isMesh) return;
        const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld); geometry.normalizeNormals();
        const mesh = new THREE.Mesh(geometry); mesh.castShadow = mesh.receiveShadow = true;
        if (trackNames.includes(o.name)) { projectTrackUVs(geometry); geometry.computeBoundingBox(); mesh.name = geometry.boundingBox.min.x > 0 ? 'track_L' : 'track_R'; }
        else if (gunNames.includes(o.name)) {
            geometry.computeBoundingBox(); const c = geometry.boundingBox.getCenter(new THREE.Vector3()), breech = geometry.boundingBox.min.z;
            geometry.translate(-c.x, -c.y, -breech); geometry.scale(1.7, 1.7, 3.2); // the file's 6-pounders are stubs, too thin to see from above
            mesh.position.set(c.x, c.y, breech); mesh.name = c.x > 0 ? 'gun_L' : 'gun_R';
        } else if (o.name === nodeKey(TANK_BEAM)) mesh.name = 'beam';
        else { projectPlateUVs(geometry, 1.5); mesh.name = 'hull'; }
        baked.add(mesh);
    });
    return { root: baked, known, custom };
}

export function useTankModel(gltfScene, custom = false) {
    tankModel = prepareTankModel(gltfScene, custom);
    if (tankUnit) tankUnit.mountModel();
}
new GLTFLoader().load('mark1.glb', (gltf) => { if (!tankModel) useTankModel(gltf.scene); },
    undefined, (err) => console.warn('mark1.glb could not be used, keeping the box tank.', err));

export const wreckLight = new THREE.PointLight(0xff6a1e, 0, 20, 1.4); scene.add(wreckLight);

export class MarkITank {
    constructor(x, z) {
        this.id = 'mark1'; this.type = 'tank'; this.team = 'friendly';
        this.name = '"IRON DUKE" Mk.I Male';
        this.regiment = 'Heavy Branch, Machine Gun Corps';
        this.crew = TANK_CREW;
        this.maxHp = 500; this.hp = 500; this.kills = 0;
        this.alive = true; this.selected = false;
        this.stateLabel = 'Idle';

        this.root = new THREE.Group();
        this.root.position.set(x, getTerrainHeight(x, z), z);
        this.root.rotation.y = Math.PI;
        scene.add(this.root);

        this.rig = new THREE.Group(); this.root.add(this.rig);
        this.modelContainer = new THREE.Group(); this.rig.add(this.modelContainer);
        this.leftTreadTex = createTreadTexture(); this.rightTreadTex = createTreadTexture();
        this.rearTailWheels = null; this.barrels = []; this.recoil = 0;
        this.muzzle = new THREE.Vector3(1.48, 1.05, 1.85); // right-hand gun is the mirror image

        if (tankModel) this.mountModel(); else this.buildProceduralMesh();

        const hl = new THREE.SpotLight(0xffe6b3, 28, 36, Math.PI / 5.5, 0.55, 1.3);
        hl.position.set(0, 1.45, 2.25);
        const hlt = new THREE.Object3D(); hlt.position.set(0, 0.2, 14);
        this.rig.add(hlt); hl.target = hlt; this.rig.add(hl); this.headlight = hl;

        this.hitbox = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.5, 5.4), new THREE.MeshBasicMaterial({ visible: false }));
        this.hitbox.position.y = 1.25; this.hitbox.userData.unit = this;
        this.root.add(this.hitbox); unitHitboxes.push(this.hitbox);

        const rg = new THREE.RingGeometry(2.65, 3.08, 42); rg.rotateX(-Math.PI / 2);
        this.selRing = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: TANK_COLOR.hex, transparent: true, opacity: 0.96, side: THREE.DoubleSide, depthWrite: false }));
        this.selRing.position.y = 0.14; this.selRing.visible = false; this.root.add(this.selRing);

        this.targetPos = null; this.focusTarget = null; this.fireMode = 'auto';
        this.cannonCD = 0.8; this.mgCD = 0.3; this.smokeTimer = 0;
        this.lastTrackPos = this.root.position.clone(); this.speed = 0;
        // The Mark I was unreliable: now and then one just stops on the way (distance driven before the engine gives up)
        this.odometer = 0; this.breakdownAt = Math.random() < TANK_BREAKDOWN_CHANCE ? 16 + Math.random() * 16 : Infinity;
    }

    buildProceduralMesh() {
        const g = new THREE.Group(), armorTex = createArmorTexture();
        const hullMat = new THREE.MeshStandardMaterial({ map: armorTex, bumpMap: armorTex, bumpScale: 0.06, roughness: 0.78, metalness: 0.38 });
        const ltMat = new THREE.MeshStandardMaterial({ map: this.leftTreadTex, roughness: 0.9, metalness: 0.45 });
        const rtMat = new THREE.MeshStandardMaterial({ map: this.rightTreadTex, roughness: 0.9, metalness: 0.45 });
        const gunMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.45, metalness: 0.78 });

        const shape = new THREE.Shape();
        shape.moveTo(-2.2, 0.35); shape.lineTo(-1.1, 1.64); shape.lineTo(1.25, 1.64);
        shape.lineTo(2.35, 0.95); shape.lineTo(1.95, 0.14); shape.lineTo(-1.75, 0.14); shape.closePath();

        const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.54, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04 });
        hullGeo.center(); hullGeo.rotateY(Math.PI / 2);
        const hull = new THREE.Mesh(hullGeo, hullMat); hull.position.y = 0.95; hull.castShadow = hull.receiveShadow = true; g.add(hull);

        const trGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.45, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 });
        trGeo.center(); trGeo.rotateY(Math.PI / 2);
        const lt = new THREE.Mesh(trGeo, ltMat); lt.position.set(1.02, 0.92, 0); lt.scale.set(1, 1.05, 1.04); lt.castShadow = true; g.add(lt);
        const rt = new THREE.Mesh(trGeo, rtMat); rt.position.set(-1.02, 0.92, 0); rt.scale.set(1, 1.05, 1.04); rt.castShadow = true; g.add(rt);

        this.barrels = [];
        for (const side of [-1, 1]) {
            const sponson = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 1.15), hullMat); sponson.position.set(side * 1.38, 0.96, 0.16); sponson.castShadow = true; g.add(sponson);
            const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 1.4, 8), gunMat);
            barrel.rotation.x = Math.PI / 2; barrel.position.set(side * 1.48, 0.98, 1.08); barrel.castShadow = true; g.add(barrel);
            this.barrels.push(barrel);
        }
        const cab = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.42, 1.1), hullMat); cab.position.set(0, 1.86, 0.45); cab.castShadow = true; g.add(cab);

        this.addTailWheels(g, gunMat, -2.8);
        this.modelContainer.add(g);
    }

    // Swap the box tank for the loaded model. Materials are made per tank, so a wreck can be burnt black on its own.
    mountModel() {
        this.modelContainer.clear(); this.barrels = []; this.rearTailWheels = null;
        const model = tankModel.root.clone();
        this.modelContainer.add(model);
        if (!tankModel.known) return;
        const armorTex = createArmorTexture();
        const hullMat = withSnow(new THREE.MeshStandardMaterial({ map: armorTex, bumpMap: armorTex, bumpScale: 0.05, roughness: 0.74, metalness: 0.2, side: THREE.DoubleSide }), 0.45, { moving: true });
        hullMat.color.setScalar(1.9); // the plate texture is painted for daylight, lift it for the night
        const trackMat = (map) => new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.12, roughness: 0.82, metalness: 0.45, side: THREE.DoubleSide });
        const mats = {
            hull: hullMat, track_L: trackMat(this.leftTreadTex), track_R: trackMat(this.rightTreadTex),
            gun_L: new THREE.MeshStandardMaterial({ color: 0x5b636b, roughness: 0.5, metalness: 0.35 }),
            beam: new THREE.MeshStandardMaterial({ color: 0x5c4732, roughness: 0.92 })
        };
        mats.gun_R = mats.gun_L;
        model.traverse((o) => { if (o.isMesh) o.material = mats[o.name] || hullMat; });
        this.barrels = ['gun_L', 'gun_R'].map((n) => model.getObjectByName(n));
        const gun = this.barrels[0]; gun.geometry.computeBoundingBox();
        this.muzzle.set(gun.position.x, gun.position.y, gun.position.z + gun.geometry.boundingBox.max.z + 0.1);
        this.addTailWheels(model, mats.gun_L, -TANK_LENGTH / 2 - 0.45);
    }

    // The two steering wheels on a tail behind the hull: the Mark I had them, later marks did not
    addTailWheels(parent, material, z) {
        this.rearTailWheels = new THREE.Group(); this.rearTailWheels.position.set(0, 0.55, z);
        const wGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.15, 14); wGeo.rotateZ(Math.PI / 2);
        for (const wx of [-0.54, 0.54]) { const w = new THREE.Mesh(wGeo, material); w.position.x = wx; w.castShadow = true; this.rearTailWheels.add(w); }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 1.1), material); beam.position.set(0, 0.06, 0.5); this.rearTailWheels.add(beam);
        parent.add(this.rearTailWheels);
    }

    // Rifle fire: mostly sparks, though the steel-cored K bullets wear the crew and the engine down
    takeDamage(dmg, attacker) {
        if (!this.alive) return;
        spawnRicochetSparks(this.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.8, 1.1 + Math.random() * 0.6, (Math.random() - 0.5) * 2.2)));
        this.hp -= dmg * 0.09;
        if (this.hp <= 0) this.knockOut('Zırh delici mermiler motoru susturdu', attacker);
    }
    // Machine gun bullet: a spark, a clank, and the bullet flies on in another direction. The plate hardly notices.
    bounce(at, dx, dz) {
        sfx.playArmourHit(at); this.hp -= 0.09; if (this.hp <= 0) { this.knockOut('Zırh delici mermiler motoru susturdu'); return; }
        for (let i = 0; i < 5; i++) glow.add(at.x, at.y, at.z, { vx: -dx * 3 + around(4), vy: 1.5 + Math.random() * 4, vz: -dz * 3 + around(4), gravity: -15, size: 0.2, grow: -0.1, life: 0.2 + Math.random() * 0.2, color: SPARK, ground: true });
        glow.add(at.x, at.y, at.z, { size: 0.9, life: 0.06, fadeIn: 0.01, color: FLASH });
        const side = around(1.9), up = 0.25 + Math.random() * 0.9, len = 6 + Math.random() * 7, n = Math.hypot(side, up, 0.6); // glances off sideways and up
        spawnTracer(at, new THREE.Vector3(at.x + (-dx * 0.6 - dz * side) / n * len, at.y + up / n * len, at.z + (-dz * 0.6 + dx * side) / n * len), 0xffe2a8, 0.16);
    }
    // Places for twelve men on the side away from the machine gun, three abreast
    shelterSlot(u) {
        this.shelter ??= new Array(12).fill(null);
        for (let i = 0; i < 12; i++) { const o = this.shelter[i]; if (o && !(o.alive && o.drill && o.drill.kind === 'tank')) this.shelter[i] = null; }
        let i = this.shelter.indexOf(u); if (i < 0) { i = this.shelter.indexOf(null); if (i < 0) return null; this.shelter[i] = u; }
        const p = this.root.position, fx = Math.sin(this.root.rotation.y), fz = Math.cos(this.root.rotation.y); let ax = -fx, az = -fz;
        if (heavyGun.ready) { ax = p.x - GUN_NEST.x; az = p.z - GUN_NEST.z; const n = Math.hypot(ax, az) || 1; ax /= n; az /= n; }
        const facing = ax * fx + az * fz, row = Math.floor(i / 3), col = i % 3 - 1;
        let back = 2.1 + Math.abs(facing) * 1.5 + row * 1.15, across = col * 0.95;
        if (facing > 0.35 && this.speed > 0.4) { across = (i % 2 ? 1 : -1) * (2.9 + row * 0.4); back = 1 + row; } // it is driving towards them: step aside
        return new THREE.Vector3(p.x + ax * back - az * across, 0, p.z + az * back + ax * across);
    }
    hasShelter() { return !this.shelter || this.shelter.some((o) => !o || !(o.alive && o.drill && o.drill.kind === 'tank')); }
    followers() { return this.shelter ? this.shelter.filter((o) => o && o.alive && o.drill && o.drill.kind === 'tank').length : 0; }
    takeBlast(dmg, attacker) {
        if (!this.alive) return;
        this.hp -= dmg;
        if (this.hp <= 0) this.knockOut('El bombası demeti paleti kopardı', attacker);
    }

    // Out of the battle for good: it stays where it is as a burning wreck that men can shelter behind
    knockOut(reason, attacker = null) {
        if (!this.alive) return;
        this.hp = 0; this.alive = false; this.selected = false; this.speed = 0; this.targetPos = this.focusTarget = null;
        this.stateLabel = 'Devre dışı'; state.selectedUnits.delete(this); this.selRing.visible = false; pathLine.visible = false;
        if (attacker) { attacker.kills++; if (attacker.cheer) attacker.cheer(15); }
        this.headlight.intensity = 0; this.fire = { x: this.root.position.x, y: this.root.position.y + 1.7, z: this.root.position.z + 0.4, size: 1.05, rate: 24, smoke: 7 }; fires.push(this.fire); wreckLight.position.set(this.fire.x, this.fire.y + 1.5, this.fire.z); wreckLight.intensity = 18; this.wreckTilt = Math.random() < 0.5 ? -0.09 : 0.09;
        this.modelContainer.traverse((o) => { if (!o.isMesh || !o.material.color) return; o.material.color.multiplyScalar(0.4); if (o.material.userData.snowAmount) o.material.userData.snowAmount.value = 0.04; });
        spawnExplosion(this.root.position.clone().add(new THREE.Vector3(0, 1.4, 0)), null, 2.2, 10);
        showToast(`TANK DEVRE DIŞI! ${reason}.`, 4500);

        const allies = squadOf('friendly').filter(u => u.alive), garrison = squadOf('enemy').filter(u => u.alive);
        const near = allies.filter(u => u.root.position.distanceTo(this.root.position) < 22).sort((a, b) => a.root.position.distanceTo(this.root.position) - b.root.position.distanceTo(this.root.position));
        for (const u of allies) u.scare(near.includes(u) ? 15 : 9);
        for (const u of garrison) u.cheer(12);
        if (near[0]) shoutFrom(near[0], [SHOUTS.tankLost[0]], 'panic');
        if (near[1]) setTimeout(() => { if (near[1].alive) shoutFrom(near[1], [SHOUTS.tankLost[1]], 'panic'); }, 1100);
        const caller = near.find(u => !u.panic && (u.rankLevel > 0 || u.experience === 2));
        if (caller) setTimeout(() => { if (caller.alive && !caller.panic) { shoutFrom(caller, SHOUTS.tankCover, 'gold'); caller.gestureTimer = 1.2; } }, 2200);
        if (garrison.length) shoutFrom(pick(garrison), SHOUTS.tankKilled);
        // The ones who keep their heads get behind the wreck. A later order from the player overrides this.
        for (const u of near) if (!u.panic && !u.bayonetActive) { const spot = findCoverSpot(u, 24); if (spot) { u.targetPos = spot; u.focusTarget = null; } }
        updateHUD(); checkBattleOutcome();
    }

    updateWreck(dt) {
        this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, this.wreckTilt, dt * 2); this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, -0.12, dt * 2);
        wreckLight.intensity = 16 + Math.sin(state.time * 11) * 2 + Math.sin(state.time * 23) * 1.5;
    }

    fireCannon(target) {
        this.cannonCD = SHELL.reload + Math.random() * 1.2; this.recoil = 0.36;
        state.stats.shellsFired++;
        const side = Math.random() > 0.5 ? 1 : -1;
        const muzzleWorld = new THREE.Vector3(side * this.muzzle.x, this.muzzle.y, this.muzzle.z).applyMatrix4(this.root.matrixWorld);
        sfx.playCannon(muzzleWorld); flashLight(muzzleWorld, 0xffb84d, 34, 20, 0.12); spawnMuzzleFlash(muzzleWorld, 2.8);
        const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(this.root.quaternion);
        for (let i = 0; i < 5; i++) smoke.add(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, { vx: ahead.x * (2 + i * 1.3) + around(0.4), vy: 0.4, vz: ahead.z * (2 + i * 1.3) + around(0.4), size: 0.5, grow: 2.2, life: 1.5, alpha: 0.5, color: POWDER, drag: 2 });
        state.shake = Math.min(1, state.shake + 0.18);

        const shellMesh = takeShell(0xfef08a, false);
        shellMesh.position.copy(muzzleWorld); scene.add(shellMesh);
        const wide = SHELL.spread * (this.speed > 0.5 ? 1.8 : 1); // firing on the move is guesswork
        const aimPoint = target.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * wide, 0.4, (Math.random() - 0.5) * wide)), s = target.atPost;
        if (target.indoors && s && s.midY) { const k = Math.random() < 0.4 ? -0.6 : 1.1; aimPoint.set(s.x + s.nx * k + around(0.6) * Math.abs(s.nz), s.midY - 0.6, s.z + s.nz * k + around(0.6) * Math.abs(s.nx)); } // some go in at the window, most burst on the wall
        shells.push({ mesh: shellMesh, start: muzzleWorld.clone(), target: aimPoint, attacker: this, t: 0, duration: Math.max(0.28, muzzleWorld.distanceTo(aimPoint) / 42) });
    }

    fireMG(target) {
        this.mgCD = 0.24 + Math.random() * 0.14;
        const muzzle = new THREE.Vector3(0, 1.5, 1.8).applyMatrix4(this.root.matrixWorld); sfx.playTankGun(muzzle);
        const dest = target.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.0, (Math.random() - 0.5) * 0.9));
        spawnTracer(muzzle, dest, 0xfde047); spawnMuzzleFlash(muzzle, 0.7);
        if (Math.random() < TANK_MG.hit * (target.exposure ? target.exposure(this) : 1)) target.takeDamage(TANK_MG.damage, this); else if (target.scare) target.scare(1.4);
    }

    update(dt) {
        if (!this.alive) { this.updateWreck(dt); return; }
        this.selRing.visible = this.selected;
        if (this.selected) this.selRing.scale.setScalar(1 + Math.sin(state.time * 4) * 0.03);
        if (this.recoil > 0) { this.recoil = Math.max(0, this.recoil - dt * 1.8); for (const b of this.barrels) { b.userData.restZ ??= b.position.z; b.position.z = b.userData.restZ - this.recoil; } }

        let enemyTarget = (this.focusTarget && this.focusTarget.alive) ? this.focusTarget : null;
        if (!enemyTarget) {
            this.focusTarget = null;
            if (this.fireMode !== 'auto') this.fireMode = 'auto';
            if (state.phase !== 'prep') {
                let bestD = 36;
                for (const u of units) if (u.team === 'enemy' && u.alive && !u.surrendered && !(u.type === 'sniper' && !u.revealed)) { const d = this.root.position.distanceTo(u.root.position) - (u.atGun ? 5 : 0); if (d < bestD && sees(this, u)) { bestD = d; enemyTarget = u; } }
            }
        }

        const isHardTarget = (t) => !!(t && (t.type === 'gun' || t.isHard || t.atGun || t.indoors));
        const mode = this.fireMode || 'auto';
        const wantHard = isHardTarget(enemyTarget);

        let moveGoal = this.targetPos;
        if (!moveGoal && enemyTarget && enemyTarget === this.focusTarget && mode !== 'cannon_hold') {
            const distToFocus = this.root.position.distanceTo(enemyTarget.root.position);
            if (mode === 'crush') {
                moveGoal = enemyTarget.root.position;
            } else if (mode === 'mg' || (mode === 'auto' && !wantHard)) {
                if (distToFocus > 17.5) moveGoal = enemyTarget.root.position;
            } else if (distToFocus > 29) {
                moveGoal = enemyTarget.root.position;
            }
        }

        let currentSpeed = 0, turnDelta = 0;
        if (moveGoal) {
            const dx = moveGoal.x - this.root.position.x, dz = moveGoal.z - this.root.position.z, dist = Math.hypot(dx, dz);
            const stopDist = mode === 'crush' ? 0.5 : 0.6;
            if (dist > stopDist) {
                let diff = Math.atan2(dx, dz) - this.root.rotation.y;
                while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
                turnDelta = THREE.MathUtils.clamp(diff, -1.25 * dt, 1.25 * dt);
                this.root.rotation.y += turnDelta;
                currentSpeed = (this.followers() && mode !== 'crush' ? 2.2 : 4.4) * Math.max(0.15, Math.cos(diff)); // walking pace while men shelter behind it
                this.root.position.x += Math.sin(this.root.rotation.y) * currentSpeed * dt;
                this.root.position.z += Math.cos(this.root.rotation.y) * currentSpeed * dt;
                if (this.root.position.distanceTo(this.lastTrackPos) > 0.72) { spawnTwinTracks(this.root.position, this.root.rotation.y); this.lastTrackPos.copy(this.root.position); }
            } else if (moveGoal === this.targetPos) this.targetPos = null;
        }
        const pushBox = (b, pad) => {
            if (!insideBuilding(b, this.root.position.x, this.root.position.z, pad)) return;
            const dx = this.root.position.x - b.x, dz = this.root.position.z - b.z;
            const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
            const ex = b.hw + pad - Math.abs(lx), ez = b.hd + pad - Math.abs(lz);
            const mx = ex < ez ? Math.sign(lx || 1) * ex : 0, mz = ex < ez ? 0 : Math.sign(lz || 1) * ez;
            this.root.position.x += mx * b.c + mz * b.s;
            this.root.position.z += -mx * b.s + mz * b.c;
        };
        for (const b of buildings) pushBox(b, 3.3);
        for (const o of tankObstacles) {
            if (o.r) {
                const dx = this.root.position.x - o.x, dz = this.root.position.z - o.z, d = Math.hypot(dx, dz) || 0.01, minD = o.r + 2.25;
                if (d < minD) { this.root.position.x = o.x + (dx / d) * minD; this.root.position.z = o.z + (dz / d) * minD; }
            } else {
                pushBox(o, 2.35);
            }
        }
        for (const w of works) {
            if (w.done <= 0.1 || (w.kind !== 'bags' && w.kind !== 'gun')) continue;
            const spec = WORKS[w.kind];
            pushBox({ x: w.x, z: w.z, c: 1, s: 0, hw: spec.half, hd: spec.deep }, 2.1);
        }
        for (const pit of [GUN_NEST, ownGun && ownGun.ready ? ownGun.at : null]) if (pit && Math.hypot(this.root.position.x - pit.x, this.root.position.z - pit.z) < 3.2) { const d = Math.hypot(this.root.position.x - pit.x, this.root.position.z - pit.z) || 1; this.root.position.x = pit.x + (this.root.position.x - pit.x) / d * 3.2; this.root.position.z = pit.z + (this.root.position.z - pit.z) / d * 3.2; }
        for (const m of mortars) if (m.ready && Math.hypot(this.root.position.x - m.at.x, this.root.position.z - m.at.z) < 3.2) { const d = Math.hypot(this.root.position.x - m.at.x, this.root.position.z - m.at.z) || 1; this.root.position.x = m.at.x + (this.root.position.x - m.at.x) / d * 3.2; this.root.position.z = m.at.z + (this.root.position.z - m.at.z) / d * 3.2; }
        if (heavyGun.ready && Math.hypot(this.root.position.x - GUN_NEST.x, this.root.position.z - GUN_NEST.z) < 2.6) heavyGun.wreck('Mark I makineli yuvasını ezip geçti!');
        // Rolling Mark I crushes enemy infantry caught directly under its tracks
        if (currentSpeed > 1.2) {
            for (const u of units) {
                if (u.team !== 'enemy' || !u.alive || u.indoors || u.type !== 'infantry') continue;
                const d = Math.hypot(u.root.position.x - this.root.position.x, u.root.position.z - this.root.position.z);
                if (d < 2.2) { u.scare(18); u.takeDamage(85 * dt * 2.5, this); }
            }
        }
        this.speed = currentSpeed; this.odometer += currentSpeed * dt;
        if (this.odometer > this.breakdownAt) { this.knockOut('Motor arızalandı, yerinden kıpırdamıyor'); return; }
        this.stateLabel = enemyTarget ? (currentSpeed > 0.2 ? 'Advancing & Firing' : 'Engaging Enemy') : (currentSpeed > 0.2 ? 'Advancing' : 'Idle');

        const scroll = currentSpeed * dt * 0.45;
        this.leftTreadTex.offset.y -= scroll + turnDelta * 0.8; this.rightTreadTex.offset.y -= scroll - turnDelta * 0.8;
        if (this.rearTailWheels) { this.rearTailWheels.children[0].rotation.x += currentSpeed * dt * 1.4; this.rearTailWheels.children[1].rotation.x += currentSpeed * dt * 1.4; }

        const tx = this.root.position.x, tz = this.root.position.z;
        this.root.position.y = Math.max(getTerrainHeight(tx, tz), getTerrainHeight(tx + 1.4, tz), getTerrainHeight(tx - 1.4, tz), getTerrainHeight(tx, tz + 2.2), getTerrainHeight(tx, tz - 2.2));
        const sy = Math.sin(this.root.rotation.y), cy = Math.cos(this.root.rotation.y);
        const pitch = Math.atan2(getTerrainHeight(tx - sy * 1.5, tz - cy * 1.5) - getTerrainHeight(tx + sy * 1.5, tz + cy * 1.5), 3.0);
        const roll = Math.atan2(getTerrainHeight(tx - cy * 1.2, tz + sy * 1.2) - getTerrainHeight(tx + cy * 1.2, tz - sy * 1.2), 2.4) + turnDelta * 2.2;
        this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, pitch, dt * 6);
        this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, roll, dt * 6);
        this.rig.position.y = Math.sin(state.time * 28) * (currentSpeed > 0.2 ? 0.025 : 0.008);

        this.smokeTimer += dt;
        if (this.smokeTimer >= (currentSpeed > 0.2 ? 0.14 : 0.48)) {
            this.smokeTimer = 0;
            spawnSmoke(new THREE.Vector3(0.35, 2.0, -1.5).applyMatrix4(this.root.matrixWorld), currentSpeed > 0.2 ? 0x24282e : 0x3b424c, 0.48, 1.5, 2.2);
            if (currentSpeed > 0.2) for (const side of [-1, 1]) { const at = new THREE.Vector3(side * 1.05, 0.3, -2.5).applyMatrix4(this.root.matrixWorld); smoke.add(at.x, at.y, at.z, { vx: around(0.5), vy: 1.2, vz: around(0.5), gravity: -2.5, size: 0.35, grow: 1.1, life: 0.8, alpha: 0.4, color: DUST }); } // snow thrown by the tracks
        }

        this.cannonCD -= dt; this.mgCD -= dt;
        if (enemyTarget) {
            const d = this.root.position.distanceTo(enemyTarget.root.position);
            const allowCannon = mode === 'cannon_hold' || mode === 'crush' || (mode === 'auto' && (wantHard || !this.focusTarget));
            const allowMG = mode === 'mg' || mode === 'crush' || (mode === 'auto' && (!wantHard || !this.focusTarget));
            if (allowCannon && d < 36 && this.cannonCD <= 0) this.fireCannon(enemyTarget);
            if (allowMG && d < 20 && this.mgCD <= 0) {
                this.fireMG(enemyTarget);
                if (mode === 'mg') this.mgCD *= 0.78;
            }
        }
    }
}

// =========================================================================
// 8B. MORALE RULES: EXPERIENCE, COVER, WHAT SOLDIERS SHOUT
// =========================================================================
// Each soldier's morale (0-100) drifts to a target set by where they are and who is with them, and every scare takes a bite out of it at once.
// Below MORALE_SHAKEN they shoot worse; below MORALE_BREAK they panic in one of four ways until they are back above MORALE_RECOVER.
export const MORALE_SHAKEN = 45, MORALE_BREAK = 22, MORALE_RECOVER = 42;
export const EXPERIENCE = [
    { label: 'Çömez',       base: 58, nerve: 1.4, recover: 0.8, aim: 0.8 },  // nerve: how hard scares hit, aim: hit chance
    { label: 'Cephe görmüş', base: 72, nerve: 1.0, recover: 1.0, aim: 1.0 },
    { label: 'Kıdemli',     base: 86, nerve: 0.6, recover: 1.3, aim: 1.2 }
];
export const SQUAD_EXPERIENCE = [2, 0, 1, 0, 1, 2, 0, 1, 0, 1]; // same mix for both sides, the first one leads the garrison
export const PANIC = {
    freeze: { label: 'Donup kaldı',         weights: [0.42, 0.14, 0.04] }, // weights: recruit, regular, veteran
    cower:  { label: 'Sindi, kafasını çıkaramıyor', weights: [0.32, 0.38, 0.30] },
    flee:   { label: 'Kaçıyor',             weights: [0.22, 0.22, 0.06] },
    blaze:  { label: 'Gözü döndü, rastgele ateş ediyor', weights: [0.04, 0.26, 0.60] }
};
export const LOSS_STAGES = [ // share of the side that is dead or gone
    { at: 0.5, shock: 13, pressure: -14, toast: 'Birliğin yarısı gitti, panik başlıyor!' },
    { at: 0.6, shock: 12, pressure: -23, toast: 'Kayıp %60! Birlik dağılıyor!' },
    { at: 0.7, shock: 15, pressure: -33, toast: 'Kayıp %70! Herkes canının derdinde!' }
];
export const RALLY_RANGE = 9, RALLY_RANGE_NCO = 12;
export const SHOUTS = {
    rally: ['Korkma lan, kalk ateş et!', 'Kaldır kafanı, ateş et!', 'Yanındayım aslanım, kalk!', 'Nefes al, nişan al, ateş!', 'Yatma orada, tüfeğini al!', 'Ölmek istemiyorsan ateş et!'],
    rallied: ['Tamam, tamam... iyiyim!', 'Kalktım, kalktım!', 'Ateş ediyorum!'],
    freeze: ['Kımıldayamıyorum...', 'Ellerim titriyor...', 'Yapamıyorum...', 'Anne...'],
    cower: ['Kafamı çıkaramam!', 'Çıkmam, çıkmam!', 'Vuracaklar bizi!'],
    flee: ['Kaçın lan!', 'Ben yokum, gidiyorum!', 'Hepimiz öleceğiz!'],
    blaze: ['Gelin lan, gelin!', 'Hepinizi gömeceğim!', 'Ateş! Ateş! Ateş!'],
    alone: ['Kimse yok mu?!', 'Tek kaldım lan!', 'Beni bırakmayın!'],
    loss: [['Yarımız gitti lan!', 'Yarımız yok!'], ['Birer birer gidiyoruz!', 'Böyle giderse biteriz!'], ['Bittik biz, bittik!', 'Kimse kalmadı!']],
    unfinished: ['İşim bitmedi benim!', 'Onu orada bırakmam!'],
    stubborn: ['Daha yeni başladık!', 'Dönmem lan, bırakın!'],
    orderRetreat: ['Geri çekilin! Sipere dönün!', 'Geri, geri, geri!', 'Arkana bakma, koş!'],
    orderCover: ['Siper al!', 'Herkes siper alsın!', 'Yatın, siper!'],
    orderMove: ['Manga, beni takip et!', 'İleri, aralıklı gidin!', 'Haydi, yürüyün!'], orderFire: ['Şuna ateş edin!', 'Hedef karşıda, ateş!'],
    takeCommand: ['Komuta bende, beni dinleyin!', 'Artık ben varım, toplanın!'],
    leaderLost: ['Çavuş vuruldu!', 'Komutan gitti!'],
    tankLost: ['Asiktir, tankımız devre dışı kaldı!', 'Şimdi bok yedik!'],
    tankCover: ['Tankın arkasına, siper al!', 'Enkaza sığının!'],
    tankKilled: ['Tankı hakladık!', 'Canavar durdu!'],
    tankTerror: ['O ne lan öyle?!', 'Tank! Üstümüze geliyor!'],
    grenade: ['Bombayı atıyorum!', 'Paletine at, paletine!'],
    refuse: ['Çıkmam, çıkmam!', 'Gitmem oraya!'],
    surrender: ['Teslim! Ateş etmeyin!', 'Bırakın, teslim!'],
    contact: { friendly: ['Temas!', 'Düşman önümüzde!', 'Baskı altına alın!'], enemy: ['Evi bırakmıyoruz!', 'Geliyorlar!'] },
    kill: ['Biri gitti!', 'Vurdum!'],
    mgOpen: ['Makineli, serbest ateş!', 'Biçin şunları!'],
    mgTank: ['Asiktir, bu ne lan?!'], mgTankMate: ['Ev mi yürüyor lan o?!', 'Dumanı var, tekeri yok bunun!', 'O ne biçim şey lan?!'],
    mgFireTank: ['Ateş et lan, ateş et şuna!', 'Tara şunu, tara!'],
    mgBounce: ['Sekiyor lan, sekiyor!', 'Mermi işlemiyor buna!', 'Leblebi atıyoruz sanki!'],
    mgBack: ['Bırak demiri, piyadeye dön!', 'Delinmiyor bu, piyadeyi tara!'],
    mgReload: ['Şerit bitti, şerit ver!', 'Yeni şerit, çabuk!'],
    mgTakeOver: ['Makineliye ben geçiyorum!', 'Çekil, ben basarım!'],
    ownGunLost: ['Bizim makineli sustu!', 'Vickers\'ın başında kimse kalmadı!'], manGun: ['Makineli bizde!', 'Vickers hazır, gelsinler!'],
    dig: ['Kürekleri alın!', 'Kaz lan, kaz!', 'Çabuk olun, torbaları verin!'],
    mgSilent: ['Makineli sustu, koşun!', 'Sustu lan, yürüyün!'],
    mgProne: ['Makineli! Yat yere!', 'Yat yat yat!', 'Kafanı kaldırma!'], mgCover: ['Siper al, siper!', 'Çukura atla!'], mgTankWalk: ['Tankın arkasına geç!', 'Tankla beraber yürü, yavaş!'], mgUp: ['Kalk, sıçra!', 'Şimdi, koş koş!'],
    tankAlone: ['Tank yalnız kaldı, bombayla gidin!', 'Piyadesi yok bunun, yürüyün!'], intoHouse: ['Eve girin, eve!', 'Pencerelere geçin!'], outOfHouse: ['Ev başımıza yıkılıyor, çıkın!'],
    bombThrow: ['Bomba gidiyor!', 'Al bunu, sıcak sıcak!', 'Yatın, bomba!'], bombSeen: ['Bomba! Bomba!', 'El bombası lan!'],
    airRaid: ['Hava saldırısı! Yatın!', 'Albatros dalıyor, siper alın!', 'Yukarıdan geliyor, başınızı eğin!'],
    suppress: ['Baskı ateşi! Başlarını kaldırmasınlar!', 'Yoğun ateş, bastırın!']
};
// ---- What goes on in a man's head -------------------------------------------------------------------------
// A mood is never rolled: it follows from what happened to this man. short: on the squad card, lines: in his own words, why: the event behind it.
export const MOOD_TONE = { calm: '#6ee7b7', hot: '#fb923c', rage: '#f87171', fear: '#fcd34d', sad: '#93c5fd' };
export const firstName = (u) => u.name.split(' ')[0], ago = (t) => { const s = Math.max(1, Math.round(state.time - t)); return s < 60 ? `${s} saniye önce` : `${Math.floor(s / 60)} dakika önce`; };
export const MOODS = {
    revenge: { tone: 'rage', title: 'Arkadaşının öcünü istiyor', short: 'öç istiyor', lines: (u) => [`${firstName(u.friend)} gitti. Bunun hesabını soracağım.`, `${firstName(u.friend)} için. Hepsi için.`] },
    grief: { tone: 'sad', title: 'Arkadaşını kaybetti', short: 'yas tutuyor', lines: (u) => [`${firstName(u.friend)}... kalk oğlum, kalk...`, `Annesine ne diyeceğim ben şimdi?`] },
    blood: { tone: 'hot', title: 'Kana susamış', short: 'kana susamış', lines: () => ['Sıradaki kim lan, sıradaki!', 'Durdurmayın beni, yeni ısındım.'] },
    winning: { tone: 'hot', title: 'Zaferin kokusunu aldı', short: 'kazanıyoruz diyor', lines: (u) => u.team === 'friendly' ? ['Çözülüyorlar, bastıralım!', 'Bu gece o evde uyuruz.'] : ['Kırıldılar, geri püskürttük!', 'Bu kapıdan kimse giremez.'] },
    ready: { tone: 'calm', title: 'Cenge hazır', short: 'cenge hazır', lines: () => ['Düdük çalsın yeter.', 'Tüfeğim temiz, ben hazırım.', 'Haydi, bitirelim şu işi.'] },
    tank: { tone: 'calm', title: 'Tanka güveniyor', short: 'tanka güveniyor', lines: () => ['Bu canavar yanımızdayken bize bir şey olmaz.', 'Önümde yirmi sekiz ton demir var, rahatım.'] },
    rallied: { tone: 'calm', title: 'Kendine geldi', short: 'toparlandı', lines: () => ['Tamam, geçti. Ellerim duruldu.', 'Bir daha öyle donup kalmam.'] },
    rest: { tone: 'calm', title: 'Nefes alıyor', short: 'nefes alıyor', lines: () => ['İki dakika ver, yine çıkarım.', 'Siperin çamuruna hasret kalmışım.'] },
    tense: { tone: 'calm', title: 'Gergin, bekliyor', short: 'gergin', lines: () => ['Bu sessizliği hiç sevmedim.', 'Beklemek vurulmaktan beter.'] },
    green: { tone: 'fear', title: 'Acemi, eli ayağı titriyor', short: 'eli titriyor', lines: () => ['Tüfeği doldurdum mu ben? Doldurdum... doldurdum mu?', 'Talimde böyle değildi bu.', 'Dizlerim beni dinlemiyor.'] },
    fire: { tone: 'fear', title: 'Mermi yağmuru altında', short: 'ateş altında', lines: () => ['Kafamı kaldırsam gidecek.', 'Vız vız geçiyor, duyuyor musun?'] },
    hurt: { tone: 'fear', title: 'Yaralı, dişini sıkıyor', short: 'yaralı', lines: () => ['Bir şeyim yok... bir şeyim yok.', 'Kanıyor ama yürürüm.'] },
    lost: { tone: 'fear', title: 'Başsız kaldı', short: 'komutanını arıyor', lines: () => ['Şimdi kim ne yapacağımızı söyleyecek?', 'Komutan olmadan nereye gidiyoruz?'] },
    losing: { tone: 'fear', title: 'Kaybediyoruz diyor', short: 'kaybediyoruz diyor', lines: (u) => u.team === 'friendly' ? ['Bu evi alamayız biz.', 'Kaç kişi kaldık ki?'] : ['Bu evi tutamayız artık.', 'Destek gelmeyecek, biliyorum.'] },
    alone: { tone: 'fear', title: 'Tek başına kaldı', short: 'tek kaldı', lines: () => ['Herkes nerede?', 'Ses verin lan, biri ses versin!'] },
    scared: { tone: 'fear', title: 'Korkmuş', short: 'korkuyor', lines: () => ['Eve dönmek istiyorum.', 'Bir daha çıkmam o çukurdan.'] },
    freeze: { tone: 'fear', title: 'Korkudan donup kaldı', short: 'donup kaldı', lines: () => ['...', 'Kıpırdayamıyorum.'] },
    cower: { tone: 'fear', title: 'Sindi, duymuyor', short: 'sindi', lines: () => ['Bitsin, bitsin, bitsin...', 'Görmezlerse vuramazlar.'] },
    flee: { tone: 'fear', title: 'Kaçıyor', short: 'kaçıyor', lines: () => ['Ben bu işte yokum!', 'Canımı kurtarayım, gerisi boş.'] },
    blaze: { tone: 'rage', title: 'Gözü döndü', short: 'gözü döndü', lines: () => ['Gelin lan! Hepiniz gelin!', 'Öldüreceğim, öldüreceğim...'] },
    digging: { tone: 'calm', title: 'Kazıyor', short: 'kazıyor', lines: () => ['Bir kürek daha, sonra siper.', 'Toprak donmuş, yine de kazıyorum.'] },
    letter: { tone: 'sad', title: 'Mektup yazıyor', short: 'mektup yazıyor', lines: () => ['Anama yazıyorum, sağ kaldığımı bilsin.', 'Bu satır bitsin, sonra yine tüfek.'] },
    smoke: { tone: 'calm', title: 'Son sigarasını içiyor', short: 'sigara içiyor', lines: () => ['Bir tane kaldı, onu da içeyim.', 'Dumanı görünce insan olduğunu hatırlıyor.'] },
    taken: { tone: 'hot', title: 'Çiftliği aldığına inanamıyor', short: 'eve inanamıyor', lines: () => ['Bu ev gerçekten bizim mi?', 'Sabah buraya bakıyorduk, şimdi içindeyiz.'] },
    coming: { tone: 'fear', title: 'Karşı taarruzu görüyor', short: 'karşı taarruz', lines: () => ['Geliyorlar, yine geliyorlar!', 'Kuzey karardı, bunlar bitmedi.'] }
};
// The first thing on this list that is true for him is what he feels: [mood, why]
// =========================================================================
// 8D. THE HEAVY MACHINE GUN: MG 08 ON ITS SLEDGE, MADE IN CODE
// =========================================================================
// 500 rounds a minute in bursts, belts of 100. It sweeps a wide front, cannot turn to the rear, and stops for a fresh belt: that is the moment to run.
export const MG = { range: 34, arc: 1.25, turn: 0.95, gap: 0.12, belt: 100, hit: 0.43, damage: 50, reload: 4.4 };
export class HeavyGun {
    // face: the direction its front looks to, 0 is south. The arc it can sweep lies around that.
    constructor(team = 'enemy', at = GUN_NEST, face = 0) {
        this.team = team; this.at = at; this.face = face; this.ours = team === 'friendly';
        this.base = new THREE.Group(); scene.add(this.base);
        const steel = 0x77838c, dark = 0x4a535b, brass = 0xc79a45, wood = 0x5a4431, cloth = 0xb3a67e, can = 0x3f4a44;
        const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.25 });
        const cyl = (r1, r2, len, hex, x, y, z, rx = 0, rz = 0, n = 12) => paintedPart(new THREE.CylinderGeometry(r1, r2, len, n), hex, x, y, z, rx, rz);
        const build = (parts, parent) => { const m = new THREE.Mesh(mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g)), metal); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
        const S = 1.28; // a little larger than life, to read from the height of the camera
        this.turret = new THREE.Group(); this.turret.scale.setScalar(S); this.base.add(this.turret);
        // the sledge: two runners turned up in front, cross bars, four legs up to the cradle
        const sled = [];
        if (this.ours) for (const [a, len] of [[0.75, 0.95], [-0.75, 0.95], [Math.PI, 1.15]]) { const leg = new THREE.CylinderGeometry(0.026, 0.032, len, 7); leg.rotateX(-0.98); leg.translate(0, 0.28, len * 0.42); leg.rotateY(a); sled.push(paintedPart(leg, 0x5b6248, 0, 0, 0)); } // the Vickers stood on a tripod
        else for (const s of [-1, 1]) {
            sled.push(boxPart(0.06, 0.06, 1.25, dark, s * 0.24, 0.07, -0.05), boxPart(0.06, 0.06, 0.34, dark, s * 0.24, 0.14, 0.68, -0.55), cyl(0.022, 0.022, 0.62, steel, s * 0.17, 0.33, 0.24, -0.5), cyl(0.022, 0.022, 0.66, steel, s * 0.17, 0.33, -0.34, 0.55));
            sled.push(boxPart(0.1, 0.05, 0.16, wood, s * 0.24, 0.12, -0.52));
        }
        if (!this.ours) for (const z of [-0.55, 0.05, 0.55]) sled.push(cyl(0.02, 0.02, 0.5, steel, 0, 0.09, z, 0, Math.PI / 2));
        sled.push(boxPart(0.3, 0.05, 0.3, dark, 0, 0.56, -0.05)); build(sled, this.turret);
        // the gun itself, tilting on the cradle
        this.gun = new THREE.Group(); this.gun.position.set(0, 0.68, 0); this.turret.add(this.gun);
        const gun = [cyl(0.078, 0.078, 0.74, steel, 0, 0.02, 0.56, Math.PI / 2, 0, 16), cyl(0.084, 0.084, 0.03, dark, 0, 0.02, 0.2, Math.PI / 2, 0, 16), cyl(0.084, 0.084, 0.03, dark, 0, 0.02, 0.92, Math.PI / 2, 0, 16), cyl(0.05, 0.034, 0.12, dark, 0, 0.0, 1.0, Math.PI / 2), cyl(0.016, 0.016, 0.1, dark, 0, 0.0, 1.07, Math.PI / 2),
            boxPart(0.12, 0.17, 0.46, steel, 0, 0, -0.04), boxPart(0.13, 0.03, 0.44, dark, 0, 0.1, -0.05), boxPart(0.24, 0.07, 0.1, brass, 0, 0.06, 0.12), cyl(0.02, 0.02, 0.06, brass, 0, 0.12, 0.35), boxPart(0.05, 0.1, 0.02, dark, 0, 0.16, -0.12), boxPart(0.012, 0.06, 0.012, dark, 0, 0.13, 0.86),
            cyl(0.02, 0.02, 0.15, wood, -0.07, 0.0, -0.36), cyl(0.02, 0.02, 0.15, wood, 0.07, 0.0, -0.36), boxPart(0.18, 0.02, 0.05, dark, 0, 0.08, -0.33), boxPart(0.18, 0.02, 0.05, dark, 0, -0.08, -0.33), boxPart(0.03, 0.05, 0.16, dark, 0.085, 0.0, -0.08)];
        build(gun, this.gun);
        // belt: a canvas strip with brass rounds from the box on the right of the gun, the empty end hanging out on the left
        const strip = (pts, rounds) => { const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), out = [], n = Math.round(curve.getLength() / 0.045); for (let i = 0; i <= n; i++) { const p = curve.getPoint(i / n), t = curve.getTangent(i / n), a = Math.atan2(t.y, t.x); out.push(paintedPart(new THREE.BoxGeometry(0.05, 0.012, 0.09), cloth, 0, 0, 0, 0, a).translate(p.x, p.y, p.z)); if (rounds) out.push(paintedPart(new THREE.CylinderGeometry(0.011, 0.007, 0.13, 5), brass, 0, 0.014, 0, Math.PI / 2, a).translate(p.x, p.y, p.z)); } return out; };
        this.beltIn = build(strip([[-0.56, -0.42, 0.1], [-0.46, -0.12, 0.11], [-0.3, 0.05, 0.12], [-0.1, 0.07, 0.12]], true), this.gun);
        this.beltOut = build(strip([[0.1, 0.07, 0.12], [0.22, 0.02, 0.13], [0.27, -0.2, 0.15], [0.3, -0.46, 0.2]], false), this.gun);
        // things lying around it: ammunition boxes, water can with its hose, spent cases
        const kit = [];
        for (const [x, z, r] of [[-0.75, 0.16, 0.1], [-1.15, -0.55, 0.5], [-1.1, -0.95, -0.2], [1.15, 0.1, 0.3]]) kit.push(paintedPart(new THREE.BoxGeometry(0.42, 0.26, 0.17).rotateY(r), can, x, 0.14, z), paintedPart(new THREE.BoxGeometry(0.16, 0.03, 0.04).rotateY(r), dark, x, 0.285, z));
        kit.push(cyl(0.15, 0.15, 0.36, can, 0.62, 0.19, 0.5), cyl(0.03, 0.03, 0.06, dark, 0.62, 0.4, 0.5)); const hose = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.05, 0.84, 1.05], [0.3, 0.62, 0.95], [0.45, 0.3, 0.75], [0.6, 0.42, 0.52]].map((p) => new THREE.Vector3(...p))), 14, 0.022, 5); kit.push(paintedPart(hose, 0x1f1a16, 0, 0, 0));
        for (let i = 0; i < 46; i++) { const a = Math.random() * 6.28, r = Math.random() * 0.5; kit.push(paintedPart(new THREE.CylinderGeometry(0.014, 0.014, 0.08, 5).rotateZ(Math.PI / 2).rotateY(Math.random() * 3), brass, 0.25 + Math.cos(a) * r, 0.02, 0.35 + Math.sin(a) * r)); }
        this.kit = build(kit, this.base);
        this.muzzleAt = new THREE.Vector3(); this.reset();
    }
    reset(fresh = true) {
        const y = getTerrainHeight(this.at.x, this.at.z); this.base.position.set(this.at.x, y, this.at.z); this.kit.rotation.y = this.face; this.base.visible = true;
        this.yaw = this.face; this.pitch = 0; this.opened = false; if (fresh || this.hp == null) this.hp = 100; else this.hp = Math.max(0, Math.min(100, this.hp)); this.ready = this.hp > 0; this.rounds = MG.belt; this.reloading = 0; this.burst = 0; this.shotIn = 1.5; this.pause = 1.2; this.target = null; this.scanIn = 0; this.heat = 0; this.shake = 0;
        this.crew = []; this.swapIn = 0; this.joined = 0; this.lastShot = -99; this.silentSaid = false; this.startled = 0; this.tankBursts = 0; this.tankRetry = 0; this.sawTank = false; this.bounces = 0;
        this.turret.rotation.set(0, this.face, 0); this.turret.position.set(0, 0, 0); this.gun.rotation.set(0, 0, 0); this.beltIn.visible = this.beltOut.visible = true;
    }
    get position() { return this.base.position; }
    // A direction as the nearest turn from the front of the gun
    toward(dx, dz) { let a = Math.atan2(dx, dz) - this.face; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return this.face + a; }
    inArc(yaw, more = 0) { return Math.abs(yaw - this.face) <= MG.arc + more; }
    // Where each of the crew works, turning with the gun
    station(role) { const [x, z] = { gunner: [0, -0.86], loader: [-0.86, -0.3], carrier: [1.05, -0.62] }[role], c = Math.cos(this.yaw), s = Math.sin(this.yaw); return { x: this.position.x + x * c + z * s, z: this.position.z - x * s + z * c }; }
    man(role) { return this.crew.find((u) => u.role === role && u.alive && !u.surrendered && !u.panic && u.atGun); }
    firing(within = 3) { return this.ready && state.time - this.lastShot < within; }
    say(list, who = null, must = true) { const u = who || this.man('gunner') || this.crew.find((c) => c.alive && !c.panic); if (u) shoutFrom(u, list, this.team, must); }

    // Called by a crew member every frame instead of his rifleman's routine. False: he has to look after himself.
    work(u, dt) {
        if (!this.ready) { u.role = null; u.atGun = false; return false; }
        if (units.some((o) => o.team !== this.team && o.type === 'infantry' && o.alive && !o.surrendered && o.root.position.distanceTo(u.root.position) < 2.4)) { u.atGun = false; return false; }
        const at = this.station(u.role), d = Math.hypot(at.x - u.root.position.x, at.z - u.root.position.z);
        if (d > 1.4) { u.atGun = false; u.stateLabel = 'Makineliye koşuyor'; u.navTo(new THREE.Vector3(at.x, 0, at.z), null, 4.8, 0.3, dt); u.applyPose(dt, 'run', true, 0.7); return true; }
        u.atGun = true;
        if (u.role === 'carrier') { u.root.position.x += (at.x - u.root.position.x) * Math.min(1, dt * 3); u.root.position.z += (at.z - u.root.position.z) * Math.min(1, dt * 3); return false; } // he fights with his rifle until he is needed
        u.root.position.x += (at.x - u.root.position.x) * Math.min(1, dt * 9); u.root.position.z += (at.z - u.root.position.z) * Math.min(1, dt * 9);
        let face = this.yaw + (u.role === 'loader' ? 1.15 : 0) - u.root.rotation.y; while (face > Math.PI) face -= Math.PI * 2; while (face < -Math.PI) face += Math.PI * 2; u.root.rotation.y += face * Math.min(1, dt * 10);
        u.tremble = this.burst > 0 && u.role === 'gunner' ? 0.9 : u.morale < MORALE_SHAKEN ? 0.3 : 0;
        u.stateLabel = this.reloading > 0 ? 'Şerit değiştiriyor' : u.role === 'loader' ? 'Şerit veriyor' : this.firing(1) ? 'Makineliyle tarıyor' : 'Makinelinin başında';
        u.applyPose(dt, this.startled > 0 ? 'startled' : u.gestureTimer > 0 ? 'rally' : u.role === 'gunner' ? 'gunner' : this.reloading > 0 && Math.sin(state.time * 5) > 0 ? 'loaderReach' : 'loader');
        return true;
    }

    behindSteel(u) { // is the tank in the way?
        if (!tankUnit || this.ours) return false; const q = u.root.position, t = tankUnit.root.position, dx = q.x - this.position.x, dz = q.z - this.position.z, n = Math.hypot(dx, dz) || 1, tx = t.x - this.position.x, tz = t.z - this.position.z, along = (tx * dx + tz * dz) / n;
        return along > 0 && along < n && Math.abs(tx * dz - tz * dx) / n < 1.6;
    }
    // Ours fires from anywhere, so a house may stand in between. A man at a window can be hit if the window looks this way.
    clearTo(u) { const { x, z } = this.position, q = u.root.position, s = u.indoors && u.atPost; if (s && (x - s.x) * s.nx + (z - s.z) * s.nz < 2) return false; return clearLine(x, z, q.x, q.z, 0, s ? HOUSE.footprint : null); }
    pickTarget() {
        const { x, z } = this.position; let best = null, score = Infinity;
        for (const u of units) {
            if (u.team === this.team || !u.alive || u.surrendered || (u.type !== 'infantry' && u.type !== 'cavalry' && !(u.type === 'sniper' && u.revealed)) || u.indoors && !(this.ours && u.atPost)) continue;
            const dx = u.root.position.x - x, dz = u.root.position.z - z, d = Math.hypot(dx, dz), yaw = this.toward(dx, dz);
            if (d > MG.range || d < 1.5 || !this.inArc(yaw) || this.ours && !this.clearTo(u)) continue;
            let s = d + (u.type === 'cavalry' ? -5.5 : 0) + (u.drill && u.drill.kind === 'prone' ? 7 : 0) + (u.cover ? 5 : 0) + (this.behindSteel(u) ? 14 : 0) + (u.panic === 'flee' ? 6 : 0) + Math.abs(yaw - this.yaw) * 5 + (u.indoors ? 9 : 0);
            for (const o of units) if (o !== u && o.team === u.team && o.alive && (o.type === 'infantry' || o.type === 'cavalry') && Math.abs(o.root.position.x - u.root.position.x) + Math.abs(o.root.position.z - u.root.position.z) < 4) s -= 0.9;
            if (s < score) { score = s; best = u; }
        }
        return best;
    }

    update(dt) {
        this.heat = Math.max(0, this.heat - dt * 0.05); this.shake = Math.max(0, this.shake - dt * 9); this.turret.rotation.y = this.yaw; this.tankRetry -= dt;
        this.gun.rotation.x = -this.pitch; this.gun.position.z = -this.shake * 0.035; if (this.beltIn.visible) this.beltIn.position.y = Math.sin(state.time * 70) * 0.012 * this.shake;
        if (this.heat > 0.35 && Math.random() < dt * 9 * this.heat) smoke.add(this.muzzleAt.x + around(0.15), this.muzzleAt.y + 0.05, this.muzzleAt.z + around(0.15), { vx: 0.5, vy: 0.9, vz: around(0.1), size: 0.25, grow: 1.1, life: 1.5, alpha: 0.3, color: BREATH }); // the water in the jacket boils
        if (!this.ready) { this.turret.rotation.z += (0.55 - this.turret.rotation.z) * Math.min(1, dt * 4); if (Math.random() < dt * 3) spawnSmoke(this.position.clone().add(new THREE.Vector3(0, 0.6, 0)), 0x3b424c, 0.35, 1.6, 1.6); return; }
        if (state.battleEnded || state.phase === 'prep') return;

        let gunner = this.man('gunner');
        const calm = this.crew.filter((u) => u.alive && !u.panic && !u.surrendered), someone = this.crew.some((u) => u.alive && !u.surrendered && u.panic !== 'flee');
        if (!calm.some((u) => u.role === 'gunner')) { // the gunner is down or out of his mind: the next man takes the grips
            this.burst = 0; this.swapIn += dt;
            const next = calm.find((u) => u.role === 'loader') || calm[0];
            if (next && this.swapIn > 1.9) { for (const u of this.crew) if (u.role === 'gunner' && u !== next) u.role = 'loader'; next.role = 'gunner'; this.swapIn = 0; this.say(SHOUTS.mgTakeOver, next); }
            else if (!next && this.swapIn > 3.2 && this.joined < 2) { // the whole crew is gone: a rifleman nearby may run to the gun
                const u = units.filter((o) => o.team === this.team && o.type === 'infantry' && o.alive && !o.panic && !o.surrendered && !o.role && !o.indoors && !o.rankLevel && o.experience > 0 && Math.hypot(o.root.position.x - this.position.x, o.root.position.z - this.position.z) < 11)[0];
                this.swapIn = 0; if (u) { this.joined++; u.role = 'gunner'; u.release(); u.targetPos = null; this.crew.push(u); this.say(SHOUTS.mgTakeOver, u); }
            }
            if (!someone && !calm.length && !this.silentSaid) this.fellSilent();
        } else { this.swapIn = 0; if (this.silentSaid && gunner) this.silentSaid = false; }
        if (!gunner) return;

        // The first sight of the tank stops them in mid burst. Then they try it, and watch their bullets fly off.
        const tankSeen = !this.ours && tankUnit && tankUnit.alive && Math.hypot(tankUnit.root.position.x - this.position.x, tankUnit.root.position.z - this.position.z);
        const tankYaw = tankUnit ? Math.atan2(tankUnit.root.position.x - this.position.x, tankUnit.root.position.z - this.position.z) : 0;
        if (tankSeen && !this.sawTank && tankSeen < 25 && Math.abs(tankYaw) < MG.arc) {
            this.sawTank = true; this.startled = 1.3; this.burst = 0; this.tankBursts = 2; this.tankRetry = 15; this.bounces = 0;
            this.say(SHOUTS.mgTank, gunner); sfx.playShout(gunner.root.position, 1, 0.9); const mate = this.man('loader'); if (mate) setTimeout(() => { if (mate.alive && !mate.panic && !state.battleEnded) { this.say(SHOUTS.mgTankMate, mate); sfx.playShout(mate.root.position, 0.9, 0.7); } }, 900);
            for (const u of calm) u.scare(7);
        }
        if (this.startled > 0) { this.startled -= dt; if (this.startled <= 0) this.say(SHOUTS.mgFireTank, gunner); return; }
        if (this.reloading > 0) {
            this.reloading -= dt * (this.man('loader') ? 1 : 0.6); this.beltIn.visible = this.beltOut.visible = this.reloading < 1.2;
            if (this.reloading <= 0) { this.rounds = MG.belt; sfx.playGunClack(this.position); }
            return;
        }
        if (this.tankBursts <= 0 && tankSeen && this.tankRetry <= 0 && tankSeen < 17 && Math.abs(tankYaw) < MG.arc) { this.tankBursts = 1; this.tankRetry = 14 + Math.random() * 6; this.bounces = 0; }
        const atTank = this.tankBursts > 0 && tankSeen;
        this.scanIn -= dt;
        if (atTank) this.target = tankUnit;
        else if (this.scanIn <= 0 && this.burst <= 0 || !this.target || !this.target.alive || this.target === tankUnit || this.target.indoors) { this.scanIn = 0.5; this.target = this.pickTarget(); }
        if (!this.target) { this.burst = 0; this.yaw += (this.face - this.yaw) * Math.min(1, dt * 0.5); return; }

        const p = this.target.root.position, dx = p.x - this.position.x, dz = p.z - this.position.z, d = Math.hypot(dx, dz), want = this.toward(dx, dz);
        if (!this.inArc(want, 0.1)) { this.target = null; this.burst = 0; return; }
        const sweep = this.burst > 0 ? Math.sin(state.time * 3.1) * (atTank ? 0.03 : 0.085) : 0, off = want + sweep - this.yaw;
        this.yaw += THREE.MathUtils.clamp(off, -MG.turn * dt, MG.turn * dt); this.pitch += (Math.atan2(p.y + (atTank ? 1.2 : 0.7) - (this.position.y + 0.88), d) - this.pitch) * Math.min(1, dt * 8);
        if (this.burst <= 0) {
            this.pause -= dt; if (this.pause > 0 || Math.abs(want - this.yaw) > 0.09) return;
            this.burst = Math.min(this.rounds, 9 + Math.floor(Math.random() * 9)); this.shotIn = 0;
            if (!this.opened) { // everyone in the open sees it start and reacts at once, hit or not
                this.opened = true; this.say(SHOUTS.mgOpen, gunner);
                for (const u of squadOf(this.ours ? 'enemy' : 'friendly')) if (u.alive && Math.random() < 0.8) setTimeout(() => { if (u.alive) u.react(); }, 150 + Math.random() * 700);
            }
        }
        this.shotIn -= dt;
        while (this.shotIn <= 0 && this.burst > 0) { this.shotIn += MG.gap; this.burst--; this.rounds--; this.fireRound(d); }
        if (this.burst <= 0) {
            this.pause = (this.man('loader') ? 0.5 : 1.1) + Math.random() * 0.7 + (gunner.morale < MORALE_SHAKEN ? 0.7 : 0);
            if (atTank) { this.tankBursts--; if (this.bounces > 3) { this.say(this.tankBursts > 0 ? SHOUTS.mgBounce : SHOUTS.mgBack, this.tankBursts === 1 ? this.man('loader') : gunner); if (this.tankBursts === 1) { sfx.playShout(this.position, 0.94, 0.6); this.pause = 0.5; } } }
            if (this.rounds <= 0) { this.reloading = MG.reload; this.say(SHOUTS.mgReload, this.man('loader')); sfx.playGunClack(this.position); }
        }
    }

    // One bullet: it goes down the line of fire and stops at the first thing it really hits. Everyone it passes ducks. Steel stops it, so men behind the tank are safe.
    fireRound(range) {
        const { x, z } = this.position, yaw = this.yaw + around(0.03), sx = Math.sin(yaw), cz = Math.cos(yaw);
        this.turret.updateWorldMatrix(true, true); this.muzzleAt.set(0, 0, 1.12).applyMatrix4(this.gun.matrixWorld); this.lastShot = state.time; this.heat = Math.min(1, this.heat + 0.011); this.shake = 1;
        sfx.playMachineGun(this.muzzleAt, this.ours); spawnMuzzleFlash(this.muzzleAt, 1.15); if (Math.random() < 0.3) flashLight(this.muzzleAt, 0xffb84d, 13, 11, 0.07);
        if (Math.random() < 0.6) glow.add(this.position.x + sx * 0.5, this.position.y + 0.95, this.position.z + cz * 0.5, { vx: cz * 2 + around(0.5), vy: 1.5, vz: -sx * 2 + around(0.5), gravity: -9, size: 0.09, life: 0.5, alpha: 0.8, color: FLAME[0], ground: true }); // spent case
        let stop = MG.range + 6, steel = false;
        if (tankUnit && !this.ours) { const dx = tankUnit.root.position.x - x, dz = tankUnit.root.position.z - z, along = dx * sx + dz * cz; if (along > 0 && Math.abs(dx * cz - dz * sx) < 1.75) { stop = Math.max(1, along - 1.9); steel = true; } }
        const near = [];
        for (const u of units) {
            if (u.team === this.team || (u.type !== 'infantry' && u.type !== 'cavalry' && !(u.type === 'sniper' && u.revealed)) || !u.alive || u.surrendered || u.indoors && !(this.ours && u.atPost)) continue;
            const dx = u.root.position.x - x, dz = u.root.position.z - z, along = dx * sx + dz * cz; if (along < 1 || along > stop) continue;
            const across = Math.abs(dx * cz - dz * sx);
            if (across < (u.type === 'cavalry' ? 2.4 : 1.9)) u.underFire((1 - across / 2.6) * (u.type === 'cavalry' ? 0.24 : 0.16));
            if (across < (u.type === 'cavalry' ? 0.88 : 0.55)) near.push([along, u]);
        }
        near.sort((a, b) => a[0] - b[0]);
        for (const [along, u] of near) {
            const cavMul = u.type === 'cavalry' ? 1.85 : 1.0;
            if ((!this.ours || this.clearTo(u)) && Math.random() < MG.hit * cavMul * (1 - along / 70) * u.exposure()) {
                u.takeDamage(MG.damage + Math.random() * 16, this.man('gunner') || this.crew[0]);
                spawnTracer(this.muzzleAt, u.root.position.clone().add(new THREE.Vector3(0, u.type === 'cavalry' ? 1.35 : 0.8, 0)), 0xffb066, 0.07);
                return;
            }
        }
        if (steel) {
            const at = new THREE.Vector3(x + sx * stop, tankUnit.root.position.y + 0.7 + Math.random() * 1.1, z + cz * stop); spawnTracer(this.muzzleAt, at, 0xffb066, 0.07);
            if (tankUnit.alive) tankUnit.bounce(at, sx, cz); else spawnRicochetSparks(at); this.bounces++; return;
        }
        const reach = range + 1.5 + Math.random() * 5, hx = x + sx * reach, hz = z + cz * reach; spawnTracer(this.muzzleAt, new THREE.Vector3(hx, getTerrainHeight(hx, hz) + 0.15, hz), 0xffb066, 0.07); if (Math.random() < 0.7) spawnImpact(hx, hz);
    }

    // Blast near the gun: two close hand grenades or two close shells finish it
    blast(pos, power) {
        if (!this.ready) return; const d = Math.hypot(pos.x - this.position.x, pos.z - this.position.z);
        if (d < 2.3) { this.hp -= power * (1 - d / 3.4); if (this.hp <= 0) this.wreck(this.ours ? 'Makinelimiz parçalandı!' : 'Ağır makineli parçalandı!'); }
    }
    wreck(text) {
        if (!this.ready) return; this.ready = false; this.burst = 0; this.beltIn.visible = false;
        for (const u of this.crew) { u.role = null; u.atGun = false; } showToast(text, 3200); for (let i = 0; i < 12; i++) glow.add(this.position.x, this.position.y + 0.7, this.position.z, { vx: around(5), vy: 2 + Math.random() * 5, vz: around(5), gravity: -14, size: 0.18, life: 0.6, color: SPARK, ground: true });
        this.fellSilent();
    }
    fellSilent() {
        if (this.silentSaid) return; this.silentSaid = true;
        if (this.ours) { const mates = squadOf('friendly').filter((u) => u.alive && !u.surrendered); for (const u of mates) u.scare(4); if (mates.length) shoutFrom(pick(mates), SHOUTS.ownGunLost, 'panic', true); if (this.ready) showToast('Makinelimiz sustu! Bir mangayla üstüne tıkla, başına geçsinler.', 4200); return; }
        const men = squadOf('friendly').filter((u) => u.alive && !u.surrendered); for (const u of men) u.cheer(7);
        const caller = men.filter((u) => !u.panic).sort((a, b) => b.experience - a.experience)[0]; if (caller) shoutFrom(caller, SHOUTS.mgSilent, 'gold', true);
    }
}

// =========================================================================
// 8E. STOKES MORTAR: A TUBE, A BASE PLATE, AND A BOMB THAT FALLS FROM ABOVE
// =========================================================================
export class StokesMortar {
    constructor(at, pit) {
        this.type = 'mortar'; this.team = 'friendly'; this.name = 'Stokes Havan Mevzisi'; this.regiment = '4. Royal Fusiliers, havan takımı';
        this.at = at; this.pit = pit; this.alive = true; this.surrendered = false; this.indoors = false; this.cover = null;
        this.hp = 70; this.maxHp = 70; this.ready = false; this.crew = []; this.barrage = null; this.stateLabel = 'Dolduruyor';
        this.root = new THREE.Group(); scene.add(this.root);
        const steel = 0x6d767c, dark = 0x3e464c, wood = 0x6a5136, iron = 0x4d5550;
        const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.28 });
        const build = (parts, parent) => { const m = new THREE.Mesh(mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g)), metal); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
        const cyl = (r1, r2, len, hex, x, y, z, rx = 0, rz = 0, n = 10) => paintedPart(new THREE.CylinderGeometry(r1, r2, len, n), hex, x, y, z, rx, rz);
        const kit = [
            cyl(0.42, 0.46, 0.07, dark, 0, 0.04, 0.08, 0, 0, 14),
            boxPart(0.62, 0.05, 0.62, iron, 0, 0.08, 0.08),
            cyl(0.018, 0.022, 0.92, steel, -0.16, 0.42, -0.28, 0.55, 0.18),
            cyl(0.018, 0.022, 0.92, steel, 0.16, 0.42, -0.28, 0.55, -0.18),
            boxPart(0.38, 0.04, 0.05, dark, 0, 0.62, -0.42),
            boxPart(0.34, 0.2, 0.22, wood, -0.72, 0.12, 0.42), boxPart(0.34, 0.2, 0.22, wood, -0.72, 0.12, 0.68),
            boxPart(0.3, 0.03, 0.04, dark, -0.72, 0.23, 0.42), boxPart(0.3, 0.03, 0.04, dark, -0.72, 0.23, 0.68)
        ];
        build(kit, this.root);
        this.tube = new THREE.Group(); this.tube.position.set(0, 0.16, 0.02); this.root.add(this.tube);
        build([
            cyl(0.075, 0.082, 1.18, steel, 0, 0.52, -0.18, 0.72, 0, 12),
            cyl(0.09, 0.09, 0.05, dark, 0, 0.12, 0.16, 0.72, 0, 12),
            cyl(0.068, 0.068, 0.04, dark, 0, 0.9, -0.5, 0.72, 0, 12)
        ], this.tube);
        this.hit = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, 2.2), new THREE.MeshBasicMaterial({ visible: false }));
        this.hit.position.y = 0.7; this.hit.userData.unit = this; this.root.add(this.hit);
        this.muzzle = new THREE.Vector3(); this.recoil = 0; this.cool = 1.2; this.load = 0; this.lastShot = -99; this.aim = null;
        this.place();
    }
    place() {
        const y = getTerrainHeight(this.at.x, this.at.z);
        this.root.position.set(this.at.x, y, this.at.z); this.root.rotation.y = Math.PI; this.root.visible = true;
        this.alive = true; this.ready = true; this.hp = this.maxHp; this.crew = []; this.barrage = null; this.cool = 1.4; this.load = 0; this.recoil = 0; this.aim = null;
        this.stateLabel = 'Dolduruyor';
        if (!unitHitboxes.includes(this.hit)) unitHitboxes.push(this.hit);
        if (!mortars.includes(this)) mortars.push(this);
    }
    pack() {
        for (const u of this.crew) { u.role = null; u.atGun = false; }
        this.crew = []; this.ready = false; this.alive = false; this.root.visible = false; this.barrage = null;
        const i = unitHitboxes.indexOf(this.hit); if (i >= 0) unitHitboxes.splice(i, 1);
        if (state.pickedMortar === this) state.pickedMortar = null;
    }
    station(role) { return role === 'mortarLoader' ? { x: this.at.x + 0.55, z: this.at.z + 0.15 } : { x: this.at.x - 0.15, z: this.at.z + 0.72 }; }
    man(role) { return this.crew.find((u) => u.role === role && u.alive && !u.surrendered && !u.panic && u.atGun); }
    inRange(x, z) { const d = Math.hypot(x - this.at.x, z - this.at.z); return d >= MORTAR.min && d <= MORTAR.max; }
    work(u, dt) {
        if (!this.ready || !this.alive) { u.role = null; u.atGun = false; return false; }
        const at = this.station(u.role), d = Math.hypot(at.x - u.root.position.x, at.z - u.root.position.z);
        if (d > 1.3) { u.atGun = false; u.stateLabel = 'Havana koşuyor'; u.navTo(new THREE.Vector3(at.x, 0, at.z), null, 4.6, 0.28, dt); u.applyPose(dt, 'run', true, 0.7); return true; }
        u.atGun = true;
        u.root.position.x += (at.x - u.root.position.x) * Math.min(1, dt * 8); u.root.position.z += (at.z - u.root.position.z) * Math.min(1, dt * 8);
        let face = Math.PI - u.root.rotation.y; while (face > Math.PI) face -= Math.PI * 2; while (face < -Math.PI) face += Math.PI * 2; u.root.rotation.y += face * Math.min(1, dt * 8);
        const dropping = u.role === 'mortarLoader' && this.load > 0;
        u.stateLabel = dropping ? 'Mermiyi bırakıyor' : this.stateLabel;
        u.applyPose(dt, dropping ? 'loaderReach' : u.role === 'mortarGunner' ? 'gunner' : 'loader');
        return true;
    }
    pickAim() {
        if (this.barrage && this.inRange(this.barrage.x, this.barrage.z)) return this.barrage;
        let best = null, score = -1;
        const consider = (x, z, weight) => {
            if (!this.inRange(x, z)) return;
            let near = 0; for (const u of units) if (u.team === 'enemy' && u.alive && !u.surrendered && Math.hypot(u.root.position.x - x, u.root.position.z - z) < 4.2) near++;
            const s = weight + near * 1.4; if (s > score) { score = s; best = { x, z }; }
        };
        if (heavyGun && heavyGun.ready) consider(heavyGun.position.x, heavyGun.position.z, 8);
        for (const u of units) {
            if (u.team !== 'enemy' || !u.alive || u.surrendered) continue;
            if (u.type === 'sniper' && !u.revealed) continue;
            if (u.type !== 'infantry' && u.type !== 'sniper') continue;
            consider(u.root.position.x, u.root.position.z, u.type === 'sniper' ? 6 : u.cover ? 2.2 : 1);
        }
        return best;
    }
    update(dt) {
        if (!this.ready || !this.alive) return;
        this.recoil = Math.max(0, this.recoil - dt * 7); this.tube.position.y = 0.16 - this.recoil * 0.08;
        if (state.battleEnded || state.phase === 'prep') { this.stateLabel = 'Dolduruyor'; return; }
        const gunner = this.man('mortarGunner'), loader = this.man('mortarLoader');
        if (!gunner || !loader) { this.stateLabel = 'Mürettebat eksik'; this.load = 0; return; }
        this.aim = this.pickAim();
        if (!this.aim) { this.stateLabel = 'Menzil dışı'; this.load = 0; this.cool = Math.max(this.cool, 0.4); return; }
        if (this.load > 0) {
            this.load -= dt; this.stateLabel = 'Dolduruyor';
            if (this.load <= 0) this.fire(this.aim);
            return;
        }
        this.cool -= dt;
        if (this.cool > 0) { this.stateLabel = state.time - this.lastShot < 0.7 ? 'Ateş ediyor' : 'Dolduruyor'; return; }
        this.load = 0.55; this.stateLabel = 'Dolduruyor';
    }
    fire(aim) {
        const x = aim.x + around(MORTAR.scatter), z = aim.z + around(MORTAR.scatter);
        this.tube.updateWorldMatrix(true, false);
        this.muzzle.set(0, 0.98, -0.58).applyMatrix4(this.tube.matrixWorld);
        this.recoil = 1; this.lastShot = state.time; this.cool = MORTAR.reload + Math.random() * 0.5; this.stateLabel = 'Ateş ediyor';
        sfx.playMortarFire(this.muzzle); spawnMuzzleFlash(this.muzzle, 0.85); flashLight(this.muzzle, 0xffc27a, 10, 9, 0.08);
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; smoke.add(this.muzzle.x + Math.cos(a) * 0.16, this.muzzle.y, this.muzzle.z + Math.sin(a) * 0.16, { vx: Math.cos(a) * 0.7, vy: 0.35, vz: Math.sin(a) * 0.7, size: 0.22, grow: 0.8, life: 0.7, alpha: 0.38, color: POWDER }); }
        launchMortarBomb(this.muzzle, x, z, gunnerOf(this));
    }
    blast(pos, power) {
        if (!this.ready) return; const d = Math.hypot(pos.x - this.at.x, pos.z - this.at.z);
        if (d < 3.2) { this.hp -= power * (1 - d / 4.2); if (this.hp <= 0) this.wreck(); }
    }
    wreck() {
        if (!this.ready) return; this.pack(); showToast('Havan mevzisi parçalandı.', 2800);
    }
    takeDamage() {}
    scare() {}
    exposure() { return 1; }
    isProne() { return false; }
}
const gunnerOf = (m) => m.man('mortarGunner') || m.crew[0] || null;
