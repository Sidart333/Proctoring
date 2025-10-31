// utils/detectionUtils.ts

import type { FaceLandmark, GazeData, HeadMovementData, CalibrationData } from '../types/proctoring.types';

// Landmark indices for MediaPipe Face Landmarker
export const LANDMARKS = {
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


// --- Duration extractor: tolerant to multiple possible keys ---

export function extractDurationSeconds(config: any): number | null {
  if (!config) return null;
  if (typeof config.duration_seconds === 'number') return config.duration_seconds; // seconds
  if (typeof config.time_limit_seconds === 'number') return config.time_limit_seconds; // seconds
  if (typeof config.time_limit === 'number') return config.time_limit; // assume seconds
  if (typeof config.duration_minutes === 'number') return config.duration_minutes * 60; // minutes
  if (typeof config.time_limit_minutes === 'number') return config.time_limit_minutes * 60; // minutes
  if (typeof config.duration === 'number') return config.duration * 60; // minutes (your admin form posts this)
  return null;
}


/**
 * Calculate center point from multiple landmarks
 */

export function getCenter(landmarks: FaceLandmark[], indices: number[]): { x: number; y: number } {
  const points = indices.map(i => landmarks[i]).filter(p => p !== undefined);

  if (points.length === 0) {
    console.warn('No valid landmarks found for indices:', indices);
    return { x: 0, y: 0 };
  }

  const avgX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const avgY = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  return { x: avgX, y: avgY };
}

/**
 * Detect gaze direction from face landmarks
 * ⚠️ NOTE: This is kept for calibration purposes only
 * The worker now handles gaze detection during proctoring
 */
export function detectGaze(landmarks: FaceLandmark[]): GazeData {
  // Check if we have enough landmarks
  if (!landmarks || landmarks.length < 478) {
    console.warn('Insufficient landmarks for gaze detection:', landmarks?.length || 0);
    return { leftH: 0.5, rightH: 0.5, leftV: 0.5, rightV: 0.5, avgH: 0.5, avgV: 0.5 };
  }

  // Get iris centers
  const leftIris = getCenter(landmarks, LANDMARKS.LEFT_IRIS);
  const rightIris = getCenter(landmarks, LANDMARKS.RIGHT_IRIS);

  // Get eye corners with safety checks
  const leftEyeOuter = landmarks[LANDMARKS.LEFT_EYE_OUTER];
  const leftEyeInner = landmarks[LANDMARKS.LEFT_EYE_INNER];
  const leftEyeUpper = landmarks[LANDMARKS.LEFT_EYE_UPPER];
  const leftEyeLower = landmarks[LANDMARKS.LEFT_EYE_LOWER];

  const rightEyeOuter = landmarks[LANDMARKS.RIGHT_EYE_OUTER];
  const rightEyeInner = landmarks[LANDMARKS.RIGHT_EYE_INNER];
  const rightEyeUpper = landmarks[LANDMARKS.RIGHT_EYE_UPPER];
  const rightEyeLower = landmarks[LANDMARKS.RIGHT_EYE_LOWER];

  // Check if any critical landmarks are missing
  if (!leftEyeOuter || !leftEyeInner || !leftEyeUpper || !leftEyeLower ||
      !rightEyeOuter || !rightEyeInner || !rightEyeUpper || !rightEyeLower) {
    console.warn('Missing critical eye landmarks for gaze detection');
    return { leftH: 0.5, rightH: 0.5, leftV: 0.5, rightV: 0.5, avgH: 0.5, avgV: 0.5 };
  }

  // Calculate eye dimensions
  const leftEyeWidth = Math.abs(leftEyeInner.x - leftEyeOuter.x);
  const leftEyeHeight = Math.abs(leftEyeLower.y - leftEyeUpper.y);
  const rightEyeWidth = Math.abs(rightEyeInner.x - rightEyeOuter.x);
  const rightEyeHeight = Math.abs(rightEyeLower.y - rightEyeUpper.y);

  // Normalize iris positions (0-1 range)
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

// ============================================
// ⚠️ FUNCTIONS MOVED TO WORKER
// ============================================
// The following functions have been moved to faceDetectionWorker.ts
// for better performance (calculations run in background thread):
//
// - detectUpGaze() - Now in worker
// - detectDownGaze() - Now in worker
// - detectHeadMovement() - Now in worker
// - isGazeOutOfBounds() - Now in worker
// - calculateFaceArea() - Now in worker
// - updateViolationCounter() - Now in worker
//
// These are now handled entirely by the worker, which returns
// complete DetectionResult objects with all violations calculated.
// ============================================

export function cosineDistance(a: Float32Array, b: Float32Array) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return 1 - dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Detect head movement/rotation
 * ⚠️ NOTE: This is kept for calibration purposes only
 * The worker now handles head movement detection during proctoring
 */
export function detectHeadMovement(landmarks: FaceLandmark[], calibrationData: CalibrationData): HeadMovementData {
  // Check if required landmarks exist
  if (!landmarks || landmarks.length < 478 ||
      !landmarks[LANDMARKS.LEFT_EYE_OUTER] ||
      !landmarks[LANDMARKS.RIGHT_EYE_OUTER] ||
      !landmarks[LANDMARKS.NOSE_TIP]) {
    console.warn('Missing landmarks required for head movement detection');
    return { isMoving: false, direction: null, angle: 0 };
  }

  const leftEye = landmarks[LANDMARKS.LEFT_EYE_OUTER];
  const rightEye = landmarks[LANDMARKS.RIGHT_EYE_OUTER];
  const noseTip = landmarks[LANDMARKS.NOSE_TIP];

  // Calculate eye line angle
  const eyeVectorX = rightEye.x - leftEye.x;
  const eyeVectorY = rightEye.y - leftEye.y;
  const eyeLineYaw = Math.atan2(eyeVectorY, eyeVectorX) * 180 / Math.PI;

  // Calculate nose offset
  const eyeMidpointX = (leftEye.x + rightEye.x) / 2;
  const noseOffset = noseTip.x - eyeMidpointX;
  const faceWidth = Math.abs(rightEye.x - leftEye.x);
  const normalizedNoseOffset = noseOffset / faceWidth;

  // Estimate yaw from nose position
  const noseBasedYaw = normalizedNoseOffset * 45;

  // Combine both measurements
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

/**
 * Calculate baseline eye opening for calibration
 * ⚠️ NOTE: This is kept for calibration purposes only
 */
export function calculateBaselineEyeOpening(landmarks: FaceLandmark[]): number {
  // Check if required landmarks exist
  if (!landmarks || landmarks.length < 478 ||
      !landmarks[LANDMARKS.LEFT_EYE_LOWER] ||
      !landmarks[LANDMARKS.LEFT_EYE_UPPER] ||
      !landmarks[LANDMARKS.RIGHT_EYE_LOWER] ||
      !landmarks[LANDMARKS.RIGHT_EYE_UPPER]) {
    console.warn('Missing landmarks required for baseline eye opening calculation');
    return 0;
  }

  const leftEyeOpening = Math.abs(landmarks[LANDMARKS.LEFT_EYE_LOWER].y - landmarks[LANDMARKS.LEFT_EYE_UPPER].y);
  const rightEyeOpening = Math.abs(landmarks[LANDMARKS.RIGHT_EYE_LOWER].y - landmarks[LANDMARKS.RIGHT_EYE_UPPER].y);
  return (leftEyeOpening + rightEyeOpening) / 2;
}
