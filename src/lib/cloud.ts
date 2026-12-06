import { cloudEnabled, supabase } from './supabase';

/** Clés locales synchronisées avec la table cs_kv de Supabase. */
export const SYNC_KEYS = [
  'cameraMaintenanceData',
  'maintenanceReports.v2',
  'pendingInvoiceData',
  'invoiceDraft.v2',
  'invoiceHistory.v2',
  'invoiceCounters.v2',
  'invoiceClients.v2',
  'invoiceItems.v2',
  'installationDraft.v1',
  'installationReports.v1',
  'installationCounter.v1',
] as const;

const SYNC_SET = new Set<string>(SYNC_KEYS);
const DIRTY_KEY = 'cs_dirty';
const BACKUP_PREFIX = 'cs_local_backup.';

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error';

let status: SyncStatus = cloudEnabled ? 'idle' : 'off';
const listeners = new Set<(s: SyncStatus) => void>();

function setStatus(next: SyncStatus) {
  status = next;
  listeners.forEach((cb) => cb(next));
}

/** Passe en « hors ligne » : les modifications restent en attente et sont renvoyées plus tard. */
export function markOffline(): void {
  if (!cloudEnabled) return;
  setStatus('error');
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => void flush(), 15000);
}

/** Évite qu'une hydratation tardive écrase des données déjà affichées à l'écran. */
let hydrationCancelled = false;
export function cancelHydration(): void {
  hydrationCancelled = true;
}

export function hasLocalData(): boolean {
  return SYNC_KEYS.some((k) => localStorage.getItem(k) !== null);
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> {
  return Promise.race([
    p,
    new Promise<'timeout'>((resolve) => window.setTimeout(() => resolve('timeout'), ms)),
  ]);
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function onSyncStatus(cb: (s: SyncStatus) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// --- Clés « en attente » (survivent à un rechargement hors ligne) ---
function readDirty(): Set<string> {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(DIRTY_KEY) || '[]'));
  } catch {
    return new Set<string>();
  }
}
function writeDirty(set: Set<string>) {
  try {
    localStorage.setItem(DIRTY_KEY, JSON.stringify([...set]));
  } catch {
    // ignore
  }
}

type Pending = { op: 'set'; value: unknown } | { op: 'del' };
const pending = new Map<string, Pending>();
let timer: number | undefined;
let retryTimer: number | undefined;
let flushing = false;

export function queueSync(key: string, value: unknown, deleted = false): void {
  if (!cloudEnabled || !SYNC_SET.has(key)) return;
  const isDelete = deleted || value === null || value === undefined;
  pending.set(key, isDelete ? { op: 'del' } : { op: 'set', value });
  const dirty = readDirty();
  dirty.add(key);
  writeDirty(dirty);
  setStatus('syncing');
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 800);
}

export async function flush(): Promise<void> {
  if (!supabase || pending.size === 0) return;
  if (flushing) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), 500);
    return;
  }
  flushing = true;
  const batch = new Map(pending);
  pending.clear();
  try {
    const upserts: Array<{ key: string; value: unknown }> = [];
    const deletes: string[] = [];
    for (const [k, p] of batch) {
      if (p.op === 'set') upserts.push({ key: k, value: p.value });
      else deletes.push(k);
    }
    if (upserts.length) {
      const { error } = await supabase.from('cs_kv').upsert(upserts, { onConflict: 'key' });
      if (error) throw error;
    }
    if (deletes.length) {
      const { error } = await supabase.from('cs_kv').delete().in('key', deletes);
      if (error) throw error;
    }
    const dirty = readDirty();
    for (const k of batch.keys()) if (!pending.has(k)) dirty.delete(k);
    writeDirty(dirty);
    setStatus(pending.size ? 'syncing' : 'idle');
  } catch {
    for (const [k, p] of batch) if (!pending.has(k)) pending.set(k, p);
    setStatus('error');
    window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(() => void flush(), 15000);
  } finally {
    flushing = false;
  }
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return (
      '{' +
      Object.keys(o)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable(o[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(v);
}

/**
 * À appeler après la connexion et avant d'afficher l'application :
 * - les clés modifiées hors ligne (dirty) sont envoyées vers Supabase ;
 * - les clés présentes sur Supabase remplacent la copie locale
 *   (l'ancienne copie locale différente est gardée dans cs_local_backup.*) ;
 * - les clés absentes de Supabase mais présentes en local sont importées
 *   (première migration depuis l'ancien localStorage).
 */
export async function hydrate(): Promise<void> {
  if (!supabase) return;
  const { data, error } = await supabase.from('cs_kv').select('key,value');
  if (error) throw error;
  if (hydrationCancelled) return;
  const remote = new Map<string, unknown>((data || []).map((r) => [r.key as string, r.value]));
  const dirty = readDirty();

  for (const key of SYNC_KEYS) {
    const localRaw = localStorage.getItem(key);
    let localVal: unknown = null;
    if (localRaw !== null) {
      try {
        localVal = JSON.parse(localRaw);
      } catch {
        localVal = null;
      }
    }

    if (localVal !== null && (dirty.has(key) || !remote.has(key))) {
      queueSync(key, localVal);
      continue;
    }

    if (remote.has(key)) {
      const rv = remote.get(key);
      if (localRaw !== null && stable(localVal) !== stable(rv)) {
        if (localStorage.getItem(BACKUP_PREFIX + key) === null) {
          localStorage.setItem(BACKUP_PREFIX + key, localRaw);
        }
      }
      localStorage.setItem(key, JSON.stringify(rv));
    }
  }
  await flush();
}

/** Vérifie que le compte connecté est bien le propriétaire de CamSuite. */
export async function isOwner(): Promise<boolean | 'unknown'> {
  if (!supabase) return true;
  const { data, error } = await supabase.from('cs_owner').select('user_id').maybeSingle();
  if (error) return 'unknown';
  return Boolean(data);
}

export async function logout(): Promise<void> {
  if (supabase) {
    await flush();
    await supabase.auth.signOut();
  }
  for (const k of SYNC_KEYS) localStorage.removeItem(k);
  localStorage.removeItem(DIRTY_KEY);
  window.location.reload();
}

if (typeof window !== 'undefined') {
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
  window.addEventListener('pagehide', () => void flush());
}
