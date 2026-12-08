// Leitura de arquivos no navegador: planilhas (SheetJS) e PDFs (pdf.js).
import { pdfPages, type PdfPage } from './import/pdfText';

export async function readSheetRows(file: File): Promise<unknown[][]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) as unknown[][];
}

export async function readPdf(file: File): Promise<PdfPage[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfPages(await file.arrayBuffer(), pdfjs.getDocument as any);
}

export type FileKind = 'meuplanner' | 'modelo' | 'b3mov' | 'b3neg' | 'ofx' | 'csv' | 'fatura' | 'extrato' | 'pdf' | 'desconhecido';

export function sniffRows(rows: unknown[][]): FileKind {
  const head = rows.slice(0, 15).map(r => r.map(c => String(c ?? '').toLowerCase()).join('|')).join('\n');
  if (head.includes('data do evento') && head.includes('data de efetiva')) return 'meuplanner';
  if (/movimenta[cç][aã]o/.test(head) && head.includes('produto')) return 'b3mov';
  if (/c[oó]digo de negocia/.test(head)) return 'b3neg';
  if (/^data\|descri/m.test(head)) return 'modelo';
  return 'desconhecido';
}

export function sniffPdf(pages: PdfPage[]): FileKind {
  const t = pages.map(p => p.all.join(' ')).join(' ');
  if (/Detalhamento da Fatura|XXXX XXXX/.test(t)) return 'fatura';
  if (/EXTRATO DE CONTA|DETALHE DOS MOVIMENTOS/i.test(t)) return 'extrato';
  return 'pdf';
}
