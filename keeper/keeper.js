'use strict';

/* Super Keeper: every word is a penalty and you are the goalkeeper.
   Spell it with no slips (and no peeking) and you make the save, then your
   teammates run in for a hug. A slip or a peek and the striker scores. */

/* ---------- which word list ---------- */
const _urlWeek = new URLSearchParams(window.location.search).get('week');
const current_week = (_urlWeek && Object.prototype.hasOwnProperty.call(all_words, _urlWeek))
    ? _urlWeek
    : Math.max(...Object.keys(all_words).map(Number)).toString();
const quizwords = all_words[current_week];
const phrases = all_phrases[current_week];

/* ---------- state ---------- */
let currentWordIndex = 0;
let currentQuizWord = quizwords[0];
let slipped = false;      // typed a wrong letter during this word
let peeked = false;       // flipped the card by hand during this word
let busy = true;          // keyboard locked: before kick-off and while a penalty plays
let autoPeeking = false;
let results = [];         // 'save' | 'goal' for each word taken so far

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
    if (button) {
        const b = document.createElement('button');
        b.textContent = button.label;
        b.onclick = button.onClick;
        banner.appendChild(b);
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
    peeked = false;
    $('cardWord').textContent = currentQuizWord;
    $('userInput').value = '';
    $('userInput').style.color = '';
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
    await takePenalty(!slipped && !peeked);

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
        if (wasOnTrack && !slipped) {
            slipped = true;
            setFeedback('Slip! Fix it with ⌫. The striker smells a goal…', 'warn');
            drawMarkers();
        }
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
    if (key === 'backspace') applyBackspace();
    else if (key === 'enter' && !$('banner').classList.contains('hidden')) {
        const btn = $('banner').querySelector('button');
        if (btn) btn.click();
    } else if ((key.length === 1 && key >= 'a' && key <= 'z') || key === "'") updateInputValue(key);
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

/* ---------- start ---------- */
createVirtualKeyboard();
displayCard();
showBanner('READY, KEEPER?', 'intro',
    'Spell the word right to save the penalty. A slip or a peek and they score!',
    { label: 'Kick off!', onClick: kickOff });
