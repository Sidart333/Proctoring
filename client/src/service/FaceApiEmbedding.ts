// src/service/FaceApiEmbedding.ts
import * as faceapi from '@vladmandic/face-api';

export type FaceEmbedding = Float32Array;

export interface FaceApiOptions {
  modelsURL?: string;         // default: CDN if not provided
  minConfidence?: number;     // detector confidence (0..1)
  inputSize?: number;         // detector input size (128/160/224/256/320)
}

export default class FaceApiEmbedding {
  private initialized = false;
  private opts: FaceApiOptions;

  constructor(opts: FaceApiOptions = {}) {
    this.opts = {
      modelsURL: opts.modelsURL || "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model",
      minConfidence: opts.minConfidence ?? 0.5,
      inputSize: opts.inputSize ?? 160,
    };
  }

  async init() {
    if (this.initialized) return;

    const { modelsURL } = this.opts;

    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(modelsURL),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelsURL), // use TinyNet (faster)
      faceapi.nets.faceRecognitionNet.loadFromUri(modelsURL),
    ]);

    this.initialized = true;
  }

  /** Return 128-D embedding for the single face in the video, or null if not acceptable. */
  async getEmbedding(video: HTMLVideoElement): Promise<FaceEmbedding | null> {
    if (!this.initialized) throw new Error("Models not loaded yet");

    const { inputSize, minConfidence } = this.opts;

    const detection = await faceapi
      .detectSingleFace(
        video,
        new faceapi.TinyFaceDetectorOptions({
          inputSize,
          scoreThreshold: minConfidence,
        })
      )
      .withFaceLandmarks(true)   // ✅ use tiny landmarks
      .withFaceDescriptor();

    return detection?.descriptor || null;
  }

}
