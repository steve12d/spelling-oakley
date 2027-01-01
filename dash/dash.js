'use strict';

/* Hedgehog Dash: the hedgehog races along the beach path, and there's a robot
   in the way for every word. Spell the word with no slips (and no peeking) and
   he curls up and jumps on the robot. A slip or a peek and he bumps into it,
   gets zapped, and has to start over (or go back to the last checkpoint flag,
   if that's switched on). Every word in a row makes him faster and wins more stars. */

/* ---------- which word list (one per child, in /words/*.js) ---------- */
const _params = new URLSearchParams(window.location.search);
const _urlWeek = _params.get('week');
let listId;            // 'brother' | 'sister'
let current_week;      // ISO year+week, e.g. "202649"
let quizwords;
let phrases;

function loadList(id) {
    listId = WORD_LISTS[id] ? id : Object.keys(WORD_LISTS)[0];
    const list = WORD_LISTS[listId];
    current_week = (_urlWeek && Object.prototype.hasOwnProperty.call(list.words, _urlWeek))
        ? _urlWeek
        : Math.max(...Object.keys(list.words).map(Number)).toString();
    quizwords = list.words[current_week];
    phrases = list.phrases[current_week];
}

// "Week 49 (30 Nov)": ISO week number and the Monday it starts on
function weekLabel(yyyyww) {
    const year = Number(yyyyww.slice(0, 4));
    const week = Number(yyyyww.slice(4));
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7);
    const date = monday.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return `Week ${week} (${date})`;
}

const listLabel = () => `${WORD_LISTS[listId].name}'s words · ${weekLabel(current_week)}`;

loadList(_params.get('list') || storageGet('dashList') || 'brother');

/* ---------- state ---------- */
let robotIdx = 0;         // which robot (and word) we're on
let currentQuizWord = quizwords[0];
let slipped = false;      // typed a wrong letter during this word
let freeMissUsed = false; // easy mode forgives the first wrong box of each word
let peeked = false;       // flipped the card by hand during this word
let busy = true;          // keyboard locked: before the start and while he's running
let autoPeeking = false;
let streak = 0;           // words right in a row: more speed, more stars
let stars = 0;
let tries = 1;
let passed = [];          // robots jumped on this try
let token = 0;            // bumped to cancel whatever animation is playing

const $ = id => document.getElementById(id);
const pick = list => list[Math.floor(Math.random() * list.length)];
const alive = t => t === token;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/* ---------- sound ---------- */
let audioContext = null;
try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
} catch (e) {
    console.warn('Web Audio API is not supported in this browser', e);
}

function tone({ type = 'sine', from, to = from, start = 0, dur = 0.3, vol = 0.2 }) {
    if (!audioContext) return;
    const t = audioContext.currentTime + start;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
}

const playRightLetter = () => { tone({ from: 1000, dur: 0.4, vol: 0.15 }); tone({ from: 1300, start: 0.1, dur: 0.4, vol: 0.15 }); };
const playWrongLetter = () => tone({ type: 'triangle', from: 100, dur: 0.15, vol: 0.3 });
const playJump = () => tone({ from: 280, to: 900, dur: 0.25, vol: 0.2 });
const playStar = () => { tone({ from: 1568, dur: 0.12, vol: 0.08 }); tone({ from: 2093, start: 0.06, dur: 0.18, vol: 0.08 }); };
const playWhoosh = () => tone({ type: 'triangle', from: 1400, to: 180, dur: 0.45, vol: 0.15 });

function playSmash() {
    tone({ type: 'square', from: 420, to: 60, dur: 0.3, vol: 0.12 });
    tone({ type: 'triangle', from: 160, to: 40, dur: 0.35, vol: 0.35 });
}

function playZap() {
    for (let i = 0; i < 5; i++) tone({ type: 'sawtooth', from: 900 - i * 120, to: 200, start: i * 0.07, dur: 0.08, vol: 0.08 });
    tone({ type: 'triangle', from: 300, to: 80, start: 0.35, dur: 0.4, vol: 0.25 });
}

function playFlag() {
    [660, 880, 1100].forEach((f, i) => tone({ type: 'triangle', from: f, start: i * 0.08, dur: 0.18, vol: 0.15 }));
}

function playCheer() {
    const audio = new Audio('../assets/trumpet.mp3');
    audio.play().catch(() => {});
}

/* ---------- the course ---------- */
const GROUND = 190;       // the path the hedgehog runs on (SVG units)
const START_X = 60;
const FIRST_ROBOT = 330;
const GAP = 250;          // between robots
const VIEW_W = 400;

const robotX = k => FIRST_ROBOT + k * GAP;
const stopX = k => robotX(k) - 62;                      // where he waits while you spell
const flagX = k => robotX(k) - GAP / 2;                  // a checkpoint flag before robot k
const finishX = () => robotX(quizwords.length - 1) + 230;
const courseEnd = () => finishX() + 180;
const checkpointsFor = n => Array.from({ length: n }, (_, k) => k).filter(k => k > 0 && k % 3 === 0);

const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs, parent) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    if (parent) parent.appendChild(el);
    return el;
}

const hero = $('hero');
const world = $('world');
const course = $('course');
const fx = $('fx');
const zap = $('zap');
const stage = $('stage');

let heroX = START_X, heroY = 0, heroR = 0;
let robots = [];          // { el, x }
let flags = [];           // { el, k, x, lit }
let pickups = [];         // stars lying on the path: { el, x, got }
let tape = null;

const BOT_COLOURS = ['#9aa5b1', '#f59e0b', '#a78bfa', '#f87171', '#34d399', '#60a5fa'];

// Background layers scroll slower than the path, for a feeling of depth
const LAYERS = [
    { id: 'clouds', tile: 'cloudTile', width: 400, speed: 0.08 },
    { id: 'far', tile: 'farTile', width: 400, speed: 0.25 },
    { id: 'mid', tile: 'midTile', width: 300, speed: 0.5 },
];

function buildCourse() {
    const n = quizwords.length;
    const end = courseEnd();
    for (const layer of LAYERS) {
        const g = $(layer.id);
        g.innerHTML = '';
        const count = Math.ceil((end * layer.speed + VIEW_W) / layer.width) + 1;
        for (let i = 0; i < count; i++) svgEl('use', { href: '#' + layer.tile, x: i * layer.width }, g);
    }
    $('ground').setAttribute('width', end + 1000);
    $('grass').setAttribute('width', end + 1000);

    course.innerHTML = '';
    fx.innerHTML = '';
    robots = [];
    flags = [];
    pickups = [];

    // start line
    const start = svgEl('g', { transform: `translate(${START_X - 30} ${GROUND})` }, course);
    svgEl('rect', { x: -1.5, y: -46, width: 3, height: 46, fill: '#fff' }, start);
    svgEl('path', { d: 'M1.5 -46 H22 L17 -40 L22 -34 H1.5 Z', fill: '#f07b1d', stroke: '#000', 'stroke-width': 0.8 }, start);

    // checkpoint flags
    for (const k of checkpointsFor(n)) {
        const x = flagX(k);
        const g = svgEl('g', { class: 'post', transform: `translate(${x} ${GROUND})` }, course);
        svgEl('rect', { x: -1.5, y: -50, width: 3, height: 50, fill: '#e5e7eb', stroke: '#444', 'stroke-width': 0.6 }, g);
        svgEl('circle', { class: 'lamp', cy: -52, r: 3.2, fill: '#cbd5e1', stroke: '#444', 'stroke-width': 0.6 }, g);
        svgEl('path', { class: 'flag', d: 'M1.5 -48 Q12 -50 20 -45 Q12 -41 1.5 -42 Z', stroke: '#000', 'stroke-width': 0.7 }, g);
        flags.push({ el: g, k, x, lit: false });
    }

    // the robots, one per word
    quizwords.forEach((_, k) => {
        const g = svgEl('g', { class: 'robot', transform: `translate(${robotX(k)} ${GROUND})`, style: `--bot:${BOT_COLOURS[k % BOT_COLOURS.length]}` }, course);
        const wob = svgEl('g', { class: 'wobble' }, g);
        svgEl('use', { href: '#robotArt' }, wob);
        robots.push({ el: g, x: robotX(k) });
    });

    // finish line
    const fin = svgEl('g', { transform: `translate(${finishX()} ${GROUND})` }, course);
    for (const side of [-34, 34]) {
        svgEl('rect', { x: side - 2, y: -70, width: 4, height: 70, fill: '#fff', stroke: '#333', 'stroke-width': 0.6 }, fin);
    }
    svgEl('rect', { x: -38, y: -84, width: 76, height: 15, rx: 3, fill: '#e63946', stroke: '#000', 'stroke-width': 1 }, fin);
    const label = svgEl('text', { x: 0, y: -73.2, 'text-anchor': 'middle', class: 'flagtext' }, fin);
    label.textContent = 'FINISH';
    tape = svgEl('path', { d: 'M-32 -26 H32', stroke: '#ffd23f', 'stroke-width': 2.5 }, fin);
}

function render() {
    const camX = Math.max(0, Math.min(heroX - 120, courseEnd() - VIEW_W));
    world.setAttribute('transform', `translate(${-camX} 0)`);
    for (const layer of LAYERS) $(layer.id).setAttribute('transform', `translate(${(-camX * layer.speed).toFixed(1)} 0)`);
    hero.setAttribute('transform', `translate(${heroX.toFixed(1)} ${GROUND + heroY}) rotate(${heroR} 0 -30)`);
}

function setHero(state) {
    hero.setAttribute('class', 'hh ' + state);
}

// Animate with requestAnimationFrame; resolves false if the game was reset meanwhile
function tween(ms, step, ease = t => t) {
    const my = token;
    return new Promise(resolve => {
        const t0 = performance.now();
        function frame(now) {
            if (!alive(my)) return resolve(false);
            const t = ms <= 0 ? 1 : Math.min(1, (now - t0) / ms);
            step(ease(t));
            if (t < 1) requestAnimationFrame(frame);
            else resolve(true);
        }
        requestAnimationFrame(frame);
    });
}
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

const runSpeed = () => 190 + Math.min(streak, 5) * 45; // SVG units per second

async function runTo(x) {
    const x0 = heroX;
    if (Math.abs(x - x0) < 1) return;
    setHero('run');
    stage.classList.toggle('turbo', streak >= 3);
    const ms = Math.abs(x - x0) / runSpeed() * 1000;
    await tween(ms, t => {
        heroX = x0 + (x - x0) * t;
        collectStars();
        lightFlags();
        render();
    });
    stage.classList.remove('turbo');
}

function spawnStars(fromX, toX, count) {
    for (let i = 0; i < count; i++) {
        const x = fromX + (toX - fromX) * (i + 1) / (count + 1);
        const y = GROUND - 22 - Math.sin(Math.PI * (i + 1) / (count + 1)) * 10;
        const g = svgEl('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` }, course);
        svgEl('use', { href: '#starArt', class: 'star-pick' }, g);
        pickups.push({ el: g, x, got: false });
    }
}

function collectStars() {
    for (const s of pickups) {
        if (s.got || s.x > heroX + 10) continue;
        s.got = true;
        stars += 1;
        updateHud('stars');
        playStar();
        const star = s.el.firstChild;
        star.style.animation = 'none';
        star.animate([{ transform: 'translateY(0) scale(1)', opacity: 1 }, { transform: 'translateY(-16px) scale(1.8)', opacity: 0 }],
            { duration: 380, fill: 'forwards', easing: 'ease-out' });
    }
}

function lightFlags() {
    for (const f of flags) {
        if (f.lit || heroX < f.x) continue;
        f.lit = true;
        f.el.classList.add('lit');
        playFlag();
        drawMarkers();
    }
}

// Curl up, jump on the robot, and bounce off the other side
async function smash(k) {
    const rx = robotX(k);
    const x0 = heroX;
    setHero('ball');
    playJump();
    let ok = await tween(380, t => {
        heroX = x0 + (rx - x0) * t;
        heroY = -44 * t - 50 * 4 * t * (1 - t);
        render();
    });
    if (!ok) return false;
    breakRobot(k);
    ok = await tween(420, t => {
        heroX = rx + 64 * t;
        heroY = -44 * (1 - t) - 30 * 4 * t * (1 - t);
        render();
    });
    heroY = 0;
    render();
    setHero('run');
    return ok;
}

function breakRobot(k) {
    const r = robots[k];
    r.el.style.display = 'none';
    playSmash();
    stage.classList.remove('shake');
    void stage.offsetWidth;
    stage.classList.add('shake');
    // bits fly everywhere
    const colour = BOT_COLOURS[k % BOT_COLOURS.length];
    const bits = [
        { shape: 'path', attrs: { d: 'M-12 0 A12 11 0 0 1 12 0 Z', fill: '#d7dee8', stroke: '#222', 'stroke-width': 1.2 }, vx: -60, vy: -170 },
        { shape: 'rect', attrs: { x: -8, y: -7, width: 16, height: 14, rx: 3, fill: colour, stroke: '#222', 'stroke-width': 1.2 }, vx: 80, vy: -140 },
        { shape: 'circle', attrs: { r: 3.5, fill: '#888', stroke: '#333' }, vx: -110, vy: -90 },
        { shape: 'circle', attrs: { r: 3.5, fill: '#888', stroke: '#333' }, vx: 130, vy: -110 },
        { shape: 'path', attrs: { d: 'M-3 -3 L3 3 M3 -3 L-3 3', stroke: '#444', 'stroke-width': 2 }, vx: 30, vy: -200 },
        { shape: 'circle', attrs: { r: 2.2, fill: '#ffd23f', stroke: '#333', 'stroke-width': 0.6 }, vx: -20, vy: -220 },
    ];
    const puff = svgEl('circle', { cx: r.x, cy: GROUND - 24, r: 6, fill: '#fff', opacity: 0.9 }, fx);
    tween(350, t => {
        puff.setAttribute('r', 6 + 24 * t);
        puff.setAttribute('opacity', 0.9 * (1 - t));
    }).then(() => puff.remove());
    for (const b of bits) {
        const g = svgEl('g', {}, fx);
        svgEl(b.shape, b.attrs, g);
        const spin = (Math.random() - 0.5) * 900;
        tween(900, t => {
            const s = t * 0.9;
            const x = r.x + b.vx * s;
            const y = GROUND - 30 + b.vy * s + 420 * s * s;
            g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(spin * s).toFixed(0)})`);
            g.setAttribute('opacity', t > 0.7 ? (1 - t) / 0.3 : 1);
        }).then(() => g.remove());
    }
}

// Run into the robot, get zapped, and get knocked back
async function bump(k) {
    const rx = robotX(k);
    const my = token;
    await runTo(rx - 26);
    if (!alive(my)) return false;
    setHero('hurt');
    zap.setAttribute('transform', `translate(${rx} ${GROUND})`);
    zap.style.display = '';
    playZap();
    stage.classList.remove('shake');
    void stage.offsetWidth;
    stage.classList.add('shake');
    const x0 = heroX;
    const ok = await tween(650, t => {
        heroX = x0 - 80 * t;
        heroY = -36 * 4 * t * (1 - t);
        heroR = -360 * t;
        if (t > 0.35) zap.style.display = 'none';
        render();
    });
    heroY = 0;
    heroR = 0;
    zap.style.display = 'none';
    render();
    return ok;
}

// Where a bump sends you: the very start, or the last flag you passed
function restartPoint() {
    if (bumpRule === 'checkpoint') {
        const flag = flags.filter(f => f.k <= robotIdx).pop();
        if (flag) return { k: flag.k, x: flag.x + 16 };
    }
    return { k: 0, x: START_X };
}

async function sendBack() {
    const my = token;
    const back = restartPoint();
    playWhoosh();
    $('fade').classList.add('on');
    await wait(350);
    if (!alive(my)) return false;
    for (let k = back.k; k < robots.length; k++) {
        robots[k].el.style.display = '';
        passed[k] = false;
    }
    for (const s of pickups) s.el.remove();
    pickups = [];
    heroX = back.x;
    robotIdx = back.k;
    tries += 1;
    updateHud('tries');
    hideBanner();
    setHero('idle');
    render();
    drawMarkers();
    $('fade').classList.remove('on');
    await wait(400);
    return alive(my);
}

function resetCourse() {
    token += 1;
    stage.classList.remove('turbo', 'shake');
    $('fade').classList.remove('on');
    zap.style.display = 'none';
    buildCourse();
    heroX = START_X;
    heroY = 0;
    heroR = 0;
    robotIdx = 0;
    streak = 0;
    stars = 0;
    tries = 1;
    passed = [];
    setHero('idle');
    render();
    updateHud();
    hideBanner();
}

/* ---------- banner, score and markers ---------- */
function showBanner(title, kind, sub, button) {
    const banner = $('banner');
    banner.className = 'banner ' + kind;
    banner.innerHTML = '';
    const t = document.createElement('div');
    t.className = 'title';
    t.textContent = title;
    banner.appendChild(t);
    if (sub) {
        const s = document.createElement('div');
        s.className = 'sub';
        s.textContent = sub;
        banner.appendChild(s);
    }
    const buttons = [].concat(button || []);
    if (buttons.length) {
        const row = document.createElement('div');
        row.className = 'buttons';
        buttons.forEach(spec => {
            const b = document.createElement('button');
            b.textContent = spec.label;
            if (spec.secondary) b.className = 'secondary';
            b.onclick = spec.onClick;
            row.appendChild(b);
        });
        banner.appendChild(row);
    }
}

function hideBanner() {
    $('banner').className = 'banner hidden';
}

function updateHud(bump) {
    $('stars').textContent = stars;
    $('tries').textContent = tries;
    const board = $('scoreboard');
    board.classList.remove('bump-stars', 'bump-tries');
    if (bump) {
        void board.offsetWidth; // restart the animation
        board.classList.add('bump-' + bump);
    }
}

function drawMarkers() {
    const list = $('track');
    list.innerHTML = '';
    const cps = checkpointsFor(quizwords.length);
    quizwords.forEach((word, i) => {
        if (cps.includes(i)) {
            const flag = document.createElement('li');
            const f = flags.find(fl => fl.k === i);
            flag.className = 'flag' + (f && f.lit ? ' lit' : '');
            flag.textContent = '🚩';
            flag.title = 'Checkpoint';
            list.appendChild(flag);
        }
        const li = document.createElement('li');
        if (passed[i]) {
            li.className = 'done';
            li.textContent = '✓';
            li.title = word;
        } else {
            li.textContent = i + 1;
            if (i === robotIdx && !busy) li.className = 'current' + (slipped || peeked ? ' danger' : '');
        }
        list.appendChild(li);
    });
    const end = document.createElement('li');
    end.className = 'flag' + (robotIdx >= quizwords.length ? ' lit' : '');
    end.textContent = '🏁';
    end.title = 'Finish';
    list.appendChild(end);
}

function setFeedback(text, kind) {
    const f = $('feedback');
    f.textContent = text;
    f.className = kind || '';
}

/* ---------- words ---------- */
function displayCard() {
    currentQuizWord = quizwords[Math.min(robotIdx, quizwords.length - 1)];
    slipped = false;
    freeMissUsed = false;
    peeked = false;
    $('cardWord').textContent = currentQuizWord;
    $('userInput').value = '';
    $('userInput').style.color = '';
    setupTiles();
    setFeedback('');
    pickAccent();
    drawMarkers();
}

function hideCard() {
    document.querySelector('.flashcard').classList.remove('flipped');
}

function toggleCard() {
    if (busy || autoPeeking) return;
    const card = document.querySelector('.flashcard');
    card.classList.toggle('flipped');
    if (card.classList.contains('flipped') && !peeked) {
        peeked = true;
        setFeedback('You peeked, so the robot will zap you this time!', 'warn');
        drawMarkers();
    }
}

function peekAtCard(duration) {
    const card = document.querySelector('.flashcard');
    autoPeeking = true;
    card.classList.add('flipped');
    setTimeout(() => {
        card.classList.remove('flipped');
        autoPeeking = false;
    }, duration);
}

function startWord() {
    setHero('idle');
    hideBanner();
    hideCard();
    busy = false;
    displayCard();
    peekAtCard(2000);
    speakWord();
}

async function go() {
    if (audioContext && audioContext.state === 'suspended') audioContext.resume();
    resetCourse();
    busy = true;
    displayCard();
    const my = token;
    await runTo(stopX(0));
    if (alive(my)) startWord();
}

async function wordFinished() {
    busy = true;
    hideCard();
    drawMarkers();
    const my = token;

    if (!slipped && !peeked) {
        streak += 1;
        passed[robotIdx] = true;
        drawMarkers();
        if (!await smash(robotIdx) || !alive(my)) return;
        robotIdx += 1;
        drawMarkers();
        const nextX = robotIdx < quizwords.length ? stopX(robotIdx) : finishX() + 40;
        spawnStars(heroX, nextX, Math.min(streak, 5));
        if (streak >= 3) showBanner(streak >= 5 ? 'SUPER SPEED!' : 'TURBO!', 'good', `${streak} in a row!`);
        else showBanner(pick(['SMASH!', 'BOING!', 'WHOOSH!']), 'good');
        setTimeout(() => { if (alive(my) && busy && !$('banner').classList.contains('final')) hideBanner(); }, 900);
        if (robotIdx >= quizwords.length) return finish(my);
        await runTo(nextX);
        if (alive(my)) startWord();
        return;
    }

    streak = 0;
    if (!await bump(robotIdx) || !alive(my)) return;
    const back = restartPoint();
    showBanner('ZAPPED!', 'bad', back.k === 0
        ? (slipped ? 'Watch out for slips! Back to the start…' : 'No peeking! Back to the start…')
        : 'Back to the checkpoint flag…');
    await wait(1700);
    if (!alive(my) || !await sendBack() || !alive(my)) return;
    await runTo(stopX(robotIdx));
    if (alive(my)) startWord();
}

async function finish(my) {
    await runTo(finishX() + 40);
    if (!alive(my)) return;
    tape.setAttribute('d', 'M-32 -26 Q-34 -12 -40 -2 M32 -26 Q34 -12 40 -2');
    stage.classList.remove('turbo');
    setHero('cheer');
    playCheer();
    if (typeof confetti === 'function') {
        confetti({ particleCount: 200, spread: 120, startVelocity: 50, ticks: 260,
            colors: ['#ffc53d', '#f07b1d', '#2aa198', '#ffffff', '#5ec8f2'] });
    }
    const hop = t => { heroY = -14 * Math.abs(Math.sin(t * Math.PI * 3)); render(); };
    await tween(1200, hop);
    if (!alive(my)) return;
    heroY = 0;
    render();
    let message = 'Keep practising and you\'ll do it in one go!';
    if (tries === 1) message = 'PERFECT RUN! Not a single bump! 🏆';
    else if (tries <= 3) message = `Brilliant! You made it in ${tries} tries.`;
    else message = `You made it in ${tries} tries. Great sticking at it!`;
    showBanner(`FINISHED! ★ ${stars}`, 'final', message,
        [{ label: 'Run again', onClick: go }, { label: '🦔 Hedgehog & mode', secondary: true, onClick: openSettings }]);
}

function registerSlip(message) {
    if (slipped) return;
    slipped = true;
    setFeedback(message, 'warn');
    drawMarkers();
}

/* ---------- typing ---------- */
function isOnTrack(value) {
    return currentQuizWord.toLowerCase().startsWith(value);
}

function updateInputValue(char) {
    if (busy) return;
    const input = $('userInput');
    const wasOnTrack = isOnTrack(input.value);
    input.value += char;
    if (isOnTrack(input.value)) {
        playRightLetter();
    } else {
        playWrongLetter();
        if (wasOnTrack) registerSlip('Slip! Fix it with ⌫. The robot is getting ready to zap…');
    }
    highlightCorrectness();
    checkAnswer();
}

function applyBackspace() {
    if (busy) return;
    const input = $('userInput');
    input.value = input.value.slice(0, -1);
    highlightCorrectness();
    checkAnswer();
}

function clearInput() {
    if (busy) return;
    $('userInput').value = '';
    highlightCorrectness();
}

function highlightCorrectness() {
    const input = $('userInput');
    input.style.color = isOnTrack(input.value) ? 'green' : 'red';
}

function checkAnswer() {
    if ($('userInput').value === currentQuizWord.toLowerCase()) wordFinished();
}

function createVirtualKeyboard() {
    const keyboard = $('virtualKeyboard');
    const rows = [
        ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
        ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', "'"],
        ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
    ];
    for (const row of rows) {
        const rowDiv = document.createElement('div');
        for (const char of row) {
            const key = document.createElement('button');
            key.textContent = char;
            key.onclick = () => updateInputValue(char);
            rowDiv.appendChild(key);
        }
        keyboard.appendChild(rowDiv);
    }
    const clear = document.createElement('button');
    clear.textContent = 'Clear';
    clear.onclick = clearInput;
    keyboard.appendChild(clear);
    const back = document.createElement('button');
    back.textContent = '⌫';
    back.onclick = applyBackspace;
    keyboard.appendChild(back);
}

document.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (key === 'backspace') { if (mode === 'normal') applyBackspace(); }
    else if (key === 'enter' && !$('banner').classList.contains('hidden')) {
        const btn = $('banner').querySelector('button');
        if (btn) btn.click();
    } else if (key === 'escape') closeSettings();
    else if ((key.length === 1 && key >= 'a' && key <= 'z') || key === "'") {
        if (!$('settings').hidden) return;
        if (mode === 'easy') typeTile(key);
        else updateInputValue(key);
    }
});

/* ---------- speech (accent rotates per word: US 50%, UK 25%, Irish 25%) ---------- */
const accents = ['en-US', 'en-US', 'en-GB', 'en-IE'];
const accentLabels = { 'en-US': 'US', 'en-GB': 'UK', 'en-IE': 'Irish' };
let currentAccent = 'en-US';

function pickAccent() {
    currentAccent = pick(accents);
    $('accentLabel').textContent = accentLabels[currentAccent];
}

function findVoice(lang) {
    const voices = window.speechSynthesis.getVoices();
    const matches = voices.filter(v => v.lang.replace('_', '-') === lang);
    const voice = matches.find(v => !v.localService) || matches[0];
    if (!voice && lang === 'en-IE') return findVoice('en-GB');
    return voice || null;
}

function speakWord(lang = currentAccent) {
    if (!('speechSynthesis' in window)) {
        alert('Your browser does not support speech. Try Chrome or Safari.');
        return;
    }
    const voice = findVoice(lang);
    const word = new SpeechSynthesisUtterance(currentQuizWord);
    const phrase = new SpeechSynthesisUtterance(phrases[Math.min(robotIdx, phrases.length - 1)]);
    for (const u of [word, phrase]) {
        u.lang = lang;
        if (voice) u.voice = voice;
    }
    const spoken = voice ? voice.lang.replace('_', '-') : lang;
    if (accentLabels[spoken]) $('accentLabel').textContent = accentLabels[spoken];
    window.speechSynthesis.speak(word);
    setTimeout(() => window.speechSynthesis.speak(phrase), 1000);
}

if ('speechSynthesis' in window) window.speechSynthesis.getVoices();

/* ---------- settings: hedgehog, word list, mode and bump rule ---------- */
function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
}

// Pick-your-hero characters: fur and outfit colours, quill style and an accessory
const HOGS = {
    zippy:  { name: 'Zippy',  quills: 'swept',  acc: 'none',     fur: '#1cb5c9', skin: '#fbe3c4', eyes: '#22a559', shoes: '#ff8a1c', trim: '#1e2a4a', accColor: '#ffd23f' },
    ember:  { name: 'Ember',  quills: 'swept',  acc: 'scarf',    fur: '#e0532a', skin: '#fde2c0', eyes: '#2563eb', shoes: '#2b2b2b', trim: '#ffd23f', accColor: '#ffd23f' },
    rosa:   { name: 'Rosa',   quills: 'bob',    acc: 'bow',      fur: '#b98cf5', skin: '#fff1e6', eyes: '#db2777', shoes: '#ff5fa2', trim: '#ffffff', accColor: '#ffd23f' },
    comet:  { name: 'Comet',  quills: 'mohawk', acc: 'headband', fur: '#4f5bd5', skin: '#fde7d0', eyes: '#f59e0b', shoes: '#a3e635', trim: '#1f2937', accColor: '#a3e635' },
    sunny:  { name: 'Sunny',  quills: 'shaggy', acc: 'goggles',  fur: '#f5c518', skin: '#fff4dc', eyes: '#0ea5e9', shoes: '#14b8a6', trim: '#ffffff', accColor: '#14b8a6' },
    jade:   { name: 'Jade',   quills: 'shaggy', acc: 'headband', fur: '#22a06b', skin: '#f4f1dc', eyes: '#b45309', shoes: '#f8fafc', trim: '#f97316', accColor: '#f97316' },
    cocoa:  { name: 'Cocoa',  quills: 'swept',  acc: 'goggles',  fur: '#8b5a2b', skin: '#f3dcb5', eyes: '#15803d', shoes: '#2fbf71', trim: '#ffffff', accColor: '#e63946' },
    pepper: { name: 'Pepper', quills: 'mohawk', acc: 'scarf',    fur: '#44444c', skin: '#e7e5e4', eyes: '#06b6d4', shoes: '#f97316', trim: '#111111', accColor: '#22d3ee' },
};
let hog = HOGS[storageGet('dashHog')] ? storageGet('dashHog') : 'zippy';
let mode = storageGet('dashMode') === 'easy' ? 'easy' : 'normal';
let bumpRule = storageGet('dashBump') === 'checkpoint' ? 'checkpoint' : 'start';

// Spiky outline: alternating inner and outer points around an arc (degrees, 0 = right, 90 = down)
function spikes(cx, cy, rIn, rOut, a0, a1, n, tilt = 0) {
    const rad = d => d * Math.PI / 180;
    const pt = (r, a) => `${(cx + r * Math.cos(rad(a))).toFixed(1)} ${(cy + r * Math.sin(rad(a))).toFixed(1)}`;
    let d = 'M' + pt(rIn, a0);
    for (let i = 0; i < n; i++) {
        const a = a0 + (a1 - a0) * i / n;
        const b = a0 + (a1 - a0) * (i + 1) / n;
        d += ' L' + pt(rOut, (a + b) / 2 + tilt) + ' L' + pt(rIn, b);
    }
    return d + ` L${cx} ${cy} Z`;
}

function drawSpines(root) {
    root.querySelector('.ball-spines').setAttribute('d', spikes(0, 0, 12, 19, 0, 360, 12, -15));
}

function dressHog(el, id) {
    const h = HOGS[id];
    el.dataset.quills = h.quills;
    el.dataset.acc = h.acc;
    for (const prop of ['fur', 'skin', 'eyes', 'shoes', 'trim']) el.style.setProperty('--' + prop, h[prop]);
    el.style.setProperty('--acc', h.accColor);
}

function setHog(id) {
    hog = id;
    storageSet('dashHog', id);
    dressHog(hero, id);
    document.querySelectorAll('#hogGrid button').forEach(b => b.setAttribute('aria-pressed', b.dataset.hog === id));
}

function buildHogGrid() {
    const grid = $('hogGrid');
    const art = $('heroArt').innerHTML;
    for (const [id, h] of Object.entries(HOGS)) {
        const button = document.createElement('button');
        button.dataset.hog = id;
        button.setAttribute('aria-label', h.name);
        const svg = svgEl('svg', { viewBox: '-30 -76 60 80' });
        const g = svgEl('g', { class: 'hh idle' }, svg);
        g.innerHTML = art;
        dressHog(g, id);
        button.appendChild(svg);
        button.appendChild(document.createTextNode(h.name));
        button.onclick = () => setHog(id);
        grid.appendChild(button);
    }
}

function setMode(newMode) {
    const changed = newMode !== mode;
    mode = newMode;
    storageSet('dashMode', mode);
    document.body.classList.toggle('easy', mode === 'easy');
    document.querySelectorAll('.mode-toggle button[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    if (changed) {
        $('userInput').value = '';
        setupTiles();
        if ($('banner').classList.contains('intro')) showIntro();
    }
}

function setBumpRule(rule) {
    bumpRule = rule;
    storageSet('dashBump', rule);
    document.querySelectorAll('.mode-toggle button[data-bump]').forEach(b => b.setAttribute('aria-pressed', b.dataset.bump === rule));
    if ($('banner').classList.contains('intro')) showIntro();
}

function buildListToggle() {
    const box = $('listToggle');
    for (const [id, list] of Object.entries(WORD_LISTS)) {
        const latest = Math.max(...Object.keys(list.words).map(Number)).toString();
        const button = document.createElement('button');
        button.dataset.list = id;
        button.textContent = list.name;
        const small = document.createElement('small');
        small.textContent = weekLabel(id === listId ? current_week : latest);
        button.appendChild(small);
        button.onclick = () => setList(id);
        box.appendChild(button);
    }
    markList();
}

function markList() {
    document.querySelectorAll('#listToggle button').forEach(b => b.setAttribute('aria-pressed', b.dataset.list === listId));
}

// Switching lists starts a fresh course with that child's words
function setList(id) {
    if (id === listId) return;
    storageSet('dashList', id);
    loadList(id);
    markList();
    resetCourse();
    busy = true;
    hideCard();
    displayCard();
    showIntro();
}

function openSettings() {
    $('settings').hidden = false;
}

function closeSettings() {
    $('settings').hidden = true;
}

/* ---------- easy mode: drag letter tiles into the boxes ---------- */
function shuffled(letters) {
    let out = letters.slice();
    for (let attempt = 0; attempt < 10; attempt++) {
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [out[i], out[j]] = [out[j], out[i]];
        }
        if (out.join('') !== letters.join('')) break;
    }
    return out;
}

function setupTiles() {
    const slots = $('slots');
    const tray = $('tray');
    slots.innerHTML = '';
    tray.innerHTML = '';
    const letters = currentQuizWord.split('');
    $('tileArea').style.setProperty('--n', letters.length);
    letters.forEach((_, i) => {
        const slot = document.createElement('div');
        slot.className = 'slot';
        slot.dataset.i = i;
        slots.appendChild(slot);
    });
    shuffled(letters).forEach(letter => {
        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.textContent = letter;
        tile.dataset.letter = letter.toLowerCase();
        tile.addEventListener('pointerdown', tilePointerDown);
        tray.appendChild(tile);
    });
}

// Easy mode: the first wrong box of a word is a free miss, the next one is a slip
function easyMiss() {
    if (slipped) return;
    if (!freeMissUsed) {
        freeMissUsed = true;
        setFeedback('Free miss! Next wrong box and the robot zaps you.', 'warn');
        return;
    }
    registerSlip('Oh no! The robot is getting ready to zap…');
}

const emptySlots = () => [...document.querySelectorAll('#slots .slot:not(.filled)')];

function placeTile(tile, slot) {
    const i = Number(slot.dataset.i);
    if (tile.dataset.letter === currentQuizWord[i].toLowerCase()) {
        slot.textContent = currentQuizWord[i];
        slot.classList.add('filled');
        tile.classList.add('used');
        playRightLetter();
        if (!emptySlots().length) wordFinished();
    } else {
        playWrongLetter();
        for (const el of [slot, tile]) {
            el.classList.remove('shake');
            void el.offsetWidth;
            el.classList.add('shake');
        }
        easyMiss();
    }
}

function typeTile(key) {
    if (busy) return;
    const slot = emptySlots()[0];
    if (!slot) return;
    const tile = [...document.querySelectorAll('#tray .tile:not(.used)')].find(t => t.dataset.letter === key);
    if (tile) {
        placeTile(tile, slot);
    } else {
        playWrongLetter();
        easyMiss();
    }
}

// Nearest empty box to the finger, so drops don't have to be pixel perfect
function slotNear(x, y) {
    let best = null;
    let bestDist = Infinity;
    for (const slot of emptySlots()) {
        const r = slot.getBoundingClientRect();
        const dx = x - (r.left + r.width / 2);
        const dy = y - (r.top + r.height / 2);
        const dist = Math.hypot(dx, dy * 0.6);
        if (Math.abs(dx) < r.width * 0.9 + 6 && Math.abs(dy) < r.height + 24 && dist < bestDist) {
            best = slot;
            bestDist = dist;
        }
    }
    return best;
}

let drag = null;

function tilePointerDown(event) {
    const tile = event.currentTarget;
    if (busy || drag || tile.classList.contains('used')) return;
    event.preventDefault();
    if (audioContext && audioContext.state === 'suspended') audioContext.resume();
    const r = tile.getBoundingClientRect();
    drag = { tile, x0: event.clientX, y0: event.clientY, dx: event.clientX - r.left, dy: event.clientY - r.top, ghost: null, hot: null };
    document.addEventListener('pointermove', tilePointerMove);
    document.addEventListener('pointerup', tilePointerUp);
    document.addEventListener('pointercancel', tilePointerUp);
}

function tilePointerMove(event) {
    if (!drag) return;
    if (!drag.ghost) {
        if (Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < 6) return;
        const r = drag.tile.getBoundingClientRect();
        drag.ghost = drag.tile.cloneNode(true);
        drag.ghost.classList.add('ghost');
        drag.ghost.style.width = r.width + 'px';
        drag.ghost.style.height = r.height + 'px';
        document.body.appendChild(drag.ghost);
        drag.tile.classList.add('lifted');
    }
    drag.ghost.style.left = (event.clientX - drag.dx) + 'px';
    drag.ghost.style.top = (event.clientY - drag.dy) + 'px';
    const hot = slotNear(event.clientX, event.clientY);
    if (hot !== drag.hot) {
        if (drag.hot) drag.hot.classList.remove('hot');
        if (hot) hot.classList.add('hot');
        drag.hot = hot;
    }
}

function tilePointerUp() {
    if (!drag) return;
    const { tile, ghost, hot } = drag;
    drag = null;
    document.removeEventListener('pointermove', tilePointerMove);
    document.removeEventListener('pointerup', tilePointerUp);
    document.removeEventListener('pointercancel', tilePointerUp);
    if (ghost) ghost.remove();
    tile.classList.remove('lifted');
    if (hot) hot.classList.remove('hot');
    if (busy) return;
    if (!ghost) {
        // a tap puts the tile in the first empty box
        const slot = emptySlots()[0];
        if (slot) placeTile(tile, slot);
    } else if (hot) {
        placeTile(tile, hot);
    }
}

/* ---------- start ---------- */
function showIntro() {
    const bumpText = bumpRule === 'checkpoint' ? 'Bump one and you go back to the last flag.' : 'Bump one and you start over!';
    showBanner('READY, SET, SPELL!', 'intro',
        mode === 'easy'
            ? `${listLabel()}. Drag the letters into the boxes to jump each robot (one free miss per word). ${bumpText}`
            : `${listLabel()}. Spell each word to jump the robot. ${bumpText}`,
        [{ label: 'Go!', onClick: go }, { label: '🦔 Hedgehog & mode', secondary: true, onClick: openSettings }]);
}

drawSpines($('heroArt'));
createVirtualKeyboard();
buildHogGrid();
buildListToggle();
setHog(hog);
setMode(mode);
setBumpRule(bumpRule);
resetCourse();
displayCard();
showIntro();
