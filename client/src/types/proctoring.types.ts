// types/ .types.ts

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D extends Point2D {
  z: number;
}



export interface CalibrationData {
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
  timestamp?: number;
  calibrationImage?: string;
}

export interface GazeData {
  leftH: number;
  rightH: number;
  leftV: number;
  rightV: number;
  avgH: number;
  avgV: number;
}

export interface HeadMovementData {
  isMoving: boolean;
  direction: 'LEFT' | 'RIGHT' | null;
  angle: number;
}

export interface MultiplePersonDetection {
  multipleDetected: boolean;
  count: number;
}

export interface DetectionResult {
  gaze: GazeData;
  headMovement: HeadMovementData;
  multipleFaces: MultiplePersonDetection;
  isLookingUp: boolean;
  isLookingDown?: boolean; // ✅ Added for down gaze detection (worker returns this)
  warnings: string[];
  distanceWarning?: string | null;
  warningLevel: 'ok' | 'caution' | 'warning';
  landmarks?: FaceLandmark[]; // ✅ ROOT CAUSE FIX: Include raw landmarks for calibration
  faceCount?: number; // ✅ Added - worker returns this for easier access
  primaryFaceLandmarks?: FaceLandmark[]; // ⚠️ Deprecated - worker no longer returns this
  suppressed?: boolean; // ✅ GRACE PERIOD: Flag indicating result is suppressed (grace period/unstable)
}

export interface ProctoringConfig {
  enableGazeDetection?: boolean;
  enableHeadMovement?: boolean;
  enableMultipleFaceDetection?: boolean;
  enableEyeOpeningDetection?: boolean;
  warningThreshold?: number;
  cautionThreshold?: number;
}

export interface FaceLandmark {
  x: number;
  y: number;
  z?: number;
}

export interface FaceDetectionResult {
  faceLandmarks: FaceLandmark[][];
  primaryFaceLandmarks?: FaceLandmark[];
}