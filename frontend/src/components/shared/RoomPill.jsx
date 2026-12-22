import { School } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export function RoomPill({ roomCode, label, className = '' }) {
  return (
    <Badge
      variant="outline"
      className={`bg-amber-50 text-amber-800 border-amber-200 font-bold px-3 py-1 ${className}`}
    >
      <School className="h-3.5 w-3.5" />
      <span>{label || roomCode || 'Chưa có phòng'}</span>
    </Badge>
  );
}
