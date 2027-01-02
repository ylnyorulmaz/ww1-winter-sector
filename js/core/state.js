import * as THREE from 'three';

// Shared game context. Modules read state, units, and the scene from here.
export const ctx = {
    state: null,
    units: null,
    squads: null,
    scene: null,
    camera: null,
    renderer: null,
    get tank() { return refs.tank ? refs.tank() : null; },
    get heavyGun() { return refs.heavyGun ? refs.heavyGun() : null; },
    get ownGun() { return refs.ownGun ? refs.ownGun() : null; },
    get fieldGun() { return refs.fieldGun ? refs.fieldGun() : null; }
};

const refs = { tank: null, heavyGun: null, ownGun: null, fieldGun: null };

export function attach(partial) {
    for (const [key, value] of Object.entries(partial)) {
        if (key === 'tank' || key === 'heavyGun' || key === 'ownGun' || key === 'fieldGun') refs[key] = value;
        else ctx[key] = value;
    }
    return ctx;
}

export const ALLIED_NAMES = [
    'Arthur Pendelton', 'Thomas Miller', 'George Davies', 'William Evans', 'Harry Wright',
    'Jack Roberts', 'Edward Walker', 'Charles Hughes', 'Albert Green', 'Frederick Hall',
    'Ernest Cooper', 'Joseph Turner', 'Percy Bennett', 'Alfred Shaw', 'Sidney Clarke',
    'Herbert Lloyd', 'Walter Price', 'Leonard Foster', 'Stanley Morgan', 'Reginald Barker',
    'Cecil Ward', 'Norman Hughes', 'Ralph Jenkins', 'Archie Bell', 'Wilfred Carter',
    'Bertie Simmons', 'Frank Gibson', 'Hugh Collins', 'Cyril Watts', 'Robert Fletcher',
    'Oliver Hart', 'Samuel Briggs', 'Ned Palmer', 'Victor Shaw', 'Maurice Quinn', 'Lionel Drake',
    'Arthur Cole', 'Henry Nash', 'Philip Dunn', 'Walter Ames',
    'Harold Mercer', 'Edwin Brooks', 'Albert Finch', 'Clifford Reed', 'Sidney Marsh',
    'Raymond Cox', 'Douglas Hale', 'Kenneth Webb', 'Leslie Grant', 'Gilbert Stone'
];
export const ENEMY_NAMES = [
    'Hans Weber', 'Otto Meyer', 'Fritz Wagner', 'Karl Becker', 'Heinrich Schulz',
    'Wilhelm Hoffmann', 'Ernst Koch', 'Paul Richter', 'Max Klein', 'Lukas Wolf',
    'Josef Brandt', 'Anton Krüger', 'Emil Vogt', // the machine gun team
    'Walter Jung', 'Hermann Vogel', 'Rudolf Beck', 'Alfred Sommer', 'Bruno Keller', 'Martin Hahn',
    'Gustav Lang', 'Felix Roth', 'Erich Bauer', 'Konrad Weiss', 'Dieter Frank', 'Stefan Krause',
    'Peter Scholz', 'Andreas Kuhn', 'Michael Seidel', 'Thomas Graf', 'Jan Hartmann', 'Lothar Busch',
    'Rainer Stahl', 'Uwe Dietrich', 'Klaus Arnold', 'Bernd Lorenz', 'Helmut Sauer', 'Manfred Engel'
];
// Who they were before the war: [age, where from, trade]. The 4th Royal Fusiliers were Londoners, the 112th came from Baden. Friends (see FRIENDS) come from the same street.
export const ALLIED_LIVES = [
    [31, 'Hackney', 'matbaacı'], [19, 'Bethnal Green', 'fırıncı çırağı'], [20, 'Bethnal Green', 'gazete satıcısı'], [24, 'Poplar', 'liman işçisi'], [22, 'Poplar', 'halatçı'],
    [34, 'Hackney', 'polis memuru'], [19, 'Camden', 'kasap çırağı'], [23, 'Camden', 'arabacı'], [20, 'Lambeth', 'tiyatro ışıkçısı'], [25, 'Lambeth', 'marangoz'],
    [33, 'Stepney', 'liman ustabaşısı'], [19, 'Hoxton', 'terzi çırağı'], [22, 'Hoxton', 'terzi'], [20, 'Islington', 'sütçü'], [26, 'Islington', 'öğretmen'],
    [35, 'Stepney', 'eski denizci'], [19, 'Shoreditch', 'ayakkabı boyacısı'], [21, 'Shoreditch', 'mobilyacı'], [19, 'Southwark', 'bahçıvan yamağı'], [27, 'Southwark', 'bira fabrikası işçisi'],
    [30, 'Battersea', 'demiryolu makasçısı'], [20, 'Fulham', 'postacı'], [24, 'Fulham', 'bakkal'], [19, 'Deptford', 'tornacı çırağı'], [23, 'Deptford', 'kazancı'],
    [36, 'Battersea', 'boksör'], [19, 'Peckham', 'kitapçı çırağı'], [25, 'Peckham', 'duvarcı'], [20, 'Whitechapel', 'berber çırağı'], [22, 'Whitechapel', 'kemancı'],
    [28, 'Islington', 'fırıncı'], [21, 'Camden', 'kasap'], [23, 'Hackney', 'arabacı'], [19, 'Poplar', 'liman işçisi'], [26, 'Stepney', 'marangoz'],
    [32, 'Lambeth', 'postacı'], [27, 'Hackney', 'tornacı'], [20, 'Bethnal Green', 'çırak'], [24, 'Poplar', 'dok işçisi'], [33, 'Camden', 'arabacı'],
    [29, 'Greenwich', 'saat tamircisi'], [20, 'Woolwich', 'demirci çırağı'], [25, 'Woolwich', 'tersane işçisi'], [22, 'Bermondsey', 'derici'], [31, 'Bermondsey', 'hamal'],
    [21, 'Clapham', 'manav'], [24, 'Clapham', 'testere ustası'], [19, 'Bow', 'kibritçi'], [27, 'Bow', 'fırıncı'], [34, 'Mile End', 'tramvay vatmanı']
];
export const ENEMY_LIVES = [
    [34, 'Karlsruhe', 'ormancı'], [19, 'Freiburg', 'saatçi çırağı'], [23, 'Freiburg', 'dülger'], [20, 'Mannheim', 'fabrika işçisi'], [25, 'Mannheim', 'vinççi'],
    [32, 'Karlsruhe', 'bağcı'], [19, 'Lörrach', 'dokumacı'], [24, 'Lörrach', 'çiftçi'], [20, 'Donaueschingen', 'öğrenci'], [26, 'Donaueschingen', 'biracı'],
    [29, 'Heidelberg', 'demirci'], [22, 'Heidelberg', 'kilitçi'], [21, 'Offenburg', 'değirmenci'],
    [24, 'Karlsruhe', 'fırıncı'], [20, 'Freiburg', 'öğrenci'], [27, 'Mannheim', 'liman işçisi'], [22, 'Lörrach', 'bağcı'], [31, 'Heidelberg', 'duvarcı'], [19, 'Offenburg', 'çırak'],
    [26, 'Karlsruhe', 'makinist'], [21, 'Freiburg', 'garson'], [29, 'Mannheim', 'kaynakçı'], [23, 'Lörrach', 'dokumacı'], [33, 'Heidelberg', 'postacı'], [20, 'Offenburg', 'çiftçi'],
    [25, 'Karlsruhe', 'tesisatçı'], [22, 'Freiburg', 'saatçi'], [28, 'Mannheim', 'vinççi'], [19, 'Lörrach', 'çırak'], [30, 'Heidelberg', 'öğretmen'], [24, 'Offenburg', 'ormancı'],
    [27, 'Karlsruhe', 'kasap'], [21, 'Freiburg', 'fırıncı çırağı'], [32, 'Mannheim', 'demiryolcu'], [23, 'Lörrach', 'marangoz'], [26, 'Heidelberg', 'biracı'], [20, 'Offenburg', 'öğrenci']
];
export const FRIENDS = [5, 2, 1, 4, 3, 0, 7, 6, 9, 8]; // within a squad of ten: who grew up with whom
export const TANK_CREW = [
    { role: 'Commander', rank: 'Lt.', name: 'Reginald Vance' },
    { role: 'Driver', rank: 'Cpl.', name: 'Samuel Briggs' },
    { role: 'Left 6-pdr', rank: 'Gnr.', name: 'Henry Cooper' },
    { role: 'Right 6-pdr', rank: 'Gnr.', name: 'Walter Shaw' },
    { role: 'MG Gunner', rank: 'Pvt.', name: 'Oliver Grant' }
];

export const MAP_SIZE = 120;
export const HALF_MAP = MAP_SIZE / 2;
// Four squads of ten with fixed identity colors matching cards, minimap, and 3D rings.
export const SQUADS = [
    { no: 1, place: 'Sol kanat', rank: 1, color: 0x38bdf8, css: '#38bdf8' },
    { no: 2, place: 'Merkez', rank: 2, color: 0x4ade80, css: '#4ade80' },
    { no: 3, place: 'Sağ kanat', rank: 1, color: 0xfacc15, css: '#facc15' },
    { no: 4, place: 'İhtiyat kanat', rank: 1, color: 0xc084fc, css: '#c084fc' }
];
export const TANK_COLOR = { hex: 0xfb923c, css: '#fb923c' };
export const CAVALRY_COLOR = { hex: 0xf472b6, css: '#f472b6' };
export const CAVALRY_TROOP = [
    { name: 'Edward Cavendish', rank: 'Çvş.', rankLevel: 2, age: 29, home: 'Yorkshire', trade: 'at eğitmeni', horse: 'Bramble', coat: 0x100, exp: 2 },
    { name: 'Alistair Fraser', rank: 'Onb.', rankLevel: 1, age: 25, home: 'Edinburgh', trade: 'seyis', horse: 'Thistle', coat: 0x0e0, exp: 2 },
    { name: 'Rupert Thornton', rank: 'Süv.', rankLevel: 0, age: 22, home: 'Kent', trade: 'çiftlik kâhyası', horse: 'Copper', coat: 0x115, exp: 1 },
    { name: 'Nigel Beaumont', rank: 'Süv.', rankLevel: 0, age: 24, home: 'Devon', trade: 'nalbant', horse: 'Storm', coat: 0x0c8, exp: 1 },
    { name: 'Colin MacLeod', rank: 'Süv.', rankLevel: 0, age: 21, home: 'Sussex', trade: 'jokey çırağı', horse: 'Ash', coat: 0x0f0, exp: 1 }
];
export const RANK_BONUS = [0, 15, 25]; // extra strength of a corporal and a sergeant
export const RIFLE_RANGE = 26, RIFLE_DAMAGE = 20, RIFLE_HIT = { friendly: 0.32, enemy: 0.66 };
export const SHELL = { radius: 4.6, damage: 105, spread: 3.2, reload: 6.2 }, TANK_MG = { hit: 0.2, damage: 14 };
// Stokes mortar: drops over walls and trenches. Too close is a blind spot, and two pits is as many as the company carries.
export const MORTAR = { min: 14, max: 58, reload: 5.5, scatter: 2.2, radius: 4.5, damage: 86, pits: 2 };
export const GRENADE_RANGE = 13;
// The attackers' hand grenades (No. 5 Mills). One unit is about a metre: an average soldier of 1916 threw it 15 to 20 m, and each man went over the top with two.
export const MILLS = { range: [15, 17, 20], radius: 4.4, damage: 125, carried: 2, throwers: 3, wait: 9, runUp: 11 };

// An upright phone sees a narrow strip of the field, so it starts from higher up
export const viewStart = () => (window.innerWidth / window.innerHeight < 0.8 ? { x: -3, z: 13, zoom: 1.55 } : { x: 0, z: 12.5, zoom: 1.12 }), onTouch = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
export const ZOOM_NEAR = 0.42, ZOOM_FAR = 1.85;
export const state = {
    time: 0,
    battleNo: 1,
    pending: null,
    weatherEnabled: true,
    fx: 'high',
    paused: false,
    pauseStartedAt: 0,
    pausedMs: 0,
    keys: {},
    camTarget: new THREE.Vector3(viewStart().x, 0, viewStart().z),
    camFocusGoal: null,                     // smooth camera focus target { x, z }
    camYaw: Math.PI * 0.22,
    camZoom: viewStart().zoom,
    isCamDrag: false,
    camDragMode: 'pan',
    dragStart: { x: 0, y: 0 },
    isMarquee: false,
    marqueeStart: { x: 0, y: 0 },
    selectedUnits: new Set(),
    hoveredUnit: null, pinned: false,      // pinned: a finger opened the card, it stays until the next tap
    hoverDirty: false,
    pickedMortar: null,                     // the mortar pit the player is aiming, if any
    mouseScreen: { x: 0, y: 0 },
    bayonetCooldown: 0,
    cavalryChargeCooldown: 0,
    bombCooldown: 0, bombsLeft: 20, aimingBomb: false, aimDown: false, aimingArty: false, pickingLeader: false, pointerOnCanvas: true,
    houseGap: 0,                            // the garrison falls back into the house one man at a time
    battleEnded: false,
    phase: 'prep', phaseLeft: 0, phaseSpan: 0, phaseDeadline: 0, // FPS-independent real-time countdowns
    houseOurs: false, wave: 0, waveDue: 0, waveDeadline: 0, reservesIn: false, farmLost: 0, turnedAt: 0,
    supply: 0, building: false, tool: null, // supply points, whether the building row is open, what is being placed
    stats: { shellsFired: 0, rallies: 0 },
    lossStage: { friendly: 0, enemy: 0 },   // how many of the 50/60/70 percent steps each side has passed
    routTimer: { friendly: 0, enemy: 0 },
    grenadeGap: 0,                          // the garrison throws its grenade bundles one after another, not all at once
    moraleHudTimer: 0,
    artilleryTimer: 5.5,
    artilleryFlash: 0,
    chimneyTimer: 0,
    shake: 0,                               // camera shake left from the last blasts, 0..1
    // AI-controlled Albatros D.I air strike controller (limited 1916 ammo per battle)
    air: {
        mode: 'patrol',                     // 'patrol' | 'telegraph' | 'strike' | 'climb' | 'recon'
        ammo: { strafe: 3, flechette: 2, bomb: 2 },
        cooldown: 22,
        timer: 0,
        kind: null,                         // 'strafe' | 'flechette' | 'bomb'
        targetX: 0, targetZ: 0,
        dirX: 1, dirZ: 0.25,
        dive: 0,
        burstsDone: 0,
        nextBurstAt: 0,
        dropped: false,
        emptyNotified: false
    }
};

// Monotonic real-world milliseconds excluding paused intervals (FPS-independent)
export function realNow() {
    return (state.paused ? state.pauseStartedAt : performance.now()) - state.pausedMs;
}


export const units = [], unitHitboxes = [];
export let tankUnit = null;
export let heavyGun = null, ownGun = null;
export const squads = [];
export const cavalryUnits = [];
export let fieldGun = null;
export const mortars = [];

export function setTankUnit(v) { tankUnit = v; }
export function setHeavyGun(v) { heavyGun = v; }
export function setOwnGun(v) { ownGun = v; }
export function setFieldGun(v) { fieldGun = v; }
