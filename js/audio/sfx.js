// =========================================================================
// 1916 WINTER SECTOR — 100% Procedural Web Audio API Sound Engine
// Zero external audio files or libraries. Layered acoustic synthesis,
// convolution winter acoustics, formant vocal synthesis, polyphony control.
// =========================================================================

export const sfx = (() => {
    const AIR = 331; // Speed of sound in freezing winter air (m/s, 1 world unit ≈ 1 m)
    const HALF = 22050;
    const MASTER_GAIN = 0.92;

    // Deterministic PRNG for baked procedural buffers (does not touch game RNG)
    let soundSeed = 1916;
    const roll = () => {
        soundSeed = (soundSeed + 0x6D2B79F5) | 0;
        let t = Math.imul(soundSeed ^ (soundSeed >>> 15), 1 | soundSeed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const hiss = () => roll() * 2 - 1;
    const vary = (v, by) => v * (1 + hiss() * by);
    const rand = (min, max) => min + Math.random() * (max - min);
    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

    // ---------------------------------------------------------------------
    // Preserved Albatros D.I (Mercedes D.III 1400 RPM) procedural engine
    // ---------------------------------------------------------------------
    function levelBuffer(out, peak = 1) {
        let top = 1e-6;
        for (let i = 0; i < out.length; i++) {
            const a = Math.abs(out[i]);
            if (a > top) top = a;
        }
        const scale = peak / top;
        for (let i = 0; i < out.length; i++) out[i] *= scale;
        return out;
    }

    function bakeAlbatrosEngine() {
        const rpm = 1400, cycles = 46, rate = HALF;
        const cylinders = [1, 0.86, 1.06, 0.92, 1.1, 0.9];
        const late = 0.06, spit = 1.1;
        const pipe = [
            [78, 0.6, 42], [234, 1, 60], [390, 1, 75],
            [546, 0.75, 90], [860, 0.4, 110], [1180, 0.2, 130]
        ];
        const cycle = (rate * 120) / rpm;
        const len = Math.round(cycle * cycles);
        const out = new Float32Array(len);
        const n = Math.floor(rate * 0.065);
        const beats = Array.from({ length: 7 }, () => {
            const beat = new Float32Array(n);
            const bend = vary(1, 0.03);
            for (const [f, share, die] of pipe) {
                for (let i = 0; i < n; i++) {
                    beat[i] += share * Math.sin((2 * Math.PI * f * bend * i) / rate) * Math.exp((-i / rate) * die);
                }
            }
            return beat;
        });
        for (let b = 0; b < cycles * 6; b++) {
            const from = Math.round(((b + roll() * late) * cycle) / 6);
            const amp = cylinders[b % 6] * vary(1, 0.13);
            const beat = beats[Math.floor(roll() * 7)];
            let a = 0, puff = spit;
            const die = Math.exp(-130 / rate);
            for (let i = 0; i < n; i++) {
                a += (hiss() - a) * 0.45;
                puff *= die;
                out[(from + i) % len] += amp * (beat[i] + a * puff) * Math.min(1, i / 5);
            }
        }
        for (let i = 0; i < len; i++) {
            const c = (i / len) * cycles;
            const b = 2 * Math.PI * 4 * c;
            const chop = Math.max(0, Math.cos(b)) ** 6;
            out[i] += 0.35 * Math.sin(b) + 0.2 * Math.sin(2 * b + 0.6) + 0.12 * Math.sin(3 * b + 1.1) + hiss() * (0.05 + 0.3 * chop);
        }
        levelBuffer(out);
        for (let i = 0; i < len; i++) out[i] = Math.tanh(out[i] * 1.7);
        return levelBuffer(out, 0.92);
    }

    // Pre-bake Albatros clip gently while idle so first click init is instant
    let albatrosData = null;
    setTimeout(() => { if (!albatrosData) albatrosData = bakeAlbatrosEngine(); }, 60);

    // ---------------------------------------------------------------------
    // Waveshaper curves & reusable noise/IR/glottal generators
    // ---------------------------------------------------------------------
    function makeSoftCeilingCurve() {
        const n = 2049, curve = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const x = (i / 1024) - 1;
            const a = Math.abs(x);
            curve[i] = Math.sign(x) * (a < 0.62 ? a : 0.62 + 0.33 * Math.tanh((a - 0.62) / 0.33));
        }
        return curve;
    }

    function makeDriveCurve(amount = 2.4) {
        const n = 1025, curve = new Float32Array(n);
        const norm = Math.tanh(amount);
        for (let i = 0; i < n; i++) {
            const x = (i / 512) - 1;
            curve[i] = Math.tanh(x * amount) / norm;
        }
        return curve;
    }

    function makeSeamless(data, overlap) {
        const len = data.length - overlap;
        const out = data.slice(0, len);
        for (let i = 0; i < overlap; i++) {
            const k = i / overlap;
            out[i] = data[i] * Math.sqrt(k) + data[len + i] * Math.sqrt(1 - k);
        }
        return out;
    }

    function createNoiseBuffers(ctx) {
        const sr = ctx.sampleRate;

        // 2.2s White noise (mono) — indexed with random offset per shot
        const whiteBuf = ctx.createBuffer(1, Math.floor(sr * 2.2), sr);
        const w = whiteBuf.getChannelData(0);
        for (let i = 0; i < w.length; i++) w[i] = hiss();

        // 4.5s Stereo uncorrelated Pink noise (seamless loop)
        const pOverlap = Math.floor(sr * 0.4);
        const pRawLen = Math.floor(sr * 4.5) + pOverlap;
        const pinkBuf = ctx.createBuffer(2, pRawLen - pOverlap, sr);
        for (let ch = 0; ch < 2; ch++) {
            const raw = new Float32Array(pRawLen);
            let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
            for (let i = 0; i < pRawLen; i++) {
                const x = hiss();
                b0 = 0.99886 * b0 + x * 0.0555179;
                b1 = 0.99332 * b1 + x * 0.0750759;
                b2 = 0.96900 * b2 + x * 0.1538520;
                b3 = 0.86650 * b3 + x * 0.3104856;
                b4 = 0.55000 * b4 + x * 0.5329522;
                b5 = -0.7616 * b5 - x * 0.0168980;
                raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11;
                b6 = x * 0.115926;
            }
            const looped = makeSeamless(raw, pOverlap);
            levelBuffer(looped, 0.85);
            pinkBuf.copyToChannel(looped, ch);
        }

        // 4.5s Stereo Brown noise (seamless loop)
        const bOverlap = Math.floor(sr * 0.4);
        const bRawLen = Math.floor(sr * 4.5) + bOverlap;
        const brownBuf = ctx.createBuffer(2, bRawLen - bOverlap, sr);
        for (let ch = 0; ch < 2; ch++) {
            const raw = new Float32Array(bRawLen);
            let last = 0;
            for (let i = 0; i < bRawLen; i++) {
                last = (last + 0.032 * hiss()) * 0.985;
                raw[i] = last;
            }
            const looped = makeSeamless(raw, bOverlap);
            levelBuffer(looped, 0.85);
            brownBuf.copyToChannel(looped, ch);
        }

        return { whiteBuf, pinkBuf, brownBuf };
    }

    // Procedural Winter Open-Field Impulse Response (1.75s stereo)
    // Snow dampens upper treble faster than frozen earth/brick walls, creating a cold,
    // crisp slap from the farmhouse/treeline followed by a dark, spacious open-air tail.
    function createWinterReverbIR(ctx) {
        const sr = ctx.sampleRate;
        const dur = 1.75;
        const len = Math.floor(sr * dur);
        const buf = ctx.createBuffer(2, len, sr);
        const preDelay = Math.floor(sr * 0.012);

        // Early reflections off frozen ground, farmhouse brick facade, distant treeline
        const reflections = [
            [0.022, 0.46, 0.004], [0.048, 0.55, 0.006], [0.086, 0.42, 0.009],
            [0.138, 0.48, 0.013], [0.205, 0.34, 0.018], [0.295, 0.26, 0.025],
            [0.420, 0.18, 0.035]
        ];

        for (let ch = 0; ch < 2; ch++) {
            const out = buf.getChannelData(ch);
            const taps = reflections.map(([t, amp, w]) => [
                Math.floor(vary(t, 0.07) * sr),
                amp * vary(1, 0.22),
                Math.max(12, Math.floor(w * sr))
            ]);
            let lp1 = 0, lp2 = 0, hp = 0, energy = 0;
            for (let i = preDelay; i < len; i++) {
                const t = (i - preDelay) / sr;
                // Cold air + snow HF absorption: cutoff falls from ~4.5 kHz to ~340 Hz
                const cut = 340 + 4200 * Math.exp(-t / 0.24);
                const k = 1 - Math.exp((-2 * Math.PI * cut) / sr);
                // Smooth diffuse open-field decay
                let env = 0.14 * Math.min(1, t / 0.045) * Math.exp(-t / 0.36);
                for (let j = 0; j < taps.length; j++) {
                    const [at, amp, w] = taps[j];
                    if (i >= at && i < at + w * 5) {
                        env += amp * Math.exp(-(i - at) / w);
                    }
                }
                const sample = hiss() * env;
                lp1 += (sample - lp1) * k;
                lp2 += (lp1 - lp2) * k;
                // Remove DC / muddy sub-bass from reverb tail
                hp += (lp2 - hp) * (140 / sr);
                const fadeOut = Math.min(1, (len - i) / (sr * 0.28));
                const v = (lp2 - hp) * fadeOut;
                out[i] = v;
                energy += v * v;
            }
            const norm = 0.88 / Math.sqrt(Math.max(1e-6, energy));
            for (let i = 0; i < len; i++) out[i] *= norm;
        }
        // Subtle stereo cross-blend so echoes feel naturally cohesive across both ears
        const L = buf.getChannelData(0), R = buf.getChannelData(1);
        for (let i = 0; i < len; i++) {
            const l = L[i], r = R[i];
            L[i] = l * 0.82 + r * 0.18;
            R[i] = r * 0.82 + l * 0.18;
        }
        return buf;
    }

    // Glottal pulse PeriodicWave (Rosenberg-inspired spectral tilt) for organic human vocals
    function createGlottalWave(ctx) {
        const harmonics = 32;
        const real = new Float32Array(harmonics);
        const imag = new Float32Array(harmonics);
        for (let n = 1; n < harmonics; n++) {
            // Warm -10 to -12 dB/oct roll-off with slight open-phase presence
            const amp = 1 / Math.pow(n, 1.22);
            const phase = n * 0.35;
            real[n] = amp * Math.sin(phase) * 0.25;
            imag[n] = amp * Math.cos(phase);
        }
        return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    }

    // ---------------------------------------------------------------------
    // Category polyphony & throttle settings
    // ---------------------------------------------------------------------
    const LIMITS = {
        rifle:    { max: 8, gap: 0.022 },
        sniper:   { max: 3, gap: 0.08 },
        mg:       { max: 6, gap: 0.042 },
        cannon:   { max: 4, gap: 0.055 },
        blast:    { max: 5, gap: 0.050 },
        mortar:   { max: 3, gap: 0.16 },
        ricochet: { max: 5, gap: 0.045 },
        impact:   { max: 5, gap: 0.050 },
        voice:    { max: 6, gap: 0.120 },
        pain:     { max: 4, gap: 0.140 },
        whistle:  { max: 2, gap: 0.380 },
        charge:   { max: 1, gap: 2.200 },
        melee:    { max: 4, gap: 0.065 },
        air:      { max: 5, gap: 0.040 },
        hoof:     { max: 4, gap: 0.075 },
        horse:    { max: 2, gap: 0.550 },
        bugle:    { max: 1, gap: 2.400 },
        far:      { max: 2, gap: 1.500 },
        ui:       { max: 3, gap: 0.040 }
    };

    const GLOBAL_SOFT_CAP = 32;
    const GLOBAL_HARD_CAP = 42;

    // ---------------------------------------------------------------------
    // Main Procedural Sound Engine Class
    // ---------------------------------------------------------------------
    class SoundFX {
        constructor() {
            this.ctx = null;
            this._muted = false;
            this._paused = false;
            this.ear = { x: 0, y: 24, z: 32, rx: 1, rz: 0 };
            this.live = 0;
            this.counts = {};
            this.last = {};
            this.revs = 0;
            this._trackStepAcc = 0;
            this._squealCD = 1.4;
            this._lastContTime = 0;
            this._ready = false;
        }

        get muted() {
            return this._muted;
        }

        set muted(val) {
            const next = !!val;
            this._muted = next;
            this._applyOutputState();
        }

        setPaused(paused) {
            const next = !!paused;
            if (this._paused === next) return;
            this._paused = next;
            if (!this.ctx || !this.master) return;
            const now = this.ctx.currentTime;
            if (next) {
                this.master.gain.cancelScheduledValues(now);
                this.master.gain.setTargetAtTime(0, now, 0.018);
                setTimeout(() => {
                    if (this._paused && this.ctx && this.ctx.state === 'running' && this.ctx.suspend) {
                        this.ctx.suspend().catch(() => {});
                    }
                }, 70);
            } else {
                const restore = () => this._applyOutputState();
                if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
                    this.ctx.resume().then(restore).catch(restore);
                } else {
                    restore();
                }
            }
        }

        _applyOutputState() {
            if (!this.ctx || !this.master) return;
            const silent = this._muted || this._paused;
            const now = this.ctx.currentTime;
            this.master.gain.cancelScheduledValues(now);
            this.master.gain.setTargetAtTime(silent ? 0 : MASTER_GAIN, now, silent ? 0.02 : 0.035);
            if (this.ambienceBus) {
                this.ambienceBus.gain.cancelScheduledValues(now);
                this.ambienceBus.gain.setTargetAtTime(silent ? 0 : 1, now, 0.025);
            }
            if (this.vehicleBus) {
                this.vehicleBus.gain.cancelScheduledValues(now);
                this.vehicleBus.gain.setTargetAtTime(silent ? 0 : 1, now, 0.025);
            }
            if (!silent && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
                this.ctx.resume().catch(() => {});
            }
        }

        init() {
            if (this.ctx) {
                if (!this._paused && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
                    this.ctx.resume().catch(() => {});
                }
                return;
            }
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;

            let ctx;
            try {
                ctx = new AudioCtx();
            } catch (e) {
                return;
            }
            this.ctx = ctx;
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});

            const gain = (v, to) => {
                const g = ctx.createGain();
                g.gain.value = v;
                if (to) g.connect(to);
                return g;
            };

            // Reusable DSP assets
            const { whiteBuf, pinkBuf, brownBuf } = createNoiseBuffers(ctx);
            this.whiteBuf = whiteBuf;
            this.pinkBuf = pinkBuf;
            this.brownBuf = brownBuf;
            this.glottalWave = createGlottalWave(ctx);
            this.warmCurve = makeDriveCurve(2.2);
            this.hardCurve = makeDriveCurve(3.6);
            this.voiceCurve = makeDriveCurve(1.85);

            // -------------------------------------------------------------
            // 1. MASTER BUS, COMPRESSOR, SAFETY LIMITER & SUB-BUSES
            // -------------------------------------------------------------
            this.master = gain(this._muted ? 0 : MASTER_GAIN, ctx.destination);

            this.softLimiter = ctx.createWaveShaper();
            this.softLimiter.curve = makeSoftCeilingCurve();
            this.softLimiter.oversample = '2x';
            this.softLimiter.connect(this.master);

            this.compressor = ctx.createDynamicsCompressor();
            this.compressor.threshold.value = -14;
            this.compressor.knee.value = 12;
            this.compressor.ratio.value = 6;
            this.compressor.attack.value = 0.003;
            this.compressor.release.value = 0.16;

            const makeup = gain(1.18, this.softLimiter);
            this.compressor.connect(makeup);

            // Preserve sub-bass punch down to 26 Hz while blocking DC rumble
            this.subHPF = ctx.createBiquadFilter();
            this.subHPF.type = 'highpass';
            this.subHPF.frequency.value = 26;
            this.subHPF.Q.value = 0.55;
            this.subHPF.connect(this.compressor);

            // Sub-buses
            this.sfxBus = gain(1.0, this.subHPF);
            this.bedDuck = gain(1.0, this.subHPF);
            this.vehicleBus = gain(this._muted ? 0 : 1.0, this.bedDuck);
            this.ambienceBus = gain(this._muted ? 0 : 1.0, this.bedDuck);

            // Voice bus with subtle outdoor intelligibility presence EQ
            this.voicePresence = ctx.createBiquadFilter();
            this.voicePresence.type = 'peaking';
            this.voicePresence.frequency.value = 2150;
            this.voicePresence.Q.value = 1.1;
            this.voicePresence.gain.value = 2.8;
            this.voiceBus = gain(1.05, this.voicePresence);
            this.voicePresence.connect(this.subHPF);

            // Procedural Winter Convolution Reverb
            this.reverbSend = gain(1.0);
            this.convolver = ctx.createConvolver();
            this.convolver.normalize = false;
            this.convolver.buffer = createWinterReverbIR(ctx);
            this.reverbHPF = ctx.createBiquadFilter();
            this.reverbHPF.type = 'highpass';
            this.reverbHPF.frequency.value = 135;
            this.reverbLPF = ctx.createBiquadFilter();
            this.reverbLPF.type = 'lowpass';
            this.reverbLPF.frequency.value = 3900;
            this.reverbReturn = gain(0.72, this.subHPF);

            this.reverbSend.connect(this.convolver);
            this.convolver.connect(this.reverbHPF);
            this.reverbHPF.connect(this.reverbLPF);
            this.reverbLPF.connect(this.reverbReturn);

            // -------------------------------------------------------------
            // 2. CONTINUOUS WINTER FRONT AMBIENCE (LFO-swept cold wind)
            // -------------------------------------------------------------
            this._initWinterAmbience();

            // -------------------------------------------------------------
            // 3. MARK I TANK PROCEDURAL ENGINE, TRACKS & WRECK FIRE
            // -------------------------------------------------------------
            this._initTankRig();

            // -------------------------------------------------------------
            // 4. PRESERVED ALBATROS D.I BIPLANE ENGINE + GROUND BOUNCE
            // -------------------------------------------------------------
            this._initAlbatrosRig();

            this._ready = true;
        }

        _safeFreq(f) {
            const maxF = this.ctx ? this.ctx.sampleRate * 0.45 : 19800;
            return clamp(f, 20, maxF);
        }

        panner() {
            if (this.ctx && this.ctx.createStereoPanner) return this.ctx.createStereoPanner();
            const g = this.ctx.createGain();
            g.pan = { value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} };
            return g;
        }

        // -----------------------------------------------------------------
        // Continuous Ambience: Slow LFO-modulated cold winter wind
        // -----------------------------------------------------------------
        _initWinterAmbience() {
            const ctx = this.ctx;
            const windGain = ctx.createGain();
            windGain.gain.value = 0.0001;
            windGain.connect(this.ambienceBus);
            this.windGain = windGain;

            // Layer A: Hollow cold open-field pink wind with slow sweeping bandpass
            const srcPink = ctx.createBufferSource();
            srcPink.buffer = this.pinkBuf;
            srcPink.loop = true;

            const bodyBPF = ctx.createBiquadFilter();
            bodyBPF.type = 'bandpass';
            bodyBPF.frequency.value = 250;
            bodyBPF.Q.value = 1.6;

            const bodyLFO = ctx.createOscillator();
            bodyLFO.type = 'sine';
            bodyLFO.frequency.value = 0.085;
            const bodyLFOGain = ctx.createGain();
            bodyLFOGain.gain.value = 115;
            bodyLFO.connect(bodyLFOGain);
            bodyLFOGain.connect(bodyBPF.frequency);

            const bodyOut = ctx.createGain();
            bodyOut.gain.value = 0.72;
            srcPink.connect(bodyBPF);
            bodyBPF.connect(bodyOut);
            bodyOut.connect(windGain);

            // Layer B: Subtle icy upper draft / barbed-wire sigh (very low, non-fatiguing)
            const wireBPF = ctx.createBiquadFilter();
            wireBPF.type = 'bandpass';
            wireBPF.frequency.value = 690;
            wireBPF.Q.value = 4.2;

            const wireLFO = ctx.createOscillator();
            wireLFO.type = 'sine';
            wireLFO.frequency.value = 0.052;
            const wireLFOGain = ctx.createGain();
            wireLFOGain.gain.value = 190;
            wireLFO.connect(wireLFOGain);
            wireLFOGain.connect(wireBPF.frequency);

            const wireOut = ctx.createGain();
            wireOut.gain.value = 0.14;
            srcPink.connect(wireBPF);
            wireBPF.connect(wireOut);
            wireOut.connect(windGain);

            // Layer C: Deep cold air bed (brown noise)
            const srcBrown = ctx.createBufferSource();
            srcBrown.buffer = this.brownBuf;
            srcBrown.loop = true;
            const bedLPF = ctx.createBiquadFilter();
            bedLPF.type = 'lowpass';
            bedLPF.frequency.value = 180;
            const bedOut = ctx.createGain();
            bedOut.gain.value = 0.45;
            srcBrown.connect(bedLPF);
            bedLPF.connect(bedOut);
            bedOut.connect(windGain);

            srcPink.start(0);
            srcBrown.start(0, 1.3);
            bodyLFO.start(0);
            wireLFO.start(0);
        }

        // -----------------------------------------------------------------
        // Continuous Mark I Tank Engine (Daimler 6-cyl) + Tracks + Wreck Fire
        // -----------------------------------------------------------------
        _initTankRig() {
            const ctx = this.ctx;

            // --- Engine: sawtooth + triangle + sub + exhaust noise + combustion LFO ---
            const engSum = ctx.createGain();
            engSum.gain.value = 0.65;

            const engSaw = ctx.createOscillator();
            engSaw.type = 'sawtooth';
            engSaw.frequency.value = 28;
            const engSawGain = ctx.createGain();
            engSawGain.gain.value = 0.42;
            engSaw.connect(engSawGain);
            engSawGain.connect(engSum);

            const engTri = ctx.createOscillator();
            engTri.type = 'triangle';
            engTri.frequency.value = 56;
            const engTriGain = ctx.createGain();
            engTriGain.gain.value = 0.36;
            engTri.connect(engTriGain);
            engTriGain.connect(engSum);

            const engSub = ctx.createOscillator();
            engSub.type = 'sine';
            engSub.frequency.value = 28;
            const engSubGain = ctx.createGain();
            engSubGain.gain.value = 0.48;
            engSub.connect(engSubGain);
            engSubGain.connect(engSum);

            // Exhaust rumble noise
            const engNoise = ctx.createBufferSource();
            engNoise.buffer = this.brownBuf;
            engNoise.loop = true;
            const engNoiseBPF = ctx.createBiquadFilter();
            engNoiseBPF.type = 'bandpass';
            engNoiseBPF.frequency.value = 170;
            engNoiseBPF.Q.value = 1.1;
            const engNoiseGain = ctx.createGain();
            engNoiseGain.gain.value = 0.55;
            engNoise.connect(engNoiseBPF);
            engNoiseBPF.connect(engNoiseGain);
            engNoiseGain.connect(engSum);

            // Warm saturation + rhythmic LFO lowpass & chug AM
            const engDrive = ctx.createWaveShaper();
            engDrive.curve = this.warmCurve;
            const engLPF = ctx.createBiquadFilter();
            engLPF.type = 'lowpass';
            engLPF.frequency.value = 165;
            engLPF.Q.value = 1.9;

            const engChug = ctx.createGain();
            engChug.gain.value = 0.78;

            const engLFO = ctx.createOscillator();
            engLFO.type = 'sine';
            engLFO.frequency.value = 5.5;
            const engLFOFreq = ctx.createGain();
            engLFOFreq.gain.value = 52;
            const engLFOAmp = ctx.createGain();
            engLFOAmp.gain.value = 0.24;
            engLFO.connect(engLFOFreq);
            engLFOFreq.connect(engLPF.frequency);
            engLFO.connect(engLFOAmp);
            engLFOAmp.connect(engChug.gain);

            const engOut = ctx.createGain();
            engOut.gain.value = 0;
            const engPan = this.panner();

            engSum.connect(engDrive);
            engDrive.connect(engLPF);
            engLPF.connect(engChug);
            engChug.connect(engOut);
            engOut.connect(engPan);
            engPan.connect(this.vehicleBus);

            engSaw.start(0);
            engTri.start(0);
            engSub.start(0);
            engNoise.start(0, 0.7);
            engLFO.start(0);

            this.tankEng = {
                saw: engSaw, tri: engTri, sub: engSub, lfo: engLFO,
                lfoFreq: engLFOFreq, lpf: engLPF, noiseBpf: engNoiseBPF,
                g: engOut, pan: engPan
            };

            // --- Continuous Track Rolling Snow/Steel Bed (clanks triggered rhythmically) ---
            const trkSrc = ctx.createBufferSource();
            trkSrc.buffer = this.pinkBuf;
            trkSrc.loop = true;
            const trkBPF = ctx.createBiquadFilter();
            trkBPF.type = 'bandpass';
            trkBPF.frequency.value = 460;
            trkBPF.Q.value = 1.15;
            const trkG = ctx.createGain();
            trkG.gain.value = 0;
            const trkPan = this.panner();
            trkSrc.connect(trkBPF);
            trkBPF.connect(trkG);
            trkG.connect(trkPan);
            trkPan.connect(this.vehicleBus);
            trkSrc.start(0, 2.1);
            this.tankTrackBed = { bpf: trkBPF, g: trkG, pan: trkPan };

            // --- Wreck Fire Continuous Roar (when Mark I is knocked out) ---
            const fireSrc = ctx.createBufferSource();
            fireSrc.buffer = this.pinkBuf;
            fireSrc.loop = true;
            const fireBPF = ctx.createBiquadFilter();
            fireBPF.type = 'bandpass';
            fireBPF.frequency.value = 380;
            fireBPF.Q.value = 0.7;
            const fireLFO = ctx.createOscillator();
            fireLFO.frequency.value = 3.2;
            const fireLFOG = ctx.createGain();
            fireLFOG.gain.value = 0.25;
            const fireMod = ctx.createGain();
            fireMod.gain.value = 0.75;
            fireLFO.connect(fireLFOG);
            fireLFOG.connect(fireMod.gain);
            const fireG = ctx.createGain();
            fireG.gain.value = 0;
            const firePan = this.panner();
            fireSrc.connect(fireBPF);
            fireBPF.connect(fireMod);
            fireMod.connect(fireG);
            fireG.connect(firePan);
            firePan.connect(this.vehicleBus);
            fireSrc.start(0, 0.5);
            fireLFO.start(0);
            this.wreckFire = { bpf: fireBPF, g: fireG, pan: firePan };
        }

        // -----------------------------------------------------------------
        // Preserved Albatros D.I Engine Rig + Ground Reflection Comb Delay
        // -----------------------------------------------------------------
        _initAlbatrosRig() {
            const ctx = this.ctx;
            if (!albatrosData) albatrosData = bakeAlbatrosEngine();
            const clip = ctx.createBuffer(1, albatrosData.length, HALF);
            clip.copyToChannel(albatrosData, 0);

            const src = ctx.createBufferSource();
            src.buffer = clip;
            src.loop = true;

            const tone = ctx.createBiquadFilter();
            tone.type = 'lowpass';
            tone.Q.value = 0.5;
            tone.frequency.value = 800;

            const g = ctx.createGain();
            g.gain.value = 0;

            const pan = this.panner();
            src.connect(tone);

            // Ground-bounce comb delay (gives authentic overhead flyby coloration)
            const bounce = ctx.createDelay(0.05);
            bounce.delayTime.value = 0.004;
            const back = ctx.createGain();
            back.gain.value = 0.55;
            src.connect(bounce);
            bounce.connect(back);
            back.connect(tone);

            tone.connect(g);
            g.connect(pan);
            pan.connect(this.vehicleBus);
            src.start(0);

            this.plane = { src, tone, g, pan, bounce };
        }

        // -----------------------------------------------------------------
        // Spatial Listener & Attenuation
        // -----------------------------------------------------------------
        listen(camera, target, right) {
            if (!camera || !target || !right) return;
            const k = 0.42;
            const e = this.ear;
            e.x = target.x + (camera.x - target.x) * k;
            e.y = target.y + (camera.y - target.y) * k;
            e.z = target.z + (camera.z - target.z) * k;
            e.rx = right.x;
            e.rz = right.z;
        }

        hear(at) {
            if (!at) {
                return { far: 18, gain: 1, cut: 17500, pan: 0, lag: 0, wetScale: 0.75 };
            }
            const e = this.ear;
            const dx = at.x - e.x;
            const dy = (at.y || 0) - e.y;
            const dz = at.z - e.z;
            const far = Math.max(5.5, Math.hypot(dx, dy, dz));
            const gain = clamp(Math.pow(25 / far, 1.08), 0.04, 1.38);
            const cut = this._safeFreq(900 + 19500 * Math.exp(-far / 48));
            const pan = clamp(((dx * e.rx + dz * e.rz) / (far + 9)) * 1.18, -0.82, 0.82);
            const lag = Math.min(0.15, Math.max(0, (far - 9) / AIR));
            const wetScale = clamp(Math.sqrt(far / 26), 0.55, 1.85);
            return { far, gain, cut, pan, lag, wetScale };
        }

        // -----------------------------------------------------------------
        // Polyphony & Throttle Gate
        // -----------------------------------------------------------------
        tooSoon(name, gap) {
            if (!this.ctx || this._muted) return true;
            const now = this.ctx.currentTime;
            if (now - (this.last[name] ?? -9) < gap) return true;
            this.last[name] = now;
            return false;
        }

        _acquire(cat, critical = false) {
            if (!this.ctx || this._muted || !this._ready) return null;
            if (typeof document !== 'undefined' && document.hidden) return null;
            const cap = critical ? GLOBAL_HARD_CAP : GLOBAL_SOFT_CAP;
            if (this.live >= cap) return null;

            const lim = LIMITS[cat] || { max: 6, gap: 0.03 };
            const now = this.ctx.currentTime;
            if (!critical && now - (this.last[cat] ?? -9) < lim.gap) return null;
            if ((this.counts[cat] || 0) >= lim.max) return null;

            this.last[cat] = now;
            this.counts[cat] = (this.counts[cat] || 0) + 1;
            this.live++;

            let released = false;
            return () => {
                if (released) return;
                released = true;
                this.live = Math.max(0, this.live - 1);
                this.counts[cat] = Math.max(0, (this.counts[cat] || 1) - 1);
            };
        }

        // Builds a spatial output channel (distance LPF -> gain -> stereo pan -> bus + reverb send)
        _spatialOut(at, { bus = null, gain = 1, reverb = 0.25, inside = false, panOffset = 0 } = {}) {
            const ctx = this.ctx;
            const h = this.hear(at);
            const dest = bus || this.sfxBus;

            const lpf = ctx.createBiquadFilter();
            lpf.type = 'lowpass';
            lpf.frequency.value = this._safeFreq(inside ? Math.min(1350, h.cut) : h.cut);
            lpf.Q.value = inside ? 1.8 : 0.45;

            const g = ctx.createGain();
            g.gain.value = Math.max(0.0001, gain * h.gain * (inside ? 0.78 : 1.0));

            const pan = this.panner();
            pan.pan.value = clamp(h.pan + panOffset, -0.9, 0.9);

            lpf.connect(g);
            g.connect(pan);
            pan.connect(dest);

            let revGain = null;
            if (reverb > 0) {
                revGain = ctx.createGain();
                revGain.gain.value = reverb * h.wetScale * (inside ? 0.55 : 1.0);
                g.connect(revGain);
                revGain.connect(this.reverbSend);
            }

            const cleanup = () => {
                try { lpf.disconnect(); } catch (_) {}
                try { g.disconnect(); } catch (_) {}
                try { pan.disconnect(); } catch (_) {}
                if (revGain) { try { revGain.disconnect(); } catch (_) {} }
            };

            return { input: lpf, h, cleanup };
        }

        _scheduleRelease(releaseFn, cleanupFn, delaySec) {
            const ms = Math.max(40, Math.ceil(delaySec * 1000) + 60);
            setTimeout(() => {
                if (cleanupFn) cleanupFn();
                if (releaseFn) releaseFn();
            }, ms);
        }

        _noiseSrc(buf, startTime, stopTime) {
            const s = this.ctx.createBufferSource();
            s.buffer = buf;
            s.loop = true;
            const offset = Math.random() * Math.max(0.1, buf.duration - 0.25);
            s.start(startTime, offset);
            s.stop(stopTime);
            return s;
        }

        duck(at, depth = 0.45, recover = 0.32) {
            if (!this.ctx || this._muted || !this.bedDuck) return;
            const now = this.ctx.currentTime;
            const lag = at ? this.hear(at).lag : 0;
            const g = this.bedDuck.gain;
            g.cancelScheduledValues(now);
            g.setTargetAtTime(clamp(depth, 0.18, 1), now + lag, 0.015);
            g.setTargetAtTime(1.0, now + lag + 0.08, recover);
        }

        // -----------------------------------------------------------------
        // Continuous Update (called every frame from main.js)
        // -----------------------------------------------------------------
        updateContinuous(tank, plane, closing = 0, dive = 0) {
            if (!this.ctx || !this._ready) return;
            const now = this.ctx.currentTime;
            const dt = this._lastContTime > 0 ? clamp(now - this._lastContTime, 0.001, 0.1) : 0.016;
            this._lastContTime = now;

            const to = (param, v, tc = 0.1) => param.setTargetAtTime(v, now, tc);
            to(this.master.gain, (this._muted || this._paused) ? 0 : MASTER_GAIN, 0.03);
            to(this.windGain.gain, (this._muted || this._paused) ? 0 : 0.062, 0.35);

            // --- Mark I Tank: Engine (idle <-> heavy load), Tracks (clank + squeal), Wreck Fire ---
            if (tank && this.tankEng) {
                const h = this.hear(tank);
                const speedNorm = tank.alive ? clamp((tank.speed || 0) / 4.4, 0, 1) : 0;
                // Heavy flywheel inertia
                this.revs += (speedNorm - this.revs) * Math.min(1, dt * 2.8);
                const r = this.revs;

                const eng = this.tankEng;
                const baseF = tank.alive ? 24 + 29 * r : 12;
                to(eng.saw.frequency, baseF, 0.12);
                to(eng.tri.frequency, baseF * 2.02, 0.12);
                to(eng.sub.frequency, baseF, 0.12);
                to(eng.lfo.frequency, 4.8 + 9.5 * r, 0.14);
                to(eng.lfoFreq.gain, 42 + 85 * r, 0.14);
                to(eng.lpf.frequency, Math.min(h.cut, 145 + 310 * r), 0.12);
                to(eng.noiseBpf.frequency, 145 + 220 * r, 0.12);
                to(eng.g.gain, tank.alive ? (0.048 + 0.072 * r) * h.gain : 0, tank.alive ? 0.12 : 0.45);
                to(eng.pan.pan, h.pan, 0.08);

                // Tracks rolling snow bed + rhythmic metallic track clanks & occasional dry steel squeal
                const rolling = tank.alive && speedNorm > 0.06 ? clamp(speedNorm * 1.35, 0, 1) : 0;
                to(this.tankTrackBed.g.gain, rolling * 0.052 * h.gain, 0.1);
                to(this.tankTrackBed.bpf.frequency, Math.min(h.cut, 360 + 520 * rolling), 0.1);
                to(this.tankTrackBed.pan.pan, h.pan, 0.08);

                if (rolling > 0.08 && !this._muted && !this._paused && !(typeof document !== 'undefined' && document.hidden)) {
                    // Track link hit rate scales directly with tank speed
                    const stepRate = 3.6 + 6.4 * speedNorm;
                    this._trackStepAcc += dt * stepRate;
                    if (this._trackStepAcc >= 1) {
                        this._trackStepAcc -= 1;
                        if (h.far < 72) this._triggerTrackClank(tank, rolling);
                    }
                    this._squealCD -= dt;
                    if (this._squealCD <= 0) {
                        this._squealCD = rand(1.6, 3.8);
                        if (h.far < 56 && Math.random() < 0.72) this._triggerTrackSqueal(tank, rolling);
                    }
                } else {
                    this._trackStepAcc = 0;
                }

                // Burning wreck fire if knocked out
                to(this.wreckFire.g.gain, tank.alive ? 0 : 0.075 * h.gain, 0.25);
                to(this.wreckFire.bpf.frequency, Math.min(h.cut, 420), 0.15);
                to(this.wreckFire.pan.pan, h.pan, 0.08);
            } else if (this.tankEng) {
                to(this.tankEng.g.gain, 0, 0.2);
                to(this.tankTrackBed.g.gain, 0, 0.15);
                to(this.wreckFire.g.gain, 0, 0.2);
            }

            // --- Preserved Albatros D.I Biplane (Balanced mix + Doppler + Dive RPM + Ground Bounce) ---
            if (plane && this.plane) {
                const h = this.hear(plane);
                const dv = clamp(dive || 0, 0, 1);
                const planeGain = 0.092 * (1 + dv * 0.55) * h.gain;
                const baseRate = 1 / (1 - 0.14 * clamp(closing, -1, 1));
                to(this.plane.g.gain, planeGain, 0.12);
                to(this.plane.tone.frequency, Math.min(h.cut, 320 + 5000 * Math.exp(-h.far / 34) + dv * 1850), 0.12);
                to(this.plane.pan.pan, h.pan, 0.08);
                to(this.plane.src.playbackRate, baseRate * (1 + dv * 0.34), 0.1);
                to(this.plane.bounce.delayTime, clamp((2 * 1.7 * clamp(plane.y / h.far, 0.1, 1)) / AIR, 0.0008, 0.045), 0.1);
            }
        }

        // Single metallic Mark I track plate clank (high-Q bandpass steel strikes + snow crunch)
        _triggerTrackClank(at, intensity) {
            const ctx = this.ctx;
            const h = this.hear(at);
            if (h.gain < 0.08 || this.live > GLOBAL_SOFT_CAP) return;
            const t0 = ctx.currentTime + 0.005;
            const dur = 0.095;

            const pan = this.panner();
            pan.pan.value = h.pan;
            const out = ctx.createGain();
            out.gain.value = 0.085 * intensity * h.gain * rand(0.75, 1.25);
            out.connect(pan);
            pan.connect(this.vehicleBus);

            // High-Q metallic strike 1 (heavy iron track shoe)
            const n1 = this._noiseSrc(this.whiteBuf, t0, t0 + dur);
            const bp1 = ctx.createBiquadFilter();
            bp1.type = 'bandpass';
            bp1.frequency.value = this._safeFreq(rand(340, 560));
            bp1.Q.value = 9.5;
            const g1 = ctx.createGain();
            g1.gain.setValueAtTime(0.001, t0);
            g1.gain.linearRampToValueAtTime(1.0, t0 + 0.003);
            g1.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
            n1.connect(bp1); bp1.connect(g1); g1.connect(out);

            // High-Q metallic strike 2 (pin / sprocket rattle)
            const n2 = this._noiseSrc(this.whiteBuf, t0, t0 + dur);
            const bp2 = ctx.createBiquadFilter();
            bp2.type = 'bandpass';
            bp2.frequency.value = this._safeFreq(rand(1550, 2750));
            bp2.Q.value = 12;
            const g2 = ctx.createGain();
            g2.gain.setValueAtTime(0.001, t0);
            g2.gain.linearRampToValueAtTime(0.55, t0 + 0.002);
            g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.045);
            n2.connect(bp2); bp2.connect(g2); g2.connect(out);

            this._scheduleRelease(null, () => {
                try { out.disconnect(); pan.disconnect(); } catch (_) {}
            }, dur + 0.03);
        }

        // Occasional dry 1916 steel track squeal / groan while Mark I rolls
        _triggerTrackSqueal(at, intensity) {
            const ctx = this.ctx;
            const h = this.hear(at);
            if (h.gain < 0.1 || this.live > GLOBAL_SOFT_CAP) return;
            const t0 = ctx.currentTime + 0.01;
            const dur = rand(0.32, 0.58);

            const pan = this.panner();
            pan.pan.value = h.pan;
            const out = ctx.createGain();
            out.gain.setValueAtTime(0.0001, t0);
            out.gain.linearRampToValueAtTime(0.026 * intensity * h.gain, t0 + dur * 0.35);
            out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
            out.connect(pan);
            pan.connect(this.vehicleBus);

            const base = rand(680, 1180);
            const osc = ctx.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(base, t0);
            osc.frequency.linearRampToValueAtTime(base * rand(0.91, 1.09), t0 + dur);

            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = this._safeFreq(base * 1.5);
            bp.Q.value = 14;

            osc.connect(bp);
            bp.connect(out);
            osc.start(t0);
            osc.stop(t0 + dur + 0.02);

            this._scheduleRelease(null, () => {
                try { out.disconnect(); pan.disconnect(); } catch (_) {}
            }, dur + 0.05);
        }

        // =================================================================
        // 2. LAYERED WEAPON & EXPLOSION SYNTHESIS (Transient + Body + Tail)
        // =================================================================

        // Infantry Rifle: .303 Lee-Enfield (Allied) vs 7.92mm Gewehr 98 (German)
        playRifle(at, german = false, inside = false) {
            const release = this._acquire('rifle');
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.92, 1.08);
            const jitter = rand(0, 0.008);
            const sp = this._spatialOut(at, {
                gain: german ? 0.56 : 0.58,
                reverb: inside ? 0.22 : 0.42,
                inside
            });
            const t0 = ctx.currentTime + sp.h.lag + jitter;
            const totalDur = 0.38;

            // Subtle warm saturation on rifle bus for realistic punch
            const shaper = ctx.createWaveShaper();
            shaper.curve = this.warmCurve;
            shaper.connect(sp.input);

            // Layer 1: Supersonic muzzle crack (bandpass + high-snap noise, fast decay)
            const crackSrc = this._noiseSrc(this.whiteBuf, t0, t0 + 0.06);
            const crackBP = ctx.createBiquadFilter();
            crackBP.type = 'bandpass';
            crackBP.frequency.setValueAtTime(this._safeFreq((german ? 2450 : 3150) * pVar), t0);
            crackBP.frequency.exponentialRampToValueAtTime(this._safeFreq(780 * pVar), t0 + 0.045);
            crackBP.Q.value = 1.05;
            const crackG = ctx.createGain();
            crackG.gain.setValueAtTime(0.001, t0);
            crackG.gain.linearRampToValueAtTime(0.95, t0 + 0.0015);
            crackG.gain.exponentialRampToValueAtTime(0.001, t0 + (german ? 0.036 : 0.028));
            crackSrc.connect(crackBP); crackBP.connect(crackG); crackG.connect(shaper);

            // Layer 2: Chesty body thump (180 Hz -> 55 Hz rapid pitch-drop sine/triangle)
            const bodyOsc = ctx.createOscillator();
            bodyOsc.type = 'triangle';
            const fStart = (german ? 168 : 186) * pVar;
            const fEnd = (german ? 49 : 56) * pVar;
            bodyOsc.frequency.setValueAtTime(fStart, t0);
            bodyOsc.frequency.exponentialRampToValueAtTime(fEnd, t0 + 0.062);
            const bodyG = ctx.createGain();
            bodyG.gain.setValueAtTime(0.001, t0);
            bodyG.gain.linearRampToValueAtTime(0.88, t0 + 0.002);
            bodyG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.095);
            bodyOsc.connect(bodyG); bodyG.connect(shaper);
            bodyOsc.start(t0); bodyOsc.stop(t0 + 0.11);

            // Sub reinforcement sine for weight
            const subOsc = ctx.createOscillator();
            subOsc.type = 'sine';
            subOsc.frequency.setValueAtTime(fStart * 0.85, t0);
            subOsc.frequency.exponentialRampToValueAtTime(fEnd * 0.9, t0 + 0.075);
            const subG = ctx.createGain();
            subG.gain.setValueAtTime(0.001, t0);
            subG.gain.linearRampToValueAtTime(0.45, t0 + 0.003);
            subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
            subOsc.connect(subG); subG.connect(shaper);
            subOsc.start(t0); subOsc.stop(t0 + 0.12);

            // Layer 3: Expanding powder gas & snowy field tail
            const tailSrc = this._noiseSrc(this.pinkBuf, t0, t0 + totalDur);
            const tailLP = ctx.createBiquadFilter();
            tailLP.type = 'lowpass';
            tailLP.frequency.setValueAtTime(this._safeFreq((inside ? 1250 : 2100) * pVar), t0);
            tailLP.frequency.exponentialRampToValueAtTime(220, t0 + 0.28);
            const tailG = ctx.createGain();
            tailG.gain.setValueAtTime(0.001, t0);
            tailG.gain.linearRampToValueAtTime(0.55, t0 + 0.006);
            tailG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.31);
            tailSrc.connect(tailLP); tailLP.connect(tailG); tailG.connect(shaper);

            this._scheduleRelease(release, () => {
                try { shaper.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.05);

            // Supersonic bullet snap passing near player for German rifle fire
            if (german && !inside && Math.random() < 0.42) {
                this._playBulletSnap(at, 0.16);
            }
            // Occasional crisp bolt-action cycle
            if (!inside && Math.random() < 0.28 && sp.h.far < 42) {
                this._playBoltCycle(at, sp.h.lag + 0.42);
            }
        }

        // Scoped rifle from a roof or tree line: a harder crack and a longer tail off the snow
        playSniper(at) {
            const release = this._acquire('sniper', true);
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.94, 1.06);
            const sp = this._spatialOut(at, { gain: 0.78, reverb: 0.62, inside: false });
            const t0 = ctx.currentTime + sp.h.lag;
            const totalDur = 0.95;

            const shaper = ctx.createWaveShaper();
            shaper.curve = this.warmCurve;
            shaper.connect(sp.input);

            const crackSrc = this._noiseSrc(this.whiteBuf, t0, t0 + 0.08);
            const crackBP = ctx.createBiquadFilter();
            crackBP.type = 'bandpass';
            crackBP.frequency.setValueAtTime(this._safeFreq(2680 * pVar), t0);
            crackBP.frequency.exponentialRampToValueAtTime(this._safeFreq(640 * pVar), t0 + 0.06);
            crackBP.Q.value = 1.15;
            const crackG = ctx.createGain();
            crackG.gain.setValueAtTime(0.001, t0);
            crackG.gain.linearRampToValueAtTime(1.05, t0 + 0.0014);
            crackG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05);
            crackSrc.connect(crackBP); crackBP.connect(crackG); crackG.connect(shaper);

            const bodyOsc = ctx.createOscillator();
            bodyOsc.type = 'triangle';
            bodyOsc.frequency.setValueAtTime(148 * pVar, t0);
            bodyOsc.frequency.exponentialRampToValueAtTime(42 * pVar, t0 + 0.09);
            const bodyG = ctx.createGain();
            bodyG.gain.setValueAtTime(0.001, t0);
            bodyG.gain.linearRampToValueAtTime(1.0, t0 + 0.002);
            bodyG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
            bodyOsc.connect(bodyG); bodyG.connect(shaper);
            bodyOsc.start(t0); bodyOsc.stop(t0 + 0.18);

            const tailSrc = this._noiseSrc(this.pinkBuf, t0, t0 + totalDur);
            const tailLP = ctx.createBiquadFilter();
            tailLP.type = 'lowpass';
            tailLP.frequency.setValueAtTime(this._safeFreq(1800 * pVar), t0);
            tailLP.frequency.exponentialRampToValueAtTime(160, t0 + 0.7);
            const tailG = ctx.createGain();
            tailG.gain.setValueAtTime(0.001, t0);
            tailG.gain.linearRampToValueAtTime(0.62, t0 + 0.008);
            tailG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.88);
            tailSrc.connect(tailLP); tailLP.connect(tailG); tailG.connect(shaper);

            this._scheduleRelease(release, () => {
                try { shaper.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.08);

            if (Math.random() < 0.7) this._playBulletSnap(at, 0.2);
            if (sp.h.far < 48) this._playBoltCycle(at, sp.h.lag + 0.55);
        }

        // Supersonic bullet snap passing through cold air
        _playBulletSnap(at, gain = 0.16) {
            if (!this.ctx || this._muted || this.live >= GLOBAL_SOFT_CAP) return;
            const ctx = this.ctx;
            const mid = {
                x: at.x * 0.45 + this.ear.x * 0.55,
                y: this.ear.y * 0.55,
                z: at.z * 0.45 + this.ear.z * 0.55
            };
            const sp = this._spatialOut(mid, { gain: gain * rand(0.6, 1.1), reverb: 0.16 });
            const t0 = ctx.currentTime + Math.min(0.06, this.hear(at).far / 820);
            const dur = 0.055;

            const src = this._noiseSrc(this.whiteBuf, t0, t0 + dur);
            const hp = ctx.createBiquadFilter();
            hp.type = 'bandpass';
            hp.frequency.value = this._safeFreq(rand(3800, 6400));
            hp.Q.value = 1.4;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.001, t0);
            g.gain.linearRampToValueAtTime(1.0, t0 + 0.001);
            g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.032);
            src.connect(hp); hp.connect(g); g.connect(sp.input);

            this._scheduleRelease(null, sp.cleanup, dur + 0.1);
        }

        // Subtle metallic rifle bolt pull & push
        _playBoltCycle(at, wait) {
            if (!this.ctx || this._muted || this.live >= GLOBAL_SOFT_CAP) return;
            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: 0.065, reverb: 0.05 });
            const t0 = ctx.currentTime + wait;
            const freqs = [1650, 1220, 1480];
            const times = [0, 0.11, 0.24];
            for (let i = 0; i < 3; i++) {
                const ts = t0 + times[i] + rand(0, 0.015);
                const s = this._noiseSrc(this.whiteBuf, ts, ts + 0.025);
                const bp = ctx.createBiquadFilter();
                bp.type = 'bandpass';
                bp.frequency.value = this._safeFreq(freqs[i] * rand(0.92, 1.08));
                bp.Q.value = 10;
                const g = ctx.createGain();
                g.gain.setValueAtTime(0.001, ts);
                g.gain.linearRampToValueAtTime(0.8, ts + 0.002);
                g.gain.exponentialRampToValueAtTime(0.001, ts + 0.02);
                s.connect(bp); bp.connect(g); g.connect(sp.input);
            }
            this._scheduleRelease(null, sp.cleanup, wait + 0.35);
        }

        // Heavy Machine Guns: MG 08 (German, deeper/faster lock) vs Vickers (British, chunky/mechanical)
        playMachineGun(at, isVickers = false) {
            const release = this._acquire('mg');
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.96, 1.04); // Machine guns have tighter mechanical consistency than rifles
            const sp = this._spatialOut(at, {
                gain: isVickers ? 0.64 : 0.68,
                reverb: isVickers ? 0.34 : 0.38
            });
            const t0 = ctx.currentTime + sp.h.lag + rand(0, 0.004);
            const totalDur = 0.26;

            const drive = ctx.createWaveShaper();
            drive.curve = this.hardCurve;
            drive.connect(sp.input);

            // Layer 1: Heavy muffled water-jacket muzzle bark
            const barkSrc = this._noiseSrc(this.whiteBuf, t0, t0 + 0.07);
            const barkBP = ctx.createBiquadFilter();
            barkBP.type = 'bandpass';
            barkBP.frequency.setValueAtTime(this._safeFreq((isVickers ? 2350 : 1850) * pVar), t0);
            barkBP.frequency.exponentialRampToValueAtTime(520, t0 + 0.055);
            barkBP.Q.value = isVickers ? 1.25 : 0.95;
            const barkG = ctx.createGain();
            barkG.gain.setValueAtTime(0.001, t0);
            barkG.gain.linearRampToValueAtTime(0.88, t0 + 0.0018);
            barkG.gain.exponentialRampToValueAtTime(0.001, t0 + (isVickers ? 0.042 : 0.048));
            barkSrc.connect(barkBP); barkBP.connect(barkG); barkG.connect(drive);

            // Layer 2: Deep chesty cyclic body thump (distinct MG 08 vs Vickers tone)
            const bodyOsc = ctx.createOscillator();
            bodyOsc.type = 'triangle';
            bodyOsc.frequency.setValueAtTime((isVickers ? 174 : 148) * pVar, t0);
            bodyOsc.frequency.exponentialRampToValueAtTime((isVickers ? 58 : 45) * pVar, t0 + 0.055);
            const bodyG = ctx.createGain();
            bodyG.gain.setValueAtTime(0.001, t0);
            bodyG.gain.linearRampToValueAtTime(isVickers ? 0.92 : 1.02, t0 + 0.002);
            bodyG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.088);
            bodyOsc.connect(bodyG); bodyG.connect(drive);
            bodyOsc.start(t0); bodyOsc.stop(t0 + 0.1);

            // Low-mid water-jacket hollow resonance
            const midSrc = this._noiseSrc(this.pinkBuf, t0, t0 + 0.16);
            const midBP = ctx.createBiquadFilter();
            midBP.type = 'bandpass';
            midBP.frequency.value = this._safeFreq((isVickers ? 480 : 310) * pVar);
            midBP.Q.value = isVickers ? 2.2 : 1.4;
            const midG = ctx.createGain();
            midG.gain.setValueAtTime(0.001, t0);
            midG.gain.linearRampToValueAtTime(0.68, t0 + 0.004);
            midG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
            midSrc.connect(midBP); midBP.connect(midG); midG.connect(drive);

            // Layer 3: Mechanical lock & belt-feed clack (separates MG cleanly from rifles!)
            const lock1T = t0 + (isVickers ? 0.017 : 0.021);
            const lock2T = t0 + (isVickers ? 0.056 : 0.050);
            const lockAmp = isVickers ? 0.44 : 0.34;
            for (const [lt, lf, q] of [
                [lock1T, isVickers ? 1480 : 1040, 9.5],
                [lock2T, isVickers ? 820 : 620, 8.0]
            ]) {
                const ls = this._noiseSrc(this.whiteBuf, lt, lt + 0.028);
                const lbp = ctx.createBiquadFilter();
                lbp.type = 'bandpass';
                lbp.frequency.value = this._safeFreq(lf * pVar);
                lbp.Q.value = q;
                const lg = ctx.createGain();
                lg.gain.setValueAtTime(0.001, lt);
                lg.gain.linearRampToValueAtTime(lockAmp, lt + 0.0015);
                lg.gain.exponentialRampToValueAtTime(0.001, lt + 0.024);
                ls.connect(lbp); lbp.connect(lg); lg.connect(sp.input);
            }

            this._scheduleRelease(release, () => {
                try { drive.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.04);

            if (!isVickers && Math.random() < 0.38) {
                this._playBulletSnap(at, 0.15);
            }
        }

        // Tank Hotchkiss Machine Gun (muffled inside steel sponson)
        playTankGun(at) {
            const release = this._acquire('mg');
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.95, 1.05);
            const sp = this._spatialOut(at, { gain: 0.48, reverb: 0.24 });
            const t0 = ctx.currentTime + sp.h.lag;
            const dur = 0.22;

            // Armored muffled blast
            const n = this._noiseSrc(this.pinkBuf, t0, t0 + 0.14);
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.setValueAtTime(this._safeFreq(1950 * pVar), t0);
            lp.frequency.exponentialRampToValueAtTime(320, t0 + 0.11);
            const ng = ctx.createGain();
            ng.gain.setValueAtTime(0.001, t0);
            ng.gain.linearRampToValueAtTime(0.85, t0 + 0.002);
            ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
            n.connect(lp); lp.connect(ng); ng.connect(sp.input);

            // Body thump
            const osc = ctx.createOscillator();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(190 * pVar, t0);
            osc.frequency.exponentialRampToValueAtTime(64 * pVar, t0 + 0.05);
            const og = ctx.createGain();
            og.gain.setValueAtTime(0.001, t0);
            og.gain.linearRampToValueAtTime(0.75, t0 + 0.002);
            og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);
            osc.connect(og); og.connect(sp.input);
            osc.start(t0); osc.stop(t0 + 0.09);

            // Sponson armor steel answer
            const ping = ctx.createOscillator();
            ping.type = 'sine';
            ping.frequency.value = 435 * pVar;
            const pg = ctx.createGain();
            pg.gain.setValueAtTime(0.001, t0 + 0.004);
            pg.gain.linearRampToValueAtTime(0.22, t0 + 0.007);
            pg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
            ping.connect(pg); pg.connect(sp.input);
            ping.start(t0 + 0.004); ping.stop(t0 + 0.075);

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + dur);
        }

        // Mark I 6-Pounder Naval Cannon (and German 77mm Field Gun when isFieldGun = true)
        playCannon(at, isFieldGun = false) {
            const release = this._acquire('cannon', true);
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.95, 1.05);
            const sp = this._spatialOut(at, {
                gain: isFieldGun ? 1.08 : 1.15,
                reverb: 0.58
            });
            const t0 = ctx.currentTime + sp.h.lag;
            const totalDur = 1.45;

            const drive = ctx.createWaveShaper();
            drive.curve = this.hardCurve;
            drive.connect(sp.input);

            // Layer 1: Explosive muzzle shock transient
            const crackSrc = this._noiseSrc(this.whiteBuf, t0, t0 + 0.14);
            const crackBP = ctx.createBiquadFilter();
            crackBP.type = 'bandpass';
            crackBP.frequency.setValueAtTime(this._safeFreq((isFieldGun ? 2100 : 1750) * pVar), t0);
            crackBP.frequency.exponentialRampToValueAtTime(280, t0 + 0.11);
            crackBP.Q.value = 0.7;
            const crackG = ctx.createGain();
            crackG.gain.setValueAtTime(0.001, t0);
            crackG.gain.linearRampToValueAtTime(1.05, t0 + 0.002);
            crackG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
            crackSrc.connect(crackBP); crackBP.connect(crackG); crackG.connect(drive);

            // Layer 2: Massive chest-thumping sub-bass punch (110 Hz -> 28 Hz)
            const sub = ctx.createOscillator();
            sub.type = 'sine';
            sub.frequency.setValueAtTime((isFieldGun ? 122 : 110) * pVar, t0);
            sub.frequency.exponentialRampToValueAtTime(28 * pVar, t0 + 0.25);
            const subG = ctx.createGain();
            subG.gain.setValueAtTime(0.001, t0);
            subG.gain.linearRampToValueAtTime(1.1, t0 + 0.005);
            subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.44);
            sub.connect(subG); subG.connect(sp.input); // Keep pure sub clean before waveshaper!
            sub.start(t0); sub.stop(t0 + 0.46);

            // Warm low-mid punch harmonic (so sub hits hard on laptops/phones too)
            const punch = ctx.createOscillator();
            punch.type = 'triangle';
            punch.frequency.setValueAtTime(215 * pVar, t0);
            punch.frequency.exponentialRampToValueAtTime(48 * pVar, t0 + 0.16);
            const punchG = ctx.createGain();
            punchG.gain.setValueAtTime(0.001, t0);
            punchG.gain.linearRampToValueAtTime(0.75, t0 + 0.003);
            punchG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
            punch.connect(punchG); punchG.connect(drive);
            punch.start(t0); punch.stop(t0 + 0.24);

            // Layer 3: Metallic barrel & breech steel ring
            const partials = isFieldGun ? [[320, 0.26], [565, 0.16], [980, 0.1]] : [[265, 0.28], [448, 0.18], [790, 0.11]];
            for (const [freq, amp] of partials) {
                const ring = ctx.createOscillator();
                ring.type = 'sine';
                ring.frequency.value = freq * pVar;
                const rg = ctx.createGain();
                rg.gain.setValueAtTime(0.001, t0 + 0.005);
                rg.gain.linearRampToValueAtTime(amp, t0 + 0.01);
                rg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.19);
                ring.connect(rg); rg.connect(sp.input);
                ring.start(t0 + 0.005); ring.stop(t0 + 0.21);
            }

            // Spent brass shell clinking on tank floor after breech opens (close-up detail)
            if (!isFieldGun && sp.h.far < 44) {
                const ct = t0 + 0.68;
                for (const [off, f] of [[0, 2380], [0.09, 3620], [0.16, 2940]]) {
                    const brass = ctx.createOscillator();
                    brass.type = 'sine';
                    brass.frequency.value = f * pVar;
                    const bg = ctx.createGain();
                    bg.gain.setValueAtTime(0.0001, ct + off);
                    bg.gain.linearRampToValueAtTime(0.055, ct + off + 0.002);
                    bg.gain.exponentialRampToValueAtTime(0.0001, ct + off + 0.12);
                    brass.connect(bg); bg.connect(sp.input);
                    brass.start(ct + off); brass.stop(ct + off + 0.13);
                }
            }

            // Layer 4: Wide rolling blast tail
            const tailSrc = this._noiseSrc(this.brownBuf, t0, t0 + totalDur);
            const tailLP = ctx.createBiquadFilter();
            tailLP.type = 'lowpass';
            tailLP.frequency.setValueAtTime(this._safeFreq(2600 * pVar), t0);
            tailLP.frequency.exponentialRampToValueAtTime(125, t0 + 1.15);
            const tailG = ctx.createGain();
            tailG.gain.setValueAtTime(0.001, t0);
            tailG.gain.linearRampToValueAtTime(0.95, t0 + 0.012);
            tailG.gain.exponentialRampToValueAtTime(0.001, t0 + 1.32);
            tailSrc.connect(tailLP); tailLP.connect(tailG); tailG.connect(drive);

            this.duck(at, 0.45, 0.34);

            this._scheduleRelease(release, () => {
                try { drive.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.08);
        }

        // Stokes tube: a hollow fump, a short pipe ring, and the winter air closing over it
        playMortarFire(at) {
            const release = this._acquire('mortar', true);
            if (!release) return;
            const ctx = this.ctx;
            const pVar = rand(0.94, 1.06);
            const sp = this._spatialOut(at, { gain: 0.92, reverb: 0.48 });
            const t0 = ctx.currentTime + sp.h.lag;
            const totalDur = 0.72;

            const air = this._noiseSrc(this.pinkBuf, t0, t0 + 0.28);
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.setValueAtTime(this._safeFreq(420 * pVar), t0);
            bp.frequency.exponentialRampToValueAtTime(this._safeFreq(160 * pVar), t0 + 0.16);
            bp.Q.value = 1.35;
            const airG = ctx.createGain();
            airG.gain.setValueAtTime(0.001, t0);
            airG.gain.linearRampToValueAtTime(1.05, t0 + 0.008);
            airG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
            air.connect(bp); bp.connect(airG); airG.connect(sp.input);

            const pipe = ctx.createOscillator();
            pipe.type = 'sine';
            pipe.frequency.setValueAtTime(186 * pVar, t0);
            pipe.frequency.exponentialRampToValueAtTime(92 * pVar, t0 + 0.22);
            const pipeG = ctx.createGain();
            pipeG.gain.setValueAtTime(0.001, t0);
            pipeG.gain.linearRampToValueAtTime(0.42, t0 + 0.006);
            pipeG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
            pipe.connect(pipeG); pipeG.connect(sp.input);
            pipe.start(t0); pipe.stop(t0 + 0.36);

            const body = ctx.createOscillator();
            body.type = 'triangle';
            body.frequency.setValueAtTime(78 * pVar, t0);
            body.frequency.exponentialRampToValueAtTime(38 * pVar, t0 + 0.18);
            const bodyG = ctx.createGain();
            bodyG.gain.setValueAtTime(0.001, t0);
            bodyG.gain.linearRampToValueAtTime(0.7, t0 + 0.01);
            bodyG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
            body.connect(bodyG); bodyG.connect(sp.input);
            body.start(t0); body.stop(t0 + 0.3);

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + totalDur);
        }

        // Lighter than a field shell: a short falling hiss as the bomb comes down
        playMortarWhistle(at, duration = 0.55) {
            this.playShellWhistle(at, Math.max(0.28, duration * 0.72), 1);
        }

        // Between a Mills bomb and a field gun: a hard crack with a short earth thump
        playMortarBlast(at) {
            const release = this._acquire('blast', true);
            if (!release) return;
            const ctx = this.ctx;
            const pVar = rand(0.94, 1.06);
            const sp = this._spatialOut(at, { gain: 1.08, reverb: 0.58 });
            const t0 = ctx.currentTime + sp.h.lag;
            const totalDur = 1.55;

            const drive = ctx.createWaveShaper();
            drive.curve = this.hardCurve;
            drive.connect(sp.input);

            const snap = this._noiseSrc(this.whiteBuf, t0, t0 + 0.12);
            const snapLP = ctx.createBiquadFilter();
            snapLP.type = 'lowpass';
            snapLP.frequency.setValueAtTime(this._safeFreq(3600 * pVar), t0);
            snapLP.frequency.exponentialRampToValueAtTime(280, t0 + 0.1);
            const snapG = ctx.createGain();
            snapG.gain.setValueAtTime(0.001, t0);
            snapG.gain.linearRampToValueAtTime(1.02, t0 + 0.002);
            snapG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
            snap.connect(snapLP); snapLP.connect(snapG); snapG.connect(drive);

            const sub = ctx.createOscillator();
            sub.type = 'sine';
            sub.frequency.setValueAtTime(86 * pVar, t0);
            sub.frequency.exponentialRampToValueAtTime(28, t0 + 0.32);
            const subG = ctx.createGain();
            subG.gain.setValueAtTime(0.001, t0);
            subG.gain.linearRampToValueAtTime(1.05, t0 + 0.005);
            subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.48);
            sub.connect(subG); subG.connect(sp.input);
            sub.start(t0); sub.stop(t0 + 0.5);

            const rumble = this._noiseSrc(this.brownBuf, t0, t0 + 1.15);
            const rLP = ctx.createBiquadFilter();
            rLP.type = 'lowpass';
            rLP.frequency.setValueAtTime(this._safeFreq(1400 * pVar), t0);
            rLP.frequency.exponentialRampToValueAtTime(120, t0 + 1.0);
            const rG = ctx.createGain();
            rG.gain.setValueAtTime(0.001, t0);
            rG.gain.linearRampToValueAtTime(0.82, t0 + 0.016);
            rG.gain.exponentialRampToValueAtTime(0.001, t0 + 1.12);
            rumble.connect(rLP); rLP.connect(rG); rG.connect(drive);

            this.duck(at, 0.38, 0.4);
            this._scheduleRelease(release, () => {
                try { drive.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.06);
        }

        // Incoming Artillery Shell Whistle (high-to-low descending bandpass air shriek)
        playShellWhistle(at, duration = 0.85, count = 1) {
            if (!this.ctx || this._muted || !this._ready) return;
            const ctx = this.ctx;
            const shells = clamp(count, 1, 3);

            for (let k = 0; k < shells; k++) {
                const stagger = k * rand(0.08, 0.17);
                const dur = Math.max(0.32, duration - stagger * 0.5);
                const sp = this._spatialOut(at, {
                    gain: 0.42 / Math.sqrt(shells),
                    reverb: 0.35,
                    panOffset: rand(-0.22, 0.22)
                });
                const t0 = ctx.currentTime + stagger;
                const tEnd = t0 + dur;

                // Descending bandpass-filtered air rush (spinning artillery shell shriek)
                const air = this._noiseSrc(this.whiteBuf, t0, tEnd + 0.03);
                const bp = ctx.createBiquadFilter();
                bp.type = 'bandpass';
                const fHi = this._safeFreq(rand(2350, 3050));
                const fLo = this._safeFreq(rand(480, 680));
                bp.frequency.setValueAtTime(fHi, t0);
                bp.frequency.exponentialRampToValueAtTime(fLo, tEnd);
                bp.Q.value = 11.5;

                // Faint spinning metallic whistle resonance riding inside the air stream
                const tone = ctx.createOscillator();
                tone.type = 'sine';
                tone.frequency.setValueAtTime(fHi * 0.96, t0);
                tone.frequency.exponentialRampToValueAtTime(fLo * 0.96, tEnd);
                const toneG = ctx.createGain();
                toneG.gain.value = 0.14;

                const env = ctx.createGain();
                env.gain.setValueAtTime(0.001, t0);
                env.gain.exponentialRampToValueAtTime(0.95, tEnd - 0.035);
                env.gain.linearRampToValueAtTime(0.0001, tEnd);

                air.connect(bp); bp.connect(env);
                tone.connect(toneG); toneG.connect(env);
                env.connect(sp.input);

                tone.start(t0);
                tone.stop(tEnd + 0.02);

                this._scheduleRelease(null, sp.cleanup, stagger + dur + 0.08);
            }
        }

        // Field Artillery / Shell Explosion (Sub-bass shockwave + debris scatter + long winter reverb)
        playExplosion(at, size = 1) {
            const release = this._acquire('blast', true);
            if (!release) return;

            const ctx = this.ctx;
            const sz = clamp(size, 0.55, 1.45);
            const pVar = rand(0.92, 1.08);
            const sp = this._spatialOut(at, {
                gain: 1.18 * Math.sqrt(sz),
                reverb: 0.72
            });
            const t0 = ctx.currentTime + sp.h.lag + rand(0, 0.015);
            const totalDur = 2.15;

            const drive = ctx.createWaveShaper();
            drive.curve = this.hardCurve;
            drive.connect(sp.input);

            // Layer 1: Brutal detonation shock crack
            const snap = this._noiseSrc(this.whiteBuf, t0, t0 + 0.16);
            const snapLP = ctx.createBiquadFilter();
            snapLP.type = 'lowpass';
            snapLP.frequency.setValueAtTime(this._safeFreq(4200 * pVar), t0);
            snapLP.frequency.exponentialRampToValueAtTime(340, t0 + 0.13);
            const snapG = ctx.createGain();
            snapG.gain.setValueAtTime(0.001, t0);
            snapG.gain.linearRampToValueAtTime(1.1, t0 + 0.0025);
            snapG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
            snap.connect(snapLP); snapLP.connect(snapG); snapG.connect(drive);

            // Layer 2: Chest-felt sub-bass shockwave (92 Hz -> 23 Hz)
            const sub = ctx.createOscillator();
            sub.type = 'sine';
            sub.frequency.setValueAtTime(94 * pVar, t0);
            sub.frequency.exponentialRampToValueAtTime(23, t0 + 0.44 * sz);
            const subG = ctx.createGain();
            subG.gain.setValueAtTime(0.001, t0);
            subG.gain.linearRampToValueAtTime(1.22, t0 + 0.006);
            subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.68 * sz);
            sub.connect(subG); subG.connect(sp.input);
            sub.start(t0); sub.stop(t0 + 0.72 * sz);

            const body = ctx.createOscillator();
            body.type = 'triangle';
            body.frequency.setValueAtTime(150 * pVar, t0);
            body.frequency.exponentialRampToValueAtTime(36, t0 + 0.28);
            const bodyG = ctx.createGain();
            bodyG.gain.setValueAtTime(0.001, t0);
            bodyG.gain.linearRampToValueAtTime(0.72, t0 + 0.004);
            bodyG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
            body.connect(bodyG); bodyG.connect(drive);
            body.start(t0); body.stop(t0 + 0.36);

            // Layer 3: Rolling dark blast body & snowy valley rumble
            const rumble = this._noiseSrc(this.brownBuf, t0, t0 + 1.85);
            const rLP = ctx.createBiquadFilter();
            rLP.type = 'lowpass';
            rLP.frequency.setValueAtTime(this._safeFreq(1850 * pVar), t0);
            rLP.frequency.exponentialRampToValueAtTime(110, t0 + 1.55);
            const rG = ctx.createGain();
            rG.gain.setValueAtTime(0.001, t0);
            rG.gain.linearRampToValueAtTime(1.05, t0 + 0.02);
            rG.gain.exponentialRampToValueAtTime(0.001, t0 + 1.75);
            rumble.connect(rLP); rLP.connect(rG); rG.connect(drive);

            // Layer 4: Frozen earth, snow clods & shrapnel debris pattering down
            const clods = Math.round(9 * sz);
            for (let i = 0; i < clods; i++) {
                const k = Math.pow(Math.random(), 1.5);
                const dt = 0.24 + k * 1.65;
                const ts = t0 + dt;
                const hard = Math.random() < 0.35;
                const dSrc = this._noiseSrc(this.whiteBuf, ts, ts + 0.055);
                const dBP = ctx.createBiquadFilter();
                dBP.type = 'bandpass';
                dBP.frequency.value = this._safeFreq(hard ? rand(1400, 3900) : rand(210, 680));
                dBP.Q.value = hard ? 2.4 : 1.3;
                const dG = ctx.createGain();
                const amp = (0.14 + Math.random() * 0.18) * (1 - k * 0.55);
                dG.gain.setValueAtTime(0.001, ts);
                dG.gain.linearRampToValueAtTime(amp, ts + 0.003);
                dG.gain.exponentialRampToValueAtTime(0.001, ts + (hard ? 0.024 : 0.048));
                dSrc.connect(dBP); dBP.connect(dG); dG.connect(sp.input);
            }

            this.duck(at, 0.34, 0.48);

            this._scheduleRelease(release, () => {
                try { drive.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.08);
        }

        // Hand Grenade (Mills No. 5 / Stick Grenade): sharper, mid-high shrapnel blast
        playGrenadeBlast(at, inside = false, scale = 1) {
            const release = this._acquire('blast', true);
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.93, 1.07);
            const sp = this._spatialOut(at, {
                gain: 1.06 * clamp(scale, 0.75, 1.3),
                reverb: inside ? 0.28 : 0.5,
                inside
            });
            const t0 = ctx.currentTime + sp.h.lag + rand(0, 0.008);
            const totalDur = 1.4;

            const drive = ctx.createWaveShaper();
            drive.curve = this.hardCurve;
            drive.connect(sp.input);

            // Layer 1: Fierce sharp shrapnel crack (mid-high snap)
            const crack = this._noiseSrc(this.whiteBuf, t0, t0 + 0.09);
            const crackBP = ctx.createBiquadFilter();
            crackBP.type = 'bandpass';
            crackBP.frequency.setValueAtTime(this._safeFreq(3100 * pVar), t0);
            crackBP.frequency.exponentialRampToValueAtTime(720, t0 + 0.07);
            crackBP.Q.value = 0.8;
            const crackG = ctx.createGain();
            crackG.gain.setValueAtTime(0.001, t0);
            crackG.gain.linearRampToValueAtTime(1.18, t0 + 0.0015);
            crackG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.068);
            crack.connect(crackBP); crackBP.connect(crackG); crackG.connect(drive);

            // Layer 2: Tight punchy body (higher & tighter than artillery)
            const punch = ctx.createOscillator();
            punch.type = 'sine';
            punch.frequency.setValueAtTime(162 * pVar, t0);
            punch.frequency.exponentialRampToValueAtTime(44 * pVar, t0 + 0.14);
            const punchG = ctx.createGain();
            punchG.gain.setValueAtTime(0.001, t0);
            punchG.gain.linearRampToValueAtTime(0.95, t0 + 0.003);
            punchG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
            punch.connect(punchG); punchG.connect(sp.input);
            punch.start(t0); punch.stop(t0 + 0.26);

            // Layer 3: High-velocity metallic shrapnel zips slicing outward
            if (!inside) {
                for (let i = 0; i < 3; i++) {
                    const ts = t0 + 0.012 + i * rand(0.018, 0.04);
                    const sd = rand(0.11, 0.22);
                    const zing = ctx.createOscillator();
                    zing.type = 'sine';
                    zing.frequency.setValueAtTime(rand(2900, 4400), ts);
                    zing.frequency.exponentialRampToValueAtTime(rand(950, 1450), ts + sd);
                    const zg = ctx.createGain();
                    zg.gain.setValueAtTime(0.0001, ts);
                    zg.gain.linearRampToValueAtTime(0.11, ts + 0.01);
                    zg.gain.exponentialRampToValueAtTime(0.0001, ts + sd);
                    zing.connect(zg); zg.connect(sp.input);
                    zing.start(ts); zing.stop(ts + sd + 0.02);
                }
            }

            // Layer 4: Blast tail + debris/brick scatter
            const tail = this._noiseSrc(this.pinkBuf, t0, t0 + 0.95);
            const tLP = ctx.createBiquadFilter();
            tLP.type = 'lowpass';
            tLP.frequency.setValueAtTime(this._safeFreq(inside ? 1500 : 2800), t0);
            tLP.frequency.exponentialRampToValueAtTime(190, t0 + 0.8);
            const tG = ctx.createGain();
            tG.gain.setValueAtTime(0.001, t0);
            tG.gain.linearRampToValueAtTime(0.8, t0 + 0.008);
            tG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.88);
            tail.connect(tLP); tLP.connect(tG); tG.connect(drive);

            for (let i = 0; i < 6; i++) {
                const ts = t0 + 0.16 + Math.random() * 0.95;
                const ds = this._noiseSrc(this.whiteBuf, ts, ts + 0.04);
                const dbp = ctx.createBiquadFilter();
                dbp.type = 'bandpass';
                dbp.frequency.value = this._safeFreq(inside ? rand(900, 2800) : rand(420, 2200));
                dbp.Q.value = 2.0;
                const dg = ctx.createGain();
                dg.gain.setValueAtTime(0.001, ts);
                dg.gain.linearRampToValueAtTime(0.16 * rand(0.5, 1.1), ts + 0.003);
                dg.gain.exponentialRampToValueAtTime(0.001, ts + 0.032);
                ds.connect(dbp); dbp.connect(dg); dg.connect(sp.input);
            }

            this.duck(at, 0.48, 0.3);

            this._scheduleRelease(release, () => {
                try { drive.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.06);
        }

        // Armor Plate Hit (Mark I steel hull clank + frequent metallic ricochet zip)
        playArmourHit(at) {
            const release = this._acquire('ricochet');
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.88, 1.14);
            const sp = this._spatialOut(at, { gain: 0.48, reverb: 0.24 });
            const t0 = ctx.currentTime + sp.h.lag;
            const totalDur = 0.28;

            // Sharp spark impact transient
            const spark = this._noiseSrc(this.whiteBuf, t0, t0 + 0.03);
            const hp = ctx.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.value = 2600;
            const sg = ctx.createGain();
            sg.gain.setValueAtTime(0.001, t0);
            sg.gain.linearRampToValueAtTime(0.95, t0 + 0.0012);
            sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.022);
            spark.connect(hp); hp.connect(sg); sg.connect(sp.input);

            // Riveted 12mm steel plate inharmonic ring
            const modes = [[470, 0.55, 0.095], [758, 0.42, 0.075], [1225, 0.32, 0.055], [1910, 0.22, 0.042]];
            for (const [f, amp, dec] of modes) {
                const o = ctx.createOscillator();
                o.type = 'sine';
                o.frequency.value = this._safeFreq(f * pVar);
                const g = ctx.createGain();
                g.gain.setValueAtTime(0.001, t0);
                g.gain.linearRampToValueAtTime(amp, t0 + 0.0015);
                g.gain.exponentialRampToValueAtTime(0.001, t0 + dec);
                o.connect(g); g.connect(sp.input);
                o.start(t0); o.stop(t0 + dec + 0.015);
            }

            // Hollow hull interior low thud
            const hull = ctx.createOscillator();
            hull.type = 'sine';
            hull.frequency.setValueAtTime(175 * pVar, t0);
            hull.frequency.exponentialRampToValueAtTime(92 * pVar, t0 + 0.065);
            const hg = ctx.createGain();
            hg.gain.setValueAtTime(0.001, t0);
            hg.gain.linearRampToValueAtTime(0.55, t0 + 0.002);
            hg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
            hull.connect(hg); hg.connect(sp.input);
            hull.start(t0); hull.stop(t0 + 0.1);

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + totalDur);

            // Frequently produce the metallic "çın/viyuv" ricochet glance off tank armor
            if (Math.random() < 0.58) {
                this.playRicochet(at, true);
            }
        }

        // Sharp Metallic Ricochet ("Çın / Viyuv": FM-modulated frequency-sweeping whine + spin flutter)
        playRicochet(at, fromArmour = false) {
            const release = this._acquire('ricochet');
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, {
                gain: fromArmour ? 0.34 : 0.42,
                reverb: 0.42,
                panOffset: rand(-0.2, 0.2)
            });
            const t0 = ctx.currentTime + sp.h.lag + (fromArmour ? 0.008 : 0);
            const dur = rand(0.32, 0.62);

            // Metallic strike spark
            const click = this._noiseSrc(this.whiteBuf, t0, t0 + 0.02);
            const cbp = ctx.createBiquadFilter();
            cbp.type = 'bandpass';
            cbp.frequency.value = this._safeFreq(rand(3200, 5200));
            cbp.Q.value = 3.5;
            const cg = ctx.createGain();
            cg.gain.setValueAtTime(0.001, t0);
            cg.gain.linearRampToValueAtTime(0.75, t0 + 0.0015);
            cg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.015);
            click.connect(cbp); cbp.connect(cg); cg.connect(sp.input);

            // FM carrier sweeping rapidly down ("çın-viyuuuuv")
            const fStart = rand(2550, 4100);
            const fEnd = rand(580, 1080);
            const car = ctx.createOscillator();
            car.type = 'sine';
            car.frequency.setValueAtTime(fStart, t0);
            car.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);

            // FM modulator gives sharp metallic bite at onset, smoothing into tumbling whine
            const mod = ctx.createOscillator();
            mod.type = 'sine';
            mod.frequency.setValueAtTime(fStart * rand(1.38, 1.85), t0);
            mod.frequency.exponentialRampToValueAtTime(fEnd * 1.4, t0 + dur);
            const modDepth = ctx.createGain();
            modDepth.gain.setValueAtTime(rand(380, 680), t0);
            modDepth.gain.exponentialRampToValueAtTime(22, t0 + dur * 0.65);
            mod.connect(modDepth);
            modDepth.connect(car.frequency);

            // Tumbling bullet AM flutter (spin rate slowing slightly)
            const flutter = ctx.createOscillator();
            flutter.type = 'sine';
            flutter.frequency.setValueAtTime(rand(52, 86), t0);
            flutter.frequency.linearRampToValueAtTime(rand(28, 44), t0 + dur);
            const flDepth = ctx.createGain();
            flDepth.gain.value = 0.35;

            const bodyGain = ctx.createGain();
            bodyGain.gain.value = 0.65;
            flutter.connect(flDepth);
            flDepth.connect(bodyGain.gain);

            const env = ctx.createGain();
            env.gain.setValueAtTime(0.0001, t0);
            env.gain.linearRampToValueAtTime(0.82, t0 + 0.012);
            env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

            car.connect(bodyGain);
            bodyGain.connect(env);
            env.connect(sp.input);

            car.start(t0); mod.start(t0); flutter.start(t0);
            car.stop(t0 + dur + 0.02); mod.stop(t0 + dur + 0.02); flutter.stop(t0 + dur + 0.02);

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + dur + 0.06);
        }

        // =================================================================
        // 3. PROCEDURAL SOLDIER FORMANT VOCAL SYNTHESIS (Zero TTS!)
        // F1/F2/F3 parallel bandpass filters + Glottal pulse + Breath grit
        // =================================================================

        // Core formant voice engine: organic pitch contour, jitter/rasp, 3 dynamic formants,
        // breath aspiration & optional consonant attack burst.
        _synthFormantVoice(at, {
            startOffset = 0,
            dur = 0.42,
            f0Start = 185,
            f0Peak = 235,
            f0End = 145,
            peakAt = 0.28,
            // Vowel keyframes: [[F1, F2, F3], [F1, F2, F3], ...]
            vowels = [[720, 1280, 2550], [820, 1460, 2680]],
            breath = 0.22,
            rasp = 0.32,
            plosive = false,
            syllableDip = false,
            gain = 0.42,
            reverb = 0.36,
            panOffset = 0
        }) {
            const ctx = this.ctx;
            const sp = this._spatialOut(at, {
                bus: this.voiceBus,
                gain,
                reverb,
                panOffset
            });
            const t0 = ctx.currentTime + sp.h.lag + startOffset;
            const tEnd = t0 + dur;

            // --- Glottal source (custom PeriodicWave) + subtle sub-harmonic rasp ---
            const glot = ctx.createOscillator();
            glot.setPeriodicWave(this.glottalWave);
            glot.frequency.setValueAtTime(this._safeFreq(f0Start), t0);
            glot.frequency.exponentialRampToValueAtTime(this._safeFreq(f0Peak), t0 + dur * peakAt);
            glot.frequency.exponentialRampToValueAtTime(this._safeFreq(Math.max(65, f0End)), tEnd);

            // Organic vocal strain / harsh outdoor shout pitch jitter
            const jit = ctx.createOscillator();
            jit.type = 'triangle';
            jit.frequency.value = rand(29, 48);
            const jitG = ctx.createGain();
            jitG.gain.value = f0Start * (0.018 + rasp * 0.032);
            jit.connect(jitG);
            jitG.connect(glot.frequency);

            // Sub-harmonic vocal fry / gravelly shout layer
            const fry = ctx.createOscillator();
            fry.type = 'sawtooth';
            fry.frequency.setValueAtTime(this._safeFreq(f0Start * 0.5), t0);
            fry.frequency.exponentialRampToValueAtTime(this._safeFreq(Math.max(40, f0End * 0.5)), tEnd);
            const fryG = ctx.createGain();
            fryG.gain.value = 0.14 + rasp * 0.24;

            // Amplitude roughness (strained shouting vocal cords breaking slightly)
            const sourceMix = ctx.createGain();
            sourceMix.gain.value = 0.82;
            const roughLFO = ctx.createOscillator();
            roughLFO.type = 'sine';
            roughLFO.frequency.value = rand(38, 68);
            const roughG = ctx.createGain();
            roughG.gain.value = 0.08 + rasp * 0.18;
            roughLFO.connect(roughG);
            roughG.connect(sourceMix.gain);

            glot.connect(sourceMix);
            fry.connect(fryG); fryG.connect(sourceMix);

            // Aspiration / breath turbulence fed into vocal tract
            const airSrc = this._noiseSrc(this.whiteBuf, t0, tEnd + 0.03);
            const airBP = ctx.createBiquadFilter();
            airBP.type = 'bandpass';
            airBP.frequency.value = this._safeFreq(rand(1700, 2600));
            airBP.Q.value = 0.9;
            const airG = ctx.createGain();
            airG.gain.value = breath;
            airSrc.connect(airBP); airBP.connect(airG); airG.connect(sourceMix);

            // --- Parallel 3-Formant Vocal Tract Bank (F1 / F2 / F3) ---
            const tractOut = ctx.createGain();
            tractOut.gain.value = 1.0;

            const fDefs = [
                { idx: 0, q: 5.4, g: 1.05 },
                { idx: 1, q: 7.8, g: 0.68 },
                { idx: 2, q: 10.2, g: 0.34 }
            ];
            for (const fd of fDefs) {
                const bp = ctx.createBiquadFilter();
                bp.type = 'bandpass';
                bp.Q.value = fd.q;
                bp.frequency.setValueAtTime(this._safeFreq(vowels[0][fd.idx]), t0);
                const steps = vowels.length - 1;
                for (let s = 1; s <= steps; s++) {
                    bp.frequency.linearRampToValueAtTime(
                        this._safeFreq(vowels[s][fd.idx]),
                        t0 + (dur * s) / steps
                    );
                }
                const fg = ctx.createGain();
                fg.gain.value = fd.g;
                sourceMix.connect(bp);
                bp.connect(fg);
                fg.connect(tractOut);
            }

            // Optional crisp initial consonant / breath plosive ("T-", "B-", "S-", "K-")
            if (plosive) {
                const pSrc = this._noiseSrc(this.whiteBuf, t0, t0 + 0.045);
                const pBP = ctx.createBiquadFilter();
                pBP.type = 'bandpass';
                pBP.frequency.value = this._safeFreq(rand(1900, 3600));
                pBP.Q.value = 1.8;
                const pG = ctx.createGain();
                pG.gain.setValueAtTime(0.001, t0);
                pG.gain.linearRampToValueAtTime(0.38, t0 + 0.006);
                pG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.036);
                pSrc.connect(pBP); pBP.connect(pG); pG.connect(tractOut);
            }

            // Mild vocal-cord shout saturation + natural envelope
            const sat = ctx.createWaveShaper();
            sat.curve = this.voiceCurve;

            const env = ctx.createGain();
            const att = Math.min(0.035, dur * 0.14);
            env.gain.setValueAtTime(0.0001, t0);
            env.gain.linearRampToValueAtTime(1.0, t0 + att);
            if (syllableDip && dur > 0.32) {
                // Two-syllable shouted word cadence (e.g. "Te-MAS!", "Si-PER!", "Bom-BA!")
                env.gain.linearRampToValueAtTime(0.24, t0 + dur * 0.36);
                env.gain.linearRampToValueAtTime(1.12, t0 + dur * 0.48);
                env.gain.linearRampToValueAtTime(0.95, t0 + dur * 0.74);
            } else {
                env.gain.linearRampToValueAtTime(0.92, t0 + dur * 0.65);
            }
            env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

            tractOut.connect(sat);
            sat.connect(env);
            env.connect(sp.input);

            glot.start(t0); fry.start(t0); jit.start(t0); roughLFO.start(t0);
            glot.stop(tEnd + 0.02); fry.stop(tEnd + 0.02); jit.stop(tEnd + 0.02); roughLFO.stop(tEnd + 0.02);

            return {
                waitDur: sp.h.lag + startOffset + dur + 0.08,
                cleanup: () => {
                    try { sat.disconnect(); env.disconnect(); tractOut.disconnect(); } catch (_) {}
                    sp.cleanup();
                }
            };
        }

        // Hit / Wound / Death Groan ("Uh!", "Ah!", "Aghh!") — unique per-soldier pitch
        playPain(at, fatal = false, voicePitch = 1) {
            const release = this._acquire('pain', fatal);
            if (!release) return;

            const p = clamp(voicePitch || rand(0.8, 1.22), 0.74, 1.32);
            const f0Base = (fatal ? rand(132, 168) : rand(148, 192)) * p;
            const dur = fatal ? rand(0.38, 0.64) : rand(0.16, 0.26);

            // Falling painful formant shapes: open strained /a/ or /ʌ/ collapsing to /ə/
            const variants = fatal
                ? [
                    [[760, 1320, 2550], [540, 1080, 2320], [390, 920, 2150]], // "Aghhh..."
                    [[640, 1120, 2450], [480, 980, 2240], [360, 860, 2100]],  // "Uhhgg..."
                    [[820, 1480, 2650], [600, 1180, 2380], [430, 960, 2180]]  // "Aaahhh..."
                ]
                : [
                    [[680, 1220, 2520], [500, 1020, 2340]], // "Uh!"
                    [[790, 1420, 2620], [580, 1160, 2400]], // "Ah!"
                    [[580, 1060, 2440], [450, 940, 2280]]   // "Gah!"
                ];
            const vowels = variants[Math.floor(Math.random() * variants.length)];

            const v = this._synthFormantVoice(at, {
                dur,
                f0Start: f0Base * (fatal ? 1.06 : 1.12),
                f0Peak: f0Base * (fatal ? 1.18 : 1.22),
                f0End: f0Base * (fatal ? 0.54 : 0.68),
                peakAt: fatal ? 0.16 : 0.22,
                vowels,
                breath: fatal ? 0.36 : 0.26,
                rasp: fatal ? 0.58 : 0.42,
                plosive: !fatal,
                syllableDip: false,
                gain: fatal ? 0.46 : 0.34,
                reverb: 0.3
            });

            this._scheduleRelease(release, v.cleanup, v.waitDur);
        }

        // Order & Warning Shout (tied to barks/commands: "Temas!", "Siper al!", "Bomba!")
        playShout(at, pitch = 1, strength = 0.8, mood = 'order') {
            const release = this._acquire('voice');
            if (!release) return;

            const p = clamp(pitch || 1, 0.76, 1.32);
            const str = clamp(strength || 0.8, 0.3, 1.25);

            // Distinct shouted phonetic profiles by tactical context
            const profiles = {
                order: [
                    { dur: 0.44, f0: 205, vowels: [[520, 1850, 2620], [790, 1420, 2580], [660, 1240, 2480]], dip: true },  // "Si-PER!" / "İ-LE-ri!"
                    { dur: 0.48, f0: 192, vowels: [[620, 1180, 2480], [830, 1480, 2640], [700, 1300, 2520]], dip: true },  // "A-TEŞ!" / "To-PLAN!"
                    { dur: 0.38, f0: 215, vowels: [[780, 1460, 2620], [740, 1320, 2520]], dip: false }                      // "YAT!" / "KOŞ!"
                ],
                warning: [
                    { dur: 0.42, f0: 238, vowels: [[540, 1780, 2680], [860, 1540, 2720], [720, 1320, 2560]], dip: true },  // "Te-MAS!"
                    { dur: 0.46, f0: 248, vowels: [[520, 1020, 2480], [840, 1460, 2660]], dip: true },                      // "Bom-BA!"
                    { dur: 0.40, f0: 232, vowels: [[720, 1520, 2640], [860, 1580, 2740], [680, 1360, 2540]], dip: true }   // "Ma-ki-NE!"
                ],
                panic: [
                    { dur: 0.52, f0: 256, vowels: [[820, 1620, 2740], [760, 1840, 2760], [620, 1380, 2540]], dip: true },  // "Ka-ÇIN!" / "Ha-YIR!"
                    { dur: 0.46, f0: 244, vowels: [[680, 1420, 2620], [840, 1560, 2720], [540, 1120, 2420]], dip: false }  // "Aaa-ah!"
                ]
            };

            const bank = profiles[mood] || profiles.order;
            const pick = bank[Math.floor(Math.random() * bank.length)];
            const f0 = pick.f0 * p * rand(0.95, 1.06);

            const v = this._synthFormantVoice(at, {
                dur: pick.dur * rand(0.92, 1.08),
                f0Start: f0 * 0.92,
                f0Peak: f0 * (mood === 'panic' ? 1.24 : 1.15),
                f0End: f0 * (mood === 'warning' ? 0.96 : 0.78),
                peakAt: mood === 'warning' ? 0.52 : 0.36,
                vowels: pick.vowels,
                breath: mood === 'panic' ? 0.3 : 0.2,
                rasp: mood === 'panic' ? 0.52 : 0.36,
                plosive: true,
                syllableDip: pick.dip,
                gain: 0.44 * str,
                reverb: 0.38
            });

            this._scheduleRelease(release, v.cleanup, v.waitDur);
        }

        // 1916 Officer's Trench Whistle (Acme Thunderer metallic pea-trill whistle)
        playTrenchWhistle(at) {
            const release = this._acquire('whistle', true);
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, {
                bus: this.voiceBus,
                gain: 0.28,
                reverb: 0.48
            });
            const t0 = ctx.currentTime + sp.h.lag;
            const doubleBlast = Math.random() < 0.38;
            const dur = doubleBlast ? 0.98 : 0.88;
            const pVar = rand(0.985, 1.015);

            // Dual beating metallic whistle pipes (~2580 Hz + ~2840 Hz -> hoarse 260 Hz beat)
            const o1 = ctx.createOscillator();
            const o2 = ctx.createOscillator();
            const o3 = ctx.createOscillator();
            o1.type = 'sine'; o2.type = 'sine'; o3.type = 'sine';

            const f1 = 2580 * pVar, f2 = 2845 * pVar;
            // Realistic breath pressure scoop at start
            o1.frequency.setValueAtTime(f1 * 0.93, t0);
            o1.frequency.exponentialRampToValueAtTime(f1, t0 + 0.04);
            o2.frequency.setValueAtTime(f2 * 0.93, t0);
            o2.frequency.exponentialRampToValueAtTime(f2, t0 + 0.04);
            o3.frequency.setValueAtTime(f1 * 2.02, t0);

            // Authentic cork/metal pea trill (28 Hz rapid amplitude + slight pitch flutter)
            const trill = ctx.createOscillator();
            trill.type = 'sine';
            trill.frequency.value = rand(26, 32);

            const trillPitch = ctx.createGain();
            trillPitch.gain.value = 48;
            trill.connect(trillPitch);
            trillPitch.connect(o1.frequency);
            trillPitch.connect(o2.frequency);

            const trillAmp = ctx.createGain();
            trillAmp.gain.value = 0.28;
            const pipeMix = ctx.createGain();
            pipeMix.gain.value = 0.72;
            trill.connect(trillAmp);
            trillAmp.connect(pipeMix.gain);

            const g1 = ctx.createGain(); g1.gain.value = 0.56;
            const g2 = ctx.createGain(); g2.gain.value = 0.48;
            const g3 = ctx.createGain(); g3.gain.value = 0.11;
            o1.connect(g1); g1.connect(pipeMix);
            o2.connect(g2); g2.connect(pipeMix);
            o3.connect(g3); g3.connect(pipeMix);

            // Cold breathy air jet through whistle fipple
            const air = this._noiseSrc(this.whiteBuf, t0, t0 + dur + 0.03);
            const airBP = ctx.createBiquadFilter();
            airBP.type = 'bandpass';
            airBP.frequency.value = this._safeFreq(3150 * pVar);
            airBP.Q.value = 2.6;
            const airG = ctx.createGain();
            airG.gain.value = 0.34;
            air.connect(airBP); airBP.connect(airG); airG.connect(pipeMix);

            // Slight metallic saturation + breath envelope (single long blast or short-long blast)
            const sat = ctx.createWaveShaper();
            sat.curve = this.voiceCurve;

            const env = ctx.createGain();
            env.gain.setValueAtTime(0.0001, t0);
            env.gain.linearRampToValueAtTime(1.0, t0 + 0.035);
            if (doubleBlast) {
                env.gain.linearRampToValueAtTime(0.95, t0 + 0.22);
                env.gain.linearRampToValueAtTime(0.08, t0 + 0.27);
                env.gain.linearRampToValueAtTime(1.0, t0 + 0.34);
                env.gain.linearRampToValueAtTime(0.94, t0 + dur - 0.11);
            } else {
                env.gain.linearRampToValueAtTime(0.95, t0 + dur - 0.12);
            }
            env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

            pipeMix.connect(sat);
            sat.connect(env);
            env.connect(sp.input);

            o1.start(t0); o2.start(t0); o3.start(t0); trill.start(t0);
            o1.stop(t0 + dur + 0.03); o2.stop(t0 + dur + 0.03); o3.stop(t0 + dur + 0.03); trill.stop(t0 + dur + 0.03);

            this._scheduleRelease(release, () => {
                try { sat.disconnect(); env.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + dur + 0.08);
        }

        // Mass Soldier Charge Roar ("HÜCUM! / HURRAAA!") — 6 staggered formant voices in chorus
        playCharge(at) {
            const release = this._acquire('charge', true);
            if (!release) return;

            // 6 distinct soldiers joining the war cry right after the officer's whistle
            const choir = [
                { delay: 0.48, f0: 146, dur: 1.38, pan: -0.34, vowels: [[430, 920, 2450], [640, 1180, 2560], [810, 1440, 2660], [720, 1280, 2540]] },
                { delay: 0.56, f0: 178, dur: 1.25, pan:  0.28, vowels: [[480, 1020, 2520], [780, 1460, 2680], [840, 1520, 2720], [680, 1260, 2520]] },
                { delay: 0.64, f0: 212, dur: 1.45, pan: -0.14, vowels: [[450, 980, 2500], [820, 1520, 2720], [860, 1580, 2760], [740, 1340, 2580]] },
                { delay: 0.72, f0: 162, dur: 1.18, pan:  0.12, vowels: [[520, 1080, 2480], [760, 1380, 2620], [820, 1460, 2680], [660, 1200, 2480]] },
                { delay: 0.81, f0: 238, dur: 1.32, pan: -0.26, vowels: [[490, 1120, 2580], [840, 1560, 2760], [860, 1540, 2740], [700, 1320, 2560]] },
                { delay: 0.90, f0: 194, dur: 1.15, pan:  0.36, vowels: [[460, 960, 2500], [740, 1400, 2640], [820, 1500, 2700], [680, 1240, 2500]] }
            ];

            let maxWait = 2.4;
            const cleanups = [];
            for (const m of choir) {
                const f0 = m.f0 * rand(0.95, 1.05);
                const v = this._synthFormantVoice(at, {
                    startOffset: m.delay + rand(0, 0.06),
                    dur: m.dur * rand(0.92, 1.08),
                    f0Start: f0 * 0.84,
                    f0Peak: f0 * 1.18,
                    f0End: f0 * 0.88,
                    peakAt: 0.42,
                    vowels: m.vowels,
                    breath: 0.28,
                    rasp: 0.46,
                    plosive: true,
                    syllableDip: false,
                    gain: 0.24 * rand(0.85, 1.15),
                    reverb: 0.52,
                    panOffset: m.pan
                });
                cleanups.push(v.cleanup);
                if (v.waitDur > maxWait) maxWait = v.waitDur;
            }

            this._scheduleRelease(release, () => {
                for (const fn of cleanups) fn();
            }, maxWait + 0.1);
        }

        // =================================================================
        // 4. DISTANT HORIZON ARTILLERY & TACTICAL UTILITY SOUNDS
        // =================================================================

        // Rare, deeply muffled horizon artillery rumble in winter ambience
        playDistantArtillery() {
            const release = this._acquire('far');
            if (!release) return;

            const ctx = this.ctx;
            const shots = 2 + Math.floor(Math.random() * 3);
            const side = rand(-0.72, 0.72);
            const pan = this.panner();
            pan.pan.value = side;

            const masterG = ctx.createGain();
            masterG.gain.value = 0.22;
            masterG.connect(pan);
            pan.connect(this.ambienceBus);

            const revG = ctx.createGain();
            revG.gain.value = 0.65;
            masterG.connect(revG);
            revG.connect(this.reverbSend);

            const tBase = ctx.currentTime + 0.02;
            let maxEnd = 0;

            for (let s = 0; s < shots; s++) {
                const ts = tBase + s * rand(0.38, 0.95);
                const dur = rand(1.9, 2.8);
                maxEnd = Math.max(maxEnd, (ts - tBase) + dur);

                const src = this._noiseSrc(this.brownBuf, ts, ts + dur);
                const lp1 = ctx.createBiquadFilter();
                lp1.type = 'lowpass';
                lp1.frequency.setValueAtTime(rand(135, 185), ts);
                lp1.frequency.exponentialRampToValueAtTime(62, ts + dur * 0.85);
                const lp2 = ctx.createBiquadFilter();
                lp2.type = 'lowpass';
                lp2.frequency.value = 145;

                const g = ctx.createGain();
                const amp = rand(0.55, 1.0);
                g.gain.setValueAtTime(0.0001, ts);
                g.gain.linearRampToValueAtTime(amp, ts + rand(0.08, 0.16));
                g.gain.exponentialRampToValueAtTime(0.0001, ts + dur);

                src.connect(lp1); lp1.connect(lp2); lp2.connect(g); g.connect(masterG);
            }

            this._scheduleRelease(release, () => {
                try { masterG.disconnect(); pan.disconnect(); revG.disconnect(); } catch (_) {}
            }, maxEnd + 0.2);
        }

        // Snow bullet impact / trench shovel thud
        playSnowHit(at) {
            const release = this._acquire('impact');
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: 0.16, reverb: 0.08 });
            const t0 = ctx.currentTime + sp.h.lag;
            const dur = 0.12;

            // Soft snowy thump
            const n1 = this._noiseSrc(this.pinkBuf, t0, t0 + dur);
            const bp1 = ctx.createBiquadFilter();
            bp1.type = 'bandpass';
            bp1.frequency.value = this._safeFreq(rand(320, 620));
            bp1.Q.value = 0.85;
            const g1 = ctx.createGain();
            g1.gain.setValueAtTime(0.001, t0);
            g1.gain.linearRampToValueAtTime(0.95, t0 + 0.004);
            g1.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
            n1.connect(bp1); bp1.connect(g1); g1.connect(sp.input);

            // Powdery crystal crunch
            const n2 = this._noiseSrc(this.whiteBuf, t0, t0 + 0.08);
            const bp2 = ctx.createBiquadFilter();
            bp2.type = 'bandpass';
            bp2.frequency.value = this._safeFreq(rand(2200, 4400));
            bp2.Q.value = 1.6;
            const g2 = ctx.createGain();
            g2.gain.setValueAtTime(0.001, t0 + 0.004);
            g2.gain.linearRampToValueAtTime(0.32, t0 + 0.012);
            g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.068);
            n2.connect(bp2); bp2.connect(g2); g2.connect(sp.input);

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + dur + 0.03);
        }

        // Steel-on-steel bayonet melee clash
        playBayonetClash(at) {
            const release = this._acquire('melee');
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.86, 1.16);
            const sp = this._spatialOut(at, { gain: 0.28, reverb: 0.22 });
            const t0 = ctx.currentTime + sp.h.lag;
            const dur = 0.26;

            // Metallic blade clang partials
            for (const [f, amp, dec] of [[1420, 0.45, 0.12], [2290, 0.35, 0.09], [3640, 0.26, 0.065]]) {
                const o = ctx.createOscillator();
                o.type = 'sine';
                o.frequency.value = this._safeFreq(f * pVar);
                const g = ctx.createGain();
                g.gain.setValueAtTime(0.001, t0);
                g.gain.linearRampToValueAtTime(amp, t0 + 0.002);
                g.gain.exponentialRampToValueAtTime(0.001, t0 + dec);
                o.connect(g); g.connect(sp.input);
                o.start(t0); o.stop(t0 + dec + 0.02);
            }

            // Steel scrape + body thud
            const sc = this._noiseSrc(this.whiteBuf, t0, t0 + 0.12);
            const sbp = ctx.createBiquadFilter();
            sbp.type = 'bandpass';
            sbp.frequency.setValueAtTime(this._safeFreq(4400 * pVar), t0);
            sbp.frequency.exponentialRampToValueAtTime(1800, t0 + 0.09);
            sbp.Q.value = 3.2;
            const sg = ctx.createGain();
            sg.gain.setValueAtTime(0.001, t0);
            sg.gain.linearRampToValueAtTime(0.45, t0 + 0.004);
            sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.095);
            sc.connect(sbp); sbp.connect(sg); sg.connect(sp.input);

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + dur);
        }

        // Mills grenade pin pull & lever click
        playPin(at) {
            const release = this._acquire('ui');
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: 0.2, reverb: 0.1 });
            const t0 = ctx.currentTime + sp.h.lag;

            for (const [off, f, dec] of [[0, 3650, 0.055], [0.02, 5400, 0.045], [0.24, 2450, 0.05]]) {
                const o = ctx.createOscillator();
                o.type = 'sine';
                o.frequency.value = this._safeFreq(f * rand(0.95, 1.05));
                const g = ctx.createGain();
                g.gain.setValueAtTime(0.001, t0 + off);
                g.gain.linearRampToValueAtTime(0.45, t0 + off + 0.002);
                g.gain.exponentialRampToValueAtTime(0.001, t0 + off + dec);
                o.connect(g); g.connect(sp.input);
                o.start(t0 + off); o.stop(t0 + off + dec + 0.015);
            }

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + 0.36);
        }

        // Heavy Machine Gun belt reload & cocking clack
        playGunClack(at) {
            const release = this._acquire('ui');
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: 0.28, reverb: 0.16 });
            const t0 = ctx.currentTime + sp.h.lag;

            const hits = [
                [0.00, 720, 0.04, 0.7],
                [0.14, 1850, 0.02, 0.35],
                [0.19, 1980, 0.02, 0.35],
                [0.24, 1780, 0.02, 0.35],
                [0.44, 540, 0.045, 0.9],
                [0.56, 860, 0.035, 0.8]
            ];
            for (const [off, freq, dec, amp] of hits) {
                const ts = t0 + off;
                const s = this._noiseSrc(this.whiteBuf, ts, ts + dec + 0.01);
                const bp = ctx.createBiquadFilter();
                bp.type = 'bandpass';
                bp.frequency.value = this._safeFreq(freq * rand(0.95, 1.05));
                bp.Q.value = 9.5;
                const g = ctx.createGain();
                g.gain.setValueAtTime(0.001, ts);
                g.gain.linearRampToValueAtTime(amp, ts + 0.002);
                g.gain.exponentialRampToValueAtTime(0.001, ts + dec);
                s.connect(bp); bp.connect(g); g.connect(sp.input);
            }

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + 0.72);
        }

        // Promotion 1916 Brass Bugle Call (warm filtered brass triad + winter field reverb)
        playPromotionChime() {
            const release = this._acquire('ui', true);
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(null, { bus: this.voiceBus, gain: 0.16, reverb: 0.45 });
            const t0 = ctx.currentTime + 0.01;
            const notes = [
                [0.00, 392.00, 0.14], // G4
                [0.14, 523.25, 0.14], // C5
                [0.28, 659.25, 0.56]  // E5
            ];

            for (const [off, freq, len] of notes) {
                const ts = t0 + off;
                const osc = ctx.createOscillator();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(freq * 0.992, ts);
                osc.frequency.linearRampToValueAtTime(freq, ts + 0.025);

                const lp = ctx.createBiquadFilter();
                lp.type = 'lowpass';
                lp.frequency.setValueAtTime(900, ts);
                lp.frequency.linearRampToValueAtTime(2800, ts + 0.04);
                lp.frequency.exponentialRampToValueAtTime(1400, ts + len);
                lp.Q.value = 1.6;

                const g = ctx.createGain();
                g.gain.setValueAtTime(0.0001, ts);
                g.gain.linearRampToValueAtTime(0.85, ts + 0.022);
                g.gain.linearRampToValueAtTime(0.74, ts + len - 0.06);
                g.gain.exponentialRampToValueAtTime(0.0001, ts + len);

                osc.connect(lp); lp.connect(g); g.connect(sp.input);
                osc.start(ts); osc.stop(ts + len + 0.02);
            }

            this._scheduleRelease(release, sp.cleanup, 1.05);
        }

        // =================================================================
        // 5. ALBATROS D.I AIR STRIKE SFX (100% Procedural Web Audio API)
        // =================================================================

        // Twin Synchronized Spandau 08/15 Aerial Strafing Burst + Snow Impact Patters
        playAirStrafe(at) {
            const release = this._acquire('air', true);
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: 0.56, reverb: 0.44 });
            const t0 = ctx.currentTime + sp.h.lag;
            const rounds = 5;
            const gap = 0.056; // ~1050 RPM twin synchronized aerial MGs

            for (let i = 0; i < rounds; i++) {
                const ts = t0 + i * gap + rand(-0.004, 0.004);
                const pVar = rand(0.92, 1.08);

                // Overhead propeller-synchronized twin Spandau metallic bark
                const crack = this._noiseSrc(this.whiteBuf, ts, ts + 0.042);
                const bp = ctx.createBiquadFilter();
                bp.type = 'bandpass';
                bp.frequency.setValueAtTime(this._safeFreq(2450 * pVar), ts);
                bp.frequency.exponentialRampToValueAtTime(620, ts + 0.036);
                bp.Q.value = 1.6;
                const cg = ctx.createGain();
                cg.gain.setValueAtTime(0.001, ts);
                cg.gain.linearRampToValueAtTime(0.95, ts + 0.002);
                cg.gain.exponentialRampToValueAtTime(0.001, ts + 0.038);
                crack.connect(bp); bp.connect(cg); cg.connect(sp.input);

                // Tight mechanical breech punch
                const punch = ctx.createOscillator();
                punch.type = 'triangle';
                punch.frequency.setValueAtTime(215 * pVar, ts);
                punch.frequency.exponentialRampToValueAtTime(72, ts + 0.032);
                const pg = ctx.createGain();
                pg.gain.setValueAtTime(0.001, ts);
                pg.gain.linearRampToValueAtTime(0.52, ts + 0.002);
                pg.gain.exponentialRampToValueAtTime(0.001, ts + 0.036);
                punch.connect(pg); pg.connect(sp.input);
                punch.start(ts); punch.stop(ts + 0.042);

                // Bullet snapping into frozen snow below (~45ms after muzzle burst)
                const ti = ts + 0.045 + rand(0, 0.015);
                const snow = this._noiseSrc(this.pinkBuf, ti, ti + 0.055);
                const sbp = ctx.createBiquadFilter();
                sbp.type = 'bandpass';
                sbp.frequency.value = this._safeFreq(rand(620, 1450));
                sbp.Q.value = 1.4;
                const sg = ctx.createGain();
                sg.gain.setValueAtTime(0.001, ti);
                sg.gain.linearRampToValueAtTime(0.46, ti + 0.004);
                sg.gain.exponentialRampToValueAtTime(0.001, ti + 0.048);
                snow.connect(sbp); sbp.connect(sg); sg.connect(sp.input);
            }

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + rounds * gap + 0.18);
        }

        // 1916 Steel Fléchette Rain: chilling metallic curtain whistling from sky + dart thuds/pings
        playFlechetteRain(at) {
            const release = this._acquire('air', true);
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: 0.62, reverb: 0.56 });
            const t0 = ctx.currentTime + sp.h.lag;
            const totalDur = 1.65;

            // Layer 1: Eerie shimmering metallic air hiss (hundreds of finned steel darts slicing air)
            const rush = this._noiseSrc(this.whiteBuf, t0, t0 + 1.15);
            const rushBP = ctx.createBiquadFilter();
            rushBP.type = 'bandpass';
            rushBP.frequency.setValueAtTime(4800, t0);
            rushBP.frequency.exponentialRampToValueAtTime(1650, t0 + 1.05);
            rushBP.Q.value = 2.6;
            const rushG = ctx.createGain();
            rushG.gain.setValueAtTime(0.0001, t0);
            rushG.gain.exponentialRampToValueAtTime(0.52, t0 + 0.28);
            rushG.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.12);
            rush.connect(rushBP); rushBP.connect(rushG); rushG.connect(sp.input);

            // Layer 2: Multi-voice sweeping steel whistle harmonics (chilling high-pitched flutter)
            for (let i = 0; i < 6; i++) {
                const ts = t0 + i * rand(0.05, 0.11);
                const d = rand(0.52, 0.85);
                const o = ctx.createOscillator();
                o.type = 'sine';
                const fStart = rand(2900, 4900);
                o.frequency.setValueAtTime(this._safeFreq(fStart), ts);
                o.frequency.exponentialRampToValueAtTime(this._safeFreq(fStart * rand(0.36, 0.54)), ts + d);
                const g = ctx.createGain();
                g.gain.setValueAtTime(0.0001, ts);
                g.gain.linearRampToValueAtTime(rand(0.09, 0.16), ts + d * 0.35);
                g.gain.exponentialRampToValueAtTime(0.0001, ts + d);
                o.connect(g); g.connect(sp.input);
                o.start(ts); o.stop(ts + d + 0.02);
            }

            // Layer 3: Rapid hail of darts piercing snow, timber & steel helmets
            for (let i = 0; i < 16; i++) {
                const ti = t0 + 0.42 + Math.random() * 0.88;
                const metallic = Math.random() < 0.34;
                if (metallic) {
                    const ping = ctx.createOscillator();
                    ping.type = 'sine';
                    ping.frequency.setValueAtTime(this._safeFreq(rand(1850, 3900)), ti);
                    ping.frequency.exponentialRampToValueAtTime(this._safeFreq(rand(950, 1650)), ti + 0.075);
                    const pg = ctx.createGain();
                    pg.gain.setValueAtTime(0.001, ti);
                    pg.gain.linearRampToValueAtTime(0.18, ti + 0.002);
                    pg.gain.exponentialRampToValueAtTime(0.001, ti + 0.07);
                    ping.connect(pg); pg.connect(sp.input);
                    ping.start(ti); ping.stop(ti + 0.085);
                } else {
                    const imp = this._noiseSrc(this.pinkBuf, ti, ti + 0.05);
                    const ibp = ctx.createBiquadFilter();
                    ibp.type = 'bandpass';
                    ibp.frequency.value = this._safeFreq(rand(420, 1300));
                    ibp.Q.value = 1.6;
                    const ig = ctx.createGain();
                    ig.gain.setValueAtTime(0.001, ti);
                    ig.gain.linearRampToValueAtTime(rand(0.22, 0.38), ti + 0.003);
                    ig.gain.exponentialRampToValueAtTime(0.001, ti + 0.044);
                    imp.connect(ibp); ibp.connect(ig); ig.connect(sp.input);
                }
            }

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + totalDur + 0.08);
        }

        // Compact 1916 Finned Air Bomb Drop Whistle (short, crisp pitch drop)
        playAirBombWhistle(at, duration = 0.9) {
            const release = this._acquire('air', true);
            if (!release) return;

            const ctx = this.ctx;
            const dur = clamp(duration || 0.9, 0.45, 1.4);
            const sp = this._spatialOut(at, { gain: 0.42, reverb: 0.42 });
            const t0 = ctx.currentTime + 0.01;
            const tEnd = t0 + dur;

            const air = this._noiseSrc(this.whiteBuf, t0, tEnd + 0.03);
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.setValueAtTime(this._safeFreq(3100), t0);
            bp.frequency.exponentialRampToValueAtTime(780, tEnd);
            bp.Q.value = 13.5;

            const whistle = ctx.createOscillator();
            whistle.type = 'sine';
            whistle.frequency.setValueAtTime(2950, t0);
            whistle.frequency.exponentialRampToValueAtTime(740, tEnd);
            const wg = ctx.createGain();
            wg.gain.value = 0.22;

            const env = ctx.createGain();
            env.gain.setValueAtTime(0.0001, t0);
            env.gain.exponentialRampToValueAtTime(0.92, tEnd - 0.04);
            env.gain.linearRampToValueAtTime(0.0001, tEnd);

            air.connect(bp); bp.connect(env);
            whistle.connect(wg); wg.connect(env);
            env.connect(sp.input);
            whistle.start(t0); whistle.stop(tEnd + 0.02);

            this._scheduleRelease(release, sp.cleanup, dur + 0.1);
        }

        // Compact 1916 Aerial Bomb Blast (punchier than Mills grenade, tighter than heavy artillery)
        playAirBombBlast(at) {
            const release = this._acquire('blast', true);
            if (!release) return;

            const ctx = this.ctx;
            const pVar = rand(0.94, 1.06);
            const sp = this._spatialOut(at, { gain: 1.12, reverb: 0.62 });
            const t0 = ctx.currentTime + sp.h.lag;
            const totalDur = 1.65;

            const drive = ctx.createWaveShaper();
            drive.curve = this.hardCurve;
            drive.connect(sp.input);

            // Sharp aerial detonation crack
            const snap = this._noiseSrc(this.whiteBuf, t0, t0 + 0.11);
            const sBP = ctx.createBiquadFilter();
            sBP.type = 'bandpass';
            sBP.frequency.setValueAtTime(this._safeFreq(3400 * pVar), t0);
            sBP.frequency.exponentialRampToValueAtTime(520, t0 + 0.09);
            sBP.Q.value = 0.85;
            const sG = ctx.createGain();
            sG.gain.setValueAtTime(0.001, t0);
            sG.gain.linearRampToValueAtTime(1.15, t0 + 0.002);
            sG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.095);
            snap.connect(sBP); sBP.connect(sG); sG.connect(drive);

            // Compact sub-bass punch (128 Hz -> 32 Hz)
            const sub = ctx.createOscillator();
            sub.type = 'sine';
            sub.frequency.setValueAtTime(128 * pVar, t0);
            sub.frequency.exponentialRampToValueAtTime(32, t0 + 0.28);
            const subG = ctx.createGain();
            subG.gain.setValueAtTime(0.001, t0);
            subG.gain.linearRampToValueAtTime(1.08, t0 + 0.004);
            subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.44);
            sub.connect(subG); subG.connect(sp.input);
            sub.start(t0); sub.stop(t0 + 0.48);

            // Rolling snow/debris blast body
            const body = this._noiseSrc(this.brownBuf, t0, t0 + 1.35);
            const bLP = ctx.createBiquadFilter();
            bLP.type = 'lowpass';
            bLP.frequency.setValueAtTime(this._safeFreq(2100 * pVar), t0);
            bLP.frequency.exponentialRampToValueAtTime(150, t0 + 1.15);
            const bG = ctx.createGain();
            bG.gain.setValueAtTime(0.001, t0);
            bG.gain.linearRampToValueAtTime(0.92, t0 + 0.012);
            bG.gain.exponentialRampToValueAtTime(0.001, t0 + 1.28);
            body.connect(bLP); bLP.connect(bG); bG.connect(drive);

            this.duck(at, 0.42, 0.36);

            this._scheduleRelease(release, () => {
                try { drive.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + totalDur + 0.06);
        }

        // =================================================================
        // BRITISH CAVALRY PROCEDURAL SFX (Hooves in Snow, Equine Whinny, 1916 Bugle)
        // =================================================================

        // Rhythmic muffled snow/frozen-earth hoofbeat (layered low thud + packed snow crunch)
        playHoofbeat(at, speedRatio = 0.7) {
            const release = this._acquire('hoof', false);
            if (!release) return;

            const ctx = this.ctx;
            const spd = clamp(speedRatio || 0.7, 0.25, 1.3);
            const sp = this._spatialOut(at, { gain: 0.26 + spd * 0.20, reverb: 0.16 });
            const t0 = ctx.currentTime + sp.h.lag;

            // Two quick staggered hoof strikes (gallop pair feel)
            const strikes = spd > 0.55 ? [0, rand(0.055, 0.082)] : [0];
            for (let i = 0; i < strikes.length; i++) {
                const ts = t0 + strikes[i];
                const pVar = rand(0.88, 1.14);

                // Layer 1: Frozen turf / packed snow hoof thud
                const thud = ctx.createOscillator();
                thud.type = 'triangle';
                thud.frequency.setValueAtTime(this._safeFreq((112 + spd * 24) * pVar), ts);
                thud.frequency.exponentialRampToValueAtTime(42, ts + 0.052);
                const thG = ctx.createGain();
                thG.gain.setValueAtTime(0.001, ts);
                thG.gain.linearRampToValueAtTime(0.55 * (i === 0 ? 1 : 0.78), ts + 0.004);
                thG.gain.exponentialRampToValueAtTime(0.001, ts + 0.062);
                thud.connect(thG); thG.connect(sp.input);
                thud.start(ts); thud.stop(ts + 0.07);

                // Layer 2: Crisp snow crunch & horseshoe clack
                const crunch = this._noiseSrc(this.pinkBuf, ts, ts + 0.075);
                const cBP = ctx.createBiquadFilter();
                cBP.type = 'bandpass';
                cBP.frequency.value = this._safeFreq(rand(820, 1550) * pVar);
                cBP.Q.value = 1.45;
                const cG = ctx.createGain();
                cG.gain.setValueAtTime(0.001, ts);
                cG.gain.linearRampToValueAtTime(0.46 * (i === 0 ? 1 : 0.8), ts + 0.006);
                cG.gain.exponentialRampToValueAtTime(0.001, ts + 0.068);
                crunch.connect(cBP); cBP.connect(cG); cG.connect(sp.input);
            }

            this._scheduleRelease(release, sp.cleanup, sp.h.lag + 0.24);
        }

        // Procedural formant-filtered horse whinny / distressed snort
        playHorseWhinny(at, distressed = false) {
            const release = this._acquire('horse', distressed);
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: distressed ? 0.54 : 0.44, reverb: 0.42 });
            const t0 = ctx.currentTime + sp.h.lag;
            const dur = distressed ? rand(0.62, 0.88) : rand(0.52, 0.74);

            // Glottal source with equine rapid vibrato (11–14 Hz)
            const src = ctx.createOscillator();
            src.type = 'sawtooth';
            const fTop = distressed ? rand(620, 740) : rand(510, 620);
            const fBot = distressed ? rand(240, 310) : rand(210, 270);
            src.frequency.setValueAtTime(this._safeFreq(fTop * 0.82), t0);
            src.frequency.exponentialRampToValueAtTime(this._safeFreq(fTop), t0 + dur * 0.16);
            src.frequency.exponentialRampToValueAtTime(this._safeFreq(fBot), t0 + dur);

            const vib = ctx.createOscillator();
            vib.type = 'sine';
            vib.frequency.setValueAtTime(rand(11.5, 14.5), t0);
            const vibG = ctx.createGain();
            vibG.gain.setValueAtTime(distressed ? 42 : 30, t0);
            vib.connect(vibG); vibG.connect(src.frequency);

            const drive = ctx.createWaveShaper();
            drive.curve = this.voiceCurve;
            src.connect(drive);

            const sum = ctx.createGain();
            sum.gain.setValueAtTime(0.0001, t0);
            sum.gain.linearRampToValueAtTime(0.95, t0 + 0.045);
            sum.gain.setValueAtTime(0.82, t0 + dur * 0.45);
            sum.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
            sum.connect(sp.input);

            // 3 equine vocal-tract formants (F1/F2/F3)
            const formants = distressed
                ? [[680, 5.2, 0.85], [1480, 6.0, 0.75], [2650, 7.5, 0.45]]
                : [[560, 4.8, 0.85], [1260, 5.6, 0.70], [2350, 7.0, 0.40]];
            const filters = formants.map(([freq, q, gVal]) => {
                const bp = ctx.createBiquadFilter();
                bp.type = 'bandpass';
                bp.frequency.setValueAtTime(this._safeFreq(freq * 1.15), t0);
                bp.frequency.exponentialRampToValueAtTime(this._safeFreq(freq * 0.78), t0 + dur);
                bp.Q.value = q;
                const fg = ctx.createGain();
                fg.gain.value = gVal;
                drive.connect(bp); bp.connect(fg); fg.connect(sum);
                return [bp, fg];
            });

            // Breathy nostril snort burst at start/end
            const snort = this._noiseSrc(this.pinkBuf, t0, t0 + dur * 0.55);
            const sBP = ctx.createBiquadFilter();
            sBP.type = 'bandpass';
            sBP.frequency.value = 1150;
            sBP.Q.value = 1.9;
            const sG = ctx.createGain();
            sG.gain.setValueAtTime(0.001, t0);
            sG.gain.linearRampToValueAtTime(0.28, t0 + 0.03);
            sG.gain.exponentialRampToValueAtTime(0.001, t0 + dur * 0.52);
            snort.connect(sBP); sBP.connect(sG); sG.connect(sp.input);

            src.start(t0); src.stop(t0 + dur + 0.03);
            vib.start(t0); vib.stop(t0 + dur + 0.03);

            this._scheduleRelease(release, () => {
                try { drive.disconnect(); sum.disconnect(); for (const [a, b] of filters) { a.disconnect(); b.disconnect(); } } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + dur + 0.12);
        }

        // 1916 British Cavalry "Charge!" Brass Bugle Call + Metallic Sabre Draw/Clash
        playCavalryBugle(at) {
            const release = this._acquire('bugle', true);
            if (!release) return;

            const ctx = this.ctx;
            const sp = this._spatialOut(at, { gain: 0.62, reverb: 0.62 });
            const t0 = ctx.currentTime + sp.h.lag;

            // Classic British Cavalry Charge motif: G4 -> C5 -> E5 -> G5 (quick) -> E5 -> G5 (held)
            const notes = [
                [392.0, 0.00, 0.13],
                [523.25, 0.14, 0.13],
                [659.25, 0.28, 0.14],
                [783.99, 0.43, 0.24],
                [659.25, 0.69, 0.12],
                [783.99, 0.82, 0.54]
            ];

            const brassDrive = ctx.createWaveShaper();
            brassDrive.curve = this.warmCurve;
            const bellLP = ctx.createBiquadFilter();
            bellLP.type = 'lowpass';
            bellLP.frequency.value = 3200;
            bellLP.Q.value = 1.6;
            const bellPeak = ctx.createBiquadFilter();
            bellPeak.type = 'peaking';
            bellPeak.frequency.value = 1280;
            bellPeak.Q.value = 2.4;
            bellPeak.gain.value = 5.5;
            brassDrive.connect(bellPeak); bellPeak.connect(bellLP); bellLP.connect(sp.input);

            for (const [freq, off, dur] of notes) {
                const ts = t0 + off;
                const te = ts + dur;
                const o1 = ctx.createOscillator();
                const o2 = ctx.createOscillator();
                o1.type = 'sawtooth';
                o2.type = 'triangle';
                // Subtle brass lip scoop on attack
                o1.frequency.setValueAtTime(this._safeFreq(freq * 0.975), ts);
                o1.frequency.exponentialRampToValueAtTime(this._safeFreq(freq), ts + 0.028);
                o2.frequency.setValueAtTime(this._safeFreq(freq * 2.002), ts);

                const g = ctx.createGain();
                g.gain.setValueAtTime(0.0001, ts);
                g.gain.linearRampToValueAtTime(0.42, ts + 0.022);
                g.gain.setValueAtTime(0.36, Math.max(ts + 0.03, te - 0.05));
                g.gain.exponentialRampToValueAtTime(0.0001, te + 0.04);

                const g2 = ctx.createGain();
                g2.gain.value = 0.24;

                o1.connect(g);
                o2.connect(g2); g2.connect(g);
                g.connect(brassDrive);

                o1.start(ts); o1.stop(te + 0.06);
                o2.start(ts); o2.stop(te + 0.06);
            }

            // Layered metallic sabre draw & steel shimmer right behind the first brass notes
            const tsab = t0 + 0.16;
            const ring1 = ctx.createOscillator();
            ring1.type = 'sine';
            ring1.frequency.setValueAtTime(3150, tsab);
            ring1.frequency.exponentialRampToValueAtTime(2280, tsab + 0.34);
            const ring2 = ctx.createOscillator();
            ring2.type = 'sine';
            ring2.frequency.setValueAtTime(4820, tsab);
            ring2.frequency.exponentialRampToValueAtTime(3690, tsab + 0.26);
            const rg = ctx.createGain();
            rg.gain.setValueAtTime(0.001, tsab);
            rg.gain.linearRampToValueAtTime(0.16, tsab + 0.014);
            rg.gain.exponentialRampToValueAtTime(0.001, tsab + 0.36);
            ring1.connect(rg); ring2.connect(rg); rg.connect(sp.input);
            ring1.start(tsab); ring1.stop(tsab + 0.38);
            ring2.start(tsab); ring2.stop(tsab + 0.38);

            this._scheduleRelease(release, () => {
                try { brassDrive.disconnect(); bellPeak.disconnect(); bellLP.disconnect(); } catch (_) {}
                sp.cleanup();
            }, sp.h.lag + 1.65);
        }
    }

    return new SoundFX();
})();
