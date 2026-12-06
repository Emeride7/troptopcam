import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  FilePlus2,
  FileText,
  History,
  Pencil,
  Plus,
  ReceiptText,
  Save,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { ConfirmOptions } from '../components/ConfirmModal';
import type {
  AppRoute,
  CompanyInfo,
  InstallCamera,
  InstallTests,
  InstallationData,
  InstallationReport,
  PendingInvoiceData,
  ToastType,
} from '../types';
import { exportInstallationPDF } from '../utils/pdfExport';
import { storage, todayISO, uid } from '../utils/shared';

const KEYS = {
  draft: 'installationDraft.v1',
  reports: 'installationReports.v1',
  counter: 'installationCounter.v1',
  maintenance: 'cameraMaintenanceData',
  pending: 'pendingInvoiceData',
} as const;

const MAX_REPORTS = 50;

const TEST_LABELS: Array<[keyof InstallTests, string]> = [
  ['image', 'Image OK'],
  ['night', 'Vision de nuit'],
  ['recording', 'Enregistrement'],
  ['remote', 'Accès à distance'],
];

const NO_TESTS: InstallTests = { image: false, night: false, recording: false, remote: false };
const ALL_TESTS: InstallTests = { image: true, night: true, recording: true, remote: true };

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

interface Props {
  themeColor: string;
  showToast: (text: string, type?: ToastType) => void;
  requestConfirm: (options: ConfirmOptions) => Promise<boolean>;
  onNavigate: (route: AppRoute) => void;
}

interface CamForm {
  name: string;
  emplacement: string;
  model: string;
  serialNumber: string;
  ip: string;
  channel: string;
  note: string;
  tests: InstallTests;
}

function nextNumber(date: string): string {
  const year = date.slice(0, 4) || String(new Date().getFullYear());
  const counters = storage.get<Record<string, number>>(KEYS.counter, {});
  const n = (counters[year] ?? 0) + 1;
  storage.set(KEYS.counter, { ...counters, [year]: n });
  return `INST-${year}-${String(n).padStart(3, '0')}`;
}

function createEmptyReport(): InstallationData {
  const date = todayISO();
  return {
    id: uid(),
    number: nextNumber(date),
    date,
    technician: '',
    clientName: '',
    siteAddress: '',
    nvrModel: '',
    nvrIp: '',
    nvrDisk: '',
    cameras: [],
  };
}

function nextFreeIp(used: Set<string>, seed: string): string {
  const m = /^(\d+\.\d+\.\d+)\.(\d+)$/.exec(seed.trim());
  if (!m) return '';
  for (let last = Number(m[2]) + 1; last <= 254; last++) {
    const ip = `${m[1]}.${last}`;
    if (!used.has(ip)) return ip;
  }
  return '';
}

function suggestIp(data: InstallationData): string {
  const used = new Set<string>([data.nvrIp.trim(), ...data.cameras.map((c) => c.ip.trim())].filter(Boolean));
  const seed = data.cameras[data.cameras.length - 1]?.ip || data.nvrIp || '';
  return nextFreeIp(used, seed);
}

function blankForm(data: InstallationData): CamForm {
  const n = data.cameras.length + 1;
  return {
    name: `CAM ${String(n).padStart(2, '0')}`,
    emplacement: '',
    model: data.cameras[data.cameras.length - 1]?.model || '',
    serialNumber: '',
    ip: suggestIp(data),
    channel: String(n),
    note: '',
    tests: { ...NO_TESTS },
  };
}

function formatDateFR(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

const inputCls =
  'h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">
      {label}
      {children}
    </label>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-bold text-[var(--primary)]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

export function InstallationPage({ themeColor, showToast, requestConfirm, onNavigate }: Props) {
  const [data, setData] = useState<InstallationData>(() => {
    const saved = storage.get<InstallationData | null>(KEYS.draft, null);
    return saved && Array.isArray(saved.cameras) ? saved : createEmptyReport();
  });
  const [form, setForm] = useState<CamForm>(() => blankForm(data));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reports, setReports] = useState<InstallationReport[]>(() =>
    storage.get<InstallationReport[]>(KEYS.reports, [])
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const formRef = useRef<HTMLDivElement | null>(null);
  const autoIpRef = useRef<string>(form.ip);

  useEffect(() => {
    storage.set(KEYS.draft, { ...data, updatedAt: new Date().toISOString() });
  }, [data]);

  // L'adresse IP proposée suit l'enregistreur et les caméras tant que vous ne l'avez pas modifiée
  useEffect(() => {
    if (editingId) return;
    const suggested = suggestIp(data);
    setForm((f) => {
      if (f.ip.trim() === '' || f.ip === autoIpRef.current) {
        autoIpRef.current = suggested;
        return f.ip === suggested ? f : { ...f, ip: suggested };
      }
      return f;
    });
  }, [data, editingId]);

  const company: CompanyInfo = useMemo(() => {
    const m = storage.get<{ company?: CompanyInfo } | null>(KEYS.maintenance, null);
    return m?.company ?? { name: '', address: '', extra: '', tel: '', logo: null };
  }, []);

  // --- Contrôle des adresses IP ---
  const ipTrim = form.ip.trim();
  const ipInvalid = ipTrim !== '' && !IPV4.test(ipTrim);
  const ipOwner = useMemo(() => {
    if (!ipTrim || ipInvalid) return null;
    if (data.nvrIp.trim() === ipTrim) return "l'enregistreur";
    const other = data.cameras.find((c) => c.id !== editingId && c.ip.trim() === ipTrim);
    return other ? other.name : null;
  }, [ipTrim, ipInvalid, data.cameras, data.nvrIp, editingId]);
  const ipSuggestion = useMemo(() => {
    if (!ipOwner) return '';
    const used = new Set<string>(
      [data.nvrIp, ...data.cameras.filter((c) => c.id !== editingId).map((c) => c.ip)].map((v) => v.trim()).filter(Boolean)
    );
    return nextFreeIp(used, ipTrim);
  }, [ipOwner, ipTrim, data.cameras, data.nvrIp, editingId]);

  const duplicateIps = useMemo(() => {
    const seen = new Map<string, number>();
    [data.nvrIp, ...data.cameras.map((c) => c.ip)].map((v) => v.trim()).filter(Boolean).forEach((ip) => {
      seen.set(ip, (seen.get(ip) ?? 0) + 1);
    });
    return new Set([...seen.entries()].filter(([, n]) => n > 1).map(([ip]) => ip));
  }, [data.cameras, data.nvrIp]);

  function patch(p: Partial<InstallationData>) {
    setData((prev) => ({ ...prev, ...p }));
  }

  function resetForm(next: InstallationData) {
    setEditingId(null);
    const blank = blankForm(next);
    autoIpRef.current = blank.ip;
    setForm(blank);
  }

  function saveCamera() {
    if (!form.name.trim()) {
      showToast('Indiquez le nom affiché à l’écran.', 'warning');
      return;
    }
    if (ipInvalid) {
      showToast('Adresse IP invalide (exemple : 192.168.1.101).', 'warning');
      return;
    }
    if (ipOwner) {
      showToast(`Adresse IP déjà utilisée par ${ipOwner}.`, 'error');
      return;
    }
    const cam: InstallCamera = {
      id: editingId ?? uid(),
      name: form.name.trim(),
      emplacement: form.emplacement.trim(),
      model: form.model.trim(),
      serialNumber: form.serialNumber.trim(),
      ip: ipTrim,
      channel: form.channel.trim(),
      note: form.note.trim(),
      tests: form.tests,
    };
    const cameras = editingId
      ? data.cameras.map((c) => (c.id === editingId ? cam : c))
      : [...data.cameras, cam];
    const next = { ...data, cameras };
    setData(next);
    resetForm(next);
    showToast(editingId ? 'Caméra modifiée.' : `${cam.name} ajoutée.`, 'success');
  }

  function editCamera(c: InstallCamera) {
    setEditingId(c.id);
    setForm({
      name: c.name,
      emplacement: c.emplacement,
      model: c.model,
      serialNumber: c.serialNumber,
      ip: c.ip,
      channel: c.channel,
      note: c.note,
      tests: { ...c.tests },
    });
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  async function removeCamera(c: InstallCamera) {
    const ok = await requestConfirm({
      title: `Supprimer ${c.name} ?`,
      message: 'Cette caméra sera retirée du rapport.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    const next = { ...data, cameras: data.cameras.filter((x) => x.id !== c.id) };
    setData(next);
    if (editingId === c.id) resetForm(next);
    else if (!editingId) resetForm(next);
    showToast('Caméra supprimée.', 'success');
  }

  function hasContent(d: InstallationData) {
    return d.cameras.length > 0 || d.clientName.trim() !== '';
  }

  function archive(d: InstallationData = data, silent = false) {
    const entry: InstallationReport = { ...d, savedAt: new Date().toISOString() };
    const next = [entry, ...reports.filter((r) => r.id !== d.id)].slice(0, MAX_REPORTS);
    storage.set(KEYS.reports, next);
    setReports(next);
    if (!silent) showToast('Rapport archivé dans l’historique.', 'success');
  }

  function newReport() {
    if (hasContent(data)) archive(data, true);
    const fresh = createEmptyReport();
    setData(fresh);
    resetForm(fresh);
    showToast('Nouveau rapport prêt.', 'success');
  }

  function loadReport(r: InstallationReport) {
    const { savedAt: _savedAt, ...rest } = r;
    void _savedAt;
    if (hasContent(data) && data.id !== r.id) archive(data, true);
    setData(rest);
    resetForm(rest);
    setHistoryOpen(false);
    showToast(`Rapport ${r.number} chargé.`, 'success');
  }

  async function deleteReport(r: InstallationReport) {
    const ok = await requestConfirm({
      title: `Supprimer ${r.number} ?`,
      message: 'Ce rapport sera retiré de l’historique.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    const next = reports.filter((x) => x.id !== r.id);
    storage.set(KEYS.reports, next);
    setReports(next);
  }

  function validateReport(): boolean {
    if (!data.clientName.trim()) {
      showToast('Renseignez le nom du client.', 'warning');
      return false;
    }
    if (data.cameras.length === 0) {
      showToast('Ajoutez au moins une caméra.', 'warning');
      return false;
    }
    return true;
  }

  function handleExportPDF() {
    if (!validateReport()) return;
    try {
      exportInstallationPDF({ data, company, themeColor });
      archive(data, true);
      showToast('PDF généré.', 'success');
    } catch {
      showToast('Impossible de générer le PDF.', 'error');
    }
  }

  async function handleShare() {
    if (!validateReport()) return;
    try {
      const { blob, fileName } = exportInstallationPDF({ data, company, themeColor, output: 'blob' });
      if (!blob) throw new Error('no-blob');
      archive(data, true);
      const file = new File([blob], fileName, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare && nav.canShare({ files: [file] })) {
        try {
          await nav.share({
            files: [file],
            title: `Rapport d'installation ${data.number}`,
            text: `Rapport d'installation ${data.number} — ${data.clientName}`,
          });
        } catch (err) {
          if ((err as DOMException)?.name !== 'AbortError') throw err;
        }
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Partage indisponible sur cet appareil : le PDF a été téléchargé.', 'info');
    } catch {
      showToast('Impossible de préparer le PDF à partager.', 'error');
    }
  }

  function handleCreateInvoice() {
    if (!validateReport()) return;
    const groups = new Map<string, { qty: number; names: string[] }>();
    data.cameras.forEach((c) => {
      const key = c.model.trim() || 'caméra de surveillance';
      const g = groups.get(key) ?? { qty: 0, names: [] };
      g.qty += 1;
      g.names.push(c.name);
      groups.set(key, g);
    });
    const items = [...groups.entries()].map(([model, g]) => ({
      description: `Fourniture et installation caméra ${model}`,
      note: g.names.join(', '),
      qty: g.qty,
      price: 0,
    }));
    if (data.nvrModel.trim()) {
      items.push({
        description: `Enregistreur ${data.nvrModel.trim()}`,
        note: [data.nvrDisk.trim() && `Disque ${data.nvrDisk.trim()}`].filter(Boolean).join(' '),
        qty: 1,
        price: 0,
      });
    }
    const pending: PendingInvoiceData = {
      client: { name: data.clientName, address: data.siteAddress, extra: '', ifu: '' },
      emitter: {
        name: company.name,
        address: company.address,
        extra: company.extra,
        tel: company.tel,
        logo: company.logo,
      },
      items,
    };
    storage.set(KEYS.pending, pending);
    archive(data, true);
    showToast('Données transférées vers la facturation.', 'success');
    onNavigate('facture');
  }

  const btn =
    'inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[10px] border px-3 text-sm font-semibold';

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 px-3 py-4 sm:px-6 sm:py-6">
      <Card title="Rapport d’installation" subtitle={`${data.number} · dossier de livraison du chantier`}>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setHistoryOpen((v) => !v)} className={`${btn} border-slate-300 bg-white text-slate-800`}>
            <History className="h-4 w-4" />
            Historique ({reports.length})
          </button>
          <button type="button" onClick={() => void handleShare()} className={`${btn} border-sky-200 bg-sky-50 text-sky-800`}>
            <Share2 className="h-4 w-4" />
            Partager
          </button>
          <button type="button" onClick={handleExportPDF} className={`${btn} border-[var(--primary)] bg-[var(--primary)] text-white`}>
            <FileText className="h-4 w-4" />
            Export PDF
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => archive()} className={`${btn} border-slate-300 bg-white text-slate-800`}>
            <Save className="h-4 w-4" />
            Archiver
          </button>
          <button type="button" onClick={handleCreateInvoice} className={`${btn} border-indigo-200 bg-indigo-50 text-indigo-800`}>
            <ReceiptText className="h-4 w-4" />
            Créer la facture
          </button>
          <button type="button" onClick={newReport} className={`${btn} border-amber-700 bg-amber-700 text-white`}>
            <FilePlus2 className="h-4 w-4" />
            Nouveau
          </button>
        </div>
      </Card>

      {historyOpen && (
        <Card title="Historique des rapports">
          {reports.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun rapport archivé pour l’instant.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-slate-100">
              {reports.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {r.number} · {r.clientName || 'Sans client'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDateFR(r.date)} · {r.cameras.length} caméra{r.cameras.length > 1 ? 's' : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-3 text-xs font-semibold">
                    <button type="button" onClick={() => loadReport(r)} className="min-h-[36px] text-[var(--primary)] underline">
                      Ouvrir
                    </button>
                    <button type="button" onClick={() => void deleteReport(r)} className="min-h-[36px] text-red-700 underline">
                      Supprimer
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card title="Chantier">
        <Field label="Client">
          <input className={inputCls} value={data.clientName} onChange={(e) => patch({ clientName: e.target.value })} placeholder="Nom du client" />
        </Field>
        <Field label="Site / adresse">
          <input className={inputCls} value={data.siteAddress} onChange={(e) => patch({ siteAddress: e.target.value })} placeholder="Adresse du chantier" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Date">
            <input type="date" className={inputCls} value={data.date} onChange={(e) => patch({ date: e.target.value })} />
          </Field>
          <Field label="Technicien">
            <input className={inputCls} value={data.technician} onChange={(e) => patch({ technician: e.target.value })} placeholder="Nom" />
          </Field>
        </div>
      </Card>

      <Card title="Enregistreur et réseau">
        <Field label="Enregistreur (NVR / DVR) — modèle">
          <input className={inputCls} value={data.nvrModel} onChange={(e) => patch({ nvrModel: e.target.value })} placeholder="Ex : Hikvision DS-7608NI" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Adresse IP du NVR">
            <input
              inputMode="decimal"
              className={inputCls}
              value={data.nvrIp}
              onChange={(e) => patch({ nvrIp: e.target.value })}
              placeholder="192.168.1.100"
              aria-invalid={data.nvrIp.trim() !== '' && !IPV4.test(data.nvrIp.trim())}
            />
          </Field>
          <Field label="Disque">
            <input className={inputCls} value={data.nvrDisk} onChange={(e) => patch({ nvrDisk: e.target.value })} placeholder="4 To" />
          </Field>
        </div>
        {data.nvrIp.trim() !== '' && !IPV4.test(data.nvrIp.trim()) && (
          <p className="text-xs font-semibold text-red-700">Adresse IP du NVR invalide.</p>
        )}
      </Card>

      <div ref={formRef} className="scroll-mt-20">
        <Card
          title={editingId ? 'Modifier la caméra' : 'Ajouter une caméra'}
          subtitle={editingId ? undefined : 'Le nom, l’adresse IP et le canal suivants sont proposés automatiquement.'}
        >
          <Field label="Nom affiché à l’écran">
            <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="CAM 01 — Entrée" />
          </Field>
          <Field label="Emplacement">
            <input className={inputCls} value={form.emplacement} onChange={(e) => setForm({ ...form, emplacement: e.target.value })} placeholder="Hall d’accueil" />
          </Field>
          <Field label="Modèle">
            <input className={inputCls} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="DS-2CD2143G2-I" />
          </Field>
          <Field label="Numéro de série (facultatif)">
            <input className={inputCls} value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })} />
          </Field>
          <div className="grid grid-cols-[1fr_88px] gap-2">
            <Field label="Adresse IP">
              <input
                inputMode="decimal"
                className={`${inputCls} ${ipInvalid || ipOwner ? 'border-red-500' : ''}`}
                value={form.ip}
                onChange={(e) => setForm({ ...form, ip: e.target.value })}
                placeholder="192.168.1.101"
                aria-invalid={ipInvalid || Boolean(ipOwner)}
              />
            </Field>
            <Field label="Canal NVR">
              <input inputMode="numeric" className={inputCls} value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} />
            </Field>
          </div>
          {ipInvalid && <p className="-mt-1 text-xs font-semibold text-red-700">Format invalide. Exemple : 192.168.1.101</p>}
          {ipOwner && (
            <div className="-mt-1 flex flex-wrap items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <span>Cette adresse est déjà utilisée par {ipOwner}.</span>
              {ipSuggestion && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, ip: ipSuggestion })}
                  className="min-h-[32px] rounded-md border border-red-300 bg-white px-2.5 text-red-800"
                >
                  Utiliser {ipSuggestion}
                </button>
              )}
            </div>
          )}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Tests réalisés</span>
              <button
                type="button"
                onClick={() => setForm({ ...form, tests: form.tests.image && form.tests.night && form.tests.recording && form.tests.remote ? { ...NO_TESTS } : { ...ALL_TESTS } })}
                className="min-h-[32px] text-[var(--primary)] underline"
              >
                Tout cocher / décocher
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {TEST_LABELS.map(([key, label]) => {
                const on = form.tests[key];
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setForm({ ...form, tests: { ...form.tests, [key]: !on } })}
                    className={`min-h-[44px] rounded-full border px-3.5 text-sm font-semibold ${
                      on ? 'border-green-300 bg-green-100 text-green-900' : 'border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <Field label="Observations (facultatif)">
            <input className={inputCls} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          <div className="flex gap-2">
            {editingId && (
              <button
                type="button"
                onClick={() => resetForm(data)}
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[10px] border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800"
              >
                <X className="h-4 w-4" />
                Annuler
              </button>
            )}
            <button
              type="button"
              onClick={saveCamera}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[10px] bg-amber-700 px-4 text-base font-bold text-white"
            >
              {editingId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {editingId ? 'Enregistrer les modifications' : 'Ajouter la caméra'}
            </button>
          </div>
        </Card>
      </div>

      <Card
        title={`Caméras installées (${data.cameras.length})`}
        subtitle={data.cameras.length === 0 ? 'Aucune caméra pour l’instant.' : undefined}
      >
        {data.cameras.length > 0 && (
          <ul className="flex flex-col gap-2">
            {data.cameras.map((c) => {
              const okCount = Object.values(c.tests).filter(Boolean).length;
              const dup = c.ip && duplicateIps.has(c.ip.trim());
              return (
                <li key={c.id} className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 p-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-bold text-slate-900">
                      {c.name}
                      {c.emplacement && <span className="font-normal text-slate-600"> · {c.emplacement}</span>}
                    </p>
                    <p className="truncate text-xs text-slate-500">{[c.model, c.serialNumber && `S/N ${c.serialNumber}`].filter(Boolean).join(' · ') || 'Modèle non renseigné'}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-mono font-semibold ${dup ? 'text-red-700' : 'text-slate-800'}`}>{c.ip || 'IP ?'}</span>
                      {c.channel && <span className="text-slate-500">Canal {c.channel}</span>}
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${okCount === 4 ? 'bg-green-100 text-green-900' : 'bg-amber-100 text-amber-900'}`}>
                        Tests {okCount}/4
                      </span>
                      {dup && <span className="font-semibold text-red-700">IP en double</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button type="button" aria-label={`Modifier ${c.name}`} onClick={() => editCamera(c)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-700">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button type="button" aria-label={`Supprimer ${c.name}`} onClick={() => void removeCamera(c)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-red-200 text-red-700">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-center text-xs text-slate-500">Aucun mot de passe n’est inscrit dans le rapport.</p>
      </Card>
    </div>
  );
}
