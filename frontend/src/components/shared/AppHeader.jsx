import { ShieldCheck } from 'lucide-react';
import { RoomPill } from './RoomPill';
import { Badge } from '@/components/ui/badge';

export function AppHeader({
  title,
  subtitle,
  roomCode,
  roomLabel,
  userLabel,
  icon: Icon = ShieldCheck,
  iconBg = 'from-indigo-600 to-blue-600',
  actions,
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card px-6 py-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${iconBg} text-white shadow-md`}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-lg font-extrabold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {roomCode && <RoomPill roomCode={roomCode} label={roomLabel} />}
        {userLabel && (
          <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200 px-3 py-1 font-semibold">
            {userLabel}
          </Badge>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
