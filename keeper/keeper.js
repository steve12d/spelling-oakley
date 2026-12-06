'use strict';

/* Super Keeper: every word is a penalty and you are the goalkeeper.
   Spell it with no slips (and no peeking) and you make the save, then your
   teammates run in for a hug. A slip or a peek and the striker scores (Easy mode forgives one wrong box). */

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

loadList(_params.get('list') || storageGet('keeperList') || 'brother');

/* ---------- state ---------- */
let currentWordIndex = 0;
let currentQuizWord = quizwords[0];
let slipped = false;      // typed a wrong letter during this word
let freeMissUsed = false; // easy mode forgives the first wrong box of each word
let peeked = false;       // flipped the card by hand during this word
let busy = true;          // keyboard locked: before kick-off and while a penalty plays
let autoPeeking = false;
let results = [];         // 'save' | 'goal' for each word taken so far
let round = 0;            // bumped when the word list changes, to drop a penalty still playing

const $ = id => document.getElementById(id);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const pick = list => list[Math.floor(Math.random() * list.length)];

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
const playKick = () => tone({ from: 160, to: 50, dur: 0.18, vol: 0.6 });
const playCatch = () => tone({ type: 'triangle', from: 220, to: 90, dur: 0.12, vol: 0.4 });

function playWhistle() {
    if (!audioContext) return;
    const t = audioContext.currentTime;
    const osc = audioContext.createOscillator();
    const trill = audioContext.createOscillator();
    const trillDepth = audioContext.createGain();
    const gain = audioContext.createGain();
    osc.frequency.value = 2700;
    trill.frequency.value = 30;
    trillDepth.gain.value = 160;
    trill.connect(trillDepth);
    trillDepth.connect(osc.frequency);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.08, t + 0.03);
    gain.gain.setValueAtTime(0.08, t + 0.32);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.start(t); trill.start(t);
    osc.stop(t + 0.45); trill.stop(t + 0.45);
}

function playSad() {
    [392, 370, 349, 311].forEach((f, i) =>
        tone({ type: 'triangle', from: f, to: i === 3 ? 250 : f, start: i * 0.28, dur: i === 3 ? 0.7 : 0.26, vol: 0.18 }));
}

function playCheer() {
    const audio = new Audio('../assets/trumpet.mp3');
    audio.play().catch(() => {});
}

/* ---------- the penalty animation ---------- */
const keeper = $('keeper');
const ball = $('ball');
const striker = $('striker');
const mateL = $('mateL');
const mateR = $('mateR');

// Keeper poses: feet position and lean (degrees, around the feet)
const POSE = {
    stand:    { x: 200, y: 172, r: 0 },
    left:     { x: 200, y: 140, r: -65 },
    right:    { x: 200, y: 140, r: 65 },
    centre:   { x: 200, y: 156, r: 0 },
    lieLeft:  { x: 196, y: 171, r: -84 },
    lieRight: { x: 204, y: 171, r: 84 },
};
const poseCss = p => `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`;
const ballCss = (x, y, spin, scale) => `translate(${x}px, ${y}px) rotate(${spin}deg) scale(${scale})`;

// Where the keeper's hands (93 units above the feet) end up in a pose
function handsAt(p) {
    const a = p.r * Math.PI / 180;
    return { x: p.x + 93 * Math.sin(a), y: p.y - 93 * Math.cos(a) };
}

// Spots inside the goal the striker can pick when you've let one in
const CORNERS = {
    left:   [{ x: 112, y: 80 }, { x: 110, y: 152 }],
    right:  [{ x: 288, y: 80 }, { x: 290, y: 152 }],
    centre: [{ x: 200, y: 76 }],
};

let running = [];
function anim(el, frames, opts) {
    const a = el.animate(frames, Object.assign({ fill: 'forwards', easing: 'ease-out' }, opts));
    running.push(a);
    return a.finished.catch(() => {});
}

function resetScene() {
    running.forEach(a => a.cancel());
    running = [];
    keeper.classList.remove('diving', 'holding');
    keeper.classList.add('ready');
    striker.classList.remove('celebrate');
    ball.style.opacity = '';
    $('ballShadow').style.opacity = '';
    hideBanner();
}

async function takePenalty(saved) {
    resetScene();
    playWhistle();
    await wait(500);

    // run-up and strike
    await anim(striker, [{ transform: 'translate(150px, 226px)' }, { transform: 'translate(176px, 222px)' }],
        { duration: 420, easing: 'ease-in' });
    playKick();
    $('ballShadow').style.opacity = 0;

    let dive, target;
    if (saved) {
        dive = Math.random() < 0.2 ? 'centre' : pick(['left', 'right']);
        target = handsAt(POSE[dive]);
    } else {
        dive = pick(['left', 'right']);
        const ballSide = Math.random() < 0.25 ? 'centre' : (dive === 'left' ? 'right' : 'left');
        target = pick(CORNERS[ballSide]);
    }

    keeper.classList.remove('ready');
    keeper.classList.add('diving');
    anim(keeper, [{ transform: poseCss(POSE.stand) }, { transform: poseCss(POSE[dive]) }],
        { duration: 380, delay: 60, easing: 'cubic-bezier(.2,.8,.3,1)' });
    await anim(ball, [{ transform: ballCss(200, 214, 0, 1) }, { transform: ballCss(target.x, target.y, 540, 0.68) }],
        { duration: 440, easing: 'cubic-bezier(.3,.6,.4,1)' });

    // the striker wanders off to the side
    anim(striker, [{ transform: 'translate(176px, 222px)' }, { transform: 'translate(112px, 228px)' }],
        { duration: 600, easing: 'ease-in-out' });

    if (saved) {
        playCatch();
        ball.style.opacity = 0;
        keeper.classList.add('holding');
        recordResult('save');
        showBanner('SAVED!', 'save');
        await wait(280);
        await anim(keeper, [{ transform: poseCss(POSE[dive]) }, { transform: poseCss(POSE.stand) }],
            { duration: 420, easing: 'ease-in-out' });
        playCheer();
        if (typeof confetti === 'function') {
            confetti({ particleCount: 110, spread: 80, startVelocity: 42, ticks: 220, origin: { y: 0.35 },
                colors: ['#c8ff1a', '#1f5fff', '#ffffff', '#ffd23f'] });
        }
        // teammates sprint in from both touchlines...
        const run = (fromX, toX) => [
            { transform: `translate(${fromX}px, 172px)` },
            { transform: `translate(${fromX + (toX - fromX) * 0.25}px, 165px)`, offset: 0.25 },
            { transform: `translate(${fromX + (toX - fromX) * 0.5}px, 172px)`, offset: 0.5 },
            { transform: `translate(${fromX + (toX - fromX) * 0.75}px, 165px)`, offset: 0.75 },
            { transform: `translate(${toX}px, 172px)` },
        ];
        await Promise.all([
            anim(mateL, run(-40, 169), { duration: 700, easing: 'linear' }),
            anim(mateR, run(440, 231), { duration: 700, easing: 'linear' }),
        ]);
        // ...and it's a group hug, everyone bouncing together
        const hop = [{ transform: 'translateY(0)' }, { transform: 'translateY(-12px)' }, { transform: 'translateY(0)' }];
        [keeper, mateL, mateR].forEach((el, i) =>
            anim(el.querySelector('.jump'), hop, { duration: 420, iterations: 3, delay: i * 80, easing: 'ease-in-out', fill: 'none' }));
        await wait(1700);
    } else {
        anim($('net'), [{ transform: 'scale(1)' }, { transform: 'scale(1.03, 1.06)' }, { transform: 'scale(1)' }],
            { duration: 450, fill: 'none' });
        anim(ball, [{ transform: ballCss(target.x, target.y, 540, 0.68) }, { transform: ballCss(target.x, 166, 640, 0.68) }],
            { duration: 380, easing: 'ease-in' });
        if (dive !== 'centre') {
            anim(keeper, [{ transform: poseCss(POSE[dive]) }, { transform: poseCss(dive === 'left' ? POSE.lieLeft : POSE.lieRight) }],
                { duration: 320, easing: 'ease-in' });
        }
        recordResult('goal');
        playSad();
        showBanner('GOAL!', 'goal', slipped ? 'They scored! Watch out for slips.' : 'They scored! No peeking next time.');
        striker.classList.add('celebrate');
        anim(striker.querySelector('.jump'), [{ transform: 'translateY(0)' }, { transform: 'translateY(-14px)' }, { transform: 'translateY(0)' }],
            { duration: 380, iterations: 3, easing: 'ease-in-out', fill: 'none' });
        await wait(2100);
    }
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

function recordResult(result) {
    results[currentWordIndex] = result;
    updateScore(result);
    drawMarkers();
}

function updateScore(bump) {
    $('saves').textContent = results.filter(r => r === 'save').length;
    $('goals').textContent = results.filter(r => r === 'goal').length;
    const board = $('scoreboard');
    board.classList.remove('bump-save', 'bump-goal');
    if (bump) {
        void board.offsetWidth; // restart the animation
        board.classList.add('bump-' + bump);
    }
}

function drawMarkers() {
    const list = $('shootout');
    list.innerHTML = '';
    quizwords.forEach((word, i) => {
        const li = document.createElement('li');
        if (results[i]) {
            li.className = results[i];
            li.textContent = results[i] === 'save' ? '✓' : '✕';
            li.title = word;
        } else {
            li.textContent = i + 1;
            if (i === currentWordIndex && !busy) li.className = 'current' + (slipped || peeked ? ' danger' : '');
        }
        list.appendChild(li);
    });
}

function setFeedback(text, kind) {
    const f = $('feedback');
    f.textContent = text;
    f.className = kind || '';
}

/* ---------- words ---------- */
function displayCard() {
    currentQuizWord = quizwords[currentWordIndex];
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
        setFeedback('You peeked, so the striker gets this one!', 'warn');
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
    resetScene();
    hideCard();
    busy = false;
    displayCard();
    peekAtCard(2000);
    speakWord();
}

function kickOff() {
    if (audioContext && audioContext.state === 'suspended') audioContext.resume();
    results = [];
    currentWordIndex = 0;
    updateScore();
    startWord();
}

async function wordFinished() {
    busy = true;
    hideCard();
    drawMarkers();
    const thisRound = round;
    await takePenalty(!slipped && !peeked);
    if (thisRound !== round) return; // the word list was switched mid-penalty

    if (currentWordIndex < quizwords.length - 1) {
        currentWordIndex += 1;
        startWord();
        return;
    }

    // full time
    const saves = results.filter(r => r === 'save').length;
    const total = quizwords.length;
    let message = 'Keep practising, keeper!';
    if (saves === total) message = 'PERFECT! Golden Glove! 🧤';
    else if (saves >= total * 0.7) message = 'Brilliant goalkeeping!';
    else if (saves >= total * 0.4) message = 'Good effort, keep it up!';
    resetScene();
    if (saves >= total * 0.7 && typeof confetti === 'function') {
        confetti({ particleCount: 200, spread: 120, startVelocity: 50, ticks: 260,
            colors: ['#c8ff1a', '#1f5fff', '#ffffff', '#ffd23f'] });
        playCheer();
    }
    showBanner(`FULL TIME: ${saves} / ${total} SAVED`, 'final', message, { label: 'Play again', onClick: kickOff });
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
        if (wasOnTrack) registerSlip('Slip! Fix it with ⌫. The striker smells a goal…');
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
    const phrase = new SpeechSynthesisUtterance(phrases[currentWordIndex]);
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

/* ---------- settings: keeper avatar and game mode ---------- */
function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
}

const AVATARS = {
    classic:  { name: 'Classic',  head: 'human', hair: 'short',    kit: '#c8ff1a', trim: '#111111', shorts: '#111111', socks: '#111111', glove: '#ff7a00', skin: '#f1c27d', hairColor: '#4a2c12' },
    ponytail: { name: 'Ponytail', head: 'human', hair: 'ponytail', kit: '#ff4fa3', trim: '#ffffff', shorts: '#3b1d5e', socks: '#ff4fa3', glove: '#ffd23f', skin: '#e8b98a', hairColor: '#2b1a0e' },
    curly:    { name: 'Curly',    head: 'human', hair: 'curly',    kit: '#a855f7', trim: '#ffd23f', shorts: '#1e1b4b', socks: '#a855f7', glove: '#22d3ee', skin: '#8d5524', hairColor: '#111111' },
    sunny:    { name: 'Sunny',    head: 'human', hair: 'spiky',    kit: '#ff8c1a', trim: '#111111', shorts: '#111111', socks: '#ff8c1a', glove: '#22c55e', skin: '#f6d1b0', hairColor: '#f2c14e' },
    panda:    { name: 'Panda',    head: 'panda', hair: 'none',     kit: '#22c55e', trim: '#111111', shorts: '#111111', socks: '#111111', glove: '#ffffff', skin: '#1a1a1a', hairColor: '#111111' },
    tiger:    { name: 'Tiger',    head: 'tiger', hair: 'none',     kit: '#14b8a6', trim: '#111111', shorts: '#0f172a', socks: '#14b8a6', glove: '#ffd23f', skin: '#f28c28', hairColor: '#111111' },
    robot:    { name: 'Robot',    head: 'robot', hair: 'none',     kit: '#e2e8f0', trim: '#0ea5e9', shorts: '#475569', socks: '#475569', glove: '#ef4444', skin: '#94a3b8', hairColor: '#111111' },
    rainbow:  { name: 'Rainbow',  head: 'human', hair: 'ponytail', kit: '#facc15', trim: '#ef4444', shorts: '#2563eb', socks: '#ef4444', glove: '#a855f7', skin: '#c68642', hairColor: '#7c2d12' },
};
let avatar = AVATARS[storageGet('keeperAvatar')] ? storageGet('keeperAvatar') : 'classic';
let mode = storageGet('keeperMode') === 'easy' ? 'easy' : 'normal';

function dressKeeper(el, id) {
    const a = AVATARS[id];
    el.dataset.head = a.head;
    el.dataset.hair = a.hair;
    for (const [prop, value] of Object.entries({ kit: a.kit, trim: a.trim, shorts: a.shorts, socks: a.socks, glove: a.glove, skin: a.skin, hair: a.hairColor })) {
        el.style.setProperty('--' + prop, value);
    }
}

function setAvatar(id) {
    avatar = id;
    storageSet('keeperAvatar', id);
    dressKeeper(keeper, id);
    document.querySelectorAll('#avatarGrid button').forEach(b => b.setAttribute('aria-pressed', b.dataset.avatar === id));
}

function buildAvatarGrid() {
    const grid = $('avatarGrid');
    const art = $('keeperArt').innerHTML;
    for (const [id, a] of Object.entries(AVATARS)) {
        const button = document.createElement('button');
        button.dataset.avatar = id;
        button.setAttribute('aria-label', a.name);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '-36 -98 72 102');
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('class', 'kp');
        g.innerHTML = art;
        dressKeeper(g, id);
        svg.appendChild(g);
        button.appendChild(svg);
        button.appendChild(document.createTextNode(a.name));
        button.onclick = () => setAvatar(id);
        grid.appendChild(button);
    }
}

function setMode(newMode) {
    const changed = newMode !== mode;
    mode = newMode;
    storageSet('keeperMode', mode);
    document.body.classList.toggle('easy', mode === 'easy');
    document.querySelectorAll('.mode-toggle button[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    if (changed) {
        $('userInput').value = '';
        setupTiles();
        if ($('banner').classList.contains('intro')) showIntro();
    }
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

// Switching lists starts a fresh shootout with that child's words
function setList(id) {
    if (id === listId) return;
    storageSet('keeperList', id);
    round += 1;
    loadList(id);
    markList();
    resetScene();
    busy = true;
    results = [];
    currentWordIndex = 0;
    updateScore();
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
        setFeedback('Free miss! Next wrong box and the striker scores.', 'warn');
        return;
    }
    registerSlip('Oh no! The striker smells a goal…');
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
    showBanner('READY, KEEPER?', 'intro',
        mode === 'easy'
            ? `${listLabel()}. Drag the letters into the right boxes to save the penalty. You get one free miss per word!`
            : `${listLabel()}. Spell the word right to save the penalty. A slip or a peek and they score!`,
        [{ label: 'Kick off!', onClick: kickOff }, { label: '👕 Keeper & mode', secondary: true, onClick: openSettings }]);
}

createVirtualKeyboard();
buildAvatarGrid();
buildListToggle();
setAvatar(avatar);
setMode(mode);
displayCard();
showIntro();
