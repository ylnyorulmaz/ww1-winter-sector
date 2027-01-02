import * as THREE from 'three';
import { MG, MOODS, MOOD_TONE, MORALE_SHAKEN, MORALE_BREAK } from '../units/vehicles.js';
import { MORTAR, SQUADS, heavyGun, mortars, squads, state, tankUnit, units, ownGun } from '../core/state.js';
import { TAKE_OVER, beginTurn, houseHeldBy, rememberSurvivors } from '../sim/battle.js';
import { scene, updateCamera } from '../world/world.js';
import { squadMood, squadOf } from '../units/soldier.js';

export const container = document.getElementById('canvas-container');
export const marqueeBox = document.getElementById('marquee-box');
export const barksLayer = document.getElementById('barks-layer');
export const dossierTooltip = document.getElementById('dossier-tooltip');
export const toastEl = document.getElementById('toast');
export const hudFriendlyInf = document.getElementById('hud-friendly-inf');
export const hudEnemyInf = document.getElementById('hud-enemy-inf');
export const hudTankHpBar = document.getElementById('hud-tank-hp-bar');
export const hudTankHpTxt = document.getElementById('hud-tank-hp-txt');
export const selSummaryEl = document.getElementById('sel-summary');
export const btnBayonet = document.getElementById('btn-bayonet');
export const bayonetLabel = document.getElementById('bayonet-label'), bombCount = document.getElementById('bomb-count');
document.getElementById('squad-cards').innerHTML = SQUADS.map((s) => `<button id="squad-${s.no}" class="squad-card" style="--squad:${s.css}" title="${s.no}. mangayı seç"><span class="text-[11px] font-bold"><span style="color:${s.css}">${s.no}. MANGA</span> <span id="squad-${s.no}-count" class="text-slate-100"></span></span><span id="squad-${s.no}-pips" class="pips"></span><span id="squad-${s.no}-leader" class="text-[10px] text-slate-300"></span><span id="squad-${s.no}-doing" class="text-[10px] text-slate-400"></span></button>`).join('') + `<button id="squad-tank" class="squad-card" title="Mark I tankını seç"><span class="text-[11px] font-bold" style="color:#fcd34d">TANK</span><span id="squad-tank-count" class="text-slate-100"></span><span class="text-[10px] text-slate-400">Iron Duke</span></button>`;
export const phaseTitle = document.getElementById('phase-title'), phaseNote = document.getElementById('phase-note'), phaseGrip = document.getElementById('phase-grip');
export const btnBomb = document.getElementById('btn-bomb'), bombLabel = document.getElementById('bomb-label'), hudGun = document.getElementById('hud-mg');
export const btnPromote = document.getElementById('btn-promote');
export const outcomeModal = document.getElementById('outcome-modal');
export const dropOverlay = document.getElementById('drop-overlay');
export const glbInput = document.getElementById('glb-input');

export let toastTimer = null;
export function showToast(msg, dur = 3000) {
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, dur);
}
// =========================================================================
// 10. HOVER DOSSIER, HUD & ORDERS
// =========================================================================
export const moraleColor = (m, panic) => panic || m < MORALE_BREAK ? '#f87171' : m < MORALE_SHAKEN ? '#fbbf24' : m < 70 ? '#93c5fd' : '#6ee7b7';
export const moraleWord = (m, panic) => panic ? 'Panikte' : m < MORALE_SHAKEN ? 'Sarsıldı' : m < 70 ? 'Ayakta' : 'Sağlam';
// Average morale of each side on the top bar, with the number of men who cannot fight right now
export function updateMoraleHUD() {
    for (const [team, bar, txt] of [['friendly', 'hud-morale-bar', 'hud-morale-txt'], ['enemy', 'hud-enemy-morale-bar', 'hud-enemy-morale-txt']]) {
        const men = squadOf(team).filter(u => u.alive), panicking = men.filter(u => u.panic).length, m = men.length ? men.reduce((n, u) => n + u.morale, 0) / men.length : 0;
        const barEl = document.getElementById(bar), txtEl = document.getElementById(txt);
        barEl.style.width = `${Math.round(m)}%`; barEl.style.background = moraleColor(m, false);
        txtEl.textContent = panicking ? `${panicking} panikte` : '';
    }
    const line = (g, el, name, silent, color) => { const manned = g.man('gunner'); el.textContent = !g.ready ? `${name}: parçalandı` : !manned ? `${name}: ${silent}` : `${name}: ${Math.max(0, Math.round(g.hp))} can · ${g.reloading > 0 ? 'şerit' : g.rounds + '/' + MG.belt}`; el.style.color = !g.ready || !manned ? '#94a3b8' : g.reloading > 0 ? '#fde68a' : color; };
    if (heavyGun) line(heavyGun, hudGun, 'MG 08', 'susturuldu', '#fb7185'); const own = document.getElementById('hud-own-mg'); if (ownGun && ownGun.base.visible) line(ownGun, own, 'Vickers', 'boşta', '#6ee7b7'); else own.textContent = '';
    const mortarHud = document.getElementById('hud-own-mortar'); if (mortarHud) { const live = mortars.filter((m) => m.ready); mortarHud.textContent = live.length ? live.map((m) => `Havan: ${Math.max(0, Math.round(m.hp))} can · ${m.stateLabel}`).join(' · ') : ''; mortarHud.style.color = '#6ee7b7'; }
}

export let cardShown = '';
export function updateDossierTooltip() {
    const u = state.hoveredUnit;
    if (!u || !u.alive) { dossierTooltip.style.display = 'none'; dossierTooltip.classList.remove('pinned'); state.pinned = false; state.hoveredUnit = null; return; }

    let html = '';
    if (u.type === 'tank') {
        const hpPct = Math.round((u.hp / u.maxHp) * 100);
        html = `
            <div class="flex items-center justify-between border-b border-slate-700/80 pb-1.5 mb-2">
                <div>
                    <div class="text-amber-300 font-bold text-xs">${u.name}</div>
                    <div class="text-[10px] text-slate-400">${u.regiment}</div>
                </div>
                <span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">${hpPct}%</span>
            </div>
            <div class="text-[10px] text-slate-400 uppercase mb-1">Crew Roster (5) • Kills: <span class="text-amber-200 font-bold">${u.kills}</span></div>
            <div class="space-y-1 text-[11px]">
                ${u.crew.map(c => `<div class="flex justify-between"><span class="text-slate-400">${c.role}:</span><span class="text-slate-100">${c.rank} ${c.name}</span></div>`).join('')}
            </div>
        `;
    } else if (u.type === 'mortar') {
        const hpPct = Math.round((u.hp / u.maxHp) * 100);
        html = `
            <div class="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                <div>
                    <div class="text-emerald-300 font-bold text-[13px]">Stokes Havan Mevzisi</div>
                    <div class="text-[10px] text-amber-300">Dolaylı ateş · ${MORTAR.min}–${MORTAR.max} m</div>
                    <div class="text-[10px] text-slate-400">4. Royal Fusiliers, havan takımı</div>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/70 text-emerald-200">BİZDEN</span>
            </div>
            <div class="flex justify-between text-[10px]"><span class="text-slate-400">Sağlık</span><span class="text-slate-200">${Math.max(0, Math.round(u.hp))}</span></div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full bg-emerald-400" style="width:${hpPct}%"></div></div>
            <div class="mt-1.5 pt-1.5 border-t border-slate-700/60 text-[10px] text-slate-400">Şu an: <strong class="text-slate-100">${u.stateLabel}</strong></div>
            <div class="text-[10px] text-slate-400">Menzil: <strong class="text-slate-100">${MORTAR.min}–${MORTAR.max} m</strong></div>
        `;
    } else if (u.type === 'sniper') {
        const hpPct = Math.round((u.hp / u.maxHp) * 100);
        html = `
            <div class="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                <div>
                    <div class="text-rose-300 font-bold text-[13px]">${u.name}</div>
                    <div class="text-[10px] text-amber-300">Keskin Nişancı · ${u.rifle}</div>
                    <div class="text-[10px] text-slate-400">112. Baden Piyade Alayı</div>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-rose-900/70 text-rose-200">DÜŞMAN</span>
            </div>
            <div class="flex justify-between text-[10px]"><span class="text-slate-400">Sağlık</span><span class="text-slate-400">Vurduğu: <strong class="text-amber-300">${u.kills}</strong></span></div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full bg-rose-400" style="width:${hpPct}%"></div></div>
            <div class="mt-1.5 pt-1.5 border-t border-slate-700/60 text-[10px] text-slate-400">Şu an: <strong class="text-slate-100">${u.stateLabel}</strong></div>
        `;
    } else {
        const isF = u.team === 'friendly', hpPct = Math.round((u.hp / u.maxHp) * 100), pal = u.friend;
        const unit = u.squad ? `<span style="color:${u.squad.css}">${u.squad.no}. Manga</span> · 4. Royal Fusiliers` : u.role ? '112. Baden Alayı, makineli bölüğü' : '112. Baden Piyade Alayı';
        const mood = u.mood && MOODS[u.mood[0]], lines = mood && mood.lines(u), line = lines && lines[(u.age + u.name.length) % lines.length]; // the same man says the same thing, it does not flicker
        const friendLine = !pal ? '' : `<div class="text-slate-400">Arkadaşı: <span class="${pal.alive ? 'text-slate-200' : 'text-rose-300'}">${pal.name}${pal.fled ? ' (kaçtı)' : pal.alive ? '' : ' †'}</span></div>`;
        html = `
            <div class="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                <div>
                    <div class="${isF ? 'text-emerald-300' : 'text-rose-300'} font-bold text-[13px]">${u.name}</div>
                    <div class="text-[10px] text-amber-300">${u.getRankTitle()}</div>
                    <div class="text-[10px] text-slate-400">${unit}</div>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded ${isF ? 'bg-emerald-900/70 text-emerald-200' : 'bg-rose-900/70 text-rose-200'}">${isF ? 'BİZDEN' : 'DÜŞMAN'}</span>
            </div>
            <div class="text-[10px] mb-2"><div class="text-slate-400">${u.age} yaşında, ${u.home}, ${u.trade}</div>${friendLine}</div>
            ${mood ? `<div class="rounded-md px-2 py-1.5 mb-2" style="background:rgba(30,41,59,0.75);border-left:3px solid ${MOOD_TONE[mood.tone]}"><div class="text-[11px] font-bold" style="color:${MOOD_TONE[mood.tone]}">${mood.title}</div><div class="text-[11px] text-slate-100 italic my-0.5">“${line}”</div><div class="text-[10px] text-slate-400">${u.mood[1]}</div></div>` : ''}
            <div class="flex justify-between text-[10px]"><span class="text-slate-400">Sağlık</span><span class="text-slate-400">Vurduğu: <strong class="text-amber-300">${u.kills}</strong></span></div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full ${isF ? 'bg-emerald-400' : 'bg-rose-400'}" style="width:${hpPct}%"></div></div>
            <div class="flex justify-between text-[10px]">
                <span class="text-slate-400">Moral</span><strong style="color:${moraleColor(u.morale, u.panic)}">${Math.round(u.morale)} · ${moraleWord(u.morale, u.panic)}</strong>
            </div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1"><div class="h-full" style="width:${Math.round(u.morale)}%;background:${moraleColor(u.morale, u.panic)}"></div></div>
            ${u.moraleFactors.slice(0, 3).map(([label, v]) => `<div class="flex justify-between text-[10px]"><span class="text-slate-400">${label}</span><span class="${v > 0 ? 'text-emerald-300' : 'text-rose-300'}">${v > 0 ? '+' : ''}${v}</span></div>`).join('')}
            <div class="mt-1.5 pt-1.5 border-t border-slate-700/60 text-[10px] text-slate-400">Şu an: <strong class="text-slate-100">${u.stateLabel}</strong></div>
        `;
    }

    if (html !== cardShown) { dossierTooltip.innerHTML = cardShown = html; dossierTooltip.dataset.w = ''; }
    dossierTooltip.style.display = 'block';
    if (!dossierTooltip.dataset.w) { dossierTooltip.dataset.w = String(dossierTooltip.offsetWidth); dossierTooltip.dataset.h = String(dossierTooltip.offsetHeight); }
    const pad = 16, w = +dossierTooltip.dataset.w, h = +dossierTooltip.dataset.h;
    let lx = state.mouseScreen.x + pad, ly = state.mouseScreen.y + pad;
    if (lx + w > window.innerWidth - 6) lx = state.mouseScreen.x - w - pad;
    ly = Math.max(6, Math.min(ly, window.innerHeight - h - 6));
    dossierTooltip.style.left = '0px';
    dossierTooltip.style.top = '0px';
    if (!state.pinned) dossierTooltip.style.transform = `translate(${lx}px, ${ly}px)`;
}

export const wpGeo = new THREE.RingGeometry(0.55, 0.85, 24); wpGeo.rotateX(-Math.PI / 2);
export const wpRing = new THREE.Mesh(wpGeo, new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
wpRing.visible = false; scene.add(wpRing);

export const pathLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 0.8, gapSize: 0.5, transparent: true, opacity: 0.65 })
);
pathLine.visible = false; scene.add(pathLine);

export function updateHUD() {
    const alliedAlive = units.filter(u => u.team === 'friendly' && u.type === 'infantry' && u.alive).length;
    const enemyAlive = units.filter(u => u.team === 'enemy' && u.alive && !(u.type === 'sniper' && !u.revealed)).length;
    const enemyTotal = units.filter(u => u.team === 'enemy' && (u.type === 'infantry' || (u.type === 'sniper' && (u.revealed || !u.alive)))).length;
    hudFriendlyInf.textContent = `${alliedAlive} / ${squadOf('friendly').length}`;
    hudEnemyInf.textContent = `${enemyAlive} / ${enemyTotal}`;

    const selArr = Array.from(state.selectedUnits);
    const hasTank = selArr.some(u => u.type === 'tank');
    const selInf = selArr.filter(u => u.type === 'infantry');

    const chosen = squads.filter(isPicked).map((s) => `${s.no}.`), parts = [...(chosen.length === 3 ? ['bütün mangalar'] : chosen.length ? [`${chosen.join(' ve ')} manga`] : []), ...(hasTank ? ['Mark I "Iron Duke"'] : [])];
    const doing = squads.filter(isPicked).map((s) => squadDoing(s)[0]).filter((v, i, a) => a.indexOf(v) === i).join(', ');
    selSummaryEl.textContent = parts.length ? `${parts.join(' + ')} · ${selInf.length} asker${doing ? ' · ' + doing : ''}` : 'Bir manga veya tank seç.';
    updateSquadCards();

    const tankOnly = hasTank && selInf.length === 0;
    for (const id of ['btn-cover', 'btn-bayonet', 'btn-bomb']) { const b = document.getElementById(id); if (b) b.hidden = tankOnly; }
    btnPromote.disabled = !squads.some((s) => (!s.leader || !s.leader.alive) && s.men.some((u) => u.alive)); btnPromote.style.display = btnPromote.disabled ? 'none' : '';
    btnBayonet.disabled = selInf.length === 0 || state.bayonetCooldown > 0;
    refreshAimBanner();
}
export function refreshAimBanner() {
    const on = !!(state.tool || state.aimingBomb || state.aimingArty || state.pickingLeader);
    document.body.classList.toggle('aiming', on);
    const banner = document.getElementById('aim-banner');
    if (banner) banner.textContent = state.pickingLeader ? 'Komutan olacak askere tıkla · Esc vazgeç' : 'Haritaya sol tıkla · sağ tık veya Esc vazgeç';
    document.getElementById('btn-bomb')?.classList.toggle('armed', !!state.aimingBomb);
    document.getElementById('btn-arty')?.classList.toggle('armed', !!state.aimingArty);
    document.getElementById('btn-promote')?.classList.toggle('armed', !!state.pickingLeader);
}

export function checkBattleOutcome() {
    if (state.battleEnded) return;
    const alliedAlive = units.some(u => u.team === 'friendly' && u.type === 'infantry' && u.alive && !u.surrendered);
    const enemyAlive = units.some(u => u.team === 'enemy' && u.alive && !u.surrendered && !u.fled);
    if (!alliedAlive) { endBattle(false); return; }
    if (state.phase === 'assault') { if (!enemyAlive || houseHeldBy('friendly')) beginTurn(); return; }
    if (state.phase === 'turn') return;
    if (state.phase === 'counter') return;
    if (!enemyAlive) endBattle(true);
}

export let outcomeTimer = null;
export function endBattle(victory, rout = false) {
    if (state.battleEnded) return;
    state.battleEnded = true; state.endWhy = victory ? 'win' : rout ? 'rout' : 'lose';
    const allies = squadOf('friendly'), garrison = squadOf('enemy');
    const dead = (men) => men.filter(u => !u.alive && !u.fled).length, gone = (men) => men.filter(u => u.fled || u.surrendered).length;
    document.getElementById('outcome-badge').textContent = victory ? 'SECTOR SECURED' : 'ASSAULT REPELLED';
    document.getElementById('outcome-title').textContent = victory ? 'VICTORY' : 'DEFEAT';
    const notes = [victory ? (rout ? 'Garnizonun sinirleri dayanmadı, kalanlar silah bıraktı.' : state.houseOurs ? 'Çiftlik tutuldu, karşı taarruz kırıldı.' : 'Kuzeydeki çiftlik evi elimizde.') : (rout ? 'Birlik dağıldı, ayakta savaşacak kimse kalmadı.' : state.houseOurs ? 'Çiftlik elden gitti.' : 'Taarruz kırıldı, çiftlik evi düşmanda.')];
    if (gone(garrison)) notes.push(`${gone(garrison)} düşman kaçtı ya da teslim oldu.`);
    if (!tankUnit.alive) notes.push('Mark I sahada kaldı.');
    if (state.stats.rallies) notes.push(`Korkan askerlere ${state.stats.rallies} kez cesaret verildi.`);
    const saved = allies.filter((u) => u.wounded && u.rescued).length, hurt = allies.filter((u) => u.wounded).length;
    if (hurt) notes.push(`${hurt} kişi yaralandı, ${saved} tanesi geri getirildi.`);
    const survivors = rememberSurvivors();
    if (victory && state.battleNo < 5 && survivors.length) { state.pending = survivors; notes.push(`Sefer sürüyor. Sonraki savaşa ${survivors.length} kişi geçecek.`); }
    else { state.pending = null; notes.push(victory && state.battleNo >= 5 ? 'Beş savaş bitti, sefer tamam.' : 'Sefer burada bitti.'); }
    document.getElementById('btn-restart').textContent = state.pending ? 'SONRAKİ SAVAŞ' : 'YENİ SEFER';
    document.getElementById('outcome-sub').textContent = notes.join(' ');
    document.getElementById('stat-allied-lost').textContent = dead(allies);
    document.getElementById('stat-enemy-lost').textContent = dead(garrison);
    document.getElementById('stat-shells').textContent = state.stats.shellsFired;
    // a moment to see the last shot land or the hands go up
    clearTimeout(outcomeTimer); outcomeTimer = setTimeout(() => { if (state.battleEnded) { outcomeModal.classList.remove('hidden'); outcomeModal.classList.add('flex'); } }, 2400);
}

// mode: 'all', 'tank', 'infantry'
export function selectByFilter(mode) {
    select(units.filter((u) => mode === 'all' || (mode === 'tank') === (u.type === 'tank')));
}
export function select(list, add = false) {
    if (!add) { for (const u of state.selectedUnits) u.selected = false; state.selectedUnits.clear(); }
    for (const u of list) if (u.team === 'friendly' && u.alive && !u.surrendered) { u.selected = true; state.selectedUnits.add(u); }
    updateHUD();
}
export const isPicked = (squad) => squad.men.some((u) => u.selected);
// Orders go to whole squads, so picking one man picks his nine friends too. Picking a squad that is already picked moves the camera to it.
export function selectSquads(list, add = false) {
    if (!add && list.length === 1 && isPicked(list[0]) && squads.filter(isPicked).length === 1 && !(tankUnit && tankUnit.selected)) lookAtSquad(list[0]);
    select(list.flatMap((s) => s.men), add);
}
export function lookAtSquad(squad) {
    const men = squad.men.filter((u) => u.alive); if (!men.length) return;
    state.camTarget.x = men.reduce((n, u) => n + u.root.position.x, 0) / men.length; state.camTarget.z = men.reduce((n, u) => n + u.root.position.z, 0) / men.length; updateCamera();
}

// What a squad is doing, in two or three words
export function squadDoing(squad) {
    const men = squad.men.filter((u) => u.alive), n = (test) => men.filter(test).length, half = men.length / 2, afraid = n((u) => u.panic && u.panic !== 'blaze');
    if (!men.length) return ['Kimse kalmadı', true];
    if (!squad.leader) return [men.some((u) => u.experience && !u.panic) ? `Komutansız! ${Math.ceil(TAKE_OVER - squad.leaderless)}s` : 'Komutansız!', true];
    if (afraid > men.length * 0.3) return [`${afraid} asker panikte`, true];
    if (n((u) => u.fallingBack || u.panic === 'flee') >= half) return ['Geri çekiliyor', false];
    if (n((u) => u.bayonetActive) >= half) return ['Süngü hücumunda', false];
    if (n((u) => u.drill && !u.drill.ordered) >= half) return ['Ateş altında', true];
    if (n((u) => u.targetPos) >= half) return ['İlerliyor', false];
    if (n((u) => state.time - u.firedAt < 4) >= half) return ['Ateş ediyor', false];
    return [n((u) => u.cover || u.isProne()) >= half ? 'Siperde' : 'Emir bekliyor', false];
}
export function updateSquadCards() {
    for (const s of squads) {
        const el = (part) => document.getElementById(`squad-${s.no}${part}`), alive = s.men.filter((u) => u.alive).length, [doing, alarm] = squadDoing(s);
        el('').className = `squad-card${isPicked(s) ? ' on' : ''}${alive ? '' : ' gone'}`;
        el('-count').textContent = `${alive}/${s.men.length}`;
        const pips = el('-pips'); if (pips.childElementCount !== s.men.length) pips.innerHTML = s.men.map(() => '<i></i>').join('');
        s.men.forEach((u, i) => { const pip = pips.children[i], color = u.alive ? moraleColor(u.morale, u.panic) : '#334155'; if (pip.style.background !== color) pip.style.background = color; });
        el('-leader').textContent = s.leader ? `${s.leader.rankLevel === 2 ? 'Çvş.' : 'Onb.'} ${s.leader.name}` : s.lost ? `† ${s.lost.name}` : '—';
        const mood = alarm ? null : squadMood(s), doingEl = el('-doing'), doingText = mood ? `${doing} · ${mood.short}` : doing;
        if (doingEl.textContent !== doingText) doingEl.textContent = doingText;
        doingEl.className = `text-[10px] ${alarm ? 'alarm' : 'text-slate-400'}`;
        if (mood) doingEl.style.color = MOOD_TONE[mood.tone]; else doingEl.style.color = '';
    }
    const tankCard = document.getElementById('squad-tank');
    if (tankCard && tankUnit) {
        tankCard.className = `squad-card${tankUnit.selected ? ' on' : ''}${tankUnit.alive ? '' : ' gone'}`;
        const hp = document.getElementById('squad-tank-count'), label = tankUnit.alive ? `${Math.max(0, Math.round(tankUnit.hp / tankUnit.maxHp * 100))}%` : 'yok';
        if (hp.textContent !== label) hp.textContent = label;
    }
}

// No man is sent into a fire, off the map or into a wall
