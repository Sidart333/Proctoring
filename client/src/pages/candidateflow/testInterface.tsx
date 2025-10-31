import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Button, Card, Divider, Typography, List, Drawer, notification, Modal, Badge, Image, Alert, Spin
} from 'antd';
import {
  AudioOutlined,
  VideoCameraOutlined,
  WarningOutlined,
  SecurityScanOutlined,
  HistoryOutlined,
  CheckCircleOutlined,
  StopOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import { useProctoringDetection } from '../../hooks/useProctoringDetection';
import { useBrowserProctoring } from '../../hooks/useBrowserProctoring';
import { ProctoringOverlay } from '../../components/ProctoringOverlay';
import ChatboxMicRecorder from './ChatboxMicRecorder';
import { useAntiBacktrack } from '../../hooks/useAntiBacktrack';
import { ProctoringDetectionService } from '../../service/ProctoringDetectionService';
import apiService, { API_BASE_URL } from '../../service/apiService';
import FaceApiEmbedding from '../../service/FaceApiEmbedding';
import { cosineDistance, extractDurationSeconds } from '../../utils/detectionUtils';


const { Title, Text } = Typography;

const MAX_VIOLATIONS = 10;
const MAX_TAB_SWITCHES = 9999;
const IDLE_TIMEOUT = 10 * 60 * 1000; // 10 minutes






// hh:mm:ss (or mm:ss)
const fmtTime = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
};

const TestInterface: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();

  // Refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const testContainerRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const initializingRef = useRef(false);


  // Timer state (admin-controlled)
  const [timeLimitSec, setTimeLimitSec] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  // State
  const [testStarted, setTestStarted] = useState(false);
  const [isActuallyFullscreen, setIsActuallyFullscreen] = useState(false);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [showViolationHistory, setShowViolationHistory] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [isRequestingPermissions, setIsRequestingPermissions] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState({
    camera: 'pending', // 'pending' | 'granted' | 'denied' | 'checking'
    microphone: 'pending'
  });
  const [permissionError, setPermissionError] = useState('');


  // Interview specific state
  const [currentQuestionNumber, setCurrentQuestionNumber] = useState<number>(0);
  const [totalQuestions, setTotalQuestions] = useState<number>(5);
  const [questionsRemaining, setQuestionsRemaining] = useState<number>(5);
  const [currentResponse, setCurrentResponse] = useState<string>('');
  const [isLoadingResponse, setIsLoadingResponse] = useState<boolean>(false);
  const [interviewComplete, setInterviewComplete] = useState<boolean>(false);
  const [isWaitingForAnswer, setIsWaitingForAnswer] = useState<boolean>(false);
  const [pendingAnswer, setPendingAnswer] = useState<string>('');
  const [submittingNext, setSubmittingNext] = useState(false);
  const [submittingFinish, setSubmittingFinish] = useState(false);
  const [identityWarning, setIdentityWarning] = useState<string>('');
  const [distanceMsg, setDistanceMsg] = useState<string>('');
  const [tabSwitchPopup, setTabSwitchPopup] = useState<{ count: number, remaining: number } | null>(null);
  const [isEndingEarly, setIsEndingEarly] = useState(false);
  const [showEndEarlyModal, setShowEndEarlyModal] = useState(false);
  const [proctoringInitialized, setProctoringInitialized] = useState(false);
  const [detectionStartTime, setDetectionStartTime] = useState<number | null>(null);



  const [interviewData, setInterviewData] = useState({
    name: '',
    role: '',
    responses: [] as Array<{ question: string; answer: string }>
  });

  // Proctoring hooks
  const {
    isWarning: isFaceWarning,
    warningMessage: faceWarningMessage,
    detectionResult,
    isInitialized,
    isDetecting,
    initialize,
    startDetection,
    stopDetection,
    setVideoElement,
    setCanvasElement,
  } = useProctoringDetection(token);

  const handleViolation = useCallback((violation) => {
    if (token) {
      apiService.recordViolation(token, {
        type: violation.type,
        details: violation.details
      });
    }
  }, [token]);


  const handleBackAttempt = useCallback(() => {
    if (token) {
      apiService.recordViolation(token, {
        type: 'Navigation Attempt',
        details: 'User tried to navigate back'
      });
    }
  }, [token]);

  useAntiBacktrack({
    enabled: testStarted,
    onBackAttempt: handleBackAttempt,
    maxViolations: 3,
    terminateOnViolation: true
  });



  const handleTestTermination = useCallback((reason: string) => {
    notification.error({
      message: 'Test Terminated',
      description: reason,
      placement: 'topRight',
      duration: 3
    });
    setTimeout(() => navigate('/test-terminated'), 1000);
  }, [navigate]);

  const handleTermination = useCallback(() => {
    handleTestTermination("Multiple violations detected");
  }, [handleTestTermination]);

  // Browser proctoring hook with stable callbacks
  const {
    violations,
    violationCount,
    isFullscreen,
    warningLevel: browserWarningLevel,
    isMonitoring,
    isTerminated,
    startMonitoring,
    stopMonitoring,
    enterFullscreen,
    getViolationMessage,
    clearViolations
  } = useBrowserProctoring({
    config: {
      maxViolations: MAX_VIOLATIONS,
      screenshotOnViolation: true,
      autoTerminateOnMaxViolations: false,
      enableDevToolsPrevention: true,
      enableCopyPastePrevention: true,
      enableRightClickPrevention: true,
      enableFullscreen: true,
      enableResizeDetection: true,
      enableTabSwitchDetection: true,
      enableWindowBlurDetection: true
    },
    onViolation: handleViolation,
    onTermination: handleTermination
  });

  // Combined warning message - defined after useBrowserProctoring to access getViolationMessage
  // ✅ ROOT CAUSE FIX: Only need to check if proctoring is initialized (worker handles the rest)
  const combinedWarningMessage = useMemo(() => {
    if (!proctoringInitialized) return '';

    return [faceWarningMessage, identityWarning, getViolationMessage()]
      .filter(Boolean)
      .join(' | ');
  }, [faceWarningMessage, identityWarning, violations, proctoringInitialized]);

  // Overall warning level - defined after useBrowserProctoring to access browserWarningLevel
  // ✅ ROOT CAUSE FIX: Only need to check if proctoring is initialized (worker handles the rest)
  const overallWarningLevel = useMemo(() => {
    if (!proctoringInitialized) return 'none';

    if (identityWarning) return 'high';
    if (browserWarningLevel === 'high' || (isFaceWarning && detectionResult?.warningLevel === 'warning')) return 'high';
    if (browserWarningLevel === 'medium' || (isFaceWarning && detectionResult?.warningLevel === 'caution')) return 'medium';
    if (browserWarningLevel === 'low' || isFaceWarning) return 'low';
    return 'none';
  }, [identityWarning, browserWarningLevel, isFaceWarning, detectionResult?.warningLevel, proctoringInitialized]);

  // Fetch test config; return the config so we can read duration
  const fetchTestConfig = async () => {
    if (!token) return null;
    try {
      const config = await apiService.getTestConfig(token);
      setInterviewData(prev => ({
        ...prev,
        name: config.candidate_name,
        role: config.role_subject
      }));
      setTotalQuestions(config.num_questions || 5);
      setQuestionsRemaining(config.num_questions || 5);

      const limit = extractDurationSeconds(config);
      if (typeof limit === 'number' && limit > 0) {
        setTimeLimitSec(limit);
      }
      return config;
    } catch (err) {
      console.error('Failed to fetch test config:', err);
      return null;
    }
  };

  const startInterview = async () => {
    if (!token) return;
    setIsLoadingResponse(true);
    try {
      const response = await apiService.startInterview(token);
      setCurrentResponse(response.response_text);
      setCurrentQuestionNumber(1);
      setQuestionsRemaining(response.questions_remaining || (totalQuestions - 1));
      setIsWaitingForAnswer(true);

      if (response.audio_url) {
        const audioUrl = response.audio_url.startsWith('http')
          ? response.audio_url
          : `${API_BASE_URL}${response.audio_url}`;
        const audio = new Audio(audioUrl);
        audio.onerror = (e) => console.error('Audio playback error:', e);
        audio.play().catch(console.warn);
      }
    } catch (err) {
      console.error('Interview start error:', err);
      notification.error({
        message: 'Interview Error',
        description: 'Failed to start interview'
      });
    } finally {
      setIsLoadingResponse(false);
    }
  };

  const submitAnswerToAI = async (text: string) => {
    if (!token || !text.trim()) return;

    // Store the Q&A pair
    setInterviewData(prev => ({
      ...prev,
      responses: [
        ...prev.responses,
        { question: currentResponse, answer: text }
      ]
    }));

    setIsLoadingResponse(true);
    setIsWaitingForAnswer(false);

    try {
      const submitResponse = await apiService.submitTextAnswer(token, text);

      if (submitResponse.is_complete) {
        setInterviewComplete(true);
        setCurrentResponse(submitResponse.response_text);
        setPendingAnswer('');
        stopMonitoring();
        stopDetection();

        Modal.success({
          title: 'Interview Complete',
          content: (
            <div>
              <p>Thank you for completing the interview. Your response has been recorded.</p>
            </div>
          ),
          onOk: () => navigate('/test-complete')
        });
        return;
      }

      // Next question
      setCurrentResponse(submitResponse.response_text);
      setCurrentQuestionNumber(submitResponse.question_number);
      setQuestionsRemaining(submitResponse.questions_remaining || 0);
      setIsWaitingForAnswer(true);
      setPendingAnswer('');

      if (submitResponse.audio_url) {
        const audioUrl = submitResponse.audio_url.startsWith('http')
          ? submitResponse.audio_url
          : `${API_BASE_URL}${submitResponse.audio_url}`;
        const audio = new Audio(audioUrl);
        audio.play().catch(console.warn);
      }

    } catch (err: any) {
      console.error('Submit answer error:', err);
      if (err.message?.includes('complete')) {
        setInterviewComplete(true);
        Modal.info({
          title: 'Interview Already Complete',
          content: 'You have already answered all questions.',
          onOk: () => navigate('/test-complete')
        });
      } else {
        notification.error({
          message: 'Submission Error',
          description: 'Failed to submit answer. Please try again.'
        });
        setIsWaitingForAnswer(true);
      }
    } finally {
      setIsLoadingResponse(false);
    }
  };

  // ====== COMPLETE NEW handleStartTest FUNCTION ======
  // Replace your entire existing handleStartTest with this:

  const handleStartTest = async () => {
    if (!token) return;

    console.log("🟢 handleStartTest clicked - requesting permissions first");

    setIsRequestingPermissions(true);
    setPermissionError('');
    setPermissionStatus({ camera: 'checking', microphone: 'checking' });

    try {
      // 🎯 STEP 1: Request camera and microphone permissions FIRST
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user'
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      // Success! Update permission status
      setPermissionStatus({ camera: 'granted', microphone: 'granted' });

      // Stop the stream for now - we'll recreate it later in initializeCamera
      stream.getTracks().forEach(track => track.stop());

      // Store permission success
      sessionStorage.setItem('mediaPermissionsGranted', 'true');

      // Small delay to show success status
      await new Promise(resolve => setTimeout(resolve, 1000));

      console.log("✅ Permissions granted, proceeding with original test start logic");

      // 🎯 STEP 2: NOW DO ALL YOUR ORIGINAL handleStartTest LOGIC

      // Clear old violation data
      clearViolations();
      console.log("🗑️ Cleared old violation data");

      // Try to enter fullscreen (must be user gesture)
      try {
        await enterFullscreen();
        console.log("✅ enterFullscreen from hook succeeded");
      } catch (err) {
        console.warn("⚠️ enterFullscreen from hook failed", err);
        try {
          await document.documentElement.requestFullscreen();
          console.log("✅ documentElement.requestFullscreen succeeded");
        } catch (err2) {
          console.warn("⚠️ Fallback fullscreen failed:", err2);
          notification.warning({
            message: "Fullscreen Required",
            description: "Please allow fullscreen to continue the proctored test.",
          });
        }
      }
      // ✅ ROOT CAUSE FIX: Start browser monitoring immediately - initialization mode handles grace period
      console.log("🚀 Starting browser monitoring with initialization mode");
      await startMonitoring();
      console.log("✅ Browser monitoring started (in initialization mode for 5 seconds)");

      // Fetch config ↑ determine duration
      const cfg = await fetchTestConfig();
      const limit = extractDurationSeconds(cfg);
      if (typeof limit !== "number" || limit <= 0) {
        notification.error({
          message: "Missing Timer",
          description: "No valid duration found for this test. Contact the administrator.",
        });
        return;
      }

      // Start countdown and persist for refresh recovery
      setTimeLimitSec(limit);
      setSecondsLeft(limit);
      sessionStorage.setItem(`examStart_${token}`, String(Date.now()));
      sessionStorage.setItem(`examDurationSec_${token}`, String(limit));

      setTestStarted(true);

      // ✅ ROOT CAUSE FIX: No artificial delay needed - calibration verification handles this
      await startInterview();

    } catch (err: any) {
      // 🎯 STEP 3: Handle permission errors
      console.error('Permission request failed:', err);

      let errorMessage = 'Failed to access camera and microphone. ';

      if (err.name === 'NotAllowedError') {
        errorMessage += 'Please click "Allow" when your browser asks for camera and microphone access.';
        setPermissionStatus({ camera: 'denied', microphone: 'denied' });
      } else if (err.name === 'NotFoundError') {
        errorMessage += 'No camera or microphone found. Please ensure your devices are connected.';
        setPermissionStatus({ camera: 'denied', microphone: 'denied' });
      } else if (err.name === 'NotReadableError') {
        errorMessage += 'Camera or microphone is being used by another application.';
        setPermissionStatus({ camera: 'denied', microphone: 'denied' });
      } else {
        errorMessage += err.message || 'Unknown error occurred.';
        setPermissionStatus({ camera: 'denied', microphone: 'denied' });
      }

      setPermissionError(errorMessage);
    } finally {
      setIsRequestingPermissions(false);
    }
  };


  const handleReplay = () => {
    if (!currentResponse) return;
    const utterance = new SpeechSynthesisUtterance(currentResponse);
    utterance.rate = 0.9;
    utterance.pitch = 1;
    speechSynthesis.speak(utterance);
  };

  const handleEndTestEarly = async () => {
    if (!token || isEndingEarly) return;

    setIsEndingEarly(true);
    setShowEndEarlyModal(false);

    try {
      // Stop all monitoring and detection
      stopMonitoring();
      stopDetection();

      // Clear session
      sessionStorage.removeItem('mediaPermissionsGranted');

      // Call backend to finalize early
      const result = await apiService.finalizeInterviewEarly(token, 'Candidate ended test early');

      // Mark interview as complete
      setInterviewComplete(true);

      // Show success notification and navigate
      notification.success({
        message: 'Test Submitted Successfully',
        description: `Questions answered: ${result.answered_questions || currentQuestionNumber} / ${result.total_questions || totalQuestions}`,
        duration: 2,
      });

      // Navigate to completion page after brief delay
      setTimeout(() => {
        navigate('/test-complete');
      }, 1000);
    } catch (error) {
      console.error('Failed to end test early:', error);
      notification.error({
        message: 'Submission Failed',
        description: 'Failed to submit test early. Please try again.',
      });
      setIsEndingEarly(false);
    }
  };

  const initializeCamera = async () => {
    if (initializingRef.current) return;   // 🚫 prevent overlap
    initializingRef.current = true;
    try {
      if (videoRef.current?.srcObject) return; // already set

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
          facingMode: 'user'
        },
        audio: false
      });

      if (!videoRef.current) return;

      // stop any old stream (safety)
      const old = videoRef.current.srcObject as MediaStream | null;
      old?.getTracks().forEach(t => t.stop());

      videoRef.current.srcObject = stream;

      videoRef.current.onloadedmetadata = async () => {
        try {
          await videoRef.current!.play();
          setCameraReady(true);
        } catch (err) {
          if ((err as any)?.name !== 'AbortError') console.error('Error playing video:', err);
        }
      };
    } catch (err) {
      console.error('Camera error:', err);
      notification.error({
        message: 'Camera Error',
        description: 'Unable to access camera. Please check permissions.',
      });
    } finally {
      initializingRef.current = false;
    }
  };




  const isLastQuestion =
    (typeof questionsRemaining === 'number' && questionsRemaining <= 0) ||
    (typeof totalQuestions === 'number' && currentQuestionNumber >= totalQuestions);


  // ---------- Effects ----------

  // Initialize FaceLandmarker and proctoring
  useEffect(() => {
    if (token) {
      initialize().catch(console.error);

      // Clear any old violation data from previous sessions
      const testAlreadyStarted = sessionStorage.getItem(`examStart_${token}`);
      if (!testAlreadyStarted) {
        // This is a fresh test session, clear any old data
        console.log("🧹 Clearing old session data for fresh test");
        clearViolations();
      }
    }
  }, [token]);

  // Fullscreen flag
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsActuallyFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    setIsActuallyFullscreen(!!document.fullscreenElement);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Start detection when ready - ONLY if calibration exists
  useEffect(() => {
    if (cameraReady && isInitialized && videoRef.current && canvasRef.current && !isDetecting && testStarted && token) {
      // ✅ ROOT CAUSE FIX: Verify calibration data exists before starting detection
      const calibrationImageKey = `calibrationImage_${token}`;
      const baselineEmbeddingKey = `baselineEmbedding_${token}`;

      const hasCalibrationImage = sessionStorage.getItem(calibrationImageKey);
      const hasBaselineEmbedding = sessionStorage.getItem(baselineEmbeddingKey);

      if (!hasCalibrationImage || !hasBaselineEmbedding) {
        console.warn("⚠️ Calibration data missing - detection will not start until calibration is complete");
        console.warn(`Has calibration image: ${!!hasCalibrationImage}, Has baseline: ${!!hasBaselineEmbedding}`);
        return;
      }

      console.log("✅ Calibration data verified - proceeding with detection setup");

      setVideoElement(videoRef.current);
      setCanvasElement(canvasRef.current);

      // Start detection immediately - no artificial delay needed with root cause fixes
      console.log("✅ Starting face detection with verified calibration");
      startDetection(videoRef.current);
      setDetectionStartTime(Date.now());
      setProctoringInitialized(true);

      return () => {
        if (isDetecting && token) stopDetection();
      };
    }
  }, [cameraReady, isInitialized, isDetecting, startDetection, stopDetection, testStarted, token]);

  // Wire elements to service
  useEffect(() => {
    if (cameraReady && videoRef.current && canvasRef.current) {
      const service = ProctoringDetectionService.getInstance();
      service.setVideoElement(videoRef.current);
      service.setCanvasElement(canvasRef.current);
    }
  }, [cameraReady]);

  // Idle timeout
  useEffect(() => {
    if (!testStarted) return;
    const resetIdleTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        handleTestTermination('Idle timeout');
      }, IDLE_TIMEOUT);
    };
    ['mousemove', 'keydown', 'scroll', 'touchstart', 'click'].forEach(event =>
      window.addEventListener(event, resetIdleTimer)
    );
    resetIdleTimer();
    return () => {
      ['mousemove', 'keydown', 'scroll', 'touchstart', 'click'].forEach(event =>
        window.removeEventListener(event, resetIdleTimer)
      );
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [testStarted, handleTestTermination]);

  // Refresh recovery: if user reloads after starting, restore remaining time
  useEffect(() => {
    if (!token) return;
    const savedStart = Number(sessionStorage.getItem(`examStart_${token}`));
    const savedDuration = Number(sessionStorage.getItem(`examDurationSec_${token}`));
    if (savedStart && savedDuration) {
      const elapsed = Math.floor((Date.now() - savedStart) / 1000);
      const remaining = Math.max(0, savedDuration - elapsed);
      setTimeLimitSec(savedDuration);
      setSecondsLeft(remaining);
      if (remaining > 0) setTestStarted(true);
    }
  }, [token]);

  // Countdown effect
  // useEffect(() => {
  //   if (!testStarted) return;
  //   if (secondsLeft == null) return;

  //   if (secondsLeft <= 0) {
  //     // Time up -> terminate
  //     stopMonitoring();
  //     stopDetection();
  //     handleTestTermination('Time is up');
  //     console.log("⏱ secondsLeft:", secondsLeft);

  //     // Clean persisted keys
  //     if (token) {
  //       sessionStorage.removeItem(`examStart_${token}`);
  //       sessionStorage.removeItem(`examDurationSec_${token}`);
  //     }
  //     return;
  //   }

  //   const t = setTimeout(() => setSecondsLeft((s) => (s == null ? s : s - 1)), 1000);
  //   return () => clearTimeout(t);
  // }, [secondsLeft, testStarted, stopMonitoring, stopDetection, handleTestTermination, token]);

  //====================================================================================================

  // new countdown effect with backend termination 

  useEffect(() => {
    if (!testStarted) return;
    if (secondsLeft == null) return;

    console.log("⏱ Timer tick:", secondsLeft);

    if (secondsLeft <= 0) {
      console.log("🚨 Timer expired, stopping services…");
      stopMonitoring();
      stopDetection();

      if (token) {
        console.log("📡 Calling backend terminate");
        apiService.terminateTest(token, "Time is up")
          .then(() => console.log("✅ Backend terminated"))
          .catch(err => console.error("❌ Failed to terminate backend:", err));
      }

      console.log("➡️ Calling handleTestTermination");
      handleTestTermination("Time is up");
      return;
    }

    const t = setTimeout(() => setSecondsLeft((s) => (s == null ? s : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [testStarted, stopMonitoring, stopDetection, handleTestTermination, token]);



  // When interview is complete, stop showing countdown (optional)
  useEffect(() => {
    if (interviewComplete) {
      setSecondsLeft(null);
      if (token) {
        sessionStorage.removeItem(`examStart_${token}`);
        sessionStorage.removeItem(`examDurationSec_${token}`);
      }
    };
  }, [interviewComplete, token]);

  // Identity quick-check (embedding drift) - only start after initialization delay
  useEffect(() => {
    if (!testStarted || !token || !videoRef.current || !proctoringInitialized) return;

    // Load baseline embedding
    const raw = sessionStorage.getItem(`baselineEmbedding_${token}`);
    if (!raw) {
      console.warn("No baseline embedding found, skipping impersonation check");
      return;
    }
    const baseline = new Float32Array(JSON.parse(raw));

    const face = new FaceApiEmbedding();
    let intervalId: number | null = null;
    const distances: number[] = [];

    (async () => {
      await face.init(); // load models once
    })();

    const checkImpersonation = async () => {
      const emb = await face.getEmbedding(videoRef.current!);

      if (!emb) {
        console.log("[Impersonation] No face detected");
        return;
      }

      const d = cosineDistance(baseline, emb);
      console.log(`[Impersonation] Cosine distance = ${d.toFixed(3)}`);

      distances.push(d);
      if (distances.length > 5) distances.shift(); // keep sliding window of last 5

      const bad = distances.filter(v => v > 0.12).length;
      const gray = distances.filter(v => v >= 0.07 && v <= 0.12).length;

      if (bad >= 3) {
        console.log("[Impersonation] 🚨 IMPERSONATION suspected");
        setIdentityWarning("🚨 Impersonation suspected — face does not match calibration");
        apiService.recordViolation(token!, {
          type: "IMPERSONATION",
          details: `Cosine distance=${d.toFixed(3)} window=[${distances.map(x => x.toFixed(3)).join(", ")}]`
        });
      } else if (gray >= 3) {
        console.log("[Impersonation] ⚠ borderline");
        setIdentityWarning("⚠ Identity unclear — please face the camera properly");
      } else {
        setIdentityWarning("");
      }

    };

    intervalId = window.setInterval(checkImpersonation, 4000);
    console.log("[Impersonation] Started interval check every 4000ms");

    return () => {
      if (intervalId) {
        clearInterval(intervalId);
        console.log("[Impersonation] Interval cleared")
      }
    };
  }, [testStarted, token, videoRef]);

  useEffect(() => {
    if (!detectionResult) return;
    if (detectionResult.distanceWarning) {
      setDistanceMsg("Move a little closer - your face is too far");
    } else {
      setDistanceMsg("");
    }
  }, [detectionResult?.distanceWarning])

  // ✅ FIX: Removed redundant worker initialization
  // Worker is initialized by useProctoringDetection hook's initialize() method
  // Having this here caused double initialization logs

  // Tab switch monitoring
  // useEffect(() => {
  //   if (!testStarted || !token) return;

  // //   const handleVisibilityChange = () => {
  // //     if (document.visibilityState === "visible") {
  // //       setTabSwitchCount((prev) => {
  // //         const newCount = prev + 1;

  // //         apiService.recordViolation(token, {
  // //           type: "TAB_SWITCH",
  // //           details: `User switched tab ${newCount} times`
  // //         });

  // //         if (newCount >= MAX_TAB_SWITCHES) {
  // //           stopMonitoring();
  // //           stopDetection();
  // //           handleTestTermination("Exceeded tab switch limit");
  // //         } else {
  // //           // ✅ Show popup inside app
  // //           setTabSwitchPopup({ count: newCount, remaining: MAX_TAB_SWITCHES - newCount });
  // //           setTimeout(() => setTabSwitchPopup(null), 3000); // auto-hide after 3s
  // //         }

  // //         return newCount;
  // //       });
  // //     }
  // //   };

  // //   document.addEventListener("visibilitychange", handleVisibilityChange);
  // //   return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  // // }, [testStarted, token, stopMonitoring, stopDetection, handleTestTermination]);

  useEffect(() => {
    if (!testStarted) return;
    if (!videoRef.current) return;

    initializeCamera();

    return () => {
      if (videoRef.current?.srcObject) {
        const s = videoRef.current.srcObject as MediaStream;
        s.getTracks().forEach(t => t.stop());
        videoRef.current.srcObject = null;
      }
    };
  }, [testStarted]);

  useEffect(() => {
    return () => {
      stopMonitoring();
      stopDetection(); // This now cleans up worker properly
    };
  }, [stopMonitoring, stopDetection]);




  // ------------- SCREENS -------------

  if (isTerminated) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Card>
          <Title level={3} style={{ color: '#ff4d4f' }}>Test Terminated</Title>
          <Text>Your test has been terminated due to violations.</Text>
        </Card>
      </div>
    );
  }

  if (!testStarted) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <div style={{
          height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 24px', borderBottom: '1px solid #f0f0f0', position: 'sticky', top: 0, background: '#fff', zIndex: 5
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Image src="/logo.png" alt="Company Logo" style={{ height: 36 }} />
            <Title level={5} style={{ margin: 0 }}>Proctored Test</Title>
          </div>
          <div style={{ minWidth: 90, textAlign: 'right', opacity: 0.5 }}>
            00:00
          </div>
        </div>

        {/* Start card */}
        <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <Card style={{ width: 500, textAlign: 'center' }}>
            <SecurityScanOutlined style={{ fontSize: 48, color: '#1890ff', marginBottom: 20 }} />
            <Title level={3}>Proctored Test Environment</Title>
            <List
              size="small"
              dataSource={[
                'Enter fullscreen mode',
                'Keep your face visible',
                'Stay on this tab',
                'Avoid shortcuts',
                `Answer all ${totalQuestions} questions`,
                'Idle >10 mins ends test'
              ]}
              renderItem={(item) => <List.Item><Text>• {item}</Text></List.Item>}
            />
            <Button type="primary" icon={<SecurityScanOutlined />} onClick={handleStartTest}>
              Start Proctored Test
            </Button>
          </Card>
        </div>
      </div>
    );
  }

  // Running test screen
  return (
    <div ref={testContainerRef} style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {tabSwitchPopup && (
        <div style={{
          position: "fixed",
          top: 100,
          left: "50%",
          transform: "translateX(-50%)",
          background: "#fff1f0",
          border: "1px solid #ff4d4f",
          padding: "16px 24px",
          borderRadius: 8,
          zIndex: 9999,
          boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
          textAlign: "center",
          fontSize: 16,
          fontWeight: "bold",
          color: "#ff4d4f"
        }}>
          🚨 You switched tabs {tabSwitchPopup.count} times.
          Remaining allowed: {tabSwitchPopup.remaining}
        </div>
      )}

      <ProctoringOverlay
        warningLevel={overallWarningLevel}
        violationCount={violationCount}
        maxViolations={MAX_VIOLATIONS}
        warningMessage={combinedWarningMessage}
        isFullscreen={isFullscreen}
        onEnterFullscreen={enterFullscreen}
        onTerminate={() => handleTestTermination('Manual termination')}
        showFullscreenPrompt={testStarted && !interviewComplete}
      />

      {/* Header (logo left, live timer right) */}
      <div style={{
        height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 24px', borderBottom: '1px solid #f0f0f0', position: 'sticky', top: 0, background: '#fff', zIndex: 5
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img src="/logo.png" alt="Company Logo" style={{ height: 36 }} />
          <Title level={5} style={{ margin: 0 }}>{interviewData.role || 'Proctored Test'}</Title>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Button
            size="small"
            type="default"
            icon={<StopOutlined />}
            onClick={() => setShowEndEarlyModal(true)}
            disabled={interviewComplete || isEndingEarly}
            danger
          >
            End Test Early
          </Button>
          <Button
            size="small"
            type="default"
            icon={<HistoryOutlined />}
            onClick={() => setShowViolationHistory(true)}
            danger={violations.length > 0}
          >
            {violations.length}
          </Button>
          <Badge color={(secondsLeft ?? 0) <= 60 ? ('red' as any) : ('blue' as any)} />
          <Text strong style={{ fontFamily: 'monospace', fontSize: 18 }}>
            {secondsLeft != null ? fmtTime(secondsLeft) : (timeLimitSec != null ? fmtTime(timeLimitSec) : '∞')}
          </Text>
        </div>
      </div>

      {/* Main column */}
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: 24,
        gap: 24
      }}>
        {/* Camera */}
        <Card title={<span><VideoCameraOutlined /> Camera Feed</span>} size="small">
          <div style={{ position: "relative", width: "100%", maxWidth: 300 }}>
            <video
              ref={videoRef}
              autoPlay muted playsInline
              style={{
                width: '100%',
                maxWidth: '300px',
                borderRadius: 8,
                backgroundColor: '#000',
                transform: 'scaleX(-1)'
              }}
            />
            <canvas ref={canvasRef} style={{ display: 'none' }} />
          </div>

          {identityWarning && (
            <div style={{ color: "red", fontWeight: "bold", marginTop: "12px", textAlign: "center" }}>
              {identityWarning}
            </div>
          )}
          {distanceMsg && (
            <Alert type="warning" showIcon message={distanceMsg} style={{ marginTop: 8 }} />
          )}
        </Card>


        {/* Q/A */}
        <Card style={{ width: 'min(95vw, 860px)' }}>
          {!interviewComplete && (
            <>
              <div style={{
                backgroundColor: '#f5f5f5',
                padding: 20,
                borderRadius: 8,
                minHeight: 100,
                marginBottom: 20,
                textAlign: 'center'
              }}>
                <Text>{currentResponse || 'Loading question...'}</Text>
              </div>
              <Divider />
            </>
          )}

          {isLoadingResponse ? (
            <div style={{ textAlign: 'center', padding: 40 }}>
              <Spin size="large" tip="Processing your answer and generating next question..." />
            </div>
          ) : (
            <>
              {!interviewComplete && isWaitingForAnswer && (
                <ChatboxMicRecorder
                  onTranscriptionReady={(text) => setPendingAnswer(text)}
                  onSave={(text) => setPendingAnswer(text)}
                />
              )}
              {/* <Button
                danger
                type="default"
                style={{ marginTop: 12 }}
                onClick={async () => {
                  if (!token) return;
                  try {
                    await apiService.post(`/api/test/${token}/finalize-early`, { reason: "Candidate clicked Finish" });
                    setInterviewComplete(true);
                    navigate('/test-complete');
                  } catch (err) {
                    console.error("Finalize early error:", err);
                  }
                }}
              >
                Finish Interview
              </Button> */}

              {pendingAnswer && !interviewComplete && (
                !isLastQuestion ? (
                  <Button
                    type="primary"
                    style={{ marginTop: 12, marginRight: 8 }}
                    onClick={async () => {
                      if (submittingNext || !pendingAnswer.trim()) return;
                      setSubmittingNext(true);
                      try {
                        await submitAnswerToAI(pendingAnswer);
                      } finally {
                        setSubmittingNext(false);
                      }
                    }}
                    loading={submittingNext}
                    disabled={submittingNext || !pendingAnswer.trim()}
                  >
                    Next question
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    style={{ marginTop: 12 }}
                    onClick={async () => {
                      if (submittingFinish || !pendingAnswer.trim()) return;
                      setSubmittingFinish(true);
                      try {
                        await submitAnswerToAI(pendingAnswer);
                      } finally {
                        setSubmittingFinish(false);
                      }
                    }}
                    loading={submittingFinish}
                    disabled={submittingFinish || !pendingAnswer.trim()}
                  >
                    Finish interview
                  </Button>
                )
              )}

              {!interviewComplete && currentResponse && (
                <Button
                  type="default"
                  icon={<AudioOutlined />}
                  onClick={handleReplay}
                  style={{ marginTop: 12 }}
                >
                  Replay Question
                </Button>
              )}

              {interviewComplete && (
                <div style={{ textAlign: 'center', padding: 40 }}>
                  <CheckCircleOutlined style={{ fontSize: 48, color: '#52c41a', marginBottom: 20 }} />
                  <Title level={3}>Interview Complete!</Title>
                  <div style={{
                    backgroundColor: '#f6ffed',
                    padding: 20,
                    borderRadius: 8,
                    marginBottom: 20,
                    textAlign: 'left'
                  }}>
                    <Text>{currentResponse}</Text>
                  </div>
                  <Button
                    type="primary"
                    size="large"
                    icon={<CheckCircleOutlined />}
                    onClick={() => navigate('/test-complete')}
                  >
                    Finish Interview
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      {/* Violations Drawer */}
      <Drawer
        title="Violation History"
        placement="right"
        onClose={() => setShowViolationHistory(false)}
        open={showViolationHistory}
        width={400}
      >
        <List
          dataSource={violations}
          renderItem={(violation) => (
            <List.Item>
              <List.Item.Meta
                avatar={<WarningOutlined style={{ color: '#ff4d4f' }} />}
                title={violation.type.replace(/_/g, ' ')}
                description={
                  <>
                    <Text type="secondary">{violation.details}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {new Date(violation.timestamp).toLocaleTimeString()}
                    </Text>
                  </>
                }
              />
            </List.Item>
          )}
        />
      </Drawer>

      {/* End Test Early Confirmation Modal */}
      <Modal
        title={
          <span>
            <ExclamationCircleOutlined style={{ color: '#ff4d4f', marginRight: 8 }} />
            End Test Early
          </span>
        }
        open={showEndEarlyModal}
        onCancel={() => setShowEndEarlyModal(false)}
        onOk={handleEndTestEarly}
        okText="Yes, End Test"
        cancelText="Cancel"
        okButtonProps={{ danger: true, loading: isEndingEarly }}
        cancelButtonProps={{ disabled: isEndingEarly }}
      >
        <Alert
          type="warning"
          message="Warning: This action cannot be undone"
          description="Once you end the test early, you will not be able to resume it."
          showIcon
          style={{ marginBottom: 16 }}
        />
        <div style={{ marginBottom: 16 }}>
          <Text strong>Current Progress:</Text>
          <div style={{ marginTop: 8 }}>
            <Text>Questions Answered: {currentQuestionNumber} / {totalQuestions}</Text>
          </div>
          <div>
            <Text>Time Remaining: {secondsLeft != null ? fmtTime(secondsLeft) : 'N/A'}</Text>
          </div>
        </div>
        <Text>Are you sure you want to end the test early and submit your current answers?</Text>
      </Modal>
    </div>
  );
};

export default TestInterface;
