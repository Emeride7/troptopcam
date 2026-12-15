import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Package,
  Pencil,
  Truck,
  Plus,
  Copy,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  Search,
  Share2,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import type { ConfirmOptions } from '../components/ConfirmModal';
import type {
  AibMode,
  InvoiceDocument,
  InvoiceItem,
  InvoiceMode,
  PendingInvoiceData,
  StoredClient,
  StoredItemPreset,
  TaxType,
  ToastType,
} from '../types';
import { exportInvoiceExcel } from '../utils/excelExport';
import { deliveryNoteNumber, exportDeliveryNotePDF, exportInvoicePDF } from '../utils/pdfExport';
import {
  clampNumber,
  computeInvoiceTotals,
  downscaleImageToDataURL,
  fmtMoney,
  storage,
  todayISO,
  uid,
} from '../utils/shared';

const STORAGE_KEYS = {
  draft: 'invoiceDraft.v2',
  history: 'invoiceHistory.v2',
  counters: 'invoiceCounters.v2',
  pending: 'pendingInvoiceData',
  clients: 'invoiceClients.v2',
  items: 'invoiceItems.v2',
};

type BillingSubTab = 'documents' | 'editor' | 'articles' | 'clients';

function addDaysISO(baseISO: string, days: number): string {
  const d = baseISO ? new Date(baseISO) : new Date();
  if (Number.isNaN(d.getTime())) return todayISO();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatDateFR(isoStr?: string): string {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString('fr-FR');
}

function pad3(n: string | number): string {
  return String(n).padStart(3, '0');
}

function getYearFromDate(docDate: string): string {
  const y = String(docDate || todayISO()).slice(0, 4);
  return /^\d{4}$/.test(y) ? y : String(new Date().getFullYear());
}

function getModePrefix(mode: InvoiceMode): string {
  if (mode === 'facture') return 'F';
  if (mode === 'commande') return 'BC';
  return 'PF';
}

function getModeTitle(mode: InvoiceMode): string {
  if (mode === 'facture') return 'FACTURE';
  if (mode === 'commande') return 'BON DE COMMANDE';
  return 'PRO FORMA';
}

function getModePaperHeading(mode: InvoiceMode): string {
  if (mode === 'facture') return 'Facture';
  if (mode === 'commande') return 'Bon de commande';
  return 'Facture proforma';
}

function normalizeMode(raw: unknown): InvoiceMode {
  if (raw === 'facture' || raw === 'commande') return raw;
  return 'proforma';
}

function normalizeDocNumber(raw: string, mode: InvoiceMode): string {
  const wantedPrefix = getModePrefix(mode);
  const cleaned = raw.replace(/\s+/g, '').replace(/_/g, '-');
  const m = /^(PF|BC|F)[-\s]?(\d{4})[-\s]?(\d{1,6})$/i.exec(cleaned);
  if (m) {
    return `${wantedPrefix}-${m[2]}-${pad3(m[3])}`;
  }
  return raw;
}

function generateNextNumber(mode: InvoiceMode, docDate: string): string {
  const rawCounters = storage.get<Record<string, number>>(STORAGE_KEYS.counters, {});
  const counters = typeof rawCounters === 'object' && rawCounters !== null ? { ...rawCounters } : {};
  const year = getYearFromDate(docDate);
  const key = `${mode}-${year}`;
  const next = (counters[key] || 0) + 1;
  counters[key] = next;
  storage.set(STORAGE_KEYS.counters, counters);
  return `${getModePrefix(mode)}-${year}-${pad3(next)}`;
}

const priceFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
function fmtPrice(n: number): string {
  return priceFormatter.format(n);
}

function createEmptyItem(): InvoiceItem {
  return { id: uid(), description: '', note: '', qty: 1, price: 0 };
}

function createInitialInvoice(): InvoiceDocument {
  const saved = storage.get<InvoiceDocument | null>(STORAGE_KEYS.draft, null);
  if (saved && Array.isArray(saved.items)) {
    const mode = normalizeMode(saved.mode);
    const docDate = saved.docDate || todayISO();
    const taxType: TaxType = saved.taxType === 'aib' ? 'aib' : 'tva';
    const aibMode: AibMode = saved.aibMode === 'add' ? 'add' : 'deduct';
    return {
      ...saved,
      id: saved.id || uid(),
      mode,
      docDate,
      dueDate: saved.dueDate || addDaysISO(docDate, 30),
      paid: Boolean(saved.paid),
      docNumber: saved.docNumber || generateNextNumber(mode, docDate),
      currency: saved.currency || 'CFA',
      taxType,
      aibMode,
      vatRate: saved.vatRate ?? (taxType === 'aib' ? 1 : 18),
      emitter: saved.emitter || { name: '', address: '', extra: '', tel: '' },
      client: saved.client || { name: '', address: '', extra: '', ifu: '' },
      logo: saved.logo || null,
      items: saved.items.length ? saved.items : [createEmptyItem()],
      updatedAt: saved.updatedAt || new Date().toISOString(),
    };
  }

  const today = todayISO();
  return {
    id: uid(),
    mode: 'proforma',
    docDate: today,
    dueDate: addDaysISO(today, 30),
    paid: false,
    docNumber: generateNextNumber('proforma', today),
    currency: 'CFA',
    taxType: 'tva',
    aibMode: 'deduct',
    vatRate: 18,
    emitter: { name: '', address: '', extra: '', tel: '' },
    client: { name: '', address: '', extra: '', ifu: '' },
    logo: null,
    items: [createEmptyItem()],
    updatedAt: new Date().toISOString(),
  };
}

function computeDocTotal(item: InvoiceDocument): number {
  return computeInvoiceTotals(item).total;
}

type DocStatusKind = 'ok' | 'wait' | 'late';

function getDocStatus(item: InvoiceDocument): DocStatusKind {
  if (item.paid) return 'ok';
  if (item.dueDate && item.dueDate < todayISO()) return 'late';
  return 'wait';
}

function getDocStatusLabel(item: InvoiceDocument): string {
  const status = getDocStatus(item);
  if (status === 'ok') {
    if (item.mode === 'facture') return 'Payée';
    if (item.mode === 'commande') return 'Confirmé';
    return 'Acceptée';
  }
  if (status === 'late') {
    return item.mode === 'proforma' ? 'Expirée' : 'À relancer';
  }
  return 'En attente';
}

interface PaperPreviewProps {
  document: InvoiceDocument;
}

function PaperPreview({ document: target }: PaperPreviewProps) {
  const curr = (target.currency || 'CFA').trim() || 'CFA';
  const totals = computeInvoiceTotals(target);

  const duePrefix = target.mode === 'proforma' ? 'valable jusqu’au' : 'à régler avant le';
  const recipientTitle =
    target.mode === 'facture'
      ? 'Facturé à'
      : target.mode === 'commande'
      ? 'Destinataire / Fournisseur'
      : 'Pour';

  return (
    <div className="paper-sheet rounded-xl border border-slate-200 bg-white p-5 text-[13px] leading-relaxed text-slate-900 sm:p-6">
      {/* En-tête papier */}
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="min-w-0">
          <h3 className="font-display text-xl font-extrabold tracking-tight text-slate-900">
            {getModePaperHeading(target.mode)} n° {target.docNumber || '—'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Émis le {formatDateFR(target.docDate)}
            {target.dueDate ? ` · ${duePrefix} ${formatDateFR(target.dueDate)}` : ''}
          </p>
        </div>

        {target.logo && (
          <img
            src={target.logo}
            alt="Logo"
            className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-contain p-1"
          />
        )}
      </div>

      {/* Émetteur & Destinataire */}
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <p className="font-bold text-slate-900">
            {target.emitter.name || 'Votre nom ou société'}
          </p>
          {target.emitter.address && <p className="text-slate-700">{target.emitter.address}</p>}
          {target.emitter.extra && <p className="text-slate-700">{target.emitter.extra}</p>}
          {target.emitter.tel && <p className="text-slate-700">Tél : {target.emitter.tel}</p>}
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
            {recipientTitle}
          </p>
          <p className="mt-0.5 font-bold text-slate-900">
            {target.client.name || 'Client non renseigné'}
          </p>
          {target.client.address && <p className="text-slate-700">{target.client.address}</p>}
          {target.client.extra && <p className="text-slate-700">{target.client.extra}</p>}
          {target.client.ifu && <p className="text-slate-700">IFU : {target.client.ifu}</p>}
        </div>
      </div>

      {/* Tableau des prestations */}
      <table className="mt-5 w-full border-collapse text-left">
        <thead>
          <tr className="border-b-2 border-slate-900 text-xs font-semibold text-slate-900">
            <th className="py-1.5 pr-2">Description</th>
            <th className="w-14 py-1.5 text-right">Qté</th>
            <th className="w-24 py-1.5 text-right">Prix</th>
            <th className="w-28 py-1.5 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {(target.items || []).map((item) => {
            const qty = clampNumber(item.qty);
            const price = clampNumber(item.price);
            const rowTot = qty * price;
            return (
              <tr key={item.id} className="border-b border-slate-200 align-top">
                <td className="py-2 pr-2">
                  <div className="font-medium text-slate-900">{item.description || '…'}</div>
                  {item.note && <div className="text-[11px] text-slate-500">{item.note}</div>}
                </td>
                <td className="font-mono-num py-2 text-right text-slate-700">{qty}</td>
                <td className="font-mono-num py-2 text-right text-slate-700 whitespace-nowrap">
                  {fmtMoney.format(price)}
                </td>
                <td className="font-mono-num py-2 text-right font-semibold text-slate-900 whitespace-nowrap">
                  {fmtMoney.format(rowTot)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Totaux */}
      <div className="mt-4 flex flex-col items-end space-y-1 text-right">
        <div className="text-slate-600">
          Sous-total HT :{' '}
          <span className="font-mono-num font-semibold text-slate-900">
            {fmtMoney.format(totals.subtotal)} {curr}
          </span>
        </div>
        <div className="text-slate-600">
          {totals.rate > 0 ? (
            <>
              {totals.taxLabel} :{' '}
              <span className="font-mono-num font-semibold text-slate-900">
                {totals.taxType === 'aib'
                  ? totals.aibMode === 'deduct'
                    ? '- '
                    : '+ '
                  : ''}
                {fmtMoney.format(totals.taxAmount)} {curr}
              </span>
            </>
          ) : (
            <span>{totals.taxNotApplicableLabel}</span>
          )}
        </div>
        <div className="font-display pt-1 text-base font-extrabold text-[var(--primary)]">
          {totals.totalLabel} :{' '}
          <span className="font-mono-num">
            {fmtMoney.format(totals.total)} {curr}
          </span>
        </div>
      </div>

      {/* Pied de page contextuel */}
      {target.mode === 'facture' ? (
        <div className="mt-6 flex items-end justify-between border-t border-slate-200 pt-4 text-xs text-slate-600">
          <div className="w-48 border-t border-dashed border-slate-400 pt-1.5">
            Signature &amp; Cachet
          </div>
          <span className="text-slate-500">
            {target.emitter.name || 'CamSuite'}
          </span>
        </div>
      ) : (
        <div className="mt-5 space-y-2.5">
          <div className="min-h-[72px] rounded border border-slate-800 p-2.5 text-xs text-slate-700">
            {target.mode === 'commande'
              ? 'Bon pour commande, date et signature'
              : 'Bon pour accord, date et signature du client'}
          </div>
          <p className="text-[11px] text-slate-500">
            {target.mode === 'proforma'
              ? 'Facture proforma : document non comptable valant offre commerciale avant émission de la facture définitive.'
              : 'Bon de commande établi sous réserve de disponibilité et des conditions convenues.'}
          </p>
        </div>
      )}
    </div>
  );
}

interface FacturePageProps {
  themeColor: string;
  showToast: (text: string, type?: ToastType) => void;
  requestConfirm: (options: ConfirmOptions) => Promise<boolean>;
}

export function FacturePage({
  themeColor,
  showToast,
  requestConfirm,
}: FacturePageProps) {
  const [doc, setDoc] = useState<InvoiceDocument>(() => createInitialInvoice());
  const [history, setHistory] = useState<InvoiceDocument[]>(() =>
    storage.get<InvoiceDocument[]>(STORAGE_KEYS.history, [])
  );
  const [clientsList, setClientsList] = useState<StoredClient[]>(() =>
    storage.get<StoredClient[]>(STORAGE_KEYS.clients, [])
  );
  const [itemPresets, setItemPresets] = useState<StoredItemPreset[]>(() =>
    storage.get<StoredItemPreset[]>(STORAGE_KEYS.items, [])
  );

  // Sous-navigation inspirée du modèle (Documents | Nouvelle | Clients)
  const [subTab, setSubTab] = useState<BillingSubTab>(() => {
    const hasPending = Boolean(storage.get<PendingInvoiceData | null>(STORAGE_KEYS.pending, null));
    if (hasPending) return 'editor';
    const hist = storage.get<InvoiceDocument[]>(STORAGE_KEYS.history, []);
    return hist.length > 0 ? 'documents' : 'editor';
  });
  const [viewingDocId, setViewingDocId] = useState<string | null>(null);
  const [docSearch, setDocSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | DocStatusKind>('all');
  const [emitterExpanded, setEmitterExpanded] = useState(() => {
    const saved = storage.get<InvoiceDocument | null>(STORAGE_KEYS.draft, null);
    return !saved?.emitter?.name;
  });
  const [mobileShowPreview, setMobileShowPreview] = useState(false);

  // Formulaire onglet Clients
  const [newClientName, setNewClientName] = useState('');
  const [newClientAddress, setNewClientAddress] = useState('');
  const [newClientExtra, setNewClientExtra] = useState('');
  const [newClientIfu, setNewClientIfu] = useState('');

  // Saisie fluide pour nombres
  const [draftNumeric, setDraftNumeric] = useState<Record<string, string>>({});

  const logoInputRef = useRef<HTMLInputElement>(null);
  const pendingCheckedRef = useRef(false);

  const syncClientsAndItems = useCallback((currentDoc: InvoiceDocument) => {
    const clients = storage.get<StoredClient[]>(STORAGE_KEYS.clients, []);
    const clientName = currentDoc.client.name.trim();
    if (clientName) {
      const entry: StoredClient = {
        name: clientName,
        address: currentDoc.client.address.trim(),
        extra: currentDoc.client.extra.trim(),
        ifu: currentDoc.client.ifu.trim(),
      };
      const idx = clients.findIndex((c) => c.name.toLowerCase() === clientName.toLowerCase());
      if (idx >= 0) clients[idx] = entry;
      else clients.unshift(entry);
      if (clients.length > 50) clients.length = 50;
      storage.set(STORAGE_KEYS.clients, clients);
      setClientsList([...clients]);
    }

    // Répertoire d'articles : on ajoute les nouveaux articles, sans modifier les prix existants
    const items = storage.get<StoredItemPreset[]>(STORAGE_KEYS.items, []);
    const seen = new Set<string>();
    let itemsChanged = false;
    for (const row of currentDoc.items) {
      const desc = row.description.trim();
      const price = clampNumber(row.price);
      if (!desc || price <= 0 || seen.has(desc.toLowerCase())) continue;
      seen.add(desc.toLowerCase());
      if (items.some((i) => i.description.toLowerCase() === desc.toLowerCase())) continue;
      items.unshift({ description: desc, price, updatedAt: new Date().toISOString() });
      itemsChanged = true;
    }
    if (itemsChanged) {
      if (items.length > 500) items.length = 500;
      storage.set(STORAGE_KEYS.items, items);
      setItemPresets([...items]);
    }
  }, []);

  // Sauvegarde automatique du brouillon
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ok = storage.set(STORAGE_KEYS.draft, doc);
      if (!ok) {
        showToast('Sauvegarde locale impossible (espace saturé ou navigation privée).', 'error');
      }
      syncClientsAndItems(doc);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [doc, showToast, syncClientsAndItems]);

  const archiveDocument = useCallback(
    (targetDoc: InvoiceDocument, silent = false) => {
      const entry: InvoiceDocument = {
        ...targetDoc,
        savedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const prev = storage.get<InvoiceDocument[]>(STORAGE_KEYS.history, []);
      const idx = prev.findIndex((item) => item.id === entry.id);
      const next =
        idx >= 0
          ? prev.map((item) => (item.id === entry.id ? entry : item))
          : [entry, ...prev].slice(0, 60);
      storage.set(STORAGE_KEYS.history, next);
      setHistory(next);
      syncClientsAndItems(entry);
      if (!silent) showToast('Document enregistré dans la liste.', 'success');
      return entry;
    },
    [showToast, syncClientsAndItems]
  );

  // Import sécurisé des données provenant du module Entretien
  useEffect(() => {
    if (pendingCheckedRef.current) return;
    pendingCheckedRef.current = true;

    const pending = storage.get<PendingInvoiceData | null>(STORAGE_KEYS.pending, null);
    if (!pending) return;

    const applyPending = async () => {
      const hasExistingContent =
        doc.client.name.trim() !== '' ||
        doc.items.some((it) => it.description.trim() !== '' || (it.qty > 0 && it.price > 0));

      if (hasExistingContent) {
        const ok = await requestConfirm({
          title: 'Importer le rapport de maintenance ?',
          message:
            'Un brouillon est déjà en cours. Voulez-vous le sauvegarder et le remplacer par les données du rapport d’entretien ?',
          confirmLabel: 'Sauvegarder et importer',
          cancelLabel: 'Conserver le brouillon',
        });
        if (!ok) {
          storage.remove(STORAGE_KEYS.pending);
          return;
        }
        archiveDocument(doc, true);
      }

      const knownPrices = storage.get<StoredItemPreset[]>(STORAGE_KEYS.items, []);
      const rememberedPrice = (description: string) =>
        knownPrices.find(
          (p) => p.description.trim().toLowerCase() === description.trim().toLowerCase()
        )?.price ?? 0;

      const nextItems: InvoiceItem[] =
        Array.isArray(pending.items) && pending.items.length > 0
          ? pending.items.map((it) => ({
              id: uid(),
              description: it.description || '',
              note: it.note || '',
              qty: clampNumber(it.qty, 1),
              // Prix du rapport s'il existe, sinon dernier prix utilisé pour la même description
              price: clampNumber(it.price, 0) || rememberedPrice(it.description || ''),
            }))
          : [createEmptyItem()];

      const today = todayISO();
      setDoc((prev) => ({
        ...prev,
        id: uid(),
        docDate: today,
        dueDate: addDaysISO(today, 30),
        paid: false,
        emitter: {
          name: prev.emitter.name || pending.emitter?.name || '',
          address: prev.emitter.address || pending.emitter?.address || '',
          extra: prev.emitter.extra || pending.emitter?.extra || '',
          tel: prev.emitter.tel || pending.emitter?.tel || '',
        },
        logo: prev.logo || pending.emitter?.logo || null,
        client: {
          name: pending.client?.name || '',
          address: pending.client?.address || '',
          extra: pending.client?.extra || '',
          ifu: pending.client?.ifu || '',
        },
        items: nextItems,
        updatedAt: new Date().toISOString(),
      }));
      setDraftNumeric({});
      setViewingDocId(null);
      setSubTab('editor');
      storage.remove(STORAGE_KEYS.pending);
      showToast('Données du rapport de maintenance importées.', 'success');
    };

    void applyPending();
  }, [archiveDocument, doc, requestConfirm, showToast]);

  // Raccourci Ctrl/Cmd+S
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        archiveDocument(doc, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [archiveDocument, doc]);

  const dashboardStats = useMemo(() => {
    let okSum = 0;
    let waitSum = 0;
    let lateSum = 0;
    for (const item of history) {
      const amount = computeDocTotal(item);
      const st = getDocStatus(item);
      if (st === 'ok') okSum += amount;
      else if (st === 'late') lateSum += amount;
      else waitSum += amount;
    }
    return { okSum, waitSum, lateSum };
  }, [history]);

  const filteredDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return history.filter((item) => {
      if (filterStatus !== 'all' && getDocStatus(item) !== filterStatus) return false;
      if (!q) return true;
      return [item.docNumber, item.client?.name, item.docDate, getModeTitle(item.mode)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [history, docSearch, filterStatus]);

  const viewedDocument = useMemo(() => {
    if (!viewingDocId) return null;
    return history.find((item) => item.id === viewingDocId) || null;
  }, [history, viewingDocId]);

  const currLabel = (doc.currency || 'CFA').trim() || 'CFA';

  function handleModeSwitch(mode: InvoiceMode) {
    setDoc((prev) => {
      const trimmed = prev.docNumber.trim();
      const nextNum = trimmed
        ? normalizeDocNumber(trimmed, mode)
        : generateNextNumber(mode, prev.docDate);
      return {
        ...prev,
        mode,
        docNumber: nextNum,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  function handleDateChange(newDate: string) {
    setDoc((prev) => {
      const cur = prev.docNumber.trim();
      const nextYear = getYearFromDate(newDate);
      const nextNum = /^(PF|BC|F)-\d{4}-\d{3,}$/i.test(cur)
        ? normalizeDocNumber(cur.replace(/-(\d{4})-/, `-${nextYear}-`), prev.mode)
        : prev.docNumber;
      return {
        ...prev,
        docDate: newDate,
        docNumber: nextNum,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  function handleClientNameChange(name: string) {
    const match = clientsList.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    setDoc((prev) => ({
      ...prev,
      client: match
        ? {
            name: match.name,
            address: match.address || prev.client.address,
            extra: match.extra || prev.client.extra,
            ifu: match.ifu || prev.client.ifu,
          }
        : { ...prev.client, name },
      updatedAt: new Date().toISOString(),
    }));
  }

  function selectClientPreset(clientName: string) {
    if (!clientName) return;
    const match = clientsList.find((c) => c.name === clientName);
    if (!match) return;
    setDoc((prev) => ({
      ...prev,
      client: { ...match },
      updatedAt: new Date().toISOString(),
    }));
  }

  function updateItem(id: string, patch: Partial<InvoiceItem>) {
    setDoc((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
      updatedAt: new Date().toISOString(),
    }));
  }

  function presetFor(description: string): StoredItemPreset | undefined {
    const d = description.trim().toLowerCase();
    return d ? itemPresets.find((p) => p.description.toLowerCase() === d) : undefined;
  }

  function detailsAsNote(details?: string): string {
    return (details || '').trim().replace(/\s*\n+\s*/g, ' · ').slice(0, 300);
  }

  function handleItemDescriptionChange(id: string, value: string) {
    const preset = presetFor(value);
    if (preset) {
      setDraftNumeric((prev) => {
        const copy = { ...prev };
        delete copy[`${id}-price`];
        return copy;
      });
      const current = doc.items.find((i) => i.id === id);
      const note = current && !current.note.trim() ? detailsAsNote(preset.details) : undefined;
      updateItem(id, {
        description: value,
        price: preset.price,
        ...(note ? { note } : {}),
      });
    } else {
      updateItem(id, { description: value });
    }
  }

  /** Enregistre l'article dans le répertoire dès que la ligne est complète (description + prix). */
  function rememberLine(id: string) {
    const row = doc.items.find((i) => i.id === id);
    if (!row) return;
    const desc = row.description.trim();
    const price = clampNumber(row.price);
    if (!desc || price <= 0) return;
    const items = storage.get<StoredItemPreset[]>(STORAGE_KEYS.items, []);
    if (items.some((i) => i.description.toLowerCase() === desc.toLowerCase())) return;
    const next = [{ description: desc, price, updatedAt: new Date().toISOString() }, ...items].slice(0, 500);
    storage.set(STORAGE_KEYS.items, next);
    setItemPresets(next);
    showToast(`« ${desc.length > 40 ? desc.slice(0, 40) + '…' : desc} » ajouté au répertoire d’articles.`, 'success');
  }

  function updatePresetPrice(description: string, price: number) {
    const items = storage.get<StoredItemPreset[]>(STORAGE_KEYS.items, []);
    const next = items.map((i) =>
      i.description.toLowerCase() === description.toLowerCase()
        ? { ...i, price, updatedAt: new Date().toISOString() }
        : i
    );
    storage.set(STORAGE_KEYS.items, next);
    setItemPresets(next);
    showToast('Prix du répertoire mis à jour.', 'success');
  }

  // --- Onglet Articles ---
  const [articleSearch, setArticleSearch] = useState('');
  const [articleForm, setArticleForm] = useState<{
    original: string | null;
    description: string;
    price: string;
    reference: string;
    details: string;
  } | null>(null);

  function openArticleForm(p?: StoredItemPreset) {
    setArticleForm({
      original: p ? p.description : null,
      description: p?.description ?? '',
      price: p ? String(p.price) : '',
      reference: p?.reference ?? '',
      details: p?.details ?? '',
    });
  }

  function saveArticle() {
    if (!articleForm) return;
    const description = articleForm.description.trim();
    const price = Number(articleForm.price.replace(',', '.'));
    if (!description) {
      showToast('Indiquez la désignation de l’article.', 'warning');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      showToast('Indiquez un prix valide.', 'warning');
      return;
    }
    const items = storage.get<StoredItemPreset[]>(STORAGE_KEYS.items, []);
    const clash = items.some(
      (i) =>
        i.description.toLowerCase() === description.toLowerCase() &&
        i.description !== articleForm.original
    );
    if (clash) {
      showToast('Un article porte déjà cette désignation.', 'error');
      return;
    }
    const entry: StoredItemPreset = {
      description,
      price,
      reference: articleForm.reference.trim() || undefined,
      details: articleForm.details.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    const next = articleForm.original
      ? items.map((i) => (i.description === articleForm.original ? entry : i))
      : [entry, ...items];
    storage.set(STORAGE_KEYS.items, next.slice(0, 500));
    setItemPresets(next.slice(0, 500));
    setArticleForm(null);
    showToast(articleForm.original ? 'Article modifié.' : 'Article ajouté au répertoire.', 'success');
  }

  async function deleteArticle(p: StoredItemPreset) {
    const ok = await requestConfirm({
      title: 'Supprimer cet article ?',
      message: `« ${p.description} » sera retiré du répertoire. Les documents déjà créés ne sont pas modifiés.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    const next = storage
      .get<StoredItemPreset[]>(STORAGE_KEYS.items, [])
      .filter((i) => i.description !== p.description);
    storage.set(STORAGE_KEYS.items, next);
    setItemPresets(next);
  }

  function addArticleToDoc(p: StoredItemPreset) {
    setDoc((prev) => {
      const line: InvoiceItem = {
        id: uid(),
        description: p.description,
        note: detailsAsNote(p.details),
        qty: 1,
        price: p.price,
      };
      const blank = prev.items.findIndex((i) => !i.description.trim() && !clampNumber(i.price));
      const items =
        blank >= 0 ? prev.items.map((it, idx) => (idx === blank ? line : it)) : [...prev.items, line];
      return { ...prev, items, updatedAt: new Date().toISOString() };
    });
    setViewingDocId(null);
    setSubTab('editor');
    showToast(`« ${p.description} » ajouté au document.`, 'success');
  }

  function handleNumericChange(rowId: string, field: 'qty' | 'price', raw: string) {
    const key = `${rowId}-${field}`;
    setDraftNumeric((prev) => ({ ...prev, [key]: raw }));
    const parsed = raw === '' ? 0 : Number(raw.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      updateItem(rowId, { [field]: Math.max(0, parsed) });
    }
  }

  function handleNumericBlur(rowId: string, field: 'qty' | 'price') {
    const key = `${rowId}-${field}`;
    setDraftNumeric((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }

  function removeItemRow(id: string) {
    setDoc((prev) => {
      const remaining = prev.items.filter((it) => it.id !== id);
      return {
        ...prev,
        items: remaining.length > 0 ? remaining : [createEmptyItem()],
        updatedAt: new Date().toISOString(),
      };
    });
  }

  function moveItemRow(id: string, direction: -1 | 1) {
    setDoc((prev) => {
      const list = [...prev.items];
      const idx = list.findIndex((it) => it.id === id);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return prev;
      const [moved] = list.splice(idx, 1);
      list.splice(targetIdx, 0, moved);
      return { ...prev, items: list, updatedAt: new Date().toISOString() };
    });
  }

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await downscaleImageToDataURL(file, { max: 360, quality: 0.86 });
      setDoc((prev) => ({ ...prev, logo: dataUrl, updatedAt: new Date().toISOString() }));
      showToast('Logo ajouté.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible de charger le logo.',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  }

  function validateBeforeExport(target: InvoiceDocument): boolean {
    if (!target.docNumber.trim()) {
      showToast('Veuillez renseigner le numéro du document.', 'error');
      return false;
    }
    const hasAny = target.items.some(
      (it) => it.description.trim() !== '' || (clampNumber(it.qty) > 0 && clampNumber(it.price) > 0)
    );
    if (!hasAny) {
      showToast('Ajoutez au moins une prestation non vide avant d’exporter.', 'error');
      return false;
    }
    return true;
  }

  function handleExportPDF(target: InvoiceDocument = doc) {
    if (!validateBeforeExport(target)) return;
    try {
      const { logoWarning } = exportInvoicePDF({ data: target, themeColor });
      if (logoWarning) {
        showToast('PDF généré (le logo n’a pas pu être intégré).', 'warning');
      } else {
        showToast('PDF téléchargé.', 'success');
      }
    } catch {
      showToast('Erreur lors de la génération du PDF.', 'error');
    }
  }

  function handleExportExcel(target: InvoiceDocument = doc) {
    if (!validateBeforeExport(target)) return;
    try {
      exportInvoiceExcel(target);
      showToast('Fichier Excel téléchargé.', 'success');
    } catch {
      showToast('Erreur lors de la génération Excel.', 'error');
    }
  }

  function startFreshDocument(prefillClient?: StoredClient, modeOverride?: InvoiceMode) {
    const today = todayISO();
    const targetMode = modeOverride || doc.mode;
    const nextNumber = generateNextNumber(targetMode, today);

    setDraftNumeric({});
    setDoc((prev) => ({
      id: uid(),
      mode: targetMode,
      docDate: today,
      dueDate: addDaysISO(today, 30),
      paid: false,
      docNumber: nextNumber,
      currency: prev.currency || 'CFA',
      taxType: prev.taxType === 'aib' ? 'aib' : 'tva',
      aibMode: prev.aibMode === 'add' ? 'add' : 'deduct',
      vatRate: prev.vatRate ?? (prev.taxType === 'aib' ? 1 : 18),
      emitter: prev.emitter,
      logo: prev.logo,
      client: prefillClient
        ? { ...prefillClient }
        : { name: '', address: '', extra: '', ifu: '' },
      items: [createEmptyItem()],
      updatedAt: new Date().toISOString(),
    }));
    setViewingDocId(null);
    setSubTab('editor');
  }

  async function handleNewDocumentWithConfirm() {
    const hasContent =
      doc.client.name.trim() !== '' ||
      doc.items.some((it) => it.description.trim() !== '' || (it.qty > 0 && it.price > 0));

    if (hasContent) {
      const ok = await requestConfirm({
        title: 'Créer un nouveau document ?',
        message:
          'Le document en cours sera enregistré dans votre liste avant d’ouvrir un nouveau document vierge.',
        confirmLabel: 'Nouveau document',
      });
      if (!ok) return;
      archiveDocument(doc, true);
    }

    startFreshDocument();
    showToast('Nouveau document prêt.', 'success');
  }

  function handleValidateAndSaveEditor(e: React.FormEvent) {
    e.preventDefault();
    if (!validateBeforeExport(doc)) return;
    const saved = archiveDocument(doc, true);
    setViewingDocId(saved.id);
    setSubTab('documents');
    showToast('Document validé et enregistré.', 'success');
  }

  function getLinkedInvoice(item: InvoiceDocument): InvoiceDocument | undefined {
    if (!item.invoiceId) return undefined;
    return history.find((h) => h.id === item.invoiceId);
  }

  function handleSetPaid(item: InvoiceDocument, paid: boolean) {
    // Un pro forma validé devient automatiquement une facture (une seule fois)
    const copy =
      paid && normalizeMode(item.mode) === 'proforma' && !getLinkedInvoice(item)
        ? buildCopyOf(item, 'facture')
        : null;
    const link = copy ? { invoiceId: copy.id } : {};

    const next = history.map((h) =>
      h.id === item.id ? { ...h, paid, ...link, updatedAt: new Date().toISOString() } : h
    );
    storage.set(STORAGE_KEYS.history, next);
    setHistory(next);
    if (doc.id === item.id) {
      setDoc((prev) => ({ ...prev, paid, ...link }));
    }

    if (copy) {
      archiveDocument(copy, true);
      setFilterStatus('all');
      setDocSearch('');
      setViewingDocId(copy.id);
      setSubTab('documents');
      showToast(`Pro forma accepté : facture ${copy.docNumber} créée.`, 'success');
      return;
    }
    showToast(
      paid ? 'Document marqué comme validé.' : 'Document remis en attente.',
      'success'
    );
  }

  function handleMarkPaid(item: InvoiceDocument) {
    handleSetPaid(item, true);
  }

  function handleMarkPending(item: InvoiceDocument) {
    handleSetPaid(item, false);
  }

  function buildCopyOf(item: InvoiceDocument, targetMode: InvoiceMode): InvoiceDocument {
    const today = todayISO();
    // Garde-fou : ne jamais réutiliser un numéro déjà présent dans la liste
    const used = new Set(
      storage.get<InvoiceDocument[]>(STORAGE_KEYS.history, []).map((h) => h.docNumber)
    );
    let nextNumber = generateNextNumber(targetMode, today);
    for (let i = 0; used.has(nextNumber) && i < 1000; i++) {
      nextNumber = generateNextNumber(targetMode, today);
    }
    return {
      ...item,
      id: uid(),
      mode: targetMode,
      docNumber: nextNumber,
      docDate: today,
      dueDate: addDaysISO(today, 30),
      paid: false,
      invoiceId: undefined,
      savedAt: undefined,
      items: item.items.map((it) => ({ ...it, id: uid() })),
      client: { ...item.client },
      emitter: { ...item.emitter },
      updatedAt: new Date().toISOString(),
    };
  }

  async function handleConvertToInvoice(item: InvoiceDocument) {
    const existing = getLinkedInvoice(item);
    if (existing) {
      setViewingDocId(existing.id);
      setSubTab('documents');
      showToast(`Ce pro forma a déjà la facture ${existing.docNumber}.`, 'info');
      return;
    }
    const ok = await requestConfirm({
      title: `Convertir ${item.docNumber} en facture ?`,
      message:
        'Une nouvelle facture sera créée avec le même client, les mêmes lignes et les mêmes prix. Le pro forma sera marqué comme accepté.',
      confirmLabel: 'Créer la facture',
    });
    if (!ok) return;
    handleSetPaid(item, true);
  }

  function handleDuplicate(item: InvoiceDocument) {
    const copy = buildCopyOf(item, normalizeMode(item.mode));
    setDraftNumeric({});
    setDoc(copy);
    setViewingDocId(null);
    setSubTab('editor');
    showToast(`Copie de ${item.docNumber} prête : ${copy.docNumber}.`, 'success');
  }

  /** Ouvre le partage du téléphone avec le PDF ; sinon télécharge le fichier. */
  async function shareOrDownload(blob: Blob, fileName: string, title: string, text: string) {
    const file = new File([blob], fileName, { type: 'application/pdf' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare && nav.canShare({ files: [file] })) {
      try {
        await nav.share({ files: [file], title, text });
      } catch (err) {
        // Annulation par l'utilisateur : rien à signaler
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
  }

  async function handleSharePDF(target: InvoiceDocument = doc) {
    if (!validateBeforeExport(target)) return;
    try {
      const { blob, fileName } = exportInvoicePDF({ data: target, themeColor, output: 'blob' });
      if (!blob) throw new Error('no-blob');
      await shareOrDownload(
        blob,
        fileName,
        `${getModeTitle(target.mode)} ${target.docNumber}`,
        `${getModePaperHeading(target.mode)} ${target.docNumber}`
      );
    } catch {
      showToast('Impossible de préparer le PDF à partager.', 'error');
    }
  }

  /** Bordereau de livraison : réservé aux factures validées. */
  async function handleDeliveryNote(item: InvoiceDocument, share: boolean) {
    if (normalizeMode(item.mode) !== 'facture' || !item.paid) {
      showToast('Le bordereau est disponible pour les factures validées.', 'warning');
      return;
    }
    if (!validateBeforeExport(item)) return;
    try {
      const out = exportDeliveryNotePDF({ data: item, themeColor, output: share ? 'blob' : 'save' });
      if (!share) {
        showToast(`Bordereau ${deliveryNoteNumber(item)} généré.`, 'success');
        return;
      }
      if (!out.blob) throw new Error('no-blob');
      await shareOrDownload(
        out.blob,
        out.fileName,
        `Bordereau de livraison ${deliveryNoteNumber(item)}`,
        `Bordereau de livraison ${deliveryNoteNumber(item)} — facture ${item.docNumber}`
      );
    } catch {
      showToast('Impossible de générer le bordereau.', 'error');
    }
  }

  function handleEditArchivedDoc(item: InvoiceDocument) {
    setDraftNumeric({});
    setDoc({
      ...item,
      mode: normalizeMode(item.mode),
      taxType: item.taxType === 'aib' ? 'aib' : 'tva',
      aibMode: item.aibMode === 'add' ? 'add' : 'deduct',
      dueDate: item.dueDate || addDaysISO(item.docDate || todayISO(), 30),
      items: item.items?.length ? item.items : [createEmptyItem()],
      updatedAt: new Date().toISOString(),
    });
    setViewingDocId(null);
    setSubTab('editor');
    showToast(`Édition de ${item.docNumber}`, 'info');
  }

  function handleTaxTypeSwitch(nextType: TaxType) {
    setDraftNumeric((prev) => {
      const copy = { ...prev };
      delete copy['doc-vatRate'];
      return copy;
    });
    setDoc((prev) => {
      const currentRate = clampNumber(prev.vatRate);
      let nextRate = currentRate;
      if (nextType === 'aib' && (currentRate === 18 || currentRate === 0)) {
        nextRate = 1;
      } else if (nextType === 'tva' && (currentRate === 1 || currentRate === 3 || currentRate === 5)) {
        nextRate = 18;
      }
      return {
        ...prev,
        taxType: nextType,
        aibMode: prev.aibMode || 'deduct',
        vatRate: nextRate,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  function handleTaxRatePreset(rate: number) {
    setDraftNumeric((prev) => {
      const copy = { ...prev };
      delete copy['doc-vatRate'];
      return copy;
    });
    setDoc((prev) => ({
      ...prev,
      vatRate: rate,
      updatedAt: new Date().toISOString(),
    }));
  }

  async function handleDeleteHistoryItem(item: InvoiceDocument) {
    const token = (item.docNumber || '').trim();
    const ok = await requestConfirm({
      title: 'Supprimer ce document ?',
      message: `Cette action est irréversible. Document : ${token || 'Sans numéro'} (${item.client?.name || 'Inconnu'}).`,
      confirmLabel: 'Supprimer définitivement',
      danger: true,
      requireExactText: token || undefined,
    });
    if (!ok) return;

    const next = history.filter((h) => h.id !== item.id);
    storage.set(STORAGE_KEYS.history, next);
    setHistory(next);
    if (viewingDocId === item.id) setViewingDocId(null);
    showToast('Document supprimé.', 'success');
  }

  function handleAddClient(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = newClientName.trim();
    if (!trimmedName) return;
    const entry: StoredClient = {
      name: trimmedName,
      address: newClientAddress.trim(),
      extra: newClientExtra.trim(),
      ifu: newClientIfu.trim(),
    };
    const existsIdx = clientsList.findIndex(
      (c) => c.name.toLowerCase() === trimmedName.toLowerCase()
    );
    const nextClients =
      existsIdx >= 0
        ? clientsList.map((c, idx) => (idx === existsIdx ? entry : c))
        : [entry, ...clientsList].slice(0, 50);

    storage.set(STORAGE_KEYS.clients, nextClients);
    setClientsList(nextClients);
    setNewClientName('');
    setNewClientAddress('');
    setNewClientExtra('');
    setNewClientIfu('');
    showToast(existsIdx >= 0 ? 'Client mis à jour.' : 'Client ajouté.', 'success');
  }

  async function handleDeleteClient(client: StoredClient) {
    const ok = await requestConfirm({
      title: 'Supprimer ce client ?',
      message: `Voulez-vous retirer « ${client.name} » de votre répertoire clients ?`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;

    const next = clientsList.filter((c) => c.name.toLowerCase() !== client.name.toLowerCase());
    storage.set(STORAGE_KEYS.clients, next);
    setClientsList(next);
    showToast('Client supprimé.', 'success');
  }

  return (
    <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
      {/* Sous-barre du module : Titre + Onglets Documents / Nouvelle / Clients */}
      <div className="no-print mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            Pro forma, Factures &amp; Commandes
          </h1>
          <p className="text-xs text-slate-500">
            Suivi des documents, aperçu papier en direct et répertoire clients
          </p>
        </div>

        <nav
          className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:flex sm:w-auto"
          aria-label="Sous-navigation facturation"
        >
          <button
            type="button"
            onClick={() => {
              setViewingDocId(null);
              setSubTab('documents');
            }}
            className={`min-h-[38px] rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:px-3 sm:text-sm ${
              subTab === 'documents'
                ? 'bg-[var(--primary)] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Documents ({history.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setViewingDocId(null);
              setSubTab('editor');
            }}
            className={`min-h-[38px] rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:px-3 sm:text-sm ${
              subTab === 'editor'
                ? 'bg-[var(--primary)] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Éditeur
          </button>
          <button
            type="button"
            onClick={() => {
              setViewingDocId(null);
              setSubTab('articles');
            }}
            className={`min-h-[38px] rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:px-3 sm:text-sm ${
              subTab === 'articles'
                ? 'bg-[var(--primary)] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Articles ({itemPresets.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setViewingDocId(null);
              setSubTab('clients');
            }}
            className={`min-h-[38px] rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:px-3 sm:text-sm ${
              subTab === 'clients'
                ? 'bg-[var(--primary)] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Clients ({clientsList.length})
          </button>
        </nav>
      </div>

      {/* VUE 1A : DÉTAIL D'UN DOCUMENT SÉLECTIONNÉ */}
      {subTab === 'documents' && viewedDocument && (
        <div className="space-y-4">
          <div className="no-print flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewingDocId(null)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Retour à la liste</span>
              </button>
              <span
                className={`text-xs font-bold ${
                  getDocStatus(viewedDocument) === 'ok'
                    ? 'text-emerald-700'
                    : getDocStatus(viewedDocument) === 'late'
                    ? 'text-red-700'
                    : 'text-amber-700'
                }`}
              >
                {getDocStatusLabel(viewedDocument)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              {!viewedDocument.paid && (
                <button
                  type="button"
                  onClick={() => handleMarkPaid(viewedDocument)}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>
                    {normalizeMode(viewedDocument.mode) === 'proforma' ? 'Valider et facturer' : 'Valider'}
                  </span>
                </button>
              )}
              {viewedDocument.paid && (
                <button
                  type="button"
                  onClick={() => handleMarkPending(viewedDocument)}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Remettre en attente</span>
                </button>
              )}
              {normalizeMode(viewedDocument.mode) === 'proforma' &&
                (getLinkedInvoice(viewedDocument) || viewedDocument.paid) && (
                  <button
                    type="button"
                    onClick={() => void handleConvertToInvoice(viewedDocument)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <ReceiptText className="h-3.5 w-3.5" />
                    <span>
                      {getLinkedInvoice(viewedDocument)
                        ? `Voir la facture ${getLinkedInvoice(viewedDocument)?.docNumber}`
                        : 'Convertir en facture'}
                    </span>
                  </button>
                )}
              {normalizeMode(viewedDocument.mode) === 'facture' && viewedDocument.paid && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleDeliveryNote(viewedDocument, false)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    <span>Bordereau de livraison</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeliveryNote(viewedDocument, true)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Partager le bordereau</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handleDuplicate(viewedDocument)}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Dupliquer</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSharePDF(viewedDocument)}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Partager</span>
              </button>
              <button
                type="button"
                onClick={() => handleEditArchivedDoc(viewedDocument)}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Modifier</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Imprimer</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportPDF(viewedDocument)}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportExcel(viewedDocument)}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          <div className="mx-auto max-w-2xl">
            <PaperPreview document={viewedDocument} />
          </div>
        </div>
      )}

      {/* VUE 1B : LISTE DES DOCUMENTS + BARRE KPI JOINTE */}
      {subTab === 'documents' && !viewedDocument && (
        <div className="space-y-5">
          {/* Barre KPI jointe 3 colonnes */}
          <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white">
            <div className="p-3 sm:px-5 sm:py-4">
              <p className="font-mono-num truncate text-base font-extrabold text-slate-900 sm:text-xl">
                {fmtMoney.format(dashboardStats.okSum)}{' '}
                <span className="text-[11px] font-medium text-slate-500 sm:text-xs">{currLabel}</span>
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 sm:text-xs">Acceptés</p>
            </div>
            <div className="p-3 sm:px-5 sm:py-4">
              <p className="font-mono-num truncate text-base font-extrabold text-slate-900 sm:text-xl">
                {fmtMoney.format(dashboardStats.waitSum)}{' '}
                <span className="text-[11px] font-medium text-slate-500 sm:text-xs">{currLabel}</span>
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 sm:text-xs">En attente</p>
            </div>
            <div className="p-3 sm:px-5 sm:py-4">
              <p className="font-mono-num truncate text-base font-extrabold text-red-700 sm:text-xl">
                {fmtMoney.format(dashboardStats.lateSum)}{' '}
                <span className="text-[11px] font-medium text-red-500 sm:text-xs">{currLabel}</span>
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 sm:text-xs">Expirés</p>
            </div>
          </div>

          {/* Barre d'actions liste */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">Vos documents</h2>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="search"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Rechercher N°, client, type..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:w-56 sm:py-1.5 sm:text-sm"
              />
              <button
                type="button"
                onClick={handleNewDocumentWithConfirm}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 whitespace-nowrap sm:min-h-0 sm:text-sm"
              >
                <FilePlus2 className="h-4 w-4" />
                <span>Nouveau document</span>
              </button>
            </div>
          </div>

          {/* Filtre par statut */}
          <div className="no-print -mt-2 flex flex-wrap gap-2">
            {(
              [
                ['all', 'Tous'],
                ['wait', 'En attente'],
                ['late', 'En retard'],
                ['ok', 'Validés'],
              ] as Array<['all' | DocStatusKind, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilterStatus(value)}
                className={`min-h-[34px] rounded-full border px-3.5 py-1 text-xs font-semibold ${
                  filterStatus === value
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Liste plate des documents */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredDocuments.length === 0 ? (
              <div className="px-4 py-12 text-center text-sm text-slate-500">
                {docSearch || filterStatus !== 'all'
                  ? 'Aucun document ne correspond à votre recherche.'
                  : 'Aucun document enregistré pour le moment. Créez le premier depuis l’onglet Éditeur.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredDocuments.map((item) => {
                  const total = computeDocTotal(item);
                  const status = getDocStatus(item);
                  const label = getDocStatusLabel(item);
                  const curr = (item.currency || 'CFA').trim() || 'CFA';

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-slate-50/70 sm:px-5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setViewingDocId(item.id)}
                          className="text-left font-bold text-slate-900 hover:text-[var(--primary)] hover:underline"
                        >
                          {getModeTitle(item.mode)}{' '}
                          <span className="font-mono-num">{item.docNumber || '—'}</span>
                        </button>
                        <span className="font-mono-num shrink-0 font-bold text-slate-900">
                          {fmtMoney.format(total)} {curr}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500">
                          {item.client?.name || 'Client non renseigné'} ·{' '}
                          {item.dueDate
                            ? `échéance ${formatDateFR(item.dueDate)}`
                            : `émis le ${formatDateFR(item.docDate)}`}
                        </span>

                        <div className="flex flex-wrap items-center gap-3">
                          <span
                            className={`font-semibold ${
                              status === 'ok'
                                ? 'text-emerald-700'
                                : status === 'late'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {label}
                          </span>

                          {!item.paid && (
                            <button
                              type="button"
                              onClick={() => handleMarkPaid(item)}
                              className="font-semibold text-[var(--primary)] underline hover:opacity-80"
                            >
                              {normalizeMode(item.mode) === 'proforma' ? 'Valider et facturer' : 'Valider'}
                            </button>
                          )}

                          {item.paid && (
                            <button
                              type="button"
                              onClick={() => handleMarkPending(item)}
                              className="font-semibold text-amber-700 underline hover:opacity-80"
                            >
                              Remettre en attente
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setViewingDocId(item.id)}
                            className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Aperçu</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleEditArchivedDoc(item)}
                            className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Éditer</span>
                          </button>

                          {normalizeMode(item.mode) === 'proforma' &&
                            (getLinkedInvoice(item) || item.paid) && (
                              <button
                                type="button"
                                onClick={() => void handleConvertToInvoice(item)}
                                className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:text-indigo-900"
                              >
                                <ReceiptText className="h-3.5 w-3.5" />
                                <span>
                                  {getLinkedInvoice(item)
                                    ? `Voir ${getLinkedInvoice(item)?.docNumber}`
                                    : 'En facture'}
                                </span>
                              </button>
                            )}

                          {normalizeMode(item.mode) === 'facture' && item.paid && (
                            <button
                              type="button"
                              onClick={() => void handleDeliveryNote(item, false)}
                              className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900"
                            >
                              <Truck className="h-3.5 w-3.5" />
                              <span>Bordereau</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDuplicate(item)}
                            className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>Dupliquer</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteHistoryItem(item)}
                            aria-label="Supprimer ce document"
                            className="inline-flex items-center gap-1 font-medium text-red-600 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* VUE 2 : ÉDITEUR SPLIT 2 COLONNES (Formulaire à gauche + Aperçu papier à droite) */}
      {subTab === 'editor' && (
        <div className="space-y-4">
          {/* Barre d'actions éditeur */}
          <div className="no-print flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                Brouillon en cours · <span className="font-mono-num text-slate-900">{doc.docNumber}</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileShowPreview((prev) => !prev)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 lg:hidden"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{mobileShowPreview ? 'Masquer aperçu' : 'Voir aperçu'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <button
                type="button"
                onClick={() => archiveDocument(doc, false)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-0"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Enregistrer</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-0"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Imprimer</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportPDF(doc)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 sm:min-h-0"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSharePDF(doc)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 sm:min-h-0"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Partager</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportExcel(doc)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 sm:min-h-0"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={handleNewDocumentWithConfirm}
                className="col-span-2 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 sm:col-span-1 sm:min-h-0"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>Nouveau</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
            {/* COLONNE GAUCHE : FORMULAIRE */}
            <form
              onSubmit={handleValidateAndSaveEditor}
              className="no-print space-y-5 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-6"
            >
              {/* Type de document */}
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Type de document
                </span>
                <div
                  className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1"
                  role="tablist"
                  aria-label="Type de document"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={doc.mode === 'proforma'}
                    onClick={() => handleModeSwitch('proforma')}
                    className={`min-h-[38px] rounded-md px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap sm:text-xs ${
                      doc.mode === 'proforma'
                        ? 'bg-[var(--primary)] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    PRO FORMA
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={doc.mode === 'facture'}
                    onClick={() => handleModeSwitch('facture')}
                    className={`min-h-[38px] rounded-md px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap sm:text-xs ${
                      doc.mode === 'facture'
                        ? 'bg-[var(--primary)] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    FACTURE
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={doc.mode === 'commande'}
                    onClick={() => handleModeSwitch('commande')}
                    className={`min-h-[38px] rounded-md px-2 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap sm:text-xs ${
                      doc.mode === 'commande'
                        ? 'bg-[var(--primary)] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span className="sm:hidden">COMMANDE</span>
                    <span className="hidden sm:inline">BON DE COMMANDE</span>
                  </button>
                </div>
              </div>

              {/* Référence & Dates */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="docNumber" className="mb-1 block text-xs font-semibold text-slate-600">
                    N° de document
                  </label>
                  <input
                    id="docNumber"
                    type="text"
                    value={doc.docNumber}
                    onChange={(e) =>
                      setDoc((prev) => ({ ...prev, docNumber: e.target.value }))
                    }
                    placeholder={`${getModePrefix(doc.mode)}-2026-001`}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-base font-semibold text-slate-900 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="docDate" className="mb-1 block text-xs font-semibold text-slate-600">
                    Date d'émission
                  </label>
                  <input
                    id="docDate"
                    type="date"
                    value={doc.docDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-800 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="docDueDate" className="mb-1 block text-xs font-semibold text-slate-600">
                    {doc.mode === 'proforma' ? 'Valable jusqu’au' : 'À régler avant le'}
                  </label>
                  <input
                    id="docDueDate"
                    type="date"
                    value={doc.dueDate || ''}
                    onChange={(e) =>
                      setDoc((prev) => ({
                        ...prev,
                        dueDate: e.target.value,
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-800 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                  />
                </div>
              </div>

              {/* Bloc Client / Destinataire */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--primary)]">
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>
                      {doc.mode === 'facture'
                        ? 'Client (Facturé à)'
                        : doc.mode === 'commande'
                        ? 'Destinataire / Fournisseur'
                        : 'Client'}
                    </span>
                  </div>
                  {clientsList.length > 0 && (
                    <select
                      aria-label="Sélectionner un client enregistré"
                      value=""
                      onChange={(e) => selectClientPreset(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-[var(--primary)] focus:outline-none"
                    >
                      <option value="">Choisir un client enregistré…</option>
                      {clientsList.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="facClientName" className="mb-1 block text-xs font-semibold text-slate-600">
                      Nom du client
                    </label>
                    <input
                      id="facClientName"
                      type="text"
                      list="clientDatalist"
                      value={doc.client.name}
                      onChange={(e) => handleClientNameChange(e.target.value)}
                      placeholder="Nom du client ou de la société"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="facClientAddress" className="mb-1 block text-xs font-semibold text-slate-600">
                      Adresse du client
                    </label>
                    <input
                      id="facClientAddress"
                      type="text"
                      value={doc.client.address}
                      onChange={(e) =>
                        setDoc((prev) => ({
                          ...prev,
                          client: { ...prev.client, address: e.target.value },
                        }))
                      }
                      placeholder="Adresse (rue, quartier, ville)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="facClientExtra" className="mb-1 block text-xs font-semibold text-slate-600">
                      Complément / Téléphone
                    </label>
                    <input
                      id="facClientExtra"
                      type="text"
                      value={doc.client.extra}
                      onChange={(e) =>
                        setDoc((prev) => ({
                          ...prev,
                          client: { ...prev.client, extra: e.target.value },
                        }))
                      }
                      placeholder="Bâtiment, BP ou téléphone"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="facClientIfu" className="mb-1 block text-xs font-semibold text-slate-600">
                      IFU / N° fiscal (optionnel)
                    </label>
                    <input
                      id="facClientIfu"
                      type="text"
                      value={doc.client.ifu}
                      onChange={(e) =>
                        setDoc((prev) => ({
                          ...prev,
                          client: { ...prev.client, ifu: e.target.value },
                        }))
                      }
                      placeholder="Identifiant fiscal du client (optionnel)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Bloc Prestataire (repliable pour garder le formulaire léger) */}
              <div className="border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setEmitterExpanded((prev) => !prev)}
                  className="flex w-full items-center justify-between text-left text-xs font-bold text-[var(--primary)]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5" />
                    <span>
                      Prestataire{doc.emitter.name ? ` · ${doc.emitter.name}` : ' (à renseigner)'}
                    </span>
                  </span>
                  {emitterExpanded ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>

                {emitterExpanded && (
                  <div className="mt-3 space-y-3">
                    <div className="flex items-center gap-3">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleLogoChange}
                        className="hidden"
                      />
                      {doc.logo ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => logoInputRef.current?.click()}
                            className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1"
                          >
                            <img
                              src={doc.logo}
                              alt="Logo"
                              className="max-h-full max-w-full object-contain"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDoc((prev) => ({ ...prev, logo: null }))}
                            className="text-xs font-medium text-red-600 hover:underline"
                          >
                            Retirer logo
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-[var(--primary)] hover:text-[var(--primary)]"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>Ajouter un logo</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label htmlFor="facEmitterName" className="mb-1 block text-xs font-semibold text-slate-600">
                          Nom de l'entreprise (Prestataire)
                        </label>
                        <input
                          id="facEmitterName"
                          type="text"
                          value={doc.emitter.name}
                          onChange={(e) =>
                            setDoc((prev) => ({
                              ...prev,
                              emitter: { ...prev.emitter, name: e.target.value },
                            }))
                          }
                          placeholder="Nom de l'entreprise (ex : CamTech SARL)"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="facEmitterAddress" className="mb-1 block text-xs font-semibold text-slate-600">
                          Adresse du prestataire
                        </label>
                        <input
                          id="facEmitterAddress"
                          type="text"
                          value={doc.emitter.address}
                          onChange={(e) =>
                            setDoc((prev) => ({
                              ...prev,
                              emitter: { ...prev.emitter, address: e.target.value },
                            }))
                          }
                          placeholder="Adresse (rue, quartier, ville)"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="facEmitterExtra" className="mb-1 block text-xs font-semibold text-slate-600">
                          Complément / IFU / RCCM
                        </label>
                        <input
                          id="facEmitterExtra"
                          type="text"
                          value={doc.emitter.extra}
                          onChange={(e) =>
                            setDoc((prev) => ({
                              ...prev,
                              emitter: { ...prev.emitter, extra: e.target.value },
                            }))
                          }
                          placeholder="Bâtiment, BP, RCCM..."
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="facEmitterTel" className="mb-1 block text-xs font-semibold text-slate-600">
                          Téléphone
                        </label>
                        <input
                          id="facEmitterTel"
                          type="tel"
                          value={doc.emitter.tel}
                          onChange={(e) =>
                            setDoc((prev) => ({
                              ...prev,
                              emitter: { ...prev.emitter, tel: e.target.value },
                            }))
                          }
                          placeholder="Téléphone (ex : +229 01 97 00 00 00)"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Prestations */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Prestations</span>
                  <span className="font-mono-num text-xs text-slate-400">
                    {doc.items.length} ligne{doc.items.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="space-y-3">
                  {doc.items.map((item, idx) => {
                    const qtyKey = `${item.id}-qty`;
                    const priceKey = `${item.id}-price`;
                    const qtyVal = draftNumeric[qtyKey] ?? String(item.qty);
                    const priceVal = draftNumeric[priceKey] ?? String(item.price);

                    return (
                      <div
                        key={item.id}
                        className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                            Ligne {idx + 1}
                          </span>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveItemRow(item.id, -1)}
                              aria-label="Monter la ligne"
                              className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === doc.items.length - 1}
                              onClick={() => moveItemRow(item.id, 1)}
                              aria-label="Descendre la ligne"
                              className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeItemRow(item.id)}
                              aria-label="Supprimer la ligne"
                              className="rounded border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <div className="sm:col-span-6">
                            <input
                              type="text"
                              list="itemDatalist"
                              value={item.description}
                              onChange={(e) =>
                                handleItemDescriptionChange(item.id, e.target.value)
                              }
                              onBlur={() => rememberLine(item.id)}
                              placeholder="Description de la prestation"
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-base text-slate-900 focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-sm"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2 sm:col-span-6">
                            <div>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                inputMode="decimal"
                                value={qtyVal}
                                onChange={(e) => handleNumericChange(item.id, 'qty', e.target.value)}
                                onBlur={() => handleNumericBlur(item.id, 'qty')}
                                aria-label="Quantité"
                                placeholder="Qté"
                                className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-right text-base text-slate-900 focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-sm"
                              />
                            </div>
                            <div>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                inputMode="decimal"
                                value={priceVal}
                                onChange={(e) => handleNumericChange(item.id, 'price', e.target.value)}
                                onBlur={() => {
                                  handleNumericBlur(item.id, 'price');
                                  rememberLine(item.id);
                                }}
                                aria-label="Prix unitaire HT"
                                placeholder={`Prix (${currLabel})`}
                                className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-right text-base text-slate-900 focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-sm"
                              />
                            </div>
                          </div>
                        </div>

                        {(() => {
                          const ref = presetFor(item.description);
                          if (!ref || clampNumber(item.price) <= 0 || Math.abs(clampNumber(item.price) - ref.price) < 0.005) {
                            return null;
                          }
                          return (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                              <span>
                                Prix du répertoire : <b className="font-mono-num">{fmtPrice(ref.price)}</b>
                              </span>
                              <button
                                type="button"
                                onClick={() => updateItem(item.id, { price: ref.price })}
                                className="min-h-[32px] font-semibold underline"
                              >
                                Rétablir
                              </button>
                              <button
                                type="button"
                                onClick={() => updatePresetPrice(ref.description, clampNumber(item.price))}
                                className="min-h-[32px] font-semibold underline"
                              >
                                Mettre à jour le répertoire
                              </button>
                            </div>
                          );
                        })()}

                        <input
                          type="text"
                          value={item.note}
                          onChange={(e) => updateItem(item.id, { note: e.target.value })}
                          placeholder="Note / référence / N° de série (optionnelle)"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-xs"
                        />
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setDoc((prev) => ({
                      ...prev,
                      items: [...prev.items, createEmptyItem()],
                    }))
                  }
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Ajouter une ligne</span>
                </button>
              </div>

              {/* Régime fiscal (TVA / AIB) & Devise + Bouton Valider */}
              <div className="space-y-4 border-t border-slate-100 pt-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <span className="mb-1 block text-xs font-semibold text-slate-600">
                      Régime de taxe
                    </span>
                    <div
                      className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
                      role="radiogroup"
                      aria-label="Choix entre TVA et AIB"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={(doc.taxType ?? 'tva') === 'tva'}
                        onClick={() => handleTaxTypeSwitch('tva')}
                        className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                          (doc.taxType ?? 'tva') === 'tva'
                            ? 'bg-[var(--primary)] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        TVA
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={doc.taxType === 'aib'}
                        onClick={() => handleTaxTypeSwitch('aib')}
                        className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                          doc.taxType === 'aib'
                            ? 'bg-[var(--primary)] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        AIB
                      </button>
                    </div>
                  </div>

                  {doc.taxType === 'aib' && (
                    <div>
                      <span className="mb-1 block text-xs font-semibold text-slate-600">
                        Calcul AIB
                      </span>
                      <div
                        className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
                        role="radiogroup"
                        aria-label="Mode de calcul AIB"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={(doc.aibMode ?? 'deduct') === 'deduct'}
                          onClick={() =>
                            setDoc((prev) => ({
                              ...prev,
                              aibMode: 'deduct',
                              updatedAt: new Date().toISOString(),
                            }))
                          }
                          className={`min-h-[36px] rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
                            (doc.aibMode ?? 'deduct') === 'deduct'
                              ? 'bg-slate-900 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Retenue (-)
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={doc.aibMode === 'add'}
                          onClick={() =>
                            setDoc((prev) => ({
                              ...prev,
                              aibMode: 'add',
                              updatedAt: new Date().toISOString(),
                            }))
                          }
                          className={`min-h-[36px] rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
                            doc.aibMode === 'add'
                              ? 'bg-slate-900 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Ajouté (+)
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="vatRate" className="mb-1 block text-xs font-semibold text-slate-600">
                      {doc.taxType === 'aib' ? 'Taux AIB (%)' : 'Taux TVA (%)'}
                    </label>
                    <input
                      id="vatRate"
                      type="number"
                      min="0"
                      step="0.1"
                      inputMode="decimal"
                      value={draftNumeric['doc-vatRate'] ?? String(doc.vatRate)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDraftNumeric((prev) => ({ ...prev, 'doc-vatRate': raw }));
                        const parsed = raw === '' ? 0 : Number(raw.replace(',', '.'));
                        if (Number.isFinite(parsed)) {
                          setDoc((prev) => ({
                            ...prev,
                            vatRate: Math.max(0, parsed),
                            updatedAt: new Date().toISOString(),
                          }));
                        }
                      }}
                      onBlur={() =>
                        setDraftNumeric((prev) => {
                          const copy = { ...prev };
                          delete copy['doc-vatRate'];
                          return copy;
                        })
                      }
                      className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-900 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(doc.taxType === 'aib' ? [0, 1, 3, 5] : [0, 18]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleTaxRatePreset(preset)}
                          className={`rounded-md border px-2 py-0.5 font-mono-num text-[11px] font-semibold transition-colors ${
                            clampNumber(doc.vatRate) === preset
                              ? 'border-[var(--primary)] bg-[var(--accent-soft)] text-[var(--primary)]'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {preset}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="currencyInput" className="mb-1 block text-xs font-semibold text-slate-600">
                      Devise
                    </label>
                    <input
                      id="currencyInput"
                      type="text"
                      value={doc.currency}
                      onChange={(e) => setDoc((prev) => ({ ...prev, currency: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base font-semibold text-slate-900 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                >
                  Valider et enregistrer le document
                </button>
              </div>
            </form>

            {/* COLONNE DROITE : APERÇU PAPIER EN DIRECT */}
            <div
              className={`${
                mobileShowPreview ? 'block' : 'hidden lg:block'
              } print:block lg:sticky lg:top-6 lg:col-span-6`}
            >
              <PaperPreview document={doc} />
            </div>
          </div>
        </div>
      )}

      {/* VUE 3 : CLIENTS */}
      {subTab === 'articles' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-[var(--primary)]" />
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">Répertoire d’articles</h2>
            </div>
            <button
              type="button"
              onClick={() => openArticleForm()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Nouvel article
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Chaque article saisi dans un document est enregistré ici avec son prix. Retrouvez-le dans
            l’éditeur en tapant son nom, le prix se remplit tout seul.
          </p>

          {articleForm && (
            <div className="space-y-3 rounded-xl border border-[var(--primary)] bg-white p-4">
              <h3 className="text-sm font-bold text-[var(--primary)]">
                {articleForm.original ? 'Modifier l’article' : 'Nouvel article'}
              </h3>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Désignation
                <input
                  value={articleForm.description}
                  onChange={(e) => setArticleForm({ ...articleForm, description: e.target.value })}
                  placeholder="Ex : Caméra dôme 4 MP"
                  className="h-11 rounded-[10px] border border-slate-300 px-3 text-base font-normal text-slate-900 focus:border-[var(--primary)] focus:outline-none"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Prix unitaire HT ({currLabel})
                  <input
                    inputMode="decimal"
                    value={articleForm.price}
                    onChange={(e) => setArticleForm({ ...articleForm, price: e.target.value })}
                    placeholder="85000"
                    className="font-mono-num h-11 rounded-[10px] border border-slate-300 px-3 text-right text-base font-normal text-slate-900 focus:border-[var(--primary)] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Référence / modèle
                  <input
                    value={articleForm.reference}
                    onChange={(e) => setArticleForm({ ...articleForm, reference: e.target.value })}
                    placeholder="DS-2CD2143G2-I"
                    className="h-11 rounded-[10px] border border-slate-300 px-3 text-base font-normal text-slate-900 focus:border-[var(--primary)] focus:outline-none"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                Détails du produit
                <textarea
                  rows={4}
                  value={articleForm.details}
                  onChange={(e) => setArticleForm({ ...articleForm, details: e.target.value })}
                  placeholder="Résolution, objectif, portée de vision nocturne, garantie…"
                  className="rounded-[10px] border border-slate-300 px-3 py-2 text-base font-normal text-slate-900 focus:border-[var(--primary)] focus:outline-none"
                />
                <span className="font-normal text-slate-500">
                  Ces détails sont ajoutés en note sous l’article quand vous l’insérez dans un document.
                </span>
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setArticleForm(null)}
                  className="min-h-[44px] rounded-[10px] border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={saveArticle}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-amber-700 px-4 text-sm font-bold text-white"
                >
                  <Save className="h-4 w-4" />
                  Enregistrer
                </button>
              </div>
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={articleSearch}
              onChange={(e) => setArticleSearch(e.target.value)}
              placeholder="Rechercher un article"
              className="h-11 w-full rounded-[10px] border border-slate-300 bg-white pr-3 pl-9 text-base text-slate-900 focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          {(() => {
            const q = articleSearch.trim().toLowerCase();
            const list = [...itemPresets]
              .filter((p) =>
                !q ||
                [p.description, p.reference, p.details].filter(Boolean).join(' ').toLowerCase().includes(q)
              )
              .sort((a, b) => a.description.localeCompare(b.description, 'fr'));
            if (list.length === 0) {
              return (
                <p className="rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">
                  {itemPresets.length === 0
                    ? 'Aucun article pour l’instant. Ajoutez-en un, ou saisissez une ligne avec un prix dans l’éditeur : elle sera enregistrée ici automatiquement.'
                    : 'Aucun article ne correspond à votre recherche.'}
                </p>
              );
            }
            return (
              <ul className="space-y-2">
                {list.map((p) => (
                  <li key={p.description} className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">{p.description}</p>
                        {p.reference && <p className="text-xs text-slate-500">Réf. {p.reference}</p>}
                      </div>
                      <p className="font-mono-num shrink-0 text-right text-base font-extrabold text-[var(--primary)]">
                        {fmtPrice(p.price)}
                        <span className="ml-1 text-xs font-semibold text-slate-500">{currLabel}</span>
                      </p>
                    </div>
                    {p.details && (
                      <p className="mt-2 text-sm whitespace-pre-line text-slate-600">{p.details}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => addArticleToDoc(p)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-indigo-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Ajouter au document
                      </button>
                      <button
                        type="button"
                        onClick={() => openArticleForm(p)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteArticle(p)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Supprimer
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            );
          })()}
        </div>
      )}

      {subTab === 'clients' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[var(--primary)]" />
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">Vos clients</h2>
            </div>
            <span className="font-mono-num text-xs font-semibold text-slate-500">
              {clientsList.length} enregistré{clientsList.length > 1 ? 's' : ''}
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {clientsList.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">
                Aucun client enregistré. Ajoutez-en un ci-dessous ou saisissez un nom dans l’éditeur.
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {clientsList.map((c) => {
                  const docCount = history.filter(
                    (h) => h.client?.name?.trim().toLowerCase() === c.name.trim().toLowerCase()
                  ).length;

                  return (
                    <div
                      key={c.name}
                      className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-500">
                          {[c.address, c.extra, c.ifu ? `IFU : ${c.ifu}` : '']
                            .filter(Boolean)
                            .join(' · ') || 'Aucune coordonnée'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-mono-num text-xs font-semibold text-slate-600">
                          {docCount} document{docCount > 1 ? 's' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => startFreshDocument(c)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[var(--primary)] hover:bg-slate-50"
                        >
                          Créer un document
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteClient(c)}
                          aria-label={`Supprimer ${c.name}`}
                          className="rounded-lg border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <form
            onSubmit={handleAddClient}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
          >
            <h3 className="text-sm font-bold text-slate-900">Ajouter un client</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="dirClientName" className="mb-1 block text-xs font-semibold text-slate-600">
                  Nom du client
                </label>
                <input
                  id="dirClientName"
                  type="text"
                  required
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder="Nom du client ou de la société"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="dirClientAddress" className="mb-1 block text-xs font-semibold text-slate-600">
                  Adresse
                </label>
                <input
                  id="dirClientAddress"
                  type="text"
                  value={newClientAddress}
                  onChange={(e) => setNewClientAddress(e.target.value)}
                  placeholder="Adresse (rue, quartier, ville)"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>
              <div>
                <label htmlFor="dirClientExtra" className="mb-1 block text-xs font-semibold text-slate-600">
                  Complément / Téléphone
                </label>
                <input
                  id="dirClientExtra"
                  type="text"
                  value={newClientExtra}
                  onChange={(e) => setNewClientExtra(e.target.value)}
                  placeholder="Téléphone ou complément"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="dirClientIfu" className="mb-1 block text-xs font-semibold text-slate-600">
                  IFU / N° fiscal (optionnel)
                </label>
                <input
                  id="dirClientIfu"
                  type="text"
                  value={newClientIfu}
                  onChange={(e) => setNewClientIfu(e.target.value)}
                  placeholder="Identifiant fiscal"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="min-h-[44px] w-full rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 sm:w-auto"
            >
              Ajouter le client
            </button>
          </form>
        </div>
      )}

      {/* Datalists d'autocomplétion */}
      <datalist id="clientDatalist">
        {clientsList.map((c) => (
          <option key={c.name} value={c.name} />
        ))}
      </datalist>
      <datalist id="itemDatalist">
        {itemPresets.map((it) => (
          <option key={it.description} value={it.description} />
        ))}
      </datalist>
    </div>
  );
}
