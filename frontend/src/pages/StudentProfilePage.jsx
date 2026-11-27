import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Lock, Unlock, User } from 'lucide-react';
import { AppHeader } from '@/components/shared/AppHeader';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { ViolationTable } from '@/components/shared/ViolationTable';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiRequest, getAuthToken } from '@/lib/api';
import { formatVietnamTime } from '@/lib/format';
import { createAuthenticatedSocket } from '@/lib/socket';

export default function StudentProfilePage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const studentId = id || searchParams.get('id') || '';
  const roomCode = (searchParams.get('room') || 'PHONG1').toUpperCase();

  const [student, setStudent] = useState(null);
  const [logs, setLogs] = useState([]);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null);

  const loadProfile = async () => {
    try {
      const data = await apiRequest(
        `/api/student/${encodeURIComponent(studentId)}?room=${encodeURIComponent(roomCode)}`,
        { role: 'admin' }
      );
      setStudent(data.student);
      setLogs(data.logs || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Vui lòng đăng nhập Giám thị tại Dashboard để xem hồ sơ thí sinh.');
    }
  };

  useEffect(() => {
    if (!studentId) return undefined;
    loadProfile();

    const token = getAuthToken('admin');
    if (!token) return undefined;

    const socket = createAuthenticatedSocket(token);
    socket.on('connect', () => {
      socket.emit('join_session', {
        role: 'admin',
        room_code: roomCode,
        watch_student_id: studentId,
      });
    });

    socket.on('personal_violation_alert', (log) => {
      setLogs((prev) => [log, ...prev]);
    });

    return () => socket.disconnect();
  }, [studentId, roomCode]);

  const handleToggleLock = () => {
    if (!student) return;
    const nextLocked = !student.is_locked;
    setDialog({
      mode: 'confirm',
      variant: nextLocked ? 'destructive' : 'success',
      title: nextLocked ? `Khóa bài thi của ${student.student_id}?` : `Mở khóa bài thi cho ${student.student_id}?`,
      description: nextLocked
        ? 'Thí sinh sẽ bị chặn làm bài ngay lập tức cho tới khi được mở khóa.'
        : 'Thí sinh sẽ được phép tiếp tục làm bài thi.',
      confirmText: nextLocked ? 'Khóa bài thi' : 'Mở khóa',
      onConfirm: async () => {
        try {
          const res = await apiRequest(`/api/students/${encodeURIComponent(student.student_id)}/lock`, {
            method: 'POST',
            role: 'admin',
            body: {
              room_code: roomCode,
              locked: nextLocked,
              reason: nextLocked ? 'Giám thị khóa từ hồ sơ thí sinh.' : '',
            },
          });
          setStudent(res.student);
        } catch (err) {
          setDialog({
            mode: 'alert',
            variant: 'destructive',
            title: 'Lỗi cập nhật trạng thái',
            description: err.message,
          });
        }
      },
    });
  };

  return (
    <div className="min-h-screen w-full space-y-5 px-4 py-6 sm:px-8">
      <AppHeader
        title="Hồ Sơ Giám Sát Thí Sinh"
        subtitle={`Chi tiết lịch sử vi phạm và bằng chứng — SBD ${studentId}`}
        roomCode={roomCode}
        icon={User}
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link to="/admin">
              <ArrowLeft className="h-4 w-4" />
              Quay lại Dashboard
            </Link>
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive">
          <AlertDescription className="flex items-center justify-between gap-4">
            <span>{error}</span>
            <Button size="sm" variant="outline" asChild>
              <Link to="/admin">Đăng nhập Giám thị</Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {student && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-blue-600 text-2xl font-extrabold text-white shadow-md">
                {(student.student_name || '?').charAt(0).toUpperCase()}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-extrabold text-slate-900">{student.student_name}</h2>
                  <StatusBadge status={student.status} />
                </div>
                <p className="text-sm text-slate-600">
                  <b>SBD:</b> {student.student_id} · <b>Lớp:</b> {student.student_class || '—'} ·{' '}
                  <b>Trường:</b> {student.student_school || '—'}
                </p>
                <p className="text-xs text-slate-500">
                  Vào thi: {formatVietnamTime(student.login_time) || 'Chưa vào thi'} · Số lần vi phạm:{' '}
                  <b className="text-amber-700">{logs.length}</b>
                  {student.exam_result?.submitted_at && (
                    <>
                      {' '}
                      · Điểm: <b className="text-emerald-700">{student.exam_result.score}/10</b>
                    </>
                  )}
                </p>
              </div>
            </div>

            {student.login_time && (
              <Button variant={student.is_locked ? 'success' : 'destructive'} onClick={handleToggleLock}>
                {student.is_locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                {student.is_locked ? 'Mở khóa bài thi' : 'Khóa bài thi'}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Nhật Ký Vi Phạm Cá Nhân ({logs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <ViolationTable
            logs={logs}
            showStudentColumn={false}
            emptyMessage="Tuyệt vời! Thí sinh này chưa có ghi nhận vi phạm nào."
          />
        </CardContent>
      </Card>

      <ConfirmDialog dialog={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
