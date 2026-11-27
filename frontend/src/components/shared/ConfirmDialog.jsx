import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * Reusable Shadcn confirmation & alert dialog replacing all native window.alert / window.confirm calls.
 */
export function ConfirmDialog({ dialog, onClose }) {
  const open = Boolean(dialog);
  if (!dialog) return null;

  const isAlertOnly = dialog.mode === 'alert';
  const variant = dialog.variant || 'default';

  const Icon =
    variant === 'destructive' ? AlertTriangle : variant === 'success' ? CheckCircle2 : Info;
  const iconTone =
    variant === 'destructive'
      ? 'bg-red-100 text-red-600'
      : variant === 'success'
      ? 'bg-emerald-100 text-emerald-600'
      : 'bg-indigo-100 text-indigo-600';

  const handleConfirm = async () => {
    if (dialog.onConfirm) {
      await dialog.onConfirm();
    }
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="flex flex-row items-start gap-3 text-left">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconTone}`}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <DialogTitle className="text-base font-bold">{dialog.title || 'Thông báo'}</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-slate-600">
              {dialog.description}
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="mt-2 flex justify-end gap-2">
          {!isAlertOnly && (
            <Button type="button" variant="outline" onClick={onClose}>
              {dialog.cancelText || 'Hủy'}
            </Button>
          )}
          <Button
            type="button"
            variant={variant === 'destructive' ? 'destructive' : variant === 'success' ? 'success' : 'default'}
            onClick={isAlertOnly ? onClose : handleConfirm}
          >
            {isAlertOnly ? dialog.confirmText || 'Đóng' : dialog.confirmText || 'Xác nhận'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
