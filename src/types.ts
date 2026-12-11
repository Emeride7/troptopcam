export type AppRoute = 'home' | 'entretien' | 'installation' | 'facture';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  text: string;
  type: ToastType;
}

export interface CompanyInfo {
  name: string;
  address: string;
  extra: string;
  tel: string;
  logo: string | null;
}

export interface ClientInfo {
  name: string;
  address: string;
  extra: string;
  tel: string;
}

export type CameraStatus = string;

export interface StatusOption {
  label: string;
  isFunctional: boolean;
}

export interface CameraItem {
  id: number;
  name: string;
  emplacement: string;
  etat: CameraStatus;
  model?: string;
  serialNumber?: string;
  comment?: string;
  problemes: string[];
  actions: string[];
  lastModified: string;
}

export interface MaintenanceData {
  company: CompanyInfo;
  client: ClientInfo;
  cameras: CameraItem[];
  statuses: StatusOption[];
  emplacements: string[];
  problemes: string[];
  actions: string[];
  problemActionMap: Record<string, string[]>;
  bonNote: string;
}

export interface MaintenanceReport {
  id: string;
  date: string;
  savedAt: string;
  client: ClientInfo;
  cameras: CameraItem[];
}

export type InvoiceMode = 'proforma' | 'facture' | 'commande';

export type TaxType = 'tva' | 'aib';
export type AibMode = 'deduct' | 'add';

export interface InvoiceClientInfo {
  name: string;
  address: string;
  extra: string;
  ifu: string;
}

export interface InvoiceItem {
  id: string;
  description: string;
  note: string;
  qty: number;
  price: number;
}

export interface InvoiceDocument {
  id: string;
  mode: InvoiceMode;
  docNumber: string;
  docDate: string;
  dueDate?: string;
  paid?: boolean;
  /** Pro forma : id de la facture créée à partir de ce document (évite les doublons). */
  invoiceId?: string;
  currency: string;
  taxType?: TaxType;
  aibMode?: AibMode;
  vatRate: number;
  emitter: {
    name: string;
    address: string;
    extra: string;
    tel: string;
  };
  client: InvoiceClientInfo;
  logo: string | null;
  items: InvoiceItem[];
  updatedAt: string;
  savedAt?: string;
}

export interface StoredClient {
  name: string;
  address: string;
  extra: string;
  ifu: string;
}

export interface StoredItemPreset {
  description: string;
  price: number;
  /** Référence / modèle (facultatif) */
  reference?: string;
  /** Détails du produit (facultatif) : proposés en note quand l'article est ajouté à un document */
  details?: string;
  updatedAt?: string;
}

export interface PendingInvoiceData {
  client: InvoiceClientInfo;
  emitter?: {
    name: string;
    address: string;
    extra: string;
    tel: string;
    logo?: string | null;
  };
  items: Array<{
    description: string;
    note: string;
    qty: number;
    price: number;
  }>;
}

// --- Rapport d'installation ---
export interface InstallTests {
  image: boolean;
  night: boolean;
  recording: boolean;
  remote: boolean;
}

export interface InstallCamera {
  id: string;
  name: string; // nom affiché à l'écran
  emplacement: string;
  model: string;
  serialNumber: string;
  ip: string;
  channel: string; // canal de l'enregistreur
  tests: InstallTests;
  note: string;
}

export interface InstallationData {
  id: string;
  number: string;
  date: string;
  technician: string;
  clientName: string;
  siteAddress: string;
  nvrModel: string;
  nvrIp: string;
  nvrDisk: string;
  cameras: InstallCamera[];
  updatedAt?: string;
}

export interface InstallationReport extends InstallationData {
  savedAt: string;
}
