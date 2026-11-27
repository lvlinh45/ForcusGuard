import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { ViolationBadge } from './ViolationBadge';
import { formatVietnamTime } from '@/lib/format';
import { getAuthenticatedSnapshotUrl } from '@/lib/api';

export function SnapshotModal({ log, onClose }) {
  const open = Boolean(log);
  const imgUrl = log?.snapshot_url ? getAuthenticatedSnapshotUrl(log.snapshot_url) : '';

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>Ảnh Bằng Chứng Vi Phạm</span>
            {log?.violation_type && <ViolationBadge type={log.violation_type} />}
          </DialogTitle>
          <DialogDescription>
            {log?.student_name} ({log?.student_id}) — {formatVietnamTime(log?.timestamp)}
          </DialogDescription>
        </DialogHeader>

        {imgUrl ? (
          <div className="overflow-hidden rounded-xl border bg-slate-950">
            <img src={imgUrl} alt="Bằng chứng vi phạm" className="max-h-[65vh] w-full object-contain" />
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">Không có ảnh bằng chứng.</p>
        )}

        {log?.details && (
          <div className="rounded-xl border bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="font-medium">{log.details}</p>
            {log.metrics && log.metrics.face_count !== null && (
              <p className="mt-1 text-xs text-slate-500">
                Chỉ số AI: Faces={log.metrics.face_count} | HeadX={log.metrics.head_x ?? '-'} | HeadY={log.metrics.head_y ?? '-'} | EAR={log.metrics.ear ?? '-'} | MAR={log.metrics.mar ?? '-'}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
