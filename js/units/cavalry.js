import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAVALRY_COLOR, HALF_MAP, cavalryUnits, fieldGun, heavyGun, mortars, ownGun, state, tankUnit, unitHitboxes, units } from '../core/state.js';
import { BARBED_WIRES, GUN_NEST, HOUSE, buildings, clearLine, getTerrainHeight, insideBuilding, pines, scene, sees, smoke, tankObstacles } from '../world/world.js';
import { DUST, SPARK, around, drawBar, ringField, spawnBark, spawnImpact, spawnMuzzleFlash, spawnTracer, stains } from '../render/render.js';
import { EXPERIENCE, MORALE_BREAK, MORALE_RECOVER, MORALE_SHAKEN } from './vehicles.js';
import { WORKS, hurtFieldGun, works } from '../sim/battle.js';
import { checkBattleOutcome, updateHUD } from '../ui/hud.js';
import { sfx } from '../audio/sfx.js';

// =========================================================================
// BRITISH CAVALRY (19th Royal Hussars) — GLB Loader, Normalizer & Unit
// =========================================================================
// Technical audit of British-Cavalry.glb:
// - 2.0 MB, glTF 2.0, 21 named nodes, 88 primitives, 76,548 tris, 0 skins, 0 animations, 0 textures (25 PBR mats)
// - Native forward axis: +X (Head X:+0.89..+1.52, Tail X:-1.44..-0.91), hooves Y:-0.0013, rider cap Y:2.46m, lance tip Y:3.06m
// Normalization:
// - Rotate -PI/2 around Y so +X -> +Z (standard game forward axis), lift +0.0013 so hooves sit at Y=0, keep 1.0 metric scale
// - Bake all 25 flat PBR materials into vertex colors on 2 shared materials (Matte + Metal), cutting 88 -> 8 draw calls/rider
// - Preserve articulated pivots for 4 legs, tail, and lance so static GLB performs a smooth procedural 4-beat gallop & couched charge
// =========================================================================

const CAVALRY_GLB_PATH = 'British-Cavalry.glb';
const COAT_TINTS = [0xffffff, 0xf2e4d8, 0xffeede, 0xe2d4c8, 0xf6ebe0];

const PART_NAMES = {
    legFL: 'Horse.Fore.L',
    legFR: 'Horse.Fore.R',
    legHL: 'Horse.Hind.L',
    legHR: 'Horse.Hind.R',
    tail: 'Horse.Tail',
    lance: 'Equipment.Lance'
};
const PART_KEYS = Object.keys(PART_NAMES);
const NODE_TO_PART = Object.fromEntries(Object.entries(PART_NAMES).map(([k, v]) => [v, k]));

// Module-level scratch objects (zero allocations inside simulation/render loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _tmpCol = new THREE.Color();

export let cavalryModel = null;
export let cavalryModelFailed = false;

const sharedMatteMats = COAT_TINTS.map((hex) => new THREE.MeshStandardMaterial({
    color: hex,
    vertexColors: true,
    roughness: 0.64,
    metalness: 0.0,
    envMapIntensity: 0.85
}));
const sharedMetalMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.52,
    envMapIntensity: 1.2
});

function extractColoredPrimitive(mesh, normMatrix, minYOffset) {
    const src = mesh.geometry;
    const posAttr = src.attributes.position;
    if (!posAttr) return null;
    const normAttr = src.attributes.normal;
    const index = src.index;
    const count = index ? index.count : posAttr.count;
    if (count < 3) return null;

    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const isMetal = !!(mat && (mat.metalness ?? 0) >= 0.35);
    if (mat && mat.color) _tmpCol.copy(mat.color);
    else _tmpCol.setRGB(0.35, 0.25, 0.18);
    // Lift ultra-dark linear channels slightly so ACES + N8AO in winter light never crushes details to pitch black
    const r = Math.min(1, Math.max(0.032, _tmpCol.r * (isMetal ? 1.05 : 1.08)));
    const g = Math.min(1, Math.max(0.028, _tmpCol.g * (isMetal ? 1.05 : 1.08)));
    const b = Math.min(1, Math.max(0.026, _tmpCol.b * (isMetal ? 1.05 : 1.08)));

    const m = mesh.matrixWorld;
    const combined = new THREE.Matrix4().multiplyMatrices(normMatrix, m);
    const normalMat = new THREE.Matrix3().getNormalMatrix(combined);

    for (let i = 0; i < count; i++) {
        const vi = index ? index.getX(i) : i;
        _vA.fromBufferAttribute(posAttr, vi).applyMatrix4(combined);
        positions[i * 3] = _vA.x;
        positions[i * 3 + 1] = _vA.y + minYOffset;
        positions[i * 3 + 2] = _vA.z;

        if (normAttr) {
            _vB.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
            normals[i * 3] = _vB.x;
            normals[i * 3 + 1] = _vB.y;
            normals[i * 3 + 2] = _vB.z;
        }
        colors[i * 3] = r;
        colors[i * 3 + 1] = g;
        colors[i * 3 + 2] = b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (normAttr) geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    else geo.computeVertexNormals();
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return { geo, isMetal };
}

function resolvePartKey(obj) {
    let cur = obj;
    while (cur) {
        if (cur.name && NODE_TO_PART[cur.name]) return NODE_TO_PART[cur.name];
        cur = cur.parent;
    }
    return 'body';
}

export function prepareCavalryModel(gltfScene) {
    gltfScene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(gltfScene);
    const minYOffset = Number.isFinite(rawBox.min.y) ? -rawBox.min.y : 0;
    // Align native +X forward -> +Z game forward
    const normMatrix = new THREE.Matrix4().makeRotationY(-Math.PI / 2);

    const buckets = {
        bodyMatte: [],
        bodyMetal: [],
        legFL: [], legFR: [], legHL: [], legHR: [],
        tail: [], lance: []
    };

    gltfScene.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const partKey = resolvePartKey(o);
        const extracted = extractColoredPrimitive(o, normMatrix, minYOffset);
        if (!extracted) return;
        if (partKey === 'body') {
            (extracted.isMetal ? buckets.bodyMetal : buckets.bodyMatte).push(extracted.geo);
        } else {
            buckets[partKey].push(extracted.geo);
        }
    });

    const mergeAndFree = (list) => {
        if (!list.length) return null;
        const merged = mergeGeometries(list, false);
        for (const g of list) g.dispose();
        if (merged) merged.computeBoundingBox();
        return merged;
    };

    const bodyMatte = mergeAndFree(buckets.bodyMatte);
    const bodyMetal = mergeAndFree(buckets.bodyMetal);
    const parts = {};

    for (const key of PART_KEYS) {
        const geo = mergeAndFree(buckets[key]);
        if (!geo || !geo.boundingBox) continue;
        const bb = geo.boundingBox;
        const cx = (bb.min.x + bb.max.x) * 0.5;
        const cz = (bb.min.z + bb.max.z) * 0.5;
        let px = cx, py = bb.max.y - 0.14, pz = cz;
        if (key === 'tail') {
            py = bb.max.y - 0.08;
            pz = bb.max.z - 0.06;
        } else if (key === 'lance') {
            py = 1.72; // right-hand lance grip height
        }
        geo.translate(-px, -py, -pz);
        geo.computeBoundingSphere();
        parts[key] = { geo, pivot: [px, py, pz], isMetal: key === 'lance' };
    }

    // Free original raw glTF geometries/materials now that baked geometries are ready
    gltfScene.traverse((o) => {
        if (o.isMesh) {
            if (o.geometry) o.geometry.dispose();
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) if (m && m.dispose) m.dispose();
        }
    });

    return { bodyMatte, bodyMetal, parts };
}

new GLTFLoader().load(
    CAVALRY_GLB_PATH,
    (gltf) => {
        try {
            cavalryModel = prepareCavalryModel(gltf.scene);
            for (const c of cavalryUnits) c.mountModel();
        } catch (err) {
            cavalryModelFailed = true;
            console.warn('[Cavalry] British-Cavalry.glb normalize hatası, prosedürel model kullanılıyor.', err);
        }
    },
    undefined,
    (err) => {
        cavalryModelFailed = true;
        console.warn('[Cavalry] British-Cavalry.glb yüklenemedi, prosedürel süvari yedeği devrede.', err);
    }
);

// Procedural fallback mesh (used while GLB loads or if GLB fails — zero crash guarantee)
function buildFallbackCavalryMesh(coatIdx) {
    const g = new THREE.Group();
    const horseHex = [0x6b3a1e, 0x542c16, 0x7c4422, 0x472818, 0x62361c][coatIdx % 5];
    const horseMat = new THREE.MeshStandardMaterial({ color: horseHex, roughness: 0.72 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x221a14, roughness: 0.78 });
    const khakiMat = new THREE.MeshStandardMaterial({ color: 0x8b8159, roughness: 0.88 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xb0bac4, roughness: 0.35, metalness: 0.55 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.76, 1.82), horseMat);
    body.position.set(0, 1.28, 0); body.castShadow = body.receiveShadow = true; g.add(body);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.38), horseMat);
    neck.position.set(0, 1.72, 0.86); neck.rotation.x = 0.42; neck.castShadow = true; g.add(neck);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.56), horseMat);
    head.position.set(0, 2.02, 1.18); head.rotation.x = 0.35; g.add(head);

    const legGeo = new THREE.CylinderGeometry(0.08, 0.06, 1.12, 7);
    legGeo.translate(0, -0.56, 0);
    const legs = {};
    for (const [k, lx, lz] of [['legFL', 0.2, 0.65], ['legFR', -0.2, 0.65], ['legHL', 0.2, -0.68], ['legHR', -0.2, -0.68]]) {
        const m = new THREE.Mesh(legGeo, darkMat);
        m.position.set(lx, 1.12, lz); m.castShadow = true; g.add(m);
        legs[k] = m;
    }
    const tailGeo = new THREE.CylinderGeometry(0.05, 0.08, 0.78, 6); tailGeo.translate(0, -0.39, 0);
    const tail = new THREE.Mesh(tailGeo, darkMat); tail.position.set(0, 1.4, -0.92); tail.rotation.x = -0.25; g.add(tail);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.28), khakiMat);
    torso.position.set(0, 1.92, -0.05); torso.castShadow = true; g.add(torso);
    const rHead = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 7), new THREE.MeshStandardMaterial({ color: 0xd6a686, roughness: 0.7 }));
    rHead.position.set(0, 2.32, -0.03); g.add(rHead);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.16, 0.09, 10), khakiMat);
    cap.position.set(0, 2.44, -0.02); g.add(cap);

    const lance = new THREE.Group(); lance.position.set(-0.34, 1.72, 0.12);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 2.4, 6), darkMat); shaft.position.y = 0.2; lance.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.24, 5), steelMat); tip.position.y = 1.45; lance.add(tip);
    g.add(lance);

    return { root: g, parts: { ...legs, tail, lance }, isFallback: true };
}

function insideBarbedWire(x, z) {
    for (const w of BARBED_WIRES) {
        const dx = x - w.x, dz = z - w.z;
        const lx = dx * w.c - dz * w.s, lz = dx * w.s + dz * w.c;
        if (Math.abs(lx) < w.hw + 0.55 && Math.abs(lz) < w.hd + 0.55) return true;
    }
    for (const w of works) {
        if (w.kind !== 'wire' || w.done < 0.25) continue;
        const spec = WORKS.wire;
        if (Math.abs(x - w.x) < spec.half + 0.55 && Math.abs(z - w.z) < spec.deep + 0.55) return true;
    }
    return false;
}

const CAV_HITBOX_GEO = new THREE.BoxGeometry(1.35, 2.45, 2.65);
const CAV_HIDDEN_MAT = new THREE.MeshBasicMaterial({ visible: false });

export const CAVALRY_SHOUTS = {
    charge: ['KILIÇ ÇEK! HÜCUM!', 'ATLAR İLERİ! HURRA!', 'SÜVARİ HÜCUMU!'],
    harass: ['Karabina hazır, kanattan tara!', 'Dört nala ateş!', 'Çevir etraflarını!'],
    wire: ['Tel engeli! Atlar takıldı!', 'Dikenli tel! Çekin dizginleri!'],
    mgDanger: ['Makineli ateş altında! Kanattan dolan!', 'MG 08 biçiyor! Açıkta kalmayın!'],
    sniperHunt: ['Keskin nişancı görüldü, üstüne sür!', 'Nişancıyı avlıyoruz!'],
    gunHunt: ['Sahra topuna baskın! İleri!'],
    retreat: ['Geri çekilin! Atları toparlayın!']
};

export class BritishCavalry {
    constructor(idx, spec, x, z) {
        this.id = `cavalry_${idx}`;
        this.idx = idx;
        this.type = 'cavalry';
        this.team = 'friendly';
        this.name = spec.name;
        this.rank = spec.rank;
        this.rankLevel = spec.rankLevel;
        this.regiment = '19. Kraliyet Süvari Alayı (Hussars)';
        this.age = spec.age;
        this.home = spec.home;
        this.trade = spec.trade;
        this.horseName = spec.horse;
        this.experience = spec.exp;

        this.maxHp = 145 + spec.rankLevel * 12;
        this.hp = this.maxHp;
        this.morale = EXPERIENCE[spec.exp].base + 6;
        this.moraleFactors = [];
        this.panic = null;
        this.alive = true;
        this.surrendered = false;
        this.indoors = false;
        this.cover = null;
        this.selected = false;
        this.kills = 0;
        this.stateLabel = 'Emir bekliyor';

        this.root = new THREE.Group();
        this.root.position.set(x, getTerrainHeight(x, z), z);
        this.root.rotation.y = Math.PI; // Facing North (-Z)
        scene.add(this.root);

        this.rig = new THREE.Group();
        this.root.add(this.rig);
        this.modelContainer = new THREE.Group();
        this.rig.add(this.modelContainer);

        this.animParts = {};
        this.usingGLB = false;
        this.mountModel();

        this.hitbox = new THREE.Mesh(CAV_HITBOX_GEO, CAV_HIDDEN_MAT);
        this.hitbox.position.y = 1.25;
        this.hitbox.userData.unit = this;
        this.root.add(this.hitbox);
        unitHitboxes.push(this.hitbox);

        // Tactical & physics state
        this.targetPos = null;
        this.focusTarget = null;
        this.chargeActive = false;
        this.chargeTimer = 0;
        this.harassMode = false;
        this.fallingBack = false;
        this.inWire = false;
        this.wireBarkCD = 0;
        this.mgWarnCD = 0;
        this.speed = 0;
        this.turnRate = 0;
        this.gallopPhase = idx * 1.37;
        this.lastHoofBeat = 0;
        this.fireCD = 0.6 + Math.random() * 0.6;
        this.meleeCD = 0;
        this.firedAt = -99;
        this.lastHurtAt = -99;
        this.deathTimer = 0;
        this.fallSide = idx % 2 ? 1 : -1;
    }

    mountModel() {
        // Dispose previous fallback geometries if replacing fallback with loaded GLB
        if (!this.usingGLB && this.modelContainer.children.length) {
            this.modelContainer.traverse((o) => {
                if (o.isMesh) {
                    if (o.geometry) o.geometry.dispose();
                    if (o.material && o.material.dispose) o.material.dispose();
                }
            });
        }
        this.modelContainer.clear();
        this.animParts = {};

        if (cavalryModel && cavalryModel.bodyMatte) {
            this.usingGLB = true;
            const matteMat = sharedMatteMats[this.idx % sharedMatteMats.length];
            const bodyM = new THREE.Mesh(cavalryModel.bodyMatte, matteMat);
            bodyM.castShadow = true;
            bodyM.receiveShadow = true;
            this.modelContainer.add(bodyM);

            if (cavalryModel.bodyMetal) {
                const bodyMet = new THREE.Mesh(cavalryModel.bodyMetal, sharedMetalMat);
                bodyMet.castShadow = false;
                bodyMet.receiveShadow = true;
                this.modelContainer.add(bodyMet);
            }

            for (const key of PART_KEYS) {
                const p = cavalryModel.parts[key];
                if (!p) continue;
                const mesh = new THREE.Mesh(p.geo, p.isMetal ? sharedMetalMat : matteMat);
                mesh.position.set(p.pivot[0], p.pivot[1], p.pivot[2]);
                mesh.castShadow = key !== 'lance' && key !== 'tail';
                mesh.receiveShadow = true;
                this.modelContainer.add(mesh);
                this.animParts[key] = mesh;
            }
        } else {
            this.usingGLB = false;
            const fb = buildFallbackCavalryMesh(this.idx);
            this.modelContainer.add(fb.root);
            this.animParts = fb.parts;
        }
    }

    takeOrder() {
        this.fallingBack = false;
        this.harassMode = false;
        this.chargeActive = false;
        this.chargeTimer = 0;
    }

    startCharge(target) {
        if (!this.alive || this.panic) return false;
        this.fallingBack = false;
        this.harassMode = false;
        this.chargeActive = true;
        this.chargeTimer = 9.0;
        if (target) this.focusTarget = target;
        this.targetPos = null;
        this.morale = Math.min(100, this.morale + 14);
        return true;
    }

    exposure() {
        // Mounted riders are tall unarmored targets in the open (slightly harder to hit at full gallop)
        if (this.inWire) return 1.55;
        return this.speed > 7.5 ? 0.92 : 1.18;
    }

    isProne() { return false; }

    underFire(intensity) {
        if (!this.alive) return;
        this.scare(intensity * 10);
    }

    scare(amt) {
        if (!this.alive) return;
        const nerve = EXPERIENCE[this.experience].nerve * (this.chargeActive ? 0.55 : 0.9);
        this.morale = Math.max(0, this.morale - amt * nerve);
        if (this.morale < MORALE_BREAK && !this.panic) {
            this.panic = 'flee';
            this.chargeActive = false;
            this.focusTarget = null;
            this.fallingBack = true;
            this.targetPos = new THREE.Vector3(
                THREE.MathUtils.clamp(this.root.position.x + around(6), -34, 34),
                getTerrainHeight(this.root.position.x, 26),
                27
            );
            sfx.playHorseWhinny(this.root.position, true);
            spawnBark(this.root.position, 'Atlar ürktü! Geri çekilin!', 'panic');
        }
    }

    cheer(amt) {
        if (!this.alive) return;
        this.morale = Math.min(100, this.morale + amt);
    }

    takeDamage(dmg, attacker) {
        if (!this.alive) return;
        // Historical 1916 vulnerability: MG 08 bursts shred exposed cavalry in the open
        const fromMG = attacker && attacker.role === 'gunner' && heavyGun && heavyGun.crew.includes(attacker);
        const mult = fromMG ? 1.75 : 1.0;
        const total = dmg * mult;
        this.hp -= total;
        this.lastHurtAt = state.time;
        this.scare(fromMG ? 14 : 6.5);

        if (fromMG && this.mgWarnCD <= 0) {
            this.mgWarnCD = 6.0;
            spawnBark(this.root.position, CAVALRY_SHOUTS.mgDanger[0], 'panic');
        }

        if (this.hp <= 0) {
            this.hp = 0;
            this.alive = false;
            this.selected = false;
            state.selectedUnits.delete(this);
            this.chargeActive = false;
            this.stateLabel = 'Şehit düştü';
            sfx.playHorseWhinny(this.root.position, true);
            sfx.playPain(this.root.position, 0.92 + (this.idx % 3) * 0.05, true);
            stains.add(this.root.position.x, this.root.position.z, 1.35);
            for (const c of cavalryUnits) if (c !== this && c.alive) c.scare(11);
            checkBattleOutcome();
            updateHUD();
        } else if (total > 22 && Math.random() < 0.45) {
            sfx.playHorseWhinny(this.root.position, true);
        }
    }

    pickAutoTarget() {
        let best = null, bestScore = Infinity;
        const px = this.root.position.x, pz = this.root.position.z;
        for (const u of units) {
            if (u.team !== 'enemy' || !u.alive || u.surrendered || u.fled) continue;
            const d = Math.hypot(u.root.position.x - px, u.root.position.z - pz);
            if (u.type === 'sniper' && !u.revealed) {
                if (d < 17) u.spot();
                else continue;
            }
            if (d > 28) continue;
            if (!sees(this, u)) continue;
            let score = d;
            if (u.type === 'sniper') score -= 9; // cavalry excels at hunting revealed snipers
            if (u.indoors) score += 12;
            if (score < bestScore) { bestScore = score; best = u; }
        }
        if (fieldGun && fieldGun.alive) {
            const d = Math.hypot(fieldGun.root.position.x - px, fieldGun.root.position.z - pz);
            if (d < 28 && d - 7 < bestScore && clearLine(px, pz, fieldGun.root.position.x, fieldGun.root.position.z, 0.2)) {
                best = fieldGun;
            }
        }
        return best;
    }

    fireCarbine(target) {
        const px = this.root.position.x, pz = this.root.position.z;
        const tx = target.root.position.x, tz = target.root.position.z;
        const dist = Math.hypot(tx - px, tz - pz);
        if (dist > 22 || !clearLine(px, pz, tx, tz, 0.2)) return;

        this.firedAt = state.time;
        this.fireCD = (this.harassMode ? 1.05 : 1.35) + Math.random() * 0.45;

        const sinY = Math.sin(this.root.rotation.y), cosY = Math.cos(this.root.rotation.y);
        _muzzle.set(px + sinY * 0.45, this.root.position.y + 1.92, pz + cosY * 0.45);
        sfx.playRifle(_muzzle, true);
        spawnMuzzleFlash(_muzzle, 0.72);

        const movePen = this.speed > 5 ? 0.78 : 1.0;
        const expMul = EXPERIENCE[this.experience].aim;
        const sniperBonus = target.type === 'sniper' ? 1.35 : 1.0;
        const hitChance = THREE.MathUtils.clamp(0.46 * (1 - dist / 40) * movePen * expMul * sniperBonus * (target.exposure ? target.exposure() : 1), 0.08, 0.82);

        _vA.set(tx + around(0.45), target.root.position.y + 0.9, tz + around(0.45));
        spawnTracer(_muzzle, _vA, 0xfde68a, 0.045);

        if (Math.random() < hitChance) {
            const dmg = 22 + Math.random() * 10;
            if (target === fieldGun) hurtFieldGun(dmg * 0.7);
            else target.takeDamage(dmg, this);
            if (!target.alive) this.kills++;
        } else {
            if (target.underFire) target.underFire(0.28);
            spawnImpact(_vA.x, _vA.z);
        }
    }

    deliverChargeStrike(target) {
        this.meleeCD = 0.72;
        const px = this.root.position.x, pz = this.root.position.z;
        sfx.playMeleeClash(this.root.position);

        // Sabre / Lance shockwave hits primary target + nearby enemy infantry in open
        if (target === fieldGun && fieldGun && fieldGun.alive) {
            hurtFieldGun(48);
            spawnBark(this.root.position, 'Top mürettebatı dağıtıldı!', 'gold');
            if (!fieldGun.alive) this.kills++;
        }

        for (const u of units) {
            if (u.team !== 'enemy' || !u.alive || u.surrendered || u.indoors) continue;
            if (u.type === 'sniper' && !u.revealed) continue;
            const d = Math.hypot(u.root.position.x - px, u.root.position.z - pz);
            if (d < 3.1) {
                const dmg = u.type === 'sniper' ? 95 : 68 + Math.random() * 20;
                u.takeDamage(dmg, this);
                if (u.scare) u.scare(36);
                if (!u.alive) this.kills++;
            } else if (d < 6.5 && u.scare) {
                u.scare(18);
            }
        }
        // Spark & snow spray on sabre clash
        for (let i = 0; i < 4; i++) {
            smoke.add(px + around(0.5), this.root.position.y + 1.1, pz + around(0.5), {
                vx: around(2.6), vy: 1.5 + Math.random() * 1.4, vz: around(2.6),
                gravity: -6, size: 0.25, grow: 0.7, life: 0.45, alpha: 0.55, color: i === 0 ? SPARK : DUST
            });
        }
    }

    updateMorale(dt) {
        const factors = [];
        let target = EXPERIENCE[this.experience].base + 4;
        factors.push([EXPERIENCE[this.experience].label, target]);

        const matesNear = cavalryUnits.filter((c) => c !== this && c.alive && Math.hypot(c.root.position.x - this.root.position.x, c.root.position.z - this.root.position.z) < 16).length;
        if (matesNear > 0) { const b = Math.min(12, matesNear * 4); target += b; factors.push(['Süvari takımı yakın', b]); }
        if (this.chargeActive) { target += 18; factors.push(['Süvari hücumu!', 18]); }
        if (this.inWire) { target -= 28; factors.push(['Dikenli telde takıldı', -28]); }
        if (this.hp < this.maxHp * 0.5) { target -= 16; factors.push(['Ağır yaralı', -16]); }
        if (heavyGun && heavyGun.firing(2) && Math.hypot(this.root.position.x - GUN_NEST.x, this.root.position.z - GUN_NEST.z) < 28) {
            target -= 20; factors.push(['MG 08 ateşi altında', -20]);
        }

        target = THREE.MathUtils.clamp(target, 5, 100);
        const rate = (target > this.morale ? 4.2 : 5.5) * EXPERIENCE[this.experience].recover;
        this.morale += Math.sign(target - this.morale) * Math.min(Math.abs(target - this.morale), rate * dt);
        this.moraleFactors = factors.slice(1);
        if (this.panic && this.morale >= MORALE_RECOVER) {
            this.panic = null;
            this.fallingBack = false;
            spawnBark(this.root.position, 'Atı dizginledim, hazırım!', 'friendly');
        }
    }

    applyCollisions() {
        const pos = this.root.position;
        pos.x = THREE.MathUtils.clamp(pos.x, -HALF_MAP + 4, HALF_MAP - 4);
        pos.z = THREE.MathUtils.clamp(pos.z, -HALF_MAP + 4, HALF_MAP - 4);

        const pushBox = (b, pad) => {
            const dx = pos.x - b.x, dz = pos.z - b.z;
            const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
            if (Math.abs(lx) >= b.hw + pad || Math.abs(lz) >= b.hd + pad) return;
            const ex = b.hw + pad - Math.abs(lx), ez = b.hd + pad - Math.abs(lz);
            const mx = ex < ez ? Math.sign(lx || 1) * ex : 0;
            const mz = ex < ez ? 0 : Math.sign(lz || 1) * ez;
            pos.x += mx * b.c + mz * b.s;
            pos.z += -mx * b.s + mz * b.c;
        };

        // Buildings & watchtowers
        for (const b of buildings) pushBox(b, 1.35);

        // Walls, sandbag emplacements, barricade, watchtower radii
        for (const o of tankObstacles) {
            if (o.r) {
                const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz) || 0.01, minD = o.r + 1.05;
                if (d < minD) { pos.x = o.x + (dx / d) * minD; pos.z = o.z + (dz / d) * minD; }
            } else {
                pushBox(o, 1.05);
            }
        }

        // Pines / trees (clean skirt around trunks so horses never clip trees)
        for (let i = 0; i < pines.length; i++) {
            const tx = pines[i][0], tz = pines[i][1];
            const dx = pos.x - tx, dz = pos.z - tz;
            const d2 = dx * dx + dz * dz;
            if (d2 < 3.05) { // r ~ 1.75m
                const d = Math.sqrt(d2) || 0.01;
                pos.x = tx + (dx / d) * 1.75;
                pos.z = tz + (dz / d) * 1.75;
            }
        }

        // Player-built sandbags / gun pits
        for (const w of works) {
            if (w.done <= 0.1 || (w.kind !== 'bags' && w.kind !== 'gun')) continue;
            const spec = WORKS[w.kind];
            pushBox({ x: w.x, z: w.z, c: 1, s: 0, hw: spec.half, hd: spec.deep }, 1.05);
        }

        // Heavy guns, mortars, tank
        if (tankUnit) {
            const dx = pos.x - tankUnit.root.position.x, dz = pos.z - tankUnit.root.position.z;
            const d = Math.hypot(dx, dz) || 0.01;
            if (d < 3.4) { pos.x = tankUnit.root.position.x + (dx / d) * 3.4; pos.z = tankUnit.root.position.z + (dz / d) * 3.4; }
        }
        for (const pit of [GUN_NEST, ownGun && ownGun.ready ? ownGun.at : null]) {
            if (!pit) continue;
            const dx = pos.x - pit.x, dz = pos.z - pit.z, d = Math.hypot(dx, dz) || 0.01;
            if (d < 2.15) { pos.x = pit.x + (dx / d) * 2.15; pos.z = pit.z + (dz / d) * 2.15; }
        }
        for (const m of mortars) {
            if (!m.ready) continue;
            const dx = pos.x - m.at.x, dz = pos.z - m.at.z, d = Math.hypot(dx, dz) || 0.01;
            if (d < 2.15) { pos.x = m.at.x + (dx / d) * 2.15; pos.z = m.at.z + (dz / d) * 2.15; }
        }

        // Friendly rider separation so horses ride in clean loose troop formation
        for (const o of cavalryUnits) {
            if (o === this || !o.alive) continue;
            const dx = pos.x - o.root.position.x, dz = pos.z - o.root.position.z;
            const d = Math.hypot(dx, dz) || 0.01;
            if (d < 2.15) {
                const push = (2.15 - d) * 0.42;
                pos.x += (dx / d) * push;
                pos.z += (dz / d) * push;
            }
        }
    }

    computeAvoidance(dirX, dirZ) {
        const px = this.root.position.x, pz = this.root.position.z;
        const lookX = px + dirX * 3.4, lookZ = pz + dirZ * 3.4;
        let ax = 0, az = 0;

        for (const b of buildings) {
            if (insideBuilding(b, lookX, lookZ, 2.2)) {
                const ox = px - b.x, oz = pz - b.z;
                const d = Math.hypot(ox, oz) || 1;
                ax += (ox / d) * 1.8; az += (oz / d) * 1.8;
            }
        }
        for (let i = 0; i < pines.length; i++) {
            const dx = lookX - pines[i][0], dz = lookZ - pines[i][1];
            const d2 = dx * dx + dz * dz;
            if (d2 < 7.5) {
                const d = Math.sqrt(d2) || 0.1;
                ax += (dx / d) * 1.3; az += (dz / d) * 1.3;
            }
        }
        return [ax, az];
    }

    update(dt) {
        if (!this.alive) {
            this.deathTimer += dt;
            const k = Math.min(1, this.deathTimer * 2.4);
            this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, this.fallSide * 1.38, k);
            this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, -0.45, k);
            return;
        }

        this.wireBarkCD = Math.max(0, this.wireBarkCD - dt);
        this.mgWarnCD = Math.max(0, this.mgWarnCD - dt);
        this.fireCD = Math.max(0, this.fireCD - dt);
        this.meleeCD = Math.max(0, this.meleeCD - dt);
        if (this.chargeActive) {
            this.chargeTimer -= dt;
            if (this.chargeTimer <= 0) this.chargeActive = false;
        }

        // Barbed wire entanglement check (1916 historical hazard!)
        this.inWire = insideBarbedWire(this.root.position.x, this.root.position.z);
        if (this.inWire) {
            this.takeDamage(11.5 * dt, null);
            this.scare(9 * dt);
            if (this.wireBarkCD <= 0) {
                this.wireBarkCD = 4.5;
                sfx.playHorseWhinny(this.root.position, true);
                spawnBark(this.root.position, CAVALRY_SHOUTS.wire[this.idx % CAVALRY_SHOUTS.wire.length], 'panic');
            }
            if (!this.alive) return;
        }

        this.updateMorale(dt);

        // Validate focus target
        if (this.focusTarget && (!this.focusTarget.alive || this.focusTarget.surrendered || this.focusTarget.fled || (this.focusTarget.type === 'sniper' && !this.focusTarget.revealed))) {
            this.focusTarget = null;
            if (this.chargeActive) {
                // Chain charge onto nearest open enemy within 10m
                const next = this.pickAutoTarget();
                if (next && Math.hypot(next.root.position.x - this.root.position.x, next.root.position.z - this.root.position.z) < 12) {
                    this.focusTarget = next;
                } else {
                    this.chargeActive = false;
                }
            }
        }

        const enemy = this.focusTarget || (state.phase !== 'prep' && !this.fallingBack ? this.pickAutoTarget() : null);

        // Compute steering goal
        let goalX = null, goalZ = null, stopDist = 1.6;
        if (this.targetPos) {
            goalX = this.targetPos.x; goalZ = this.targetPos.z; stopDist = 1.5;
        } else if (this.chargeActive && enemy) {
            goalX = enemy.root.position.x; goalZ = enemy.root.position.z; stopDist = 1.3;
        } else if (this.harassMode && enemy) {
            // Circle/flank at carbine skirmish distance (~13-15m)
            const dx = this.root.position.x - enemy.root.position.x;
            const dz = this.root.position.z - enemy.root.position.z;
            const d = Math.hypot(dx, dz) || 1;
            const orbitAng = Math.atan2(dz, dx) + 0.55 * (this.idx % 2 ? 1 : -1);
            const idealR = 13.5;
            if (d > 17 || d < 9.5) {
                goalX = enemy.root.position.x + Math.cos(orbitAng) * idealR;
                goalZ = enemy.root.position.z + Math.sin(orbitAng) * idealR;
                stopDist = 1.2;
            }
        } else if (this.focusTarget) {
            const d = Math.hypot(this.focusTarget.root.position.x - this.root.position.x, this.focusTarget.root.position.z - this.root.position.z);
            if (d > 15.5 || !clearLine(this.root.position.x, this.root.position.z, this.focusTarget.root.position.x, this.focusTarget.root.position.z, 0.2)) {
                goalX = this.focusTarget.root.position.x;
                goalZ = this.focusTarget.root.position.z;
                stopDist = 12.5;
            }
        }

        let desiredSpeed = 0;
        let turnDelta = 0;
        const maxSpd = (this.chargeActive ? 12.4 : this.fallingBack ? 9.8 : 8.6) * (this.inWire ? 0.28 : 1.0);

        if (goalX !== null) {
            const dx = goalX - this.root.position.x, dz = goalZ - this.root.position.z;
            const dist = Math.hypot(dx, dz);
            if (dist > stopDist) {
                let dirX = dx / dist, dirZ = dz / dist;
                const [ax, az] = this.computeAvoidance(dirX, dirZ);
                dirX += ax; dirZ += az;
                const n = Math.hypot(dirX, dirZ) || 1;
                dirX /= n; dirZ /= n;

                const wantYaw = Math.atan2(dirX, dirZ);
                let diff = wantYaw - this.root.rotation.y;
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;

                // Wide realistic cavalry turn radius at gallop speed
                const maxTurn = (this.chargeActive ? 2.4 : 2.9) * dt;
                turnDelta = THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);
                this.root.rotation.y += turnDelta;

                const alignFactor = Math.max(0.38, Math.cos(Math.min(Math.PI * 0.65, Math.abs(diff))));
                const brakeFactor = dist < stopDist + 2.8 && !this.chargeActive ? Math.max(0.35, (dist - stopDist) / 2.8) : 1.0;
                desiredSpeed = maxSpd * alignFactor * brakeFactor;
            } else {
                if (this.targetPos) { this.targetPos = null; this.fallingBack = false; }
            }
        } else if (enemy && state.phase !== 'prep') {
            // Turn smoothly toward enemy while stationary & firing carbine
            const wantYaw = Math.atan2(enemy.root.position.x - this.root.position.x, enemy.root.position.z - this.root.position.z);
            let diff = wantYaw - this.root.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            turnDelta = THREE.MathUtils.clamp(diff, -2.5 * dt, 2.5 * dt);
            this.root.rotation.y += turnDelta;
        }

        // Smooth acceleration / deceleration
        const accel = desiredSpeed > this.speed ? 11.0 : 14.0;
        this.speed += (desiredSpeed - this.speed) * Math.min(1, dt * accel);
        if (this.speed < 0.08 && desiredSpeed === 0) this.speed = 0;

        if (this.speed > 0.05) {
            this.root.position.x += Math.sin(this.root.rotation.y) * this.speed * dt;
            this.root.position.z += Math.cos(this.root.rotation.y) * this.speed * dt;
        }

        this.applyCollisions();

        // Terrain height & slope alignment
        const tx = this.root.position.x, tz = this.root.position.z;
        const groundY = getTerrainHeight(tx, tz);
        this.root.position.y = groundY;
        const sy = Math.sin(this.root.rotation.y), cy = Math.cos(this.root.rotation.y);
        const slopePitch = Math.atan2(
            getTerrainHeight(tx - sy * 1.1, tz - cy * 1.1) - getTerrainHeight(tx + sy * 1.1, tz + cy * 1.1),
            2.2
        );

        // Combat: Charge Sabre/Lance Cleave vs Lee-Enfield Carbine Fire
        if (state.phase !== 'prep' && !this.panic && enemy) {
            const distToEnemy = Math.hypot(enemy.root.position.x - tx, enemy.root.position.z - tz);
            if (this.chargeActive && distToEnemy < 3.0 && this.meleeCD <= 0) {
                this.deliverChargeStrike(enemy);
            } else if (!this.chargeActive && this.fireCD <= 0 && distToEnemy <= 21.5) {
                this.fireCarbine(enemy);
            }
        }

        // Procedural Gallop Animation (works identically on static GLB & fallback!)
        const spdRatio = THREE.MathUtils.clamp(this.speed / 10.5, 0, 1.25);
        this.turnRate = THREE.MathUtils.lerp(this.turnRate, dt > 0 ? turnDelta / dt : 0, Math.min(1, dt * 8));

        if (this.speed > 0.35) {
            const freq = 5.5 + spdRatio * 7.8;
            this.gallopPhase += dt * freq;
            const beat = Math.floor(this.gallopPhase / (Math.PI * 0.5));
            if (beat !== this.lastHoofBeat) {
                this.lastHoofBeat = beat;
                // Kick up snow dust from hooves (zero Vector3 allocation!)
                const hx = tx - sy * (0.4 + (beat & 1) * 0.55) + cy * ((beat & 2 ? 0.24 : -0.24));
                const hz = tz - cy * (0.4 + (beat & 1) * 0.55) - sy * ((beat & 2 ? 0.24 : -0.24));
                smoke.add(hx, groundY + 0.08, hz, {
                    vx: -sy * (1.2 + spdRatio) + around(0.55),
                    vy: 0.75 + spdRatio * 0.85,
                    vz: -cy * (1.2 + spdRatio) + around(0.55),
                    gravity: -3.2,
                    size: 0.22 + spdRatio * 0.16,
                    grow: 0.75,
                    life: 0.48,
                    alpha: 0.44,
                    color: DUST
                });
                // Synced 4-beat snow hoof sound
                if ((beat + this.idx) % 2 === 0) sfx.playHoofbeat(this.root.position, spdRatio);
            }
        }

        const p = this.gallopPhase;
        const bob = this.speed > 0.35 ? Math.abs(Math.sin(p)) * (0.07 + spdRatio * 0.10) : Math.sin(state.time * 2.1 + this.idx) * 0.012;
        const gallopPitch = this.speed > 0.35 ? Math.cos(p) * (0.055 + spdRatio * 0.075) : 0;
        const bankRoll = THREE.MathUtils.clamp(-this.turnRate * 0.11 * Math.min(1, spdRatio * 1.1), -0.26, 0.26);

        this.rig.position.y = bob;
        this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, slopePitch + gallopPitch, Math.min(1, dt * 10));
        this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, bankRoll, Math.min(1, dt * 9));

        // Articulated 4-beat leg swing + tail sway + couched lance on Charge!
        const amp = this.speed > 0.35 ? (0.28 + spdRatio * 0.42) : 0;
        const ap = this.animParts;
        if (ap.legFL) ap.legFL.rotation.x = -Math.sin(p) * amp;
        if (ap.legFR) ap.legFR.rotation.x = -Math.sin(p + 0.72) * amp;
        if (ap.legHL) ap.legHL.rotation.x = -Math.sin(p + Math.PI * 0.92) * amp;
        if (ap.legHR) ap.legHR.rotation.x = -Math.sin(p + Math.PI * 0.92 + 0.72) * amp;
        if (ap.tail) {
            ap.tail.rotation.x = -0.06 - spdRatio * 0.28 + Math.sin(p * 1.5) * (0.06 + spdRatio * 0.08);
            ap.tail.rotation.z = Math.sin(state.time * 2.8 + this.idx) * 0.08;
        }
        if (ap.lance) {
            // Couch lance forward (+X rotation tilts +Y lance tip toward +Z) during Charge!
            const wantLance = this.chargeActive ? 1.18 : (this.speed > 4 ? 0.22 : 0.04);
            ap.lance.rotation.x = THREE.MathUtils.lerp(ap.lance.rotation.x, wantLance, Math.min(1, dt * 7));
        }

        // Turkish state label for hover dossier & troop card
        if (this.inWire) this.stateLabel = 'Dikenli telde takıldı!';
        else if (this.panic) this.stateLabel = 'Panikte geri çekiliyor';
        else if (this.chargeActive) this.stateLabel = 'Süvari hücumunda!';
        else if (this.fallingBack) this.stateLabel = 'Geri çekiliyor';
        else if (this.harassMode) this.stateLabel = 'Karabina ile taciz';
        else if (this.speed > 4.5) this.stateLabel = 'Dörtnala ilerliyor';
        else if (this.speed > 0.4) this.stateLabel = 'Tırıs gidiyor';
        else if (state.time - this.firedAt < 3) this.stateLabel = 'Karabina ateşi';
        else this.stateLabel = 'Emir bekliyor';
    }

    updateBars() {
        const at = this.root.position;
        if (this.selected) {
            const pulse = 1.65 + Math.sin(state.time * 6) * 0.09;
            ringField.add(at.x, at.y + 0.11, at.z, pulse, 1, pulse, CAVALRY_COLOR.hex);
        }
        const hurt = this.hp < this.maxHp;
        const shaken = this.morale < MORALE_SHAKEN || !!this.panic;
        if (this.selected || state.hoveredUnit === this || hurt) {
            drawBar(at, 2.72, 1.15, this.hp / this.maxHp, this.hp / this.maxHp > 0.4 ? 0xf472b6 : 0xfbbf24);
        }
        if (this.selected || state.hoveredUnit === this || shaken) {
            drawBar(at, 2.58, 0.85, this.morale / 100, this.panic ? 0xef4444 : shaken ? 0xf59e0b : 0x60a5fa);
        }
    }

    dispose() {
        scene.remove(this.root);
        // Only dispose fallback per-instance geometries; shared GLB geometries live for the app lifetime
        if (!this.usingGLB) {
            this.modelContainer.traverse((o) => {
                if (o.isMesh) {
                    if (o.geometry) o.geometry.dispose();
                    if (o.material && o.material.dispose) o.material.dispose();
                }
            });
        }
    }
}
