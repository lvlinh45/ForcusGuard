export function formatVietnamTime(rawTime) {
  if (!rawTime) return '';
  let normalized = String(rawTime).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(normalized)) {
    normalized = normalized.replace(' ', 'T') + '+07:00';
  }
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return rawTime;

  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).format(d);
}

export function getViolationStyle(type = '') {
  const upper = type.toUpperCase();
  if (upper.includes('NHIỀU NGƯỜI') || upper.includes('TAB') || upper.includes('HEARTBEAT') ||
      upper.includes('CÚI LÂU') || upper.includes('CHE MẶT') || upper.includes('ĐIỆN THOẠI') ||
      upper.includes('LẶP LẠI')) {
    return 'bg-red-100 text-red-700 border-red-200';
  }
  if (upper.includes('LIẾC NGANG') || upper.includes('CÚI XUỐNG') ||
      upper.includes('NGỦ GẬT') || upper.includes('SINH TRẮC')) {
    return 'bg-orange-100 text-orange-700 border-orange-200';
  }
  if (upper.includes('RỜI KHUNG HÌNH') || upper.includes('NÓI CHUYỆN')) {
    return 'bg-orange-100 text-orange-700 border-orange-200';
  }
  return 'bg-amber-100 text-amber-800 border-amber-200';
}

export function getStudentStatusMeta(status) {
  const map = {
    active: { label: 'Đang làm bài', className: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    locked: { label: 'Đang bị khóa', className: 'bg-red-100 text-red-700 border-red-200' },
    heartbeat_lost: { label: 'Mất tín hiệu AI', className: 'bg-orange-100 text-orange-700 border-orange-200' },
    disconnected: { label: 'Đã rời phòng', className: 'bg-slate-100 text-slate-700 border-slate-200' },
    submitted: { label: 'Đã nộp bài', className: 'bg-indigo-100 text-indigo-700 border-indigo-200' },
  };
  return map[status] || { label: status || 'Không rõ', className: 'bg-slate-100 text-slate-700 border-slate-200' };
}
