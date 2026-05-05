// game.js – Main orchestrator: screens, camera, crop, game loop
import { initMediaPipe, detectHands, getPlayerHands, classifyGesture, getIndexTip, drawHandSkeleton, drawAROverlay } from './gesture.js';
import { Puzzle, captureCrop } from './puzzle.js';

// ══════════════════════════════ STATE ══════════════════════
const state = {
  gridSize: 4,
  screen: 'splash',
  cropRectP1: { x: 50, y: 100, w: 200, h: 150 }, // relative to P1 half
  cropRectP2: { x: 50, y: 100, w: 200, h: 150 }, // relative to P2 half
  p1Confirmed: false,
  p2Confirmed: false,
  thumbsUpStart: { p1: 0, p2: 0 },
  cropImageP1: null,
  cropImageP2: null,
  puzzleP1: null,
  puzzleP2: null,
  timers: { p1: 0, p2: 0, running: false },
  timerInterval: null,
  winner: null,
  tick: 0,
  rafId: null,
};

// ══════════════════════════════ ELEMENTS ═══════════════════
const $ = id => document.getElementById(id);
const el = {
  splash: $('screen-splash'),
  crop:   $('screen-crop'),
  game:   $('screen-game'),
  video:       $('camera-video'),
  arCanvas:    $('ar-overlay'),
  handCanvas:  $('hand-canvas'),
  cropContainer: $('camera-container'),
  
  // P1 Elements
  cropFrameP1: $('crop-frame-p1'),
  gestureP1:   $('gesture-p1'),
  confirmP1:   $('p1-confirm'),
  timerP1:  $('timer-p1'),
  progressP1: $('progress-p1'),
  piecesP1: $('pieces-p1'),
  puzzleP1: $('puzzle-p1'),
  solvedP1: $('solved-p1'),
  solvedTimeP1: $('solved-time-p1'),
  refThumbP1: $('ref-thumb-p1'),
  
  // P2 Elements
  cropFrameP2: $('crop-frame-p2'),
  gestureP2:   $('gesture-p2'),
  confirmP2:   $('p2-confirm'),
  timerP2:  $('timer-p2'),
  progressP2: $('progress-p2'),
  piecesP2: $('pieces-p2'),
  puzzleP2: $('puzzle-p2'),
  solvedP2: $('solved-p2'),
  solvedTimeP2: $('solved-time-p2'),
  refThumbP2: $('ref-thumb-p2'),

  // Shared
  countdownBar:  $('countdown-bar'),
  countdownFill: $('countdown-fill'),
  countdownText: $('countdown-text'),
  winModal:  $('win-modal'),
  winTitle:  $('win-title'),
  winTrophy: $('win-trophy'),
  resTimeP1: $('result-time-p1'),
  resTimeP2: $('result-time-p2'),
  confetti:  $('confetti'),
  btnConfirmManual: $('btn-confirm-manual')
};

// ══════════════════════════════ SCREEN TRANSITIONS ══════════
function showScreen(name) {
  ['splash','crop','game'].forEach(s => {
    const el2 = { splash: el.splash, crop: el.crop, game: el.game }[s];
    if (s === name) {
      el2.style.display = 'flex';
      requestAnimationFrame(() => el2.classList.add('active'));
    } else {
      el2.classList.remove('active');
      setTimeout(() => { if (state.screen !== s) el2.style.display = 'none'; }, 500);
    }
  });
  state.screen = name;
}

// ══════════════════════════════ SPLASH SCREEN ═══════════════
document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.gridSize = parseInt(btn.dataset.grid);
  });
});

$('btn-start-camera').addEventListener('click', startCamera);

async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    el.video.srcObject = stream;
    await new Promise(r => el.video.addEventListener('loadeddata', r, { once: true }));
    showScreen('crop');
    await initMediaPipe();
    startCropLoop();
  } catch (err) {
    alert('Camera access denied. Please allow camera permissions and try again.\n\n' + err.message);
  }
}

// ══════════════════════════════ CROP SCREEN ═════════════════
function startCropLoop() {
  resizeOverlays();
  window.addEventListener('resize', resizeOverlays);

  const halfWidth = el.cropContainer.clientWidth / 2;
  const h = el.cropContainer.clientHeight;

  // Initialize crop rects dynamically based on screen size
  const margin = 50;
  const rectW = halfWidth - margin * 2;
  const rectH = h - margin * 2;
  
  state.cropRectP1 = { x: margin, y: margin, w: rectW, h: rectH };
  state.cropRectP2 = { x: margin, y: margin, w: rectW, h: rectH }; // relative to right half

  applyCropFrames();

  cancelAnimationFrame(state.rafId);
  const loop = () => {
    state.tick++;
    const arCtx = el.arCanvas.getContext('2d');
    const W = el.arCanvas.width, H = el.arCanvas.height;
    drawAROverlay(arCtx, W, H, state.tick);

    const results = detectHands(el.video);
    if (results) {
      const hCtx = el.handCanvas.getContext('2d');
      const { p1Hands, p2Hands } = getPlayerHands(results);
      
      const statusDot = $('tracking-status');
      if (statusDot) {
        const handsFound = p1Hands.length > 0 || p2Hands.length > 0;
        statusDot.style.background = handsFound ? '#39ff14' : '#ff4d6d';
        statusDot.style.boxShadow = handsFound ? '0 0 8px #39ff14' : 'none';
      }

      if (state.screen === 'crop') {
        hCtx.clearRect(0, 0, W, H);
        p1Hands.forEach(hand => drawHandSkeleton(hCtx, hand, W, H, '#00d4ff'));
        p2Hands.forEach(hand => drawHandSkeleton(hCtx, hand, W, H, '#ff4d6d'));
        processCropGestures('p1', p1Hands);
        processCropGestures('p2', p2Hands);
      } else if (state.screen === 'game') {
        hCtx.clearRect(0, 0, W, H);
        // Only draw hand skeleton locally over the puzzle if needed
        processGameGestures('p1', p1Hands);
        processGameGestures('p2', p2Hands);
      }
    }

    if (state.screen !== 'splash') state.rafId = requestAnimationFrame(loop);
  };
  state.rafId = requestAnimationFrame(loop);
}

function getScreenCoords(tip, video, cont) {
  const scale = Math.max(cont.width / video.videoWidth, cont.height / video.videoHeight);
  const dispW = video.videoWidth * scale;
  const dispH = video.videoHeight * scale;
  const offX = (dispW - cont.width) / 2;
  const offY = (dispH - cont.height) / 2;
  
  // Note: CSS mirror (scaleX(-1)) means screenX = 1 - tip.x relative to video
  const videoScreenX = (1 - tip.x) * dispW;
  const videoScreenY = tip.y * dispH;
  
  return {
    mx: videoScreenX - offX,
    my: videoScreenY - offY
  };
}

function processCropGestures(player, hands) {
  if (state[`${player}Confirmed`]) {
    // Already confirmed, ignore gestures
    return;
  }

  const indicator = player === 'p1' ? el.gestureP1 : el.gestureP2;
  let g1 = hands[0] ? classifyGesture(hands[0]) : 'none';
  let g2 = hands[1] ? classifyGesture(hands[1]) : 'none';

  indicator.textContent = `${player.toUpperCase()}: ${gestureEmoji(g1)} ${hands.length} Hand(s)`;

  const isDragGesture = (g) => ['pinch', 'point', 'open'].includes(g);

  // If two hands are detected and both are open/pointing/pinching, use them as corners
  if (hands.length >= 2 && isDragGesture(g1) && isDragGesture(g2)) {
    const cont = document.body.getBoundingClientRect();
    const halfW = cont.width / 2;
    const rect = player === 'p1' ? state.cropRectP1 : state.cropRectP2;

    const tip1 = getIndexTip(hands[0]);
    const tip2 = getIndexTip(hands[1]);
    
    const p1 = getScreenCoords(tip1, el.video, cont);
    const p2 = getScreenCoords(tip2, el.video, cont);

    const relX1 = player === 'p1' ? p1.mx : p1.mx - halfW;
    const relX2 = player === 'p1' ? p2.mx : p2.mx - halfW;

    const minX = Math.min(relX1, relX2);
    const maxX = Math.max(relX1, relX2);
    const minY = Math.min(p1.my, p2.my);
    const maxY = Math.max(p1.my, p2.my);

    // Minimum size 50x50
    if (maxX - minX > 50 && maxY - minY > 50) {
      rect.x = Math.max(0, minX);
      rect.y = Math.max(0, minY);
      rect.w = Math.min(halfW - rect.x, maxX - minX);
      rect.h = Math.min(cont.height - rect.y, maxY - minY);
      applyCropFrames();
    }
  }

  if (g1 === 'thumbsup' || g1 === 'fist') {
    handleConfirmation(player, g1);
  } else if (g2 === 'thumbsup' || g2 === 'fist') {
    handleConfirmation(player, g2);
  } else {
    handleConfirmation(player, 'none');
  }
}

function processGameGestures(player, hands) {
  const hand = hands[0];
  const puzzle = player === 'p1' ? state.puzzleP1 : state.puzzleP2;
  
  if (hand && puzzle) {
    const tip = getIndexTip(hand);
    const g = classifyGesture(hand);
    
    // Map screen X,Y to puzzle canvas X,Y
    const cont = document.body.getBoundingClientRect();
    const { mx, my } = getScreenCoords(tip, el.video, cont);

    // We assume the puzzle canvas covers a certain area of the screen.
    // For simplicity, we just use the puzzle canvas bounding rect.
    const canvasEl = player === 'p1' ? el.puzzleP1 : el.puzzleP2;
    const canvasRect = canvasEl.getBoundingClientRect();

    // Determine position relative to the canvas
    const cx = ((mx - canvasRect.left) / canvasRect.width) * canvasEl.width;
    const cy = ((my - canvasRect.top) / canvasRect.height) * canvasEl.height;

    puzzle.handleGesture(cx, cy, g);
  } else if (puzzle) {
    puzzle.hideCursor();
  }
}

function gestureEmoji(g) {
  return { point:'☝️', thumbsup:'👍', open:'🖐️', fist:'✊', pinch:'🤏', twofinger:'✌️', none:'—' }[g] || '—';
}

function resizeOverlays() {
  const cont = el.cropContainer.getBoundingClientRect();
  [el.arCanvas, el.handCanvas].forEach(c => {
    c.width  = cont.width;
    c.height = cont.height;
  });
}

function applyCropFrames() {
  const p1 = state.cropRectP1;
  Object.assign(el.cropFrameP1.style, {
    left: p1.x + 'px', top: p1.y + 'px',
    width: p1.w + 'px', height: p1.h + 'px'
  });

  const p2 = state.cropRectP2;
  Object.assign(el.cropFrameP2.style, {
    left: p2.x + 'px', top: p2.y + 'px',
    width: p2.w + 'px', height: p2.h + 'px'
  });
}

const CONFIRM_MS = 2000;
function handleConfirmation(player, gesture) {
  // Can use thumbs up or fist to confirm
  if (gesture !== 'thumbsup' && gesture !== 'fist') {
    state.thumbsUpStart[player] = 0;
    
    // If neither is confirming, hide bar
    if (!state.thumbsUpStart.p1 && !state.thumbsUpStart.p2) {
      el.countdownBar.style.display = 'none';
      el.countdownFill.style.width = '0%';
    }
    return;
  }
  
  if (!state.thumbsUpStart[player]) state.thumbsUpStart[player] = Date.now();
  const elapsed = Date.now() - state.thumbsUpStart[player];
  const pct = Math.min(100, (elapsed / CONFIRM_MS) * 100);

  el.countdownText.textContent = `${player.toUpperCase()} Confirming…`;
  el.countdownText.style.color = player === 'p1' ? '#00d4ff' : '#ff4d6d';
  el.countdownFill.style.background = player === 'p1' ? '#00d4ff' : '#ff4d6d';
  el.countdownFill.style.boxShadow = `0 0 10px ${player === 'p1' ? '#00d4ff' : '#ff4d6d'}`;
  
  el.countdownFill.style.width = pct + '%';
  el.countdownBar.style.display = 'block';

  if (elapsed >= CONFIRM_MS) {
    state[`${player}Confirmed`] = true;
    const banner = player === 'p1' ? el.confirmP1 : el.confirmP2;
    banner.classList.add('show');
    state.thumbsUpStart[player] = 0;
    
    el.countdownBar.style.display = 'none';

    if (state.p1Confirmed && state.p2Confirmed) {
      el.btnConfirmManual.style.display = 'block';
      setTimeout(confirmAndStartGame, 1000);
    }
  }
}

$('btn-reset-crop').addEventListener('click', () => {
  state.p1Confirmed = false;
  state.p2Confirmed = false;
  state.thumbsUpStart = { p1: 0, p2: 0 };
  el.confirmP1.classList.remove('show');
  el.confirmP2.classList.remove('show');
  el.countdownBar.style.display = 'none';
  el.countdownFill.style.width = '0%';
  el.btnConfirmManual.style.display = 'none';
});

$('btn-confirm-manual').addEventListener('click', confirmAndStartGame);

async function confirmAndStartGame() {
  if (state.screen !== 'crop') return;
  // cancelAnimationFrame(state.rafId);

  const cont = document.body.getBoundingClientRect();
  const halfW = cont.width / 2;

  // Actual screen coordinates for crops
  const absoluteP1 = { x: state.cropRectP1.x, y: state.cropRectP1.y, w: state.cropRectP1.w, h: state.cropRectP1.h };
  const absoluteP2 = { x: halfW + state.cropRectP2.x, y: state.cropRectP2.y, w: state.cropRectP2.w, h: state.cropRectP2.h };

  state.cropImageP1 = await captureCrop(el.video, absoluteP1, cont);
  state.cropImageP2 = await captureCrop(el.video, absoluteP2, cont);
  
  initGame();
}

// ══════════════════════════════ GAME SCREEN ═════════════════
function initGame() {
  showScreen('game');
  state.winner = null;
  state.timers = { p1: 0, p2: 0, running: false };

  // Set reference thumbnails
  const thumbUrlP1 = imageToDataURL(state.cropImageP1);
  const thumbUrlP2 = imageToDataURL(state.cropImageP2);
  el.refThumbP1.style.backgroundImage = `url(${thumbUrlP1})`;
  el.refThumbP2.style.backgroundImage = `url(${thumbUrlP2})`;

  // Hide solved overlays
  el.solvedP1.style.display = 'none';
  el.solvedP2.style.display = 'none';
  el.winModal.style.display = 'none';

  // Wait for layout
  requestAnimationFrame(() => {
    state.puzzleP1 = new Puzzle(
      el.puzzleP1, state.cropImageP1, state.gridSize, '#00d4ff',
      () => playerSolved('p1')
    );
    state.puzzleP2 = new Puzzle(
      el.puzzleP2, state.cropImageP2, state.gridSize, '#ff4d6d',
      () => playerSolved('p2')
    );

    const total = state.gridSize * state.gridSize;
    el.piecesP1.textContent = `0 / ${total}`;
    el.piecesP2.textContent = `0 / ${total}`;

    startTimers();
    startProgressLoop();
  });
}

function imageToDataURL(bitmap) {
  const c = document.createElement('canvas');
  c.width = bitmap.width; c.height = bitmap.height;
  c.getContext('2d').drawImage(bitmap, 0, 0);
  return c.toDataURL();
}

function startTimers() {
  clearInterval(state.timerInterval);
  state.timers.running = true;
  const t0 = Date.now();
  state._p1Start = t0;
  state._p2Start = t0;

  state.timerInterval = setInterval(() => {
    if (!state.timers.running) return;
    const now = Date.now();
    if (!state.puzzleP1?.solved) {
      state.timers.p1 = now - state._p1Start;
      el.timerP1.textContent = formatTime(state.timers.p1);
    }
    if (!state.puzzleP2?.solved) {
      state.timers.p2 = now - state._p2Start;
      el.timerP2.textContent = formatTime(state.timers.p2);
    }
  }, 100);
}

function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2,'0')}:${String(s % 60).padStart(2,'0')}`;
}

function startProgressLoop() {
  const loop = () => {
    if (state.screen !== 'game') return;
    const p1pct = (state.puzzleP1?.getProgress() || 0) * 100;
    const p2pct = (state.puzzleP2?.getProgress() || 0) * 100;
    el.progressP1.style.width = p1pct + '%';
    el.progressP2.style.width = p2pct + '%';
    const total = state.gridSize * state.gridSize;
    el.piecesP1.textContent = `${state.puzzleP1?.placedCount || 0} / ${total}`;
    el.piecesP2.textContent = `${state.puzzleP2?.placedCount || 0} / ${total}`;
    
    // Draw hand cursors over puzzles if any
    
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function playerSolved(player) {
  const timeMs = player === 'p1' ? state.timers.p1 : state.timers.p2;
  const timeStr = formatTime(timeMs);

  if (player === 'p1') {
    el.solvedP1.style.display = 'flex';
    el.solvedTimeP1.textContent = timeStr;
  } else {
    el.solvedP2.style.display = 'flex';
    el.solvedTimeP2.textContent = timeStr;
  }

  const bothSolved = state.puzzleP1?.solved && state.puzzleP2?.solved;
  const firstWinner = state.winner === null;

  if (firstWinner) {
    state.winner = player;
    const winEl = player === 'p1' ? el.solvedP1 : el.solvedP2;
    winEl.querySelector('.trophy').textContent = '🏆';
    winEl.querySelector('.solved-title').textContent = 'WINNER!';
    winEl.classList.remove('runner-up');
    setTimeout(() => showWinModal(player), 1200);
  } else {
    const runEl = player === 'p1' ? el.solvedP1 : el.solvedP2;
    runEl.querySelector('.trophy').textContent = '🥈';
    runEl.querySelector('.solved-title').textContent = 'SOLVED!';
    runEl.classList.add('runner-up');
  }

  if (bothSolved) {
    state.timers.running = false;
    clearInterval(state.timerInterval);
  }
}

function showWinModal(winner) {
  el.winTitle.textContent = winner === 'p1' ? '🔵 Player 1 Wins!' : '🔴 Player 2 Wins!';
  el.winTitle.style.color = winner === 'p1' ? '#00d4ff' : '#ff4d6d';
  el.winTrophy.textContent = '🏆';
  el.resTimeP1.textContent = state.puzzleP1?.solved ? formatTime(state.timers.p1) : '—';
  el.resTimeP2.textContent = state.puzzleP2?.solved ? formatTime(state.timers.p2) : '—';
  el.winModal.style.display = 'flex';
  spawnConfetti();
}

function spawnConfetti() {
  el.confetti.innerHTML = '';
  const colors = ['#00d4ff','#ff4d6d','#ffe600','#39ff14','#a855f7','#ff8c00'];
  for (let i = 0; i < 80; i++) {
    const p = document.createElement('div');
    p.className = 'confetti-piece';
    p.style.cssText = `
      left: ${Math.random() * 100}%;
      background: ${colors[Math.floor(Math.random() * colors.length)]};
      width: ${6 + Math.random() * 8}px;
      height: ${6 + Math.random() * 8}px;
      border-radius: ${Math.random() > 0.5 ? '50%' : '2px'};
      animation: fall ${1.5 + Math.random() * 2}s ${Math.random() * 1}s linear forwards;
    `;
    el.confetti.appendChild(p);
  }
}

// ══════════════════════════════ WIN MODAL BUTTONS ═══════════
$('btn-play-again').addEventListener('click', () => {
  el.winModal.style.display = 'none';
  initGame();
});

$('btn-new-photo').addEventListener('click', () => {
  el.winModal.style.display = 'none';
  $('btn-reset-crop').click();
  showScreen('crop');
});

$('btn-new-game-top').addEventListener('click', () => {
  el.winModal.style.display = 'none';
  initGame();
});
