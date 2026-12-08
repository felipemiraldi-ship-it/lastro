// Parsers de PDF do Santander: fatura de cartão (2 colunas) e extrato de conta corrente.
import { addMonths, keyer, parseMoney, round2, toISO, type ISODate } from '../util';
import type { PdfPage } from './pdfText';
import type { ImportedTx } from './types';

const RE_HOLDER = /^@?\s*([A-ZÀ-Ú][A-ZÀ-Ú .]+?)\s*-\s*\d{4}\s+X{4}\s+X{4}\s+(\d{4})$/;
const RE_ITEM = /^(?:\d\s+)?(\d{2})\/(\d{2})\s+(.+?)\s+(?:(\d{2})\/(\d{2})\s+)?(-?[\d.]+,\d{2})(?:\s+(-?[\d.]+,\d{2}))?$/;
const RE_IOF = /^IOF DESPESA NO EXTERIOR\s+(-?[\d.]+,\d{2})$/i;

export interface FaturaInfo { due: ISODate; total?: number }

/** ano da compra: a data não pode ser posterior ao vencimento menos as parcelas já pagas */
function purchaseDate(d: number, m: number, due: ISODate, inst_n?: number): ISODate {
  const [dy] = due.split('-').map(Number);
  const limit = inst_n && inst_n > 1 ? addMonths(due, -(inst_n - 1)) : due;
  let y = dy;
  let iso = toISO(y, m, d);
  while (iso > limit && y > dy - 5) { y--; iso = toISO(y, m, d); }
  return iso;
}

export function parseFaturaSantander(pages: PdfPage[], info: FaturaInfo): ImportedTx[] {
  const key = keyer('fs');
  const lines = pages.flatMap(p => [...p.left, ...p.right]);
  const out: ImportedTx[] = [];
  let holder = '', final = '', section = 'Despesas';
  let last: ImportedTx | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    const h = line.match(RE_HOLDER);
    if (h) { holder = h[1].trim(); final = h[2]; continue; }
    if (/^Pagamento e Demais Cr[ée]ditos/i.test(line)) { section = 'Créditos'; continue; }
    if (/^Parcelamentos$/i.test(line)) { section = 'Parcelamentos'; continue; }
    if (/^Despesas$/i.test(line)) { section = 'Despesas'; continue; }
    if (/^(Resumo da Fatura|Saldo total consolidado)/i.test(line)) { section = 'fim'; continue; }
    if (section === 'fim') continue;
    const iof = line.match(RE_IOF);
    if (iof && last) {
      const v = -parseMoney(iof[1]);
      out.push({ ...last, description: 'IOF DESPESA NO EXTERIOR', bank_text: 'IOF DESPESA NO EXTERIOR', amount: round2(v), inst_n: undefined, inst_of: undefined,
        import_key: key(`${final}|${last.date}|IOF|${v}`) });
      continue;
    }
    const m = line.match(RE_ITEM);
    if (!m) continue;
    const [, dd, mm, descRaw, pn, pof, val] = m;
    const desc = descRaw.trim();
    if (/^VALOR TOTAL|^COTA[CÇ][AÃ]O/i.test(desc)) continue;
    if (/PAGAMENTO DE FATURA/i.test(desc)) continue;            // pagamento da fatura anterior
    let amount = -parseMoney(val);                              // fatura: positivo = gasto
    if (amount === 0) continue;                                 // anuidade zerada etc.
    const inst_n = pn ? +pn : undefined, inst_of = pof ? +pof : undefined;
    const date = purchaseDate(+dd, +mm, info.due, inst_n);
    amount = round2(amount);
    const t: ImportedTx = {
      date, eff_date: info.due, amount, kind: amount >= 0 ? 'R' : 'D',
      description: desc, bank_text: desc, holder: holder ? `${holder} ${final}` : final,
      inst_n, inst_of, section, status: 'P',
      import_key: key(`${final}|${date}|${desc}|${inst_n ?? ''}/${inst_of ?? ''}|${amount}`),
    };
    out.push(t); last = t;
  }
  return out;
}

/** Fatura do mês e vencimento a partir do nome do arquivo "Fatura_112026_..." */
export function faturaMonthFromName(name: string): string | null {
  const m = name.match(/Fatura_(\d{2})(\d{4})/i);
  return m ? `${m[2]}-${m[1]}` : null;
}

const RE_EXT = /^(\d{2})\/(\d{2})\/(\d{4})\s*(.*?)\s*(-?R\$\s?[\d.]+,\d{2})\s+(-?R\$\s?[\d.]+,\d{2})$/;
const SKIP = /^(Hoje|Ontem|Segunda|Terça|Quarta|Quinta|Sexta|Sábado|Domingo|DETALHE DOS MOVIMENTOS|Data Descrição|\d+\/\d+$|EXTRATO DE CONTA|Agência|Período|Nome|Saldo inicial|R\$)/i;

export interface ExtratoInfo { start?: ISODate; end?: ISODate; opening?: number; closing?: number }

export function extratoInfo(pages: PdfPage[]): ExtratoInfo {
  const text = pages.map(p => p.all.join('\n')).join('\n');
  const info: ExtratoInfo = {};
  const per = text.match(/Per[íi]odo:\s*(\d{2})\/(\d{2})\/(\d{4})\s*a\s*(\d{2})\/(\d{2})\/(\d{4})/);
  if (per) { info.start = `${per[3]}-${per[2]}-${per[1]}`; info.end = `${per[6]}-${per[5]}-${per[4]}`; }
  const sal = text.match(/R\$\s?(-?[\d.]+,\d{2})\s+R\$\s?([\d.]+,\d{2})\s+R\$\s?([\d.]+,\d{2})\s+(-?R\$\s?[\d.]+,\d{2})/);
  if (sal) { info.opening = parseMoney(sal[1]); info.closing = parseMoney(sal[4]); }
  return info;
}

export function parseExtratoSantander(pages: PdfPage[]): ImportedTx[] {
  const key = keyer('es');
  const lines = pages.flatMap(p => p.all).map(l => l.trim()).filter(l => l && !/^\d+\/\d+$/.test(l));
  const out: ImportedTx[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(RE_EXT);
    if (!m) continue;
    const [, d, mo, y, inline, val, bal] = m;
    let type = inline.trim(), name = '';
    if (!type) {
      const prev = lines[i - 1] ?? '';
      type = SKIP.test(prev) || RE_EXT.test(prev) ? '' : prev;
      const next = lines[i + 1] ?? '';
      // o nome vem na linha seguinte, a menos que seja o tipo do próximo movimento
      const nextIsType = RE_EXT.test(lines[i + 2] ?? '') && !RE_EXT.test(next);
      if (next && !RE_EXT.test(next) && !SKIP.test(next) && !(nextIsType && isTypeLine(next))) name = next;
    }
    const date = `${y}-${mo}-${d}`;
    const amount = round2(parseMoney(val));
    const desc = [type, name].filter(Boolean).join(' - ');
    out.push({ date, eff_date: date, amount, kind: amount >= 0 ? 'R' : 'D', description: desc, bank_text: desc, status: 'C',
      import_key: key(`${date}|${desc}|${amount}|${parseMoney(bal)}`) });
  }
  return out;
}

const TYPES = /^(Pix (enviado|recebido)|Debito|Débito|Pagamento|Operacoes|Operações|Mensalidade|Iof|Ted|Doc|Liquido|Líquido|Remuneracao|Tarifa|Resgate|Aplicacao|Aplicação|Transferencia|Transferência|Compra|Saque|Deposito|Depósito|Estorno)/i;
function isTypeLine(s: string) { return TYPES.test(s); }
