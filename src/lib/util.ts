// Utilitários de data, dinheiro e texto. Datas sempre como 'YYYY-MM-DD' (sem fuso).

export type ISODate = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function today(): ISODate {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toISO(y: number, m: number, d: number): ISODate {
  // normaliza dia além do fim do mês (ex.: 31/02 → 28/02)
  const last = new Date(y, m, 0).getDate();
  return `${y}-${pad(m)}-${pad(Math.min(d, last))}`;
}

export function parts(iso: ISODate): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return [y, m, d];
}

export function addMonths(iso: ISODate, n: number, day?: number): ISODate {
  const [y, m, d] = parts(iso);
  const t = y * 12 + (m - 1) + n;
  return toISO(Math.floor(t / 12), (t % 12) + 1, day ?? d);
}

export function addDays(iso: ISODate, n: number): ISODate {
  const [y, m, d] = parts(iso);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function diffDays(a: ISODate, b: ISODate): number {
  const [y1, m1, d1] = parts(a), [y2, m2, d2] = parts(b);
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000);
}

export const ym = (iso: ISODate) => iso.slice(0, 7);
export const monthStart = (ymStr: string) => `${ymStr}-01`;
export function ymAdd(ymStr: string, n: number) { return addMonths(`${ymStr}-01`, n).slice(0, 7); }
export function ymRange(from: string, to: string): string[] {
  const out: string[] = []; let c = from;
  while (c <= to && out.length < 600) { out.push(c); c = ymAdd(c, 1); }
  return out;
}

const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthLabel = (ymStr: string, long = false) => {
  const [y, m] = ymStr.split('-').map(Number);
  return long ? `${MESL[m - 1]} ${y}` : `${MES[m - 1]}/${String(y).slice(2)}`;
};
export const fmtDate = (iso: ISODate) => { const [y, m, d] = parts(iso); return `${pad(d)}/${pad(m)}/${y}`; };
export const fmtDay = (iso: ISODate) => { const [, m, d] = parts(iso); return `${pad(d)}/${pad(m)}`; };

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const NUM = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 8 });
const PCT = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const brl = (v: number) => BRL.format(Number.isFinite(v) ? v : 0);
export const num = (v: number) => NUM.format(v);
export const pct = (v: number) => (Number.isFinite(v) ? PCT.format(v) : '—');
export const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** "1.234,56" | "-R$ 1.234,56" | "1234.56" → number */
export function parseMoney(s: unknown): number {
  if (typeof s === 'number') return s;
  if (s == null) return NaN;
  let t = String(s).trim().replace(/R\$\s?/g, '').replace(/\s/g, '');
  const neg = /^-|-$|^\(.*\)$/.test(t);
  t = t.replace(/[-()]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const v = Number(t);
  return neg ? -v : v;
}

/** maiúsculas, sem acentos, espaços simples */
export function norm(s: string): string {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

const PREFIX = /^(IFD|MP|PG|DL|EC|HTM|IG|ZP|ASA|PAG|PAGSEGURO|SHOPEE|AMAZON(MKTPLC)?|AMAZONMKTPLC|MERCADOPAGO|PIX|DEBITO VISA ELECTRON BRASIL)\s*\*?\s*/;
/** chave estável de estabelecimento: 2 primeiras palavras significativas */
export function merchantKey(s: string): string {
  let t = norm(s).replace(/\*/g, ' * ');
  for (let i = 0; i < 3; i++) t = t.replace(PREFIX, '').trim();
  const words = t.replace(/[^A-Z ]/g, ' ').split(' ').filter(w => w.length >= 3 && !['LTDA', 'COM', 'BRA', 'LOJA', 'COMERCIO', 'DOS', 'DAS', 'DE'].includes(w));
  return words.slice(0, 2).join(' ');
}

/** hash FNV-1a 64 bits em hex (para chaves de importação) */
export function hash(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x9e3779b9;
  const bytes = new TextEncoder().encode(s);
  for (const b of bytes) {
    h1 ^= b; h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= b; h2 = Math.imul(h2, 0x01000193 ^ 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/** gera chaves únicas: mesma linha repetida recebe #2, #3… */
export function keyer(prefix: string) {
  const seen = new Map<string, number>();
  return (raw: string) => {
    const n = (seen.get(raw) ?? 0) + 1; seen.set(raw, n);
    return `${prefix}:${hash(raw)}${n > 1 ? '#' + n : ''}`;
  };
}

export function uid(): string {
  return crypto.randomUUID();
}

export function groupBy<T, K extends string | number>(arr: T[], f: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of arr) { const k = f(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
}

export const sum = (arr: number[]) => round2(arr.reduce((a, b) => a + b, 0));
