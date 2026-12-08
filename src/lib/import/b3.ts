// Importa "Movimentação" e "Negociação" da Área do Investidor B3 (xlsx).
import { keyer, parseMoney, round2 } from '../util';
import { cellDate } from './meuPlanner';
import type { ImportedOp } from './types';

const ETFS = new Set(['BOVA11', 'IVVB11', 'SMAL11', 'HASH11', 'NASD11', 'WRLD11', 'SPXI11', 'BOVV11', 'DIVO11', 'XINA11', 'GOLD11', 'ECOO11', 'ACWI11', 'EURP11', 'QBTC11', 'ETHE11', 'BITH11', 'B5P211', 'IMAB11', 'IRFM11', 'FIXA11', 'NTNS11', 'LFTS11', 'TECK11', 'SPXB11', 'BBSD11', 'PIBB11', 'BRAX11', 'MATB11', 'SMAC11', 'USDB11', 'GOVE11', 'ISUS11', 'XFIX11']);

export type AssetClass = 'acao' | 'fii' | 'etf' | 'bdr' | 'stock' | 'reit' | 'etf_ext' | 'tesouro' | 'cdb' | 'lci_lca' | 'debenture' | 'fundo' | 'previdencia' | 'cripto' | 'caixa' | 'outro';
export type Bucket = 'A' | 'R' | 'C' | 'I';

export const CLASS_LABEL: Record<AssetClass, string> = {
  acao: 'Ações', fii: 'FIIs', etf: 'ETFs Brasil', bdr: 'BDRs', stock: 'Stocks', reit: 'REITs', etf_ext: 'ETFs exterior',
  tesouro: 'Tesouro Direto', cdb: 'CDB', lci_lca: 'LCI/LCA', debenture: 'Debêntures/CRI/CRA', fundo: 'Fundos',
  previdencia: 'Previdência', cripto: 'Cripto', caixa: 'Caixa / Reserva', outro: 'Outros',
};
export const CLASS_BUCKET: Record<AssetClass, Bucket> = {
  acao: 'A', etf: 'A', fii: 'R', reit: 'I', bdr: 'I', stock: 'I', etf_ext: 'I', cripto: 'I',
  tesouro: 'C', cdb: 'C', lci_lca: 'C', debenture: 'C', fundo: 'C', previdencia: 'C', caixa: 'C', outro: 'C',
};
export const BUCKET_LABEL: Record<Bucket, string> = { A: 'Ações BR', R: 'Real estate', C: 'Caixa / RF', I: 'Internacional' };

export function guessClass(ticker: string, name = ''): AssetClass {
  const t = ticker.toUpperCase(), n = name.toUpperCase();
  if (/TESOURO|NTN|LFT|LTN/.test(t + ' ' + n)) return 'tesouro';
  if (/^CDB|\bCDB\b/.test(t + ' ' + n)) return 'cdb';
  if (/\bLC[IA]\b/.test(t + ' ' + n)) return 'lci_lca';
  if (/\b(CRI|CRA|DEB)\b|DEBENTURE/.test(t + ' ' + n)) return 'debenture';
  if (ETFS.has(t)) return 'etf';
  if (/^[A-Z]{4}3[2-5]$/.test(t)) return 'bdr';
  if (/^[A-Z]{4}11B?$/.test(t)) return /FII|IMOB|FUNDO DE INVESTIMENTO IMOBILI|REAL ESTATE/.test(n) || !n ? 'fii' : 'acao';
  if (/^[A-Z]{4}\d{1,2}F?$/.test(t)) return 'acao';
  if (/^(BTC|ETH|SOL|USDT|USDC|ADA|XRP)$/.test(t)) return 'cripto';
  if (/^[A-Z]{1,5}$/.test(t)) return 'stock';
  return 'outro';
}

function tickerFromProduct(p: string): { ticker: string; name: string } {
  const s = String(p ?? '').trim();
  const m = s.match(/^([A-Z0-9]{4,7}F?)\s*-\s*(.+)$/);
  if (m) return { ticker: m[1].replace(/F$/, ''), name: m[2].trim() };
  return { ticker: s.slice(0, 60), name: s };
}

/** Movimentação B3: Entrada/Saída | Data | Movimentação | Produto | Instituição | Quantidade | Preço unitário | Valor da Operação */
export function parseB3Movimentacao(rows: unknown[][]): ImportedOp[] {
  const hi = rows.findIndex(r => r.some(c => /movimenta/i.test(String(c ?? ''))) && r.some(c => /produto/i.test(String(c ?? ''))));
  if (hi < 0) throw new Error('Cabeçalho da Movimentação B3 não encontrado.');
  const H = rows[hi].map(c => String(c ?? '').toLowerCase());
  const col = (re: RegExp) => H.findIndex(h => re.test(h));
  const cES = col(/entrada|sa[ií]da/), cD = col(/^data/), cM = col(/movimenta/), cP = col(/produto/), cI = col(/institui/),
    cQ = col(/quantidade/), cPU = col(/pre[cç]o/), cV = col(/valor/);
  const key = keyer('b3m');
  const out: ImportedOp[] = [];
  for (const r of rows.slice(hi + 1)) {
    const date = cellDate(r[cD]); if (!date) continue;
    const mov = String(r[cM] ?? '').trim(); const io = String(r[cES] ?? '').toLowerCase();
    const { ticker, name } = tickerFromProduct(String(r[cP] ?? ''));
    const qty = Math.abs(parseMoney(r[cQ]) || 0), price = Math.abs(parseMoney(r[cPU]) || 0);
    const amount = Math.abs(parseMoney(r[cV]) || 0);
    const broker = String(r[cI] ?? '').trim();
    let kind: ImportedOp['kind'] | null = null, subkind: string | undefined;
    if (/liquida[cç][aã]o|compra|venda/i.test(mov)) kind = /cr[eé]dito|entrada/.test(io) ? 'C' : 'V';
    else if (/dividendo/i.test(mov)) { kind = 'P'; subkind = 'Dividendo'; }
    else if (/juros sobre capital/i.test(mov)) { kind = 'P'; subkind = 'JCP'; }
    else if (/rendimento/i.test(mov)) { kind = 'P'; subkind = 'Rendimento'; }
    else if (/bonifica/i.test(mov)) kind = 'B';
    else if (/desdobro|grupamento/i.test(mov)) kind = 'B';
    else if (/resgate|vencimento/i.test(mov)) kind = 'V';
    if (!kind) continue; // ignora transferências de custódia, atualizações, cessões etc.
    if (kind === 'P' && !/cr[eé]dito|entrada/.test(io)) continue;
    out.push({ ticker, name, date, kind, subkind, qty: kind === 'P' ? 0 : qty, price: kind === 'B' ? 0 : price,
      amount: round2(amount || qty * price), broker, import_key: key([date, mov, ticker, broker, qty, price, amount].join('|')) });
  }
  return out;
}

/** Negociação B3: Data do Negócio | Tipo de Movimentação (Compra/Venda) | Mercado | Prazo | Instituição | Código de Negociação | Quantidade | Preço | Valor */
export function parseB3Negociacao(rows: unknown[][]): ImportedOp[] {
  const hi = rows.findIndex(r => r.some(c => /c[oó]digo de negocia/i.test(String(c ?? ''))));
  if (hi < 0) throw new Error('Cabeçalho da Negociação B3 não encontrado.');
  const H = rows[hi].map(c => String(c ?? '').toLowerCase());
  const col = (re: RegExp) => H.findIndex(h => re.test(h));
  const cD = col(/data/), cT = col(/tipo/), cI = col(/institui/), cC = col(/c[oó]digo/), cQ = col(/quantidade/), cP = col(/pre[cç]o/), cV = col(/valor/);
  const key = keyer('b3n');
  const out: ImportedOp[] = [];
  for (const r of rows.slice(hi + 1)) {
    const date = cellDate(r[cD]); if (!date) continue;
    const ticker = String(r[cC] ?? '').trim().toUpperCase().replace(/F$/, '');
    if (!ticker) continue;
    const qty = Math.abs(parseMoney(r[cQ])), price = Math.abs(parseMoney(r[cP]));
    const kind = /venda/i.test(String(r[cT])) ? 'V' : 'C';
    const broker = String(r[cI] ?? '').trim();
    out.push({ ticker, date, kind, qty, price, amount: round2(Math.abs(parseMoney(r[cV])) || qty * price), broker,
      import_key: key([date, kind, ticker, broker, qty, price].join('|')) });
  }
  return out;
}
