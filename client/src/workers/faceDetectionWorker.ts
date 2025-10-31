// src/workers/faceDetectionWorker.ts

let FilesetResolver: any;
let FaceLandmarker: any;

// Dynamically import MediaPipe
async function loadMediaPipe() {
  try {
    const module = await import('@mediapipe/tasks-vision');
    FilesetResolver = module.FilesetResolver;
    FaceLandmarker = module.FaceLandmarker;
    console.log('MediaPipe loaded successfully in worker');
  } catch (error) {
    console.error('Failed to load MediaPipe in worker:', error);
    throw error;
  }
}

// Helper function for safe error handling
function getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }
    if (typeof error === 'string') {
        return error;
    }
    if (error && typeof error === 'object' && 'message' in error) {
        return String((error as any).message);
    }
    return 'Unknown error occurred';
}

// ============================================
// TYPE DEFINITIONS
// ============================================

interface FaceLandmark {
  x: number;
  y: number;
  z: number;
}

interface CalibrationData {
  centerH: number;
  centerV: number;
  baselineEyeOpening: number;
  baselineHeadYaw: number;
  baselineFaceArea: number;
  isCalibrated: boolean;
  tolerance: {
    h: number;
    v: number;
    eyeOpening: number;
    headYaw: number;
    faceArea: number;
  };
}

interface GazeData {
  leftH: number;
  rightH: number;
  leftV: number;
  rightV: number;
  avgH: number;
  avgV: number;
}

interface HeadMovementData {
  isMoving: boolean;
  direction: 'LEFT' | 'RIGHT' | null;
  angle: number;
}

interface DetectionResult {
  gaze: GazeData;
  headMovement: HeadMovementData;
  multipleFaces: { multipleDetected: boolean; count: number };
  isLookingUp: boolean;
  isLookingDown: boolean;
  warnings: string[];
  distanceWarning: string | null;
  warningLevel: 'ok' | 'caution' | 'warning';
  faceCount: number;
  landmarks?: FaceLandmark[]; // ✅ ROOT CAUSE FIX: Include raw landmarks for calibration
  suppressed?: boolean; // ✅ NEW: Flag indicating this result is suppressed during grace period
}

// ============================================
// WORKER STATE
// ============================================

let faceLandmarker: any | null = null;
let isInitialized = false;
const WORKER_ID = `Worker-${Math.random().toString(36).substr(2, 9)}`;

// Store calibration data per token
const calibrationDataMap: Map<string, CalibrationData> = new Map();

// Violation counters per token
const violationCounters: Map<string, Record<string, number>> = new Map();
const consecutiveThreshold = 90; // ✅ SENSITIVITY FIX: Increased from 45 to 90 frames (~3 seconds at 30fps) - reduces false positives from minor movements

// Frame counters per token - GRACE PERIOD: 150 frames = ~5 seconds at 30fps
const frameCounters: Map<string, number> = new Map();
const warmupFrames = 150; // ✅ GRACE PERIOD: 5 seconds to allow system stabilization

// ✅ NEW: Consecutive no-face frame counter per token
const noFaceFrameCounters: Map<string, number> = new Map();
const minNoFaceFrames = 10; // Require 10 consecutive frames before warning

// ✅ NEW: Track which tokens have valid calibration
const calibrationConfirmed: Map<string, boolean> = new Map();

// ✅ ROOT CAUSE FIX: Track landmark stability per token
// Each token maps to an array of frames, where each frame is FaceLandmark[][] (array of faces)
const landmarkHistory: Map<string, FaceLandmark[][][]> = new Map();
const stabilityWindowSize = 5; // Check last 5 frames for stability

// ✅ SMOOTHING FIX: Exponential Moving Average (EMA) for gaze smoothing
// Reduces jitter from frame-to-frame landmark detection noise
const gazeHistory: Map<string, { avgH: number; avgV: number }> = new Map();
const gazeSmoothing = 0.3; // EMA alpha: 0.3 = 30% current frame, 70% history (smoother)

// ============================================
// LANDMARK INDICES
// ============================================

const LANDMARKS = {
  LEFT_EYE_OUTER: 33,
  LEFT_EYE_INNER: 133,
  LEFT_EYE_UPPER: 159,
  LEFT_EYE_LOWER: 145,
  LEFT_IRIS: [468, 469, 470, 471],

  RIGHT_EYE_OUTER: 362,
  RIGHT_EYE_INNER: 263,
  RIGHT_EYE_UPPER: 386,
  RIGHT_EYE_LOWER: 374,
  RIGHT_IRIS: [473, 474, 475, 476],

  NOSE_TIP: 1,
  CHIN: 152
};

// ============================================
// DETECTION UTILITIES (Moved from detectionUtils.ts)
// ============================================

function getCenter(landmarks: FaceLandmark[], indices: number[]): { x: number; y: number } {
  const points = indices.map(i => landmarks[i]).filter(p => p !== undefined);

  if (points.length === 0) {
    console.warn('[WORKER] No valid landmarks found for indices:', indices);
    return { x: 0, y: 0 };
  }

  const avgX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const avgY = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  return { x: avgX, y: avgY };
}

function detectGaze(landmarks: FaceLandmark[]): GazeData {
  if (!landmarks || landmarks.length < 478) {
    console.warn('[WORKER] Insufficient landmarks for gaze detection:', landmarks?.length || 0);
    return { leftH: 0.5, rightH: 0.5, leftV: 0.5, rightV: 0.5, avgH: 0.5, avgV: 0.5 };
  }

  const leftIris = getCenter(landmarks, LANDMARKS.LEFT_IRIS);
  const rightIris = getCenter(landmarks, LANDMARKS.RIGHT_IRIS);

  const leftEyeOuter = landmarks[LANDMARKS.LEFT_EYE_OUTER];
  const leftEyeInner = landmarks[LANDMARKS.LEFT_EYE_INNER];
  const leftEyeUpper = landmarks[LANDMARKS.LEFT_EYE_UPPER];
  const leftEyeLower = landmarks[LANDMARKS.LEFT_EYE_LOWER];

  const rightEyeOuter = landmarks[LANDMARKS.RIGHT_EYE_OUTER];
  const rightEyeInner = landmarks[LANDMARKS.RIGHT_EYE_INNER];
  const rightEyeUpper = landmarks[LANDMARKS.RIGHT_EYE_UPPER];
  const rightEyeLower = landmarks[LANDMARKS.RIGHT_EYE_LOWER];

  if (!leftEyeOuter || !leftEyeInner || !leftEyeUpper || !leftEyeLower ||
      !rightEyeOuter || !rightEyeInner || !rightEyeUpper || !rightEyeLower) {
    console.warn('[WORKER] Missing critical eye landmarks for gaze detection');
    return { leftH: 0.5, rightH: 0.5, leftV: 0.5, rightV: 0.5, avgH: 0.5, avgV: 0.5 };
  }

  const leftEyeWidth = Math.abs(leftEyeInner.x - leftEyeOuter.x);
  const leftEyeHeight = Math.abs(leftEyeLower.y - leftEyeUpper.y);
  const rightEyeWidth = Math.abs(rightEyeInner.x - rightEyeOuter.x);
  const rightEyeHeight = Math.abs(rightEyeLower.y - rightEyeUpper.y);

  const leftIrisH = (leftIris.x - leftEyeOuter.x) / leftEyeWidth;
  const rightIrisH = (rightIris.x - rightEyeOuter.x) / rightEyeWidth;
  const leftIrisV = (leftIris.y - leftEyeUpper.y) / leftEyeHeight;
  const rightIrisV = (rightIris.y - rightEyeUpper.y) / rightEyeHeight;

  return {
    leftH: leftIrisH,
    rightH: rightIrisH,
    leftV: leftIrisV,
    rightV: rightIrisV,
    avgH: (leftIrisH + rightIrisH) / 2,
    avgV: (leftIrisV + rightIrisV) / 2
  };
}

function detectUpGaze(landmarks: FaceLandmark[], calibrationData: CalibrationData): boolean {
  if (!calibrationData.isCalibrated) return false;

  if (!landmarks || landmarks.length < 478 ||
      !landmarks[159] || !landmarks[145] || !landmarks[468] ||
      !landmarks[386] || !landmarks[374] || !landmarks[473] ||
      !landmarks[10] || !landmarks[152]) {
    console.warn('[WORKER] Missing landmarks required for up gaze detection');
    return false;
  }

  // Left eye iris position
  const leftTop = landmarks[159].y;
  const leftBottom = landmarks[145].y;
  const leftIrisY = landmarks[468].y;
  const leftRatio = (leftIrisY - leftTop) / (leftBottom - leftTop);

  // Right eye iris position
  const rightTop = landmarks[386].y;
  const rightBottom = landmarks[374].y;
  const rightIrisY = landmarks[473].y;
  const rightRatio = (rightIrisY - rightTop) / (rightBottom - rightTop);

  const avgRatio = (leftRatio + rightRatio) / 2;

  // Head pitch detection (forehead to chin)
  const forehead = landmarks[10];  // Top of head
  const chin = landmarks[152];     // Bottom of head
  const nose = landmarks[1];       // Nose tip

  // Calculate head pitch - when looking up, nose moves higher relative to face
  const faceHeight = Math.abs(chin.y - forehead.y);
  const nosePosition = (nose.y - forehead.y) / faceHeight;

  const baseline = calibrationData.centerV ?? 0.5;
  const tolerance = calibrationData.tolerance?.v ?? 0.12;

  // Detection: Use iris position primarily, with head tilt as confirmation
  const irisLookingUp = avgRatio < baseline - tolerance;
  const headTiltedUp = nosePosition < 0.47; // Relaxed threshold - nose higher than normal

  // Strong evidence: both iris and head agree
  const strongUpGaze = irisLookingUp && headTiltedUp;

  // Moderate evidence: significant iris movement alone
  // ✅ SENSITIVITY FIX: Increased multiplier from 1.5 to 2.0 - reduces false positives when reading upper screen content
  const significantIrisUp = avgRatio < baseline - (tolerance * 2.0);

  // Debug logging
  if (irisLookingUp || headTiltedUp) {
    console.log(`👆 [WORKER] Up Gaze Check:`, {
      avgRatio: avgRatio.toFixed(3),
      baseline: baseline.toFixed(3),
      tolerance: tolerance.toFixed(3),
      threshold: (baseline - tolerance).toFixed(3),
      irisLookingUp,
      nosePosition: nosePosition.toFixed(3),
      headTiltedUp,
      strongUpGaze,
      significantIrisUp,
      result: strongUpGaze || significantIrisUp
    });
  }

  // Trigger if strong evidence OR significant iris movement
  return strongUpGaze || significantIrisUp;
}

function detectDownGaze(landmarks: FaceLandmark[], calibrationData: CalibrationData): boolean {
  if (!calibrationData.isCalibrated) return false;

  if (!landmarks || landmarks.length < 478 ||
      !landmarks[159] || !landmarks[145] || !landmarks[468] ||
      !landmarks[386] || !landmarks[374] || !landmarks[473] ||
      !landmarks[10] || !landmarks[152]) {
    console.warn('[WORKER] Missing landmarks required for down gaze detection');
    return false;
  }

  // Left eye iris position
  const leftTop = landmarks[159].y;
  const leftBottom = landmarks[145].y;
  const leftIrisY = landmarks[468].y;
  const leftRatio = (leftIrisY - leftTop) / (leftBottom - leftTop);

  // Right eye iris position
  const rightTop = landmarks[386].y;
  const rightBottom = landmarks[374].y;
  const rightIrisY = landmarks[473].y;
  const rightRatio = (rightIrisY - rightTop) / (rightBottom - rightTop);

  const avgRatio = (leftRatio + rightRatio) / 2;

  // Head pitch detection (forehead to chin)
  const forehead = landmarks[10];  // Top of head
  const chin = landmarks[152];     // Bottom of head
  const nose = landmarks[1];       // Nose tip

  // Calculate head pitch - when looking down, nose moves lower relative to face
  const faceHeight = Math.abs(chin.y - forehead.y);
  const nosePosition = (nose.y - forehead.y) / faceHeight;

  const baseline = calibrationData.centerV ?? 0.5;
  const tolerance = calibrationData.tolerance?.v ?? 0.12;

  // Detection: Use iris position primarily, with head tilt as confirmation
  const irisLookingDown = avgRatio > baseline + tolerance;
  const headTiltedDown = nosePosition > 0.53; // Relaxed threshold - nose lower than normal

  // Strong evidence: both iris and head agree
  const strongDownGaze = irisLookingDown && headTiltedDown;

  // Moderate evidence: significant iris movement alone
  // ✅ SENSITIVITY FIX: Increased multiplier from 1.5 to 2.0 - reduces false positives when reading lower screen content
  const significantIrisDown = avgRatio > baseline + (tolerance * 2.0);

  // Debug logging
  if (irisLookingDown || headTiltedDown) {
    console.log(`👇 [WORKER] Down Gaze Check:`, {
      avgRatio: avgRatio.toFixed(3),
      baseline: baseline.toFixed(3),
      tolerance: tolerance.toFixed(3),
      threshold: (baseline + tolerance).toFixed(3),
      irisLookingDown,
      nosePosition: nosePosition.toFixed(3),
      headTiltedDown,
      strongDownGaze,
      significantIrisDown,
      result: strongDownGaze || significantIrisDown
    });
  }

  // Trigger if strong evidence OR significant iris movement
  return strongDownGaze || significantIrisDown;
}

function detectHeadMovement(landmarks: FaceLandmark[], calibrationData: CalibrationData): HeadMovementData {
  if (!landmarks || landmarks.length < 478 ||
      !landmarks[LANDMARKS.LEFT_EYE_OUTER] ||
      !landmarks[LANDMARKS.RIGHT_EYE_OUTER] ||
      !landmarks[LANDMARKS.NOSE_TIP]) {
    console.warn('[WORKER] Missing landmarks required for head movement detection');
    return { isMoving: false, direction: null, angle: 0 };
  }

  const leftEye = landmarks[LANDMARKS.LEFT_EYE_OUTER];
  const rightEye = landmarks[LANDMARKS.RIGHT_EYE_OUTER];
  const noseTip = landmarks[LANDMARKS.NOSE_TIP];

  const eyeVectorX = rightEye.x - leftEye.x;
  const eyeVectorY = rightEye.y - leftEye.y;
  const eyeLineYaw = Math.atan2(eyeVectorY, eyeVectorX) * 180 / Math.PI;

  const eyeMidpointX = (leftEye.x + rightEye.x) / 2;
  const noseOffset = noseTip.x - eyeMidpointX;
  const faceWidth = Math.abs(rightEye.x - leftEye.x);
  const normalizedNoseOffset = noseOffset / faceWidth;

  const noseBasedYaw = normalizedNoseOffset * 45;
  const currentYaw = (eyeLineYaw + noseBasedYaw) / 2;

  if (!calibrationData.isCalibrated) {
    return { isMoving: false, direction: null, angle: currentYaw };
  }

  const yawDifference = currentYaw - calibrationData.baselineHeadYaw;
  const isMoving = Math.abs(yawDifference) > calibrationData.tolerance.headYaw;

  let direction: 'LEFT' | 'RIGHT' | null = null;
  if (isMoving) {
    direction = yawDifference < 0 ? 'LEFT' : 'RIGHT';
  }

  return { isMoving, direction, angle: currentYaw };
}

function calculateFaceArea(landmarks: FaceLandmark[]): number {
  const xs = landmarks.map(p => p.x);
  const ys = landmarks.map(p => p.y);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  return width * height;
}

function isGazeOutOfBounds(gaze: GazeData, calibrationData: CalibrationData): {
  isOut: boolean;
  direction: string[];
} {
  const directions: string[] = [];
  const centerH = calibrationData.centerH;
  const centerV = calibrationData.centerV;
  const tolH = calibrationData.tolerance.h;
  const tolV = calibrationData.tolerance.v;

  // Check diagonal movements first
  if (gaze.avgH < centerH - tolH && gaze.avgV < centerV - tolV) {
    directions.push("RIGHT-DOWN");
  } else if (gaze.avgH > centerH + tolH && gaze.avgV < centerV - tolV) {
    directions.push("LEFT-DOWN");
  } else if (gaze.avgH < centerH - tolH && gaze.avgV > centerV + tolV) {
    directions.push("RIGHT-UP");
  } else if (gaze.avgH > centerH + tolH && gaze.avgV > centerV + tolV) {
    directions.push("LEFT-UP");
  } else {
    // Check individual directions for non-diagonal cases
    if (gaze.avgH < centerH - tolH) {
      directions.push("RIGHT");
    } else if (gaze.avgH > centerH + tolH) {
      directions.push("LEFT");
    }

    if (gaze.avgV < centerV - tolV) {
      directions.push("DOWN");
    } else if (gaze.avgV > centerV + tolV) {
      directions.push("UP");
    }
  }

  return {
    isOut: directions.length > 0,
    direction: directions
  };
}

// ============================================
// GAZE SMOOTHING WITH EXPONENTIAL MOVING AVERAGE
// ============================================

function smoothGaze(token: string, rawGaze: GazeData): GazeData {
  // ✅ SMOOTHING FIX: Apply EMA to reduce jitter from landmark detection noise
  const history = gazeHistory.get(token);

  if (!history) {
    // First frame - initialize history
    gazeHistory.set(token, { avgH: rawGaze.avgH, avgV: rawGaze.avgV });
    return rawGaze;
  }

  // Apply EMA: smoothed = alpha * current + (1 - alpha) * previous
  const smoothedH = gazeSmoothing * rawGaze.avgH + (1 - gazeSmoothing) * history.avgH;
  const smoothedV = gazeSmoothing * rawGaze.avgV + (1 - gazeSmoothing) * history.avgV;

  // Update history
  gazeHistory.set(token, { avgH: smoothedH, avgV: smoothedV });

  // Return smoothed gaze (keep individual eye values unchanged)
  return {
    ...rawGaze,
    avgH: smoothedH,
    avgV: smoothedV
  };
}

// ============================================
// LANDMARK STABILITY CHECK
// ============================================

function checkLandmarkStability(token: string, currentLandmarks: FaceLandmark[][]): boolean {
  // ✅ ROOT CAUSE FIX: Check if landmarks are stable enough for reliable detection

  if (currentLandmarks.length === 0) {
    return false; // No face detected, not stable
  }

  // Get history for this token
  if (!landmarkHistory.has(token)) {
    landmarkHistory.set(token, []);
  }

  const history = landmarkHistory.get(token)!;

  // Add current landmarks to history
  history.push(currentLandmarks);

  // Keep only last N frames
  if (history.length > stabilityWindowSize) {
    history.shift();
  }

  // Need at least 3 frames to determine stability
  if (history.length < 3) {
    return false;
  }

  // Check if number of faces is consistent
  const faceCounts = history.map(h => h.length);
  const allSameFaceCount = faceCounts.every(count => count === faceCounts[0]);

  if (!allSameFaceCount) {
    console.log(`⚠️ [${WORKER_ID}] Unstable: Inconsistent face count`, faceCounts);
    return false;
  }

  // If single face, check position stability (use nose tip as reference)
  if (currentLandmarks.length === 1) {
    const noseTipPositions = history
      .filter(h => h.length === 1 && h[0].length > 1)
      .map(h => h[0][1]); // Nose tip landmark

    if (noseTipPositions.length >= 3) {
      const avgX = noseTipPositions.reduce((sum, p) => sum + p.x, 0) / noseTipPositions.length;
      const avgY = noseTipPositions.reduce((sum, p) => sum + p.y, 0) / noseTipPositions.length;

      // Check if current position is close to average (within 5% threshold)
      const currentNose = currentLandmarks[0][1];
      const xDiff = Math.abs(currentNose.x - avgX);
      const yDiff = Math.abs(currentNose.y - avgY);

      if (xDiff > 0.05 || yDiff > 0.05) {
        console.log(`⚠️ [${WORKER_ID}] Unstable: Large position jump`, { xDiff, yDiff });
        return false;
      }
    }
  }

  return true;
}

// ============================================
// VIOLATION TRACKING
// ============================================

function updateViolationCounter(token: string, type: string, isViolation: boolean): boolean {
  if (!violationCounters.has(token)) {
    violationCounters.set(token, {});
  }
  const userCounters = violationCounters.get(token)!;

  let count = userCounters[type] || 0;
  count = isViolation ? count + 1 : 0;
  userCounters[type] = count;

  // Check if we're still in warmup period
  const frameCount = frameCounters.get(token) || 0;
  if (frameCount < warmupFrames) {
    return false; // Don't trigger warnings during warmup
  }

  return count >= consecutiveThreshold;
}

// ============================================
// MAIN DETECTION PIPELINE
// ============================================

function processDetection(faceLandmarks: FaceLandmark[][], token: string): DetectionResult {
  const calibrationData = calibrationDataMap.get(token) || getDefaultCalibration();
  const warnings: string[] = [];
  let distanceWarning: string | null = null;

  // ============================================
  // PHASE 1: CALIBRATION CHECK
  // ============================================
  const hasCalibration = calibrationConfirmed.get(token) === true;
  if (!hasCalibration) {
    console.log(`⏸️ [${WORKER_ID}] NO CALIBRATION YET for token ${token} - skipping violation checks`);
    const primaryLandmarks = faceLandmarks.length > 0 ? faceLandmarks[0] : undefined;

    return {
      gaze: { leftH: 0, rightH: 0, leftV: 0, rightV: 0, avgH: 0.5, avgV: 0.5 },
      headMovement: { isMoving: false, direction: null, angle: 0 },
      multipleFaces: { multipleDetected: false, count: faceLandmarks.length },
      isLookingUp: false,
      isLookingDown: false,
      warnings: [],
      distanceWarning: null,
      warningLevel: 'ok',
      faceCount: faceLandmarks.length,
      landmarks: primaryLandmarks,
      suppressed: true
    };
  }

  // ============================================
  // PHASE 2: LANDMARK STABILITY CHECK
  // ============================================
  const isStable = checkLandmarkStability(token, faceLandmarks);
  if (!isStable) {
    console.log(`⚠️ [${WORKER_ID}] UNSTABLE LANDMARKS for token ${token} - skipping violation checks this frame`);
    const primaryLandmarks = faceLandmarks.length > 0 ? faceLandmarks[0] : undefined;

    return {
      gaze: { leftH: 0, rightH: 0, leftV: 0, rightV: 0, avgH: 0.5, avgV: 0.5 },
      headMovement: { isMoving: false, direction: null, angle: 0 },
      multipleFaces: { multipleDetected: false, count: faceLandmarks.length },
      isLookingUp: false,
      isLookingDown: false,
      warnings: [],
      distanceWarning: null,
      warningLevel: 'ok',
      faceCount: faceLandmarks.length,
      landmarks: primaryLandmarks,
      suppressed: true
    };
  }

  // ============================================
  // PHASE 3: GRACE PERIOD SUPPRESSION (5 SECONDS)
  // ============================================
  // Increment frame counter for this user
  const currentFrameCount = (frameCounters.get(token) || 0) + 1;
  frameCounters.set(token, currentFrameCount);

  // ✅ CRITICAL: Check if we're still in grace period - BEFORE ALL VIOLATION LOGIC
  const inGracePeriod = currentFrameCount <= warmupFrames;

  if (inGracePeriod) {
    // Log warmup status for debugging
    if (currentFrameCount % 30 === 0) {
      console.log(`🛡️ [${WORKER_ID}] GRACE PERIOD: Frame ${currentFrameCount}/${warmupFrames} - ALL warnings suppressed`);
    }

    // ✅ DURING GRACE PERIOD: Return clean result with suppressed flag
    const faceCount = faceLandmarks.length;
    const primaryLandmarks = faceCount > 0 ? faceLandmarks[0] : undefined;

    // Still run detection for monitoring, but suppress warnings
    const gaze = primaryLandmarks ? detectGaze(primaryLandmarks) :
      { leftH: 0, rightH: 0, leftV: 0, rightV: 0, avgH: 0.5, avgV: 0.5 };

    const headMovement = primaryLandmarks ? detectHeadMovement(primaryLandmarks, calibrationData) :
      { isMoving: false, direction: null, angle: 0 };

    return {
      gaze,
      headMovement,
      multipleFaces: { multipleDetected: faceCount > 1, count: faceCount },
      isLookingUp: false,
      isLookingDown: false,
      warnings: [], // ✅ NO WARNINGS DURING GRACE PERIOD
      distanceWarning: null,
      warningLevel: 'ok', // ✅ ALWAYS 'ok' DURING GRACE PERIOD
      faceCount,
      landmarks: primaryLandmarks,
      suppressed: true // ✅ FLAG AS SUPPRESSED
    };
  }

  // Grace period just ended - log it once
  if (currentFrameCount === warmupFrames + 1) {
    console.log(`✅ [${WORKER_ID}] GRACE PERIOD COMPLETE: Now detecting violations for token ${token}`);
  }

  // ============================================
  // PHASE 4: NO-FACE DETECTION WITH CONSECUTIVE FRAME CHECK
  // ============================================
  const faceCount = faceLandmarks.length;
  const multipleFaces = {
    multipleDetected: faceCount > 1,
    count: faceCount
  };

  // ✅ CRITICAL: Handle no-face with consecutive frame requirement
  if (faceCount === 0) {
    // Increment consecutive no-face counter
    const noFaceCount = (noFaceFrameCounters.get(token) || 0) + 1;
    noFaceFrameCounters.set(token, noFaceCount);

    // Only warn if no face for 10+ consecutive frames
    const shouldWarnNoFace = noFaceCount >= minNoFaceFrames;

    if (shouldWarnNoFace) {
      // Now that threshold is met, use regular violation counter
      const persistentNoFace = updateViolationCounter(token, "noFace", true);
      if (persistentNoFace) {
        warnings.push('No face detected');
      }
    }

    // Log no-face status
    if (noFaceCount % 5 === 0) {
      console.log(`⚠️ [${WORKER_ID}] No face detected for ${noFaceCount} frames (threshold: ${minNoFaceFrames})`);
    }

    return {
      gaze: { leftH: 0, rightH: 0, leftV: 0, rightV: 0, avgH: 0, avgV: 0 },
      headMovement: { isMoving: false, direction: null, angle: 0 },
      multipleFaces,
      isLookingUp: false,
      isLookingDown: false,
      warnings,
      distanceWarning: null,
      warningLevel: warnings.length > 0 ? 'warning' : 'ok',
      faceCount: 0,
      landmarks: undefined,
      suppressed: !shouldWarnNoFace // Suppressed if under threshold
    };
  }

  // ✅ Face detected - reset no-face counter
  noFaceFrameCounters.set(token, 0);

  // ============================================
  // PHASE 5: NORMAL VIOLATION DETECTION
  // ============================================
  const landmarks = faceLandmarks[0];
  updateViolationCounter(token, "noFace", false);

  // Check for multiple faces
  if (multipleFaces.multipleDetected) {
    const shouldWarn = updateViolationCounter(token, "multiFace", true);
    if (shouldWarn) {
      warnings.push(`${faceCount} people detected`);
    }
  } else {
    updateViolationCounter(token, "multiFace", false);
  }

  // Check face distance
  if (calibrationData.isCalibrated && calibrationData.baselineFaceArea > 0) {
    const faceArea = calculateFaceArea(landmarks);
    const ratio = faceArea / calibrationData.baselineFaceArea;

    if (ratio > 1 + calibrationData.tolerance.faceArea) {
      // Too close - check for suspicious gaze
      const closeGaze = detectGaze(landmarks);
      const gazeCheck = isGazeOutOfBounds(closeGaze, calibrationData);

      if (gazeCheck.isOut) {
        const shouldWarnClose = updateViolationCounter(token, "gazeOutClose", true);
        if (shouldWarnClose) {
          warnings.push(`🚨 Suspicious gaze while very close: ${gazeCheck.direction.join(' ')}`);
        }
      } else {
        updateViolationCounter(token, "gazeOutClose", false);
      }

      return {
        gaze: closeGaze,
        headMovement: { isMoving: false, direction: null, angle: 0 },
        multipleFaces,
        isLookingUp: false,
        isLookingDown: false,
        warnings,
        distanceWarning: null,
        warningLevel: warnings.length > 0 ? 'warning' : 'ok',
        faceCount,
        landmarks,
        suppressed: false
      };
    }

    const tooFar = ratio < 1 - calibrationData.tolerance.faceArea;
    const shouldWarn = updateViolationCounter(token, "tooFar", tooFar);
    if (shouldWarn) {
      distanceWarning = "Too far from screen";
    }
  }

  // Detect gaze and apply smoothing
  const rawGaze = detectGaze(landmarks);
  const gaze = smoothGaze(token, rawGaze); // ✅ SMOOTHING FIX: Apply EMA to reduce jitter

  if (calibrationData.isCalibrated) {
    const gazeCheck = isGazeOutOfBounds(gaze, calibrationData);
    const shouldWarn = updateViolationCounter(token, "gazeOut", gazeCheck.isOut);
    if (shouldWarn) {
      warnings.push(`Looking ${gazeCheck.direction.join(' ')}`);
    }
  }

  // Detect head movement
  const headMovement = detectHeadMovement(landmarks, calibrationData);
  const shouldWarnHead = updateViolationCounter(token, "headTurn", headMovement.isMoving);
  if (shouldWarnHead) {
    warnings.push(`Head turned ${headMovement.direction}`);
  }

  // Detect up/down gaze
  const isLookingUp = detectUpGaze(landmarks, calibrationData);
  const shouldWarnUp = updateViolationCounter(token, "upGaze", isLookingUp);
  if (shouldWarnUp) {
    warnings.push('Candidate looking upward (suspicious)');
  }

  const isLookingDown = detectDownGaze(landmarks, calibrationData);
  const shouldWarnDown = updateViolationCounter(token, "downGaze", isLookingDown);
  if (shouldWarnDown) {
    warnings.push('Candidate looking downward');
  }

  // Determine warning level
  let warningLevel: 'ok' | 'caution' | 'warning' = 'ok';
  if (warnings.length > 2) {
    warningLevel = 'warning';
  } else if (warnings.length > 0) {
    warningLevel = 'caution';
  }

  return {
    gaze,
    headMovement,
    multipleFaces,
    isLookingUp,
    isLookingDown,
    warnings,
    distanceWarning,
    warningLevel,
    faceCount,
    landmarks,
    suppressed: false // ✅ Not suppressed - legitimate detection result
  };
}

function getDefaultCalibration(): CalibrationData {
  return {
    centerH: 0.5,
    centerV: 0.5,
    baselineEyeOpening: 0,
    baselineHeadYaw: 0,
    baselineFaceArea: 0,
    isCalibrated: false,
    tolerance: {
      h: 0.18,  // ✅ SENSITIVITY FIX: Increased from 0.15 to 0.18
      v: 0.20,  // ✅ SENSITIVITY FIX: Increased from 0.15 to 0.20
      eyeOpening: 0.25,
      headYaw: 20,  // ✅ SENSITIVITY FIX: Increased from 15° to 20°
      faceArea: 0.3
    }
  };
}

// ============================================
// MEDIAPIPE INITIALIZATION
// ============================================

async function initializeFaceLandmarker() {
  if (isInitialized) return;

  try {
    console.log(`🚀 [${WORKER_ID}] WORKER: Initializing MediaPipe...`);
    await loadMediaPipe();

    const filesetResolver = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm'
    );

    faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'GPU'
      },
      runningMode: 'VIDEO',
      numFaces: 3
    });

    isInitialized = true;
    console.log(`✅ [${WORKER_ID}] WORKER: MediaPipe initialized successfully!`);

    self.postMessage({
      type: 'WORKER_READY',
      success: true,
      workerId: WORKER_ID
    });

  } catch (error: unknown) {
    const errorMessage = getErrorMessage(error);
    console.error(`❌ [${WORKER_ID}] WORKER: Failed to initialize:`, error);
    self.postMessage({
      type: 'WORKER_ERROR',
      error: errorMessage,
      workerId: WORKER_ID
    });
  }
}

// ============================================
// FACE DETECTION WITH PROCESSING
// ============================================

async function detectFace(imageData: ImageData, timestamp: number, token: string) {
  const startTime = performance.now();
  console.log(`🔍 [${WORKER_ID}] WORKER: Starting detection for token: ${token}`);

  if (!faceLandmarker || !isInitialized) {
    console.error(`❌ [${WORKER_ID}] WORKER: MediaPipe not initialized`);
    self.postMessage({
      type: 'DETECTION_ERROR',
      error: 'MediaPipe not initialized',
      workerId: WORKER_ID
    });
    return;
  }

  try {
    // Create canvas from transferred data
    const canvas = new OffscreenCanvas(imageData.width, imageData.height);
    const ctx = canvas.getContext('2d')!;
    ctx.putImageData(imageData, 0, 0);

    // Perform landmark detection
    const results: any = await faceLandmarker.detectForVideo(canvas as any, timestamp);

    const landmarkTime = performance.now() - startTime;
    console.log(`⚡ [${WORKER_ID}] WORKER: Landmarks detected in ${landmarkTime.toFixed(2)}ms`);
    console.log(`📊 [${WORKER_ID}] WORKER: Found ${results.faceLandmarks?.length || 0} faces`);

    // Process detections and calculate violations in worker
    const detectionResult = processDetection(results.faceLandmarks || [], token || 'default');

    const totalTime = performance.now() - startTime;
    console.log(`✅ [${WORKER_ID}] WORKER: Full detection completed in ${totalTime.toFixed(2)}ms`);

    // Send processed results to main thread
    self.postMessage({
      type: 'DETECTION_RESULT',
      data: {
        result: detectionResult,
        timestamp: timestamp,
        token: token,
        processingTime: totalTime,
        workerId: WORKER_ID
      }
    });

  } catch (error: unknown) {
    const errorMessage = getErrorMessage(error);
    console.error(`❌ [${WORKER_ID}] WORKER: Detection error:`, error);
    self.postMessage({
      type: 'DETECTION_ERROR',
      error: errorMessage,
      workerId: WORKER_ID
    });
  }
}

// ============================================
// MESSAGE HANDLER
// ============================================

self.onmessage = async (event: MessageEvent) => {
  const { type, data } = event.data;

  switch (type) {
    case 'INIT':
      await initializeFaceLandmarker();
      break;

    case 'SET_CALIBRATION':
      const { token, calibration } = data;
      calibrationDataMap.set(token, calibration);
      // ✅ ROOT CAUSE FIX: Mark calibration as confirmed
      calibrationConfirmed.set(token, true);
      // Reset frame counter when calibration is set (test starts)
      frameCounters.set(token, 0);
      // Also reset violation counters to prevent carryover
      violationCounters.set(token, {});
      // Clear landmark history to start fresh
      landmarkHistory.set(token, []);
      console.log(`✅ [${WORKER_ID}] WORKER: Calibration stored AND CONFIRMED for token: ${token}, frame counter reset to 0, warmup period: ${warmupFrames} frames`);
      console.log(`📊 [${WORKER_ID}] Calibration data:`, {
        centerH: calibration.centerH.toFixed(3),
        centerV: calibration.centerV.toFixed(3),
        isCalibrated: calibration.isCalibrated
      });
      self.postMessage({
        type: 'CALIBRATION_SET',
        success: true,
        token: token,
        workerId: WORKER_ID
      });
      break;

    case 'CLEAR_CALIBRATION':
      const clearToken = data.token;
      calibrationDataMap.delete(clearToken);
      violationCounters.delete(clearToken);
      frameCounters.delete(clearToken);
      calibrationConfirmed.delete(clearToken);
      landmarkHistory.delete(clearToken);
      noFaceFrameCounters.delete(clearToken); // ✅ Clear no-face counter
      gazeHistory.delete(clearToken); // ✅ SMOOTHING FIX: Clear gaze history
      console.log(`🗑️ [${WORKER_ID}] WORKER: Calibration cleared for token: ${clearToken}`);
      break;

    case 'RESET_FRAME_COUNTER':
      const resetToken = data.token;
      frameCounters.set(resetToken, 0);
      violationCounters.set(resetToken, {});
      landmarkHistory.set(resetToken, []); // ✅ Clear stale landmark history
      noFaceFrameCounters.set(resetToken, 0); // ✅ Reset no-face counter
      gazeHistory.delete(resetToken); // ✅ SMOOTHING FIX: Reset gaze history for fresh smoothing
      // ✅ Don't reset calibrationConfirmed - keep it if already set
      console.log(`🔄 [${WORKER_ID}] WORKER: Frame counter reset to 0 for token: ${resetToken}, warmup period: ${warmupFrames} frames (~${(warmupFrames/30).toFixed(1)}s)`);
      break;

    case 'DETECT':
      await detectFace(data.imageData, data.timestamp, data.token);
      break;

    case 'DESTROY':
      if (faceLandmarker) {
        faceLandmarker.close();
        faceLandmarker = null;
        isInitialized = false;
        calibrationDataMap.clear();
        violationCounters.clear();
        frameCounters.clear();
        calibrationConfirmed.clear();
        landmarkHistory.clear();
        noFaceFrameCounters.clear(); // ✅ Clear all no-face counters
        gazeHistory.clear(); // ✅ SMOOTHING FIX: Clear all gaze histories
        console.log(`🧹 [${WORKER_ID}] WORKER: Worker cleaned up`);
      }
      break;

    default:
      console.warn(`❓ [${WORKER_ID}] WORKER: Unknown message type:`, type);
  }
};

// Initialize worker on startup
console.log('🚀🚀🚀 WORKER FILE LOADED - VERSION 4.0 WITH SENSITIVITY FIXES & SMOOTHING 🚀🚀🚀');
console.log(`✅ Grace period: ${warmupFrames} frames (~${(warmupFrames/30).toFixed(1)}s at 30fps)`);
console.log(`✅ Min no-face frames: ${minNoFaceFrames} frames (~${(minNoFaceFrames/30).toFixed(2)}s)`);
console.log(`✅ Consecutive threshold: ${consecutiveThreshold} frames (~${(consecutiveThreshold/30).toFixed(1)}s) - REDUCED FALSE POSITIVES`);
console.log(`✅ Gaze smoothing: EMA alpha = ${gazeSmoothing} (${(gazeSmoothing*100).toFixed(0)}% current frame)`);
console.log(`✅ Worker ID: ${WORKER_ID}`);
initializeFaceLandmarker();
