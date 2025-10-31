import React, { useRef, useEffect, useState } from 'react';
import { Button, Card, Typography, Space, Alert, Steps } from 'antd';
import { CameraOutlined, CameraTwoTone } from '@ant-design/icons';
import { useProctoringDetection } from '../../hooks/useProctoringDetection';
import { useTokenNavigation } from '../../hooks/useTokenNavigation';
import apiService from '../../service/apiService';
import FaceApiEmbedding from '../../service/FaceApiEmbedding';
import { ProctoringDetectionService } from '../../service/ProctoringDetectionService';

const { Title, Text } = Typography;
const { Step } = Steps;

const steps = ['Camera Setup', 'Camera Access', 'Face Positioning', 'Calibration Complete'];

const HeadCalibrationPage: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);


  const [step, setStep] = useState(0);
  const [feedback, setFeedback] = useState('Position your face in the center');
  const [cameraError, setCameraError] = useState('');
  const [videoReady, setVideoReady] = useState(false);
  const [cameraAccess, setCameraAccess] = useState(false);
  const [calibrationImage, setCalibrationImage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Use updated token hook with correct param
  const { token, navigateToStage } = useTokenNavigation({ requiredStage: 2 });
  const { initialize, calibrate, isInitialized } = useProctoringDetection(token);

  // Initialize Web Worker-based detection
  useEffect(() => {
    initialize().catch((error) => {
      console.error('Failed to initialize proctoring:', error);
      setCameraError('Failed to initialize face detection');
    });
  }, [initialize]);

  const initializeCamera = async () => {
    try {
      // Prevent multiple streams if already initialized
      if (streamRef.current) {
        console.log("📷 Camera already initialized, skipping");
        return;
      }

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: 'user' },
        });
      } catch (error: unknown) {
        const err = error as { name?: string; message?: string };
        if (err.name === 'NotAllowedError') {
          setCameraError('Camera permission denied. Please allow camera access and refresh the page.');
        } else if (err.name === 'NotFoundError') {
          setCameraError('No camera found. Please connect a camera and try again.');
        } else if (err.name === 'NotReadableError') {
          setCameraError('Camera is being used by another application.');
        } else {
          setCameraError(`Camera access failed: ${err.message || 'Unknown error'}`);
        }
        setStep(0);
        return;
      }

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;

        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play()
            .then(() => console.log("✅ Calibration camera started"))
            .catch(err => console.error("⚠️ Play failed:", err));
        };
      }

      setCameraAccess(true);
      setStep(2);
      setFeedback("Look straight into the camera");
    } catch (error) {
      console.error("Camera error:", error);
      setCameraError("Camera access denied or not available");
      setStep(0);
    }
  };

  const captureCalibrationImage = async () => {
    if (!videoRef.current || !canvasRef.current) {
      setFeedback('Unable to capture image. Please try again.');
      return;
    }

    if (!isInitialized) {
      setFeedback('Face detection not ready. Please wait a moment and try again.');
      return;
    }

    if (videoRef.current.readyState < 2) {
      setFeedback('Camera still loading. Please wait a moment and try again.');
      return;
    }

    if (!videoRef.current.videoWidth || !videoRef.current.videoHeight) {
      setFeedback('Video dimensions not ready. Please wait a moment and try again.');
      return;
    }

    setIsProcessing(true);
    setFeedback('Processing calibration...');

    // —— 1) Save face embedding baseline ——
    try {
      const face = new FaceApiEmbedding();
      await face.init();
      const embedding = await face.getEmbedding(videoRef.current!);
      if (embedding) {
        sessionStorage.setItem(
          `baselineEmbedding_${token}`,
          JSON.stringify(Array.from(embedding))
        );
      }
    } catch (e) {
      console.warn('Embedding baseline failed (non-fatal):', e);
    }

    try {
      // —— 2) Capture snapshot ——
      const canvas = canvasRef.current!;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No canvas 2D context');

      canvas.width = videoRef.current.videoWidth || 640;
      canvas.height = videoRef.current.videoHeight || 480;
      ctx.drawImage(videoRef.current, 0, 0);
      const imageData = canvas.toDataURL('image/jpeg', 0.8);

      // Upload baseline snapshot
      try {
        const blob = await (await fetch(imageData)).blob();
        await apiService.uploadSnapshot(token!, blob, 'baseline');
      } catch (e) {
        console.warn('Baseline snapshot upload failed (non-fatal):', e);
      }

      // —— 3) Simple calibration without face detection dependency ——
      setFeedback('Calibrating system...');

      // Skip face detection for now and use basic calibration
      // This ensures calibration works while Web Workers are being tested
      // console.log('📸 Using basic calibration mode');

      setFeedback('Detecting your actual face position...');

      let realLandmarks: Array<{x: number, y: number, z: number}>;
      try {
        // ✅ ROOT CAUSE FIX: Get FULL landmark array from detection, not just gaze
        const service = ProctoringDetectionService.getInstance();

        const detectionResult = await new Promise<{landmarks?: Array<{x: number, y: number, z: number}>}>((resolve, reject) => {
          let isResolved = false;
          const timeout = setTimeout(() => {
            if (!isResolved) {
              isResolved = true;
              service.stopDetection(token);
              reject(new Error('Detection timeout - please ensure your face is visible'));
            }
          }, 5000);

          // Create a one-time detection callback
          const oneTimeCallback = (result: unknown) => {
            if (!isResolved) {
              const res = result as { landmarks?: Array<{x: number, y: number, z: number}>, faceCount?: number };

              // ✅ ROOT CAUSE FIX: Check if we have the full landmark array
              if (res && res.landmarks && Array.isArray(res.landmarks) && res.landmarks.length >= 478) {
                isResolved = true;
                clearTimeout(timeout);
                service.stopDetection(token);
                console.log(`✅ Got ${res.landmarks.length} landmarks for calibration`);
                resolve({ landmarks: res.landmarks });
              } else {
                console.log(`⏳ Waiting for valid landmarks... (got ${res?.landmarks?.length || 0})`);
                // Don't reject yet, keep waiting for valid landmarks
              }
            }
          };

          // Start a temporary detection loop
          service.startDetectionLoop(
            videoRef.current!,
            oneTimeCallback,
            (error) => {
              if (!isResolved) {
                isResolved = true;
                clearTimeout(timeout);
                service.stopDetection(token);
                reject(error);
              }
            },
            token
          );
        });

        // ✅ ROOT CAUSE FIX: Use the ACTUAL landmarks from detection
        if (detectionResult.landmarks && detectionResult.landmarks.length >= 478) {
          realLandmarks = detectionResult.landmarks;
          console.log('✅ Using REAL face landmarks for calibration:', {
            landmarkCount: realLandmarks.length,
            samplePoints: {
              noseTip: realLandmarks[1],
              leftEye: realLandmarks[33],
              rightEye: realLandmarks[263]
            }
          });
        } else {
          throw new Error('Insufficient landmarks detected');
        }

      } catch (detectionError) {
        console.error('❌ Real face detection failed:', detectionError);
        setFeedback('Face detection failed. Please ensure your face is clearly visible and try again.');
        throw detectionError; // Don't use fallback - require proper detection
      }

      // —— 4) Perform calibration with real landmarks ——
      setFeedback('Calibrating with your face position...');

      const calibrationResult = calibrate(realLandmarks, imageData);
      console.log('✅ Calibration completed with detection data:', calibrationResult);

      if (!calibrationResult) {
        throw new Error('Calibration failed - please try again');
      }

      // —— 5) Store additional calibration data ——
      sessionStorage.setItem(`calibrationImage_${token}`, imageData);

      setCalibrationImage(imageData);
      setFeedback('Calibration successful! Redirecting to interview...');
      setStep(3);

      setTimeout(() => {
        navigateToStage('interview');
      }, 1200);

    } catch (error: unknown) {
      console.error('Calibration error:', error);
      const err = error as { message?: string };
      setFeedback(err.message || 'Calibration failed. Please ensure your face is clearly visible and try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  useEffect(() => {
    if (videoReady) {
      initializeCamera();
    }
  }, [videoReady]);

  useEffect(() => {
    return () => {
      // ✅ FIX: Stop any running detection loops before unmounting
      if (token) {
        const service = ProctoringDetectionService.getInstance();
        service.stopDetection(token);
        console.log("🛑 HeadCalibration detection stopped for cleanup");
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      console.log("🛑 HeadCalibration camera stopped");
    };
  }, [token]);

  return (
    <div style={{
      minHeight: '100vh',
      backgroundColor: '#f5f5f5',
      padding: '20px',
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
    }}>
      <Card style={{
        maxWidth: '900px',
        width: '100%',
        boxShadow: '0 10px 30px rgba(0,0,0,0.1)',
        borderRadius: '12px',
      }}>
        <Space direction="vertical" size="large" style={{ width: '100%' }}>
          <div style={{ textAlign: 'center' }}>
            <Title level={2} style={{ color: '#1677ff' }}>Head Calibration</Title>
            <Text type="secondary">Please position your face for the proctoring system</Text>
          </div>

          <Steps current={step} size="small">
            {steps.map((title) => (
              <Step key={title} title={title} />
            ))}
          </Steps>

          <div style={{ display: 'flex', gap: '32px', alignItems: 'flex-start' }}>
            <div style={{ flex: 2 }}>
              <Card title="Camera Preview" styles={{
                body: {
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  height: '450px',
                  position: 'relative'
                },
              }}>
                <video
                  ref={(ref) => {
                    videoRef.current = ref;
                    if (ref && !videoReady) setVideoReady(true);
                  }}
                  autoPlay muted playsInline
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    borderRadius: '8px',
                    backgroundColor: '#000',
                  }}
                />
                <canvas ref={canvasRef} style={{ display: 'none' }} />
                {calibrationImage && (
                  <div style={{
                    position: 'absolute',
                    top: '10px',
                    right: '10px',
                    width: '120px',
                    height: '90px',
                    border: '2px solid #52c41a',
                    borderRadius: '8px',
                    overflow: 'hidden',
                  }}>
                    <img src={calibrationImage} alt="Calibration" style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                    }} />
                  </div>
                )}
              </Card>
            </div>

            <div style={{ flex: 1 }}>
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Alert
                  message="Status"
                  description={feedback}
                  type={step === 3 ? 'success' : cameraAccess ? 'info' : 'warning'}
                  showIcon
                />
                {cameraError && (
                  <Alert message="Camera Error" description={cameraError} type="error" showIcon />
                )}
                <Alert
                  message="Calibration Instructions"
                  description={
                    <ul style={{ margin: '8px 0', paddingLeft: '20px' }}>
                      <li>Ensure good lighting on your face</li>
                      <li>Look directly at the camera</li>
                      <li>Keep your head straight and centered</li>
                      <li>Remove glasses if they cause glare</li>
                    </ul>
                  }
                  type="info"
                />

                {!cameraAccess ? (
                  <Button
                    type="primary"
                    icon={<CameraOutlined />}
                    onClick={() => setVideoReady(true)}
                    size="large"
                    style={{ width: '100%' }}
                    disabled={!isInitialized}
                    loading={!isInitialized}
                  >
                    {isInitialized ? 'Initialize Camera' : 'Loading Detection System...'}
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    icon={<CameraTwoTone />}
                    onClick={captureCalibrationImage}
                    size="large"
                    style={{ width: '100%' }}
                    disabled={step === 3 || isProcessing || !isInitialized}
                    loading={isProcessing}
                  >
                    {isProcessing ? 'Processing...' : 'Capture Calibration Image'}
                  </Button>
                )}
              </Space>
            </div>
          </div>
        </Space>
      </Card>
    </div>
  );
};

export default HeadCalibrationPage;