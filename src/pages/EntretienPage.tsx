import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  Camera,
  CheckCircle2,
  Download,
  FilePlus2,
  FileText,
  GripVertical,
  History,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import type { ConfirmOptions } from '../components/ConfirmModal';
import type {
  AppRoute,
  CameraItem,
  CameraStatus,
  MaintenanceData,
  MaintenanceReport,
  PendingInvoiceData,
  ToastType,
} from '../types';
import { exportMaintenancePDF } from '../utils/pdfExport';
import { downscaleImageToDataURL, storage, todayISO, uid } from '../utils/shared';

const STORAGE_MAINTENANCE = 'cameraMaintenanceData';
const STORAGE_REPORTS = 'maintenanceReports.v2';
const STORAGE_PENDING = 'pendingInvoiceData';

function createDefaultData(): MaintenanceData {
  const now = new Date().toISOString();
  return {
    company: { name: '', address: '', extra: '', tel: '', logo: null },
    client: { name: '', address: '', extra: '', tel: '' },
    cameras: [
      { id: 1, name: 'Caméra 1', emplacement: 'Extérieur Gauche', etat: 'Bon', problemes: ['RAS'], actions: [], lastModified: now },
      { id: 2, name: 'Caméra 2', emplacement: 'Piscine', etat: 'Bon', problemes: ['RAS'], actions: [], lastModified: now },
      { id: 3, name: 'Caméra 3', emplacement: 'Couloir Cuisine', etat: 'Bon', problemes: ['RAS'], actions: [], lastModified: now },
      { id: 4, name: 'Caméra 4', emplacement: 'Couloir Gauche', etat: 'Bon', problemes: ['RAS'], actions: [], lastModified: now },
      { id: 5, name: 'Caméra 5', emplacement: 'Montée Escalier', etat: 'Bon', problemes: ['RAS'], actions: [], lastModified: now },
      { id: 6, name: 'Caméra 6', emplacement: 'Hall R+1', etat: 'Bon', problemes: ['RAS'], actions: [], lastModified: now },
      { id: 7, name: 'Caméra 7', emplacement: 'Couloir Piscine', etat: 'Bon', problemes: ['RAS'], actions: [], lastModified: now },
      {
        id: 8,
        name: 'Caméra 8',
        emplacement: 'Jardin',
        etat: 'Pas Bon',
        problemes: ["Caméra court-circuitée à cause de l'eau de pluie"],
        actions: ['Remplacement des caméras'],
        lastModified: now,
      },
      {
        id: 9,
        name: 'Caméra 9',
        emplacement: 'Parking',
        etat: 'Pas Bon',
        problemes: ['Connecteurs endommagés'],
        actions: ['Remplacement de connecteurs endommagés'],
        lastModified: now,
      },
      {
        id: 10,
        name: 'Caméra 10',
        emplacement: 'Extérieur Droit',
        etat: 'Pas Bon',
        problemes: ['Problème de connexion'],
        actions: ['Vérification câblage', 'Reconfiguration réseau'],
        lastModified: now,
      },
      {
        id: 11,
        name: 'Caméra 11',
        emplacement: 'Hall Rez',
        etat: 'Pas Bon',
        problemes: ['Connecteurs endommagés'],
        actions: ['Remplacement de connecteurs endommagés'],
        lastModified: now,
      },
    ],
    statuses: [
      { label: 'Bon', isFunctional: true },
      { label: 'Pas Bon', isFunctional: false },
    ],
    emplacements: [
      'Extérieur Gauche',
      'Piscine',
      'Couloir Cuisine',
      'Couloir Gauche',
      'Montée Escalier',
      'Hall R+1',
      'Couloir Piscine',
      'Jardin',
      'Parking',
      'Extérieur Droit',
      'Hall Rez',
    ],
    problemes: [
      'RAS',
      "Caméra court-circuitée à cause de l'eau de pluie",
      'Connecteurs endommagés',
      'Problème de connexion',
      'Image floue',
      "Problème d'alimentation",
      'Firmware obsolète',
      'Câble endommagé',
      'Surchauffe',
      'Panne de disque dur',
    ],
    actions: [
      'Nettoyage des objectifs',
      'Réglage des angles de vue',
      'Mise à jour du firmware',
      'Remplacement des caméras',
      'Remplacement de connecteurs endommagés',
      'Réparation urgente',
      'Vérification câblage',
      'Reconfiguration réseau',
      'Remplacement disque dur',
      'Nettoyage ventilateur',
    ],
    problemActionMap: {
      "Caméra court-circuitée à cause de l'eau de pluie": ['Remplacement des caméras'],
      'Connecteurs endommagés': ['Remplacement de connecteurs endommagés'],
      'Problème de connexion': ['Vérification câblage', 'Reconfiguration réseau'],
      'Image floue': ['Nettoyage des objectifs', 'Réglage des angles de vue'],
      "Problème d'alimentation": ['Réparation urgente'],
      'Firmware obsolète': ['Mise à jour du firmware'],
      'Câble endommagé': ['Remplacement de connecteurs endommagés'],
      Surchauffe: ['Nettoyage ventilateur'],
      'Panne de disque dur': ['Remplacement disque dur'],
    },
    bonNote:
      'Nettoyage des objectifs, Réglage des angles de vue, Mise à jour du firmware des caméras, Vérification enregistreurs NVR',
  };
}

function loadInitialMaintenanceData(): MaintenanceData {
  const defaults = createDefaultData();
  const saved = storage.get<Partial<MaintenanceData> | null>(STORAGE_MAINTENANCE, null);
  if (!saved) return defaults;

  const rawCameras = Array.isArray(saved.cameras) ? saved.cameras : defaults.cameras;
  const normalizedCameras: CameraItem[] = rawCameras.map((c) => {
    const legacy = c as CameraItem & { probleme?: string; action?: string };
    const problemes = Array.isArray(c.problemes)
      ? c.problemes
      : legacy.probleme
      ? [legacy.probleme]
      : [];
    const actions = Array.isArray(c.actions)
      ? c.actions
      : legacy.action
      ? [legacy.action]
      : [];
    return {
      id: typeof c.id === 'number' ? c.id : Date.now() + Math.floor(Math.random() * 1000),
      name: c.name || '',
      emplacement: c.emplacement || '',
      etat: typeof c.etat === 'string' && c.etat.trim() ? c.etat : 'Bon',
      model: c.model || '',
      serialNumber: c.serialNumber || '',
      comment: c.comment || '',
      problemes,
      actions,
      lastModified: c.lastModified || new Date().toISOString(),
    };
  });

  return {
    company: { ...defaults.company, ...(saved.company || {}) },
    client: { ...defaults.client, ...(saved.client || {}) },
    cameras: normalizedCameras,
    statuses: Array.isArray(saved.statuses) && saved.statuses.length > 0 ? saved.statuses : defaults.statuses,
    emplacements: Array.isArray(saved.emplacements) ? saved.emplacements : defaults.emplacements,
    problemes: Array.isArray(saved.problemes) ? saved.problemes : defaults.problemes,
    actions: Array.isArray(saved.actions) ? saved.actions : defaults.actions,
    problemActionMap: saved.problemActionMap || defaults.problemActionMap,
    bonNote: typeof saved.bonNote === 'string' ? saved.bonNote : defaults.bonNote,
  };
}

interface EntretienPageProps {
  themeColor: string;
  showToast: (text: string, type?: ToastType) => void;
  requestConfirm: (options: ConfirmOptions) => Promise<boolean>;
  onNavigate: (route: AppRoute) => void;
}

export function EntretienPage({
  themeColor,
  showToast,
  requestConfirm,
  onNavigate,
}: EntretienPageProps) {
  const [data, setData] = useState<MaintenanceData>(() => loadInitialMaintenanceData());

  // Formulaire caméra
  const [editingCameraId, setEditingCameraId] = useState<number | null>(null);
  const [camName, setCamName] = useState('');
  const [camModel, setCamModel] = useState('');
  const [camSerial, setCamSerial] = useState('');
  const [camEmplacement, setCamEmplacement] = useState('');
  const [camEtat, setCamEtat] = useState<CameraStatus>('Bon');
  const [camComment, setCamComment] = useState('');
  const [camProblemes, setCamProblemes] = useState<string[]>(['RAS']);
  const [camActions, setCamActions] = useState<string[]>([]);

  // Ajout de listes personnalisées
  const [newEmplacement, setNewEmplacement] = useState('');
  const [newStatusLabel, setNewStatusLabel] = useState('');
  const [newStatusFunctional, setNewStatusFunctional] = useState(false);
  const [newProbleme, setNewProbleme] = useState('');
  const [newAction, setNewAction] = useState('');

  // Filtres du tableau
  const [tableSearch, setTableSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CameraStatus>('all');

  // Drag & drop
  const [draggedId, setDraggedId] = useState<number | null>(null);

  // Historique
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [reports, setReports] = useState<MaintenanceReport[]>(() =>
    storage.get<MaintenanceReport[]>(STORAGE_REPORTS, [])
  );

  const logoInputRef = useRef<HTMLInputElement>(null);
  const formCardRef = useRef<HTMLDivElement>(null);

  // Persistance automatique dans localStorage à chaque changement
  useEffect(() => {
    storage.set(STORAGE_MAINTENANCE, data);
  }, [data]);

  // Fermeture de l'historique par Échap
  useEffect(() => {
    if (!historyOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHistoryOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyOpen]);

  // Raccourci Ctrl/Cmd+S
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        storage.set(STORAGE_MAINTENANCE, data);
        showToast('Rapport enregistré localement.', 'success');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data, showToast]);

  function isStatusFunctional(etat: string): boolean {
    const found = data.statuses.find((s) => s.label === etat);
    return found ? found.isFunctional : etat === 'Bon';
  }

  const stats = useMemo(() => {
    const total = data.cameras.length;
    const working = data.cameras.filter((c) => {
      const found = data.statuses.find((s) => s.label === c.etat);
      return found ? found.isFunctional : c.etat === 'Bon';
    }).length;
    const faulty = total - working;
    return { total, working, faulty };
  }, [data.cameras, data.statuses]);

  const filteredCameras = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return data.cameras.filter((c) => {
      if (statusFilter !== 'all' && c.etat !== statusFilter) return false;
      if (!q) return true;
      return [
        c.name,
        c.model || '',
        c.serialNumber || '',
        c.comment || '',
        c.emplacement,
        ...c.problemes,
        ...c.actions,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [data.cameras, tableSearch, statusFilter]);

  const filteredReports = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (r) =>
        (r.client?.name || '').toLowerCase().includes(q) ||
        (r.date || '').includes(q)
    );
  }, [reports, historySearch]);

  function resetCameraForm() {
    setEditingCameraId(null);
    setCamName('');
    setCamModel('');
    setCamSerial('');
    setCamEmplacement('');
    setCamEtat('Bon');
    setCamComment('');
    setCamProblemes(['RAS']);
    setCamActions([]);
  }

  function handleEtatChange(nextEtat: CameraStatus) {
    setCamEtat(nextEtat);
    if (isStatusFunctional(nextEtat)) {
      setCamProblemes(['RAS']);
      setCamActions([]);
    } else {
      setCamProblemes((prev) => prev.filter((p) => p !== 'RAS'));
    }
  }

  function toggleProblem(prob: string) {
    if (isStatusFunctional(camEtat)) {
      showToast('Choisissez un état en anomalie (ex : Pas Bon) pour signaler une panne.', 'info');
      return;
    }

    const exists = camProblemes.includes(prob);
    if (!exists && camProblemes.length >= 3) {
      showToast('Vous ne pouvez sélectionner que 3 problèmes maximum.', 'warning');
      return;
    }

    const nextProblems = exists
      ? camProblemes.filter((p) => p !== prob)
      : [...camProblemes, prob];
    setCamProblemes(nextProblems);

    // Suggestion automatique des actions liées
    if (!exists) {
      const suggested = data.problemActionMap[prob] || [];
      if (suggested.length > 0) {
        const merged = Array.from(new Set([...camActions, ...suggested]));
        if (merged.length > 3) {
          setCamActions(merged.slice(0, 3));
          showToast('Actions suggérées limitées à 3 maximum.', 'warning');
        } else {
          setCamActions(merged);
        }
      }
    }
  }

  function toggleAction(action: string) {
    if (isStatusFunctional(camEtat)) {
      showToast('Aucune action requise pour un état fonctionnel.', 'info');
      return;
    }
    const exists = camActions.includes(action);
    if (!exists && camActions.length >= 3) {
      showToast('Vous ne pouvez sélectionner que 3 actions maximum.', 'warning');
      return;
    }
    setCamActions(exists ? camActions.filter((a) => a !== action) : [...camActions, action]);
  }

  function handleCameraSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = camName.trim();
    if (!trimmedName || !camEmplacement) {
      showToast('Renseignez le nom et l’emplacement de la caméra.', 'error');
      return;
    }

    const functional = isStatusFunctional(camEtat);
    const finalProblemes = functional
      ? ['RAS']
      : camProblemes.length
      ? camProblemes
      : ['RAS'];
    const finalActions = functional ? [] : camActions;

    if (editingCameraId !== null) {
      setData((prev) => ({
        ...prev,
        cameras: prev.cameras.map((c) =>
          c.id === editingCameraId
            ? {
                ...c,
                name: trimmedName,
                model: camModel.trim(),
                serialNumber: camSerial.trim(),
                emplacement: camEmplacement,
                etat: camEtat,
                comment: camComment.trim(),
                problemes: finalProblemes,
                actions: finalActions,
                lastModified: new Date().toISOString(),
              }
            : c
        ),
      }));
      showToast('Caméra mise à jour.', 'success');
    } else {
      const nextId =
        data.cameras.length > 0 ? Math.max(...data.cameras.map((c) => c.id)) + 1 : 1;
      const newCam: CameraItem = {
        id: nextId,
        name: trimmedName,
        model: camModel.trim(),
        serialNumber: camSerial.trim(),
        emplacement: camEmplacement,
        etat: camEtat,
        comment: camComment.trim(),
        problemes: finalProblemes,
        actions: finalActions,
        lastModified: new Date().toISOString(),
      };
      setData((prev) => ({ ...prev, cameras: [...prev.cameras, newCam] }));
      showToast('Caméra ajoutée au rapport.', 'success');
    }

    resetCameraForm();
  }

  function startEditCamera(camera: CameraItem) {
    setEditingCameraId(camera.id);
    setCamName(camera.name);
    setCamModel(camera.model || '');
    setCamSerial(camera.serialNumber || '');
    setCamEmplacement(camera.emplacement);
    setCamEtat(camera.etat);
    setCamComment(camera.comment || '');
    setCamProblemes(camera.problemes.length ? [...camera.problemes] : ['RAS']);
    setCamActions([...camera.actions]);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleDeleteCamera(camera: CameraItem) {
    const ok = await requestConfirm({
      title: 'Supprimer cette caméra ?',
      message: `Voulez-vous retirer « ${camera.name} » (${camera.emplacement}) de ce rapport ?`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;

    setData((prev) => ({
      ...prev,
      cameras: prev.cameras.filter((c) => c.id !== camera.id),
    }));
    if (editingCameraId === camera.id) resetCameraForm();
    showToast('Caméra supprimée.', 'success');
  }

  function addUniqueToList(
    field: 'emplacements' | 'problemes' | 'actions',
    raw: string,
    clearInput: () => void
  ) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const exists = data[field].some((item) => item.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      showToast('Cet élément existe déjà dans la liste.', 'warning');
      return;
    }
    setData((prev) => ({
      ...prev,
      [field]: [...prev[field], trimmed],
    }));
    clearInput();
    showToast('Élément ajouté à la liste.', 'success');
  }

  function addNewStatus() {
    const trimmed = newStatusLabel.trim();
    if (!trimmed) return;
    const exists = data.statuses.some((s) => s.label.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      showToast('Cet état existe déjà dans la liste.', 'warning');
      return;
    }
    setData((prev) => ({
      ...prev,
      statuses: [...prev.statuses, { label: trimmed, isFunctional: newStatusFunctional }],
    }));
    setNewStatusLabel('');
    showToast(`État « ${trimmed} » ajouté.`, 'success');
  }

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await downscaleImageToDataURL(file, { max: 360, quality: 0.86 });
      setData((prev) => ({ ...prev, company: { ...prev.company, logo: dataUrl } }));
      showToast('Logo prestataire mis à jour.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erreur lors du chargement du logo.',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  }

  function archiveCurrentReport(silent = false): MaintenanceReport {
    const report: MaintenanceReport = {
      id: uid(),
      date: todayISO(),
      savedAt: new Date().toISOString(),
      client: { ...data.client },
      cameras: data.cameras.map((c) => ({
        ...c,
        model: c.model || '',
        serialNumber: c.serialNumber || '',
        comment: c.comment || '',
        problemes: [...c.problemes],
        actions: [...c.actions],
      })),
    };
    const nextReports = [report, ...reports].slice(0, 50);
    setReports(nextReports);
    storage.set(STORAGE_REPORTS, nextReports);
    if (!silent) showToast('Rapport archivé dans l’historique.', 'success');
    return report;
  }

  async function handleLoadReport(report: MaintenanceReport) {
    const ok = await requestConfirm({
      title: 'Charger ce rapport ?',
      message: `Le rapport du ${report.date} (${report.client.name || 'Client sans nom'}) remplacera le rapport en cours.`,
      confirmLabel: 'Charger',
    });
    if (!ok) return;

    setData((prev) => ({
      ...prev,
      client: {
        name: report.client?.name || '',
        address: report.client?.address || '',
        extra: report.client?.extra || '',
        tel: report.client?.tel || '',
      },
      cameras: (report.cameras || []).map((c) => ({
        ...c,
        model: c.model || '',
        serialNumber: c.serialNumber || '',
        comment: c.comment || '',
        problemes: c.problemes || [],
        actions: c.actions || [],
        lastModified: new Date().toISOString(),
      })),
    }));
    resetCameraForm();
    setHistoryOpen(false);
    showToast('Rapport chargé.', 'success');
  }

  async function handleDeleteReport(report: MaintenanceReport) {
    const ok = await requestConfirm({
      title: 'Supprimer ce rapport archivé ?',
      message: `Confirmez la suppression définitive du rapport du ${report.date} (${report.client.name || 'Inconnu'}).`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;

    const nextReports = reports.filter((r) => r.id !== report.id);
    setReports(nextReports);
    storage.set(STORAGE_REPORTS, nextReports);
    showToast('Rapport supprimé de l’historique.', 'success');
  }

  async function handleNewReport() {
    const ok = await requestConfirm({
      title: 'Nouveau rapport de maintenance ?',
      message:
        'Le rapport actuel sera automatiquement archivé dans l’historique avant de réinitialiser la fiche client et la liste des caméras.',
      confirmLabel: 'Créer le nouveau rapport',
    });
    if (!ok) return;

    if (data.cameras.length > 0 || data.client.name.trim()) {
      archiveCurrentReport(true);
    }
    resetCameraForm();
    setData((prev) => ({
      ...prev,
      client: { name: '', address: '', extra: '', tel: '' },
      cameras: [],
    }));
    showToast('Nouveau rapport prêt.', 'success');
  }

  async function handleResetToDefault() {
    const ok = await requestConfirm({
      title: 'Réinitialiser toutes les données ?',
      message:
        'Toutes les caméras, listes personnalisées et informations saisies dans le module Entretien seront remises aux valeurs par défaut.',
      confirmLabel: 'Réinitialiser',
      danger: true,
    });
    if (!ok) return;

    setData(createDefaultData());
    resetCameraForm();
    showToast('Données réinitialisées.', 'success');
  }

  function handleExportPDF() {
    try {
      const { logoWarning } = exportMaintenancePDF({
        company: data.company,
        client: data.client,
        cameras: data.cameras,
        statuses: data.statuses,
        themeColor,
      });
      if (logoWarning) {
        showToast('PDF généré (le logo n’a pas pu être intégré).', 'warning');
      } else {
        showToast('Rapport PDF téléchargé.', 'success');
      }
    } catch {
      showToast('Erreur lors de la génération du PDF.', 'error');
    }
  }

  function handleCreateInvoice() {
    if (!data.client.name.trim() || !data.client.address.trim()) {
      showToast('Renseignez au moins le nom et l’adresse du client.', 'error');
      return;
    }
    if (data.cameras.length === 0) {
      showToast('Ajoutez au moins une caméra au rapport.', 'error');
      return;
    }

    const groups: Record<
      string,
      { description: string; note: string; qty: number }
    > = {};

    data.cameras.forEach((camera) => {
      let description: string;
      let note: string;

      if (isStatusFunctional(camera.etat)) {
        description = 'Maintenance et Entretien';
        note = data.bonNote;
      } else {
        const probText = camera.problemes.length
          ? ` (problème : ${camera.problemes.join(', ')})`
          : '';
        const modelText = camera.model?.trim() ? ` [${camera.model.trim()}]` : '';
        description = `Caméra ${camera.name}${modelText} - ${camera.emplacement}${probText}`;
        note = [
          camera.actions.join(', '),
          camera.serialNumber?.trim() ? `S/N: ${camera.serialNumber.trim()}` : '',
          camera.comment?.trim() || '',
        ]
          .filter(Boolean)
          .join(' · ');
      }

      const key = `${description}||${note}`;
      if (!groups[key]) {
        groups[key] = { description, note, qty: 0 };
      }
      groups[key].qty += 1;
    });

    const pending: PendingInvoiceData = {
      client: {
        name: data.client.name,
        address: data.client.address,
        extra: data.client.extra || '',
        ifu: '',
      },
      emitter: {
        name: data.company.name,
        address: data.company.address,
        extra: data.company.extra,
        tel: data.company.tel,
        logo: data.company.logo,
      },
      items: Object.values(groups).map((g) => ({
        description: g.description,
        note: g.note,
        qty: g.qty,
        price: 0,
      })),
    };

    storage.set(STORAGE_PENDING, pending);
    showToast('Données transférées vers la facturation.', 'success');
    onNavigate('facture');
  }

  function handleRowDrop(targetId: number) {
    if (draggedId === null || draggedId === targetId) return;
    if (tableSearch.trim() || statusFilter !== 'all') {
      showToast('Effacez les filtres pour réorganiser les lignes.', 'info');
      setDraggedId(null);
      return;
    }
    setData((prev) => {
      const list = [...prev.cameras];
      const fromIdx = list.findIndex((c) => c.id === draggedId);
      const toIdx = list.findIndex((c) => c.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      return { ...prev, cameras: list };
    });
    setDraggedId(null);
    showToast('Ordre mis à jour.', 'success');
  }

  function moveCamera(id: number, direction: -1 | 1) {
    if (tableSearch.trim() || statusFilter !== 'all') {
      showToast('Effacez les filtres pour réorganiser les lignes.', 'info');
      return;
    }
    setData((prev) => {
      const list = [...prev.cameras];
      const idx = list.findIndex((c) => c.id === id);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return prev;
      const [moved] = list.splice(idx, 1);
      list.splice(targetIdx, 0, moved);
      return { ...prev, cameras: list };
    });
  }

  const isFiltered = Boolean(tableSearch.trim() || statusFilter !== 'all');

  return (
    <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
      {/* Barre d'actions du module */}
      <div className="no-print mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:mb-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4 sm:py-3">
        <div>
          <h1 className="text-base font-bold text-slate-900 sm:text-lg">
            Rapport d'entretien caméras
          </h1>
          <p className="text-xs text-slate-500">
            Sauvegarde automatique locale
            <span className="hidden md:inline"> · Glisser-déposer pour réordonner</span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap sm:min-h-0 sm:px-3.5"
          >
            <History className="h-4 w-4 shrink-0" />
            <span>Historique ({reports.length})</span>
          </button>
          <button
            type="button"
            onClick={() => archiveCurrentReport(false)}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap sm:min-h-0 sm:px-3.5"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Archiver</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap sm:min-h-0 sm:px-3.5"
          >
            <Printer className="h-4 w-4 shrink-0" />
            <span>Imprimer</span>
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 whitespace-nowrap sm:min-h-0 sm:px-3.5"
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={handleNewReport}
            className="col-span-2 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-amber-700 whitespace-nowrap sm:col-span-1 sm:min-h-0 sm:px-3.5"
          >
            <FilePlus2 className="h-4 w-4 shrink-0" />
            <span>Nouveau rapport</span>
          </button>
        </div>
      </div>

      {/* Blocs Prestataire et Client */}
      <div className="mb-5 grid grid-cols-1 gap-4 sm:mb-6 sm:gap-5 md:grid-cols-2">
        <section className="print-clean-card rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--primary)]">
              <Building2 className="h-4 w-4" />
              <h2>Prestataire</h2>
            </div>
            {data.company.logo && (
              <button
                type="button"
                onClick={() =>
                  setData((prev) => ({
                    ...prev,
                    company: { ...prev.company, logo: null },
                  }))
                }
                className="no-print text-xs font-medium text-red-600 hover:underline"
              >
                Retirer le logo
              </button>
            )}
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="shrink-0">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoChange}
                className="hidden"
              />
              {data.company.logo ? (
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  title="Changer le logo"
                  className="group relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1"
                >
                  <img
                    src={data.company.logo}
                    alt="Logo du prestataire"
                    className="max-h-full max-w-full object-contain"
                  />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="no-print flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs font-medium text-slate-500 transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                >
                  <Upload className="h-4 w-4" />
                  <span>Logo</span>
                </button>
              )}
            </div>

            <div className="grid flex-1 grid-cols-1 gap-3">
              <div>
                <label
                  htmlFor="entCompanyName"
                  className="no-print mb-1 block text-xs font-semibold text-slate-600"
                >
                  Nom de l'entreprise (Prestataire)
                </label>
                <input
                  id="entCompanyName"
                  type="text"
                  value={data.company.name}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      company: { ...prev.company, name: e.target.value },
                    }))
                  }
                  placeholder="Nom de l'entreprise (ex : CamTech SARL)"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="entCompanyAddress"
                  className="no-print mb-1 block text-xs font-semibold text-slate-600"
                >
                  Adresse du prestataire
                </label>
                <input
                  id="entCompanyAddress"
                  type="text"
                  value={data.company.address}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      company: { ...prev.company, address: e.target.value },
                    }))
                  }
                  placeholder="Adresse (rue, quartier, ville)"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="entCompanyExtra"
                    className="no-print mb-1 block text-xs font-semibold text-slate-600"
                  >
                    Complément d'adresse
                  </label>
                  <input
                    id="entCompanyExtra"
                    type="text"
                    value={data.company.extra}
                    onChange={(e) =>
                      setData((prev) => ({
                        ...prev,
                        company: { ...prev.company, extra: e.target.value },
                      }))
                    }
                    placeholder="Bâtiment, BP, étage..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="entCompanyTel"
                    className="no-print mb-1 block text-xs font-semibold text-slate-600"
                  >
                    Téléphone
                  </label>
                  <input
                    id="entCompanyTel"
                    type="tel"
                    value={data.company.tel}
                    onChange={(e) =>
                      setData((prev) => ({
                        ...prev,
                        company: { ...prev.company, tel: e.target.value },
                      }))
                    }
                    placeholder="Téléphone (ex : +229 01 97 00 00 00)"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="print-clean-card rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 text-sm font-bold text-[var(--primary)]">
            <UserCheck className="h-4 w-4" />
            <h2>Client</h2>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label
                htmlFor="entClientName"
                className="no-print mb-1 block text-xs font-semibold text-slate-600"
              >
                Nom du client
              </label>
              <input
                id="entClientName"
                type="text"
                value={data.client.name}
                onChange={(e) =>
                  setData((prev) => ({
                    ...prev,
                    client: { ...prev.client, name: e.target.value },
                  }))
                }
                placeholder="Nom du client ou de la société"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="entClientAddress"
                className="no-print mb-1 block text-xs font-semibold text-slate-600"
              >
                Adresse du client
              </label>
              <input
                id="entClientAddress"
                type="text"
                value={data.client.address}
                onChange={(e) =>
                  setData((prev) => ({
                    ...prev,
                    client: { ...prev.client, address: e.target.value },
                  }))
                }
                placeholder="Adresse (rue, quartier, ville)"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="entClientExtra"
                  className="no-print mb-1 block text-xs font-semibold text-slate-600"
                >
                  Complément d'adresse
                </label>
                <input
                  id="entClientExtra"
                  type="text"
                  value={data.client.extra}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      client: { ...prev.client, extra: e.target.value },
                    }))
                  }
                  placeholder="Bâtiment, BP, site..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="entClientTel"
                  className="no-print mb-1 block text-xs font-semibold text-slate-600"
                >
                  Téléphone
                </label>
                <input
                  id="entClientTel"
                  type="tel"
                  value={data.client.tel}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      client: { ...prev.client, tel: e.target.value },
                    }))
                  }
                  placeholder="Téléphone du client"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Statistiques */}
      <div className="mb-5 grid grid-cols-3 gap-2 sm:mb-6 sm:gap-4">
        <div className="print-clean-card flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 sm:text-xs">
              <span className="sm:hidden">Total</span>
              <span className="hidden sm:inline">Total caméras</span>
            </p>
            <p className="mt-0.5 font-mono-num text-xl font-bold text-slate-900 sm:mt-1 sm:text-2xl">
              {stats.total}
            </p>
          </div>
          <div className="hidden h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--primary)] sm:flex">
            <Video className="h-5 w-5" />
          </div>
        </div>

        <div className="print-clean-card flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 sm:text-xs">
              <span className="sm:hidden">Bon état</span>
              <span className="hidden sm:inline">Fonctionnelles</span>
            </p>
            <p className="mt-0.5 font-mono-num text-xl font-bold text-emerald-700 sm:mt-1 sm:text-2xl">
              {stats.working}
            </p>
          </div>
          <div className="hidden h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 sm:flex">
            <CheckCircle2 className="h-5 w-5" />
          </div>
        </div>

        <div className="print-clean-card flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 sm:text-xs">
              <span className="sm:hidden">Anomalies</span>
              <span className="hidden sm:inline">Non fonctionnelles</span>
            </p>
            <p className="mt-0.5 font-mono-num text-xl font-bold text-red-700 sm:mt-1 sm:text-2xl">
              {stats.faulty}
            </p>
          </div>
          <div className="hidden h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-red-600 sm:flex">
            <AlertTriangle className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Panneau principal : Formulaire (gauche) + Tableau (droite) */}
      <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-12">
        {/* Formulaire + Configuration (masqué à l'impression) */}
        <div ref={formCardRef} className="no-print space-y-5 sm:space-y-6 lg:col-span-4">
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Camera className="h-4 w-4 text-[var(--primary)]" />
                <h2>
                  {editingCameraId !== null ? 'Modifier la caméra' : 'Ajouter une caméra'}
                </h2>
              </div>
              {editingCameraId !== null && (
                <button
                  type="button"
                  onClick={resetCameraForm}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Annuler
                </button>
              )}
            </div>

            <form onSubmit={handleCameraSubmit} className="space-y-4">
              <div>
                <label htmlFor="camName" className="mb-1 block text-xs font-semibold text-slate-700">
                  Nom de la caméra
                </label>
                <input
                  id="camName"
                  type="text"
                  required
                  value={camName}
                  onChange={(e) => setCamName(e.target.value)}
                  placeholder="ex : Caméra 12"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="camModel" className="mb-1 block text-xs font-semibold text-slate-700">
                    Modèle (optionnel)
                  </label>
                  <input
                    id="camModel"
                    type="text"
                    value={camModel}
                    onChange={(e) => setCamModel(e.target.value)}
                    placeholder="ex : DS-2CD2143"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="camSerial" className="mb-1 block text-xs font-semibold text-slate-700">
                    N° de série (optionnel)
                  </label>
                  <input
                    id="camSerial"
                    type="text"
                    value={camSerial}
                    onChange={(e) => setCamSerial(e.target.value)}
                    placeholder="ex : SN-88412"
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <div>
                  <label htmlFor="camEmplacement" className="mb-1 block text-xs font-semibold text-slate-700">
                    Emplacement
                  </label>
                  <select
                    id="camEmplacement"
                    required
                    value={camEmplacement}
                    onChange={(e) => setCamEmplacement(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                  >
                    <option value="">Sélectionner un emplacement</option>
                    {data.emplacements.map((emp) => (
                      <option key={emp} value={emp}>
                        {emp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="camEtat" className="mb-1 block text-xs font-semibold text-slate-700">
                    État
                  </label>
                  <select
                    id="camEtat"
                    value={camEtat}
                    onChange={(e) => handleEtatChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
                  >
                    {data.statuses.map((st) => (
                      <option key={st.label} value={st.label}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="camComment" className="mb-1 block text-xs font-semibold text-slate-700">
                  Commentaire libre (optionnel)
                </label>
                <textarea
                  id="camComment"
                  rows={2}
                  value={camComment}
                  onChange={(e) => setCamComment(e.target.value)}
                  placeholder="Observations terrain, hauteur, accès, câble..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 focus:border-[var(--primary)] focus:outline-none sm:text-xs"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Problème(s) identifié(s) (max 3)
                  </span>
                  <span className="font-mono-num text-xs text-slate-400">
                    {camProblemes.length}/3
                  </span>
                </div>
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70 p-2 sm:max-h-40 sm:space-y-1.5 sm:p-2.5">
                  {data.problemes.map((prob) => {
                    const checked = camProblemes.includes(prob);
                    const disabled = isStatusFunctional(camEtat);
                    return (
                      <label
                        key={prob}
                        className={`flex cursor-pointer items-start gap-2.5 rounded px-2 py-2 text-sm sm:gap-2 sm:px-1.5 sm:py-1 sm:text-xs ${
                          disabled ? 'cursor-not-allowed opacity-55' : 'hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleProblem(prob)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[var(--primary)] sm:h-3.5 sm:w-3.5"
                        />
                        <span className="text-slate-700">{prob}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Actions recommandées (max 3)
                  </span>
                  <span className="font-mono-num text-xs text-slate-400">
                    {camActions.length}/3
                  </span>
                </div>
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70 p-2 sm:max-h-40 sm:space-y-1.5 sm:p-2.5">
                  {data.actions.map((action) => {
                    const checked = camActions.includes(action);
                    const disabled = isStatusFunctional(camEtat);
                    return (
                      <label
                        key={action}
                        className={`flex cursor-pointer items-start gap-2.5 rounded px-2 py-2 text-sm sm:gap-2 sm:px-1.5 sm:py-1 sm:text-xs ${
                          disabled ? 'cursor-not-allowed opacity-55' : 'hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleAction(action)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[var(--primary)] sm:h-3.5 sm:w-3.5"
                        />
                        <span className="text-slate-700">{action}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                className="min-h-[44px] w-full rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
              >
                {editingCameraId !== null ? 'Mettre à jour la caméra' : 'Enregistrer la caméra'}
              </button>
            </form>
          </section>

          {/* Configuration des listes et pont Facturation */}
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h3 className="border-b border-slate-100 pb-3 text-sm font-bold text-slate-900">
              Listes &amp; Facturation
            </h3>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nouvel emplacement
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newEmplacement}
                    onChange={(e) => setNewEmplacement(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addUniqueToList('emplacements', newEmplacement, () => setNewEmplacement(''));
                      }
                    }}
                    placeholder="ex : Toit"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      addUniqueToList('emplacements', newEmplacement, () => setNewEmplacement(''))
                    }
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:min-h-0 sm:px-3"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Ajouter</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nouvel état
                </label>
                <div className="flex flex-col gap-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newStatusLabel}
                      onChange={(e) => setNewStatusLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addNewStatus();
                        }
                      }}
                      placeholder="ex : En maintenance, Hors service"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={addNewStatus}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:min-h-0 sm:px-3"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Ajouter</span>
                    </button>
                  </div>
                  <select
                    aria-label="Catégorie du nouvel état"
                    value={newStatusFunctional ? 'functional' : 'faulty'}
                    onChange={(e) => setNewStatusFunctional(e.target.value === 'functional')}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-700 focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-xs"
                  >
                    <option value="faulty">Compté comme : Non fonctionnelle (anomalie / panne)</option>
                    <option value="functional">Compté comme : Fonctionnelle</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nouveau problème
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newProbleme}
                    onChange={(e) => setNewProbleme(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addUniqueToList('problemes', newProbleme, () => setNewProbleme(''));
                      }
                    }}
                    placeholder="ex : Optique rayée"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      addUniqueToList('problemes', newProbleme, () => setNewProbleme(''))
                    }
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:min-h-0 sm:px-3"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Ajouter</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nouvelle action
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newAction}
                    onChange={(e) => setNewAction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addUniqueToList('actions', newAction, () => setNewAction(''));
                      }
                    }}
                    placeholder="ex : Changement alimentation"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => addUniqueToList('actions', newAction, () => setNewAction(''))}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:min-h-0 sm:px-3"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Ajouter</span>
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="bonNoteInput" className="mb-1 block text-xs font-medium text-slate-600">
                  Note par défaut pour état « Bon » (utilisée dans la facture)
                </label>
                <textarea
                  id="bonNoteInput"
                  rows={3}
                  value={data.bonNote}
                  onChange={(e) => setData((prev) => ({ ...prev, bonNote: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-700 focus:border-[var(--primary)] focus:outline-none sm:text-xs"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={handleCreateInvoice}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                <FileText className="h-4 w-4" />
                <span>Créer une facture à partir du rapport</span>
              </button>
              <button
                type="button"
                onClick={handleResetToDefault}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Réinitialiser aux valeurs par défaut</span>
              </button>
            </div>
          </section>
        </div>

        {/* Tableau des caméras */}
        <section className="print-full-width print-clean-card rounded-xl border border-slate-200 bg-white lg:col-span-8">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5 sm:py-4">
            <h2 className="text-base font-bold text-slate-900">
              Liste des caméras ({filteredCameras.length})
            </h2>

            <div className="no-print flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full sm:w-44">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Filtrer..."
                  className="w-full rounded-lg border border-slate-200 py-2 pr-3 pl-8 text-base focus:border-[var(--primary)] focus:outline-none sm:py-1.5 sm:text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['all', ...data.statuses.map((s) => s.label)] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-0 ${
                      statusFilter === status
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {status === 'all' ? 'Toutes' : status}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Vue Mobile (cartes empilées sans scroll horizontal) */}
          <div className="divide-y divide-slate-200 md:hidden print:hidden">
            {filteredCameras.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">
                Aucune caméra ne correspond à votre recherche.
              </p>
            ) : (
              filteredCameras.map((cam, idx) => {
                const functional = isStatusFunctional(cam.etat);
                const showProblems =
                  cam.problemes.length > 0 &&
                  (!functional || cam.problemes.some((p) => p !== 'RAS'));

                return (
                  <article key={cam.id} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900">{cam.name}</h3>
                        <p className="text-xs font-medium text-slate-600">{cam.emplacement}</p>
                        {(cam.model || cam.serialNumber) && (
                          <p className="mt-0.5 font-mono-num text-xs text-slate-500">
                            {[
                              cam.model,
                              cam.serialNumber ? `S/N: ${cam.serialNumber}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0">
                        {functional ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{cam.etat}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>{cam.etat}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {(showProblems || cam.actions.length > 0 || cam.comment?.trim()) && (
                      <div className="space-y-1 text-xs text-slate-600">
                        {showProblems && (
                          <p>
                            <span className="font-semibold text-slate-700">Problème(s) : </span>
                            {cam.problemes.join(', ')}
                          </p>
                        )}
                        {cam.actions.length > 0 && (
                          <p>
                            <span className="font-semibold text-slate-700">Actions : </span>
                            {cam.actions.join(', ')}
                          </p>
                        )}
                        {cam.comment?.trim() && (
                          <p>
                            <span className="font-semibold text-slate-700">Note : </span>
                            {cam.comment}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isFiltered || idx === 0}
                          onClick={() => moveCamera(cam.id, -1)}
                          aria-label="Monter la caméra"
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isFiltered || idx === filteredCameras.length - 1}
                          onClick={() => moveCamera(cam.id, 1)}
                          aria-label="Descendre la caméra"
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEditCamera(cam)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Modifier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCamera(cam)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Suppr.</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Vue Desktop & Impression (tableau complet) */}
          <div className="hidden overflow-x-auto md:block print:block">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="no-print w-8 px-2 py-3"></th>
                  <th className="px-4 py-3">Caméra / Matériel</th>
                  <th className="px-4 py-3">Emplacement</th>
                  <th className="px-4 py-3">État</th>
                  <th className="px-4 py-3">Problème(s)</th>
                  <th className="px-4 py-3">Actions recommandées</th>
                  <th className="px-4 py-3">Commentaire</th>
                  <th className="no-print px-4 py-3 text-right">Gestion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCameras.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-sm text-slate-500">
                      Aucune caméra ne correspond à votre recherche.
                    </td>
                  </tr>
                ) : (
                  filteredCameras.map((cam) => (
                    <tr
                      key={cam.id}
                      draggable
                      onDragStart={() => setDraggedId(cam.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleRowDrop(cam.id)}
                      onDragEnd={() => setDraggedId(null)}
                      className={`transition-colors hover:bg-slate-50/70 ${
                        draggedId === cam.id ? 'opacity-50' : ''
                      }`}
                    >
                      <td className="no-print cursor-grab px-2 py-3 text-slate-400">
                        <GripVertical className="h-4 w-4" />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{cam.name}</div>
                        {(cam.model || cam.serialNumber) && (
                          <div className="mt-0.5 text-xs text-slate-500">
                            {[
                              cam.model,
                              cam.serialNumber ? `S/N: ${cam.serialNumber}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{cam.emplacement}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isStatusFunctional(cam.etat) ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{cam.etat}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>{cam.etat}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {cam.problemes.length ? cam.problemes.join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {cam.actions.length ? cam.actions.join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {cam.comment?.trim() ? cam.comment : '—'}
                      </td>
                      <td className="no-print px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditCamera(cam)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Modifier</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCamera(cam)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Suppr.</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Panneau latéral Historique */}
      {historyOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Historique des rapports"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryOpen(false);
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[var(--primary)] px-5 py-4 text-white">
              <div className="flex items-center gap-2 font-bold">
                <History className="h-4 w-4" />
                <span>Historique des rapports</span>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Fermer l'historique"
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-slate-100 p-4">
              <input
                type="search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Rechercher par client ou date..."
                autoFocus
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
              />
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {filteredReports.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  {historySearch ? 'Aucun résultat trouvé.' : 'Aucun rapport archivé.'}
                </p>
              ) : (
                filteredReports.map((report) => (
                  <div
                    key={report.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        Rapport du {report.date}
                      </span>
                      <span className="font-mono-num text-xs text-slate-500">
                        {report.cameras.length} caméras
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Client : <strong className="font-semibold">{report.client?.name || 'Inconnu'}</strong>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Archivé le {new Date(report.savedAt).toLocaleString('fr-FR')}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadReport(report)}
                        className="min-h-[40px] flex-1 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                      >
                        Charger
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteReport(report)}
                        className="min-h-[40px] rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        Supprimer
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
