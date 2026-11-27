import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Building2,
  ClipboardList,
  Download,
  Eye,
  EyeOff,
  FileQuestion,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  Unlock,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { QuestionBankManager } from '@/components/admin/QuestionBankManager';
import { RoomManager } from '@/components/admin/RoomManager';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { RoomPill } from '@/components/shared/RoomPill';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { ViolationTable } from '@/components/shared/ViolationTable';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  apiRequest,
  clearAuthToken,
  downloadAuthenticatedFile,
  getAuthToken,
  setAuthToken,
} from '@/lib/api';
import { formatVietnamTime } from '@/lib/format';
import { createAuthenticatedSocket } from '@/lib/socket';

function StatCard({ title, value, icon: Icon, tone = 'text-indigo-600 bg-indigo-50' }) {
  return (
    <Card className="border-slate-200/80 shadow-sm">
      <CardContent className="flex items-center justify-between p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</p>
          <p className="mt-1.5 text-2xl font-extrabold text-slate-900">{value}</p>
        </div>
        <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${tone}`}>
          <Icon className="h-5 w-5" />
        </div>
      </CardContent>
    </Card>
  );
}

export default function AdminDashboardPage() {
  const [roomInfo, setRoomInfo] = useState({ room_code: 'PHONG1', available_rooms: ['PHONG1', 'PHONG2'] });
  const [selectedRoom, setSelectedRoom] = useState('PHONG1');

  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(getAuthToken('admin')));
  const [adminUser, setAdminUser] = useState(sessionStorage.getItem('focusguard_admin_user') || 'admin');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [activeNav, setActiveNav] = useState('logs'); // logs | students | questions | accounts | rooms
  const [logs, setLogs] = useState([]);
  const [students, setStudents] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [newestLogId, setNewestLogId] = useState(null);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [dialog, setDialog] = useState(null);

  const [newAcc, setNewAcc] = useState({
    student_id: '',
    password: '',
    student_name: '',
    student_class: '12A1',
    student_school: 'THPT Hải Lăng',
  });

  const loadRoomInfo = useCallback(async () => {
    try {
      const info = await apiRequest('/api/room-info');
      setRoomInfo(info);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadRoomInfo();
  }, [loadRoomInfo]);

  const loadAllData = useCallback(
    async (room = selectedRoom) => {
      if (!getAuthToken('admin')) return;
      try {
        const [logsRes, studentsRes, accountsRes, questionsRes] = await Promise.all([
          apiRequest(`/api/logs?room=${encodeURIComponent(room)}`, { role: 'admin' }),
          apiRequest(`/api/students?room=${encodeURIComponent(room)}`, { role: 'admin' }),
          apiRequest(`/api/accounts?room=${encodeURIComponent(room)}`, { role: 'admin' }),
          apiRequest(`/api/questions?room=${encodeURIComponent(room)}`, { role: 'admin' }),
        ]);
        setLogs(Array.isArray(logsRes) ? logsRes : []);
        setStudents(Array.isArray(studentsRes) ? studentsRes : []);
        setAccounts(accountsRes.accounts || []);
        setQuestions(questionsRes.questions || []);
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          clearAuthToken('admin');
          setIsAuthenticated(false);
        }
      }
    },
    [selectedRoom]
  );

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    loadAllData(selectedRoom);

    const token = getAuthToken('admin');
    const socket = createAuthenticatedSocket(token);

    socket.on('connect', () => {
      socket.emit('join_session', { role: 'admin', room_code: selectedRoom });
    });

    socket.on('new_violation_alert', (log) => {
      setLogs((prev) => [log, ...prev]);
      setNewestLogId(log._id || 'LATEST');
    });

    socket.on('update_students_list', () => {
      apiRequest(`/api/students?room=${encodeURIComponent(selectedRoom)}`, { role: 'admin' })
        .then((data) => setStudents(Array.isArray(data) ? data : []))
        .catch(() => {});
    });

    socket.on('excel_reset_success', () => setLogs([]));
    socket.on('data_reset_success', () => {
      setLogs([]);
      setStudents([]);
    });

    return () => socket.disconnect();
  }, [isAuthenticated, selectedRoom, loadAllData]);

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    try {
      const data = await apiRequest('/api/admin/login', {
        method: 'POST',
        body: { username, password, room_code: selectedRoom },
      });
      setAuthToken('admin', data.token);
      sessionStorage.setItem('focusguard_admin_user', data.username);
      setAdminUser(data.username);
      setIsAuthenticated(true);
      setPassword('');
    } catch (err) {
      setLoginError(err.message || 'Đăng nhập thất bại!');
    }
  };

  const handleLogout = () => {
    clearAuthToken('admin');
    sessionStorage.removeItem('focusguard_admin_user');
    setIsAuthenticated(false);
    setLogs([]);
    setStudents([]);
  };

  const showErrorDialog = (title, description) => {
    setDialog({ mode: 'alert', variant: 'destructive', title, description });
  };

  const handleToggleLock = (student) => {
    const nextLocked = !student.is_locked;
    setDialog({
      mode: 'confirm',
      variant: nextLocked ? 'destructive' : 'success',
      title: nextLocked ? `Khóa bài thi của ${student.student_id}?` : `Mở khóa bài thi cho ${student.student_id}?`,
      description: nextLocked
        ? 'Thí sinh sẽ bị khóa màn hình làm bài ngay lập tức.'
        : 'Thí sinh sẽ được phép tiếp tục làm bài thi.',
      confirmText: nextLocked ? 'Khóa bài thi' : 'Mở khóa',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/students/${encodeURIComponent(student.student_id)}/lock`, {
            method: 'POST',
            role: 'admin',
            body: {
              room_code: selectedRoom,
              locked: nextLocked,
              reason: nextLocked ? 'Giám thị chủ động khóa màn hình bài thi.' : '',
            },
          });
          loadAllData(selectedRoom);
        } catch (err) {
          showErrorDialog('Lỗi cập nhật trạng thái', err.message);
        }
      },
    });
  };

  const handleExportExcel = async () => {
    try {
      await downloadAuthenticatedFile(
        `/api/export-excel?room=${encodeURIComponent(selectedRoom)}`,
        `FocusGuard_${selectedRoom}_Report.xlsx`,
        'admin'
      );
    } catch (err) {
      showErrorDialog('Không thể xuất file Excel', err.message);
    }
  };

  const handleResetExcel = () => {
    setDialog({
      mode: 'confirm',
      variant: 'destructive',
      title: `Xóa nhật ký vi phạm phòng ${selectedRoom}?`,
      description: 'Toàn bộ nhật ký vi phạm và ảnh bằng chứng của phòng này sẽ bị xóa vĩnh viễn.',
      confirmText: 'Xóa nhật ký',
      onConfirm: async () => {
        try {
          const res = await apiRequest('/api/reset-excel', {
            method: 'POST',
            role: 'admin',
            body: { room_code: selectedRoom },
          });
          setFeedbackMsg(res.message);
          loadAllData(selectedRoom);
        } catch (err) {
          showErrorDialog('Lỗi xóa nhật ký', err.message);
        }
      },
    });
  };

  const handleResetData = () => {
    setDialog({
      mode: 'confirm',
      variant: 'destructive',
      title: `Reset phiên thi phòng ${selectedRoom}?`,
      description: 'Toàn bộ danh sách thí sinh đang thi và nhật ký vi phạm sẽ bị xóa (giữ nguyên tài khoản và bộ đề).',
      confirmText: 'Reset phiên',
      onConfirm: async () => {
        try {
          const res = await apiRequest('/api/reset-data', {
            method: 'POST',
            role: 'admin',
            body: { room_code: selectedRoom },
          });
          setFeedbackMsg(res.message);
          loadAllData(selectedRoom);
        } catch (err) {
          showErrorDialog('Lỗi reset phiên thi', err.message);
        }
      },
    });
  };

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/accounts', {
        method: 'POST',
        role: 'admin',
        body: { ...newAcc, room_code: selectedRoom },
      });
      setFeedbackMsg(res.message);
      setNewAcc({ ...newAcc, student_id: '', password: '', student_name: '' });
      loadAllData(selectedRoom);
      loadRoomInfo();
    } catch (err) {
      showErrorDialog('Lỗi lưu tài khoản', err.message);
    }
  };

  const handleDeleteAccount = (studentId) => {
    setDialog({
      mode: 'confirm',
      variant: 'destructive',
      title: `Xóa tài khoản ${studentId}?`,
      description: `Tài khoản ${studentId} sẽ bị xóa khỏi phòng ${selectedRoom} và không thể đăng nhập lại.`,
      confirmText: 'Xóa tài khoản',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/accounts/${encodeURIComponent(studentId)}?room=${encodeURIComponent(selectedRoom)}`, {
            method: 'DELETE',
            role: 'admin',
          });
          loadAllData(selectedRoom);
        } catch (err) {
          showErrorDialog('Lỗi xóa tài khoản', err.message);
        }
      },
    });
  };

  const filteredLogs = useMemo(() => {
    const kw = searchQuery.trim().toLowerCase();
    if (!kw) return logs;
    return logs.filter(
      (l) =>
        (l.student_name || '').toLowerCase().includes(kw) ||
        (l.student_id || '').toLowerCase().includes(kw) ||
        (l.violation_type || '').toLowerCase().includes(kw)
    );
  }, [logs, searchQuery]);

  const stats = useMemo(() => {
    const lockedOrLost = students.filter((s) => s.status === 'locked' || s.status === 'heartbeat_lost').length;
    const submitted = students.filter((s) => s.status === 'submitted').length;
    return {
      totalStudents: students.length,
      totalLogs: logs.length,
      alerts: lockedOrLost,
      submitted,
    };
  }, [students, logs]);

  // Dedicated /admin Login Screen
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-4">
          <div className="text-center text-white space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 shadow-lg shadow-indigo-500/30">
              <Shield className="h-7 w-7" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight">FocusGuard Admin</h1>
            <p className="text-sm text-slate-300">Bảng điều khiển Giám thị & Quản lý Ngân hàng đề</p>
          </div>

          <Card className="border-slate-700/60 bg-white shadow-2xl">
            <CardHeader className="pb-4">
              <CardTitle className="text-lg">Đăng Nhập Quản Trị</CardTitle>
              <CardDescription>Xác thực quyền Giám thị để truy cập dữ liệu phòng thi.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAdminLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Phòng giám sát mặc định</Label>
                  <Select value={selectedRoom} onValueChange={setSelectedRoom}>
                    <SelectTrigger>
                      <SelectValue />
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
                  <Label htmlFor="admin-user">Tên đăng nhập</Label>
                  <Input id="admin-user" value={username} onChange={(e) => setUsername(e.target.value)} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="admin-pass">Mật khẩu giám thị</Label>
                  <div className="relative">
                    <Input
                      id="admin-pass"
                      type={showPass ? 'text' : 'password'}
                      placeholder="Nhập mật khẩu quản trị"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {loginError && (
                  <Alert variant="destructive" className="py-2.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <AlertDescription>{loginError}</AlertDescription>
                  </Alert>
                )}

                <Button type="submit" className="w-full bg-slate-900 hover:bg-slate-800" size="lg">
                  Đăng Nhập Vào Hệ Thống
                </Button>

                <div className="flex items-center justify-end pt-2 text-xs text-slate-500">
                  <Link to="/" className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline">
                    <ArrowLeft className="h-3.5 w-3.5" /> Về Phòng Thi
                  </Link>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const navItems = [
    { id: 'logs', label: 'Nhật ký vi phạm', count: logs.length, icon: ClipboardList },
    { id: 'students', label: 'Thí sinh phòng thi', count: students.length, icon: Users },
    { id: 'questions', label: 'Bộ đề & Import', count: questions.length, icon: FileQuestion },
    { id: 'accounts', label: 'Tài khoản thí sinh', count: accounts.length, icon: UserCog },
    { id: 'rooms', label: 'Quản lý phòng thi', count: (roomInfo.available_rooms || []).length, icon: Building2 },
  ];

  return (
    <div className="min-h-screen w-full bg-slate-100/70">
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        {/* Left Sidebar */}
        <aside className="w-full shrink-0 border-b bg-slate-900 p-5 text-white lg:sticky lg:top-0 lg:h-screen lg:w-72 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <div className="flex items-center gap-3 pb-6 border-b border-slate-800">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight">FocusGuard Admin</h1>
              <p className="text-xs text-slate-400">Giám thị: {adminUser}</p>
            </div>
          </div>

          {/* Clean Room Switcher */}
          <div className="mt-5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Phòng thi đang quản lý</p>
            <Select value={selectedRoom} onValueChange={setSelectedRoom}>
              <SelectTrigger className="w-full border-slate-700 bg-slate-800 text-white">
                <SelectValue />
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

          {/* Sidebar Navigation */}
          <nav className="mt-6 grid grid-cols-2 gap-1.5 lg:grid-cols-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  <Badge
                    variant="secondary"
                    className={active ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'}
                  >
                    {item.count}
                  </Badge>
                </button>
              );
            })}
          </nav>

          <div className="mt-8 space-y-2 border-t border-slate-800 pt-5">
            <Button variant="outline" size="sm" className="w-full border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700" asChild>
              <Link to="/">Mở Cổng Thí Sinh</Link>
            </Button>
            <Button variant="destructive" size="sm" className="w-full" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              Đăng xuất Admin
            </Button>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="min-w-0 flex-1 space-y-6 p-5 sm:p-7">
          {/* Top Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white px-6 py-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-extrabold text-slate-900">
                {navItems.find((n) => n.id === activeNav)?.label}
              </h2>
              <RoomPill roomCode={selectedRoom} />
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                Realtime Active
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="success" size="sm" onClick={handleExportExcel}>
                <Download className="h-4 w-4" />
                Xuất Excel (.xlsx)
              </Button>
              <Button variant="warning" size="sm" onClick={handleResetExcel}>
                Xóa Nhật Ký
              </Button>
              <Button variant="outline" size="sm" onClick={() => loadAllData(selectedRoom)}>
                <RefreshCw className="h-4 w-4" />
                Tải lại
              </Button>
              <Button variant="destructive" size="sm" onClick={handleResetData}>
                <RotateCcw className="h-4 w-4" />
                Reset Phiên
              </Button>
            </div>
          </div>

          {feedbackMsg && (
            <Alert variant="success" className="justify-between">
              <AlertDescription>{feedbackMsg}</AlertDescription>
              <button onClick={() => setFeedbackMsg('')} className="text-xs font-bold underline">
                Đóng
              </button>
            </Alert>
          )}

          {/* KPI Summary Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard title="Thí sinh tham gia" value={stats.totalStudents} icon={Users} />
            <StatCard
              title="Tổng lượt vi phạm"
              value={stats.totalLogs}
              icon={AlertTriangle}
              tone="text-amber-700 bg-amber-50"
            />
            <StatCard
              title="Khóa / Mất tín hiệu"
              value={stats.alerts}
              icon={Lock}
              tone="text-red-600 bg-red-50"
            />
            <StatCard
              title="Đã nộp bài"
              value={stats.submitted}
              icon={BookOpen}
              tone="text-emerald-700 bg-emerald-50"
            />
          </div>

          {/* Section 1: Violation Logs */}
          {activeNav === 'logs' && (
            <Card>
              <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Nhật Ký Vi Phạm Thời Gian Thực</CardTitle>
                  <CardDescription>
                    Ảnh bằng chứng lưu dạng .jpg nén nội bộ trên ổ đĩa, chỉ lưu đường dẫn trong MongoDB.
                  </CardDescription>
                </div>
                <div className="relative w-full sm:w-80">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    className="pl-9"
                    placeholder="Tìm theo Họ tên, SBD hoặc loại lỗi..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </CardHeader>
              <CardContent>
                <ViolationTable logs={filteredLogs} showStudentColumn newestId={newestLogId} />
              </CardContent>
            </Card>
          )}

          {/* Section 2: Active Students & Lock/Unlock */}
          {activeNav === 'students' && (
            <Card>
              <CardHeader>
                <CardTitle>Danh Sách Thí Sinh & Điều Khiển Khóa Màn Hình</CardTitle>
                <CardDescription>
                  Tự động cảnh báo nếu mất Heartbeat 15s hoặc tự động khóa khi chạm ngưỡng vi phạm.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Mã SBD</TableHead>
                      <TableHead>Họ và Tên</TableHead>
                      <TableHead>Lớp / Trường</TableHead>
                      <TableHead>Giờ Vào Thi</TableHead>
                      <TableHead>Vi Phạm</TableHead>
                      <TableHead>Trạng Thái</TableHead>
                      <TableHead>Điểm</TableHead>
                      <TableHead>Thao Tác</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="py-10 text-center text-slate-500">
                          Chưa có thí sinh nào đăng nhập vào phòng {selectedRoom}.
                        </TableCell>
                      </TableRow>
                    ) : (
                      students.map((s) => (
                        <TableRow key={s._id || s.student_id}>
                          <TableCell className="font-bold">
                            <Link
                              to={`/student-profile/${encodeURIComponent(s.student_id)}?room=${encodeURIComponent(selectedRoom)}`}
                              className="text-indigo-600 hover:underline"
                            >
                              {s.student_id}
                            </Link>
                          </TableCell>
                          <TableCell className="font-medium">{s.student_name}</TableCell>
                          <TableCell className="text-slate-600">
                            {s.student_class} · {s.student_school}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-slate-600">
                            {formatVietnamTime(s.login_time)}
                          </TableCell>
                          <TableCell className="font-bold text-amber-700">{s.violation_count || 0}</TableCell>
                          <TableCell>
                            <StatusBadge status={s.status} />
                          </TableCell>
                          <TableCell className="font-semibold">
                            {s.exam_result?.submitted_at ? `${s.exam_result.score}/10` : '—'}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                variant={s.is_locked ? 'success' : 'destructive'}
                                onClick={() => handleToggleLock(s)}
                              >
                                {s.is_locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                                {s.is_locked ? 'Mở khóa' : 'Khóa'}
                              </Button>
                              <Button size="sm" variant="outline" asChild>
                                <Link
                                  to={`/student-profile/${encodeURIComponent(s.student_id)}?room=${encodeURIComponent(selectedRoom)}`}
                                >
                                  Hồ sơ
                                </Link>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* Section 3: Question Bank & Excel/JSON Import */}
          {activeNav === 'questions' && (
            <QuestionBankManager
              roomCode={selectedRoom}
              questions={questions}
              onQuestionsUpdated={() => loadAllData(selectedRoom)}
              onNotify={(msg) => setFeedbackMsg(msg)}
              openDialog={setDialog}
            />
          )}

          {/* Section 5: Room Management */}
          {activeNav === 'rooms' && (
            <RoomManager
              rooms={roomInfo.available_rooms || ['PHONG1', 'PHONG2']}
              selectedRoom={selectedRoom}
              onSelectRoom={setSelectedRoom}
              onRoomsChanged={(nextRooms) =>
                setRoomInfo((prev) => ({ ...prev, available_rooms: nextRooms }))
              }
              onNotify={(msg) => setFeedbackMsg(msg)}
              openDialog={setDialog}
            />
          )}

          {/* Section 4: Accounts Management */}
          {activeNav === 'accounts' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-4 h-fit">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <UserPlus className="h-5 w-5 text-indigo-600" />
                    Thêm / Cập Nhật Thí Sinh
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleCreateAccount} className="space-y-3">
                    <div>
                      <Label>Mã SBD</Label>
                      <Input
                        required
                        placeholder="VD: P1-11"
                        value={newAcc.student_id}
                        onChange={(e) => setNewAcc({ ...newAcc, student_id: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Mật khẩu</Label>
                      <Input
                        required
                        type="password"
                        placeholder="Mật khẩu đăng nhập"
                        value={newAcc.password}
                        onChange={(e) => setNewAcc({ ...newAcc, password: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Họ và tên</Label>
                      <Input
                        required
                        placeholder="Nguyễn Văn B"
                        value={newAcc.student_name}
                        onChange={(e) => setNewAcc({ ...newAcc, student_name: e.target.value })}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label>Lớp</Label>
                        <Input
                          value={newAcc.student_class}
                          onChange={(e) => setNewAcc({ ...newAcc, student_class: e.target.value })}
                        />
                      </div>
                      <div>
                        <Label>Trường</Label>
                        <Input
                          value={newAcc.student_school}
                          onChange={(e) => setNewAcc({ ...newAcc, student_school: e.target.value })}
                        />
                      </div>
                    </div>
                    <Button type="submit" className="w-full">
                      Lưu tài khoản vào {selectedRoom}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card className="lg:col-span-8">
                <CardHeader>
                  <CardTitle>Tài Khoản Thí Sinh Phòng {selectedRoom} ({accounts.length})</CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>SBD</TableHead>
                        <TableHead>Họ và Tên</TableHead>
                        <TableHead>Lớp</TableHead>
                        <TableHead>Trường</TableHead>
                        <TableHead>Xóa</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {accounts.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="py-8 text-center text-slate-500">
                            Chưa có tài khoản thí sinh nào trong phòng {selectedRoom}.
                          </TableCell>
                        </TableRow>
                      ) : (
                        accounts.map((acc) => (
                          <TableRow key={acc._id || acc.student_id}>
                            <TableCell className="font-bold">{acc.student_id}</TableCell>
                            <TableCell>{acc.student_name}</TableCell>
                            <TableCell>{acc.student_class}</TableCell>
                            <TableCell>{acc.student_school}</TableCell>
                            <TableCell>
                              <Button size="icon" variant="ghost" onClick={() => handleDeleteAccount(acc.student_id)}>
                                <Trash2 className="h-4 w-4 text-red-500" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>
          )}
        </main>
      </div>

      <ConfirmDialog dialog={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
