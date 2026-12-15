import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CameraItem,
  ClientInfo,
  CompanyInfo,
  InstallationData,
  InvoiceDocument,
  StatusOption,
} from '../types';
import {
  clampNumber,
  cleanSpaces,
  computeInvoiceTotals,
  fmtMoney,
  getDataUrlMime,
  hexToRgb,
  lightenDarkenColor,
  todayISO,
} from './shared';

type JsPDFWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

function ensurePdfRoom(doc: jsPDF, yNeeded: number): number {
  const pageH = doc.internal.pageSize.getHeight();
  if (yNeeded > pageH - 20) {
    doc.addPage();
    return 20;
  }
  return yNeeded;
}

export function exportMaintenancePDF(params: {
  company: CompanyInfo;
  client: ClientInfo;
  cameras: CameraItem[];
  statuses?: StatusOption[];
  themeColor: string;
}): { logoWarning: boolean } {
  const { company, client, cameras, statuses, themeColor } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable;
  const pageW = 210;
  const margin = 15;
  const primaryColor = hexToRgb(themeColor);
  const secondaryColor = hexToRgb(lightenDarkenColor(themeColor, 28));
  let logoWarning = false;

  // Bandeau d'en-tête
  doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.rect(0, 0, pageW, 34, 'F');

  let leftX = margin;
  if (company.logo) {
    try {
      const mime = getDataUrlMime(company.logo);
      const format = mime === 'image/png' ? 'PNG' : 'JPEG';
      doc.addImage(company.logo, format, margin, 6, 22, 22, undefined, 'FAST');
      leftX = margin + 26;
    } catch {
      logoWarning = true;
    }
  }

  const maxCompanyWidth = 95;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(doc.splitTextToSize(company.name || 'Prestataire', maxCompanyWidth).slice(0, 1), leftX, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const compLines = [company.address, company.extra, company.tel].filter(Boolean);
  compLines.slice(0, 3).forEach((line, idx) => {
    const wrapped = doc.splitTextToSize(line, maxCompanyWidth).slice(0, 1);
    doc.text(wrapped, leftX, 18 + idx * 4.5);
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('RAPPORT DE MAINTENANCE', pageW - margin, 13, { align: 'right' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Émis le : ${todayISO()}`, pageW - margin, 21, { align: 'right' });

  // Bloc Client avec hauteur adaptative
  let y = 42;
  const clientLines: string[] = [];
  if (client.address) clientLines.push(...doc.splitTextToSize(client.address, pageW - margin * 2 - 10));
  if (client.extra) clientLines.push(...doc.splitTextToSize(client.extra, pageW - margin * 2 - 10));
  if (client.tel) clientLines.push(`Tél : ${client.tel}`);

  const clientBoxH = Math.max(26, 17 + clientLines.length * 5);
  doc.setFillColor(238, 242, 255);
  doc.roundedRect(margin, y, pageW - margin * 2, clientBoxH, 3, 3, 'F');
  doc.setDrawColor(secondaryColor[0], secondaryColor[1], secondaryColor[2]);
  doc.setLineWidth(0.7);
  doc.line(margin, y, margin, y + clientBoxH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(secondaryColor[0], secondaryColor[1], secondaryColor[2]);
  doc.text('CLIENT', margin + 4, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(doc.splitTextToSize(client.name || 'Client', pageW - margin * 2 - 10).slice(0, 1), margin + 4, y + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  clientLines.forEach((line, idx) => {
    doc.text(line, margin + 4, y + 18 + idx * 5);
  });

  y += clientBoxH + 8;

  const tableData = cameras.map((c) => {
    const problemesStr = c.problemes.length ? c.problemes.join(', ') : '-';
    const actionsStr = c.actions.length ? c.actions.join(', ') : '-';
    const hardwareParts = [
      c.model?.trim() ? c.model.trim() : '',
      c.serialNumber?.trim() ? `S/N: ${c.serialNumber.trim()}` : '',
    ].filter(Boolean);
    const camLabel = hardwareParts.length ? `${c.name}\n${hardwareParts.join(' · ')}` : c.name;
    const commentStr = c.comment?.trim() ? c.comment.trim() : '-';
    return [camLabel, c.emplacement, c.etat, problemesStr, actionsStr, commentStr];
  });

  autoTable(doc, {
    head: [['Caméra / Matériel', 'Emplacement', 'État', 'Problème(s)', 'Actions', 'Commentaire']],
    body: tableData,
    startY: y,
    margin: { left: margin, right: margin },
    styles: { fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
    headStyles: { fillColor: primaryColor, textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 34 },
      1: { cellWidth: 26 },
      2: { cellWidth: 18 },
      3: { cellWidth: 34 },
      4: { cellWidth: 34 },
      5: { cellWidth: 'auto' },
    },
  });

  let finalY = (doc.lastAutoTable?.finalY ?? y) + 10;
  finalY = ensurePdfRoom(doc, finalY + 18);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);

  const isCamFunctional = (etat: string) => {
    const match = statuses?.find((s) => s.label === etat);
    return match ? match.isFunctional : etat === 'Bon';
  };
  const total = `Total caméras : ${cameras.length}`;
  const fonctionnelles = `Fonctionnelles : ${cameras.filter((c) => isCamFunctional(c.etat)).length}`;
  const nonFonctionnelles = `Non fonctionnelles : ${cameras.filter((c) => !isCamFunctional(c.etat)).length}`;

  const totalW = doc.getTextWidth(total);
  const foncW = doc.getTextWidth(fonctionnelles);
  const nonFoncW = doc.getTextWidth(nonFonctionnelles);
  const usableW = pageW - margin * 2;

  if (totalW + foncW + nonFoncW + 16 > usableW) {
    doc.text(total, margin, finalY);
    doc.text(fonctionnelles, margin, finalY + 6);
    doc.text(nonFonctionnelles, margin, finalY + 12);
  } else {
    const gap = (usableW - totalW - foncW - nonFoncW) / 2;
    doc.text(total, margin, finalY);
    doc.text(fonctionnelles, margin + totalW + gap, finalY);
    doc.text(nonFonctionnelles, margin + totalW + gap + foncW + gap, finalY);
  }

  doc.save(`maintenance_${todayISO()}.pdf`);
  return { logoWarning };
}

function formatDateLabelFR(isoStr?: string): string {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString('fr-FR');
}

export function exportInvoicePDF(params: {
  data: InvoiceDocument;
  themeColor: string;
  /** 'blob' : renvoie le PDF sans le télécharger (pour le partage). */
  output?: 'save' | 'blob';
}): { logoWarning: boolean; blob?: Blob; fileName: string } {
  const { data, themeColor } = params;
  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable;
  const pageW = 210;
  const pageH = 297;
  const margin = 16;
  const usableW = pageW - margin * 2;
  const primaryColor = hexToRgb(themeColor);
  const darkInk: [number, number, number] = [20, 33, 43];
  const mutedInk: [number, number, number] = [91, 107, 120];
  const borderLine: [number, number, number] = [216, 223, 229];
  const softBg: [number, number, number] = [246, 248, 250];
  let logoWarning = false;

  // Fine barre d'accentuation en haut de page
  doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.rect(0, 0, pageW, 3.5, 'F');

  const title =
    data.mode === 'facture'
      ? 'FACTURE'
      : data.mode === 'commande'
      ? 'BON DE COMMANDE'
      : 'FACTURE PROFORMA';
  const fileTitle =
    data.mode === 'facture'
      ? 'FACTURE'
      : data.mode === 'commande'
      ? 'BON_DE_COMMANDE'
      : 'PRO_FORMA';

  // En-tête éditorial épuré
  let headerBottomY = 38;
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(data.mode === 'commande' ? 18 : 20);
  doc.text(title, margin, 19);

  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  doc.setFontSize(10);
  doc.text(`N° ${data.docNumber || '—'}`, margin, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  const duePrefix = data.mode === 'proforma' ? 'Valable jusqu’au' : 'À régler avant le';
  const dateMeta = data.dueDate
    ? `Émis le ${formatDateLabelFR(data.docDate)}  ·  ${duePrefix} ${formatDateLabelFR(data.dueDate)}`
    : `Émis le ${formatDateLabelFR(data.docDate)}`;
  doc.text(dateMeta, margin, 32);

  // Logo à droite (si présent)
  if (data.logo) {
    try {
      const mime = getDataUrlMime(data.logo);
      const type = mime === 'image/png' ? 'PNG' : 'JPEG';
      const props = doc.getImageProperties(data.logo);
      const maxLogoW = 26;
      const maxLogoH = 22;
      const ratio = Math.min(maxLogoW / props.width, maxLogoH / props.height);
      const imgW = Math.max(8, props.width * ratio);
      const imgH = Math.max(8, props.height * ratio);
      doc.addImage(data.logo, type, pageW - margin - imgW, 11, imgW, imgH, undefined, 'FAST');
      headerBottomY = Math.max(headerBottomY, 11 + imgH + 5);
    } catch {
      logoWarning = true;
    }
  }

  // Ligne de séparation nette
  doc.setDrawColor(borderLine[0], borderLine[1], borderLine[2]);
  doc.setLineWidth(0.35);
  doc.line(margin, headerBottomY, pageW - margin, headerBottomY);

  // Blocs Émetteur (gauche) et Destinataire (droite) côte à côte
  const blockY = headerBottomY + 7;
  const colGap = 10;
  const colW = (usableW - colGap) / 2;
  const rightColX = margin + colW + colGap;

  // Colonne gauche : Émetteur
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('ÉMETTEUR', margin, blockY + 4);

  let emitterY = blockY + 10;
  doc.setFontSize(10);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  const emitterNameLines = doc.splitTextToSize(data.emitter.name || 'Votre entreprise', colW - 2);
  doc.text(emitterNameLines, margin, emitterY);
  emitterY += emitterNameLines.length * 4.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  const emitterDetails: string[] = [];
  if (data.emitter.address) emitterDetails.push(...doc.splitTextToSize(data.emitter.address, colW - 2));
  if (data.emitter.extra) emitterDetails.push(...doc.splitTextToSize(data.emitter.extra, colW - 2));
  if (data.emitter.tel) emitterDetails.push(`Tél : ${data.emitter.tel}`);
  emitterDetails.forEach((line) => {
    doc.text(line, margin, emitterY);
    emitterY += 4.5;
  });

  // Colonne droite : Client / Destinataire (encadré discret)
  const recipientTitle =
    data.mode === 'facture'
      ? 'FACTURÉ À'
      : data.mode === 'commande'
      ? 'DESTINATAIRE / FOURNISSEUR'
      : 'CLIENT';

  const clientNameLines = doc.splitTextToSize(data.client.name || 'Client', colW - 8);
  const clientDetails: string[] = [];
  if (data.client.address) clientDetails.push(...doc.splitTextToSize(data.client.address, colW - 8));
  if (data.client.extra) clientDetails.push(...doc.splitTextToSize(data.client.extra, colW - 8));
  if (data.client.ifu) clientDetails.push(`IFU : ${data.client.ifu}`);

  const clientBoxH = Math.max(24, 15 + clientNameLines.length * 4.8 + clientDetails.length * 4.5);
  doc.setFillColor(softBg[0], softBg[1], softBg[2]);
  doc.setDrawColor(borderLine[0], borderLine[1], borderLine[2]);
  doc.setLineWidth(0.3);
  doc.roundedRect(rightColX, blockY, colW, clientBoxH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text(recipientTitle, rightColX + 4, blockY + 5.5);

  let clientY = blockY + 11;
  doc.setFontSize(10);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  doc.text(clientNameLines, rightColX + 4, clientY);
  clientY += clientNameLines.length * 4.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  clientDetails.forEach((line) => {
    doc.text(line, rightColX + 4, clientY);
    clientY += 4.5;
  });

  const tableStartY = Math.max(emitterY, blockY + clientBoxH) + 8;

  // Tableau des prestations sobre et lisible (4 colonnes spacieuses)
  const curr = (data.currency || 'CFA').trim() || 'CFA';
  const tableData = data.items.map((item) => {
    const qty = clampNumber(item.qty);
    const price = clampNumber(item.price);
    const tot = qty * price;
    const desc = item.note?.trim()
      ? `${item.description || '—'}\n${item.note.trim()}`
      : item.description || '—';
    return [
      desc,
      cleanSpaces(String(qty)),
      cleanSpaces(fmtMoney.format(price)),
      cleanSpaces(fmtMoney.format(tot)),
    ];
  });

  autoTable(doc, {
    head: [['Description', 'Qté', `Prix unitaire (${curr})`, `Total HT (${curr})`]],
    body: tableData,
    startY: tableStartY,
    margin: { left: margin, right: margin },
    theme: 'plain',
    styles: {
      fontSize: 8.5,
      cellPadding: { top: 3.5, bottom: 3.5, left: 2, right: 2 },
      font: 'helvetica',
      textColor: darkInk,
      overflow: 'linebreak',
      lineColor: borderLine,
      lineWidth: { bottom: 0.25 },
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: darkInk,
      fontStyle: 'bold',
      fontSize: 8.5,
      lineColor: primaryColor,
      lineWidth: { bottom: 0.7 },
    },
    columnStyles: {
      0: { cellWidth: 'auto' },
      1: { halign: 'right', cellWidth: 16 },
      2: { halign: 'right', cellWidth: 36 },
      3: { halign: 'right', cellWidth: 36, fontStyle: 'bold' },
    },
  });

  let finalY = (doc.lastAutoTable?.finalY ?? tableStartY) + 8;
  finalY = ensurePdfRoom(doc, finalY + 56);

  // Bloc Totaux aligné à droite
  const totals = computeInvoiceTotals(data);
  const subtotalStr = cleanSpaces(fmtMoney.format(totals.subtotal));
  const taxStr = cleanSpaces(fmtMoney.format(totals.taxAmount));
  const totalStr = cleanSpaces(fmtMoney.format(totals.total));

  const boxW = 86;
  const boxX = pageW - margin - boxW;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  doc.text('Sous-total HT', boxX, finalY + 4);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  doc.text(`${subtotalStr} ${curr}`, pageW - margin, finalY + 4, { align: 'right' });

  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  if (totals.rate > 0) {
    doc.text(totals.taxLabel, boxX, finalY + 10);
    doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
    const taxPrefix =
      totals.taxType === 'aib' ? (totals.aibMode === 'deduct' ? '- ' : '+ ') : '';
    doc.text(`${taxPrefix}${taxStr} ${curr}`, pageW - margin, finalY + 10, { align: 'right' });
  } else {
    doc.text(totals.taxNotApplicableLabel, boxX, finalY + 10);
    doc.text('—', pageW - margin, finalY + 10, { align: 'right' });
  }

  doc.setDrawColor(borderLine[0], borderLine[1], borderLine[2]);
  doc.setLineWidth(0.35);
  doc.line(boxX, finalY + 13.5, pageW - margin, finalY + 13.5);

  doc.setFillColor(softBg[0], softBg[1], softBg[2]);
  doc.roundedRect(boxX - 2, finalY + 15.5, boxW + 2, 10, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text(totals.totalLabel, boxX + 1, finalY + 22);
  doc.text(`${totalStr} ${curr}`, pageW - margin - 1, finalY + 22, { align: 'right' });

  // Signature & Mention contextuelle
  let sigY = finalY + 34;
  sigY = ensurePdfRoom(doc, sigY + 28);

  if (data.mode === 'facture') {
    doc.setDrawColor(mutedInk[0], mutedInk[1], mutedInk[2]);
    doc.setLineWidth(0.35);
    doc.line(margin, sigY + 14, margin + 62, sigY + 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
    doc.text('Signature & Cachet', margin, sigY + 19);
  } else {
    doc.setDrawColor(darkInk[0], darkInk[1], darkInk[2]);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, sigY, 92, 22, 1.5, 1.5, 'S');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
    const boxLabel =
      data.mode === 'commande'
        ? 'Bon pour commande, date et signature'
        : 'Bon pour accord, date et signature du client';
    doc.text(boxLabel, margin + 3, sigY + 5.5);

    doc.setFontSize(7.5);
    doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
    const footNote =
      data.mode === 'proforma'
        ? 'Facture proforma : document non comptable valant offre commerciale avant émission de la facture définitive.'
        : 'Bon de commande établi sous réserve de disponibilité et des conditions convenues.';
    doc.text(doc.splitTextToSize(footNote, usableW), margin, sigY + 28);
  }

  // Pied de page discret
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    [data.emitter.name, data.emitter.tel].filter(Boolean).join('  ·  ') || 'Document généré avec CamSuite',
    pageW / 2,
    pageH - 10,
    { align: 'center' }
  );

  const safeNum = (data.docNumber || 'document').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${fileTitle}_${safeNum}.pdf`;
  if (params.output === 'blob') {
    return { logoWarning, blob: doc.output('blob'), fileName };
  }
  doc.save(fileName);
  return { logoWarning, fileName };
}

function formatDateFR(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || '';
}

export function exportInstallationPDF(params: {
  data: InstallationData;
  company: CompanyInfo;
  themeColor: string;
  output?: 'save' | 'blob';
}): { logoWarning: boolean; blob?: Blob; fileName: string } {
  const { data, company, themeColor } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable;
  const pageW = 210;
  const margin = 15;
  const primary = hexToRgb(themeColor);
  const secondary = hexToRgb(lightenDarkenColor(themeColor, 28));
  let logoWarning = false;

  // Bandeau
  doc.setFillColor(primary[0], primary[1], primary[2]);
  doc.rect(0, 0, pageW, 34, 'F');
  let leftX = margin;
  if (company.logo) {
    try {
      const format = getDataUrlMime(company.logo) === 'image/png' ? 'PNG' : 'JPEG';
      doc.addImage(company.logo, format, margin, 6, 22, 22, undefined, 'FAST');
      leftX = margin + 26;
    } catch {
      logoWarning = true;
    }
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(doc.splitTextToSize(company.name || 'Prestataire', 95).slice(0, 1), leftX, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  [company.address, company.extra, company.tel]
    .filter(Boolean)
    .slice(0, 3)
    .forEach((line, idx) => {
      doc.text(doc.splitTextToSize(line, 95).slice(0, 1), leftX, 18 + idx * 4.5);
    });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text("RAPPORT D'INSTALLATION", pageW - margin, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`N° ${data.number}`, pageW - margin, 20, { align: 'right' });
  doc.text(`Date : ${formatDateFR(data.date)}`, pageW - margin, 25.5, { align: 'right' });

  // Bloc chantier
  let y = 42;
  const info: Array<[string, string]> = [
    ['Client', data.clientName || '-'],
    ['Site', data.siteAddress || '-'],
    ['Technicien', data.technician || '-'],
  ];
  const nvr = [data.nvrModel, data.nvrIp ? `IP ${data.nvrIp}` : '', data.nvrDisk ? `Disque ${data.nvrDisk}` : '']
    .filter(Boolean)
    .join('  ·  ');
  if (nvr) info.push(['Enregistreur', nvr]);
  const boxH = 8 + info.length * 6;
  doc.setFillColor(238, 242, 255);
  doc.roundedRect(margin, y, pageW - margin * 2, boxH, 3, 3, 'F');
  doc.setDrawColor(secondary[0], secondary[1], secondary[2]);
  doc.setLineWidth(0.7);
  doc.line(margin, y, margin, y + boxH);
  info.forEach(([label, value], i) => {
    const ly = y + 8 + i * 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(secondary[0], secondary[1], secondary[2]);
    doc.text(label.toUpperCase(), margin + 4, ly);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(value, pageW - margin * 2 - 40).slice(0, 1), margin + 34, ly);
  });
  y += boxH + 8;

  const testLabels: Array<[keyof InstallationData['cameras'][number]['tests'], string]> = [
    ['image', 'Image'],
    ['night', 'Nuit'],
    ['recording', 'Enreg.'],
    ['remote', 'Distance'],
  ];
  const body = data.cameras.map((c) => {
    const hw = [c.model, c.serialNumber ? `S/N: ${c.serialNumber}` : ''].filter(Boolean).join(' · ');
    const ok = testLabels.filter(([k]) => c.tests[k]).map(([, l]) => l);
    const ko = testLabels.filter(([k]) => !c.tests[k]).map(([, l]) => l);
    const testsTxt =
      (ok.length ? `OK : ${ok.join(', ')}` : 'Aucun test validé') + (ko.length && ok.length ? `\nÀ vérifier : ${ko.join(', ')}` : '');
    return [
      hw ? `${c.name}\n${hw}` : c.name,
      c.emplacement || '-',
      c.ip || '-',
      c.channel || '-',
      testsTxt,
      c.note?.trim() || '-',
    ];
  });

  autoTable(doc, {
    head: [['Caméra / Matériel', 'Emplacement', 'Adresse IP', 'Canal', 'Tests', 'Observations']],
    body,
    startY: y,
    margin: { left: margin, right: margin },
    styles: { fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
    headStyles: { fillColor: primary, textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 38 },
      1: { cellWidth: 26 },
      2: { cellWidth: 26 },
      3: { cellWidth: 16 },
      4: { cellWidth: 34 },
      5: { cellWidth: 'auto' },
    },
  });

  let fy = (doc.lastAutoTable?.finalY ?? y) + 8;
  fy = ensurePdfRoom(doc, fy + 50);
  fy -= 50;
  const complete = data.cameras.filter((c) => Object.values(c.tests).every(Boolean)).length;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Total caméras installées : ${data.cameras.length}`, margin, fy);
  doc.text(`Tests complets : ${complete} / ${data.cameras.length}`, pageW - margin, fy, { align: 'right' });
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text("Aucun mot de passe ni identifiant n'est inscrit dans ce rapport.", margin, fy + 6);

  // Signatures
  const boxW = (pageW - margin * 2 - 10) / 2;
  const sigY = fy + 12;
  [
    ['Technicien', data.technician],
    ['Client — bon pour réception', data.clientName],
  ].forEach(([label, name], i) => {
    const x = margin + i * (boxW + 10);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, sigY, boxW, 24, 2, 2, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(label, x + 3, sigY + 5);
    doc.setFont('helvetica', 'normal');
    doc.text(doc.splitTextToSize(name || '', boxW - 6).slice(0, 1), x + 3, sigY + 21);
  });

  const fileName = `installation_${(data.number || 'rapport').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  if (params.output === 'blob') return { logoWarning, blob: doc.output('blob'), fileName };
  doc.save(fileName);
  return { logoWarning, fileName };
}

/** N° du bordereau, dérivé de la facture : F-2026-003 → BL-2026-003 */
export function deliveryNoteNumber(invoice: InvoiceDocument): string {
  const base = (invoice.docNumber || '').trim().replace(/^F[-\s]?/i, '');
  return `BL-${base || '000'}`;
}

/** Bordereau de livraison d'une facture : articles et quantités, sans aucun prix. */
export function exportDeliveryNotePDF(params: {
  data: InvoiceDocument;
  themeColor: string;
  output?: 'save' | 'blob';
}): { logoWarning: boolean; blob?: Blob; fileName: string } {
  const { data, themeColor } = params;
  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' }) as JsPDFWithAutoTable;
  const pageW = 210;
  const margin = 16;
  const usableW = pageW - margin * 2;
  const primaryColor = hexToRgb(themeColor);
  const darkInk: [number, number, number] = [20, 33, 43];
  const mutedInk: [number, number, number] = [91, 107, 120];
  const borderLine: [number, number, number] = [216, 223, 229];
  const softBg: [number, number, number] = [246, 248, 250];
  let logoWarning = false;

  doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.rect(0, 0, pageW, 3.5, 'F');

  const blNumber = deliveryNoteNumber(data);
  const today = new Date().toISOString().slice(0, 10);
  let headerBottomY = 38;

  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('BORDEREAU DE LIVRAISON', margin, 19);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  doc.setFontSize(10);
  doc.text(`N° ${blNumber}`, margin, 26);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  doc.text(
    `Réf. facture n° ${data.docNumber || '—'}  ·  Établi le ${formatDateLabelFR(today)}`,
    margin,
    32
  );

  if (data.logo) {
    try {
      const type = getDataUrlMime(data.logo) === 'image/png' ? 'PNG' : 'JPEG';
      const props = doc.getImageProperties(data.logo);
      const ratio = Math.min(26 / props.width, 22 / props.height);
      const imgW = Math.max(8, props.width * ratio);
      const imgH = Math.max(8, props.height * ratio);
      doc.addImage(data.logo, type, pageW - margin - imgW, 11, imgW, imgH, undefined, 'FAST');
      headerBottomY = Math.max(headerBottomY, 11 + imgH + 5);
    } catch {
      logoWarning = true;
    }
  }

  doc.setDrawColor(borderLine[0], borderLine[1], borderLine[2]);
  doc.setLineWidth(0.35);
  doc.line(margin, headerBottomY, pageW - margin, headerBottomY);

  const blockY = headerBottomY + 7;
  const colGap = 10;
  const colW = (usableW - colGap) / 2;
  const rightColX = margin + colW + colGap;

  // Émetteur
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('LIVREUR / ÉMETTEUR', margin, blockY + 4);
  let emitterY = blockY + 10;
  doc.setFontSize(10);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  const eName = doc.splitTextToSize(data.emitter.name || 'Votre entreprise', colW - 2);
  doc.text(eName, margin, emitterY);
  emitterY += eName.length * 4.8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  const eLines: string[] = [];
  if (data.emitter.address) eLines.push(...doc.splitTextToSize(data.emitter.address, colW - 2));
  if (data.emitter.extra) eLines.push(...doc.splitTextToSize(data.emitter.extra, colW - 2));
  if (data.emitter.tel) eLines.push(`Tél : ${data.emitter.tel}`);
  eLines.forEach((line) => {
    doc.text(line, margin, emitterY);
    emitterY += 4.5;
  });

  // Client (lieu de livraison)
  const cName = doc.splitTextToSize(data.client.name || 'Client', colW - 8);
  const cLines: string[] = [];
  if (data.client.address) cLines.push(...doc.splitTextToSize(data.client.address, colW - 8));
  if (data.client.extra) cLines.push(...doc.splitTextToSize(data.client.extra, colW - 8));
  const boxH = Math.max(24, 15 + cName.length * 4.8 + cLines.length * 4.5);
  doc.setFillColor(softBg[0], softBg[1], softBg[2]);
  doc.setDrawColor(borderLine[0], borderLine[1], borderLine[2]);
  doc.setLineWidth(0.3);
  doc.roundedRect(rightColX, blockY, colW, boxH, 2.5, 2.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text('LIVRÉ À', rightColX + 4, blockY + 5.5);
  let cY = blockY + 11;
  doc.setFontSize(10);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  doc.text(cName, rightColX + 4, cY);
  cY += cName.length * 4.8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  cLines.forEach((line) => {
    doc.text(line, rightColX + 4, cY);
    cY += 4.5;
  });

  // Date de livraison à compléter
  const dateY = Math.max(emitterY, blockY + boxH) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  doc.text('Date de livraison :', margin, dateY);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(margin + 36, dateY + 0.8, margin + 86, dateY + 0.8);

  // Articles : désignation + quantité, jamais de prix
  const lines = data.items.filter((i) => (i.description || '').trim() || clampNumber(i.qty) > 0);
  const body = lines.map((item, idx) => [
    String(idx + 1),
    item.note?.trim() ? `${item.description || '—'}\n${item.note.trim()}` : item.description || '—',
    cleanSpaces(String(clampNumber(item.qty))),
  ]);
  const tableStartY = dateY + 7;
  autoTable(doc, {
    head: [['N°', 'Désignation', 'Quantité livrée']],
    body,
    startY: tableStartY,
    margin: { left: margin, right: margin },
    theme: 'plain',
    styles: {
      fontSize: 9,
      cellPadding: { top: 3.5, bottom: 3.5, left: 2, right: 2 },
      font: 'helvetica',
      textColor: darkInk,
      overflow: 'linebreak',
      lineColor: borderLine,
      lineWidth: { bottom: 0.25 },
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: darkInk,
      fontStyle: 'bold',
      lineColor: primaryColor,
      lineWidth: { bottom: 0.7 },
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
    },
  });

  let y = (doc.lastAutoTable?.finalY ?? tableStartY) + 8;
  y = ensurePdfRoom(doc, y + 70);
  y -= 70;

  const totalQty = lines.reduce((acc, i) => acc + clampNumber(i.qty), 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(darkInk[0], darkInk[1], darkInk[2]);
  doc.text(`${lines.length} article${lines.length > 1 ? 's' : ''} — quantité totale : ${cleanSpaces(String(totalQty))}`, margin, y);

  // Observations
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
  doc.text('Observations', margin, y + 8);
  doc.setDrawColor(borderLine[0], borderLine[1], borderLine[2]);
  doc.setLineWidth(0.25);
  doc.line(margin, y + 14, pageW - margin, y + 14);
  doc.line(margin, y + 20, pageW - margin, y + 20);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.text('Marchandises reçues conformes à la commande et en bon état, sauf réserves notées ci-dessus.', margin, y + 27);

  // Signatures
  const sigW = (usableW - 10) / 2;
  const sigY = y + 31;
  [
    ['Le livreur (nom, signature)', data.emitter.name],
    ['Le client — réception (nom, date, signature)', data.client.name],
  ].forEach(([label, name], i) => {
    const x = margin + i * (sigW + 10);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, sigY, sigW, 30, 2, 2, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(label, x + 3, sigY + 5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(mutedInk[0], mutedInk[1], mutedInk[2]);
    doc.text(doc.splitTextToSize(name || '', sigW - 6).slice(0, 1), x + 3, sigY + 26);
  });

  const fileName = `BORDEREAU_${blNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  if (params.output === 'blob') return { logoWarning, blob: doc.output('blob'), fileName };
  doc.save(fileName);
  return { logoWarning, fileName };
}
