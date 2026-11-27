import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CameraOff, ExternalLink } from 'lucide-react';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { ViolationBadge } from './ViolationBadge';
import { SnapshotModal } from './SnapshotModal';
import { formatVietnamTime } from '@/lib/format';
import { getAuthenticatedSnapshotUrl } from '@/lib/api';

export function ViolationTable({ logs, showStudentColumn = true, newestId = null, emptyMessage }) {
  const [selectedLog, setSelectedLog] = useState(null);

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Thời gian (VN)</TableHead>
            {showStudentColumn && <TableHead>Mã SBD</TableHead>}
            {showStudentColumn && <TableHead>Họ và Tên</TableHead>}
            <TableHead>Loại Vi Phạm</TableHead>
            <TableHead>Chi Tiết</TableHead>
            <TableHead className="min-w-[160px]">Ảnh Bằng Chứng</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {logs.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={showStudentColumn ? 6 : 4}
                className="py-10 text-center text-sm font-medium text-emerald-600"
              >
                {emptyMessage || 'Chưa có vi phạm nào được ghi nhận.'}
              </TableCell>
            </TableRow>
          ) : (
            logs.map((log, idx) => {
              const isNew = newestId && (log._id === newestId || idx === 0 && newestId === 'LATEST');
              const thumbUrl = log.snapshot_url ? getAuthenticatedSnapshotUrl(log.snapshot_url) : '';

              return (
                <TableRow key={log._id || `${log.timestamp}-${idx}`} className={isNew ? 'bg-red-50/80' : ''}>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-slate-600">
                    {formatVietnamTime(log.timestamp)}
                  </TableCell>

                  {showStudentColumn && (
                    <TableCell className="font-bold text-slate-900">
                      <Link
                        to={`/student-profile/${encodeURIComponent(log.student_id)}?room=${encodeURIComponent(log.room_code || '')}`}
                        className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                      >
                        {log.student_id}
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </TableCell>
                  )}

                  {showStudentColumn && <TableCell className="font-medium">{log.student_name}</TableCell>}

                  <TableCell>
                    <ViolationBadge type={log.violation_type} />
                  </TableCell>

                  <TableCell className="max-w-xs text-slate-600">
                    <p>{log.details}</p>
                    {log.metrics && log.metrics.ear !== null && (
                      <span className="mt-1 inline-block text-[11px] text-slate-400">
                        EAR: {log.metrics.ear} · MAR: {log.metrics.mar} · Faces: {log.metrics.face_count}
                      </span>
                    )}
                  </TableCell>

                  <TableCell>
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt="Bằng chứng"
                        onClick={() => setSelectedLog(log)}
                        title="Bấm để phóng to"
                        className="h-24 w-36 cursor-pointer rounded-lg border-2 border-slate-200 object-cover shadow-sm transition hover:scale-105 hover:border-indigo-500"
                      />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                        <CameraOff className="h-3.5 w-3.5" />
                        Không có
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>

      <SnapshotModal log={selectedLog} onClose={() => setSelectedLog(null)} />
    </>
  );
}
