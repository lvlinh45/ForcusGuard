import { useEffect, useRef } from 'react';
import { AI_THRESHOLDS } from '@/lib/aiProctoring';
import { createVisionTracker } from '@/lib/visionAnalytics';

/**
 * Background Edge AI Monitor:
 * - Captures webcam at 640x480 (per independent review recommendation for low-end PCs)
 * - Runs MediaPipe FaceMesh (maxNumFaces: 4) with Dual Glass Filter, Center-Locking, Head Pose, EAR & MAR
 * - Sends 2-second Heartbeat signals to backend to prevent JS freeze / DevTools tampering
 * - Monitors visibilitychange & window blur for tab-switch detection
 */
export function ProctoringMonitor({ socket, active, student, onViolationTriggered, onTelemetry }) {
  const videoRef = useRef(null);
  const snapshotCanvasRef = useRef(null);
  const frameCountRef = useRef(0);
  const cameraActiveRef = useRef(false);
  const aiActiveRef = useRef(false);

  const stateRef = useRef({
    streaks: { unfocused: 0, absent: 0, multi: 0, biometric: 0 },
    streakStart: { unfocused: 0, absent: 0, multi: 0, biometric: 0 },
    misses: { unfocused: 0, absent: 0, multi: 0, biometric: 0 },
    violating: { unfocused: false, absent: false, multi: false, biometric: false },
    lastViolationByType: {},
  });

  const captureSnapshot = () => {
    try {
      const video = videoRef.current;
      if (!video || !video.srcObject || video.readyState < 2) return '';
      if (!snapshotCanvasRef.current) {
        snapshotCanvasRef.current = document.createElement('canvas');
        snapshotCanvasRef.current.width = 320;
        snapshotCanvasRef.current.height = 240;
      }
      const canvas = snapshotCanvasRef.current;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  };

  const emitViolation = (type, details, metrics = {}, bypassDebounce = false) => {
    if (!socket || !active || !student) return;
    const now = Date.now();
    const lastSameType = stateRef.current.lastViolationByType[type] || 0;
    if (!bypassDebounce && now - lastSameType < AI_THRESHOLDS.DEBOUNCE_DELAY_MS) {
      return;
    }
    stateRef.current.lastViolationByType[type] = now;

    const snapshot = captureSnapshot();
    socket.emit('send_violation', {
      violation_type: type,
      details,
      snapshot,
      metrics,
    });

    if (onViolationTriggered) {
      onViolationTriggered({ type, details });
    }
  };

  // Tab switch / window blur detection (with grace period so camera permission dialog doesn't false-trigger)
  useEffect(() => {
    if (!active || !student) return undefined;

    const mountedAt = Date.now();
    let blurTimer = null;

    const handleVisibility = () => {
      if (document.hidden) {
        emitViolation(
          'CHỐNG GIAN LẬN TAB',
          'Thí sinh đã chuyển tab hoặc thu nhỏ trình duyệt khỏi bài thi!',
          {},
          true
        );
      }
    };

    const handleBlur = () => {
      if (Date.now() - mountedAt < 4000) return;
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (!document.hasFocus() && !document.hidden) {
          emitViolation(
            'CHỐNG GIAN LẬN TAB',
            'Cửa sổ bài thi bị mất tiêu điểm (chuyển sang ứng dụng khác).',
            {},
            false
          );
        }
      }, 900);
    };

    const handleFocus = () => {
      clearTimeout(blurTimer);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    return () => {
      clearTimeout(blurTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [active, student, socket]);

  // 2-second Heartbeat emitter to defend against DevTools JS freeze / camera stop
  useEffect(() => {
    if (!active || !socket || !student) return undefined;

    const sendHeartbeat = () => {
      socket.emit('student_heartbeat', {
        camera_active: cameraActiveRef.current,
        ai_active: aiActiveRef.current,
        frame_count: frameCountRef.current,
      });
    };

    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 2000);
    return () => clearInterval(timer);
  }, [active, socket, student]);

  // AI #2: MediaPipe Object Detector (EfficientDet-Lite0) — phát hiện điện thoại/tài liệu trong khung hình
  useEffect(() => {
    if (!active || !student || !AI_THRESHOLDS.OBJECT_DETECTION_ENABLED) return undefined;

    let stopped = false;
    let detector = null;
    let rafId = null;
    let lastScan = 0;
    let lastAlertAt = 0;
    const BANNED = new Set(['cell phone', 'book']);

    const start = async () => {
      try {
        // import liên kết tĩnh từ CDN: không đóng gói wasm/model vào bundle Vite
        const vision = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
        const fileset = await vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
        );
        const options = (delegate) => ({
          baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
            delegate
          },
          runningMode: 'VIDEO',
          maxResults: 5,
          scoreThreshold: AI_THRESHOLDS.OBJECT_SCORE_THRESHOLD
        });
        try {
          detector = await vision.ObjectDetector.createFromOptions(fileset, options('GPU'));
        } catch {
          detector = await vision.ObjectDetector.createFromOptions(fileset, options('CPU'));
        }
      } catch (err) {
        console.warn('Không tải được MediaPipe Object Detector:', err);
        return;
      }

      if (stopped) {
        detector?.close?.();
        return;
      }

      const scan = () => {
        if (stopped) return;
        rafId = requestAnimationFrame(scan);
        const video = videoRef.current;
        const now = performance.now();
        if (!detector || !video || video.readyState < 2) return;
        if (now - lastScan < AI_THRESHOLDS.OBJECT_SCAN_INTERVAL_MS) return;
        lastScan = now;

        try {
          const result = detector.detectForVideo(video, now);
          const found = new Set();
          for (const detection of result.detections || []) {
            for (const category of detection.categories || []) {
              if (BANNED.has(category.categoryName) && category.score >= AI_THRESHOLDS.OBJECT_SCORE_THRESHOLD) {
                found.add(category.categoryName);
              }
            }
          }
          if (found.size === 0 || Date.now() - lastAlertAt < AI_THRESHOLDS.OBJECT_ALERT_COOLDOWN_MS) return;

          lastAlertAt = Date.now();
          emitViolation(
            'PHÁT HIỆN ĐIỆN THOẠI / TÀI LIỆU',
            `AI nhận diện ${[...found].join(', ')} trong khung hình thí sinh.`,
            { object_labels: [...found] }
          );
        } catch {
          // Bỏ qua lỗi suy luận của 1 lần quét
        }
      };

      rafId = requestAnimationFrame(scan);
    };

    start();

    return () => {
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      try { detector?.close?.(); } catch { /* ignore */ }
    };
  }, [active, student, socket]);

  // MediaPipe FaceMesh + 640x480 webcam loop
  useEffect(() => {
    if (!active || !student) return undefined;

    let stopped = false;
    let cameraInstance = null;
    let streamRef = null;
    let faceMeshInstance = null;
    let inferenceBusy = false;
    const tracker = createVisionTracker();
    tracker.reset(Date.now()); // hiệu chuẩn tư thế đầu ngay khi vào phòng (5s đầu)


    const startProctoring = async () => {
      if (!window.FaceMesh || !window.Camera || !navigator.mediaDevices?.getUserMedia) {
        console.warn('MediaPipe hoặc WebRTC camera không khả dụng trên trình duyệt này.');
        return;
      }

      try {
        faceMeshInstance = new window.FaceMesh({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,
        });

        faceMeshInstance.setOptions({
          maxNumFaces: AI_THRESHOLDS.FACE_MESH_MAX_FACES,
          refineLandmarks: true,
          minDetectionConfidence: AI_THRESHOLDS.FACE_MESH_MIN_DETECTION_CONFIDENCE,
          minTrackingConfidence: AI_THRESHOLDS.FACE_MESH_MIN_TRACKING_CONFIDENCE,
        });

        faceMeshInstance.onResults((results) => {
          if (stopped || !results) return;
          frameCountRef.current += 1;
          aiActiveRef.current = true;

          const out = tracker.evaluate(results.multiFaceLandmarks || [], Date.now());
          if (onTelemetry) {
            onTelemetry({
              ...out.telemetry,
              face_count: out.faceCount,
              cameraActive: cameraActiveRef.current,
              aiActive: true,
            });
          }
          for (const ev of out.events) {
            emitViolation(ev.type, ev.reason, ev.metrics || {});
          }
        });

        try {
          streamRef = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
            audio: false,
          });
        } catch (camErr) {
          if (camErr?.name === 'NotReadableError') {
            await new Promise((r) => setTimeout(r, 450));
            streamRef = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
              audio: false,
            });
          } else {
            throw camErr;
          }
        }

        const videoTrack = streamRef.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            cameraActiveRef.current = false;
          };
        }

        const video = videoRef.current;
        if (!video || stopped) {
          streamRef.getTracks().forEach((t) => t.stop());
          return;
        }
        video.srcObject = streamRef;
        await video.play();
        cameraActiveRef.current = true;

        cameraInstance = new window.Camera(video, {
          onFrame: async () => {
            if (stopped || !faceMeshInstance || video.readyState < 2) return;
            // Bỏ qua frame đến trong lúc đang suy luận để tránh dồn hàng đợi,
            // nhờ vậy kết quả luôn dựa trên khung hình mới nhất (giảm trễ phản hồi).
            if (inferenceBusy) return;
            inferenceBusy = true;
            try {
              await faceMeshInstance.send({ image: video });
            } catch {
              // bỏ qua lỗi suy luận tạm thời của một frame
            } finally {
              inferenceBusy = false;
            }
          },
          width: 640,
          height: 480,
        });
        await cameraInstance.start();
      } catch (err) {
        cameraActiveRef.current = false;
        aiActiveRef.current = false;
        console.warn('Không thể khởi động camera AI:', err);
      }
    };

    startProctoring();

    return () => {
      stopped = true;
      cameraActiveRef.current = false;
      aiActiveRef.current = false;
      try {
        if (cameraInstance && typeof cameraInstance.stop === 'function') cameraInstance.stop();
        if (streamRef) streamRef.getTracks().forEach((t) => t.stop());
        if (faceMeshInstance && typeof faceMeshInstance.close === 'function') faceMeshInstance.close();
      } catch {
        // ignore cleanup errors
      }
    };
  }, [active, student, socket]);

  return (
    <div className="pointer-events-none fixed -left-[9999px] -top-[9999px] h-px w-px overflow-hidden opacity-0" aria-hidden="true">
      <video ref={videoRef} autoPlay playsInline muted />
    </div>
  );
}
