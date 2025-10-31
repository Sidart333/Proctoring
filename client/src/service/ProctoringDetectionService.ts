// services/ProctoringDetectionService.ts

// import { FaceLandmarker, FilesetResolver, type FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import type {
  CalibrationData,
  DetectionResult,
  ProctoringConfig,
  FaceLandmark,
  MultiplePersonDetection
} from '../types/proctoring.types';
// ✅ Only import functions needed for calibration
// detectUpGaze and isGazeOutOfBounds are now in the worker (cannot be imported from worker file)
import {
  detectGaze,
  detectHeadMovement,
  calculateBaselineEyeOpening
} from '../utils/detectionUtils';
import * as faceapi from '@vladmandic/face-api'
import { FaceDetectionWorkerManager } from './FaceDetectionWorkerManager';




export class ProctoringDetectionService {
  private static instance: ProctoringDetectionService;
  // private faceLandmarker: FaceLandmarker | null = null;

  private workerManager: FaceDetectionWorkerManager | null = null;
  private useWebWorker = true;
  private currentDetectionCallback: ((result: DetectionResult) => void) | null = null;

  private faceApiReady = false;
  // ⚠️ NOTE: Violation tracking now happens in worker
  // These are kept for backward compatibility but not actively used




  async initFaceApi(modelsURL = 'https://vladmandic.github.io/face-api/model') {
    if (this.faceApiReady) return;
    // NOTE: this code must be INSIDE a method, not directly in the class body
    await faceapi.nets.tinyFaceDetector.loadFromUri(modelsURL);
    await faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelsURL);
    await faceapi.nets.faceRecognitionNet.loadFromUri(modelsURL);
    this.faceApiReady = true;
  }

  async initializeWorker(): Promise<void> {
    // ✅ FIX: Prevent multiple worker initialization
    if (this.workerManager) {
      console.log('⏭️ Worker already initialized, skipping');
      return;
    }

    try {
      this.workerManager = FaceDetectionWorkerManager.getInstance();
      await this.workerManager.initialize();
      console.log('✅ Face detection worker ready');
    } catch (error) {
      console.warn('⚠️ Worker initialization failed, falling back to main thread:', error);
      this.useWebWorker = false;
      // Note: Removed recursive call to prevent infinite loop
      // Fallback logic should be handled differently if needed
    }
  }


  async getFaceEmbedding(videoEl: HTMLVideoElement) {
    if (!this.faceApiReady) throw new Error('Face API not initialized');
    if (!videoEl || videoEl.readyState < 2) return null;

    const detOpts = new faceapi.TinyFaceDetectorOptions({
      inputSize: 256,
      scoreThreshold: 0.4,
    });

    const result = await faceapi
      .detectAllFaces(videoEl, detOpts)
      .withFaceLandmarks(true)
      .withFaceDescriptors();

    if (!result || result.length !== 1) return null;

    const { detection, descriptor } = result[0];
    const frameArea = videoEl.videoWidth * videoEl.videoHeight;
    const coverage = (detection.box.width * detection.box.height) / Math.max(frameArea, 1);
    if (coverage < 0.08) return null;

    return new Float32Array(descriptor as Float32Array);
  }

  // ✅ Multi-user support: Store calibration data per token
  private calibrationDataMap: Map<string, CalibrationData> = new Map();

  // ✅ Multi-user support: Store cheating counters per token
  private cheatingCounterMap: Map<string, number> = new Map();

  private config: ProctoringConfig;
  private isInitialized: boolean = false;
  private detectionLoops: Map<string, number> = new Map(); // Multiple detection loops per user


  private constructor() {
    this.config = {
      enableGazeDetection: true,
      enableHeadMovement: true,
      enableMultipleFaceDetection: true,
      enableEyeOpeningDetection: true,
      warningThreshold: 30,
      cautionThreshold: 15
    };
    // ✅ FIX: Worker initialization removed from constructor
    // Worker is now initialized explicitly via useProctoringDetection hook
  }
  private videoElement: HTMLVideoElement | null = null;
  private canvasElement: HTMLCanvasElement | null = null;


  static getInstance(): ProctoringDetectionService {
    if (!ProctoringDetectionService.instance) {
      ProctoringDetectionService.instance = new ProctoringDetectionService();
    }
    return ProctoringDetectionService.instance;
  }

  public setVideoElement(video: HTMLVideoElement) {
    this.videoElement = video;
  }
  public setCanvasElement(canvas: HTMLCanvasElement) {
    this.canvasElement = canvas;
  }

  // async initFaceLandmarker(): Promise<void> {
  //   if (this.isInitialized) return;

  //   try {
  //     const filesetResolver = await FilesetResolver.forVisionTasks(
  //       'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm'
  //     );

  //     this.faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
  //       baseOptions: {
  //         modelAssetPath:
  //           'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  //         delegate: 'GPU'
  //       },
  //       runningMode: 'VIDEO',
  //       numFaces: 3
  //     });

  //     this.isInitialized = true;
  //     console.log('Face Landmarker initialized successfully');
  //   } catch (error) {
  //     console.error('Failed to initialize Face Landmarker:', error);
  //     throw error;
  //   }
  // }


  async captureSnapshotBlob(videoElement: HTMLVideoElement, canvasElement: HTMLCanvasElement): Promise<Blob | null> {
    try {
      const context = canvasElement.getContext("2d");
      if (!context) return null;

      canvasElement.width = videoElement.videoWidth;
      canvasElement.height = videoElement.videoHeight;

      context.drawImage(videoElement, 0, 0, canvasElement.width, canvasElement.height);

      return new Promise((resolve) => {
        canvasElement.toBlob((blob) => {
          resolve(blob || null);
        }, "image/jpeg", 0.95);
      });
    } catch (err) {
      console.error("Snapshot capture failed:", err);
      return null;
    }
  }


  setConfig(config: Partial<ProctoringConfig>): void {
    this.config = { ...this.config, ...config };
  }

  // ✅ Get default calibration data
  private getDefaultCalibration(): CalibrationData {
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

  private calculateFaceArea(landmarks: FaceLandmark[]): number {
    const xs = landmarks.map(p => p.x);
    const ys = landmarks.map(p => p.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);
    return width * height;
  }


  // ⚠️ DEPRECATED: Violation tracking now happens in worker
  // This method is no longer used - kept for backward compatibility only
  // private updateViolationCounter(token: string | undefined, type: string, isViolation: boolean): boolean {
  //   ... old code removed ...
  // }



  // ✅ Get calibration data for specific user
  getCalibrationData(token?: string): CalibrationData | null {
    if (!token) return this.getDefaultCalibration();
    return this.calibrationDataMap.get(token) || null;
  }

  // ✅ Get all calibration data (for debugging)
  getAllCalibrations(): Map<string, CalibrationData> {
    return new Map(this.calibrationDataMap);
  }

  // ✅ Calibrate for specific user
  calibrate(landmarks: FaceLandmark[], token: string, calibrationImage?: string): CalibrationData {
    if (!token) {
      throw new Error('Token is required for calibration');
    }

    const gaze = detectGaze(landmarks);
    const baselineEyeOpening = calculateBaselineEyeOpening(landmarks);

    // Use default calibration for head movement calculation during calibration
    const tempCalibration = this.getDefaultCalibration();
    const headMovement = detectHeadMovement(landmarks, tempCalibration);


    const bbox = this.calculateFaceArea(landmarks);
    const calibrationData: CalibrationData = {
      centerH: gaze.avgH,
      centerV: gaze.avgV,
      baselineEyeOpening: baselineEyeOpening,
      baselineHeadYaw: headMovement.angle,
      baselineFaceArea: bbox,
      isCalibrated: true,
      timestamp: Date.now(),
      calibrationImage: calibrationImage,
      tolerance: {
        h: 0.18,  // ✅ SENSITIVITY FIX: Increased from 0.15 to 0.18 (18% horizontal tolerance)
        v: 0.20,  // ✅ SENSITIVITY FIX: Increased from 0.12 to 0.20 (20% vertical tolerance) - allows natural screen reading
        eyeOpening: 0.25,
        headYaw: 20,  // ✅ SENSITIVITY FIX: Increased from 12° to 20° - allows natural head movements during reading
        faceArea: 0.4
      }
    };

    // Store calibration for this specific user
    this.calibrationDataMap.set(token, calibrationData);

    // Initialize cheating counter for this user
    this.cheatingCounterMap.set(token, 0);

    // ✅ NEW: Send calibration to worker
    if (this.workerManager) {
      this.workerManager.setCalibration(token, calibrationData);
    }

    // ✅ ROOT CAUSE FIX: Detailed logging to verify calibration quality
    console.log(`✅ Calibration stored for token: ${token}`, {
      landmarkCount: landmarks.length,
      gazeCenter: { h: gaze.avgH.toFixed(3), v: gaze.avgV.toFixed(3) },
      baselineEyeOpening: baselineEyeOpening.toFixed(4),
      baselineHeadYaw: headMovement.angle.toFixed(2) + '°',
      baselineFaceArea: bbox.toFixed(6),
      isValid: landmarks.length >= 478 && gaze.avgH > 0 && gaze.avgH < 1 && gaze.avgV > 0 && gaze.avgV < 1
    });

    if (landmarks.length < 478) {
      console.warn(`⚠️ WARNING: Calibration used only ${landmarks.length} landmarks (expected 478)!`);
    }

    return calibrationData;
  }

  // ✅ Clear calibration for a user (useful for retry)
  clearCalibration(token: string): void {
    this.calibrationDataMap.delete(token);
    this.cheatingCounterMap.delete(token);

    // ✅ NEW: Clear calibration in worker
    if (this.workerManager) {
      this.workerManager.clearCalibration(token);
    }

    console.log(`🗑️ Calibration cleared for token: ${token}`);
  }

  // ✅ Detect from video for specific user
  // async detectFromVideo(video: HTMLVideoElement, timestamp: number, token?: string): Promise<DetectionResult | null> {
  //   if (!this.faceLandmarker || !video || video.readyState < 2) {
  //     return null;
  //   }

  //   try {
  //     const results = await this.faceLandmarker.detectForVideo(video, timestamp);
  //     return this.processDetectionResults(results, token);
  //   } catch (error) {
  //     console.error('Detection error:', error);
  //     return null;
  //   }
  // }

  // ✅ NEW: Simplified - worker now returns complete DetectionResult
  async detectFromVideo(video: HTMLVideoElement, timestamp: number, token?: string, p0?: (result: any) => void, p1?: (error: any) => void): Promise<void> {
    if (!this.workerManager || !video || video.readyState < 2) {
      return;
    }

    // Use worker for detection (async, non-blocking)
    // Worker now returns complete DetectionResult with all violations calculated
    this.workerManager.detectFromVideo(
      video,
      timestamp,
      token,
      (detectionResult, detectionTimestamp) => {
        // ✅ Worker returns fully processed result - just pass it through
        if (this.currentDetectionCallback) {
          console.log(`📊 MAIN THREAD: Received processed result from worker:`, {
            faceCount: detectionResult.faceCount,
            isLookingUp: detectionResult.isLookingUp,
            isLookingDown: detectionResult.isLookingDown,
            warnings: detectionResult.warnings,
            warningLevel: detectionResult.warningLevel
          });

          this.currentDetectionCallback(detectionResult);
        }
      },
      (error) => {
        console.error('Worker detection error:', error);
      }
    );
  }

  // ⚠️ DEPRECATED: This method is no longer used
  // All detection processing now happens in the worker (faceDetectionWorker.ts)
  // The worker returns complete DetectionResult objects with all violations calculated
  // Kept for reference only - can be safely removed in future cleanup

  // private processDetectionResults(results: { faceLandmarks: FaceLandmark[][] }, token?: string): DetectionResult | null {
  //   // ... old code removed ...
  // }


  // ⚠️ DEPRECATED: Multiple face detection now happens in worker
  // This method is no longer used - kept for backward compatibility only
  // private detectMultipleFaces(results: { faceLandmarks: FaceLandmark[][] }): MultiplePersonDetection {
  //   ... old code removed ...
  // }


  // ✅ Start detection loop for specific user
  // startDetectionLoop(
  //   video: HTMLVideoElement,
  //   onDetection: (result: DetectionResult) => void,
  //   onError?: (error: Error) => void,
  //   token?: string
  // ): void {
  //   // If token provided, stop existing loop for this user
  //   if (token && this.detectionLoops.has(token)) {
  //     const existingLoop = this.detectionLoops.get(token);
  //     if (existingLoop !== undefined) {
  //       cancelAnimationFrame(existingLoop);
  //     }
  //   }

  //   let lastVideoTime = -1;

  //   const detect = async () => {
  //     try {
  //       if (video.currentTime === lastVideoTime) {
  //         const loopId = requestAnimationFrame(detect);
  //         if (token) {
  //           this.detectionLoops.set(token, loopId);
  //         }
  //         return;
  //       }

  //       lastVideoTime = video.currentTime;
  //       const timestamp = performance.now();
  //       const result = await this.detectFromVideo(video, timestamp, token);

  //       if (result) {
  //         onDetection(result);
  //       }

  //       const loopId = requestAnimationFrame(detect);
  //       if (token) {
  //         this.detectionLoops.set(token, loopId);
  //       }
  //     } catch (error) {
  //       if (onError) {
  //         onError(error as Error);
  //       }
  //       console.error('Detection loop error:', error);
  //     }
  //   };

  //   const loopId = requestAnimationFrame(detect);
  //   if (token) {
  //     this.detectionLoops.set(token, loopId);
  //   }
  // }


  startDetectionLoop(
    video: HTMLVideoElement,
    onDetection: (result: DetectionResult) => void,
    onError?: (error: Error) => void,
    token?: string
  ): void {
    // ✅ FIX: Prevent multiple detection loops - check if already running
    if (token && this.detectionLoops.has(token)) {
      console.warn(`⚠️ Detection loop already running for token: ${token} - stopping old loop first`);
      this.stopDetection(token); // Properly stop the old loop
    }

    // Store callback for worker results
    this.currentDetectionCallback = onDetection;

    // Reset frame counter in worker to start fresh warmup period
    if (token && this.workerManager) {
      this.workerManager.resetFrameCounter(token);
      console.log(`🔄 Reset frame counter for token: ${token} before starting detection`);
    }

    let lastVideoTime = -1;

    const detect = async () => {
      try {
        if (video.currentTime === lastVideoTime) {
          const loopId = requestAnimationFrame(detect);
          if (token) {
            this.detectionLoops.set(token, loopId);
          }
          return;
        }

        lastVideoTime = video.currentTime;
        const timestamp = performance.now();

        // ✅ NEW: Use worker instead of direct detection
        await this.detectFromVideo(video, timestamp, token);

        const loopId = requestAnimationFrame(detect);
        if (token) {
          this.detectionLoops.set(token, loopId);
        }
      } catch (error) {
        if (onError) {
          onError(error as Error);
        }
        console.error('Detection loop error:', error);
      }
    };

    const loopId = requestAnimationFrame(detect);
    if (token) {
      this.detectionLoops.set(token, loopId);
    }
  }

  // ✅ Stop detection for specific user or all users
  stopDetection(token?: string): void {
    if (token) {
      // Stop detection for specific user
      const loopId = this.detectionLoops.get(token);
      if (loopId !== undefined) {
        cancelAnimationFrame(loopId);
        this.detectionLoops.delete(token);
      }
      // Reset cheating counter for this user
      this.cheatingCounterMap.set(token, 0);
      console.log(`🛑 Detection stopped for token: ${token}`);
    } else {
      // Stop all detection loops
      this.detectionLoops.forEach((loopId) => {
        cancelAnimationFrame(loopId);
      });
      this.detectionLoops.clear();
      // Reset all cheating counters
      this.cheatingCounterMap.clear();
      console.log('🛑 All detection loops stopped');
    }
  }

  // ✅ Check if detection is running for a user
  isDetecting(token?: string): boolean {
    if (token) {
      return this.detectionLoops.has(token);
    }
    return this.detectionLoops.size > 0;
  }

  // ✅ Get statistics for a user
  getUserStats(token: string): {
    isCalibrated: boolean;
    cheatingCounter: number;
    hasActiveDetection: boolean;
  } | null {
    const calibration = this.calibrationDataMap.get(token);
    if (!calibration) return null;

    return {
      isCalibrated: calibration.isCalibrated,
      cheatingCounter: this.cheatingCounterMap.get(token) || 0,
      hasActiveDetection: this.detectionLoops.has(token)
    };
  }

  captureSnapshot(video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
    if (!video || !canvas) return null;

    const context = canvas.getContext('2d');
    if (!context) return null;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    context.drawImage(video, 0, 0);

    return canvas.toDataURL('image/jpeg', 0.8);
  }

  // ✅ Cleanup for specific user
  cleanupUser(token: string): void {
    this.stopDetection(token);
    this.calibrationDataMap.delete(token);
    this.cheatingCounterMap.delete(token);
    console.log(`🧹 Cleaned up all data for token: ${token}`);
  }

  // destroy(): void {
  //   // Stop all detection loops
  //   this.stopDetection();

  //   // Clear all user data
  //   this.calibrationDataMap.clear();
  //   this.cheatingCounterMap.clear();

  //   // Close face landmarker
  //   if (this.faceLandmarker) {
  //     this.faceLandmarker.close();
  //     this.faceLandmarker = null;
  //   }

  //   this.isInitialized = false;
  //   console.log('💥 ProctoringDetectionService destroyed');
  // }

  destroy(): void {
    // Stop all detection loops
    this.stopDetection();

    // Clear all user data
    this.calibrationDataMap.clear();
    this.cheatingCounterMap.clear();

    // ✅ CHANGE: Clean up worker instead of faceLandmarker
    if (this.workerManager) {
      this.workerManager.destroy();
      this.workerManager = null;
    }

    this.isInitialized = false;
    console.log('💥 ProctoringDetectionService destroyed');
  }
}