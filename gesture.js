// gesture.js – Camera, MediaPipe hand tracking & gesture detection
import { HandLandmarker, FilesetResolver } from "./libs/mediapipe/vision_bundle.mjs";

const LM = {
  WRIST:0, THUMB_TIP:4, INDEX_MCP:5, INDEX_TIP:8,
  MIDDLE_TIP:12, RING_TIP:16, PINKY_TIP:20,
  INDEX_PIP:6, MIDDLE_PIP:10, RING_PIP:14, PINKY_PIP:18,
  THUMB_IP:3
};

let handLandmarker = null;
let lastVideoTime = -1;

export async function initMediaPipe() {
  const vision = await FilesetResolver.forVisionTasks("./libs/mediapipe");
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: "./libs/mediapipe/hand_landmarker.task",
      delegate: "CPU"
    },
    runningMode: "VIDEO",
    numHands: 4, // Up to 4 hands to capture both players' two hands
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5
  });
  return handLandmarker;
}

export function detectHands(video) {
  if (!handLandmarker || video.readyState < 2) return null;
  const now = performance.now();
  if (video.currentTime === lastVideoTime) return null;
  lastVideoTime = video.currentTime;
  return handLandmarker.detectForVideo(video, now);
}

// Separate hands based on which side of the screen they are on.
// Note: video is CSS mirrored (scaleX(-1)), so screenX = 1 - lm.x
export function getPlayerHands(results) {
  const p1Hands = [];
  const p2Hands = [];
  if (!results || !results.landmarks) return { p1Hands, p2Hands };

  results.landmarks.forEach(hand => {
    const wrist = hand[LM.WRIST];
    const screenX = 1 - wrist.x;
    if (screenX < 0.5) p1Hands.push(hand);
    else p2Hands.push(hand);
  });
  return { p1Hands, p2Hands };
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function extended(lm, tip, pip) {
  return lm[tip].y < lm[pip].y;
}

// Returns: 'point' | 'thumbsup' | 'open' | 'fist' | 'pinch' | 'twofinger' | 'none'
export function classifyGesture(landmarks) {
  if (!landmarks || landmarks.length === 0) return 'none';
  const lm = landmarks;

  const indexUp  = extended(lm, LM.INDEX_TIP,  LM.INDEX_PIP);
  const middleUp = extended(lm, LM.MIDDLE_TIP, LM.MIDDLE_PIP);
  const ringUp   = extended(lm, LM.RING_TIP,   LM.RING_PIP);
  const pinkyUp  = extended(lm, LM.PINKY_TIP,  LM.PINKY_PIP);
  const thumbUp  = lm[LM.THUMB_TIP].y < lm[LM.THUMB_IP].y;

  // Pinch: index tip close to thumb tip
  const pinchDist = dist(lm[LM.INDEX_TIP], lm[LM.THUMB_TIP]);
  if (pinchDist < 0.08) return 'pinch';

  // Thumbs up: thumb extended, all fingers curled
  if (thumbUp && !indexUp && !middleUp && !ringUp && !pinkyUp) return 'thumbsup';

  // Open: all fingers up
  if (indexUp && middleUp && ringUp && pinkyUp) return 'open';

  // Two fingers (index + middle)
  if (indexUp && middleUp && !ringUp && !pinkyUp) return 'twofinger';

  // Point: only index up
  if (indexUp && !middleUp && !ringUp && !pinkyUp) return 'point';

  // Fist: all fingers closed
  if (!indexUp && !middleUp && !ringUp && !pinkyUp) return 'fist';

  return 'none';
}

export function getIndexTip(landmarks) {
  return { x: landmarks[LM.INDEX_TIP].x, y: landmarks[LM.INDEX_TIP].y };
}

const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],[0,17]
];

export function drawHandSkeleton(ctx, hand, w, h, color = '#00d4ff') {
  if (!hand) return;
  ctx.strokeStyle = color + '99';
  ctx.lineWidth = 3;
  
  // Draw lines
  for (const [a, b] of CONNECTIONS) {
    ctx.beginPath();
    ctx.moveTo((1 - hand[a].x) * w, hand[a].y * h); // apply mirroring here
    ctx.lineTo((1 - hand[b].x) * w, hand[b].y * h);
    ctx.stroke();
  }
  
  // Draw dots
  for (const pt of hand) {
    ctx.beginPath();
    ctx.arc((1 - pt.x) * w, pt.y * h, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }

  // Draw highlight on index tip
  const tip = hand[LM.INDEX_TIP];
  ctx.beginPath();
  ctx.arc((1 - tip.x) * w, tip.y * h, 8, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

export function drawAROverlay(ctx, w, h, tick) {
  ctx.clearRect(0, 0, w, h);
  const scanY = ((tick * 2) % h);
  const grad = ctx.createLinearGradient(0, scanY - 50, 0, scanY + 50);
  grad.addColorStop(0, 'transparent');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  grad.addColorStop(1, 'transparent');
  ctx.fillStyle = grad;
  ctx.fillRect(0, scanY - 50, w, 100);
}
