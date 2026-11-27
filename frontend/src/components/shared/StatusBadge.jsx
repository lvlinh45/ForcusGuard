import { Badge } from '@/components/ui/badge';
import { getStudentStatusMeta } from '@/lib/format';

export function StatusBadge({ status }) {
  const meta = getStudentStatusMeta(status);
  return (
    <Badge variant="outline" className={`font-bold ${meta.className}`}>
      {meta.label}
    </Badge>
  );
}
