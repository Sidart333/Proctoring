// src/services/FaceDetectionWorkerManager.ts
import type { FaceLandmark, CalibrationData, DetectionResult } from '../types/proctoring.types';

// ✅ DetectionResult now imported from types instead of duplicated here

interface DetectionCallback {
  (result: DetectionResult, timestamp: number): void;
}

interface ErrorCallback {
  (error: string): void;
}

export class FaceDetectionWorkerManager {
  // ✅ SINGLETON PATTERN - This was missing
  private static instance: FaceDetectionWorkerManager;
  
  private worker: Worker | null = null;
  private isWorkerReady = false;
  private detectionCallbacks: Map<string, DetectionCallback> = new Map();
  private errorCallbacks: Map<string, ErrorCallback> = new Map();
  
  // Performance tracking
  private detectionCount = 0;
  private totalProcessingTime = 0;
  private workerStartTime = Date.now();

  // ✅ PRIVATE CONSTRUCTOR - Required for singleton
  private constructor() {}

  // ✅ GETINSTANCE METHOD - This was missing
  static getInstance(): FaceDetectionWorkerManager {
    if (!FaceDetectionWorkerManager.instance) {
      FaceDetectionWorkerManager.instance = new FaceDetectionWorkerManager();
    }
    return FaceDetectionWorkerManager.instance;
  }

  async initialize(): Promise<void> {
    if (this.worker && this.isWorkerReady) return;

    console.log('🏗️ MAIN THREAD: Creating Web Worker...');

    return new Promise((resolve, reject) => {
      try {
        // Create worker from TypeScript file (webpack will handle compilation)
        this.worker = new Worker(
          new URL('../workers/faceDetectionWorker.ts', import.meta.url),
        //   { type: 'module' }
        );

        console.log('🆕 MAIN THREAD: Worker instance created');

        this.worker.onmessage = (event) => {
          this.handleWorkerMessage(event);
        };

        this.worker.onerror = (error) => {
          console.error('💥 MAIN THREAD: Worker error:', error);
          reject(error);
        };

        // Wait for worker ready signal
        const readyHandler = (event: MessageEvent) => {
          if (event.data.type === 'WORKER_READY') {
            console.log(`✅ MAIN THREAD: Worker ${event.data.workerId} is ready!`);
            this.isWorkerReady = true;
            this.worker!.removeEventListener('message', readyHandler);
            resolve();
          } else if (event.data.type === 'WORKER_ERROR') {
            console.error(`❌ MAIN THREAD: Worker failed to initialize:`, event.data.error);
            reject(new Error(event.data.error));
          }
        };

        this.worker.addEventListener('message', readyHandler);
        
        // Send init message
        this.worker.postMessage({ type: 'INIT' });

      } catch (error) {
        console.error('💥 MAIN THREAD: Failed to create worker:', error);
        reject(error);
      }
    });
  }

  private handleWorkerMessage(event: MessageEvent) {
    const { type, data, error } = event.data;

    switch (type) {
      case 'DETECTION_RESULT':
        this.detectionCount++;
        this.totalProcessingTime += data.processingTime || 0;

        console.log(`📈 MAIN THREAD: Detection #${this.detectionCount} received from ${data.workerId}`);
        console.log(`⏱️ MAIN THREAD: Average processing time: ${(this.totalProcessingTime / this.detectionCount).toFixed(2)}ms`);
        console.log(`🎯 MAIN THREAD: Result from worker:`, {
          faceCount: data.result.faceCount,
          warnings: data.result.warnings.length,
          warningLevel: data.result.warningLevel
        });

        const callback = this.detectionCallbacks.get(data.token || 'default');
        if (callback) {
          // ✅ NEW: Pass complete DetectionResult instead of landmarks
          callback(data.result, data.timestamp);
        }
        break;

      case 'CALIBRATION_SET':
        console.log(`✅ MAIN THREAD: Calibration confirmed for token: ${data.token}`);
        break;

      case 'DETECTION_ERROR':
      case 'WORKER_ERROR':
        console.error(`❌ MAIN THREAD: Worker error from ${event.data.workerId}:`, error);
        const errorCallback = this.errorCallbacks.get('default');
        if (errorCallback) {
          errorCallback(error);
        }
        break;

      default:
        console.log('Unknown worker message:', type);
    }
  }

  detectFromVideo(
    video: HTMLVideoElement,
    timestamp: number,
    token?: string,
    callback?: DetectionCallback,
    errorCallback?: ErrorCallback
  ): void {
    if (!this.worker || !this.isWorkerReady) {
      console.warn('⚠️ MAIN THREAD: Worker not ready, skipping detection');
      return;
    }

    console.log(`📤 MAIN THREAD: Sending frame to worker (token: ${token})`);

    // Register callbacks
    if (callback) {
      this.detectionCallbacks.set(token || 'default', callback);
    }
    if (errorCallback) {
      this.errorCallbacks.set(token || 'default', errorCallback);
    }

    // Extract frame from video
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);
    
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    
    console.log(`📊 MAIN THREAD: Frame data: ${canvas.width}x${canvas.height}, ${imageData.data.length} bytes`);

    // Send to worker (ImageData is transferable)
    this.worker.postMessage({
      type: 'DETECT',
      data: {
        imageData: imageData,
        timestamp: timestamp,
        token: token
      }
    }, [imageData.data.buffer]); // Transfer ownership for better performance
    
    console.log(`✅ MAIN THREAD: Frame sent to worker successfully`);
  }

  // ✅ PERFORMANCE STATS METHOD
  getPerformanceStats(): {
    detectionCount: number;
    averageProcessingTime: number;
    isWorkerActive: boolean;
    uptime: number;
  } {
    return {
      detectionCount: this.detectionCount,
      averageProcessingTime: this.totalProcessingTime / this.detectionCount || 0,
      isWorkerActive: this.isWorkerReady,
      uptime: Date.now() - this.workerStartTime
    };
  }

  // ✅ DESTROY METHOD - This was missing
  destroy(): void {
    console.log('🧹 MAIN THREAD: Destroying FaceDetectionWorkerManager...');
    
    if (this.worker) {
      // Send destroy message to worker
      this.worker.postMessage({ type: 'DESTROY' });
      
      // Terminate the worker
      this.worker.terminate();
      this.worker = null;
      
      console.log('🧹 MAIN THREAD: Worker terminated');
    }
    
    // Reset state
    this.isWorkerReady = false;
    this.detectionCallbacks.clear();
    this.errorCallbacks.clear();
    
    // Reset performance tracking
    this.detectionCount = 0;
    this.totalProcessingTime = 0;
    this.workerStartTime = Date.now();
    
    console.log('✅ MAIN THREAD: FaceDetectionWorkerManager destroyed');
  }

  // ✅ NEW: Send calibration data to worker
  setCalibration(token: string, calibrationData: CalibrationData): void {
    if (!this.worker || !this.isWorkerReady) {
      console.warn('⚠️ MAIN THREAD: Worker not ready, cannot set calibration');
      return;
    }

    console.log(`📤 MAIN THREAD: Sending calibration to worker for token: ${token}`);
    this.worker.postMessage({
      type: 'SET_CALIBRATION',
      data: {
        token: token,
        calibration: calibrationData
      }
    });
  }

  // ✅ NEW: Clear calibration for a token
  clearCalibration(token: string): void {
    if (!this.worker || !this.isWorkerReady) {
      console.warn('⚠️ MAIN THREAD: Worker not ready, cannot clear calibration');
      return;
    }

    console.log(`🗑️ MAIN THREAD: Clearing calibration in worker for token: ${token}`);
    this.worker.postMessage({
      type: 'CLEAR_CALIBRATION',
      data: { token }
    });
  }

  // ✅ NEW: Reset frame counter for fresh detection start
  resetFrameCounter(token: string): void {
    if (!this.worker || !this.isWorkerReady) {
      console.warn('⚠️ MAIN THREAD: Worker not ready, cannot reset frame counter');
      return;
    }

    console.log(`🔄 MAIN THREAD: Resetting frame counter in worker for token: ${token}`);
    this.worker.postMessage({
      type: 'RESET_FRAME_COUNTER',
      data: { token }
    });
  }

  // ✅ UTILITY METHODS
  isReady(): boolean {
    return this.isWorkerReady;
  }

  getWorkerStatus(): {
    hasWorker: boolean;
    isReady: boolean;
    detectionCount: number;
  } {
    return {
      hasWorker: this.worker !== null,
      isReady: this.isWorkerReady,
      detectionCount: this.detectionCount
    };
  }
}