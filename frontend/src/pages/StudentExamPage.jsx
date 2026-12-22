import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Lock,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Video,
  VideoOff,
} from 'lucide-react';
import { AppHeader } from '@/components/shared/AppHeader';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { ProctoringMonitor } from '@/components/shared/ProctoringMonitor';
import { LatexHtml } from '@/components/shared/LatexHtml';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiRequest, clearAuthToken, setAuthToken, getAuthToken } from '@/lib/api';
import { evaluateFrame } from '@/lib/aiProctoring';
import { createAuthenticatedSocket } from '@/lib/socket';

/** "YYYY-MM-DD HH:mm" giờ VN -> epoch ms */
const parseVnTime = (text) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(text || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 7, Number(m[5])) : null;
};

const fmtClock = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// Giữ đăng nhập + bài đang làm khi tải lại trang (F5)
const SESSION_KEY = 'focusguard_student_session';
const answersKey = (room, studentId, examCode) => `focusguard_answers:${room}:${studentId}:${examCode || ''}`;

function readStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredSession(data) {
  try {
    if (data) localStorage.setItem(SESSION_KEY, JSON.stringify(data));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // trình duyệt chặn localStorage -> bỏ qua
  }
}

function readStoredAnswers(room, studentId, examCode) {
  try {
    const raw = localStorage.getItem(answersKey(room, studentId, examCode));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredAnswers(room, studentId, examCode, answers) {
  if (!room || !studentId || !examCode) return; // chưa biết mã đề -> chưa lưu
  try {
    localStorage.setItem(answersKey(room, studentId, examCode), JSON.stringify(answers || {}));
  } catch {
    // bỏ qua
  }
}

function clearStoredAnswers(room, studentId, examCode) {
  try {
    localStorage.removeItem(answersKey(room, studentId, examCode));
  } catch {
    // bỏ qua
  }
}

function WebcamPrecheckCard() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraRef = useRef(null);
  const faceMeshRef = useRef(null);
  const [status, setStatus] = useState('idle'); // idle | active | error
  const [errorMsg, setErrorMsg] = useState('');
  const [checkResult, setCheckResult] = useState(null);

  const stopStream = () => {
    try {
      if (cameraRef.current && typeof cameraRef.current.stop === 'function') {
        cameraRef.current.stop();
      }
      cameraRef.current = null;
      if (faceMeshRef.current && typeof faceMeshRef.current.close === 'function') {
        faceMeshRef.current.close();
      }
      faceMeshRef.current = null;
    } catch {
      // ignore cleanup errors
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCheckResult(null);
  };

  useEffect(() => {
    return () => stopStream();
  }, []);

  useEffect(() => {
    if (status !== 'active' || !videoRef.current || !streamRef.current) return undefined;

    let cancelled = false;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    video.play().catch(() => {});

    const startPreviewAi = async () => {
      if (!window.FaceMesh || !window.Camera) return;
      try {
        const fm = new window.FaceMesh({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,
        });
        fm.setOptions({
          maxNumFaces: 4,
          refineLandmarks: true,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        fm.onResults((results) => {
          if (cancelled) return;
          const evaluated = evaluateFrame(results.multiFaceLandmarks || []);
          setCheckResult(evaluated);
        });
        faceMeshRef.current = fm;

        const cam = new window.Camera(video, {
          onFrame: async () => {
            if (!cancelled && video.readyState >= 2 && faceMeshRef.current) {
              await faceMeshRef.current.send({ image: video });
            }
          },
          width: 640,
          height: 480,
        });
        cameraRef.current = cam;
        await cam.start();
      } catch {
        // Fallback to raw preview if MediaPipe fails to load
      }
    };

    startPreviewAi();

    return () => {
      cancelled = true;
    };
  }, [status]);

  const togglePrecheck = async () => {
    if (status === 'active') {
      stopStream();
      setStatus('idle');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('error');
      setErrorMsg('Trình duyệt chặn Camera trên kết nối không bảo mật. Hãy mở qua localhost hoặc HTTPS.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      setStatus('active');
      setErrorMsg('');
    } catch (err) {
      stopStream();
      setStatus('error');
      setErrorMsg(
        err?.name === 'NotAllowedError'
          ? 'Bạn đã từ chối quyền Camera. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ để cho phép.'
          : err?.name === 'NotReadableError'
          ? 'Camera đang được ứng dụng hoặc tab khác sử dụng.'
          : 'Không thể mở webcam. Vui lòng kiểm tra thiết bị và cấp quyền Camera.'
      );
    }
  };

  const getReadinessSummary = () => {
    if (!checkResult) {
      return { tone: 'neutral', text: 'Đang phân tích khuôn mặt bằng AI...' };
    }
    if (checkResult.isAbsent) {
      return { tone: 'bad', text: 'Chưa thấy khuôn mặt — hãy ngồi vào giữa khung hình và đủ sáng.' };
    }
    if (checkResult.isMultiPerson) {
      return { tone: 'bad', text: `Phát hiện ${checkResult.faceCount} người — phòng thi chỉ cho phép 1 thí sinh.` };
    }
    if (checkResult.isUnfocused) {
      const hy = checkResult.metrics?.head_y;
      if (hy !== null && hy < 0.28) {
        return { tone: 'warn', text: 'Mặt hơi cao — hãy điều chỉnh camera thấp xuống hoặc lùi lại chút.' };
      }
      if (hy !== null && hy > 0.8) {
        return { tone: 'warn', text: 'Mặt hơi thấp — hãy nâng camera lên ngang tầm mắt.' };
      }
      return { tone: 'warn', text: 'Hãy nhìn thẳng vào màn hình để hệ thống hiệu chuẩn.' };
    }
    return { tone: 'ok', text: 'Tư thế & ánh sáng chuẩn — Sẵn sàng vào phòng thi!' };
  };

  const readiness = getReadinessSummary();
  const guideBorderClass =
    readiness.tone === 'ok'
      ? 'border-emerald-400/90'
      : readiness.tone === 'warn'
      ? 'border-amber-400/90'
      : readiness.tone === 'bad'
      ? 'border-red-400/90'
      : 'border-white/40';

  return (
    <div className="rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Camera className="h-4 w-4 text-indigo-200" />
          <span>Kiểm tra Webcam & Tư Thế (640×480)</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 bg-white/90 text-slate-900 hover:bg-white"
          onClick={togglePrecheck}
        >
          {status === 'active' ? (
            <>
              <VideoOff className="h-3.5 w-3.5" /> Tắt thử
            </>
          ) : (
            <>
              <Video className="h-3.5 w-3.5" /> Thử Camera
            </>
          )}
        </Button>
      </div>

      {status === 'active' && (
        <div className="mt-3 space-y-2.5">
          <div className="relative mx-auto aspect-[4/3] max-h-60 w-full overflow-hidden rounded-xl border border-white/25 bg-slate-950">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full -scale-x-100 object-contain"
            />
            {/* Oval Alignment Guide */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className={`h-40 w-32 rounded-[50%] border-2 border-dashed transition-colors ${guideBorderClass}`} />
            </div>
            <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex justify-center">
              <span
                className={`rounded-full px-3 py-1 text-[11px] font-bold shadow ${
                  readiness.tone === 'ok'
                    ? 'bg-emerald-500/90 text-white'
                    : readiness.tone === 'warn'
                    ? 'bg-amber-500/90 text-slate-950'
                    : readiness.tone === 'bad'
                    ? 'bg-red-500/90 text-white'
                    : 'bg-slate-900/80 text-white'
                }`}
              >
                {readiness.text}
              </span>
            </div>
          </div>

          {checkResult && (
            <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="rounded-lg border border-white/15 bg-white/10 px-2 py-1.5">
                <p className="text-indigo-200">KHUÔN MẶT</p>
                <p className="font-bold text-white">
                  {checkResult.faceCount === 1 ? '1 người ✓' : `${checkResult.faceCount} người`}
                </p>
              </div>
              <div className="rounded-lg border border-white/15 bg-white/10 px-2 py-1.5">
                <p className="text-indigo-200">TƯ THẾ ĐẦU</p>
                <p className="font-bold text-white">
                  {!checkResult.isAbsent && !checkResult.isUnfocused ? 'Nhìn thẳng ✓' : 'Cần chỉnh'}
                </p>
              </div>
              <div className="rounded-lg border border-white/15 bg-white/10 px-2 py-1.5">
                <p className="text-indigo-200">EAR / MAR</p>
                <p className="font-bold text-white">
                  {checkResult.metrics?.ear ?? '—'} / {checkResult.metrics?.mar ?? '—'}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
      {status === 'error' && <p className="mt-2 text-xs text-amber-200">{errorMsg}</p>}
      {status === 'idle' && (
        <p className="mt-2 text-xs text-indigo-100/80">
          Bấm <b>Thử Camera</b> để AI kiểm tra khung hình, ánh sáng và góc ngồi chuẩn trước khi vào phòng thi.
        </p>
      )}
    </div>
  );
}

export default function StudentExamPage() {
  const [roomInfo, setRoomInfo] = useState({ room_code: '', venue_name: '', room_number: 0, available_rooms: [] });
  const [sbd, setSbd] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [student, setStudent] = useState(null);
  const [socket, setSocket] = useState(null);
  const [exam, setExam] = useState([]);
  const [examCode, setExamCode] = useState('');
  const [schedule, setSchedule] = useState(null);
  const [remainingSec, setRemainingSec] = useState(null);
  const [review, setReview] = useState(null);
  const [answers, setAnswers] = useState({});
  const [examError, setExamError] = useState('');
  const [submitResult, setSubmitResult] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [lockState, setLockState] = useState({ locked: false, reason: '' });
  const [lastAlert, setLastAlert] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [dialog, setDialog] = useState(null);
  const autoSubmittedRef = useRef(false);
  // Chỉ tự nộp khi đồng hồ đã thực sự chạy (tránh nộp bài ngay khi vào phòng mà giờ thi đã hết)
  const countdownStartedRef = useRef(false);
  // Lệch đồng hồ máy thí sinh so với máy chủ (giờ Việt Nam): mọi phép đếm dùng giờ máy chủ.
  const clockOffsetRef = useRef(0);
  const applyServerClock = (data) => {
    const serverNow = Number(data?.server_now);
    if (Number.isFinite(serverNow) && serverNow > 0) clockOffsetRef.current = serverNow - Date.now();
  };
  const serverNow = () => Date.now() + clockOffsetRef.current;
  // Chưa tới giờ phát đề: vào fullscreen ngay nhưng KHÔNG gửi bất cứ gì về máy chủ
  const examOpenRef = useRef(false);
  const lockedRef = useRef(false);

  useEffect(() => {
    examOpenRef.current = Boolean(schedule?.is_open);
  }, [schedule?.is_open]);

  useEffect(() => {
    lockedRef.current = Boolean(lockState.locked);
  }, [lockState.locked]);

  useEffect(() => {
    apiRequest('/api/room-info')
      .then((info) => setRoomInfo(info))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    const handleForceLock = (payload) => {
      setLockState({
        locked: true,
        reason: payload?.reason || 'Phiên thi đã bị khóa do vi phạm quy chế.',
      });
    };
    const handleUnlock = () => setLockState({ locked: false, reason: '' });
    const handleReleased = (payload) => {
      // Giám thị giải phóng phiên hoặc tài khoản vừa đăng nhập ở máy khác.
      // KHÔNG xóa bài làm đã lưu trên máy để đăng nhập lại còn khôi phục được.
      try { socket.disconnect(); } catch { /* ignore */ }
      setSocket(null);
      clearAuthToken('student');
      writeStoredSession(null);
      setStudent(null);
      setExam([]);
      setLockState({ locked: false, reason: '' });
      setAuthError(payload?.message || 'Phiên thi đã được giải phóng. Vui lòng đăng nhập lại.');
    };

    socket.on('force_lock_screen', handleForceLock);
    socket.on('unlock_screen', handleUnlock);
    socket.on('session_released', handleReleased);
    return () => {
      socket.off('force_lock_screen', handleForceLock);
      socket.off('unlock_screen', handleUnlock);
      socket.off('session_released', handleReleased);
    };
  }, [socket]);

  useEffect(() => {
    return () => {
      if (socket) socket.disconnect();
    };
  }, [socket]);

  // Fullscreen ngay khi vào phòng thi (kể cả chưa tới giờ). Chỉ báo vi phạm khi đã phát đề.
  useEffect(() => {
    // Nộp bài sớm vẫn giữ fullscreen & giám sát cho đến khi hết giờ/đăng xuất.
    if (!student || (submitResult && schedule?.expired)) return undefined;

    const enterFullscreen = async () => {
      try {
        const el = document.documentElement;
        if (!document.fullscreenElement && el.requestFullscreen) {
          await el.requestFullscreen({ navigationUI: 'hide' });
        }
      } catch {
        // Trình duyệt chỉ cho vào fullscreen sau thao tác của người dùng -> thử lại ở click đầu tiên
      }
    };

    const handleFullscreenChange = () => {
      if (document.fullscreenElement) return;

      // Luôn cố vào lại toàn màn hình (đến khi đăng xuất); camera/AI vẫn chạy tiếp.
      enterFullscreen();

      // Trước giờ thi hoặc lúc đang bị khóa: không báo cáo thêm
      if (!examOpenRef.current || lockedRef.current) return;

      if (socket) {
        socket.emit('send_violation', {
          violation_type: 'THOÁT TOÀN MÀN HÌNH',
          details: 'Thí sinh đã thoát chế độ toàn màn hình của bài thi.',
          metrics: {},
        });
      }
      // Khoá thao tác ngay lập tức; AI giám sát vẫn tiếp tục chạy cho tới khi giám thị mở khoá
      setLockState({
        locked: true,
        reason: 'Bạn đã thoát chế độ toàn màn hình. Bài thi đã bị khoá, vui lòng chờ giám thị mở khoá.',
      });
      setLastAlert({
        type: 'THOÁT TOÀN MÀN HÌNH',
        details: 'Bạn đã thoát toàn màn hình nên bài thi bị khoá. Giám thị sẽ mở khoá cho bạn.',
      });
    };

    const retryEnter = () => {
      if (!document.fullscreenElement) enterFullscreen();
    };

    enterFullscreen();
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    // Bấm vào bất cứ đâu trong giao diện thi -> tự vào lại toàn màn hình
    window.addEventListener('click', retryEnter);
    // Trình duyệt đôi khi từ chối ngay sau khi mở khóa (chưa có thao tác người dùng) -> thử lại vài lần
    let tries = 0;
    const retryTimer = setInterval(() => {
      tries += 1;
      if (document.fullscreenElement || tries >= 10) {
        clearInterval(retryTimer);
      } else {
        enterFullscreen();
      }
    }, 500);
    return () => {
      clearInterval(retryTimer);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('click', retryEnter);
    };
    // lockState.locked thay đổi (giám thị khóa/mở khóa) -> vào lại fullscreen ngay
  }, [student, submitResult, schedule?.expired, socket, lockState.locked]);

  // Đến giờ phát đề: đảm bảo vẫn ở fullscreen (không khoá, không báo vi phạm)
  useEffect(() => {
    if (!schedule?.is_open || (submitResult && schedule?.expired)) return;
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
  }, [schedule?.is_open, submitResult, schedule?.expired]);

  // Chặn các tổ hợp phím/cao tác có nguy cơ gian lận trong suốt phiên thi.
  // Không dùng capture cứng cho F5 (thí sinh được phép tải lại trang theo yêu cầu),
  // nhưng mọi thao tác sao chép/dán/in/lưu/chuyển tab đều bị ngăn và ghi vi phạm.
  useEffect(() => {
    if (!student || (submitResult && schedule?.expired)) return undefined;
    let lastReport = 0;
    const report = (type, detail) => {
      const now = Date.now();
      if (now - lastReport < 2000 || !socket) return;
      lastReport = now;
      socket.emit('send_violation', { violation_type: type, details: detail, metrics: {} });
    };

    const onKeyDown = (e) => {
      const k = (e.key || '').toUpperCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const block = () => {
        e.preventDefault();
        e.stopPropagation();
        report('THAO TÁC BỊ CẤM', `Thí sinh dùng tổ hợp phím bị cấm: ${k}`);
      };
      if (k === 'F12' || k === 'PRINTSCREEN' || k === 'ESC') block();
      if (ctrl && ['C', 'V', 'X', 'A', 'S', 'P', 'R', 'T', 'U', 'I', 'J', 'N', 'W', 'Q', 'M', 'O', 'L', 'F', 'K', 'H'].includes(k)) block();
      if (e.altKey && ['TAB', 'F4'].includes(k)) block();
      if (k === 'TAB' && !e.shiftKey && e.target?.tagName !== 'TEXTAREA' && e.target?.tagName !== 'INPUT') {
        e.preventDefault();
        report('THAO TÁC BỊ CẤM', 'Thí sinh dùng phím Tab để chuyển tiêu điểm.');
      }
    };
    const onCopy = (e) => { e.preventDefault(); report('SAO CHÉP NỘI DUNG ĐỀ', 'Thí sinh thực hiện sao chép nội dung đề thi.'); };
    const onContext = (e) => { e.preventDefault(); report('MENU NGỮ CẢNH', 'Thí sinh mở menu ngữ cảnh trong bài thi.'); };
    const onDrag = (e) => { e.preventDefault(); };
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('cut', onCopy, true);
    document.addEventListener('paste', onCopy, true);
    document.addEventListener('contextmenu', onContext, true);
    document.addEventListener('dragstart', onDrag, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('cut', onCopy, true);
      document.removeEventListener('paste', onCopy, true);
      document.removeEventListener('contextmenu', onContext, true);
      document.removeEventListener('dragstart', onDrag, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [student, submitResult, schedule?.expired, socket]);

  // Phát hiện mở nhiều tab cùng lúc (BroadcastChannel, có giới hạn tần suất để không spam)
  useEffect(() => {
    if (!student || !socket || !schedule?.is_open || (submitResult && schedule?.expired)) return undefined;

    const tabId = `${student.student_id}-${Math.random().toString(36).slice(2)}`;
    const seen = new Map();
    let lastAlertAt = 0;
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('focusguard_tabs') : null;

    const beat = () => channel?.postMessage({ tabId, room: student.room_code, at: Date.now() });

    if (channel) {
      channel.onmessage = (event) => {
        const msg = event.data || {};
        if (!msg.tabId || msg.tabId === tabId || msg.room !== student.room_code) return;
        seen.set(msg.tabId, Date.now());
        const activeOthers = [...seen.values()].filter((at) => Date.now() - at < 5000).length;
        if (activeOthers > 0 && Date.now() - lastAlertAt > 5000) {
          lastAlertAt = Date.now();
          socket.emit('send_violation', {
            violation_type: 'MỞ NHIỀU TAB CÙNG LÚC',
            details: `Phát hiện ${activeOthers + 1} tab của cùng thí sinh đang mở đồng thời.`,
            metrics: {},
          });
        }
      };
    }

    beat();
    const timer = setInterval(() => {
      beat();
      for (const [id, at] of seen) if (Date.now() - at > 7000) seen.delete(id);
    }, 1500);

    return () => {
      clearInterval(timer);
      channel?.close();
    };
  }, [student, socket, schedule?.is_open, submitResult, schedule?.expired]);

  // Chưa tới giờ thi: chờ đến giờ thì mới phát đề
  useEffect(() => {
    if (!student || !schedule || schedule.is_open || submitResult) return undefined;
    const timer = setInterval(async () => {
      try {
        const data = await apiRequest('/api/exam/schedule', { role: 'student' });
        applyServerClock(data);
        setSchedule(data);
        if (data.is_open) await loadExam(student);
      } catch {
        // giữ nguyên màn hình chờ nếu lỗi tạm thời
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [student, schedule?.is_open, submitResult]);

  // Đồng hồ đếm ngược theo thời gian giám thị đã đặt; hết giờ tự nộp
  useEffect(() => {
    if (!student || !exam.length || submitResult || lockState.locked || !schedule?.ends_at) return undefined;
    autoSubmittedRef.current = false;
    countdownStartedRef.current = false;
    const tick = () => {
      const left = Math.max(0, Math.ceil((schedule.ends_at - serverNow()) / 1000));
      setRemainingSec(left);
      if (left > 0) countdownStartedRef.current = true;
      // Hết giờ (kể cả khi tải lại trang sau khi đã hết giờ) -> nộp tự động ngay
      if (left === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        setExamError('Đã hết thời gian làm bài. Hệ thống đang nộp bài tự động...');
        submitExamRequest();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [student, exam.length, submitResult, lockState.locked, schedule?.ends_at]);

  // Hiệu chỉnh giờ máy chủ định kỳ trong lúc làm bài (máy thí sinh sai đồng hồ vẫn đếm đúng).
  useEffect(() => {
    if (!student || !schedule || submitResult) return undefined;
    const id = setInterval(async () => {
      try {
        const data = await apiRequest('/api/exam/schedule', { role: 'student' });
        applyServerClock(data);
        setSchedule((prev) => (prev ? { ...prev, ends_at: data.ends_at, is_open: data.is_open, expired: data.expired, server_time: data.server_time } : data));
      } catch { /* giữ lần đồng bộ trước */ }
    }, 15000);
    return () => clearInterval(id);
  }, [student, schedule?.start_at, submitResult]);

  // Lưu tạm đáp án đang làm để tải lại trang không mất bài
  useEffect(() => {
    if (!student || submitResult) return;
    writeStoredAnswers(student.room_code, student.student_id, examCode, answers);
  }, [student, examCode, answers, submitResult]);

  // Gửi bài làm tạm lên máy chủ (1s sau lần sửa cuối) để khi hết giờ máy chủ tự nộp đúng phần đã làm.
  useEffect(() => {
    if (!student || !exam.length || submitResult || lockState.locked) return undefined;
    const id = setTimeout(() => {
      apiRequest('/api/exam/draft', {
        method: 'POST',
        role: 'student',
        body: { answers: buildAnswerPayload(), exam_code: examCode },
      }).catch(() => { /* mất mạng tạm thời: lần sửa sau sẽ gửi lại */ });
    }, 1000);
    return () => clearTimeout(id);
  }, [student, exam, answers, examCode, submitResult, lockState.locked]);

  // Sau khi nộp: tải lại bài làm để thí sinh xem lại đáp án (giám sát vẫn chạy)
  useEffect(() => {
    if (!submitResult || !student || review) return;
    apiRequest(`/api/exam/review/${encodeURIComponent(student.student_id)}?room=${encodeURIComponent(student.room_code)}`, { role: 'student' })
      .then((data) => setReview(data))
      .catch(() => {});
  }, [submitResult, student, review]);

  // answers[source_index]: string (trắc nghiệm 1 đáp án) | string[] (chọn nhiều) | { text } (trả lời ngắn/tự luận) | { statements } (đúng/sai)
  const isAnsweredQ = (q) => {
    const a = answers[q.source_index];
    if (!a) return false;
    if (q.type === 'short_answer' || q.type === 'essay') return typeof a === 'object' && Boolean(String(a.text || '').trim());
    if (q.type === 'true_false') return typeof a === 'object' && Array.isArray(a.statements) && a.statements.length > 0;
    if (q.multi_select) return Array.isArray(a) && a.length > 0;
    return typeof a === 'string' && a.length > 0;
  };

  const answeredCount = useMemo(
    () => exam.filter((q) => isAnsweredQ(q)).length,
    [exam, answers]
  );
  const progressPercent = exam.length > 0 ? Math.round((answeredCount / exam.length) * 100) : 0;

  const loadExam = async (studentInfo) => {
    const examRes = await apiRequest(
      `/api/get-exam/${encodeURIComponent(studentInfo.student_id)}?room=${encodeURIComponent(studentInfo.room_code)}`,
      { role: 'student' }
    );
    setExam(examRes.exam || []);
    setExamCode(examRes.exam_code || '');
    return examRes;
  };

  // Tạo socket thí sinh + gắn các handler chung (dùng cho cả đăng nhập và khôi phục phiên)
  const openStudentSocket = (token, studentInfo) => {
    const newSocket = createAuthenticatedSocket(token);
    newSocket.on('connect', () => {
      newSocket.emit('join_session', { role: 'student', room_code: studentInfo.room_code });
    });
    newSocket.on('account_in_use', (payload) => {
      setAuthError(payload?.message || 'Tài khoản đang được dùng ở thiết bị khác!');
      clearAuthToken('student');
      writeStoredSession(null);
      setStudent(null);
      setExam([]);
      setSocket(null);
      newSocket.disconnect();
    });
    // Hết giờ: máy chủ tự nộp bài và gửi kết quả về, kể cả khi trình duyệt vừa mở lại.
    newSocket.on('exam_forced_submit', (payload) => {
      setSubmitResult(payload?.result || {});
      setExamError(payload?.message || 'Đã hết thời gian làm bài. Hệ thống đã tự động nộp bài.');
      setLockState({ locked: false, reason: '' });
    });
    setSocket(newSocket);
    return newSocket;
  };

  // Khôi phục phiên sau khi tải lại trang: giữ đăng nhập, giữ bài đang làm
  useEffect(() => {
    const stored = readStoredSession();
    const token = getAuthToken('student') || stored?.token;
    if (!token) return undefined;

    let cancelled = false;
    setAuthToken('student', token);

    (async () => {
      try {
        const state = await apiRequest('/api/student/session', { role: 'student' });
        if (cancelled) return;

        const studentInfo = state.student;
        setStudent(studentInfo);
        setSbd(studentInfo.student_id || '');
        writeStoredSession({ token, student: studentInfo });
        openStudentSocket(token, studentInfo);

        setLockState({ locked: Boolean(state.is_locked), reason: state.lock_reason || '' });

        const sched = await apiRequest('/api/exam/schedule', { role: 'student' });
        if (cancelled) return;
        applyServerClock(sched);
        setSchedule(sched);

        if (state.has_submitted) {
          // Đã nộp trước đó -> khôi phục kết quả + bài xem lại
          setSubmitResult(state.exam_result || {});
          return;
        }

        if (!sched.is_open) return;
        const examRes = await apiRequest(
          `/api/get-exam/${encodeURIComponent(studentInfo.student_id)}?room=${encodeURIComponent(studentInfo.room_code)}`,
          { role: 'student' }
        );
        if (cancelled) return;
        setExam(examRes.exam || []);
        setExamCode(examRes.exam_code || '');
        // Khôi phục các đáp án đã chọn dở
        setAnswers(readStoredAnswers(studentInfo.room_code, studentInfo.student_id, examRes.exam_code));
      } catch (err) {
        if (cancelled) return;
        if (err.status === 401 || err.status === 403) {
          clearAuthToken('student');
          writeStoredSession(null);
          setStudent(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!sbd.trim() || !password) {
      setAuthError('Vui lòng nhập đầy đủ SBD và mật khẩu!');
      return;
    }

    setIsLoggingIn(true);
    // Ngay lúc bấm "Vào phòng thi" đã vào toàn màn hình (kể cả chưa tới giờ thi)
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch {
      // Trình duyệt có thể từ chối; effect phía dưới sẽ thử lại ở lần click tiếp theo
    }
    try {
      const data = await apiRequest('/api/student/auth', {
        method: 'POST',
        body: { student_id: sbd.trim(), password },
      });

      setAuthToken('student', data.token);
      writeStoredSession({ token: data.token, student: data.student });
      setStudent(data.student);
      setSubmitResult(null);
      setAnswers({});
      setLockState({ locked: false, reason: '' });

      openStudentSocket(data.token, data.student);

      // Lấy lịch thi trước; chưa tới giờ thì không phát đề
      const sched = await apiRequest('/api/exam/schedule', { role: 'student' });
      applyServerClock(sched);
      setSchedule(sched);
      setExamError('');

      // Đăng nhập lại khi phiên đã nộp/đang khóa: khôi phục đúng trạng thái thay vì mở lại đề
      const state = await apiRequest('/api/student/session', { role: 'student' });
      setLockState({ locked: Boolean(state.is_locked), reason: state.lock_reason || '' });
      if (state.has_submitted) {
        setExam([]);
        setSubmitResult(state.exam_result || {});
        return;
      }
      if (state.is_locked) return;

      if (sched.is_open) {
        const examRes = await loadExam(data.student);
        // Đăng nhập lại sau khi tải lại trang -> khôi phục đáp án đang làm
        setAnswers(readStoredAnswers(data.student.room_code, data.student.student_id, examRes?.exam_code));
      }
    } catch (err) {
      setAuthError(err.message || 'Đăng nhập thất bại!');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    // Cho phép rời toàn màn hình khi thí sinh đăng xuất
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    } catch { /* ignore */ }
    if (socket) {
      socket.emit('leave_session');
      socket.disconnect();
      setSocket(null);
    }
    if (student) clearStoredAnswers(student.room_code, student.student_id, examCode);
    clearAuthToken('student');
    writeStoredSession(null);
    setStudent(null);
    setExam([]);
    setAnswers({});
    setSubmitResult(null);
    setLockState({ locked: false, reason: '' });
    setLastAlert(null);
    setPassword('');
    setAuthError('');
  };

  const handleSelectOption = (sourceIndex, optionText, multi = false) => {
    if (lockState.locked || submitResult) return;
    if (multi) {
      setAnswers((prev) => {
        const current = Array.isArray(prev[sourceIndex]) ? prev[sourceIndex] : [];
        const next = current.includes(optionText)
          ? current.filter((v) => v !== optionText)
          : [...current, optionText];
        return { ...prev, [sourceIndex]: next };
      });
      return;
    }
    setAnswers((prev) => ({ ...prev, [sourceIndex]: optionText }));
  };

  const handleShortAnswer = (sourceIndex, text) => {
    if (lockState.locked || submitResult) return;
    setAnswers((prev) => ({ ...prev, [sourceIndex]: { text } }));
  };

  const handleStatementAnswer = (sourceIndex, statementIndex, value, total) => {
    if (lockState.locked || submitResult) return;
    setAnswers((prev) => {
      const current = Array.isArray(prev[sourceIndex]?.statements) ? [...prev[sourceIndex].statements] : new Array(total).fill(null);
      current[statementIndex] = value;
      return { ...prev, [sourceIndex]: { statements: current } };
    });
  };

  // Dựng đúng payload nộp bài; dùng chung cho nộp tay và lưu tạm (autosave).
  const buildAnswerPayload = () => exam.map((q) => {
    const raw = answers[q.source_index];
    if (q.type === 'short_answer' || q.type === 'essay') {
      return { source_index: q.source_index, type: q.type, answer_text: raw?.text || '' };
    }
    if (q.type === 'true_false') {
      return {
        source_index: q.source_index,
        type: 'true_false',
        statement_answers: (raw?.statements || []).map((v) => v === true),
      };
    }
    if (q.multi_select) {
      return { source_index: q.source_index, type: 'single_choice', selected_answers: Array.isArray(raw) ? raw : [] };
    }
    return { source_index: q.source_index, type: 'single_choice', selected_answer: typeof raw === 'string' ? raw : null };
  });

  const submitExamRequest = async () => {
    if (!student || lockState.locked) return;
    setIsSubmitting(true);
    try {
      const payload = buildAnswerPayload();
      const res = await apiRequest('/api/exam/submit', {
        method: 'POST',
        role: 'student',
        body: { answers: payload, exam_code: examCode },
      });
      setSubmitResult(res.result);
      if (student) clearStoredAnswers(student.room_code, student.student_id, examCode);
    } catch (err) {
      setExamError(err.message || 'Không thể nộp bài thi!');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitExam = () => {
    if (!student || lockState.locked) return;
    setDialog({
      mode: 'confirm',
      variant: 'success',
      title: 'Xác nhận nộp bài thi?',
      description: `Bạn đã trả lời ${answeredCount}/${exam.length} câu hỏi. Sau khi nộp bài, bạn không thể chỉnh sửa đáp án.`,
      confirmText: 'Nộp bài ngay',
      onConfirm: submitExamRequest,
    });
  };

  // Dedicated Split-Screen Student Login Portal (replaces old centered overlay modal)
  if (!student) {
    return (
      <div className="flex min-h-screen w-full flex-col bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-50/50">
        <header className="w-full border-b border-slate-200/80 bg-white/80 px-6 py-4 backdrop-blur-md lg:px-10">
          <div className="flex w-full items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-md">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <span className="text-lg font-extrabold tracking-tight text-slate-900">FocusGuard</span>
                <span className="ml-2 hidden rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 sm:inline-block">
                  Edge AI Proctoring
                </span>
              </div>
            </div>

            <Badge variant="outline" className="border-slate-200 bg-slate-50 px-3 py-1 font-semibold text-slate-600">
              Cổng Thí Sinh
            </Badge>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-6 py-8 lg:px-10">
          <div className="grid w-full max-w-7xl grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
            {/* Left Hero / Info Panel */}
            <div className="flex h-full flex-col justify-between rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-blue-700 p-7 text-white shadow-2xl sm:p-9">
              <div>
                <Badge className="mb-4 border-white/25 bg-white/15 text-white hover:bg-white/20">
                  <Sparkles className="h-3.5 w-3.5" />
                  Phòng Thi Trực Tuyến Thông Minh
                </Badge>
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                  Làm bài thi trung thực, bảo mật quyền riêng tư với Edge AI
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-indigo-100 sm:text-base">
                  Hệ thống phân tích điểm mốc khuôn mặt ngay trên trình duyệt của bạn — không truyền video thô về máy chủ,
                  tối ưu cho mọi máy tính phòng học.
                </p>

                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-white/15 bg-white/10 p-3.5">
                    <p className="text-xs font-bold text-indigo-200">XỬ LÝ BIÊN</p>
                    <p className="mt-1 text-sm font-semibold">Camera 640×480 mượt mà</p>
                  </div>
                  <div className="rounded-2xl border border-white/15 bg-white/10 p-3.5">
                    <p className="text-xs font-bold text-indigo-200">CHỐNG BÁO NHẦM</p>
                    <p className="mt-1 text-sm font-semibold">Lọc kính mắt & EAR/MAR</p>
                  </div>
                  <div className="rounded-2xl border border-white/15 bg-white/10 p-3.5">
                    <p className="text-xs font-bold text-indigo-200">GIÁM SÁT LIÊN TỤC</p>
                    <p className="mt-1 text-sm font-semibold">Tín hiệu Heartbeat 2s</p>
                  </div>
                </div>
              </div>

              <div className="mt-6">
                <WebcamPrecheckCard />
              </div>
            </div>

            {/* Right Login Card */}
            <Card className="flex h-full flex-col justify-between rounded-3xl border-slate-200/80 shadow-xl">
              <div>
                <CardHeader className="space-y-2 pb-4 sm:p-8 sm:pb-4">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <UserCheck className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-xl font-extrabold">Đăng Nhập Thí Sinh</CardTitle>
                  <CardDescription>
                    Nhập Số báo danh và mật khẩu. Hệ thống tự đưa bạn vào đúng phòng thi đã gán.
                  </CardDescription>
                </CardHeader>

                <CardContent className="sm:px-8">
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="student-sbd">Số báo danh (SBD)</Label>
                      <Input
                        id="student-sbd"
                        name="student_sbd"
                        placeholder="VD: P1-01"
                        value={sbd}
                        onChange={(e) => setSbd(e.target.value)}
                        autoComplete="off"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="student-pass">Mật khẩu</Label>
                      <div className="relative">
                        <Input
                          id="student-pass"
                          name="student_pin"
                          type={showPass ? 'text' : 'password'}
                          placeholder="Nhập mật khẩu thí sinh"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="pr-10"
                          autoComplete="new-password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPass((v) => !v)}
                          className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                          aria-label="Hiện/ẩn mật khẩu"
                        >
                          {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {authError && (
                      <Alert variant="destructive" className="py-2.5">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <AlertDescription>{authError}</AlertDescription>
                      </Alert>
                    )}

                    <Button type="submit" className="w-full" size="lg" disabled={isLoggingIn}>
                      {isLoggingIn ? 'Đang xác thực...' : 'Vào Phòng Thi Ngay'}
                    </Button>
                  </form>
                </CardContent>
              </div>

              <CardFooter className="flex flex-wrap items-center justify-between gap-2 rounded-b-3xl border-t bg-slate-50/70 px-6 py-4 text-xs text-slate-500 sm:px-8">
                <span>Tài khoản thử nghiệm:</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRoom('PHONG1');
                    setSbd('P1-01');
                    setPassword('111');
                  }}
                  className="rounded-md bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-200"
                >
                  Điền nhanh P1-01 / 111
                </button>
              </CardFooter>
            </Card>
          </div>
        </main>
      </div>
    );
  }

  // Chờ đến giờ thi: chưa mở đề thì không vào phòng
  if (student && schedule && !schedule.is_open && !submitResult) {
    const waitSec = Math.max(0, Math.ceil(((parseVnTime(schedule.start_at) || 0) - serverNow()) / 1000));
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-50/50 px-6">
        <Card className="w-full max-w-lg text-center shadow-xl">
          <CardHeader className="items-center gap-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <CardTitle className="mt-2 text-xl">Chờ Đến Giờ Làm Bài</CardTitle>
            <CardDescription>
              {student.room_label || student.room_code || roomInfo.room_code} · Thí sinh <b>{student.student_name}</b> ({student.student_id})
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-xl bg-indigo-50 px-4 py-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">Mở đề sau</p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums text-indigo-900">{fmtClock(waitSec)}</p>
              {schedule.start_at && <p className="mt-1 text-xs text-slate-500">Bắt đầu: {schedule.start_at}</p>}
            </div>
            <p className="text-xs text-slate-500">
              Hãy giữ nguyên trang này. Hệ thống sẽ tự phát đề khi đến giờ.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full px-4 py-6 sm:px-8">
      {/* Screen Lock Modal */}
      <Dialog open={Boolean(student && lockState.locked && !submitResult)}>
        <DialogContent hideClose className="max-w-md text-center" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader className="items-center text-center">
            <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
              <Lock className="h-7 w-7" />
            </div>
            <DialogTitle className="text-xl text-red-700">Bài Thi Đã Bị Tạm Khóa</DialogTitle>
            <DialogDescription className="pt-2 text-slate-700">{lockState.reason}</DialogDescription>
          </DialogHeader>
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
            Vui lòng giữ nguyên vị trí trước camera và liên hệ Giám thị phòng {student?.room_code} để được xem xét mở khóa.
          </p>
        </DialogContent>
      </Dialog>

      <div className="space-y-5">
        <AppHeader
          title="FocusGuard — Phòng Thi Trực Tuyến"
          subtitle={`${student.student_class || ''} · Thí sinh ${student.student_id}`}
          roomCode={student.room_code}
          roomLabel={student.room_label || `${student.student_school || 'THPT Hải Lăng'} · Phòng ${student.room_code}`}
          userLabel={`${student.student_name} (${student.student_id})`}
          icon={FileText}
          actions={
            // Vào thi là ẩn Đăng xuất; chỉ hiện lại khi đã nộp bài (kể cả tự nộp khi hết giờ).
            submitResult ? (
              <Button variant="secondary" size="sm" onClick={handleLogout}>
                <LogOut className="h-4 w-4" />
                Đăng xuất
              </Button>
            ) : null
          }
        />

        {lastAlert && (
          <Alert variant="warning">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <div>
              <AlertTitle>Cảnh báo giám sát: {lastAlert.type}</AlertTitle>
              <AlertDescription>{lastAlert.details}</AlertDescription>
            </div>
          </Alert>
        )}

        {examError && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription>{examError}</AlertDescription>
          </Alert>
        )}

        {submitResult && (
          <Alert variant="success">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <div className="flex w-full flex-col gap-2">
              <div>
                <AlertTitle>Đã nộp bài thi thành công!</AlertTitle>
                <AlertDescription>
                  Mã đề: <b>{examCode}</b> · Đã trả lời: <b>{submitResult.answered_count}/{submitResult.total_questions}</b> câu · Số câu đúng:{' '}
                  <b>{submitResult.correct_count}/{submitResult.total_questions}</b> · Điểm số:{' '}
                  <b className="text-base">{submitResult.score}/10</b>
                </AlertDescription>
              </div>
            </div>
          </Alert>
        )}

        {/* Xem lại bài làm sau khi nộp */}
        {submitResult && review?.review?.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Xem Lại Bài Làm</CardTitle>
              <CardDescription>
                Điểm <b>{review.score}/10</b> · Mã đề <b>{review.exam_code}</b> · Hệ thống giám sát vẫn tiếp tục ghi nhận vi phạm.
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-96 space-y-3 overflow-y-auto">
              {review.review.map((item) => (
                <div key={item.id} className={`rounded-xl border p-3 ${item.is_correct ? 'border-emerald-200 bg-emerald-50/50' : 'border-red-200 bg-red-50/50'}`}>
                  <div className="flex items-start gap-2">
                    <span className={`mt-0.5 text-sm font-bold ${item.is_correct ? 'text-emerald-700' : 'text-red-700'}`}>
                      {item.is_correct ? '✔' : '✘'}
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-slate-800">
                        Câu {item.id}. <LatexHtml html={item.question} />
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        Bạn trả lời:{' '}
                        <b>
                          {item.type === 'short_answer' || item.type === 'essay'
                            ? item.student_answer || '(trống)'
                            : item.type === 'true_false'
                              ? (item.student_answer || []).map((v, i) => `${String.fromCharCode(97 + i)}=${v ? 'Đ' : 'S'}`).join(', ')
                              : Array.isArray(item.student_answer)
                                ? item.student_answer.join(' và ')
                                : item.student_answer || '(trống)'}
                          {item.chosen_letters ? ` (${item.chosen_letters})` : ''}
                        </b>
                      </p>
                      <p className="text-xs text-emerald-700">
                        Đáp án đúng:{' '}
                        <b>
                          {item.type === 'short_answer' || item.type === 'essay'
                            ? item.correct_answer || '(chờ chấm)'
                            : item.type === 'true_false'
                              ? (item.correct_answer || []).map((v, i) => `${String.fromCharCode(97 + i)}=${v ? 'Đ' : 'S'}`).join(', ')
                              : item.correct_answer}
                          {item.correct_letters ? ` (${item.correct_letters})` : ''}
                        </b>
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* 2-Column Exam Workspace */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Questions Area */}
          <div className="space-y-4 lg:col-span-8">
            {exam.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center text-sm text-slate-500">
                  Đang tải bộ đề thi từ máy chủ...
                </CardContent>
              </Card>
            ) : (
              exam.map((q, idx) => {
                const isAnswered = isAnsweredQ(q);
                return (
                  <Card
                    key={q.source_index}
                    id={`question-card-${idx}`}
                    className={`transition-shadow hover:shadow-md ${
                      isAnswered ? 'border-indigo-200' : 'border-slate-200'
                    }`}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant="outline"
                          className={
                            isAnswered
                              ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                          }
                        >
                          Câu {idx + 1} / {exam.length}
                        </Badge>
                        {isAnswered && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Đã chọn
                          </span>
                        )}
                      </div>
                      <CardTitle className="pt-2 text-base font-bold leading-snug text-slate-900">
                                            <LatexHtml html={q.question} />
                                          </CardTitle>

                    </CardHeader>
                    <CardContent className="space-y-2">
                      {q.type === 'short_answer' || q.type === 'essay' ? (
                        <textarea
                          className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800 focus:border-indigo-400 focus:outline-none"
                          rows={q.type === 'essay' ? 7 : 3}
                          placeholder={q.type === 'essay' ? 'Viết bài tự luận của bạn...' : 'Nhập câu trả lời...'}
                          value={answers[q.source_index]?.text || ''}
                          disabled={Boolean(submitResult) || lockState.locked}
                          onChange={(e) => handleShortAnswer(q.source_index, e.target.value)}
                        />
                      ) : q.type === 'true_false' ? (
                        (q.statements || []).map((st, sIdx) => {
                          const total = (q.statements || []).length;
                          const value = answers[q.source_index]?.statements?.[sIdx];
                          return (
                            <div
                              key={sIdx}
                              className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"
                            >
                              <span className="flex-1 text-slate-700">
                                <span className="mr-2 font-bold text-slate-500">{String.fromCharCode(97 + sIdx)})</span>
                                <LatexHtml html={st.text} />
                              </span>
                              <label className="flex cursor-pointer items-center gap-2">
                                <input
                                  type="radio"
                                  name={`tf_${q.source_index}_${sIdx}`}
                                  checked={value === true}
                                  disabled={Boolean(submitResult) || lockState.locked}
                                  onChange={() => handleStatementAnswer(q.source_index, sIdx, true, total)}
                                  className="h-4 w-4 accent-emerald-600"
                                />
                                <span>Đúng</span>
                              </label>
                              <label className="flex cursor-pointer items-center gap-2">
                                <input
                                  type="radio"
                                  name={`tf_${q.source_index}_${sIdx}`}
                                  checked={value === false}
                                  disabled={Boolean(submitResult) || lockState.locked}
                                  onChange={() => handleStatementAnswer(q.source_index, sIdx, false, total)}
                                  className="h-4 w-4 accent-red-600"
                                />
                                <span>Sai</span>
                              </label>
                            </div>
                          );
                        })
                      ) : (
                        q.options.map((opt, optIdx) => {
                          const isChecked = q.multi_select
                            ? Array.isArray(answers[q.source_index]) && answers[q.source_index].includes(opt)
                            : answers[q.source_index] === opt;
                          return (
                            <label
                              key={opt}
                              className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm transition-all ${
                                isChecked
                                  ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-950 shadow-sm'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40'
                              }`}
                            >
                              <input
                                type={q.multi_select ? 'checkbox' : 'radio'}
                                name={`question_${q.source_index}`}
                                value={opt}
                                checked={isChecked}
                                disabled={Boolean(submitResult) || lockState.locked}
                                onChange={() => handleSelectOption(q.source_index, opt, Boolean(q.multi_select))}
                                className="h-4 w-4 accent-indigo-600"
                              />
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-600">
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <LatexHtml html={opt} />
                            </label>
                          );
                        })
                      )}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          {/* Sticky Exam Sidebar */}
          <div className="space-y-4 lg:col-span-4">
            <div className="sticky top-6 space-y-4">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Tiến Độ Bài Thi</CardTitle>
                  <CardDescription>
                    Đã hoàn thành <b>{answeredCount}/{exam.length}</b> câu ({progressPercent}%)
                    {remainingSec !== null && schedule?.duration_minutes > 0 && (
                      <span className={`ml-2 inline-block rounded-md px-2 py-0.5 text-xs font-bold tabular-nums ${remainingSec <= 60 ? 'bg-red-100 text-red-700' : 'bg-indigo-100 text-indigo-700'}`}>
                        Còn {fmtClock(remainingSec)}
                      </span>
                    )}
                    {examCode && <span className="ml-2 text-xs text-slate-500">Mã đề {examCode}</span>}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Progress value={progressPercent} />

                  <div className="grid grid-cols-5 gap-2">
                    {exam.map((q, idx) => {
                      const done = isAnsweredQ(q);
                      return (
                        <button
                          key={q.source_index}
                          type="button"
                          disabled={Boolean(submitResult)}
                          onClick={() =>
                            document.getElementById(`question-card-${idx}`)?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'center',
                            })
                          }
                          className={`h-9 rounded-lg border text-xs font-bold transition ${
                            done
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
                <CardFooter className="border-t pt-4">
                  <Button
                    variant="success"
                    size="lg"
                    className="w-full"
                    onClick={handleSubmitExam}
                    disabled={isSubmitting || Boolean(submitResult) || lockState.locked || exam.length === 0}
                  >
                    {submitResult ? 'Đã nộp bài' : isSubmitting ? 'Đang nộp bài...' : 'Nộp Bài Thi'}
                  </Button>
                </CardFooter>
              </Card>

              <Card className="border-emerald-200/80 bg-emerald-50/40">
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                    <Activity className="h-4 w-4 animate-pulse text-emerald-600" />
                    <span>Giám Sát Edge AI Đang Bật</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    Camera 640×480 · Lọc kính mắt · Tín hiệu Heartbeat 2s
                  </p>
                  {telemetry && (
                    <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                      <div className="rounded-lg border bg-white p-1.5">
                        <p className="text-[10px] text-slate-400">FACES</p>
                        <p className="text-xs font-bold text-slate-800">{telemetry.face_count}</p>
                      </div>
                      <div className="rounded-lg border bg-white p-1.5">
                        <p className="text-[10px] text-slate-400">EAR</p>
                        <p className="text-xs font-bold text-slate-800">{telemetry.ear ?? '—'}</p>
                      </div>
                      <div className="rounded-lg border bg-white p-1.5">
                        <p className="text-[10px] text-slate-400">MAR</p>
                        <p className="text-xs font-bold text-slate-800">{telemetry.mar ?? '—'}</p>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>

      <ProctoringMonitor
        socket={socket}
        active={Boolean(student && schedule?.is_open && !(submitResult && schedule?.expired))}
        student={student}
        onViolationTriggered={(alertInfo) => setLastAlert(alertInfo)}
        onTelemetry={(metrics) => setTelemetry(metrics)}
      />

      <ConfirmDialog dialog={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
