import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HALF_MAP, MAP_SIZE, SQUADS, state } from '../core/state.js';

export const GONE = new THREE.Matrix4().makeScale(0, 0, 0);
export const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
const container = document.getElementById('canvas-container');

export function getRoadCenterX(z) {
    return Math.sin(z * 0.045) * 7.5 + Math.cos(z * 0.025) * 2.5 - 1.5;
}

export const CRATERS = [
    { x: -12, z: -2,  r: 4.2, d: 1.05, burning: false },
    { x: 13,  z: 2,   r: 4.8, d: 1.2,  burning: true  },
    { x: -20, z: 8,   r: 3.8, d: 0.9,  burning: false },
    { x: 20,  z: -12, r: 4.5, d: 1.1,  burning: false },
    { x: -6,  z: -15, r: 4.0, d: 0.95, burning: true  },
    { x: 8,   z: 14,  r: 3.2, d: 0.7,  burning: false }
];
// Smaller holes from months of shelling: somewhere to throw yourself down between the lines
export const SHELL_HOLES = [
    { x: -9, z: 9, r: 1.9, d: 0.5 }, { x: 16, z: 11, r: 2.2, d: 0.55 }, { x: -14, z: -11, r: 2.1, d: 0.5 }, { x: 11, z: -7.5, r: 2.3, d: 0.55 }, { x: 4.5, z: 3.5, r: 1.8, d: 0.45 },
    { x: -18, z: 0.5, r: 1.7, d: 0.4 }, { x: 24, z: -2, r: 2.2, d: 0.5 }, { x: -27, z: -6, r: 2.4, d: 0.55 }, { x: 14, z: -15.5, r: 1.9, d: 0.45 }, { x: -26, z: 14, r: 2.0, d: 0.45 }, { x: 31, z: 7, r: 2.1, d: 0.5 }
];

// The garrison's digging: two fire trenches, and a mound with a flat top for the machine gun
export const GUN_NEST = { x: 8.2, z: -18.2, r: 1.95, h: 1.05 }, BARRICADE = { x: -5.4, z: -20.1, rot: 0.1 };
export const FIRE_TRENCHES = [{ x: 1.5, z: -18.9, half: 3.0 }, { x: -12.4, z: -20.4, half: 2.9 }];

export const DUG = []; // trenches the player had dug: { x, z, half, deep } with deep from 0 to 1 while they are at it

export const PUDDLES = [
    { x: -1.0, z: 10.0, rx: 2.5, rz: 1.7 },
    { x: 3.5,  z: -5.0, rx: 2.9, rz: 1.8 },
    { x: -5.0, z: 24.0, rx: 2.6, rz: 1.6 }
];

export function getTerrainHeight(x, z) {
    let h = groundWithoutWorks(x, z);
    const d = Math.hypot(x - GUN_NEST.x, z - GUN_NEST.z);
    if (d < GUN_NEST.r + 2.3) { const t = Math.min(1, Math.max(0, (GUN_NEST.r + 2.3 - d) / 1.9)); h += GUN_NEST.h * t * t * (3 - 2 * t); }
    for (const t of FIRE_TRENCHES) { const a = Math.abs(z - t.z), b = Math.abs(x - t.x) - t.half; if (a < 1.1 && b < 0.5) h -= 0.5 * Math.min(1, (1.1 - a) / 0.35) * Math.min(1, (0.5 - b) / 0.5); }
    for (const t of DUG) { const a = Math.abs(z - t.z), b = Math.abs(x - t.x) - t.half; if (a < 1.1 && b < 0.5) h -= 0.5 * t.deep * Math.min(1, (1.1 - a) / 0.35) * Math.min(1, (0.5 - b) / 0.5); }
    return h;
}
export function groundWithoutWorks(x, z) {
    let h = Math.sin(x * 0.055) * Math.cos(z * 0.055) * 0.5
          + Math.sin(x * 0.11 + z * 0.09) * 0.2;

    const distFarm = Math.hypot(x - 0, z + 28);
    if (distFarm < 14) h *= (1 - Math.max(0, 1 - distFarm / 14) * 0.85);

    const roadDist = Math.abs(x - getRoadCenterX(z));
    if (roadDist < 5.2) {
        const blend = Math.max(0, 1 - roadDist / 5.2);
        h *= (1 - blend * 0.8);
        if (roadDist > 0.85 && roadDist < 2.2) h -= 0.12 * blend;
    }

    for (let i = 0; i < CRATERS.length + SHELL_HOLES.length; i++) {
        const c = i < CRATERS.length ? CRATERS[i] : SHELL_HOLES[i - CRATERS.length];
        const d = Math.hypot(x - c.x, z - c.z);
        if (d < c.r * 1.45) {
            const t = d / c.r;
            if (t < 1.0) h -= c.d * (1 - t * t);
            else h += c.d * 0.22 * Math.sin(((t - 1.0) / 0.45) * Math.PI);
        }
    }
    return h;
}

// =========================================================================
// 4. THREE.JS SCENE, CAMERA & TWILIGHT LIGHTING
// =========================================================================
export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c1421);
export const fogObj = new THREE.FogExp2(0x101a2a, 0.0076);
scene.fog = fogObj;

export const coarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
export const renderer = new THREE.WebGLRenderer({ antialias: !coarsePointer && window.devicePixelRatio < 1.5, powerPreference: 'high-performance', stencil: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, coarsePointer ? 1.25 : 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
export let fxLightScale = 1;
container.appendChild(renderer.domElement);

export const camera = new THREE.PerspectiveCamera(28, window.innerWidth / window.innerHeight, 1, 360);
export function updateCamera() {
    const dist = 76 * state.camZoom;
    const horiz = dist * 0.84;
    camera.position.set(
        state.camTarget.x + Math.sin(state.camYaw) * horiz,
        state.camTarget.y + dist * 0.72,
        state.camTarget.z + Math.cos(state.camYaw) * horiz
    );
    camera.lookAt(state.camTarget);
}
updateCamera();

export const hemiLight = new THREE.HemisphereLight(0x6283b0, 0x1e2736, 1.0); scene.add(hemiLight);

export const moonLight = new THREE.DirectionalLight(0xbcd5f5, 2.35);
moonLight.position.set(38, 58, 26);
moonLight.castShadow = true;
moonLight.shadow.mapSize.width = 1024;
moonLight.shadow.mapSize.height = 1024;
moonLight.shadow.camera.near = 10;
moonLight.shadow.camera.far = 170;
export const sd = 60;
moonLight.shadow.camera.left = -sd; moonLight.shadow.camera.right = sd;
moonLight.shadow.camera.top = sd; moonLight.shadow.camera.bottom = -sd;
moonLight.shadow.bias = -0.0005;
scene.add(moonLight);

export const artilleryLight = new THREE.DirectionalLight(0xffb86c, 0);
artilleryLight.position.set(-12, 22, -80);
scene.add(artilleryLight);

// Image based light: RoomEnvironment dimmed to night level, so metal has something to reflect and the snow stays dark.
// The Albatros raises its own share with envMapIntensity (ALBATROS_ENV).
export const NIGHT_ENV_LEVEL = 0.02;
export const environmentTarget = (() => {
    const room = new RoomEnvironment(renderer), pmrem = new THREE.PMREMGenerator(renderer);
    room.traverse((o) => {
        if (o.isLight) o.intensity *= NIGHT_ENV_LEVEL;
        else if (o.isMesh && o.material.isMeshBasicMaterial) o.material.color.multiplyScalar(NIGHT_ENV_LEVEL);
    });
    const target = pmrem.fromScene(room, 0.04);
    room.dispose(); pmrem.dispose();
    return target;
})();
scene.environment = environmentTarget.texture;

// =========================================================================
// 4B. SHARED LOOK: NOISE, SNOW ON TOP OF THINGS, SOFT PARTICLES, FLASH LIGHTS
// =========================================================================
export const NOISE_TABLE = Float32Array.from({ length: 4096 }, () => Math.random());
export function noise2(x, y) { // smooth value noise, 0..1
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => NOISE_TABLE[((i * 73) ^ (j * 1931)) & 4095];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
export const fbm = (x, y) => noise2(x, y) * 0.55 + noise2(x * 2.1 + 9.7, y * 2.1 + 3.1) * 0.29 + noise2(x * 4.3 + 1.3, y * 4.3 + 7.9) * 0.16;
export const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// Fine grain for snow and ground: a tiling texture (12 x 12 world units), because working it out per pixel costs too much on a laptop
export const grainMap = { value: (() => {
    const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
    const ctx = c.getContext('2d'), img = ctx.createImageData(n, n);
    const tile = (x, y, cells) => { const w = (v) => ((v % cells) + cells) % cells, xi = Math.floor(x), yi = Math.floor(y), fx = smooth(0, 1, x - xi), fy = smooth(0, 1, y - yi), at = (a, b) => NOISE_TABLE[(w(a) * 131 + w(b) * 977 + cells) & 4095]; return (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy; };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = tile(x / n * 36, y / n * 36, 36) * 0.6 + tile(x / n * 108, y / n * 108, 108) * 0.4, k = (y * n + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = v * 255; img.data[k + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
})() };
// Lays snow on whatever faces up. moving: the pattern sticks to the object instead of to the ground under it. sway: bends with the wind (trees). heavy: also covers slopes (roofs).
export function withSnow(material, amount = 1, { moving = false, sway = false, heavy = false } = {}) {
    const amountUniform = material.userData.snowAmount = { value: amount };
    material.onBeforeCompile = (shader) => {
        shader.uniforms.snowAmount = amountUniform; shader.uniforms.snowLine = { value: heavy ? 0.22 : 0 }; shader.uniforms.windTime = windTime; shader.uniforms.grainMap = grainMap;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSnowNormal; varying vec3 vSnowPos; uniform float windTime;')
            .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvSnowNormal = inverseTransformDirection(transformedNormal, viewMatrix);')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vec4 snowAt = vec4(transformed, 1.0);
                #ifdef USE_INSTANCING
                    snowAt = instanceMatrix * snowAt;
                    ${sway ? 'float bend = sin(windTime * 1.6 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z) * 0.02 + sin(windTime * 0.7 + instanceMatrix[3].x) * 0.015; transformed.x += bend * transformed.y;' : ''}
                #endif
                vSnowPos = ${moving ? 'position' : '(modelMatrix * snowAt).xyz'};`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vSnowNormal; varying vec3 vSnowPos; uniform float snowAmount; uniform float snowLine; uniform sampler2D grainMap;`)
            .replace('#include <color_fragment>', `#include <color_fragment>
                float snowGrain = texture2D(grainMap, vSnowPos.xz / 12.0).r;
                float snowCover = smoothstep(0.50, 0.82, normalize(vSnowNormal).y + snowLine + (snowGrain - 0.5) * 0.55) * snowAmount;
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.66, 0.80) * (0.82 + 0.3 * snowGrain), snowCover);`);
    };
    material.customProgramCacheKey = () => `snow-${moving}-${sway}`;
    return material;
}
export const windTime = { value: 0 };

// Soft round particles, all drawn in one call per field: smoke and dust in one, fire, sparks and glows in the other.
export const puffTexture = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d'), img = ctx.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const d = Math.hypot(x - 63.5, y - 63.5) / 63.5, v = smooth(1, 0.15, d) * (0.62 + 0.55 * fbm(x / 22, y / 22)), i = (y * 128 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.min(255, v * 255);
    }
    ctx.putImageData(img, 0, 0);
    return new THREE.CanvasTexture(c);
})();
export const glowTexture = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d'), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
})();
export class PuffField {
    constructor(max, texture, additive) {
        this.max = max; this.items = [];
        const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
        g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
        const attr = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
        this.place = attr('place', 4); this.tint = attr('tint', 4); this.turn = attr('turn', 1); this.geometry = g;
        const material = new THREE.ShaderMaterial({
            uniforms: { map: { value: texture }, fogDensity: { value: 0.0076 }, fogTint: { value: new THREE.Color(0x101a2a) }, boost: { value: 1 } },
            vertexShader: `attribute vec4 place; attribute vec4 tint; attribute float turn; varying vec2 vUv; varying vec4 vTint; varying float vDepth;
                void main() { vUv = uv; vTint = tint; vec4 p = viewMatrix * vec4(place.xyz, 1.0); float c = cos(turn), s = sin(turn);
                p.xy += mat2(c, s, -s, c) * position.xy * place.w; vDepth = -p.z; gl_Position = projectionMatrix * p; }`,
            fragmentShader: `uniform sampler2D map; uniform float fogDensity; uniform vec3 fogTint; uniform float boost; varying vec2 vUv; varying vec4 vTint; varying float vDepth;
                void main() { float a = texture2D(map, vUv).a * vTint.a; if (a < 0.004) discard; float f = exp(-fogDensity * fogDensity * vDepth * vDepth);
                gl_FragColor = vec4(${additive ? 'vTint.rgb * f * boost' : 'mix(fogTint, vTint.rgb, f)'}, a);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
                }`,
            transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
        });
        this.material = material; this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 6 : 5; scene.add(this.mesh);
    }
    // size and grow in world units (per life), alpha at its strongest, color as a THREE.Color (kept, not copied)
    add(x, y, z, o) {
        if (this.items.length >= this.max) this.items.shift();
        const p = { x, y, z, vx: 0, vy: 0, vz: 0, size: 1, grow: 0, life: 1, age: 0, alpha: 1, fadeIn: 0.08, gravity: 0, drag: 0, turn: Math.random() * 6.28, spin: 0, color: null, flicker: 0, ground: false, ...o };
        this.items.push(p); return p;
    }
    update(dt) {
        const { place, tint, turn } = this; let n = 0;
        for (let i = 0; i < this.items.length; i++) {
            const p = this.items[i]; p.age += dt;
            if (p.age >= p.life) continue;
            p.vy += p.gravity * dt; const k = 1 - Math.min(1, p.drag * dt); p.vx *= k; p.vz *= k; if (p.drag) p.vy *= k;
            p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.turn += p.spin * dt;
            if (p.ground && p.y < 2.4 && p.y < getTerrainHeight(p.x, p.z)) continue;
            const t = p.life === Infinity ? 0.5 : p.age / p.life, a = p.life === Infinity ? 1 : Math.min(1, t / p.fadeIn) * (1 - t) * (p.life > 0.3 ? 1.25 : 1);
            place.setXYZW(n, p.x, p.y, p.z, p.size + p.grow * t);
            tint.setXYZW(n, p.color.r, p.color.g, p.color.b, Math.min(1, a) * p.alpha * (p.flicker ? 1 + Math.sin(state.time * 9 + p.turn * 7) * p.flicker : 1));
            turn.setX(n, p.turn); this.items[n++] = p;
        }
        this.items.length = n; this.geometry.instanceCount = n;
        place.needsUpdate = tint.needsUpdate = turn.needsUpdate = true;
    }
}
export const smoke = new PuffField(520, puffTexture, false), glow = new PuffField(360, glowTexture, true);

// Lights that come and go are borrowed from this pool. Adding a light to the scene makes every material compile again, which used to stall the game at each blast.
export const flashPool = Array.from({ length: 2 }, () => { const l = new THREE.PointLight(0xffffff, 0, 30, 1.4); scene.add(l); return { light: l, peak: 0, life: 1, age: 1 }; });
export function flashLight(pos, color, intensity, distance, life) {
    const slot = flashPool.reduce((a, b) => (a.light.intensity <= b.light.intensity ? a : b));
    slot.light.position.copy(pos); slot.light.color.setHex(color); slot.light.distance = distance; slot.peak = intensity * fxLightScale; slot.life = life; slot.age = 0; slot.light.intensity = slot.peak;
}
export function updateFlashLights(dt) { for (const s of flashPool) { s.age += dt; s.light.intensity = Math.max(0, 1 - s.age / s.life) * s.peak; } }

// Flat marks on the ground (footprints, tracks, scorches) in one call per kind; the oldest is reused when they run out
export class GroundMarks {
    constructor(max, geometry, material) {
        this.max = max; this.next = 0; this.dummy = new THREE.Object3D();
        this.mesh = new THREE.InstancedMesh(geometry, material, max); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; scene.add(this.mesh);
    }
    add(x, z, yaw, sx = 1, sz = 1, lift = 0.04) {
        const d = this.dummy, e = 0.35;
        d.position.set(x, getTerrainHeight(x, z) + lift, z); d.scale.set(sx, 1, sz);
        d.up.set(getTerrainHeight(x - e, z) - getTerrainHeight(x + e, z), 2 * e, getTerrainHeight(x, z - e) - getTerrainHeight(x, z + e)).normalize();
        d.quaternion.setFromUnitVectors(UP, d.up).multiply(yawTurn.setFromAxisAngle(UP, yaw)); d.updateMatrix();
        this.mesh.setMatrixAt(this.next, d.matrix); this.next = (this.next + 1) % this.max;
        this.mesh.count = Math.min(this.max, this.mesh.count + 1); this.mesh.instanceMatrix.needsUpdate = true;
    }
    clear() { this.next = 0; this.mesh.count = 0; }
}
export const UP = new THREE.Vector3(0, 1, 0), yawTurn = new THREE.Quaternion();

// =========================================================================
// 5. PROCEDURAL TEXTURES (TERRAIN, BRICK, ARMOR, TREADS, RANK BADGES)
// =========================================================================
// Ground painted pixel by pixel from the same road, crater and trench shapes the height uses: snow with wind ripples, churned mud, ejecta, ice
export function createTerrainMaps() {
    const size = 1024, px = MAP_SIZE / size;
    const canvases = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = c.height = size; return c; });
    const ctxs = canvases.map((c) => c.getContext('2d')), [cd, bd, rd] = ctxs.map((x) => x.createImageData(size, size));
    const holes = [...CRATERS, ...SHELL_HOLES];
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const x = -HALF_MAP + (i + 0.5) * px, z = -HALF_MAP + (j + 0.5) * px;
        const broad = fbm(x * 0.06, z * 0.06), mid = fbm(x * 0.28 + 40, z * 0.28), fine = noise2(x * 2.7, z * 2.7) * 0.6 + noise2(x * 6.1, z * 6.1) * 0.4;
        const ripple = Math.sin((x * 0.75 + z * 1.15) * 1.7 + mid * 7) * 0.5 + 0.5;
        let shade = 0.70 + (broad - 0.5) * 0.42 + (mid - 0.5) * 0.22 + (fine - 0.5) * 0.10 + ripple * 0.05;
        let r = 178 * shade + 18, g = 194 * shade + 18, b = 216 * shade + 18, h = 120 + mid * 60 + ripple * 22 + fine * 26, rough = 0.88;
        const mix = (t, R, G, B) => { r += (R - r) * t; g += (G - g) * t; b += (B - b) * t; };

        // bare earth where the wind has blown the snow away, and where men have trampled it around the strongpoint and the trench
        const trench = Math.abs(z - (28 + ((Math.floor((x + 60) / 8) % 2 === 0) ? -1.6 : 1.6)));
        const trampled = Math.max(smooth(0.60, 0.74, mid * 0.6 + broad * 0.5) * 0.45, smooth(9, 3, Math.abs(z + 23.2) * 1.6 + Math.max(0, Math.abs(x + 0.5) - 9) * 1.2) * smooth(0.28, 0.62, mid) * 0.85, smooth(2.9, 1.0, trench + (mid - 0.5) * 1.6) * 0.95);
        const dug = Math.max(smooth(GUN_NEST.r + 3, GUN_NEST.r + 0.4, Math.hypot(x - GUN_NEST.x, z - GUN_NEST.z) + (mid - 0.5) * 2.4), ...FIRE_TRENCHES.map((t) => smooth(2.9, 1.2, Math.hypot(z - t.z, Math.max(0, Math.abs(x - t.x) - t.half)) + (mid - 0.5) * 1.8)));
        mix(dug * 0.9, 64 + fine * 30, 54 + fine * 25, 45 + fine * 20); h += dug * (fine - 0.4) * 60;
        mix(trampled, 62 + fine * 26, 54 + fine * 22, 48 + fine * 18); h -= trampled * 46 * fine; rough -= trampled * 0.12;

        // the road: mud with two wet ruts, snow left between them and ragged edges
        const off = x - getRoadCenterX(z), edge = Math.abs(off) + (mid - 0.5) * 2.6 + (fine - 0.5) * 0.6, mud = smooth(3.7, 2.3, edge);
        if (mud > 0) {
            const rut = Math.max(smooth(0.62, 0.15, Math.abs(Math.abs(off) - 1.4)), smooth(0.4, 0.1, Math.abs(off - 2.3 - mid)) * 0.5), crown = smooth(0.8, 0.2, Math.abs(off)) * smooth(0.42, 0.62, mid);
            mix(mud, 66 + fine * 30, 56 + fine * 25, 47 + fine * 20); mix(crown * 0.7, 134, 146, 164); mix(rut * 0.8, 30, 27, 26);
            h += mud * (-30 + (fine - 0.5) * 70) - rut * 62; rough = rough + (0.74 - rough) * mud - rut * 0.38;
        }
        // shell holes: dark soil inside, earth thrown out in rays, old ones half filled with snow again
        for (const c of holes) {
            const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz); if (d > c.r * 2.5) continue;
            const a = Math.atan2(dz, dx), ray = noise2(Math.cos(a) * 5 + c.x, Math.sin(a) * 5 + c.z), t = d / c.r + (ray - 0.5) * 0.35;
            const soil = smooth(1.02, 0.72, t), thrown = smooth(1.95, 0.95, t + (mid - 0.5) * 0.9) * smooth(0.34, 0.66, noise2(Math.cos(a) * 6 + c.z, Math.sin(a) * 6 + d * 0.9) * 0.45 + mid * 0.25 + fine * 0.30) * (c.burning ? 0.9 : 0.62);
            const drift = c.burning ? 0 : smooth(0.45, 0.75, mid + Math.sin(a + 0.8) * 0.16) * 0.75;
            mix(thrown, 58 + fine * 22, 50 + fine * 18, 44 + fine * 15); h += thrown * (fine - 0.3) * 60;
            mix(soil * (1 - drift), c.burning ? 26 : 50 + fine * 18, c.burning ? 22 : 43 + fine * 15, c.burning ? 20 : 38 + fine * 12);
            if (!c.burning && c.d > 0.8) { const ice = smooth(0.40, 0.30, d / c.r + (mid - 0.5) * 0.3); mix(ice * 0.9, 88, 96, 106); rough -= ice * 0.66; h -= ice * 40; }
            rough -= soil * 0.08; h += soil * (fine - 0.5) * 60;
        }
        for (const p of PUDDLES) {
            const e = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz) + (mid - 0.5) * 0.9; if (e > 1.2) continue;
            const ice = smooth(1.0, 0.78, e), crack = smooth(0.06, 0.0, Math.abs(mid - 0.5)) * 0.5;
            mix(smooth(1.18, 0.95, e) * 0.6, 120, 132, 150); mix(ice, 80 + crack * 90, 90 + crack * 90, 104 + crack * 90); rough += (0.10 - rough) * ice; h += (70 - h) * ice;
        }
        const k = (j * size + i) * 4; h = Math.max(0, Math.min(255, h)); rough = Math.max(0.06, Math.min(1, rough)) * 255;
        cd.data[k] = r; cd.data[k + 1] = g; cd.data[k + 2] = b; bd.data[k] = bd.data[k + 1] = bd.data[k + 2] = h; rd.data[k] = rd.data[k + 1] = rd.data[k + 2] = rough;
        cd.data[k + 3] = bd.data[k + 3] = rd.data[k + 3] = 255;
    }
    [cd, bd, rd].forEach((d, i) => ctxs[i].putImageData(d, 0, 0));
    const maxA = renderer.capabilities.getMaxAnisotropy();
    const [map, bumpMap, roughnessMap] = canvases.map((c) => { const t = new THREE.CanvasTexture(c); t.anisotropy = maxA; return t; });
    map.colorSpace = THREE.SRGBColorSpace;
    return { map, bumpMap, roughnessMap };
}

export const terrainMaps = createTerrainMaps();
export const terrainGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, 176, 176);
terrainGeo.rotateX(-Math.PI / 2);
export const tPos = terrainGeo.attributes.position;
for (let i = 0; i < tPos.count; i++) tPos.setY(i, getTerrainHeight(tPos.getX(i), tPos.getZ(i)));
terrainGeo.computeVertexNormals();
export const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainMaps.map, bumpMap: terrainMaps.bumpMap, bumpScale: 1.5,
    roughnessMap: terrainMaps.roughnessMap, roughness: 1.0, metalness: 0.0
});
terrainMat.onBeforeCompile = (shader) => { // grain too fine for the texture, and the odd glint of moonlight on the snow
    shader.uniforms.grainMap = grainMap;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGround; uniform sampler2D grainMap;
        float groundHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
            float grain = texture2D(grainMap, vGround.xz / 8.0).r; diffuseColor.rgb *= 0.86 + 0.28 * grain;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            float glint = step(0.9975, groundHash(floor(vGround.xz * 16.0))) * step(0.22, diffuseColor.b) * smoothstep(0.55, 1.0, sin(dot(cameraPosition.xz + vGround.xz * 9.0, vec2(1.7, 2.3))));
            totalEmissiveRadiance += vec3(0.35, 0.45, 0.6) * glint;`);
};
export const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
terrainMesh.receiveShadow = true;
scene.add(terrainMesh);
// After digging: the ground around that place is measured again
export const groundNormal = new THREE.Vector3();
export function refreshGround(x, z, reach = 5) {
    const n = 177, step = MAP_SIZE / 176, col = (v) => THREE.MathUtils.clamp(Math.round((v + HALF_MAP) / step), 0, n - 1), nor = terrainGeo.attributes.normal, e = step;
    for (let j = col(z - reach); j <= col(z + reach); j++) for (let i = col(x - reach); i <= col(x + reach); i++) {
        const k = j * n + i, px = tPos.getX(k), pz = tPos.getZ(k); tPos.setY(k, getTerrainHeight(px, pz));
        groundNormal.set(getTerrainHeight(px - e, pz) - getTerrainHeight(px + e, pz), 2 * e, getTerrainHeight(px, pz - e) - getTerrainHeight(px, pz + e)).normalize(); nor.setXYZ(k, groundNormal.x, groundNormal.y, groundNormal.z);
    }
    tPos.needsUpdate = nor.needsUpdate = true;
}
// Snowfields past the edge of the map with the same hills, so a wide view does not end in a black step
export const farGeo = new THREE.PlaneGeometry(420, 420, 84, 84).rotateX(-Math.PI / 2), fPos = farGeo.attributes.position;
for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i), z = fPos.getZ(i), inside = Math.max(Math.abs(x), Math.abs(z)) < HALF_MAP - 1;
    fPos.setY(i, inside ? -3 : Math.sin(x * 0.055) * Math.cos(z * 0.055) * 0.5 + Math.sin(x * 0.11 + z * 0.09) * 0.2 - 0.06);
}
farGeo.computeVertexNormals();
farGeo.setIndex(Array.from(farGeo.index.array).filter((_, k, a) => { const t = k - k % 3; return [0, 1, 2].some((n) => fPos.getY(a[t + n]) > -2.9); })); // no triangles hidden under the map
export const farField = new THREE.Mesh(farGeo, withSnow(new THREE.MeshStandardMaterial({ color: 0x8997ae, roughness: 0.92 }), 0.45));
scene.add(farField);

export function createBrickTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#4a3832'; ctx.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 16; r++) {
        const off = (r % 2) * 16;
        for (let col = -1; col <= 8; col++) {
            const s = 92 + Math.floor(Math.random() * 36);
            ctx.fillStyle = `rgb(${s + 22},${Math.floor(s * 0.52)},${Math.floor(s * 0.44)})`;
            ctx.fillRect(col * 32 + off + 1.5, r * 16 + 1.5, 29, 13);
        }
    }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

export function createArmorTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#4b533e'; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 500; i++) {
        ctx.fillStyle = Math.random() > 0.5 ? 'rgba(32,30,24,0.14)' : 'rgba(95,102,82,0.12)';
        ctx.fillRect(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 14, 2 + Math.random() * 10);
    }
    ctx.strokeStyle = 'rgba(22,25,18,0.7)'; ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, 120, 120); ctx.strokeRect(132, 4, 120, 120);
    ctx.strokeRect(4, 132, 120, 120); ctx.strokeRect(132, 132, 120, 120);
    ctx.fillStyle = 'rgba(135,142,116,0.65)';
    for (let p = 12; p < 250; p += 16) for (const y of [10, 118, 138, 246]) { ctx.beginPath(); ctx.arc(p, y, 2.2, 0, Math.PI * 2); ctx.fill(); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

export function createTreadTexture() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 256;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#1d1c1a'; ctx.fillRect(0, 0, 128, 256);
    for (let y = 0; y < 256; y += 16) {
        ctx.fillStyle = '#383430'; ctx.fillRect(6, y + 2, 116, 9);
        ctx.fillStyle = '#524b44'; ctx.fillRect(10, y + 4, 108, 3);
    }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1, 4); tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

// Badge over the head of a squad leader: the number of the squad, with his chevrons below
export function createLeaderBadgeTexture(squad, rankLevel) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(9, 14, 24, 0.9)'; ctx.strokeStyle = squad.css; ctx.lineWidth = 7; ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(14, 12); ctx.lineTo(114, 12); ctx.lineTo(114, 108); ctx.lineTo(64, 150); ctx.lineTo(14, 108); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = squad.css; ctx.font = 'bold 70px "JetBrains Mono", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(squad.no), 64, 52);
    ctx.lineWidth = 7; for (let i = 0; i <= rankLevel; i++) { const y = 88 + i * 13; ctx.beginPath(); ctx.moveTo(40, y + 11); ctx.lineTo(64, y); ctx.lineTo(88, y + 11); ctx.stroke(); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
export const leaderBadgeMats = SQUADS.map((s) => [null, 1, 2].map((rank) => rank && new THREE.SpriteMaterial({ map: createLeaderBadgeTexture(s, rank), transparent: true, depthTest: false })));

// Badge over a shaken soldier: one drawing per reaction
export function createMoraleBadgeTexture(kind) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
    const [back, line] = { shaken: ['rgba(120,75,10,0.92)', '#fcd34d'], freeze: ['rgba(12,60,100,0.94)', '#bae6fd'], cower: ['rgba(51,65,85,0.95)', '#e2e8f0'], flee: ['rgba(127,29,29,0.95)', '#fecaca'], blaze: ['rgba(154,52,18,0.95)', '#fed7aa'] }[kind];
    ctx.fillStyle = back; ctx.strokeStyle = line; ctx.lineWidth = 6; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.arc(64, 64, 50, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 9; ctx.beginPath();
    if (kind === 'shaken') { ctx.moveTo(64, 34); ctx.lineTo(64, 70); ctx.moveTo(64, 90); ctx.lineTo(64, 91); }
    else if (kind === 'freeze') for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3 + Math.PI / 6, x = Math.cos(a) * 32, y = Math.sin(a) * 32; ctx.moveTo(64 - x, 64 - y); ctx.lineTo(64 + x, 64 + y); }
    else if (kind === 'cower') { ctx.moveTo(38, 42); ctx.lineTo(64, 62); ctx.lineTo(90, 42); ctx.moveTo(34, 84); ctx.lineTo(94, 84); } // head below the parapet
    else if (kind === 'flee') for (const x of [36, 62]) { ctx.moveTo(x, 42); ctx.lineTo(x + 22, 64); ctx.lineTo(x, 86); }
    else for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.moveTo(64 + Math.cos(a) * 12, 64 + Math.sin(a) * 12); ctx.lineTo(64 + Math.cos(a) * 33, 64 + Math.sin(a) * 33); }
    ctx.stroke();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
export const moraleBadgeMats = Object.fromEntries(['shaken', 'freeze', 'cower', 'flee', 'blaze'].map((k) => [k, new THREE.SpriteMaterial({ map: createMoraleBadgeTexture(k), transparent: true, depthTest: false })]));

// =========================================================================
// 5B. ALBATROS D.I: LIVERY, DECALS, PIVOTS, CLEANUP
// =========================================================================
export const ALBATROS_SPAN = 5.4;   // wingspan in world units
export const ALBATROS_ENV = 11;     // share of the night environment light the plane takes, so the red nose and gunmetal do not go black
export const ALBATROS_NODES = ['Fuselage', 'Vertical_Fin', 'Prop_Spinner', 'Prop_Blade_0', 'Prop_Blade_1',
    'Wheel_Tire_L', 'Wheel_Tire_R', 'Wheel_Hub_L', 'Wheel_Hub_R'];

// Keyed by material name in the GLB. mix: 0 keeps the embedded look, 1 is the full palette colour.
// Wood_Trim is the same wood on the propeller and struts, so a painted fuselage does not paint them too.
export const ALBATROS_PALETTES = {
    EMBEDDED: {},
    WOOD_RED: {
        Wood_Doped: { color: 0xb8752f, mix: 0.45, roughness: 0.38, metalness: 0 },
        Wing_Camo: { color: 0xa81e16, mix: 0.8, roughness: 0.6, metalness: 0 },
        Metal_Cowling: { color: 0xb02018, mix: 0.8, roughness: 0.34, metalness: 0.45 },
        Wheel_Cover: { color: 0xa81e16, mix: 0.8, roughness: 0.6, metalness: 0 }
    },
    YELLOW_ACE: {
        Wood_Doped: { color: 0xe3a416, mix: 0.9, roughness: 0.45, metalness: 0 },
        Wing_Camo: { color: 0xe3a416, mix: 0.9, roughness: 0.62, metalness: 0 },
        Metal_Cowling: { color: 0x26262b, mix: 0.8, roughness: 0.36, metalness: 0.6 },
        Wheel_Cover: { color: 0xe3a416, mix: 0.9, roughness: 0.62, metalness: 0 }
    }
};

// Blends colour, roughness and metalness towards a palette. Maps are never removed: their light and dark detail stays under the new colour.
export function applyPalette(root, mode = 'EMBEDDED') {
    const palette = ALBATROS_PALETTES[mode];
    if (!palette) { console.warn(`[Albatros] unknown palette "${mode}", use ${Object.keys(ALBATROS_PALETTES).join(' | ')}`); return false; }
    const materials = new Set();
    root.traverse((c) => { if (c.isMesh) [].concat(c.material).forEach((m) => m.isMeshStandardMaterial && materials.add(m)); });
    for (const m of materials) {
        const to = palette[m.name];
        if (!m.userData.livery) {
            if (!to) continue;
            const base = m.userData.livery = { roughness: m.roughness, metalness: m.metalness, tint: { value: new THREE.Color() }, mix: { value: 0 } };
            m.onBeforeCompile = (shader) => {
                shader.uniforms.uTint = base.tint; shader.uniforms.uTintMix = base.mix;
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nuniform vec3 uTint; uniform float uTintMix;')
                    .replace('#include <map_fragment>', `#include <map_fragment>
                        float tintDetail = 1.0;
                        #ifdef USE_MAP
                            const vec3 TINT_LUMA = vec3(0.2126, 0.7152, 0.0722);
                            tintDetail = clamp(dot(sampledDiffuseColor.rgb, TINT_LUMA) / max(dot(texture2D(map, vMapUv, 16.0).rgb, TINT_LUMA), 0.001), 0.03, 1.5);
                        #endif
                        diffuseColor.rgb = mix(diffuseColor.rgb, uTint * tintDetail, uTintMix);`);
            };
            m.needsUpdate = true;
        }
        const base = m.userData.livery, mix = to ? to.mix : 0;
        base.mix.value = mix;
        if (to) base.tint.value.setHex(to.color);
        m.roughness = to ? THREE.MathUtils.lerp(base.roughness, to.roughness, mix) : base.roughness;
        m.metalness = to ? THREE.MathUtils.lerp(base.metalness, to.metalness, mix) : base.metalness;
    }
    return true;
}

// Stands an object on the ground: its lowest point goes to y in its parent's space.
export function alignToGround(object, y = 0) {
    object.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return object;
    const low = new THREE.Vector3(0, box.min.y, 0);
    object.position.y += y - (object.parent ? object.parent.worldToLocal(low) : low).y;
    return object;
}

export function createDecalTexture(width, height, draw) {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    draw(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    return texture;
}

// Cross and band on the fuselage, serial on the fin. Decals are projected onto the mesh, so the mesh needs no UVs;
// if the projection finds no surface, a flat plate is put beside the part instead. A missing part is skipped.
export function createAlbatrosDecals(nodes, { cross = true, stripe = true, tailCode = 'D.7343' } = {}) {
    const group = new THREE.Group(); group.name = 'Decals';
    const stamp = (node, texture, place) => {
        if (!node) return;
        const box = new THREE.Box3().setFromObject(node), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
        if (!node.geometry.attributes.normal) node.geometry.computeVertexNormals();
        const geos = place(box, size, mid).map(({ position, turn, extent }) => {
            const facing = new THREE.Euler(0, turn, 0);
            let geo = null;
            try { geo = new DecalGeometry(node, position, facing, extent); } catch (err) { /* fall through to the plate */ }
            if (geo && geo.attributes.position.count) return geo;
            return new THREE.PlaneGeometry(extent.x, extent.y).toNonIndexed().rotateY(turn).translate(position.x, position.y, position.z + Math.cos(turn) * 0.02);
        });
        const mesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({
            name: 'Decal', map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, roughness: 0.7
        }));
        geos.forEach((g) => g.dispose());
        mesh.name = `Decal_${node.name}`; group.add(mesh);
    };
    // Both sides of a part, each reading the right way round
    const sides = (x, y, half, w, h) => [0, Math.PI].map((turn) => ({
        position: new THREE.Vector3(x, y, Math.cos(turn) * half), turn, extent: new THREE.Vector3(w, h, half * 1.9)
    }));
    if (stripe) stamp(nodes.Fuselage, createDecalTexture(64, 64, (c, w, h) => { c.fillStyle = '#e9e4d6'; c.fillRect(0, 0, w, h); c.fillStyle = '#17171a'; c.fillRect(w * 0.3, 0, w * 0.4, h); }),
        (box, size, mid) => [{ position: mid.clone().setX(box.min.x + size.x * 0.2), turn: 0, extent: new THREE.Vector3(0.3, size.y * 2, size.z * 2) }]);
    if (cross) stamp(nodes.Fuselage, createDecalTexture(256, 256, (c, w) => {
        const arm = (fill, tip, root, reach) => {
            c.fillStyle = fill; c.beginPath();
            for (let i = 0; i < 4; i++) {
                c.save(); c.translate(w / 2, w / 2); c.rotate(i * Math.PI / 2);
                c.moveTo(-root, 0); c.quadraticCurveTo(-root, -reach * 0.55, -tip, -reach); c.lineTo(tip, -reach); c.quadraticCurveTo(root, -reach * 0.55, root, 0);
                c.restore();
            }
            c.fill();
        };
        arm('#e9e4d6', 78, 30, 124); arm('#121214', 62, 18, 110);
    }), (box, size, mid) => sides(box.min.x + size.x * 0.345, mid.y, size.z / 2, size.y * 0.58, size.y * 0.58));
    if (tailCode) stamp(nodes.Vertical_Fin, createDecalTexture(512, 128, (c, w, h) => {
        c.font = `bold ${h * 0.86}px "Arial Narrow", Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.lineWidth = 12; c.strokeStyle = '#121214'; c.fillStyle = '#e9e4d6'; c.strokeText(tailCode, w / 2, h / 2, w * 0.96); c.fillText(tailCode, w / 2, h / 2, w * 0.96);
    }), (box, size, mid) => sides(mid.x + size.x * 0.01, mid.y - size.y * 0.1, size.z / 2, size.x * 0.84, size.x * 0.21));
    return group;
}

// Turns the loaded GLB scene into a light, animated plane. Static parts are merged per material, moving parts get pivots.
// preserveEmbedded: false starts in WOOD_RED instead of the GLB's own look.
export function createAlbatros(source, { preserveEmbedded = true, decals = false, environmentTarget = null } = {}) {
    source.updateMatrixWorld(true);
    const nodes = {}, notes = [];
    source.traverse((c) => { if (c.isMesh) nodes[c.name] = c; });
    const wires = Object.keys(nodes).filter((n) => n.startsWith('Wire_X'));

    // Materials: the GLB's own, plus a second copy of the wood for the propeller and struts
    const materials = new Map();
    const materialFor = (node) => {
        const trim = node.material.name === 'Wood_Doped' && node.name !== 'Fuselage', key = node.material.uuid + trim;
        if (!materials.has(key)) {
            const m = trim ? node.material.clone() : node.material;
            if (trim) m.name = 'Wood_Trim';
            // The colour picture is also wired in as normal map in this export, which turns the shading inside out
            if (m.normalMap && m.map && m.normalMap.source === m.map.source) { m.normalMap = null; if (!trim) notes.push(`${m.name}: colour image used as normal map, ignored`); }
            m.envMapIntensity = ALBATROS_ENV;
            materials.set(key, m);
        }
        return materials.get(key);
    };

    const root = new THREE.Group(); root.name = 'Albatros_D1';
    const pivot = (name, parts) => {
        const found = parts.map((n) => nodes[n]).filter(Boolean), group = new THREE.Group(); group.name = name;
        if (found.length) {
            const box = new THREE.Box3(); found.forEach((n) => box.expandByObject(n)); box.getCenter(group.position);
        }
        root.add(group); return group;
    };
    const propPivot = pivot('Prop_Pivot', ['Prop_Spinner', 'Prop_Blade_0', 'Prop_Blade_1']);
    if (nodes.Prop_Spinner) { const hub = new THREE.Box3().setFromObject(nodes.Prop_Spinner).getCenter(new THREE.Vector3()); propPivot.position.y = hub.y; propPivot.position.z = hub.z; }
    const wheelPivots = ['L', 'R'].map((s) => pivot(`Wheel_Pivot_${s}`, [`Wheel_Tire_${s}`, `Wheel_Hub_${s}`]));
    const wireGroup = new THREE.Group(); wireGroup.name = 'Wires'; root.add(wireGroup);
    const parentOf = (name) => name.startsWith('Prop_') ? propPivot : name.startsWith('Wire_X') ? wireGroup
        : /^Wheel_(Tire|Hub)_L$/.test(name) ? wheelPivots[0] : /^Wheel_(Tire|Hub)_R$/.test(name) ? wheelPivots[1] : root;

    const batches = new Map();
    for (const node of Object.values(nodes)) {
        const parent = parentOf(node.name), material = materialFor(node), names = Object.keys(node.geometry.attributes).sort().join();
        const key = parent.uuid + material.uuid + names + !!node.geometry.index;
        if (!batches.has(key)) batches.set(key, { parent, material, geos: [] });
        batches.get(key).geos.push(node.geometry.clone().applyMatrix4(node.matrixWorld).translate(-parent.position.x, -parent.position.y, -parent.position.z));
    }
    for (const { parent, material, geos } of batches.values()) {
        const mesh = new THREE.Mesh(mergeGeometries(geos), material);
        mesh.name = `${parent.name}_${material.name}`; mesh.castShadow = true; parent.add(mesh);
    }
    if (decals) {
        const marks = createAlbatrosDecals(nodes, decals === true ? {} : decals);
        marks.traverse((c) => { if (c.isMesh) c.material.envMapIntensity = ALBATROS_ENV; });
        root.add(marks);
    }
    const span = new THREE.Box3().setFromObject(source).getSize(new THREE.Vector3()).z;
    const tire = nodes.Wheel_Tire_L || nodes.Wheel_Tire_R, tireRadius = tire ? new THREE.Box3().setFromObject(tire).getSize(new THREE.Vector3()).y / 2 : 0.43;
    Object.values(nodes).forEach((n) => n.geometry.dispose());
    root.scale.setScalar(ALBATROS_SPAN / span);
    alignToGround(root);
    applyPalette(root, preserveEmbedded ? 'EMBEDDED' : 'WOOD_RED');

    const missing = ALBATROS_NODES.filter((n) => !nodes[n]); if (!wires.length) missing.push('Wire_X*');
    console.info(`[Albatros] ${Object.keys(nodes).length} nodes | found: ${ALBATROS_NODES.filter((n) => nodes[n]).join(', ')}, Wire_X* x${wires.length} | missing: ${missing.join(', ') || 'none'}${notes.length ? ' | ' + notes.join('; ') : ''}`);

    let disposed = false;
    return {
        root, applyPalette,
        setWireframesVisible(visible) { wireGroup.visible = visible; },
        // throttle 0..1, full throttle looks like 30 rad/s (the real 1400 rpm would only flicker)
        update(dt, throttle = 1) { if (!disposed) propPivot.rotation.x += 30 * throttle * dt; },
        // For taxiing or landing: groundSpeed in world units per second, positive is forward
        spinWheels(dt, groundSpeed) { for (const w of wheelPivots) w.rotation.z -= groundSpeed * dt / (tireRadius * root.scale.x); },
        // Also frees the scene's environment light when it was handed over in the options
        dispose() {
            if (disposed) return;
            disposed = true;
            const textures = new Set(), mats = new Set();
            root.traverse((c) => { if (c.isMesh) { c.geometry.dispose(); mats.add(c.material); } });
            for (const m of mats) { for (const v of Object.values(m)) if (v && v.isTexture) textures.add(v); m.dispose(); }
            for (const t of textures) { t.dispose(); if (t.source.data && t.source.data.close) t.source.data.close(); }
            if (environmentTarget) { if (scene.environment === environmentTarget.texture) scene.environment = null; environmentTarget.dispose(); }
            root.removeFromParent();
        }
    };
}

// =========================================================================
// 6. ENVIRONMENT: FARMHOUSE, TRENCHES, WATCHTOWER, BALLOON, BIPLANE, SNOW
// =========================================================================
export const flickerLights = [], chimneySources = [];
// Places to hide. side: only useful to that team (the garrison stands north of its walls), hit: share of aimed shots that still get through.
export const COVER_KIND = {
    bags: { label: 'Kum torbası arkasında', bonus: 15, hit: 0.5 }, wall: { label: 'Duvar arkasında', bonus: 15, hit: 0.45 },
    trench: { label: 'Siperde', bonus: 20, hit: 0.35 }, crater: { label: 'Mermi çukurunda', bonus: 10, hit: 0.65 },
    barricade: { label: 'Barikatın arkasında', bonus: 15, hit: 0.45 }, window: { label: 'Evin penceresinde', bonus: 20, hit: 0.17 }, indoors: { label: 'Evin içinde', bonus: 16, hit: 0.6 }, nest: { label: 'Makineli yuvasında', bonus: 20, hit: 0.07, flank: 0.5 }, gunpit: { label: 'Makineli yerinde', bonus: 20, hit: 0.24 }, mortarPit: { label: 'Havan mevzisinde', bonus: 16, hit: 0.32 }
};
export const coverSpots = [], buildings = []; // buildings: footprints nobody can walk or see through
for (const c of SHELL_HOLES) for (let i = 0; i < 3; i++) coverSpots.push({ x: c.x + Math.cos(i * 2.094 + 0.5) * c.r * 0.45, z: c.z + Math.sin(i * 2.094 + 0.5) * c.r * 0.45, side: 'friendly', kind: COVER_KIND.crater });
for (const c of CRATERS) if (!c.burning) for (let i = 0; i < 5; i++) coverSpots.push({ x: c.x + Math.cos(i * 1.257) * c.r * 0.5, z: c.z + Math.sin(i * 1.257) * c.r * 0.5, kind: COVER_KIND.crater });
export const plain = (color, roughness = 0.95) => new THREE.MeshStandardMaterial({ color, roughness });
export const woodMat = withSnow(plain(0x54412f), 0.85), darkWoodMat = withSnow(plain(0x352a21), 0.7), bareWoodMat = plain(0x3b2e23);
export const sandbagMat = withSnow(plain(0x7d7360), 0.8), stoneMat = withSnow(plain(0x6a7078), 0.95), crateMat = withSnow(plain(0x6b5239), 0.9);
export const brickMat = new THREE.MeshStandardMaterial({ map: createBrickTexture(), roughness: 0.9 });
export const plasterMat = plain(0x8b8478), roofMat = withSnow(plain(0x3a4250, 0.86), 0.95, { heavy: true });
export const windowGlowMat = new THREE.MeshStandardMaterial({ color: 0xffb854, emissive: 0xff8c24, emissiveIntensity: 2.3, roughness: 0.2 });
export const bloomMats = [{ mat: windowGlowMat, low: 2.3, high: 3.4 }];
export const HALO_WARM = new THREE.Color(1.0, 0.46, 0.14), HALO_FIRE = new THREE.Color(1.0, 0.34, 0.07), HALO_LAMP = new THREE.Color(1.0, 0.86, 0.62);
export const halo = (x, y, z, size, color, alpha, flicker = 0.12) => glowStatic.add(x, y, z, { size, color, alpha, flicker, life: Infinity });
export const glowStatic = new PuffField(64, glowTexture, true);
export const fires = []; // places that burn: flames, embers and smoke come from here every frame
export const sandbags = [], planks = [], posts = []; // collected by the builders below, drawn as one instanced mesh each
export const putBag = (x, y, z, yaw, tilt = 0) => sandbags.push([x, y, z, yaw + (Math.random() - 0.5) * 0.16, tilt, 0.92 + Math.random() * 0.16]);

export function createHouse(x, z, rotY, w, d, h, usePlaster = false, lit = true) {
    const g = new THREE.Group();
    g.position.set(x, getTerrainHeight(x, z), z); g.rotation.y = rotY; buildings.push({ x, z, c: Math.cos(rotY), s: Math.sin(rotY), hw: w / 2, hd: d / 2 });
    const add = (geometry, material, px, py, pz, ry = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(px, py, pz); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    const wallMat = usePlaster ? plasterMat : brickMat, roofH = h * 0.62, over = 0.42;
    add(new THREE.BoxGeometry(w, h, d), wallMat, 0, h / 2, 0);

    // Gable roof along x: the two end walls, two slabs, a ridge
    const gable = new THREE.Shape(); gable.moveTo(-d / 2, 0); gable.lineTo(d / 2, 0); gable.lineTo(0, roofH); gable.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gable, { depth: w, bevelEnabled: false }); gableGeo.rotateY(Math.PI / 2); gableGeo.translate(-w / 2, 0, 0);
    const guv = gableGeo.attributes.uv; for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) / 2.6, guv.getY(i) / 2.2);
    add(gableGeo, wallMat, 0, h, 0);
    const slope = Math.atan2(roofH, d / 2), slabLen = Math.hypot(roofH, d / 2) + over;
    for (const side of [-1, 1]) {
        const slab = add(new THREE.BoxGeometry(w + 0.7, 0.16, slabLen, 14, 1, 8), roofMat, 0, h + roofH / 2 - Math.sin(slope) * over / 2 + 0.06, side * (d / 4 + Math.cos(slope) * over / 2));
        slab.rotation.x = side * slope;
    }
    add(new THREE.BoxGeometry(w + 0.74, 0.14, 0.34), roofMat, 0, h + roofH + 0.08, 0);
    add(new THREE.BoxGeometry(0.65, 1.7, 0.65), withSnowBrick, w * 0.25, h + roofH * 0.82, d * 0.15);

    g.updateMatrixWorld(true);
    chimneySources.push(new THREE.Vector3(w * 0.25, h + roofH * 0.82 + 0.95, d * 0.15).applyMatrix4(g.matrixWorld));

    // Windows with a frame, a cross bar and a soft glow around them, and a door
    const winGeo = new THREE.PlaneGeometry(0.8, 1.0), at = new THREE.Vector3();
    for (const wp of [
        { px: -w * 0.28, pz: d / 2 + 0.03, ry: 0 }, { px: w * 0.28, pz: d / 2 + 0.03, ry: 0 },
        { px: w / 2 + 0.03, pz: 0, ry: Math.PI / 2 }, { px: -w / 2 - 0.03, pz: 0, ry: -Math.PI / 2 }
    ]) {
        const frame = new THREE.Group(); frame.position.set(wp.px, h * 0.5, wp.pz); frame.rotation.y = wp.ry; g.add(frame);
        frame.add(new THREE.Mesh(winGeo, windowGlowMat));
        const bars = new THREE.Mesh(windowFrameGeo, bareWoodMat); frame.add(bars);
        frame.updateWorldMatrix(true, false); at.set(0, 0, 0.35).applyMatrix4(frame.matrixWorld);
        halo(at.x, at.y, at.z, 2.5, HALO_WARM, 0.34, 0.06);
    }
    add(new THREE.BoxGeometry(0.95, 1.75, 0.1), bareWoodMat, 0, 0.87, d / 2 + 0.03);
    add(new THREE.BoxGeometry(1.5, 0.16, 0.7), roofMat, 0, 2.0, d / 2 + 0.3);

    if (lit) halo(x, getTerrainHeight(x, z) + h * 0.55, z + d * 0.4, 7, HALO_WARM, 0.28, 0.08);
    scene.add(g);
}
export const withSnowBrick = withSnow(new THREE.MeshStandardMaterial({ map: brickMat.map, roughness: 0.9 }), 0.9);
export const windowFrameGeo = mergeGeometries([
    new THREE.BoxGeometry(0.06, 1.0, 0.05), new THREE.BoxGeometry(0.8, 0.05, 0.05),
    new THREE.BoxGeometry(0.98, 0.09, 0.12).translate(0, -0.54, 0.02), new THREE.BoxGeometry(0.98, 0.09, 0.08).translate(0, 0.54, 0), new THREE.BoxGeometry(0.09, 1.1, 0.08).translate(-0.45, 0, 0), new THREE.BoxGeometry(0.09, 1.1, 0.08).translate(0.45, 0, 0)
]);

createHouse(-7.8, -30.5, -0.18, 5.2, 4.6, 3.6, true);
createHouse(-24, 24, 0.25, 5.2, 4.0, 3.4, false);
createHouse(-17, 30, -0.1, 4.8, 3.8, 3.2, true, false);
createHouse(22, 26, -0.3, 5.4, 4.2, 3.5, false, false); // the far ones glow without a light of their own

// =========================================================================
// 6B. THE DEFENDED HOUSE, AND FINDING THE WAY AROUND AND THROUGH BUILDINGS
// =========================================================================
// Hollow, with two floors: men walk in through the doors, climb the stairs and shoot out of the windows.
// House coordinates: x along the front, z towards the attackers, both from the middle of the floor.
export function buildStrongHouse() {
    const { w, d, h, upper } = HOUSE, T = 0.24, g = new THREE.Group(), base = getTerrainHeight(HOUSE.x, HOUSE.z) + 0.06;
    g.position.set(HOUSE.x, base, HOUSE.z); g.rotation.y = HOUSE.rot; HOUSE.floorY = base;
    const add = (geometry, material, px, py, pz, ry = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(px, py, pz); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    const roofH = 2.9, over = 0.42, W = 1.15, low = [0.72, 2.12], high = [upper + 0.66, upper + 1.98];
    const opening = (shape, x, [y0, y1]) => { const p = new THREE.Path(); p.moveTo(x - W / 2, y0); p.lineTo(x + W / 2, y0); p.lineTo(x + W / 2, y1); p.lineTo(x - W / 2, y1); p.closePath(); shape.holes.push(p); };
    const wall = (shape, px, pz, ry) => {
        const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false }), uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.6, uv.getY(i) / 2.2);
        add(geo, brickMat, px, 0, pz, ry);
    };
    const long = (doorX) => { // a front or back wall with a doorway cut out of its lower edge
        const s = new THREE.Shape(), e = w / 2 - T; s.moveTo(-e, 0); s.lineTo(doorX - 0.6, 0); s.lineTo(doorX - 0.6, 2.1); s.lineTo(doorX + 0.6, 2.1); s.lineTo(doorX + 0.6, 0); s.lineTo(e, 0); s.lineTo(e, h); s.lineTo(-e, h); s.closePath(); return s;
    };
    const spots = HOUSE.windows, window = (x, z, level, yaw) => spots.push({ lx: x, lz: z, level, yaw: yaw + HOUSE.rot, user: null });
    const front = long(0); for (const x of [-2.7, 2.7]) { opening(front, x, low); window(x, d / 2, 0, 0); } for (const x of [-2.7, 0, 2.7]) { opening(front, x, high); window(x, d / 2, 1, 0); }
    wall(front, 0, d / 2 - T, 0);
    const back = long(HOUSE.backDoor); opening(back, -2.7, low); window(-2.7, -d / 2, 0, Math.PI); for (const x of [-2.7, 2.7]) { opening(back, x, high); window(x, -d / 2, 1, Math.PI); }
    wall(back, 0, -d / 2, 0);
    for (const side of [-1, 1]) { // gable walls; seen from outside the shape runs along z
        const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(d / 2, h); s.lineTo(0, h + roofH); s.lineTo(-d / 2, h); s.closePath();
        opening(s, 0, low); opening(s, 0, high); window(side * w / 2, 0, 0, side * Math.PI / 2); window(side * w / 2, 0, 1, side * Math.PI / 2);
        wall(s, side > 0 ? w / 2 - T : -w / 2 + T, 0, side * Math.PI / 2);
    }
    add(new THREE.BoxGeometry(w - 2 * T, 0.08, d - 2 * T), bareWoodMat, 0, 0, 0);
    add(new THREE.BoxGeometry(w - 2 * T, 0.12, d - 2 * T), bareWoodMat, 0, upper - 0.07, 0);
    for (let i = 0; i < 9; i++) add(new THREE.BoxGeometry(0.34, 0.07, 0.8), woodMat, THREE.MathUtils.lerp(HOUSE.stairFoot[0], HOUSE.stairTop[0], i / 8), upper * (i + 1) / 9 - 0.05, HOUSE.stairFoot[1]);

    const slope = Math.atan2(roofH, d / 2), slabLen = Math.hypot(roofH, d / 2) + over;
    for (const side of [-1, 1]) {
        const slab = add(new THREE.BoxGeometry(w + 0.7, 0.16, slabLen, 14, 1, 8), roofMat, 0, h + roofH / 2 - Math.sin(slope) * over / 2 + 0.06, side * (d / 4 + Math.cos(slope) * over / 2));
        slab.rotation.x = side * slope;
    }
    add(new THREE.BoxGeometry(w + 0.74, 0.14, 0.34), roofMat, 0, h + roofH + 0.08, 0);
    add(new THREE.BoxGeometry(0.65, 1.7, 0.65), withSnowBrick, w * 0.3, h + roofH * 0.82, -d * 0.15);
    g.updateMatrixWorld(true);
    chimneySources.push(new THREE.Vector3(w * 0.3, h + roofH * 0.82 + 0.95, -d * 0.15).applyMatrix4(g.matrixWorld));

    // Shutters thrown open, a sandbag on every sill, lamp light behind
    const shutter = new THREE.BoxGeometry(0.5, 1.36, 0.05), at = new THREE.Vector3();
    for (const s of spots) {
        const a = s.yaw - HOUSE.rot, nx = Math.sin(a), nz = Math.cos(a), y0 = s.level ? high[0] : low[0], y1 = s.level ? high[1] : low[1];
        for (const e of [-1, 1]) add(shutter, woodMat, s.lx + nz * e * (W / 2 + 0.27) + nx * 0.05, (y0 + y1) / 2, s.lz - nx * e * (W / 2 + 0.27) + nz * 0.05, a + e * 0.16);
        add(new THREE.BoxGeometry(W + 0.2, 0.09, 0.34), bareWoodMat, s.lx, y0 - 0.02, s.lz, a);
        at.set(s.lx - nx * 0.06, y0 + 0.17, s.lz - nz * 0.06).applyMatrix4(g.matrixWorld); sandbags.push([at.x, at.y, at.z, s.yaw + (Math.random() - 0.5) * 0.1, 0, 1.02]);
        at.set(s.lx + nx * 0.3, (y0 + y1) / 2 + 0.25, s.lz + nz * 0.3).applyMatrix4(g.matrixWorld); halo(at.x, at.y, at.z, 2.3, HALO_WARM, 0.2, 0.08);
        // where the man stands: just inside, so that his head and rifle show in the opening
        at.set(s.lx - nx * 0.42, 0, s.lz - nz * 0.42).applyMatrix4(g.matrixWorld); s.x = at.x; s.z = at.z; s.nx = Math.sin(s.yaw); s.nz = Math.cos(s.yaw); s.kind = COVER_KIND.window;
        s.midY = base + (y0 + y1) / 2;
    }
    add(new THREE.BoxGeometry(1.0, 2.0, 0.07), bareWoodMat, 0.98, 1.0, d / 2 + 0.3, -1.25); add(new THREE.BoxGeometry(1.0, 2.0, 0.07), bareWoodMat, HOUSE.backDoor + 0.98, 1.0, -d / 2 - 0.3, 1.25); // both doors stand open
    add(new THREE.BoxGeometry(1.7, 0.16, 0.8), roofMat, 0, 2.32, d / 2 + 0.34);
    const lamp = new THREE.PointLight(0xff9233, 8.5, 16, 1.4); lamp.position.set(0, 1.9, 1.2); g.add(lamp); flickerLights.push({ light: lamp, base: 8.5, phase: Math.random() * 10 });
    scene.add(g);
    HOUSE.box = new THREE.Mesh(new THREE.BoxGeometry(w, h + roofH * 0.7, d), new THREE.MeshBasicMaterial({ visible: false })); HOUSE.box.position.y = (h + roofH * 0.7) / 2; g.add(HOUSE.box); // for the mouse
    HOUSE.footprint = { x: HOUSE.x, z: HOUSE.z, c: Math.cos(HOUSE.rot), s: Math.sin(HOUSE.rot), hw: w / 2, hd: d / 2 };
    buildings.push(HOUSE.footprint);
}
export const HOUSE = { x: 0, z: -28, rot: 0.06, w: 9, d: 6, h: 4.95, upper: 2.4, floorY: 0, windows: [], backDoor: 3.0, stairFoot: [1.3, -2.1], stairTop: [-1.7, -2.1], hits: 0, footprint: null };
buildStrongHouse();
export const fromHouse = (lx, lz) => { const c = Math.cos(HOUSE.rot), s = Math.sin(HOUSE.rot); return { x: HOUSE.x + lx * c + lz * s, z: HOUSE.z - lx * s + lz * c }; };
export const inHouse = (x, z, grow = 0) => insideBuilding(HOUSE.footprint, x, z, grow);
HOUSE.doors = [[0, 1], [HOUSE.backDoor, -1]].map(([lx, side]) => ({ out: fromHouse(lx, side * (HOUSE.d / 2 + 0.95)), in: fromHouse(lx, side * (HOUSE.d / 2 - 0.7)) }));
HOUSE.foot = fromHouse(...HOUSE.stairFoot); HOUSE.top = fromHouse(...HOUSE.stairTop);

export function insideBuilding(b, x, z, grow = 0) { const dx = x - b.x, dz = z - b.z; return Math.abs(dx * b.c - dz * b.s) < b.hw + grow && Math.abs(dx * b.s + dz * b.c) < b.hd + grow; }
// Does the straight line from 1 to 2 pass through this building?
export function crosses(b, x1, z1, x2, z2, grow) {
    const ax = (x1 - b.x) * b.c - (z1 - b.z) * b.s, az = (x1 - b.x) * b.s + (z1 - b.z) * b.c, bx = (x2 - b.x) * b.c - (z2 - b.z) * b.s, bz = (x2 - b.x) * b.s + (z2 - b.z) * b.c;
    let t0 = 0, t1 = 1;
    for (const [a, e, half] of [[ax, bx, b.hw + grow], [az, bz, b.hd + grow]]) {
        const v = e - a;
        if (Math.abs(v) < 1e-6) { if (Math.abs(a) > half) return false; continue; }
        let u = (-half - a) / v, w = (half - a) / v; if (u > w) [u, w] = [w, u];
        t0 = Math.max(t0, u); t1 = Math.min(t1, w); if (t0 >= t1) return false;
    }
    return true;
}
export const clearLine = (x1, z1, x2, z2, grow = 0.25, skip = null) => !buildings.some((b) => b !== skip && crosses(b, x1, z1, x2, z2, grow));
// The corners of the buildings and the two doorsteps, with the distances between those that see each other
export const navNodes = (() => {
    const nodes = HOUSE.doors.map((d) => d.out);
    for (const b of buildings) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const lx = sx * (b.hw + 0.75), lz = sz * (b.hd + 0.75), x = b.x + lx * b.c + lz * b.s, z = b.z - lx * b.s + lz * b.c;
        if (!buildings.some((o) => insideBuilding(o, x, z, 0.3))) nodes.push({ x, z });
    }
    for (const n of nodes) n.links = nodes.filter((o) => o !== n && clearLine(n.x, n.z, o.x, o.z)).map((o) => [o, Math.hypot(n.x - o.x, n.z - o.z)]);
    return nodes;
})();
// Way from one open place to another: { points, length }
export function outdoorWay(x1, z1, x2, z2) {
    const direct = { points: [{ x: x2, z: z2 }], length: Math.hypot(x2 - x1, z2 - z1) };
    if (clearLine(x1, z1, x2, z2)) return direct;
    for (const grow of [0.25, 0.02]) {
        for (const n of navNodes) { n.cost = clearLine(x1, z1, n.x, n.z, grow) ? Math.hypot(n.x - x1, n.z - z1) : Infinity; n.from = null; n.done = false; }
        for (;;) {
            let at = null; for (const n of navNodes) if (!n.done && n.cost < Infinity && (!at || n.cost < at.cost)) at = n;
            if (!at) break; at.done = true;
            for (const [o, len] of at.links) if (at.cost + len < o.cost) { o.cost = at.cost + len; o.from = at; }
        }
        let last = null, best = Infinity;
        for (const n of navNodes) { const c = n.cost + Math.hypot(n.x - x2, n.z - z2); if (c < best && clearLine(n.x, n.z, x2, z2, grow)) { best = c; last = n; } }
        if (last) { const points = [{ x: x2, z: z2 }]; for (let n = last; n; n = n.from) points.unshift({ x: n.x, z: n.z }); return { points, length: best }; }
    }
    return direct;
}
// Waypoints for a soldier. level: null for a place in the open, 0 or 1 for a floor of the house. during: the floor he counts as on while walking there (0.5 is the stairs).
export function planWay(u, goal, level) {
    if (!u.indoors && inHouse(u.root.position.x, u.root.position.z, 0.15)) { u.indoors = true; u.level = 0; } // turned round in the doorway
    const { x, z } = u.root.position, points = [], stairs = (up) => points.push(...(up ? [{ ...HOUSE.foot, level: 0, indoors: true }, { ...HOUSE.top, during: 0.5, level: 1, indoors: true }] : [{ ...HOUSE.top, level: 1, indoors: true }, { ...HOUSE.foot, during: 0.5, level: 0, indoors: true }]));
    const open = (way) => points.push(...way.points.map((p) => ({ ...p, level: null, indoors: false })));
    if (u.indoors) {
        if (u.level === 0.5) points.push(level === 1 ? { ...HOUSE.top, during: 0.5, level: 1, indoors: true } : { ...HOUSE.foot, during: 0.5, level: 0, indoors: true });
        if (level !== null) { if (u.level !== 0.5 && u.level !== level) stairs(level === 1); points.push({ x: goal.x, z: goal.z, level, indoors: true }); return points; }
        if (u.level === 1) stairs(false);
        let best = null; for (const d of HOUSE.doors) { const way = outdoorWay(d.out.x, d.out.z, goal.x, goal.z), len = way.length + Math.hypot(d.in.x - x, d.in.z - z); if (!best || len < best.len) best = { len, d, way }; }
        points.push({ ...best.d.in, level: 0, indoors: true }, { ...best.d.out, level: null, indoors: false }); open(best.way); return points;
    }
    if (level === null) { open(outdoorWay(x, z, goal.x, goal.z)); return points; }
    let best = null; for (const d of HOUSE.doors) { const way = outdoorWay(x, z, d.out.x, d.out.z), len = way.length + Math.hypot(d.in.x - goal.x, d.in.z - goal.z); if (!best || len < best.len) best = { len, d, way }; }
    open(best.way); points.push({ ...best.d.in, level: 0, indoors: true }); if (level === 1) stairs(true);
    points.push({ x: goal.x, z: goal.z, level, indoors: true }); return points;
}
// Can a see b? Walls block the view. From indoors only through the window a man stands at, and only what lies in front of it.
export function sees(a, b) {
    const p = a.root.position, q = b.root.position, house = HOUSE.footprint;
    if (a.indoors && b.indoors) return a.level === b.level;
    for (const [inside, other] of [[a, q], [b, p]]) if (inside.indoors) {
        const s = inside.atPost; if (!s) return false;
        const dx = other.x - s.x, dz = other.z - s.z; if ((dx * s.nx + dz * s.nz) / (Math.hypot(dx, dz) || 1) < 0.34) return false;
    }
    const roof = (a.type === 'sniper' && a.postKind === 'roof') || (b.type === 'sniper' && b.postKind === 'roof');
    return clearLine(p.x, p.z, q.x, q.z, 0, a.indoors || b.indoors || roof ? house : null);
}

// Three kinds of hide: the farm roof, the north pine line, and a trench or barricade corner.
export function sniperPosts() {
    const roof = fromHouse(0.6, -0.8);
    return [
        { kind: 'roof', x: roof.x, z: roof.z, y: HOUSE.floorY + HOUSE.h + 1.65 },
        { kind: 'tree', x: 28.4, z: -31.2, y: null },
        { kind: 'tree', x: -20.6, z: -33.2, y: null },
        { kind: 'brush', x: BARRICADE.x + 0.4, z: BARRICADE.z - 1.4, y: null },
        { kind: 'brush', x: 4.8, z: -20.2, y: null }
    ];
}

// Solid low obstacles (stone walls, sandbag emplacements, barricade, watchtowers) that the Mark I tank cannot clip through
export const tankObstacles = [];
export const BARBED_WIRES = [];
// Northern Strongpoint Cover
(function buildCover() {
    const g = new THREE.Group();
    for (const ws of [{ x: -6.5, z: -22.5, w: 5.5, rot: 0.12 }, { x: 6.8, z: -23.0, w: 5.5, rot: -0.15 }, { x: 10.5, z: -27.5, w: 4.5, rot: Math.PI / 2 }]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(ws.w, 1.15, 0.55), stoneMat);
        wall.position.set(ws.x, getTerrainHeight(ws.x, ws.z) + 0.55, ws.z); wall.rotation.y = ws.rot; wall.castShadow = wall.receiveShadow = true; g.add(wall);
        tankObstacles.push({ x: ws.x, z: ws.z, c: Math.cos(ws.rot), s: Math.sin(ws.rot), hw: ws.w / 2 + 0.15, hd: 0.55 });
        if (Math.abs(ws.rot) < 1) for (let o = -ws.w / 2 + 0.7; o < ws.w / 2; o += 1.3) for (const [side, dz] of [['enemy', -0.95], ['friendly', 0.95]]) coverSpots.push({ x: ws.x + Math.cos(ws.rot) * o, z: ws.z - Math.sin(ws.rot) * o + dz, side, kind: COVER_KIND.wall });
    }
    for (const sl of [{ x: -1.8, z: -21.5, count: 5, rot: 0.05 }, { x: 3.6, z: -21.8, count: 4, rot: -0.08 }, { x: -10.5, z: -24.5, count: 4, rot: 0.35 }]) {
        tankObstacles.push({ x: sl.x, z: sl.z, c: Math.cos(sl.rot), s: Math.sin(sl.rot), hw: (sl.count * 1.15) / 2 + 0.3, hd: 0.8 });
        for (let i = 0; i < sl.count; i++) {
            const bx = sl.x + (i - sl.count / 2) * 1.15, bz = sl.z, by = getTerrainHeight(bx, bz);
            for (const [side, dz] of [['enemy', -0.9], ['friendly', 0.9]]) coverSpots.push({ x: bx, z: bz + dz, side, kind: COVER_KIND.bags });
            for (const lie of [-0.2, 0.2]) putBag(bx, by + 0.16, bz + lie * 1.1, sl.rot);
            putBag(bx + 0.5, by + 0.46, bz, sl.rot); putBag(bx + 0.1, by + 0.76, bz, sl.rot, 0.05);
        }
    }
    for (const [cx, cz] of [[5.5, -26.5], [-4.8, -24.2], [7.8, -25.2]]) {
        const cy = getTerrainHeight(cx, cz);
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.85, 0.95), crateMat);
        crate.position.set(cx, cy + 0.42, cz); crate.rotation.y = 0.3; crate.castShadow = crate.receiveShadow = true; g.add(crate);
    }
    scene.add(g);
})();

// Fire trenches, the barricade across the road and the raised machine gun nest in front of the house
(function buildStrongpoint() {
    for (const t of FIRE_TRENCHES) {
        for (let s = -t.half; s <= t.half; s += 0.31) {
            const x = t.x + s, top = groundWithoutWorks(x, t.z + 1);
            planks.push([x, top - 0.28 + Math.random() * 0.1, t.z + 0.82, 0, 0, (Math.random() - 0.5) * 0.07, 0.86], [x, groundWithoutWorks(x, t.z - 1) - 0.34 + Math.random() * 0.1, t.z - 0.82, 0, 0, (Math.random() - 0.5) * 0.07, 0.8]);
            planks.push([x, getTerrainHeight(x, t.z) + 0.05, t.z + (Math.random() - 0.5) * 0.08, 0, Math.PI / 2, 0, 0.85]);
        }
        for (let s = -t.half + 0.3; s < t.half; s += 0.96) { const x = t.x + s, y = groundWithoutWorks(x, t.z + 1.15); putBag(x, y + 0.16, t.z + 1.2, 0); putBag(x + 0.1, y + 0.16, t.z + 1.62, 0); if (Math.random() < 0.8) putBag(x + 0.45, y + 0.45, t.z + 1.3, 0, 0.05); }
        for (let s = -t.half + 0.7; s < t.half; s += 1.3) coverSpots.push({ x: t.x + s, z: t.z, kind: COVER_KIND.trench });
    }
    // The nest: two and a half rows of bags around the front and sides, open at the back with a plank step
    const n = GUN_NEST, y = getTerrainHeight(n.x, n.z);
    for (let row = 0; row < 3; row++) for (let a = -2.05; a <= 2.06; a += 0.48) { const r = n.r - 0.12 + row * 0.02, b = a + (row % 2) * 0.24; if (row === 2 && Math.abs(b) < 0.62 || b > 2.1) continue; putBag(n.x + Math.sin(b) * r, y + 0.13 + row * 0.29, n.z + Math.cos(b) * r, b, 0); } // the top row leaves a gap to shoot through
    for (let i = 0; i < 4; i++) planks.push([n.x - 0.45 + i * 0.3, y - 0.3, n.z - n.r - 0.75, 0, 1.25, 0, 0.9]);

    // Barricade: an overturned cart, a door, a table, barrels, crates and beams dragged across the road
    const parts = [], box = (w, h, d, hex, x, yy, z, ry = 0, rx = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.rotateZ(rz); g.rotateY(ry); parts.push(paintedPart(g, hex, x, yy, z)); };
    const round = (r, len, hex, x, yy, z, ry = 0, rz = 0) => { const g = new THREE.CylinderGeometry(r, r * 0.92, len, 11); g.rotateZ(rz); g.rotateY(ry); parts.push(paintedPart(g, hex, x, yy, z)); };
    box(2.1, 0.12, 1.1, 0x4c3a28, -0.5, 0.72, 0.1, 0.1, 1.15); box(2.1, 0.34, 0.07, 0x54402c, -0.5, 1.12, -0.2, 0.1, 0.25); // cart on its side
    for (const [wx, wz, ry] of [[-1.35, 0.42, 0.25], [0.45, 0.5, -0.1]]) { const t = new THREE.TorusGeometry(0.52, 0.055, 6, 18); t.rotateY(ry); parts.push(paintedPart(t, 0x3a2b1e, wx, 0.62, wz)); for (let k = 0; k < 4; k++) { const s = new THREE.BoxGeometry(0.05, 1.0, 0.04); s.rotateZ(k * Math.PI / 4); s.rotateY(ry); parts.push(paintedPart(s, 0x3a2b1e, wx, 0.62, wz)); } }
    box(0.95, 1.9, 0.08, 0x5a4634, 1.55, 0.62, 0.1, -0.2, -0.95); box(1.5, 0.08, 0.8, 0x604a33, 2.45, 0.66, 0, 0.35, 0.9); for (const k of [-0.6, 0.6]) box(0.08, 0.7, 0.08, 0x4a3826, 2.45 + k, 0.45, -0.25, 0.3, 0.9);
    round(0.33, 0.85, 0x5b432c, -2.35, 0.42, 0.1); round(0.33, 0.85, 0x65492f, 1.0, 0.33, 0.62, 0.5, Math.PI / 2); round(0.3, 0.8, 0x573f2a, -2.2, 1.1, 0, 0.9, Math.PI / 2);
    box(0.8, 0.7, 0.7, 0x6b5239, 3.35, 0.35, 0.1, 0.4); box(0.6, 0.5, 0.55, 0x715840, 3.2, 0.94, 0.05, -0.3); round(0.1, 3.6, 0x3c2e21, 0.5, 1.18, 0.3, 0.1, 1.5); round(0.09, 3.2, 0x3c2e21, -1.6, 0.25, 0.85, -0.2, 1.54);
    const b = BARRICADE, mesh = new THREE.Mesh(mergeGeometries(parts.map((g) => { const c = g.index ? g.toNonIndexed() : g; return c; })), withSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), 0.7));
    mesh.position.set(b.x, getTerrainHeight(b.x, b.z) - 0.05, b.z); mesh.rotation.y = b.rot; mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
    tankObstacles.push({ x: b.x, z: b.z, c: Math.cos(b.rot), s: Math.sin(b.rot), hw: 3.4, hd: 0.9 });
    for (const o of [-2.6, -1.3, 0, 1.3, 2.6]) for (const [side, dz] of [['enemy', -1.05], ['friendly', 1.35]]) coverSpots.push({ x: b.x + Math.cos(b.rot) * o + Math.sin(b.rot) * dz, z: b.z - Math.sin(b.rot) * o + Math.cos(b.rot) * dz, side, kind: COVER_KIND.barricade });

    // Knife rests: wooden crosses on a beam, strung with wire
    const wire = [];
    for (const [kx, kz, ry] of [[-2.2, -15.9, 0.1], [2.6, -15.4, -0.12], [12.8, -18.2, -0.5], [-15.4, -18.4, 0.25]]) {
        const c = Math.cos(ry), s = Math.sin(ry), yy = getTerrainHeight(kx, kz);
        BARBED_WIRES.push({ x: kx, z: kz, c, s, hw: 1.65, hd: 0.65 });
        for (const o of [-1.1, 0, 1.1]) posts.push([kx + c * o, yy + 0.42, kz - s * o, 0.75, 0, 1.15], [kx + c * o, yy + 0.42, kz - s * o, -0.75, 0, 1.15]);
        posts.push([kx, yy + 0.44, kz, 0, Math.PI / 2, 2.9]);
        for (let i = 0; i < 70; i++) for (const j of [i, i + 1]) { const o = -1.4 + j * 0.04, a = j * 0.62; wire.push(new THREE.Vector3(kx + c * o, yy + 0.46 + Math.sin(a) * 0.34, kz - s * o + Math.cos(a) * 0.34)); }
    }
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wire), new THREE.LineBasicMaterial({ color: 0x8795a8, transparent: true, opacity: 0.5 })));
})();

// Southern Trench + Barbed Wire
(function buildSouthernTrench() {
    const g = new THREE.Group(), segLen = 8;
    for (let x = -48; x < 48; x += segLen) {
        if (Math.abs(x + segLen / 2 - getRoadCenterX(28)) < 5.5) continue;
        const zOff = (Math.floor((x + 60) / segLen) % 2 === 0) ? -1.6 : 1.6;
        const cx = x + segLen / 2, cz = 28 + zOff, cy = getTerrainHeight(cx, cz);
        for (let o = -segLen / 2 + 0.8; o < segLen / 2; o += 1.3) coverSpots.push({ x: cx + o, z: cz, kind: COVER_KIND.trench });
        // Plank revetment in front and behind, duckboards between, two rows of bags on the parapet
        for (let s = -segLen / 2 + 0.15; s < segLen / 2; s += 0.31) {
            const gx = cx + s;
            planks.push([gx, getTerrainHeight(gx, cz - 1) + 0.42 + Math.random() * 0.12, cz - 1.0, 0, 0, (Math.random() - 0.5) * 0.07, 1]);
            planks.push([gx, getTerrainHeight(gx, cz + 1) + 0.30 + Math.random() * 0.14, cz + 1.0, 0, 0, (Math.random() - 0.5) * 0.07, 0.95]);
            planks.push([gx, getTerrainHeight(gx, cz) + 0.07, cz + (Math.random() - 0.5) * 0.08, 0, Math.PI / 2, 0, 0.9]);
        }
        for (let s = -segLen / 2; s <= segLen / 2; s += 2) for (const pz of [-0.88, 0.88]) posts.push([cx + s, cy + 0.5, cz + pz, 0, 0, 1.5]);
        for (let s = -segLen / 2 + 0.55; s < segLen / 2; s += 0.98) { putBag(cx + s, cy + 1.10, cz - 1.25, 0); if (Math.random() < 0.72) putBag(cx + s + 0.45, cy + 1.38, cz - 1.28, 0, 0.06); }
        if (Math.floor((x + 60) / segLen) % 3 === 0) { // a brazier to warm the hands on
            const bx = cx + 0.6, bz = cz + 0.35, by = getTerrainHeight(bx, bz);
            const drumMat = new THREE.MeshStandardMaterial({ color: 0x3a2a22, emissive: 0x8a2a08, emissiveIntensity: 0.9, roughness: 0.8, side: THREE.DoubleSide }); bloomMats.push({ mat: drumMat, low: 0.9, high: 2.8 });
            const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.5, 9, 1, true), drumMat);
            drum.position.set(bx, by + 0.3, bz); g.add(drum);
            fires.push({ x: bx, y: by + 0.55, z: bz, size: 0.42, rate: 9, smoke: 0.9 }); halo(bx, by + 0.7, bz, 4.2, HALO_FIRE, 0.42);
            if (x > -20 && x < 0) { const bl = new THREE.PointLight(0xff7722, 6.5, 14, 1.5); bl.position.set(bx, by + 1.3, bz); g.add(bl); flickerLights.push({ light: bl, base: 6.5, phase: Math.random() * 10 }); }
        }
    }
    // Wire: crossed stakes with coils of barbed wire strung between them
    const wire = [], point = (x, a) => { const z = 22 + Math.sin(x * 0.2) * 1.2; return new THREE.Vector3(x, getTerrainHeight(x, z) + 0.42 + Math.sin(a) * 0.36, z + Math.cos(a) * 0.36); };
    for (let x = -46; x <= 46; x += 2.6) {
        const z = 22 + Math.sin(x * 0.2) * 1.2, y = getTerrainHeight(x, z);
        if (Math.abs(x - getRoadCenterX(22)) < 5.5) continue;
        posts.push([x, y + 0.45, z, 0.62, 0, 1.25], [x, y + 0.45, z, -0.62, 0, 1.25]);
        if (Math.abs(x + 2.6 - getRoadCenterX(22)) < 5.5 || x + 2.6 > 46) continue;
        BARBED_WIRES.push({ x: x + 1.3, z: 22 + Math.sin((x + 1.3) * 0.2) * 1.2, c: 1, s: 0, hw: 1.45, hd: 0.7 });
        for (let n = 0; n < 44; n++) wire.push(point(x + n * 2.6 / 44, n * 0.62), point(x + (n + 1) * 2.6 / 44, (n + 1) * 0.62));
        for (const top of [0.85, 0.5]) wire.push(new THREE.Vector3(x, y + top, z), new THREE.Vector3(x + 2.6, getTerrainHeight(x + 2.6, 22 + Math.sin((x + 2.6) * 0.2) * 1.2) + top, 22 + Math.sin((x + 2.6) * 0.2) * 1.2));
    }
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wire), new THREE.LineBasicMaterial({ color: 0x8795a8, transparent: true, opacity: 0.5 })));
    scene.add(g);
})();
// The trench runs past the cottages: no hiding place inside a wall
for (let i = coverSpots.length - 1; i >= 0; i--) if (buildings.some((b) => insideBuilding(b, coverSpots[i].x, coverSpots[i].z, 0.55))) coverSpots.splice(i, 1);

// Watchtower with Sweeping Volumetric Searchlight
export let searchlightPivot = null;
export function createWatchtower(x, z, hasSearchlight = false) {
    const g = new THREE.Group(); g.position.set(x, getTerrainHeight(x, z), z);
    const legGeo = new THREE.CylinderGeometry(0.11, 0.14, 5.2, 6);
    for (const lx of [-0.9, 0.9]) for (const lz of [-0.9, 0.9]) {
        const leg = new THREE.Mesh(legGeo, darkWoodMat); leg.position.set(lx, 2.6, lz); leg.castShadow = true; g.add(leg);
    }
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, 2.2), woodMat); cabin.position.y = 5.4; cabin.castShadow = true; g.add(cabin);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.0, 1.2, 4, 4), roofMat); roof.castShadow = true; roof.rotation.y = Math.PI / 4; roof.position.y = 6.8; g.add(roof);
    if (hasSearchlight) {
        searchlightPivot = new THREE.Group(); searchlightPivot.position.set(0, 5.9, -1.0); g.add(searchlightPivot);
        const spot = new THREE.SpotLight(0xfff1d0, 42, 68, Math.PI / 8, 0.65, 1.2);
        const st = new THREE.Object3D(); st.position.set(0, -6.5, -26); searchlightPivot.add(st); spot.target = st; searchlightPivot.add(spot);
        const coneGeo = new THREE.ConeGeometry(6.0, 32, 40, 1, true); coneGeo.translate(0, -16, 0); coneGeo.rotateX(Math.PI / 2 - 0.24);
        searchlightPivot.add(new THREE.Mesh(coneGeo, new THREE.ShaderMaterial({
            vertexShader: 'varying float vAlong; varying vec3 vN; varying vec3 vV; void main() { vAlong = 1.0 - uv.y; vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
            fragmentShader: 'varying float vAlong; varying vec3 vN; varying vec3 vV; void main() { float rim = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float a = rim * (0.05 + 0.34 * pow(1.0 - vAlong, 2.0)) * smoothstep(1.0, 0.55, vAlong); gl_FragColor = vec4(1.0, 0.92, 0.74, a); }',
            transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
        })));
        halo(x, getTerrainHeight(x, z) + 5.9, z - 1.2, 2.6, HALO_LAMP, 0.85, 0.03);
    }
    scene.add(g);
}
createWatchtower(-18, 22, true);
createWatchtower(19, -24, false);
buildings.push({ x: -18, z: 22, c: 1, s: 0, hw: 1.7, hd: 1.7 }, { x: 19, z: -24, c: 1, s: 0, hw: 1.7, hd: 1.7 });
tankObstacles.push({ x: -18, z: 22, r: 2.3 }, { x: 19, z: -24, r: 2.3 });

// Telegraph Poles
(function buildTelegraph() {
    const g = new THREE.Group(), tops = [];
    for (let z = -42; z <= 42; z += 12) {
        const x = getRoadCenterX(z) + (z === -18 ? 9.5 : 5.6), y = getTerrainHeight(x, z); // one pole stands beside the trench, not in it
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.0, 6), darkWoodMat);
        pole.position.set(x, y + 2.5, z); pole.castShadow = true; g.add(pole);
        const cross = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.1), darkWoodMat); cross.position.set(x, y + 4.6, z); g.add(cross);
        tops.push(new THREE.Vector3(x, y + 4.58, z));
    }
    const wm = new THREE.LineBasicMaterial({ color: 0x263142, transparent: true, opacity: 0.7 });
    for (let i = 0; i < tops.length - 1; i++) {
        const mid = tops[i].clone().lerp(tops[i + 1], 0.5); mid.y -= 0.7;
        g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(tops[i], mid, tops[i + 1]).getPoints(10)), wm));
    }
    scene.add(g);
})();

// Colours a geometry through its vertices, so many parts can share one material
export function paintedPart(geometry, hex, x = 0, y = 0, z = 0, rx = 0, rz = 0) {
    if (rx) geometry.rotateX(rx); if (rz) geometry.rotateZ(rz);
    geometry.translate(x, y, z);
    const c = new THREE.Color(hex), n = geometry.attributes.position.count, colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
}
// Instanced scenery: everything the builders above collected, then pines, shattered trunks and stones
export function instances(geometry, material, list, place, shadow = true) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length), d = new THREE.Object3D();
    list.forEach((item, i) => { d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); place(d, item); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); });
    mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.frustumCulled = false; scene.add(mesh); return mesh;
}
export const bagGeo = (() => { // a filled sack: a box pulled towards an egg shape
    const g = new THREE.BoxGeometry(1.0, 0.34, 0.5, 5, 2, 3), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const e = Math.hypot(v.x / 0.5, v.y / 0.17, v.z / 0.25), k = 1 + (1.22 / e - 1) * 0.62; p.setXYZ(i, v.x * k, v.y * k, v.z * k); }
    g.computeVertexNormals(); return g;
})();
export const bagMesh = instances(bagGeo, sandbagMat, sandbags, (d, [x, y, z, yaw, tilt, s]) => { d.position.set(x, y, z); d.rotation.set(0, yaw, tilt); d.scale.setScalar(s); });
sandbags.forEach((_, i) => bagMesh.setColorAt(i, new THREE.Color().setScalar(0.8 + Math.random() * 0.4)));
export const plankMesh = instances(new THREE.BoxGeometry(0.28, 1.35, 0.07), woodMat, planks, (d, [x, y, z, yaw, lay, tilt, s]) => { d.position.set(x, y, z); d.rotation.set(lay, yaw, tilt); d.scale.set(1, s, 1); });
planks.forEach((_, i) => plankMesh.setColorAt(i, new THREE.Color().setScalar(0.62 + Math.random() * 0.6)));
instances(new THREE.CylinderGeometry(0.05, 0.065, 1, 5), darkWoodMat, posts, (d, [x, y, z, tx, tz, len]) => { d.position.set(x, y, z); d.rotation.set(tx, 0, tz); d.scale.set(1, len, 1); });

export const scatter = (count, tries, ok) => { const out = []; for (let i = 0; i < tries && out.length < count; i++) { const x = (Math.random() - 0.5) * 112, z = (Math.random() - 0.5) * 112; if (Math.abs(x - getRoadCenterX(z)) > 5.5 && ok(x, z) && !out.some(o => Math.hypot(o[0] - x, o[1] - z) < o[3])) out.push([x, z, Math.random(), 2.6]); } return out; };
export const clearOfHouses = (x, z) => Math.hypot(x - GUN_NEST.x, z - GUN_NEST.z) > 5 && !FIRE_TRENCHES.some((t) => Math.abs(z - t.z) < 3.4 && Math.abs(x - t.x) < t.half + 2) && Math.hypot(x - BARRICADE.x, z - BARRICADE.z) > 5 && [[0, -28], [-7.8, -30.5], [-24, 24], [-17, 30], [22, 26], [-18, 22], [19, -24]].every(([hx, hz]) => Math.hypot(x - hx, z - hz) > 6.5);
export const pineGeo = (() => {
    const parts = [paintedPart(new THREE.CylinderGeometry(0.13, 0.24, 1.5, 6), 0x3a2c21, 0, 0.75, 0)];
    for (let i = 0; i < 5; i++) { // ragged tiers of branches
        const cone = new THREE.ConeGeometry(1.72 - i * 0.30, 1.55 - i * 0.12, 11, 2, true), p = cone.attributes.position;
        for (let k = 0; k < p.count; k++) { const low = p.getY(k) < 0 ? 1 : 0.3, j = 1 + (noise2(k * 3.7 + i * 11, i * 5.1) - 0.5) * 0.5 * low; p.setXYZ(k, p.getX(k) * j, p.getY(k) - low * noise2(k * 1.9, i * 7) * 0.28, p.getZ(k) * j); }
        cone.rotateY(i * 1.3); parts.push(paintedPart(cone, i % 2 ? 0x2c443d : 0x263c37, 0, 1.55 + i * 0.86, 0));
    }
    const g = mergeGeometries(parts); g.computeVertexNormals(); return g;
})();
export const loose = []; // trunks, stones and trees that make room when something is built on their place
export const scenery = (geometry, material, list, place, shadow = true) => { loose.push({ mesh: instances(geometry, material, list, place, shadow), list, gone: new Map() }); };
export function clearScenery(x, z, hw, hd) {
    const m = new THREE.Matrix4(); for (const l of loose) l.list.forEach(([px, pz], i) => { if (Math.abs(px - x) < hw + 0.5 && Math.abs(pz - z) < hd + 0.5 && !l.gone.has(i)) { l.mesh.getMatrixAt(i, m); l.gone.set(i, m.clone()); l.mesh.setMatrixAt(i, GONE); l.mesh.instanceMatrix.needsUpdate = true; } });
}
export function restoreScenery() { for (const l of loose) { for (const [i, m] of l.gone) l.mesh.setMatrixAt(i, m); if (l.gone.size) l.mesh.instanceMatrix.needsUpdate = true; l.gone.clear(); } }
export const pines = [[-34, 14, 0.5, 1.1], [-30, 26, 0.2, 0.95], [28, 16, 0.6, 1.15], [32, 24, 0.3, 1.0], [-28, -20, 0.5, 1.1], [26, -22, 0.4, 1.05], [30, -32, 0.8, 1.2], [-22, -34, 0.3, 1.0],
    ...scatter(58, 900, (x, z) => (Math.abs(x) > 30 || z < -38 || z > 38) && clearOfHouses(x, z)).map(([x, z, r]) => [x, z, r, 0.75 + r * 0.7])];
scenery(pineGeo, withSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), 0.85, { sway: true }), pines, (d, [x, z, r, s]) => { d.position.set(x, getTerrainHeight(x, z) - 0.05, z); d.rotation.y = r * 6.28; d.scale.set(s, s * (0.9 + r * 0.3), s); });

export const trunkGeo = (() => { // what shellfire leaves of a tree
    const g = new THREE.CylinderGeometry(0.16, 0.27, 2.6, 8, 4), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) if (p.getY(k) > 1.2) p.setY(k, p.getY(k) - noise2(k * 5.3, 2) * 1.1);
    const branch = new THREE.CylinderGeometry(0.03, 0.08, 0.9, 5); branch.rotateZ(-0.95); branch.translate(0.42, 0.25, 0);
    const other = new THREE.CylinderGeometry(0.02, 0.06, 0.6, 5); other.rotateZ(1.1); other.translate(-0.32, 0.7, 0.05);
    const m = mergeGeometries([g, branch, other]); m.computeVertexNormals(); m.translate(0, 1.2, 0); return m;
})();
export const inHole = (x, z) => [...CRATERS, ...SHELL_HOLES].some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.6);
scenery(trunkGeo, darkWoodMat, scatter(30, 900, (x, z) => Math.abs(x) < 36 && z > -19 && z < 19 && Math.abs(x) > 8 && !inHole(x, z) && clearOfHouses(x, z)), (d, [x, z, r]) => { d.position.set(x, getTerrainHeight(x, z), z); d.rotation.set((r - 0.5) * 0.35, r * 40, r > 0.82 ? 1.35 : (r - 0.4) * 0.3); d.scale.setScalar(0.7 + r * 0.6); });
scenery(new THREE.DodecahedronGeometry(0.34, 0), stoneMat, scatter(70, 900, (x, z) => Math.abs(z + 24) > 5 && clearOfHouses(x, z)), (d, [x, z, r]) => { d.position.set(x, getTerrainHeight(x, z) + 0.03, z); d.rotation.set(r * 9, r * 20, r * 5); d.scale.set(0.5 + r, 0.35 + r * 0.5, 0.5 + r * 0.8); }, false);

// Burning Craters
for (const c of CRATERS) {
    if (!c.burning) continue;
    const y = getTerrainHeight(c.x, c.z);
    fires.push({ x: c.x, y: y + 0.15, z: c.z, size: 1.15, rate: 22, smoke: 3.4 }); halo(c.x, y + 0.8, c.z, 9, HALO_FIRE, 0.55, 0.16);
    for (let i = 0; i < 5; i++) { const logMat = new THREE.MeshStandardMaterial({ color: 0x14100d, emissive: 0x5a1804, emissiveIntensity: 0.8, roughness: 1 }); bloomMats.push({ mat: logMat, low: 0.8, high: 2.6 }); const log = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 1.5 + Math.random(), 5), logMat); log.position.set(c.x + Math.cos(i * 1.3) * 0.5, y + 0.25, c.z + Math.sin(i * 1.3) * 0.5); log.rotation.set(Math.random() * 1.2 - 0.6, i * 1.3, 1.1 + Math.random() * 0.4); scene.add(log); }
}

// Mist lying in the low ground, drifting with the wind
export const mist = new PuffField(20, puffTexture, false), MIST_COLOR = new THREE.Color(0x3d5070);
for (let i = 0; i < 20; i++) { const x = (Math.random() - 0.5) * 104, z = (Math.random() - 0.5) * 104; mist.add(x, getTerrainHeight(x, z) + 1.1, z, { size: 12 + Math.random() * 11, color: MIST_COLOR, alpha: 0.15 + Math.random() * 0.1, life: Infinity, vx: 0.5 + Math.random() * 0.4, vz: 0.16, spin: (Math.random() - 0.5) * 0.03 }); }

// Observation Balloon
export const balloonAnchor = new THREE.Vector3(-32, getTerrainHeight(-32, 34), 34);
export const balloonGroup = new THREE.Group(); balloonGroup.position.set(balloonAnchor.x, balloonAnchor.y + 21, balloonAnchor.z);
export const env = new THREE.Mesh(new THREE.SphereGeometry(3.0, 14, 10), withSnow(new THREE.MeshStandardMaterial({ color: 0x7d7666, roughness: 0.82 }), 0.5, { moving: true }));
env.scale.set(0.75, 0.78, 1.85); env.castShadow = true; balloonGroup.add(env);
export const bsk = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.75, 0.85), darkWoodMat); bsk.position.set(0, -4.0, 0.4); balloonGroup.add(bsk);
scene.add(balloonGroup);
export const tetherEnd = new THREE.Vector3();
export const tetherLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([balloonAnchor, balloonGroup.position.clone()]), new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.5 }));
scene.add(tetherLine);

// Overhead WW1 Biplane (box version is the placeholder until albatrosd1.glb loads)
export const biplane = new THREE.Group();
export const plMat = new THREE.MeshStandardMaterial({ color: 0x4d5949, roughness: 0.72 });
biplane.add(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 3.3), plMat));
export const tw = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.08, 0.85), plMat); tw.position.set(0, 0.45, 0.35); biplane.add(tw);
export const bw = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 0.8), plMat); bw.position.set(0, -0.25, 0.35); biplane.add(bw);
export const prop = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 0.05), darkWoodMat); prop.position.set(0, 0, 1.68); biplane.add(prop);
biplane.position.set(-72, 42, -10); biplane.rotation.y = Math.PI * 0.42;
scene.add(biplane);
export let albatros = null;
new GLTFLoader().load('albatrosd1.glb', (gltf) => {
    const plane = createAlbatros(gltf.scene, {
        preserveEmbedded: true, decals: { cross: false }, environmentTarget // the embedded fuselage texture already has a cross
    });
    plane.root.rotation.y = -Math.PI / 2; // the model's nose is +X, the flight direction here is +Z
    biplane.clear(); biplane.add(plane.root);
    albatros = window.albatros = plane; // for the console: albatros.applyPalette(albatros.root, 'YELLOW_ACE')
}, undefined, (err) => console.warn('albatrosd1.glb could not be used, keeping the box biplane.', err));

// Snow: many small flakes, some big ones near the camera
export const SNOW_COUNT = coarsePointer ? 1200 : 1800, snowPos = new Float32Array(SNOW_COUNT * 3), snowSpd = new Float32Array(SNOW_COUNT);
for (let i = 0; i < SNOW_COUNT; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * 110; snowPos[i * 3 + 1] = Math.random() * 34; snowPos[i * 3 + 2] = (Math.random() - 0.5) * 110;
    snowSpd[i] = 1.3 + Math.random() * 2.2;
}
export const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
export const snowPoints = new THREE.Group(), flakeMat = (size, opacity) => new THREE.PointsMaterial({ color: 0xdbeafe, map: glowTexture, size, transparent: true, opacity, depthWrite: false });
export const bigFlakes = new THREE.BufferGeometry(); bigFlakes.setAttribute('position', snowGeo.attributes.position); bigFlakes.setDrawRange(0, 420);
export const snowBig = Math.min(280, Math.floor(SNOW_COUNT * 0.16));
bigFlakes.setDrawRange(0, snowBig); snowGeo.setDrawRange(snowBig, SNOW_COUNT - snowBig);
for (const p of [new THREE.Points(snowGeo, flakeMat(0.5, 1.0)), new THREE.Points(bigFlakes, flakeMat(1.05, 0.8))]) { p.frustumCulled = false; snowPoints.add(p); }
scene.add(snowPoints);


export function setFxLightScale(v) { fxLightScale = v; }
