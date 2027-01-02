// Shared game context. The inline battle script writes here; later modules only read.
// Nothing in this file imports game code, so the bridge cannot form a cycle.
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
