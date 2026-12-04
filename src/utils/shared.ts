import { queueSync } from '../lib/cloud';

export function uid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'id-' + Math.random().toString(36).substring(2) + Date.now();
}

export const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set<T>(key: string, value: T): boolean {
    let ok = true;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      ok = false;
    }
    queueSync(key, value);
    return ok;
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore storage errors
    }
    queueSync(key, null, true);
  },
};

export const fmtMoney = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function todayISO(): string {
  const d = new Date();
  const tz = d.getTimezoneOffset() * 60000;
  return new Date(Date.now() - tz).toISOString().slice(0, 10);
}

export function clampNumber(n: unknown, min = 0): number {
  const x = Number(n);
  if (!Number.isFinite(x)) return min;
  return Math.max(min, x);
}

export function cleanSpaces(str: string): string {
  return String(str).replace(/[\s\u00A0\u202F\u2000-\u200A]/g, ' ');
}

export function getDataUrlMime(dataUrl: string | null | undefined): 'image/png' | 'image/jpeg' | null {
  const m = /^data:(image\/(png|jpeg|jpg));base64,/i.exec(String(dataUrl || ''));
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  return mime as 'image/png' | 'image/jpeg';
}

export async function downscaleImageToDataURL(
  file: File,
  { max = 360, quality = 0.86 }: { max?: number; quality?: number } = {}
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner un fichier image valide.');
  }

  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * ratio));
  const h = Math.max(1, Math.round(bitmap.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexte canvas indisponible');
  ctx.drawImage(bitmap, 0, 0, w, h);
  if (typeof bitmap.close === 'function') bitmap.close();

  const isPng = (file.type || '').toLowerCase() === 'image/png';
  const mime = isPng ? 'image/png' : 'image/jpeg';
  return canvas.toDataURL(mime, mime === 'image/jpeg' ? quality : undefined);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [30, 60, 114];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function lightenDarkenColor(hex: string, delta: number): string {
  const [r, g, b] = hexToRgb(hex);
  const nr = Math.min(255, Math.max(0, r + delta));
  const ng = Math.min(255, Math.max(0, g + delta));
  const nb = Math.min(255, Math.max(0, b + delta));
  return (
    '#' +
    nr.toString(16).padStart(2, '0') +
    ng.toString(16).padStart(2, '0') +
    nb.toString(16).padStart(2, '0')
  );
}

export interface InvoiceTotals {
  taxType: 'tva' | 'aib';
  aibMode: 'deduct' | 'add';
  rate: number;
  subtotal: number;
  taxAmount: number;
  signedTax: number;
  total: number;
  taxLabel: string;
  taxNotApplicableLabel: string;
  totalLabel: string;
}

export function computeInvoiceTotals(doc: {
  taxType?: 'tva' | 'aib';
  aibMode?: 'deduct' | 'add';
  vatRate: number;
  items?: Array<{ qty: number; price: number }>;
}): InvoiceTotals {
  const taxType = doc.taxType === 'aib' ? 'aib' : 'tva';
  const aibMode = doc.aibMode === 'add' ? 'add' : 'deduct';
  const rate = clampNumber(doc.vatRate);
  const subtotal = (doc.items || []).reduce(
    (acc, it) => acc + clampNumber(it.qty) * clampNumber(it.price),
    0
  );
  const taxAmount = (subtotal * rate) / 100;

  if (taxType === 'aib') {
    const isDeduct = aibMode === 'deduct';
    const signedTax = isDeduct ? -taxAmount : taxAmount;
    const total = isDeduct ? Math.max(0, subtotal - taxAmount) : subtotal + taxAmount;
    return {
      taxType,
      aibMode,
      rate,
      subtotal,
      taxAmount,
      signedTax,
      total,
      taxLabel: isDeduct ? `Retenue AIB (${rate}%)` : `AIB (${rate}%)`,
      taxNotApplicableLabel: 'AIB non applicable',
      totalLabel: isDeduct ? 'Net à payer' : 'Total à payer',
    };
  }

  return {
    taxType,
    aibMode,
    rate,
    subtotal,
    taxAmount,
    signedTax: taxAmount,
    total: subtotal + taxAmount,
    taxLabel: `TVA (${rate}%)`,
    taxNotApplicableLabel: 'TVA non applicable',
    totalLabel: 'Total TTC',
  };
}
