import { useEffect, useState } from 'react';
import { Cloud, CloudOff, LogOut } from 'lucide-react';
import { getSyncStatus, logout, onSyncStatus, type SyncStatus } from '../lib/cloud';

const LABELS: Record<SyncStatus, string> = {
  off: 'Mode local',
  idle: 'Synchronisé',
  syncing: 'Synchronisation…',
  error: 'Hors ligne — nouvelle tentative automatique',
};

export function CloudStatus() {
  const [status, setStatus] = useState<SyncStatus>(getSyncStatus());
  useEffect(() => onSyncStatus(setStatus), []);
  if (status === 'off') return null;
  return (
    <span className="ml-2 inline-flex items-center gap-2">
      <span className={`inline-flex items-center gap-1 ${status === 'error' ? 'text-amber-600' : ''}`}>
        {status === 'error' ? <CloudOff className="h-3.5 w-3.5" /> : <Cloud className="h-3.5 w-3.5" />}
        {LABELS[status]}
      </span>
      <button
        type="button"
        onClick={() => void logout()}
        className="inline-flex items-center gap-1 underline hover:text-slate-700"
      >
        <LogOut className="h-3.5 w-3.5" />
        Se déconnecter
      </button>
    </span>
  );
}
