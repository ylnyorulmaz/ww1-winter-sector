export const sfx = (() => {
    // Every sound is worked out from numbers, no recordings. Each one is baked once into a short clip while the page is idle;
    // in battle the clips are only played, so forty rifles cost little. The dice here are the sound's own: the battle never notices them.
    const RATE = 44100, HALF = 22050, AIR = 331; // speed of sound in frost, m/s (1 unit = 1 m)
    let soundSeed = 1916;
    const roll = () => { soundSeed = soundSeed + 0x6D2B79F5 | 0; let t = Math.imul(soundSeed ^ soundSeed >>> 15, 1 | soundSeed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const hiss = () => roll() * 2 - 1, vary = (v, by) => v * (1 + hiss() * by), blank = (sec, rate = RATE) => new Float32Array(Math.ceil(sec * rate));
    const level = (out, peak = 1) => { let top = 1e-6; for (const v of out) top = Math.max(top, Math.abs(v)); for (let i = 0; i < out.length; i++) out[i] *= peak / top; return out; };
    const fadeEnd = (out, n = 900) => { for (let i = 0; i < n; i++) out[out.length - 1 - i] *= i / n; return out; };

    // A shot or a burst. Three parts, as in measured gunshots: the pressure pulse (jumps up, swings below zero, over in `pulse` seconds) with its copies
    // off the ground; the burning gas, noise that grows dull faster than it grows quiet; and the thump of the moved air. `drive` squares it off like an ear or a microphone near a gun.
    function bakeBlast({ len, pulse, bright, dark, dull, quick, slow, slowShare, gas, thump, drive }) {
        const out = blank(len), [f0, f1, fall, boom] = thump, turn = 2 * Math.PI / RATE; let a = 0, b = 0, phase = 0;
        for (const [at, amp] of [[0, 1], [vary(0.0014, 0.3), 0.72], [vary(0.0042, 0.3), 0.5], [vary(0.0095, 0.3), 0.34], [vary(0.019, 0.3), 0.2]]) {
            const from = Math.floor(at * RATE), stretch = pulse * (1 + at * 18), n = Math.floor(stretch * 9 * RATE);
            for (let i = 0; i < n && from + i < out.length; i++) { const t = i / RATE / stretch; out[from + i] += 1.5 * amp * (1 - t) * Math.exp(-t); }
        }
        for (let i = 0; i < out.length; i++) {
            const t = i / RATE, cut = dark + (bright - dark) * Math.exp(-t / dull), k = 1 - Math.exp(-cut * turn), rise = Math.min(1, t / (pulse * 0.6));
            a += (hiss() - a) * k; b += (a - b) * k;
            out[i] += b * gas * (9000 / cut) ** 0.36 * rise * (Math.exp(-t / quick) * (1 - slowShare) + Math.exp(-t / slow) * slowShare);
            phase += (f1 + (f0 - f1) * Math.exp(-t / (fall * 0.35))) * turn; out[i] += boom * Math.sin(phase) * Math.exp(-t / fall) * rise;
            out[i] = Math.tanh(out[i] * drive);
        }
        return fadeEnd(level(out));
    }
    // Struck metal: a click and a set of ringing tones that do not fit together as music does. Small, thick or held parts die away at once.
    function strike(out, at, tones, hold, amp, click = 0.6, rate = RATE) {
        const from = Math.floor(at * rate);
        for (const [f, share] of tones) {
            const freq = vary(f, 0.015), fall = hold / (1 + f / 2600), w = 2 * Math.PI * freq / rate, p = roll() * 6.28, n = Math.min(out.length - from, Math.floor(fall * 7 * rate));
            for (let i = 0; i < n; i++) out[from + i] += amp * share * Math.sin(w * i + p) * Math.exp(-i / rate / fall) * Math.min(1, i / 12);
        }
        for (let i = 0, last = 0; i < 0.004 * rate && from + i < out.length; i++) { const n = hiss(); out[from + i] += amp * click * (n - last * 0.5) * Math.exp(-i / rate / 0.0009); last = n; }
    }
    // A clod, a stone, a scrape: noise between two brightness limits
    function scatter(out, at, len, low, high, amp, attack = 0.002, rate = RATE) {
        const from = Math.floor(at * rate), n = Math.min(out.length - from, Math.floor(len * 5 * rate)), k1 = 1 - Math.exp(-2 * Math.PI * high / rate), k2 = 1 - Math.exp(-2 * Math.PI * low / rate); let a = 0, b = 0;
        for (let i = 0; i < n; i++) { const t = i / rate; a += (hiss() - a) * k1; b += (a - b) * k2; out[from + i] += amp * (a - b) * Math.min(1, t / attack) * Math.exp(-t / len); }
    }
    // Earth, snow and stones coming down again: thick at first, then single clods
    function rain(out, count, from, to, amp) { for (let i = 0; i < count; i++) { const k = roll() ** 1.8, stone = roll() < 0.22; scatter(out, from + k * (to - from), stone ? 0.006 : vary(0.022, 0.5), stone ? 900 : 90, stone ? 5200 : vary(900, 0.5), amp * (0.35 + roll()) * (1 - k * 0.6) * (stone ? 0.7 : 1)); } }
    // Tumbling bullet: the whine falls as it flies off and flutters once per turn
    function whine(out, at, amp, len = 0.55 + roll() * 0.4) {
        const from = Math.floor(at * RATE), n = Math.min(out.length - from, Math.floor(len * RATE)), top = 1900 + roll() * 1900, end = 0.38 + roll() * 0.2, spin = 55 + roll() * 70; let p = 0, s = 0, w = 0;
        for (let i = 0; i < n; i++) {
            const t = i / n; w += (hiss() - w) * 0.02; p += 2 * Math.PI * top * (end + (1 - end) * Math.exp(-t * 2.6)) * (1 + w * 0.35) / RATE; s += 2 * Math.PI * spin * (1 - t * 0.5) / RATE;
            out[from + i] += amp * (Math.sin(p) + 0.3 * Math.sin(2 * p + 1) + w * 1.6) * (0.55 + 0.45 * Math.sin(s)) * Math.min(1, t * 14) * (1 - t) ** 1.7;
        }
    }
    // A man shouting: pulses of the vocal cords through five resonances of an open mouth. Shouting men sit near 270-330 Hz with the first resonance
    // up at 700-860 Hz, and the voice breaks up 30-150 times a second, which is what makes it sound strained.
    function bakeVoice({ len, pitch, vowels, rough = 0.35, breath = 0.1 }) {
        const out = blank(len), F = [0, 0, 2620, 3500, 4400], band = [110, 140, 200, 280, 380], s = F.map(() => [0, 0, 0, 0, 0]), flutter = 34 + roll() * 30; let phase = 0, drift = 0, shim = 1, rf = roll() * 6, air = 0, soft = 0, mid = 0;
        for (let i = 0; i < out.length; i++) {
            const t = i / out.length, sec = i / RATE;
            if (i % 64 === 0) {
                const q = t * (vowels.length - 1), n = Math.min(vowels.length - 2, Math.floor(q)), m = q - n, e = m * m * (3 - 2 * m);
                F[0] = vowels[n][0] + (vowels[n + 1][0] - vowels[n][0]) * e; F[1] = vowels[n][1] + (vowels[n + 1][1] - vowels[n][1]) * e;
                for (let k = 0; k < 5; k++) { const r = Math.exp(-Math.PI * band[k] / RATE); s[k][2] = 2 * r * Math.cos(2 * Math.PI * F[k] / RATE); s[k][3] = -r * r; s[k][4] = 1 - s[k][2] - s[k][3]; }
            }
            drift += (hiss() - drift) * 0.004; rf += 2 * Math.PI * flutter / RATE;
            phase += pitch * (0.78 + 0.3 * Math.sin(Math.PI * Math.min(1, t * 1.25 + 0.12)) - 0.12 * t * t) * (1 + drift * 0.9 + 0.012 * Math.sin(rf)) / RATE; if (phase >= 1) { phase -= 1; shim = 1 + hiss() * 0.16; }
            const g = phase / 0.62, cord = phase < 0.62 ? 2 * g - 3 * g * g : 0; air += (hiss() - air) * 0.5;
            let v = (cord * shim + air * breath * (phase < 0.62 ? 1.6 : 0.7)) * (1 - rough * 0.5 + rough * 0.5 * Math.sin(rf + Math.sin(rf * 0.37) * 2));
            for (const f of s) { const y = f[4] * v + f[2] * f[0] + f[3] * f[1]; f[1] = f[0]; f[0] = y; v = y; }
            soft += (v - soft) * 0.13; v = v * 0.5 + (v - soft) * 2.6; mid += (v - mid) * 0.22; v = v * 0.4 + (v - mid) * 2.4; // shouting lifts the upper part of the voice
            out[i] = v * Math.min(1, sec / 0.03) * Math.min(1, (len - sec) / 0.14) ** 1.4;
        }
        level(out); for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.8);
        return level(out);
    }
    // Loops whose end runs into their start
    function seamless(out, over) { const n = out.length - over, loop = out.slice(0, n); for (let i = 0; i < over; i++) { const k = i / over; loop[i] = out[i] * Math.sqrt(k) + out[n + i] * Math.sqrt(1 - k); } return loop; }
    // Exhaust of a slow six: every cylinder has its own strength, no two beats come quite on time. `pipe` holds the tones of the hot exhaust pipe.
    function bakeEngine({ rpm, cycles, rate, pipe, cylinders, late, spit, extra }) {
        const cycle = rate * 120 / rpm, len = Math.round(cycle * cycles), out = new Float32Array(len), n = Math.floor(rate * 0.065);
        const beats = Array.from({ length: 7 }, () => { const beat = new Float32Array(n), bend = vary(1, 0.03); for (const [f, share, die] of pipe) for (let i = 0; i < n; i++) beat[i] += share * Math.sin(2 * Math.PI * f * bend * i / rate) * Math.exp(-i / rate * die); return beat; });
        for (let b = 0; b < cycles * 6; b++) {
            const from = Math.round((b + roll() * late) * cycle / 6), amp = cylinders[b % 6] * vary(1, 0.13), beat = beats[Math.floor(roll() * 7)]; let a = 0, puff = spit; const die = Math.exp(-130 / rate);
            for (let i = 0; i < n; i++) { a += (hiss() - a) * 0.45; puff *= die; out[(from + i) % len] += amp * (beat[i] + a * puff) * Math.min(1, i / 5); }
        }
        for (let i = 0; i < len; i++) out[i] += extra(i / len * cycles, i);
        level(out); for (let i = 0; i < len; i++) out[i] = Math.tanh(out[i] * 1.7); return level(out);
    }

    const PLATE = [1, 1.59, 2.14, 2.92, 3.6, 4.35, 5.5, 6.8, 8.3], STEEL = [[0.9, 1], [1.37, 0.7], [2.18, 0.6], [2.83, 0.5], [3.9, 0.35], [5.3, 0.25]];
    const metal = (base) => STEEL.map(([k, a]) => [base * k, a]);
    // name: [how many versions, how one is made, sample rate]
    const SOUND_BOOK = {
        // .303 Lee-Enfield and 7.92 Mauser: the blast of a full-power rifle peaks near 250-320 Hz; the longer Mauser barrel lets it out a little lower and softer
        enfield: [4, () => bakeBlast({ len: 0.5, pulse: vary(0.00052, 0.08), bright: 12500, dark: 700, dull: 0.03, quick: 0.011, slow: 0.07, slowShare: 0.07, gas: 2.6, thump: [vary(300, 0.08), 150, 0.022, 0.3], drive: 1.5 })],
        mauser: [4, () => bakeBlast({ len: 0.55, pulse: vary(0.00066, 0.08), bright: 10500, dark: 560, dull: 0.034, quick: 0.013, slow: 0.08, slowShare: 0.08, gas: 2.4, thump: [vary(250, 0.08), 120, 0.024, 0.26], drive: 1.5 })],
        // A scoped rifle from a roof or a tree line: the same cartridge, a harder crack and a longer tail off the snow
        sniper: [3, () => bakeBlast({ len: 1.35, pulse: vary(0.0007, 0.06), bright: 11800, dark: 420, dull: 0.05, quick: 0.02, slow: 0.28, slowShare: 0.16, gas: 2.8, thump: [vary(210, 0.06), 78, 0.05, 0.42], drive: 1.7 })],
        // Hotchkiss in the tank: the same cartridge behind steel, so the plate answers
        hotchkiss: [3, () => { const out = bakeBlast({ len: 0.4, pulse: 0.0006, bright: 9500, dark: 650, dull: 0.026, quick: 0.01, slow: 0.05, slowShare: 0.07, gas: 2.3, thump: [260, 140, 0.02, 0.3], drive: 1.6 }); strike(out, 0.004, metal(vary(410, 0.06)), 0.035, 0.1, 0); strike(out, 0.05, metal(1150), 0.012, 0.07); return level(out); }],
        // MG 08: a rifle shot every 120 ms, with the heavy lock running back and slamming home between them
        mg08: [5, () => { const out = bakeBlast({ len: 0.34, pulse: vary(0.0007, 0.06), bright: 10500, dark: 560, dull: 0.026, quick: 0.011, slow: 0.045, slowShare: 0.08, gas: 2.4, thump: [vary(210, 0.05), 105, 0.024, 0.3], drive: 1.6 }); strike(out, vary(0.031, 0.05), metal(vary(760, 0.03)), 0.014, 0.13); strike(out, vary(0.068, 0.04), metal(vary(540, 0.03)), 0.022, 0.18); return level(out); }],
        // The bullet itself: faster than sound, a snap a quarter of a millisecond long, peak near 6 kHz
        snap: [4, () => { const out = blank(0.09), n = Math.round(vary(0.00024, 0.15) * RATE); for (const [at, amp] of [[0, 1], [vary(0.0021, 0.4), 0.45]]) for (let i = 0; i < n; i++) out[Math.floor(at * RATE) + i] += amp * (1 - 2 * i / (n - 1)); scatter(out, 0, 0.005, 2500, 12000, 0.5, 0.0003); scatter(out, 0.001, 0.02, 900, 5000, 0.12); return fadeEnd(level(out), 200); }],
        bolt: [3, () => { const out = blank(0.62), f = vary(1500, 0.1); strike(out, 0.01, metal(f), 0.008, 0.6); scatter(out, 0.05, 0.02, 900, 5000, 0.35, 0.02); strike(out, vary(0.13, 0.1), metal(f * 0.72), 0.012, 0.9); scatter(out, 0.26, 0.022, 900, 5000, 0.3, 0.02); strike(out, vary(0.34, 0.06), metal(f * 0.85), 0.01, 0.8); strike(out, vary(0.43, 0.06), metal(f * 1.1), 0.009, 1); return level(out); }],
        // 57 mm gun of the Mark I, a shortened ship's gun: a hard crack and a heavy push, later the breech and the brass case on the floor
        sixPounder: [2, () => { const out = bakeBlast({ len: 1.9, pulse: 0.0021, bright: 9500, dark: 300, dull: 0.07, quick: 0.036, slow: 0.24, slowShare: 0.1, gas: 2.7, thump: [130, 54, 0.11, 0.5], drive: 1.8 }); strike(out, 0.008, metal(230), 0.1, 0.12, 0); strike(out, 0.62, metal(520), 0.03, 0.05); for (const at of [0.95, 1.08, 1.17]) strike(out, at, [[2350, 1], [3710, 0.6], [5900, 0.4]], 0.11, 0.022, 0.3); return fadeEnd(level(out)); }],
        shellBurst: [3, () => { const out = bakeBlast({ len: 3.2, pulse: vary(0.0042, 0.1), bright: 8000, dark: 210, dull: 0.12, quick: 0.07, slow: 0.42, slowShare: 0.12, gas: 2.7, thump: [vary(95, 0.08), 40, 0.2, 0.62], drive: 1.9 }); rain(out, 90, 0.35, 2.7, 0.2); return fadeEnd(level(out)); }],
        mills: [3, () => { const out = bakeBlast({ len: 2.2, pulse: vary(0.0016, 0.1), bright: 11000, dark: 330, dull: 0.05, quick: 0.026, slow: 0.2, slowShare: 0.09, gas: 2.7, thump: [vary(150, 0.08), 64, 0.07, 0.42], drive: 1.8 }); for (let i = 0; i < 5; i++) whine(out, 0.015 + roll() * 0.05, 0.045, 0.16 + roll() * 0.2); rain(out, 46, 0.3, 1.8, 0.16); return fadeEnd(level(out)); }],
        // Guns kilometres away: the air has eaten everything but the low roll, and hills send it back
        farGuns: [3, () => { const out = blank(6.5, HALF), shots = 2 + Math.floor(roll() * 4); for (let s = 0; s < shots; s++) { const at = s * vary(0.55, 0.6), amp = 0.5 + roll() * 0.5; for (const [lag, k, soft] of [[0, 1, 0.05], [vary(0.5, 0.4), 0.5, 0.12], [vary(1.2, 0.4), 0.3, 0.25]]) { const from = Math.floor((at + lag) * HALF), low = 1 - Math.exp(-2 * Math.PI * (k === 1 ? 170 : 100) / HALF); let a = 0, b = 0, c = 0; for (let i = 0; from + i < out.length && i < 3.6 * HALF; i++) { const t = i / HALF; a += (hiss() - a) * low; b += (a - b) * low; c += (b - c) * 0.014; out[from + i] += amp * k * (b - c) * 6 * Math.min(1, t / soft) * Math.exp(-t / 0.62); } } } for (let i = 0; i < HALF * 1.5; i++) out[out.length - 1 - i] *= i / HALF / 1.5; return level(out); }, HALF],
        ricochet: [4, () => { const out = blank(1.1); scatter(out, 0, 0.004, 1500, 9000, 0.7, 0.0003); whine(out, 0.004, 0.55); return fadeEnd(level(out)); }],
        // Bullet on 8-12 mm plate: a hard dry clank with the hollow hull behind it, sometimes the bullet whines off
        armour: [6, (v) => { const out = blank(v % 3 ? 0.5 : 1.1), base = 430 + roll() * 330; strike(out, 0, PLATE.map((k, i) => [base * k, 0.5 / (1 + i * 0.22)]), 0.05, 0.8, 1.6); strike(out, 0.001, [[168, 1], [263, 0.6]], 0.05, 0.5, 0); if (v % 3 === 0) whine(out, 0.01, 0.3); return fadeEnd(level(out)); }],
        blades: [5, () => { const out = blank(0.5), base = vary(1450, 0.18); strike(out, 0, metal(base), 0.05, 0.6, 0.9); scatter(out, 0.01, 0.045, 2200, 8000, 0.3, 0.015); strike(out, vary(0.07, 0.4), metal(base * 0.81), 0.035, 0.5, 0.7); scatter(out, 0.05, 0.03, 120, 900, 1); return fadeEnd(level(out)); }],
        snow: [3, () => { const out = blank(0.14); scatter(out, 0, 0.012, 160, 2600, 1, 0.0008); scatter(out, 0.008, 0.02, 1200, 6000, 0.3, 0.006); return fadeEnd(level(out), 300); }],
        pin: [1, () => { const out = blank(0.55); scatter(out, 0, 0.012, 1800, 7000, 0.4, 0.01); strike(out, 0.03, [[3650, 1], [5480, 0.6], [8100, 0.4]], 0.06, 0.5); strike(out, 0.34, [[2280, 1], [4150, 0.7], [6600, 0.4]], 0.05, 0.6); return fadeEnd(level(out)); }],
        // Feed block open, belt dragged through, the crank pulled over twice
        loading: [1, () => { const out = blank(1.15); strike(out, 0, metal(620), 0.025, 0.7); for (let i = 0; i < 9; i++) strike(out, 0.16 + i * 0.025, metal(vary(1900, 0.1)), 0.006, 0.16); for (const at of [0.48, 0.8]) { scatter(out, at, 0.03, 500, 3200, 0.3, 0.03); strike(out, at + 0.1, metal(480), 0.024, 1); strike(out, at + 0.19, metal(690), 0.02, 0.85); } return fadeEnd(level(out)); }],
        // Hudson's "Metropolitan" officer's whistle: no pea, two pipes about 258 Hz apart blown together. They beat, and the ear hears the difference as a third, hoarse tone.
        whistle: [2, (v) => { const len = v ? 1.15 : 1.5, out = blank(len); let p = 0, q = 0, a = 0, b = 0, w = 0; for (let i = 0; i < out.length; i++) { const t = i / RATE; w += (hiss() - w) * 0.003; const blow = Math.min(1, t / 0.05) * Math.min(1, (len - t) / 0.12) * (1 + w * 1.5) * (v && t > 0.34 && t < 0.42 ? 0.12 : 1), f = 1 + (blow - 1) * 0.035; p += 2 * Math.PI * 2310 * f / RATE; q += 2 * Math.PI * 2568 * f / RATE; const n = hiss(); a += (n - a) * 0.5; b += (n - b) * 0.18; out[i] = Math.tanh(1.5 * blow * (0.55 * Math.sin(p) + 0.5 * Math.sin(q) + 0.35 * (a - b))); } return level(out); }],
        shout: [6, (v) => bakeVoice([{ len: 0.62, pitch: 290, vowels: [[700, 1190], [855, 1590], [850, 1550]] }, { len: 0.5, pitch: 305, vowels: [[745, 2010], [720, 1950], [450, 2200]] }, { len: 0.72, pitch: 265, vowels: [[600, 1150], [860, 1500], [700, 1200]], rough: 0.5 }, { len: 0.42, pitch: 320, vowels: [[855, 1590], [745, 1900]] }, { len: 0.85, pitch: 280, vowels: [[480, 1500], [855, 1590], [860, 1590], [740, 1300]], rough: 0.45 }, { len: 0.55, pitch: 250, vowels: [[700, 1200], [745, 2000]], rough: 0.55 }][v])],
        // Many men at once, each starting when he likes and with his own voice
        charge: [1, () => { const out = blank(3.4), men = [0, 1, 2, 3].map((i) => bakeVoice({ len: 1.5 + i * 0.3, pitch: 262 + i * 17, vowels: [[500, 1450], [855, 1590], [870, 1560], [860, 1500], [720, 1250]], rough: 0.4, breath: 0.16 })); for (let m = 0; m < 22; m++) { const v = men[m % 4], rate = 0.86 + roll() * 0.3, from = Math.floor(roll() ** 1.3 * 1.2 * RATE), amp = 0.3 + roll() * 0.7; for (let i = 0; i * rate < v.length - 1 && from + i < out.length; i++) { const x = i * rate, n = Math.floor(x); out[from + i] += amp * (v[n] + (v[n + 1] - v[n]) * (x - n)); } } return fadeEnd(level(out), 6000); }],
        bugle: [1, () => { const out = blank(1.1); for (const [at, f, len] of [[0, 392, 0.14], [0.13, 523.25, 0.14], [0.26, 659.25, 0.62]]) { const from = Math.floor(at * RATE); for (let i = 0; i < len * RATE; i++) { const t = i / RATE, e = Math.min(1, t / 0.025) * Math.min(1, (len - t) / 0.07) * (0.75 + 0.25 * Math.exp(-t * 5)); let v = 0; for (let h = 1; h < 11; h++) v += Math.sin(2 * Math.PI * f * h * t * (1 + 0.0006 * Math.sin(33 * t))) * Math.exp(-h * (0.95 - 0.6 * e)); out[from + i] += v * e; } } return level(out); }],
        // Daimler six of the Mark I (105 hp at 1000 rpm, no silencer, pipes straight through the roof), baked at 600 rpm and run faster or slower; underneath, the gears and the chain
        tankEngine: [1, () => bakeEngine({ rpm: 600, cycles: 22, rate: HALF, cylinders: [1, 0.82, 1.1, 0.74, 1.05, 0.88], late: 0.1, spit: 1, pipe: [[58, 0.45, 30], [131, 0.9, 38], [248, 1, 52], [415, 0.75, 70], [690, 0.5, 95], [1150, 0.25, 130]], extra: (c, i) => 0.1 * Math.sin(2 * Math.PI * 38 * c) * (1 + 0.5 * Math.sin(2 * Math.PI * c * 3)) + 0.05 * Math.sin(2 * Math.PI * 87 * c + Math.sin(2 * Math.PI * 2 * c)) + hiss() * 0.05 }), HALF],
        // Track plates falling on the rollers and the ground, snow pressed flat, now and then dry steel crying
        tracks: [1, () => { const out = blank(5.6, HALF); for (let t = 0.02; t < 5.5; t += vary(0.088, 0.25)) { strike(out, t, metal(vary(roll() < 0.5 ? 310 : 420, 0.08)), 0.03, 0.25 + roll() * 0.5, 0.5, HALF); scatter(out, t, 0.03, 90, 1400, 0.5, 0.008, HALF); } for (const at of [1.3, 3.9]) { let p = 0; const f = vary(760, 0.15), n = HALF * 0.5; for (let i = 0; i < n; i++) { p += 2 * Math.PI * (f + 60 * Math.sin(i / 1700) + hiss() * 90) / HALF; out[Math.floor(at * HALF) + i] += 0.11 * (Math.sin(p) + 0.5 * Math.sin(2.01 * p) + 0.3 * Math.sin(3.02 * p)) * Math.sin(Math.PI * i / n) ** 2; } } return level(seamless(out, HALF * 0.4)); }, HALF],
        // Albatros D.I: Mercedes D.III (or Benz Bz.III, same layout and speed), 1400 rpm, propeller straight on the crankshaft. 3 beats a turn = 70 Hz, two blades = 46.7 Hz. A ~1.8 m hot pipe, closed at the valve end, rings at 1 : 3 : 5 : 7.
        albatros: [1, () => bakeEngine({ rpm: 1400, cycles: 46, rate: HALF, cylinders: [1, 0.86, 1.06, 0.92, 1.1, 0.9], late: 0.06, spit: 1.1, pipe: [[78, 0.6, 42], [234, 1, 60], [390, 1, 75], [546, 0.75, 90], [860, 0.4, 110], [1180, 0.2, 130]], extra: (c) => { const b = 2 * Math.PI * 4 * c, chop = Math.max(0, Math.cos(b)) ** 6; return 0.35 * Math.sin(b) + 0.2 * Math.sin(2 * b + 0.6) + 0.12 * Math.sin(3 * b + 1.1) + hiss() * (0.05 + 0.3 * chop); } }), HALF],
        fire: [1, () => { const out = blank(4.5, HALF); let a = 0, b = 0; for (let i = 0; i < out.length; i++) { a += (hiss() - a) * 0.06; b += (a - b) * 0.02; out[i] = (a - b) * 0.5 * (1 + 0.4 * Math.sin(i / 3100)); } for (let i = 0; i < 70; i++) scatter(out, roll() * 4.3, 0.0015 + roll() * 0.004, 700, 6000, 0.25 + roll() ** 3 * 1.6, 0.0004, HALF); return level(seamless(out, HALF * 0.5)); }, HALF],
        // Winter night, left and right ear: wind over open snow, a thin whistle in the wire, drifting crystals, and the front that never goes quiet
        winter: [2, () => { const out = blank(15, HALF), body = [0, 0], thin = [0, 0], far = [0, 0, 0]; let pink = 0, hit = 0, drift = 0; const a = roll() * 6, b = roll() * 6; for (let i = 0; i < out.length; i++) { const t = i / HALF, gust = 0.5 + 0.28 * Math.sin(t * 0.84 + a) + 0.22 * Math.sin(t * 1.9 + b), n = hiss(); pink += (n - pink) * 0.16; const ring = (s, f, q, x) => { const w = 2 * Math.PI * f / HALF; s[0] += w * s[1]; s[1] += w * (x - s[0] - s[1] * q); return s[1]; }; drift += (n - drift) * 0.7; if (roll() < 3.2 / HALF) hit = 0.5 + roll(); hit *= 0.99975; far[0] += (hiss() * hit - far[0]) * 0.018; far[1] += (far[0] - far[1]) * 0.018; far[2] += (far[1] - far[2]) * 0.006; out[i] = ring(body, 190 + 260 * gust, 0.9, pink) * (0.35 + gust) * 0.9 + ring(thin, 620 + 420 * gust, 0.07, n) * 0.035 * gust * gust + (n - drift) * 0.05 * gust + (far[1] - far[2]) * 5; } const loop = seamless(out, HALF); let sum = 0; for (const v of loop) sum += v * v; const k = 0.16 / Math.sqrt(sum / loop.length); for (let i = 0; i < loop.length; i++) loop[i] = Math.max(-1, Math.min(1, loop[i] * k)); return loop; }, HALF],
    };
    const soundClips = {}, soundJobs = Object.keys(SOUND_BOOK).flatMap((name) => Array.from({ length: SOUND_BOOK[name][0] }, (_, v) => [name, v]));
    function bakeNextSound() { const job = soundJobs.shift(); if (!job) return false; const [name, v] = job; (soundClips[name] ??= [])[v] = SOUND_BOOK[name][1](v); return true; }
    (function bakeWhileIdle() { if (bakeNextSound()) setTimeout(bakeWhileIdle, 30); })();

    class SoundFX {
        constructor() { this.ctx = null; this.muted = false; this.ear = { x: 0, y: 24, z: 32, rx: 1, rz: 0 }; this.live = 0; this.last = {}; this.turn = {}; }
        init() {
            if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
            const AudioCtx = window.AudioContext || window.webkitAudioContext; if (!AudioCtx) return;
            while (bakeNextSound()); // whatever was not ready yet
            const ctx = this.ctx = new AudioCtx(), gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
            this.clips = {}; for (const name in soundClips) this.clips[name] = soundClips[name].map((data) => { const b = ctx.createBuffer(1, data.length, SOUND_BOOK[name][2] || RATE); b.copyToChannel(data, 0); return b; });
            // Shots, blasts and voices -> field echo -> limiter -> soft ceiling. A near blast pushes the rest down for a moment, as it does in the ear.
            const ceiling = ctx.createWaveShaper(), curve = new Float32Array(2049); for (let i = 0; i < 2049; i++) { const x = i / 1024 - 1, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36)); } ceiling.curve = curve;
            this.master = gain(1, ctx.destination); ceiling.connect(this.master);
            this.out = ctx.createDynamicsCompressor(); this.out.threshold.value = -11; this.out.knee.value = 10; this.out.ratio.value = 4; this.out.attack.value = 0.004; this.out.release.value = 0.2; const lift = gain(1.28, ceiling); this.out.connect(lift);
            const floor = ctx.createBiquadFilter(); floor.type = 'highpass'; floor.frequency.value = 34; floor.Q.value = 0.6; floor.connect(this.out); // below this no speaker plays, it would only push the limiter
            this.bed = gain(1, floor); this.shots = gain(1, floor);
            const echo = ctx.createConvolver(); echo.normalize = false; echo.buffer = this.bakeField(); this.echo = gain(1, echo); echo.connect(this.shots);

            const loop = (clip, to, at = 0) => { const s = ctx.createBufferSource(); s.buffer = clip; s.loop = true; s.connect(to); s.start(0, at); return s; };
            const placed = (clip) => { const tone = ctx.createBiquadFilter(), g = gain(0), pan = this.panner(); tone.type = 'lowpass'; tone.Q.value = 0.5; tone.frequency.value = 800; tone.connect(g); g.connect(pan); pan.connect(this.bed); return { tone, g, pan, src: loop(clip, tone) }; };
            const ears = ctx.createChannelMerger(2); this.wind = gain(0, this.bed); ears.connect(this.wind); this.clips.winter.forEach((clip, i) => { const g = gain(1); loop(clip, g, i * 5); g.connect(ears, 0, i); });
            this.engine = placed(this.clips.tankEngine[0]); this.tracks = placed(this.clips.tracks[0]); this.fire = placed(this.clips.fire[0]); this.plane = placed(this.clips.albatros[0]);
            // The plane is heard twice, straight and off the ground a few milliseconds later; as it passes over, the gap changes and the sound seems to turn
            this.bounce = ctx.createDelay(0.05); this.bounce.delayTime.value = 0.004; this.plane.src.connect(this.bounce); const back = gain(0.6, this.plane.tone); this.bounce.connect(back);
        }
        // Open snow field at night: soft snow gives little back, so the echo is late and dark. Single answers from the house and the tree line, then a roll that fades out in about two seconds.
        bakeField() {
            const sr = this.ctx.sampleRate, len = Math.floor(sr * 2.2), buf = this.ctx.createBuffer(2, len, sr);
            for (let ch = 0; ch < 2; ch++) {
                const out = buf.getChannelData(ch), walls = [[0.047, 0.5], [0.083, 0.34], [0.137, 0.55], [0.196, 0.3], [0.262, 0.42], [0.391, 0.3], [0.54, 0.2]].map(([t, a]) => [vary(t, 0.06) * sr, a * vary(1, 0.3), (0.003 + t * 0.03) * sr]); let a = 0, b = 0, c = 0, sum = 0;
                for (let i = Math.floor(sr * 0.012); i < len; i++) {
                    const t = i / sr, k = 1 - Math.exp(-2 * Math.PI * (260 + 3200 * Math.exp(-t / 0.28)) / sr); let e = 0.11 * Math.min(1, t / 0.06) * Math.exp(-t / 0.34);
                    for (const [at, amp, wide] of walls) if (i > at && i < at + wide * 6) e += amp * Math.exp(-(i - at) / wide);
                    a += (hiss() * e - a) * k; b += (a - b) * k; c += (b - c) * 900 / sr; out[i] = (b - c) * Math.min(1, (len - i) / (sr * 0.3)); sum += out[i] * out[i];
                }
                const first = buf.getChannelData(0); for (let i = 0; i < len; i++) out[i] = ch ? out[i] / Math.sqrt(sum) * 0.8 + first[i] * 0.6 : out[i] / Math.sqrt(sum); // the two ears hear partly the same echo
            }
            return buf;
        }
        panner() { if (this.ctx.createStereoPanner) return this.ctx.createStereoPanner(); const g = this.ctx.createGain(); g.pan = { value: 0, setTargetAtTime() {} }; return g; }
        // The ear hangs between the camera and the place it looks at, so zooming in brings the battle closer
        listen(camera, target, right) { const k = 0.45, e = this.ear; e.x = target.x + (camera.x - target.x) * k; e.y = target.y + (camera.y - target.y) * k; e.z = target.z + (camera.z - target.z) * k; e.rx = right.x; e.rz = right.z; }
        // What distance does: quieter, later, duller, and to one side
        hear(at) {
            if (!at) return { far: 20, gain: 1, cut: 16000, pan: 0, lag: 0 };
            const e = this.ear, dx = at.x - e.x, dy = (at.y || 0) - e.y, dz = at.z - e.z, far = Math.max(6, Math.hypot(dx, dy, dz));
            return { far, gain: Math.min(1.5, (30 / far) ** 1.15), cut: Math.min(18000, 600 + 21000 * Math.exp(-far / 42)), pan: Math.max(-0.85, Math.min(0.85, (dx * e.rx + dz * e.rz) / (far + 8) * 1.25)), lag: far / AIR };
        }
        // Plays one clip at a place. `inside`: fired within the house, so it comes out dull and boxed. `spare`: may be dropped when the field is already full of sound.
        play(name, at, { gain = 1, echo = 0.3, rate = 1, bend = 0.05, wait = 0, lag = null, inside = false, spare = false } = {}) {
            if (!this.ctx || this.muted || this.live > (spare ? 30 : 64)) return;
            const ctx = this.ctx, clips = this.clips[name], h = this.hear(at), src = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), g = ctx.createGain(), pan = this.panner(), v = gain * h.gain * (0.9 + Math.random() * 0.2) * (inside ? 0.75 : 1);
            let n = Math.floor(Math.random() * clips.length); if (clips.length > 1 && n === this.turn[name]) n = (n + 1) % clips.length; this.turn[name] = n; // never the same version twice running
            src.buffer = clips[n]; src.playbackRate.value = rate + (Math.random() * 2 - 1) * bend; tone.type = 'lowpass'; tone.Q.value = inside ? 2.2 : 0.3; tone.frequency.value = inside ? Math.min(1100, h.cut) : h.cut; g.gain.value = v; pan.pan.value = h.pan;
            src.connect(tone); tone.connect(g); g.connect(pan); pan.connect(this.shots);
            if (echo) { const s = ctx.createGain(); s.gain.value = echo * Math.min(1.8, Math.sqrt(h.far / 30)); g.connect(s); s.connect(this.echo); } // far sounds are mostly echo
            this.live++; src.onended = () => { this.live--; src.disconnect(); tone.disconnect(); g.disconnect(); pan.disconnect(); };
            src.start(ctx.currentTime + wait + (lag ?? h.lag));
        }
        tooSoon(name, gap) { if (!this.ctx || this.muted) return true; const now = this.ctx.currentTime; if (now - (this.last[name] ?? -9) < gap) return true; this.last[name] = now; return false; }
        duck(at, depth, back) { const now = this.ctx.currentTime, lag = this.hear(at).lag; for (const [bus, d] of [[this.bed, depth], [this.echo, 1]]) { bus.gain.cancelScheduledValues(now); bus.gain.setTargetAtTime(d, now + lag, 0.012); bus.gain.setTargetAtTime(1, now + lag + 0.09, back); } }
        updateContinuous(tank, plane, closing = 0) {
            if (!this.ctx) return; const now = this.ctx.currentTime, to = (p, v, s = 0.12) => p.setTargetAtTime(v, now, s);
            to(this.master.gain, this.muted ? 0 : 1, 0.03); to(this.wind.gain, 0.05, 0.4);
            const put = (s, h, gain, cut) => { to(s.g.gain, gain * h.gain); to(s.tone.frequency, Math.min(h.cut, cut)); to(s.pan.pan, h.pan); };
            if (tank) {
                const h = this.hear(tank), work = tank.alive ? Math.min(1, tank.speed / 4.4) : 0; this.revs = (this.revs ?? 0) + (work - (this.revs ?? 0)) * 0.04; // a heavy flywheel takes its time
                put(this.engine, h, tank.alive ? 0.04 + 0.05 * this.revs : 0, 750 + 2600 * this.revs); to(this.engine.src.playbackRate, tank.alive ? 0.72 + 0.8 * this.revs : 0.3, tank.alive ? 0.1 : 0.5);
                put(this.tracks, h, 0.055 * Math.min(1, work * 1.6), 5200); to(this.tracks.src.playbackRate, 0.62 + 0.55 * work); put(this.fire, h, tank.alive ? 0 : 0.09, 6000);
            }
            const h = this.hear(plane); put(this.plane, h, 0.1, 300 + 5200 * Math.exp(-h.far / 32)); to(this.plane.src.playbackRate, 1 / (1 - 0.14 * closing)); // Doppler at 175 km/h, 0.14 of the speed of sound
            to(this.bounce.delayTime, Math.max(0.0008, 2 * 1.7 * Math.min(1, Math.max(0.1, plane.y / h.far)) / AIR));
        }
        // A German bullet flies towards us faster than its own sound: first the snap of the bullet, then the bang of the rifle
        bulletPast(at, gain) { const h = this.hear(at); if (Math.random() < 0.55) this.play('snap', { x: at.x * 0.5 + this.ear.x * 0.5, y: this.ear.y * 0.6, z: at.z * 0.5 + this.ear.z * 0.5 }, { gain: gain * (0.4 + Math.random() * 0.6), echo: 0.12, bend: 0.2, lag: h.far / 820, spare: true }); }
        playRifle(at, german, inside) {
            if (this.tooSoon('rifle', 0.011)) return; this.play(german ? 'mauser' : 'enfield', at, { gain: 0.4, echo: 0.1, inside, bend: 0.07 });
            if (german && !inside) this.bulletPast(at, 0.13); if (!inside && Math.random() < 0.4) this.play('bolt', at, { gain: 0.05, echo: 0, wait: 0.42, spare: true });
        }
        playSniper(at) { this.play('sniper', at, { gain: 0.62, echo: 0.28, bend: 0.04 }); if (this.ctx && Math.random() < 0.7) this.bulletPast(at, 0.16); }
        playTankGun(at) { this.play('hotchkiss', at, { gain: 0.38, echo: 0.09 }); }
        playMachineGun(at) { this.play('mg08', at, { gain: 0.6, echo: 0.1, bend: 0.018 }); if (this.ctx && Math.random() < 0.5) this.bulletPast(at, 0.13); }
        playCannon(at) { if (!this.ctx || this.muted) return; this.play('sixPounder', at, { gain: 1.05, echo: 0.2, bend: 0.03 }); this.duck(at, 0.45, 0.35); }
        playExplosion(at, size = 1) { if (!this.ctx || this.muted) return; this.play('shellBurst', at, { gain: 1.15 * size, echo: 0.2, bend: 0.06 }); this.duck(at, 0.35, 0.5); }
        playGrenadeBlast(at, inside) { if (!this.ctx || this.muted) return; this.play('mills', at, { gain: 1.1, echo: 0.18, bend: 0.06, inside }); this.duck(at, 0.45, 0.35); }
        playDistantArtillery() { if (!this.ctx || this.muted) return; const side = Math.random() * 2 - 1; this.play('farGuns', { x: this.ear.x + side * 26, y: this.ear.y, z: this.ear.z - 30 }, { gain: 0.1, echo: 0.3, bend: 0.12 }); }
        playArmourHit(at) { if (!this.tooSoon('armour', 0.05)) this.play('armour', at, { gain: 0.34, echo: 0.08, bend: 0.1 }); }
        playRicochet(at) { if (!this.tooSoon('ricochet', 0.09)) this.play('ricochet', at, { gain: 0.13, echo: 0.25, bend: 0.14, spare: true }); }
        playSnowHit(at) { if (!this.tooSoon('snow', 0.06)) this.play('snow', at, { gain: 0.07, echo: 0, bend: 0.2, spare: true }); }
        playBayonetClash(at) { if (!this.tooSoon('blades', 0.06)) this.play('blades', at, { gain: 0.17, echo: 0.15, bend: 0.14 }); }
        playTrenchWhistle(at) { this.play('whistle', at, { gain: 0.1, echo: 0.18, bend: 0.015 }); }
        playCharge(at) { this.play('charge', at, { gain: 0.19, echo: 0.16, wait: 0.9 }); }
        playShout(at, pitch = 1, strength = 0.8) { if (!this.ctx || this.muted) return; this.play('shout', at, { gain: 0.22 * strength, echo: 0.14, rate: pitch, bend: 0.09 }); }
        playPin(at) { this.play('pin', at, { gain: 0.1, echo: 0.05 }); }
        playGunClack(at) { this.play('loading', at, { gain: 0.16, echo: 0.1, bend: 0.03 }); }
        playPromotionChime() { this.play('bugle', null, { gain: 0.13, echo: 0.25, bend: 0 }); }
    }
    return new SoundFX();
})();

