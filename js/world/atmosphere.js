import * as THREE from 'three';
import { state } from '../core/state.js';
import { SNOW_COUNT, bloomMats, fogObj, fxLightScale, glow, hemiLight, mist, moonLight, scene, smoke, snowPoints, windowGlowMat } from './world.js';

// Five winter fronts for the five battles. Stage 1 is the light the sector already uses.
export const ATMOSPHERES = [
    null,
    { name: 'Buzlu Şafak', bg: 0x0c1421, fog: 0x101a2a, fogDensity: 0.0076, hemiSky: 0x6283b0, hemiGround: 0x1e2736, hemi: 1.0, moon: 0xbcd5f5, moonPower: 2.35, moonX: 38, moonY: 58, moonZ: 26, snow: 1, fall: 1, windX: 1.5, windZ: 0.4, gust: 0.9, windowLow: 2.3, windowHigh: 3.4, search: 42, embers: 0, mist: 0x3d5070 },
    { name: 'Tipi', bg: 0x151c24, fog: 0x6d7884, fogDensity: 0.0104, hemiSky: 0x8b97a4, hemiGround: 0x2a3138, hemi: 0.92, moon: 0xd5dde6, moonPower: 1.95, moonX: 22, moonY: 46, moonZ: 18, snow: 1, fall: 0.72, windX: 4.4, windZ: 0.15, gust: 1.6, windowLow: 2.1, windowHigh: 3.1, search: 28, embers: 0, mist: 0x8b95a0 },
    { name: 'Topçu Alacakaranlığı', bg: 0x24140f, fog: 0x3a2218, fogDensity: 0.0086, hemiSky: 0xc4784a, hemiGround: 0x12162c, hemi: 0.9, moon: 0xffb06a, moonPower: 2.25, moonX: -32, moonY: 28, moonZ: -46, snow: 0.58, fall: 0.9, windX: 1.1, windZ: -0.6, gust: 0.7, windowLow: 2.6, windowHigh: 3.7, search: 34, embers: 8, mist: 0x6a4030 },
    { name: 'Ay Baskını', bg: 0x04070e, fog: 0x07101c, fogDensity: 0.0074, hemiSky: 0x2c4068, hemiGround: 0x080c14, hemi: 0.62, moon: 0xb7ceff, moonPower: 2.95, moonX: 48, moonY: 64, moonZ: 8, snow: 0.66, fall: 0.8, windX: 0.7, windZ: 0.2, gust: 0.4, windowLow: 3.4, windowHigh: 4.8, search: 78, embers: 0, mist: 0x1c2c48 },
    { name: 'Kül ve Don', bg: 0x1a1d20, fog: 0x4a5056, fogDensity: 0.0096, hemiSky: 0x7a848c, hemiGround: 0x1a1e22, hemi: 0.78, moon: 0xe4eaee, moonPower: 3.05, moonX: 26, moonY: 74, moonZ: -20, snow: 0.8, fall: 1.2, windX: 3.6, windZ: -1.3, gust: 2.0, windowLow: 2.0, windowHigh: 3.0, search: 30, embers: 3, mist: 0x555c62 }
];

const now = {
    bg: new THREE.Color(0x0c1421), fog: new THREE.Color(0x101a2a), hemiSky: new THREE.Color(0x6283b0), hemiGround: new THREE.Color(0x1e2736),
    moon: new THREE.Color(0xbcd5f5), mist: new THREE.Color(0x3d5070), ember: new THREE.Color(0xff8a3a),
    fogDensity: 0.0076, hemi: 1, moonPower: 2.35, moonX: 38, moonY: 58, moonZ: 26,
    snow: 1, fall: 1, windX: 1.5, windZ: 0.4, gust: 0.9, windowLow: 2.3, windowHigh: 3.4, search: 42, embers: 0
};
const goal = { ...ATMOSPHERES[1] };
let blend = 1, emberDue = 0, searchSpot = null, goalStage = 1;
const from = {
    bg: new THREE.Color(), fog: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), moon: new THREE.Color(), mist: new THREE.Color(),
    fogDensity: 0.0076, hemi: 1, moonPower: 2.35, moonX: 38, moonY: 58, moonZ: 26,
    snow: 1, fall: 1, windX: 1.5, windZ: 0.4, gust: 0.9, windowLow: 2.3, windowHigh: 3.4, search: 42, embers: 0
};
function capture() {
    from.bg.copy(now.bg); from.fog.copy(now.fog); from.hemiSky.copy(now.hemiSky); from.hemiGround.copy(now.hemiGround); from.moon.copy(now.moon); from.mist.copy(now.mist);
    from.fogDensity = now.fogDensity; from.hemi = now.hemi; from.moonPower = now.moonPower; from.moonX = now.moonX; from.moonY = now.moonY; from.moonZ = now.moonZ;
    from.snow = now.snow; from.fall = now.fall; from.windX = now.windX; from.windZ = now.windZ; from.gust = now.gust;
    from.windowLow = now.windowLow; from.windowHigh = now.windowHigh; from.search = now.search; from.embers = now.embers;
}

const stageOf = (stage) => ATMOSPHERES[Math.max(1, Math.min(5, stage | 0))] || ATMOSPHERES[1];
const mix = (a, b, t) => a + (b - a) * t;

function findSearch() {
    if (searchSpot) return searchSpot;
    scene.traverse((o) => { if (!searchSpot && o.isSpotLight) searchSpot = o; });
    return searchSpot;
}

function paint() {
    scene.background.copy(now.bg);
    fogObj.color.copy(now.fog);
    if (state.weatherEnabled) scene.fog = fogObj;
    hemiLight.color.copy(now.hemiSky); hemiLight.groundColor.copy(now.hemiGround);
    hemiLight.intensity = now.hemi * fxLightScale; hemiLight.userData.baseIntensity = now.hemi;
    moonLight.color.copy(now.moon); moonLight.intensity = now.moonPower * fxLightScale; moonLight.userData.baseIntensity = now.moonPower;
    moonLight.position.set(now.moonX, now.moonY, now.moonZ);
    const spot = findSearch();
    if (spot) { spot.intensity = now.search * fxLightScale; spot.userData.baseIntensity = now.search; }
    const bloom = state.fx === 'high';
    const windows = bloomMats.find((item) => item.mat === windowGlowMat);
    if (windows) { windows.low = now.windowLow; windows.high = now.windowHigh; }
    windowGlowMat.emissiveIntensity = bloom ? now.windowHigh : now.windowLow;
    for (const field of [smoke, mist, glow]) {
        field.material.uniforms.fogDensity.value = now.fogDensity;
        field.material.uniforms.fogTint.value.copy(now.fog);
    }
    for (const flake of snowPoints.children) flake.material.opacity = 0.55 + now.snow * 0.45;
    for (const puff of mist.items) puff.color = now.mist;
}

export function setAtmosphere(stage, instant = true) {
    const next = stageOf(stage);
    goalStage = ATMOSPHERES.indexOf(next);
    Object.assign(goal, next);
    state.atmosphere = next.name;
    if (instant) {
        now.bg.setHex(next.bg); now.fog.setHex(next.fog); now.hemiSky.setHex(next.hemiSky); now.hemiGround.setHex(next.hemiGround); now.moon.setHex(next.moon); now.mist.setHex(next.mist);
        now.fogDensity = next.fogDensity; now.hemi = next.hemi; now.moonPower = next.moonPower; now.moonX = next.moonX; now.moonY = next.moonY; now.moonZ = next.moonZ;
        now.snow = next.snow; now.fall = next.fall; now.windX = next.windX; now.windZ = next.windZ; now.gust = next.gust;
        now.windowLow = next.windowLow; now.windowHigh = next.windowHigh; now.search = next.search; now.embers = next.embers;
        blend = 1; paint();
        return;
    }
    capture(); blend = 0;
}

export function beginAtmosphere(stage) { setAtmosphere(stage, (state.battleNo || 1) <= 1); }

export function atmosphereFog() { return now.fogDensity; }
export function atmosphereSnow() { return Math.max(240, Math.floor(SNOW_COUNT * now.snow)); }
export function atmosphereWind(time) {
    const gust = now.windX + Math.sin(time * 0.37) * now.gust + Math.sin(time * 1.1) * now.gust * 0.35;
    return gust;
}
export function atmosphereDrift() { return now.windZ; }
export function atmosphereFall() { return now.fall; }

export function updateAtmosphere(dt) {
    if (blend < 1) {
        blend = Math.min(1, blend + dt / 2.4);
        const t = blend * blend * (3 - 2 * blend);
        now.bg.copy(from.bg).lerp(scratchBg.setHex(goal.bg), t); now.fog.copy(from.fog).lerp(scratchFog.setHex(goal.fog), t);
        now.hemiSky.copy(from.hemiSky).lerp(scratchSky.setHex(goal.hemiSky), t); now.hemiGround.copy(from.hemiGround).lerp(scratchGround.setHex(goal.hemiGround), t);
        now.moon.copy(from.moon).lerp(scratchMoon.setHex(goal.moon), t); now.mist.copy(from.mist).lerp(scratchMist.setHex(goal.mist), t);
        now.fogDensity = mix(from.fogDensity, goal.fogDensity, t); now.hemi = mix(from.hemi, goal.hemi, t); now.moonPower = mix(from.moonPower, goal.moonPower, t);
        now.moonX = mix(from.moonX, goal.moonX, t); now.moonY = mix(from.moonY, goal.moonY, t); now.moonZ = mix(from.moonZ, goal.moonZ, t);
        now.snow = mix(from.snow, goal.snow, t); now.fall = mix(from.fall, goal.fall, t); now.windX = mix(from.windX, goal.windX, t); now.windZ = mix(from.windZ, goal.windZ, t); now.gust = mix(from.gust, goal.gust, t);
        now.windowLow = mix(from.windowLow, goal.windowLow, t); now.windowHigh = mix(from.windowHigh, goal.windowHigh, t); now.search = mix(from.search, goal.search, t); now.embers = mix(from.embers, goal.embers, t);
        if (blend >= 1) setAtmosphere(goalStage, true);
    }
    paint();
    if (now.embers > 0.4 && state.weatherEnabled) {
        emberDue += dt * now.embers;
        while (emberDue >= 1) {
            emberDue--;
            const x = state.camTarget.x + (Math.random() - 0.5) * 46, z = state.camTarget.z + (Math.random() - 0.5) * 36;
            glow.add(x, 4 + Math.random() * 8, z, { vx: now.windX * 0.4, vy: 0.4 + Math.random() * 0.5, vz: now.windZ, size: 0.08, life: 1.4 + Math.random(), color: now.ember, drag: 0.2 });
        }
    }
}

const scratchBg = new THREE.Color(), scratchFog = new THREE.Color(), scratchSky = new THREE.Color(), scratchGround = new THREE.Color(), scratchMoon = new THREE.Color(), scratchMist = new THREE.Color();
