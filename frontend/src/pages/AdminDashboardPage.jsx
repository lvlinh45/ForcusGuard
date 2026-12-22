import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Building2,
  Plus,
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
  ShieldOff,
  Trash2,
  Unlock,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { QuestionBankManager } from '@/components/admin/QuestionBankManager';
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

// Quyền theo vai trò — quản trị viên giữ cấu hình; giám thị chỉ giám sát/giải phóng.
const ROLE_NAV = {
  // Quản trị viên: chỉ quản lý phòng thi/địa điểm và tài khoản giám thị.
  admin: ['rooms'],
  // Giám thị: nghiệp vụ của phòng được gán (không thấy chức năng quản trị).
  proctor: ['logs', 'students', 'questions', 'accounts'],
};
const ALL_NAV = ['rooms', 'logs', 'students', 'questions', 'accounts'];

function readRole() {
  try {
    const token = getAuthToken('admin');
    if (!token) return '';
    const payload = JSON.parse(atob(token.split('.')[1] || ''));
    return payload.role === 'proctor' ? 'proctor' : payload.role === 'admin' ? 'admin' : '';
  } catch {
    return '';
  }
}

function readRoom() {
  try {
    const token = getAuthToken('admin');
    if (!token) return '';
    return JSON.parse(atob(token.split('.')[1] || '')).room_code || '';
  } catch { return ''; }
}

function allowedNav(role, nav) {
  const list = ROLE_NAV[role] || ROLE_NAV.admin;
  return list.includes(nav) ? nav : list[0];
}

export default function AdminDashboardPage() {
  const [roomInfo, setRoomInfo] = useState({ room_code: 'PHONG1', available_rooms: ['PHONG1'] });
  const [selectedRoom, setSelectedRoom] = useState(() => readRoom() || 'PHONG1');
  const [schedule, setSchedule] = useState(null);
  const [scheduleDraft, setScheduleDraft] = useState({ start_at: '', duration_minutes: 30 });
  // Đồng hồ hiển thị theo giờ máy chủ (Việt Nam), không phụ thuộc đồng hồ máy admin.
  const clockSkewRef = useRef(0);
  const [, setClockTick] = useState(0);

  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(getAuthToken('admin')));
  const [adminUser, setAdminUser] = useState(sessionStorage.getItem('focusguard_admin_user') || 'admin');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [role, setRole] = useState(readRole);
  const [roomLabel, setRoomLabel] = useState(sessionStorage.getItem('focusguard_room_label') || '');

  // Giữ nguyên tab đang xem khi tải lại trang — nhưng chỉ những tab được phép của vai trò hiện tại.
  const [activeNav, setActiveNavState] = useState(() => {
    const saved = localStorage.getItem('focusguard_admin_nav');
    const nav = ALL_NAV.includes(saved) ? saved : 'logs';
    return allowedNav(readRole(), nav);
  });
  const setActiveNav = (nav) => {
    const next = allowedNav(role, nav);
    setActiveNavState(next);
    try {
      localStorage.setItem('focusguard_admin_nav', next);
    } catch {
      // bỏ qua
    }
  };
  const [logs, setLogs] = useState([]);
  const [students, setStudents] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [questionCount, setQuestionCount] = useState(0);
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

  // Tài khoản quản trị viên / giám thị + địa điểm thi (chỉ quản trị viên)
  const [staffAccounts, setStaffAccounts] = useState([]);
  const [newStaff, setNewStaff] = useState({ username: '', password: '', display_name: '', role: 'proctor', room_code: '' });
  const [venueName, setVenueName] = useState('THPT Hải Lăng');
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [rooms, setRooms] = useState([]);

  const loadStaffAccounts = useCallback(async () => {
    if (role !== 'admin' || !getAuthToken('admin')) return;
    try {
      const [res, roomRes] = await Promise.all([
        apiRequest('/api/admin/accounts', { role: 'admin' }),
        apiRequest('/api/rooms', { role: 'admin' }),
      ]);
      setStaffAccounts(res.accounts || []);
      setRooms(roomRes.rooms || []);
      if (!newStaff.room_code && roomRes.rooms?.length) {
        setNewStaff((prev) => ({ ...prev, room_code: roomRes.rooms[0].room_code }));
      }
    } catch { /* ignore */ }
  }, [role]);

  const handleCreateRoom = async () => {
    const number = Number(newRoomNumber);
    if (!venueName.trim()) return showErrorDialog('Thiếu địa điểm', 'Nhập tên trường / địa điểm thi.');
    if (!number) return showErrorDialog('Thiếu số phòng', 'Nhập số phòng cần tạo (VD: 3).');
    try {
      // Máy chủ tự đặt mã phòng duy nhất: cùng số phòng ở địa điểm khác vẫn tạo được.
      const res = await apiRequest('/api/rooms', {
        method: 'POST', role: 'admin',
        body: { venue_name: venueName.trim(), room_number: number },
      });
      const roomCode = res.room_code;
      setFeedbackMsg(res.message || `Đã tạo ${roomCode}`);
      setNewRoomNumber('');
      setSelectedRoom(roomCode);
      loadStaffAccounts();
      loadRoomInfo();
    } catch (err) { showErrorDialog('Lỗi tạo phòng', err.message); }
  };

  const handleDeleteRoom = (roomCode) => {
    setDialog({
      mode: 'confirm', variant: 'destructive',
      title: `Xóa phòng ${roomCode}?`,
      description: 'Phòng ngừng hoạt động ngay: giám thị và thí sinh của phòng bị đăng xuất, không đăng nhập lại được. Dữ liệu giữ lại để đối soát.',
      confirmText: 'Xóa phòng',
      onConfirm: async () => {
        try {
          const res = await apiRequest(`/api/rooms/${encodeURIComponent(roomCode)}`, { method: 'DELETE', role: 'admin' });
          setFeedbackMsg(res.message || `Đã xóa ${roomCode}`);
          if (selectedRoom === roomCode) setSelectedRoom(res.available_rooms?.[0] || '');
          loadStaffAccounts();
          loadRoomInfo();
        } catch (err) { showErrorDialog('Lỗi xóa phòng', err.message); }
      },
    });
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/admin/accounts', {
        method: 'POST', role: 'admin',
        body: { ...newStaff, room_code: newStaff.role === 'proctor' ? newStaff.room_code : undefined },
      });
      setFeedbackMsg(res.message || 'Đã tạo tài khoản.');
      setNewStaff({ username: '', password: '', display_name: '', role: 'proctor', room_code: rooms[0]?.room_code || '' });
      loadStaffAccounts();
    } catch (err) { showErrorDialog('Lỗi tạo tài khoản', err.message); }
  };

  const handleDeleteStaff = (username) => {
    setDialog({
      mode: 'confirm', variant: 'destructive',
      title: `Xóa tài khoản ${username}?`,
      description: 'Tài khoản này sẽ không thể đăng nhập nữa.',
      confirmText: 'Xóa tài khoản',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/admin/accounts/${encodeURIComponent(username)}`, { method: 'DELETE', role: 'admin' });
          loadStaffAccounts();
        } catch (err) { showErrorDialog('Lỗi xóa tài khoản', err.message); }
      },
    });
  };

  useEffect(() => {
    if (isAuthenticated && role === 'admin') loadStaffAccounts();
  }, [isAuthenticated, role, loadStaffAccounts]);

  const loadRoomInfo = useCallback(async () => {
    try {
      const info = await apiRequest('/api/room-info');
      setRoomInfo(info);
      setVenueName(info.venue_name || '');
      // Giám thị bị khóa vào phòng trong token; admin xem danh sách phòng.
      if (role !== 'proctor' && (info.default_room || info.room_code)) setSelectedRoom(info.default_room || info.room_code);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadRoomInfo();
  }, [loadRoomInfo]);

  const loadSchedule = useCallback(async () => {
    try {
      const data = await apiRequest('/api/exam/schedule', { role: 'admin' });
      if (Number.isFinite(Number(data.server_now))) clockSkewRef.current = Number(data.server_now) - Date.now();
      setSchedule(data);
      if (data.start_at) setScheduleDraft({ start_at: data.start_at, duration_minutes: data.duration_minutes });
      else setScheduleDraft((prev) => ({ ...prev, duration_minutes: data.duration_minutes }));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && role === 'proctor') loadSchedule();
  }, [isAuthenticated, role, loadSchedule]);

  useEffect(() => {
    if (!isAuthenticated || role !== 'proctor') return undefined;
    const id = setInterval(() => setClockTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [isAuthenticated, role]);

  const handleSaveSchedule = async () => {
    try {
      await apiRequest('/api/exam/schedule', {
        method: 'POST',
        role: 'admin',
        body: { start_at: scheduleDraft.start_at, duration_minutes: Number(scheduleDraft.duration_minutes) || 0 },
      });
      setFeedbackMsg('Đã lưu thời gian bắt đầu và thời gian làm bài.');
      await loadSchedule();
    } catch (err) {
      setFeedbackMsg(err.message || 'Không lưu được lịch thi.');
    }
  };

  const loadAllData = useCallback(
    async (room = selectedRoom) => {
      if (!getAuthToken('admin')) return;
      if (role === 'admin') { loadStaffAccounts(); return; }
      try {
        // Giám thị không có quyền đọc tài khoản/bộ đề: chỉ gọi những API đúng vai trò.
        const canManage = role === 'proctor'; // giám thị quản lý đề và tài khoản thí sinh của phòng
        const [logsRes, studentsRes, accountsRes, questionsRes] = await Promise.all([
          apiRequest(`/api/logs?room=${encodeURIComponent(room)}`, { role: 'admin' }),
          apiRequest(`/api/students?room=${encodeURIComponent(room)}`, { role: 'admin' }),
          canManage ? apiRequest(`/api/accounts?room=${encodeURIComponent(room)}`, { role: 'admin' }).catch(() => null) : Promise.resolve(null),
          canManage ? apiRequest(`/api/questions?room=${encodeURIComponent(room)}`, { role: 'admin' }).catch(() => null) : Promise.resolve(null),
        ]);
        setLogs(Array.isArray(logsRes) ? logsRes : []);
        setStudents(Array.isArray(studentsRes) ? studentsRes : []);
        setAccounts(accountsRes?.accounts || []);
        setQuestionCount(Number(questionsRes?.count || 0));
      } catch (err) {
        if (err.status === 401) {
          clearAuthToken('admin');
          setIsAuthenticated(false);
        } else if (err.status === 403) {
          setFeedbackMsg('Tài khoản không có quyền cho thao tác này.');
        }
      }
    },
    [selectedRoom, role]
  );


  // Đồng bộ ngay danh sách thí sinh + nhật ký vi phạm (dùng cho nút Tải lại và bộ hẹn giờ)
  const syncStudentsAndLogs = useCallback(
    async ({ silent = true } = {}) => {
      if (!getAuthToken('admin') || role === 'admin') return null;
      const started = performance.now();
      try {
        const [studentsRes, logsRes] = await Promise.all([
          apiRequest(`/api/students?room=${encodeURIComponent(selectedRoom)}`, { role: 'admin' }),
          apiRequest(`/api/logs?room=${encodeURIComponent(selectedRoom)}`, { role: 'admin' }),
        ]);
        const nextStudents = Array.isArray(studentsRes) ? studentsRes : [];
        const nextLogs = Array.isArray(logsRes) ? logsRes : [];
        setStudents(nextStudents);
        setLogs(nextLogs);
        if (!silent) {
          setFeedbackMsg(
            `Đã đồng bộ: ${nextStudents.length} thí sinh đã vào phòng, ${nextLogs.length} vi phạm · ${Math.round(performance.now() - started)} ms`
          );
        }
        return { students: nextStudents.length, logs: nextLogs.length, ms: Math.round(performance.now() - started) };
      } catch (err) {
        if (err.status === 401) {
          clearAuthToken('admin');
          setIsAuthenticated(false);
        } else if (!silent) {
          setFeedbackMsg(err.message || 'Không đồng bộ được dữ liệu.');
        }
        return null;
      }
    },
    [selectedRoom, role]
  );

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    loadAllData(selectedRoom);

    const token = getAuthToken('admin');
    const socket = createAuthenticatedSocket(token);

    socket.on('connect', () => {
      socket.emit('join_session', { role: 'admin', room_code: selectedRoom });
      syncStudentsAndLogs({ silent: true });
    });

    socket.on('new_violation_alert', (log) => {
      setLogs((prev) => [log, ...prev]);
      setNewestLogId(log._id || 'LATEST');
    });

    // Đồng bộ tức thì trạng thái thí sinh (camera/AI/mất kết nối) do server đẩy xuống
    socket.on('student_status', (info = {}) => {
      setStudents((prev) => {
        const idx = prev.findIndex((x) => x.student_id === info.student_id);
        if (idx < 0) return prev;
        const next = [...prev];
        next[idx] = { ...next[idx], ...info };
        return next;
      });
    });

    // Học sinh vào / rời phòng / nộp bài -> server phát sự kiện, admin cập nhật ngay
    socket.on('update_students_list', () => syncStudentsAndLogs({ silent: true }));
    // Lưới an toàn: tự đồng bộ lại thí sinh + vi phạm mỗi 5 giây phòng khi socket bị ngắt
    const syncTimer = setInterval(() => syncStudentsAndLogs({ silent: true }), 5000);

    socket.on('excel_reset_success', () => setLogs([]));
    socket.on('data_reset_success', () => {
      setLogs([]);
      // Không xóa danh sách: thí sinh đang trong phòng thi vẫn phải hiện lại
      syncStudentsAndLogs({ silent: true });
    });

    // Admin xóa phòng -> phòng dừng ngay, phiên hiện tại quay về đăng nhập.
    socket.on('room_closed', (payload = {}) => {
      setFeedbackMsg(`Phòng ${payload.room_code || ''} đã ngừng hoạt động.`);
      clearAuthToken('admin');
      setIsAuthenticated(false);
    });

    return () => {
      clearInterval(syncTimer);
      socket.off('update_students_list');
      socket.off('student_status');
      socket.off('room_closed');
      socket.off('new_violation_alert');
      socket.disconnect();
    };
  }, [isAuthenticated, selectedRoom, loadAllData, syncStudentsAndLogs]);

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    try {
      const data = await apiRequest('/api/admin/login', {
        method: 'POST',
        body: { username, password },
      });
      setAuthToken('admin', data.token);
      sessionStorage.setItem('focusguard_admin_user', data.username);
      setAdminUser(data.username);
      setRoomLabel(data.room_label || '');
      sessionStorage.setItem('focusguard_room_label', data.room_label || '');
      if (data.room_code) setSelectedRoom(data.room_code);
      const nextRole = data.role === 'proctor' ? 'proctor' : 'admin';
      setRole(nextRole);
      setActiveNavState(allowedNav(nextRole, activeNav));
      setIsAuthenticated(true);
      setPassword('');
    } catch (err) {
      setLoginError(err.message || 'Đăng nhập thất bại!');
    }
  };

  const handleLogout = () => {
    clearAuthToken('admin');
    sessionStorage.removeItem('focusguard_admin_user');
    sessionStorage.removeItem('focusguard_room_label');
    setRoomLabel('');
    setIsAuthenticated(false);
    setLogs([]);
    setStudents([]);
  };

  const showErrorDialog = (title, description) => {
    setDialog({ mode: 'alert', variant: 'destructive', title, description });
  };

  const handleDownloadConfirmation = async (student) => {
    if (!(student.has_submitted || student.exam_result?.submitted_at)) {
      setFeedbackMsg(`${student.student_id} chưa nộp bài nên chưa có phiếu xác nhận.`);
      return;
    }
    try {
      await downloadAuthenticatedFile(
        `/api/exam/export-confirmation-pdf/${encodeURIComponent(student.student_id)}?room=${encodeURIComponent(selectedRoom)}`,
        `Phieu_Xac_Nhan_${student.student_id}.pdf`,
        'admin'
      );
    } catch (err) {
      setFeedbackMsg(err.message || 'Không tải được phiếu xác nhận.');
    }
  };

  const handleReleaseSession = (student) => {
    setDialog({
      mode: 'confirm',
      variant: 'destructive',
      title: `Giải phóng phiên thi của ${student.student_id}?`,
      description: 'Phiên đang giữ tài khoản sẽ bị xóa để thí sinh có thể đăng nhập lại trên máy khác. Bài làm đã lưu trên máy thí sinh vẫn giữ nguyên.',
      confirmText: 'Giải phóng phiên',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/students/${encodeURIComponent(student.student_id)}/lock`, {
            method: 'POST',
            role: 'admin',
            body: { room_code: selectedRoom, release: true },
          });
          loadAllData(selectedRoom);
        } catch (err) {
          showErrorDialog('Lỗi giải phóng phiên', err.message);
        }
      },
    });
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
            <h1 className="text-2xl font-extrabold tracking-tight">FocusGuard</h1>
            <p className="text-sm text-slate-300">Đăng nhập dành cho Quản trị viên và Giám thị</p>
          </div>

          <Card className="border-slate-700/60 bg-white shadow-2xl">
            <CardHeader className="pb-4">
              <CardTitle className="text-lg">Đăng Nhập Hệ Thống</CardTitle>
              <CardDescription>Điền tên đăng nhập và mật khẩu. Vai trò và phòng sẽ tự hiện theo tài khoản.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAdminLogin} className="space-y-4">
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

              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const navItems = [
    { id: 'rooms', label: 'Phòng thi & Giám thị', count: rooms.length, icon: Building2, roles: ['admin'] },
    { id: 'logs', label: 'Nhật ký vi phạm', count: logs.length, icon: ClipboardList, roles: ['proctor'] },
    { id: 'students', label: 'Thí sinh phòng thi', count: students.length, icon: Users, roles: ['proctor'] },
    { id: 'questions', label: 'Bộ đề & Import', count: questionCount, icon: FileQuestion, roles: ['proctor'] },
    { id: 'accounts', label: 'Tài khoản thí sinh', count: accounts.length, icon: UserCog, roles: ['proctor'] },
  ].filter((item) => item.roles.includes(role));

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
              <p className="text-xs text-slate-400">{role === 'proctor' ? 'Giám thị' : 'Quản trị viên'}: {adminUser}</p>
            </div>
          </div>

          {/* Nhãn phòng: giám thị = trường + phòng giám sát, quản trị = Quản trị viên */}
          <div className="mt-5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {role === 'proctor' ? 'Phòng giám sát' : 'Vai trò'}
            </p>
            <div className="flex h-10 items-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-sm font-bold text-indigo-300">
              {role === 'proctor' ? (roomLabel || roomInfo.room_code || selectedRoom) : 'Quản trị viên'}
            </div>
            <p className="text-[11px] text-slate-500">
              {role === 'proctor' ? 'Tự động vào đúng phòng theo tài khoản.' : 'Quản lý địa điểm, phòng thi và tài khoản.'}
            </p>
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
            <Button variant="destructive" size="sm" className="w-full" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              Đăng xuất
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
              <RoomPill roomCode={selectedRoom} label={role === 'proctor' ? roomLabel : (rooms.find((r) => r.room_code === selectedRoom) ? `${rooms.find((r) => r.room_code === selectedRoom).venue_name || 'THPT Hải Lăng'} · Phòng ${rooms.find((r) => r.room_code === selectedRoom).room_number || selectedRoom}` : selectedRoom)} />
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                Realtime Active
              </Badge>
            </div>

            {role === 'proctor' && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="success" size="sm" onClick={handleExportExcel}>
                <Download className="h-4 w-4" />
                Xuất Excel (.xlsx)
              </Button>
              <Button variant="warning" size="sm" onClick={handleResetExcel}>
                Xóa Nhật Ký
              </Button>
              <Button variant="outline" size="sm" onClick={() => syncStudentsAndLogs({ silent: false })}>
                <RefreshCw className="h-4 w-4" />
                Tải lại
              </Button>
              <Button variant="destructive" size="sm" onClick={handleResetData}>
                <RotateCcw className="h-4 w-4" />
                Reset Phiên
              </Button>
            </div>
            )}
          </div>

          {role === 'proctor' && (
          <Card className="border-indigo-200/70 bg-gradient-to-r from-indigo-50/70 to-white">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Lịch Thi Phòng {selectedRoom}</CardTitle>
              <CardDescription>
                Giờ máy chủ (Việt Nam): <b className="tabular-nums">{new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(Date.now() + clockSkewRef.current))}</b> · Trạng thái:{' '}
                <b className={schedule?.is_open ? 'text-emerald-700' : 'text-amber-700'}>
                  {schedule?.is_open ? 'Đã phát đề' : 'Chưa tới giờ thi'}
                </b>
                {schedule?.start_at ? ` · Bắt đầu ${schedule.start_at}` : ' · Chưa đặt lịch (mở ngay)'}
              </CardDescription>
            </CardHeader>
            (
              <CardContent className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="exam-start">Thời điểm phát đề</Label>
                <Input
                  id="exam-start"
                  type="datetime-local"
                  value={scheduleDraft.start_at.replace(' ', 'T').slice(0, 16)}
                  onChange={(e) => setScheduleDraft((prev) => ({ ...prev, start_at: e.target.value }))}
                  className="w-56"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="exam-duration">Thời gian làm bài (phút)</Label>
                <Input
                  id="exam-duration"
                  type="number"
                  min={0}
                  max={600}
                  value={scheduleDraft.duration_minutes}
                  onChange={(e) => setScheduleDraft((prev) => ({ ...prev, duration_minutes: Number(e.target.value) || 0 }))}
                  className="w-36"
                />
              </div>
              <Button type="button" size="sm" onClick={handleSaveSchedule}>Lưu lịch thi</Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setScheduleDraft({ start_at: '', duration_minutes: 30 })}
              >
                Mở ngay (xóa lịch)
              </Button>
              </CardContent>
            )
          </Card>
          )}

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
                      <TableHead>Camera / AI</TableHead>
                      <TableHead>Trạng Thái</TableHead>
                      <TableHead>Điểm</TableHead>
                      <TableHead>Thao Tác</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="py-10 text-center text-slate-500">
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
                            <span className="inline-flex gap-1.5 text-xs font-semibold">
                              <span className={s.camera_active ? 'text-emerald-600' : 'text-slate-400'}>
                                {s.camera_active === undefined ? '·' : s.camera_active ? 'Cam ✓' : 'Cam ✗'}
                              </span>
                              <span className={s.ai_active ? 'text-emerald-600' : 'text-slate-400'}>
                                {s.ai_active === undefined ? '·' : s.ai_active ? 'AI ✓' : 'AI ✗'}
                              </span>
                            </span>
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={s.status} />
                          </TableCell>
                          <TableCell className="font-semibold">
                            {s.has_submitted || s.exam_result?.submitted_at ? `${s.exam_result?.score ?? 0}/10` : '—'}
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
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleReleaseSession(s)}
                                title="Giải phóng phiên — cho phép đăng nhập lại"
                              >
                                <ShieldOff className="h-3.5 w-3.5" />
                                Giải phóng
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleDownloadConfirmation(s)}
                                disabled={!(s.has_submitted || s.exam_result?.submitted_at)}
                                title={
                                  s.has_submitted || s.exam_result?.submitted_at
                                    ? 'Tải phiếu xác nhận bài làm (PDF)'
                                    : 'Thí sinh chưa nộp bài'
                                }
                              >
                                <Download className="h-3.5 w-3.5" />
                                Phiếu xác nhận (PDF)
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
              onQuestionsUpdated={() => loadAllData(selectedRoom)}
              onNotify={(msg) => setFeedbackMsg(msg)}
              openDialog={setDialog}
            />
          )}

          {/* Section: Quản trị viên — phòng thi, địa điểm, tài khoản giám thị */}
          {activeNav === 'rooms' && (
            <div className="grid grid-cols-1 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Shield className="h-5 w-5 text-indigo-600" />
                    Địa Điểm Thi & Tài Khoản Giám Thị / Quản Trị Viên
                  </CardTitle>
                  <CardDescription>
                    Quản trị viên tạo phòng thi, đặt địa điểm và cấp tài khoản giám thị. Giám thị chỉ thấy mục giám sát khi đăng nhập.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="space-y-4">
                    <div className="space-y-3 rounded-xl border p-4">
                      <p className="text-sm font-bold text-slate-800">Tạo phòng thi</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="venue-name">Trường / địa điểm</Label>
                          <Input id="venue-name" value={venueName}
                            onChange={(e) => setVenueName(e.target.value)} placeholder="THPT Hải Lăng" />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="new-room">Số phòng</Label>
                          <Input id="new-room" inputMode="numeric" value={newRoomNumber}
                            onChange={(e) => setNewRoomNumber(e.target.value.replace(/[^0-9]/g, ''))} placeholder="3" />
                        </div>
                      </div>
                      <Button type="button" className="w-full" onClick={handleCreateRoom}>
                        <Plus className="h-4 w-4" /> Tạo phòng {newRoomNumber ? `số ${newRoomNumber}` : 'thi'}
                      </Button>
                      <div className="space-y-2 border-t pt-3">
                        <p className="text-xs font-bold text-slate-600">Phòng đang hoạt động ({rooms.length})</p>
                        {rooms.length === 0 && <p className="text-xs text-slate-500">Chưa có phòng nào.</p>}
                        {rooms.map((r) => (
                          <div key={r.room_code} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                            <span className="font-semibold text-slate-800">
                              {r.venue_name || 'THPT Hải Lăng'} · Phòng {r.room_number || r.room_code}
                            </span>
                            <Button size="sm" variant={selectedRoom === r.room_code ? 'secondary' : 'ghost'}
                              onClick={() => setSelectedRoom(r.room_code)}>
                              {selectedRoom === r.room_code ? 'Đang xem' : 'Xem'}
                            </Button>
                            <Button size="icon" variant="ghost" onClick={() => handleDeleteRoom(r.room_code)}>
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                    <form onSubmit={handleCreateStaff} className="space-y-3 rounded-xl border p-4">
                      <p className="text-sm font-bold text-slate-800">Tạo tài khoản mới</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="staff-user">Tên đăng nhập</Label>
                          <Input id="staff-user" required value={newStaff.username}
                            onChange={(e) => setNewStaff({ ...newStaff, username: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="staff-pass">Mật khẩu</Label>
                          <Input id="staff-pass" required type="password" value={newStaff.password}
                            onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })} />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="staff-name">Tên hiển thị</Label>
                        <Input id="staff-name" value={newStaff.display_name}
                          onChange={(e) => setNewStaff({ ...newStaff, display_name: e.target.value })} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="staff-room">Phòng giám sát</Label>
                        <Select value={newStaff.room_code} onValueChange={(v) => setNewStaff({ ...newStaff, room_code: v })}>
                          <SelectTrigger id="staff-room"><SelectValue placeholder="Chọn phòng" /></SelectTrigger>
                          <SelectContent>
                            {rooms.map((r) => (
                              <SelectItem key={r.room_code} value={r.room_code}>
                                {r.venue_name || 'THPT Hải Lăng'} · Phòng {r.room_number || r.room_code}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="staff-role">Vai trò</Label>
                        <Select value={newStaff.role} onValueChange={(v) => setNewStaff({ ...newStaff, role: v })}>
                          <SelectTrigger id="staff-role"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="proctor">Giám thị (chỉ giám sát)</SelectItem>
                            <SelectItem value="admin">Quản trị viên (toàn quyền)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <Button type="submit" className="w-full">
                        <UserPlus className="h-4 w-4" /> Tạo tài khoản
                      </Button>
                    </form>
                  </div>

                  <div>
                    <p className="mb-2 text-sm font-bold text-slate-800">Danh sách tài khoản ({staffAccounts.length})</p>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Tên đăng nhập</TableHead>
                          <TableHead>Hiển thị</TableHead>
                          <TableHead>Nhãn phòng</TableHead>
                          <TableHead>Vai trò</TableHead>
                          <TableHead>Xóa</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {staffAccounts.map((acc) => (
                          <TableRow key={acc.username}>
                            <TableCell className="font-bold">{acc.username}</TableCell>
                            <TableCell>{acc.student_name || '—'}</TableCell>
                            <TableCell className="text-xs">
                              {acc.role === 'admin' ? 'Quản trị viên' : (acc.room_label || acc.room_code || '—')}
                            </TableCell>
                            <TableCell>
                              <Badge className={acc.role === 'admin' ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'}>
                                {acc.role === 'admin' ? 'Quản trị viên' : 'Giám thị'}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Button size="icon" variant="ghost" onClick={() => handleDeleteStaff(acc.username)}>
                                <Trash2 className="h-4 w-4 text-red-500" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </div>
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
