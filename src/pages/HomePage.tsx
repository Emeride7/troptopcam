import { ArrowRight, CheckCircle2, FileSpreadsheet, FileText, Wrench } from 'lucide-react';
import type { AppRoute, InvoiceDocument, MaintenanceData, MaintenanceReport } from '../types';
import { computeInvoiceTotals, storage } from '../utils/shared';

interface HomePageProps {
  onNavigate: (route: AppRoute) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const maintenance = storage.get<MaintenanceData | null>('cameraMaintenanceData', null);
  const reports = storage.get<MaintenanceReport[]>('maintenanceReports.v2', []);
  const invoices = storage.get<InvoiceDocument[]>('invoiceHistory.v2', []);

  const isFunctionalStatus = (etat: string) => {
    const found = maintenance?.statuses?.find((s) => s.label === etat);
    return found ? found.isFunctional : etat === 'Bon';
  };

  const cameraCount = maintenance?.cameras?.length ?? 0;
  const workingCount = maintenance?.cameras?.filter((c) => isFunctionalStatus(c.etat)).length ?? 0;
  const faultyCount = maintenance?.cameras?.filter((c) => !isFunctionalStatus(c.etat)).length ?? 0;

  // --- Tableau de bord facturation ---
  const todayIso = new Date().toISOString().slice(0, 10);
  const monthKey = todayIso.slice(0, 7);
  const sumOf = (list: InvoiceDocument[]) =>
    list.reduce((acc, inv) => acc + computeInvoiceTotals(inv).total, 0);
  const factures = invoices.filter((i) => i.mode === 'facture');
  const toCollect = factures.filter((i) => !i.paid);
  const overdue = toCollect.filter((i) => i.dueDate && i.dueDate < todayIso);
  const billedThisMonth = factures.filter((i) => (i.docDate || '').startsWith(monthKey));
  const openProformas = invoices.filter((i) => i.mode === 'proforma' && !i.paid);
  const money = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  const currency = (invoices[0]?.currency || 'CFA').trim() || 'CFA';

  const tiles: Array<{ label: string; value: string; hint: string; tone: string }> = [
    {
      label: 'À encaisser',
      value: `${money.format(sumOf(toCollect))} ${currency}`,
      hint: `${toCollect.length} facture${toCollect.length > 1 ? 's' : ''} en attente`,
      tone: 'text-amber-700',
    },
    {
      label: 'En retard',
      value: `${money.format(sumOf(overdue))} ${currency}`,
      hint: `${overdue.length} à relancer`,
      tone: overdue.length > 0 ? 'text-red-700' : 'text-slate-900',
    },
    {
      label: 'Facturé ce mois',
      value: `${money.format(sumOf(billedThisMonth))} ${currency}`,
      hint: `${billedThisMonth.length} facture${billedThisMonth.length > 1 ? 's' : ''}`,
      tone: 'text-slate-900',
    },
    {
      label: 'Pro forma ouverts',
      value: String(openProformas.length),
      hint: openProformas.length > 0 ? `${money.format(sumOf(openProformas))} ${currency}` : 'aucun en attente',
      tone: 'text-slate-900',
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6 sm:py-8 lg:px-8">
      {/* En-tête éditorial sobre */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-10">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-wider text-[var(--primary)] uppercase">
            Suite de gestion technique &amp; commerciale
          </p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
            Pilotez la maintenance de vos caméras et votre facturation
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            Rédigez vos rapports d'inspection sur le terrain, identifiez les pannes par emplacement et transformez votre diagnostic en Pro Forma ou Facture en un clic.
          </p>
        </div>

        {/* Compteurs réels issus du stockage local */}
        <div className="mt-6 grid grid-cols-3 gap-3 border-t border-slate-100 pt-5 sm:mt-8 sm:gap-4 sm:pt-6">
          <div>
            <p className="text-[11px] font-medium text-slate-500 sm:text-xs">
              <span className="sm:hidden">Parc caméras</span>
              <span className="hidden sm:inline">Parc en cours d'édition</span>
            </p>
            <p className="mt-1 font-mono-num text-xl font-bold text-slate-900 sm:text-2xl">
              {cameraCount}{' '}
              <span className="hidden text-sm font-normal text-slate-500 sm:inline">caméras</span>
            </p>
            {cameraCount > 0 && (
              <p className="mt-0.5 text-[11px] text-slate-500 sm:mt-1 sm:text-xs">
                <span className="sm:hidden">
                  {workingCount} OK · {faultyCount} KO
                </span>
                <span className="hidden sm:inline">
                  {workingCount} fonctionnelles · {faultyCount} en anomalie
                </span>
              </p>
            )}
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-500 sm:text-xs">
              <span className="sm:hidden">Rapports</span>
              <span className="hidden sm:inline">Rapports archivés</span>
            </p>
            <p className="mt-1 font-mono-num text-xl font-bold text-slate-900 sm:text-2xl">
              {reports.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 sm:mt-1 sm:text-xs">
              <span className="sm:hidden">Archivés</span>
              <span className="hidden sm:inline">Sauvegarde locale automatique</span>
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-500 sm:text-xs">
              <span className="sm:hidden">Factures</span>
              <span className="hidden sm:inline">Devis &amp; factures archivés</span>
            </p>
            <p className="mt-1 font-mono-num text-xl font-bold text-slate-900 sm:text-2xl">
              {invoices.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 sm:mt-1 sm:text-xs">
              <span className="sm:hidden">PDF &amp; Excel</span>
              <span className="hidden sm:inline">Exports PDF et Excel prêts</span>
            </p>
          </div>
        </div>
      </section>

      {/* Tableau de bord facturation */}
      {invoices.length > 0 && (
        <section className="mt-6 sm:mt-8" aria-label="Tableau de bord facturation">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tiles.map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => onNavigate('facture')}
                className="rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-[var(--primary)] sm:p-4"
              >
                <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  {t.label}
                </p>
                <p className={`font-mono-num mt-1 truncate text-lg font-extrabold sm:text-xl ${t.tone}`}>
                  {t.value}
                </p>
                <p className="mt-0.5 truncate text-xs text-slate-500">{t.hint}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Deux modules principaux */}
      <section className="mt-6 grid grid-cols-1 gap-5 sm:mt-8 sm:gap-6 md:grid-cols-2">
        <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-[var(--primary)] sm:p-7">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--primary)]">
                <Wrench className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 sm:text-xl">Entretien caméras</h2>
                <p className="text-xs text-slate-500">Inspection, diagnostic &amp; rapport PDF</p>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              Suivez l'état de chaque caméra par emplacement, associez les pannes aux actions recommandées, réorganisez votre liste et générez un rapport client propre.
            </p>

            <ul className="mt-5 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-700">
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Gestion des caméras et listes personnalisables</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Statistiques en temps réel et filtrage rapide</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Impression optimisée et export PDF</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Conversion directe en facture ou pro forma</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('entretien')}
            className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 sm:mt-7"
          >
            <span>Ouvrir le module Entretien</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </article>

        <article className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-[var(--primary)] sm:p-7">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--primary)]">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 sm:text-xl">
                  Pro forma / Facture / Commande
                </h2>
                <p className="text-xs text-slate-500">Devis, bons de commande &amp; facturation</p>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              Créez des pro formas, factures ou bons de commande numérotés automatiquement, mémorisez vos clients et tarifs fréquents et exportez vos documents avec votre logo.
            </p>

            <ul className="mt-5 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-700">
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Bascule Pro Forma / Facture / Bon de commande (PF / F / BC)</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Calcul automatique HT, TVA ou AIB et Total</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Autocomplétion clients et prestations</span>
              </li>
              <li className="flex items-center gap-2.5">
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Export PDF haute netteté et Excel (.xlsx)</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('facture')}
            className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 sm:mt-7"
          >
            <span>Ouvrir la Facturation</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </article>
      </section>
    </div>
  );
}
