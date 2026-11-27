import { useEffect, useRef } from 'react';
import { AI_THRESHOLDS, evaluateFrame } from '@/lib/aiProctoring';

/**
 * Background Edge AI Monitor:
 * - Captures webcam at 640x480 (per independent review recommendation for low-end PCs)
 * - Runs MediaPipe FaceMesh (maxNumFaces: 4) with Dual Glass Filter, Center-Locking, Head Pose, EAR & MAR
 * - Sends 5-second Heartbeat signals to backend to prevent JS freeze / DevTools tampering
 * - Monitors visibilitychange & window blur for tab-switch detection
 */
export function ProctoringMonitor({ socket, active, student, onViolationTriggered, onTelemetry }) {
  const videoRef = useRef(null);
  const frameCountRef = useRef(0);
  const cameraActiveRef = useRef(false);
  const aiActiveRef = useRef(false);

  const stateRef = useRef({
    streaks: { unfocused: 0, absent: 0, multi: 0, biometric: 0 },
    violating: { unfocused: false, absent: false, multi: false, biometric: false },
    lastViolationTime: 0,
  });

  const captureSnapshot = () => {
    try {
      const video = videoRef.current;
      if (!video || !video.srcObject || video.readyState < 2) return '';
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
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
    if (!bypassDebounce && now - stateRef.current.lastViolationTime < AI_THRESHOLDS.DEBOUNCE_DELAY_MS) {
      return;
    }
    stateRef.current.lastViolationTime = now;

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

  // 5-second Heartbeat emitter to defend against DevTools JS freeze / camera stop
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
    const timer = setInterval(sendHeartbeat, 5000);
    return () => clearInterval(timer);
  }, [active, socket, student]);

  // MediaPipe FaceMesh + 640x480 webcam loop
  useEffect(() => {
    if (!active || !student) return undefined;

    let stopped = false;
    let cameraInstance = null;
    let streamRef = null;
    let faceMeshInstance = null;
    const aiStartedAt = Date.now();

    const handleFlag = (key, condition, requiredFrames, onConfirm) => {
      const s = stateRef.current;
      if (condition) {
        s.streaks[key] += 1;
        if (s.streaks[key] >= requiredFrames && !s.violating[key]) {
          s.violating[key] = true;
          onConfirm();
        }
      } else {
        s.streaks[key] = 0;
        s.violating[key] = false;
      }
    };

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
          maxNumFaces: 4,
          refineLandmarks: true,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        faceMeshInstance.onResults((results) => {
          if (stopped) return;
          frameCountRef.current += 1;
          aiActiveRef.current = true;

          const evalResult = evaluateFrame(results.multiFaceLandmarks || []);
          if (onTelemetry) {
            onTelemetry({
              ...evalResult.metrics,
              cameraActive: cameraActiveRef.current,
              aiActive: true,
            });
          }

          if (Date.now() - aiStartedAt < AI_THRESHOLDS.START_GRACE_MS) {
            return;
          }

          handleFlag('absent', evalResult.isAbsent, AI_THRESHOLDS.CONFIRM_FRAMES, () => {
            emitViolation(
              'RỜI KHUNG HÌNH',
              'Không phát hiện khuôn mặt thí sinh (rời khỏi vị trí hoặc che camera).',
              evalResult.metrics
            );
          });

          if (!evalResult.isAbsent) {
            handleFlag('multi', evalResult.isMultiPerson, AI_THRESHOLDS.CONFIRM_FRAMES, () => {
              emitViolation(
                'NHIỀU NGƯỜI TRONG KHUNG HÌNH',
                `Phát hiện ${evalResult.faceCount} khuôn mặt hợp lệ sau bộ lọc kính mắt.`,
                evalResult.metrics
              );
            });

            handleFlag('unfocused', evalResult.isUnfocused, AI_THRESHOLDS.CONFIRM_FRAMES, () => {
              emitViolation(
                'KHÔNG TẬP TRUNG',
                'Thí sinh quay đầu lệch hướng hoặc cúi/ngẩng khỏi màn hình.',
                evalResult.metrics
              );
            });

            handleFlag('biometric', evalResult.isSpeakingOrDrowsy, AI_THRESHOLDS.BIOMETRIC_CONFIRM_FRAMES, () => {
              emitViolation(
                'CẢNH BÁO SINH TRẮC (EAR/MAR)',
                evalResult.reasonBiometric,
                evalResult.metrics
              );
            });
          } else {
            stateRef.current.streaks.multi = 0;
            stateRef.current.streaks.unfocused = 0;
            stateRef.current.streaks.biometric = 0;
            stateRef.current.violating.multi = false;
            stateRef.current.violating.unfocused = false;
            stateRef.current.violating.biometric = false;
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
            if (!stopped && video.readyState >= 2 && faceMeshInstance) {
              await faceMeshInstance.send({ image: video });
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
