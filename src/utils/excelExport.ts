import ExcelJS from 'exceljs';
import type { InvoiceDocument } from '../types';
import { clampNumber, computeInvoiceTotals } from './shared';

export function exportInvoiceExcel(data: InvoiceDocument): void {
  void buildAndDownload(data);
}

async function buildAndDownload(data: InvoiceDocument): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Document');
  const curr = (data.currency || 'CFA').trim() || 'CFA';
  const totals = computeInvoiceTotals(data);
  const title =
    data.mode === 'facture'
      ? 'FACTURE'
      : data.mode === 'commande'
      ? 'BON DE COMMANDE'
      : 'PRO FORMA';

  const rows: Array<Array<string | number>> = [
    [title],
    [],
    ['Numéro', data.docNumber, '', 'Date', data.docDate],
    ...(data.dueDate
      ? [[data.mode === 'proforma' ? 'Valable jusqu’au' : 'Échéance', data.dueDate]]
      : []),
    [],
    ['ÉMETTEUR'],
    [data.emitter.name || 'Votre entreprise'],
    [data.emitter.address || ''],
    [data.emitter.extra || ''],
    [data.emitter.tel || ''],
    [],
    [data.mode === 'commande' ? 'DESTINATAIRE / FOURNISSEUR' : 'CLIENT'],
    [data.client.name || ''],
    [data.client.address || ''],
    [data.client.extra || ''],
    ...(data.client.ifu ? [['IFU', data.client.ifu]] : []),
    [],
  ];
  rows.forEach((r) => ws.addRow(r));

  const headRow = ws.addRow([
    'Description',
    'Note',
    'Quantité',
    `Prix unitaire HT (${curr})`,
    `Total HT (${curr})`,
  ]);
  headRow.font = { bold: true };

  let subtotal = 0;
  for (const item of data.items) {
    const qty = clampNumber(item.qty);
    const price = clampNumber(item.price);
    const lineTot = qty * price;
    subtotal += lineTot;
    ws.addRow([item.description, item.note, qty, price, lineTot]);
  }

  ws.addRow([]);
  ws.addRow(['Sous-total HT', '', '', '', subtotal]);
  if (totals.rate > 0) ws.addRow([totals.taxLabel, '', '', '', totals.signedTax]);
  const totalRow = ws.addRow([totals.totalLabel, '', '', '', totals.total]);
  totalRow.font = { bold: true };
  ws.addRow([]);
  ws.addRow(['Signature : _________________________________']);

  ws.getRow(1).font = { bold: true, size: 14 };
  [32, 24, 12, 20, 20].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  [3, 4, 5].forEach((c) => {
    ws.getColumn(c).numFmt = '#,##0.00';
  });

  const safeNum = (data.docNumber || 'document').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTitle = title.replace(/\s+/g, '_');
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle}_${safeNum}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
