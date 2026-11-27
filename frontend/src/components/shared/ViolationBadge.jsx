import { Badge } from '@/components/ui/badge';
import { getViolationStyle } from '@/lib/format';

export function ViolationBadge({ type }) {
  return (
    <Badge variant="outline" className={`font-bold ${getViolationStyle(type)}`}>
      {type}
    </Badge>
  );
}
