// Importa o export de lançamentos do "Meu Planner Financeiro" (lancamentos_*.xlsx)
// Colunas: Data do evento | Data de efetivação | Categoria | Subcategoria |
//          Inst. Financeira - Partição | Cartão de crédito | Descrição | Valor | Status
import { keyer, round2, parseMoney, type ISODate } from '../util';
import type { ImportedTx } from './types';

const RE_PARC = /;\s*(?:Gasto|Receita) Parcelad[oa] - Parcela (\d+)\/(\d+)\s*$/i;
const RE_REC = /;\s*(?:Gasto|Receita) Recorrente - Mês \w+\/\d{4}\s*$/i;

export function cellDate(v: unknown): ISODate | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) {
    // SheetJS entrega Date em UTC-meia-noite ou local: usa componentes UTC arredondando
    const t = new Date(v.getTime() + 12 * 3600e3);
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'number') { // serial Excel
    const t = new Date(Math.round((v - 25569) * 86400e3));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return null;
}

export function splitDescription(raw: string) {
  let d = (raw || '').trim();
  let inst_n: number | undefined, inst_of: number | undefined, recurring = false;
  const p = d.match(RE_PARC);
  if (p) { inst_n = +p[1]; inst_of = +p[2]; d = d.replace(RE_PARC, ''); }
  if (RE_REC.test(d)) { recurring = true; d = d.replace(RE_REC, ''); }
  d = d.replace(/^;\s*/, '').trim();
  return { description: d, inst_n, inst_of, recurring };
}

export function isMeuPlannerHeader(row: unknown[]): boolean {
  const h = row.map(x => String(x ?? '').trim().toLowerCase());
  return h[0] === 'data do evento' && h.includes('descrição') && h.includes('valor');
}

export function parseMeuPlanner(rows: unknown[][]): ImportedTx[] {
  const start = rows.findIndex(isMeuPlannerHeader);
  if (start < 0) throw new Error('Arquivo não parece um export do Meu Planner (cabeçalho "Data do evento" não encontrado).');
  const key = keyer('mp');
  const out: ImportedTx[] = [];
  for (const r of rows.slice(start + 1)) {
    const [ev, ef, cat, sub, acc, card, desc, val, st] = r as unknown[];
    const amount = round2(parseMoney(val));
    const date = cellDate(ev) ?? cellDate(ef);
    if (!date || !Number.isFinite(amount)) continue;
    const eff = cellDate(ef) ?? date;
    const cats = String(cat ?? '').trim();
    const d = splitDescription(String(desc ?? ''));
    const kind: 'D' | 'R' | 'T' = /^transf/i.test(cats) ? 'T' : amount >= 0 ? 'R' : 'D';
    const cardName = String(card ?? '').replace(/\s+/g, ' ').trim();
    out.push({
      date, eff_date: eff, amount, kind,
      description: d.description || cats || '(sem descrição)',
      category: cats || undefined,
      subcategory: String(sub ?? '').trim() || undefined,
      account: String(acc ?? '').trim() || undefined,
      card: cardName || undefined,
      status: /pendente/i.test(String(st ?? '')) ? 'P' : 'C',
      inst_n: d.inst_n, inst_of: d.inst_of, recurring: d.recurring,
      import_key: key([date, eff, cats, sub ?? '', cardName, String(desc ?? '').trim(), amount.toFixed(2)].join('|')),
    });
  }
  return out;
}

/** Planilha "modelo de importação": Data | Descricao | Valor */
export function parseModelo(rows: unknown[][]): ImportedTx[] {
  const start = rows.findIndex(r => String(r[0] ?? '').trim().toLowerCase() === 'data' && /descri/i.test(String(r[1] ?? '')));
  const key = keyer('md');
  const out: ImportedTx[] = [];
  for (const r of rows.slice(start + 1)) {
    const date = cellDate(r[0]); const amount = round2(parseMoney(r[2]));
    if (!date || !Number.isFinite(amount)) continue;
    const desc = String(r[1] ?? '').trim();
    out.push({ date, amount, description: desc, bank_text: desc, kind: amount >= 0 ? 'R' : 'D', import_key: key(`${date}|${desc}|${amount.toFixed(2)}`) });
  }
  return out;
}
