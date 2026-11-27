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
import { apiRequest, clearAuthToken, setAuthToken } from '@/lib/api';
import { evaluateFrame } from '@/lib/aiProctoring';
import { createAuthenticatedSocket } from '@/lib/socket';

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
  const [roomInfo, setRoomInfo] = useState({ room_code: 'PHONG1', available_rooms: ['PHONG1', 'PHONG2'] });
  const [selectedRoom, setSelectedRoom] = useState('PHONG1');
  const [sbd, setSbd] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [student, setStudent] = useState(null);
  const [socket, setSocket] = useState(null);
  const [exam, setExam] = useState([]);
  const [answers, setAnswers] = useState({});
  const [examError, setExamError] = useState('');
  const [submitResult, setSubmitResult] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [lockState, setLockState] = useState({ locked: false, reason: '' });
  const [lastAlert, setLastAlert] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [dialog, setDialog] = useState(null);

  useEffect(() => {
    clearAuthToken('student');
    apiRequest('/api/room-info')
      .then((info) => {
        setRoomInfo(info);
        if (info.default_room || info.room_code) {
          setSelectedRoom(info.default_room || info.room_code);
        }
      })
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

    socket.on('force_lock_screen', handleForceLock);
    socket.on('unlock_screen', handleUnlock);
    return () => {
      socket.off('force_lock_screen', handleForceLock);
      socket.off('unlock_screen', handleUnlock);
    };
  }, [socket]);

  useEffect(() => {
    return () => {
      if (socket) socket.disconnect();
    };
  }, [socket]);

  const answeredCount = useMemo(
    () => exam.filter((q) => Boolean(answers[q.source_index])).length,
    [exam, answers]
  );
  const progressPercent = exam.length > 0 ? Math.round((answeredCount / exam.length) * 100) : 0;

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!sbd.trim() || !password) {
      setAuthError('Vui lòng nhập đầy đủ SBD và mật khẩu!');
      return;
    }

    setIsLoggingIn(true);
    try {
      const data = await apiRequest('/api/student/auth', {
        method: 'POST',
        body: { room_code: selectedRoom, student_id: sbd.trim(), password },
      });

      setAuthToken('student', data.token);
      setStudent(data.student);
      setSubmitResult(null);
      setAnswers({});
      setLockState({ locked: false, reason: '' });

      const newSocket = createAuthenticatedSocket(data.token);
      newSocket.on('connect', () => {
        newSocket.emit('join_session', { role: 'student', room_code: data.student.room_code });
      });
      setSocket(newSocket);

      const examRes = await apiRequest(
        `/api/get-exam/${encodeURIComponent(data.student.student_id)}?room=${encodeURIComponent(data.student.room_code)}`,
        { role: 'student' }
      );
      setExam(examRes.exam || []);
      setExamError('');
    } catch (err) {
      setAuthError(err.message || 'Đăng nhập thất bại!');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    if (socket) {
      socket.disconnect();
      setSocket(null);
    }
    clearAuthToken('student');
    setStudent(null);
    setExam([]);
    setAnswers({});
    setSubmitResult(null);
    setLockState({ locked: false, reason: '' });
    setLastAlert(null);
    setPassword('');
    setAuthError('');
  };

  const handleSelectOption = (sourceIndex, optionText) => {
    if (lockState.locked || submitResult) return;
    setAnswers((prev) => ({ ...prev, [sourceIndex]: optionText }));
  };

  const submitExamRequest = async () => {
    if (!student || lockState.locked) return;
    setIsSubmitting(true);
    try {
      const payload = exam.map((q) => ({
        source_index: q.source_index,
        selected_answer: answers[q.source_index] || null,
      }));
      const res = await apiRequest('/api/exam/submit', {
        method: 'POST',
        role: 'student',
        body: { answers: payload },
      });
      setSubmitResult(res.result);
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
                    <p className="mt-1 text-sm font-semibold">Tín hiệu Heartbeat 5s</p>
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
                    Chọn phòng thi và nhập Số báo danh để nhận đề thi ngẫu nhiên.
                  </CardDescription>
                </CardHeader>

                <CardContent className="sm:px-8">
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label>Phòng thi</Label>
                      <Select value={selectedRoom} onValueChange={setSelectedRoom}>
                        <SelectTrigger>
                          <SelectValue placeholder="Chọn phòng thi" />
                        </SelectTrigger>
                        <SelectContent>
                          {(roomInfo.available_rooms || ['PHONG1', 'PHONG2']).map((r) => (
                            <SelectItem key={r} value={r}>
                              {r}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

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

  return (
    <div className="min-h-screen w-full px-4 py-6 sm:px-8">
      {/* Screen Lock Modal */}
      <Dialog open={Boolean(student && lockState.locked)}>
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
          subtitle={`${student.student_class || ''} · ${student.student_school || 'Phòng thi Edge AI'}`}
          roomCode={student.room_code}
          userLabel={`${student.student_name} (${student.student_id})`}
          icon={FileText}
          actions={
            <Button variant="secondary" size="sm" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              Đăng xuất
            </Button>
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
            <div>
              <AlertTitle>Đã nộp bài thi thành công!</AlertTitle>
              <AlertDescription>
                Đã trả lời: <b>{submitResult.answered_count}/{submitResult.total_questions}</b> câu · Số câu đúng:{' '}
                <b>{submitResult.correct_count}/{submitResult.total_questions}</b> · Điểm số:{' '}
                <b className="text-base">{submitResult.score}/10</b>
              </AlertDescription>
            </div>
          </Alert>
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
                const isAnswered = Boolean(answers[q.source_index]);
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
                        {q.question}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {q.options.map((opt, optIdx) => {
                        const isChecked = answers[q.source_index] === opt;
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
                              type="radio"
                              name={`question_${q.source_index}`}
                              value={opt}
                              checked={isChecked}
                              disabled={Boolean(submitResult) || lockState.locked}
                              onChange={() => handleSelectOption(q.source_index, opt)}
                              className="h-4 w-4 accent-indigo-600"
                            />
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-600">
                              {String.fromCharCode(65 + optIdx)}
                            </span>
                            <span>{opt}</span>
                          </label>
                        );
                      })}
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
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Progress value={progressPercent} />

                  <div className="grid grid-cols-5 gap-2">
                    {exam.map((q, idx) => {
                      const done = Boolean(answers[q.source_index]);
                      return (
                        <button
                          key={q.source_index}
                          type="button"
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
                    Camera 640×480 · Lọc kính mắt · Tín hiệu Heartbeat 5s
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
        active={Boolean(student && !submitResult && !lockState.locked)}
        student={student}
        onViolationTriggered={(alertInfo) => setLastAlert(alertInfo)}
        onTelemetry={(metrics) => setTelemetry(metrics)}
      />

      <ConfirmDialog dialog={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
