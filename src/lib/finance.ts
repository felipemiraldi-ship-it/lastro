// Regras de negócio das finanças domésticas: saldos, faturas, orçamento, projeção, regras e conciliação.
import type { Account, Card, Category, Tx } from './types';
import { addMonths, diffDays, merchantKey, norm, parts, round2, sum, toISO, ym, ymAdd, ymRange, type ISODate } from './util';

/** Vencimento da fatura em que cai uma compra no cartão. Compra no dia do fechamento ou depois vai para a próxima. */
export function cardDueDate(card: Pick<Card, 'closing_day' | 'due_day'>, purchase: ISODate): ISODate {
  const [y, m, d] = parts(purchase);
  let closeY = y, closeM = m;
  if (d >= card.closing_day) { closeM++; if (closeM > 12) { closeM = 1; closeY++; } }
  // vencimento no mesmo mês do fechamento se o dia de vencimento é depois do fechamento; senão no mês seguinte
  let dueY = closeY, dueM = closeM;
  if (card.due_day <= card.closing_day) { dueM++; if (dueM > 12) { dueM = 1; dueY++; } }
  return toISO(dueY, dueM, card.due_day);
}

/** Datas de vencimento das N parcelas a partir da primeira */
export function installmentDates(firstDue: ISODate, n: number, dueDay?: number): ISODate[] {
  return Array.from({ length: n }, (_, i) => addMonths(firstDue, i, dueDay));
}

/** Divide um total em N parcelas com centavos na primeira (como fazem os bancos) */
export function splitInstallments(total: number, n: number): number[] {
  const base = Math.trunc((total / n) * 100) / 100;
  const first = round2(total - base * (n - 1));
  return [first, ...Array(n - 1).fill(base)];
}

export function accountBalance(acc: Account, txs: Tx[], asOf: ISODate): number {
  return round2(acc.initial_balance + sum(txs.filter(t => t.account_id === acc.id && t.status === 'C' && t.eff_date <= asOf && (!acc.initial_date || t.eff_date >= acc.initial_date)).map(t => t.amount)));
}

/** Saldo previsto: inclui pendentes até a data */
export function accountForecast(acc: Account, txs: Tx[], asOf: ISODate): number {
  return round2(acc.initial_balance + sum(txs.filter(t => t.account_id === acc.id && t.eff_date <= asOf && (!acc.initial_date || t.eff_date >= acc.initial_date)).map(t => t.amount)));
}

export interface MonthSummary { income: number; expense: number; net: number; pendingIn: number; pendingOut: number }
/** Resumo do mês pela data de efetivação (regime de caixa), ignorando transferências */
export function monthSummary(txs: Tx[], month: string): MonthSummary {
  const m = txs.filter(t => ym(t.eff_date) === month && t.kind !== 'T');
  const income = sum(m.filter(t => t.amount > 0).map(t => t.amount));
  const expense = sum(m.filter(t => t.amount < 0).map(t => t.amount));
  return {
    income, expense, net: round2(income + expense),
    pendingIn: sum(m.filter(t => t.amount > 0 && t.status === 'P').map(t => t.amount)),
    pendingOut: sum(m.filter(t => t.amount < 0 && t.status === 'P').map(t => t.amount)),
  };
}

export function rootOf(catId: string | null, cats: Map<string, Category>): Category | undefined {
  let c = catId ? cats.get(catId) : undefined;
  while (c?.parent_id) c = cats.get(c.parent_id);
  return c;
}

/** Gasto por categoria raiz no mês (valores positivos) */
export function spendByRoot(txs: Tx[], month: string, cats: Map<string, Category>): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of txs) {
    if (ym(t.eff_date) !== month || t.kind === 'T') continue;
    const r = rootOf(t.category_id, cats);
    if (!r || r.kind !== 'D') continue;
    out.set(r.id, round2((out.get(r.id) ?? 0) - t.amount));
  }
  return out;
}

export interface CatStats { min: number; avg: number; max: number; months: number }
/** Mínimo, média e máximo mensal de uma categoria raiz nos 12 meses anteriores (meses com gasto) */
export function categoryHistory(rootId: string, txs: Tx[], month: string, cats: Map<string, Category>): CatStats {
  const months = ymRange(ymAdd(month, -12), ymAdd(month, -1));
  const vals = months.map(mm => spendByRoot(txs, mm, cats).get(rootId) ?? 0).filter(v => v > 0);
  if (!vals.length) return { min: 0, avg: 0, max: 0, months: 0 };
  return { min: Math.min(...vals), max: Math.max(...vals), avg: round2(sum(vals) / vals.length), months: vals.length };
}

/** Faturas de um cartão agrupadas pelo mês de vencimento */
export function invoices(card: Card, txs: Tx[]) {
  const by = new Map<string, Tx[]>();
  for (const t of txs) if (t.card_id === card.id) { const k = ym(t.eff_date); (by.get(k) ?? by.set(k, []).get(k)!).push(t); }
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, items]) => ({
    month, items: items.sort((a, b) => b.date.localeCompare(a.date)),
    total: sum(items.map(t => t.amount)),
    paid: items.every(t => t.status === 'C'),
    due: items[0]?.eff_date,
  }));
}

/* ───────────── Projeção ───────────── */
export interface Projected { month: string; description: string; amount: number; category_id: string | null; account_id: string | null; card_id: string | null; source: 'parcela' | 'recorrente' | 'lançado'; inst?: string }

/** Parcelas restantes e recorrências inferidas do histórico, além do que já está lançado como pendente/futuro */
export function projectFuture(txs: Tx[], from: string, months = 12): Projected[] {
  const to = ymAdd(from, months - 1);
  const out: Projected[] = [];
  const launched = new Set<string>();
  for (const t of txs) {
    const m = ym(t.eff_date);
    if (m >= from && m <= to) {
      out.push({ month: m, description: t.description, amount: t.amount, category_id: t.category_id, account_id: t.account_id, card_id: t.card_id, source: 'lançado', inst: t.inst_n ? `${t.inst_n}/${t.inst_of}` : undefined });
      launched.add(seriesKey(t) + '|' + m);
    }
  }
  // agrupa séries: parcelas pela compra; recorrentes pela descrição
  const series = new Map<string, Tx[]>();
  for (const t of txs) {
    if (!(t.inst_of && t.inst_n) && !t.recurring) continue;
    const k = seriesKey(t);
    (series.get(k) ?? series.set(k, []).get(k)!).push(t);
  }
  const fromDate = `${from}-01`;
  for (const [k, list] of series) {
    list.sort((a, b) => a.eff_date.localeCompare(b.eff_date));
    const last = list[list.length - 1];
    if (last.inst_of && last.inst_n) {
      for (let n = last.inst_n + 1; n <= last.inst_of; n++) {
        const m = ym(addMonths(last.eff_date, n - last.inst_n));
        if (m < from || m > to || launched.has(k + '|' + m)) continue;
        out.push({ month: m, description: last.description, amount: last.amount, category_id: last.category_id, account_id: last.account_id, card_id: last.card_id, source: 'parcela', inst: `${n}/${last.inst_of}` });
      }
    } else if (last.recurring) {
      const step = recurrenceStep(list);
      // recorrência ativa: apareceu dentro do próprio intervalo (mensal: 2 meses; anual: 13 meses)
      if (diffDays(fromDate, last.eff_date) > (step === 1 ? 62 : step * 31 + 31)) continue;
      const amount = last.amount;
      for (let i = step; i <= months + step + 1; i += step) {
        const m = ym(addMonths(last.eff_date, i));
        if (m < from || m > to || launched.has(k + '|' + m)) continue;
        out.push({ month: m, description: last.description, amount, category_id: last.category_id, account_id: last.account_id, card_id: last.card_id, source: 'recorrente' });
      }
    }
  }
  return out;
}

const ANNUAL = /(13|d[eé]cimo)\s*(º|o|sal)|f[eé]rias|\bplr\b|participa[cç][aã]o nos lucros|ipva|anuidade|seguro anual|matr[ií]cula/i;
/** intervalo em meses de uma série recorrente: anual por palavra-chave ou pelo espaçamento do histórico */
export function recurrenceStep(list: Tx[]): number {
  if (list.some(t => ANNUAL.test(t.description))) return 12;
  if (list.length < 2) return 1;
  const gaps: number[] = [];
  for (let i = 1; i < list.length; i++) gaps.push(Math.max(1, Math.round(diffDays(list[i].eff_date, list[i - 1].eff_date) / 30.4)));
  gaps.sort((a, b) => a - b);
  const g = gaps[Math.floor(gaps.length / 2)];
  return [1, 2, 3, 6, 12].reduce((best, x) => Math.abs(x - g) < Math.abs(best - g) ? x : best, 1);
}

function seriesKey(t: Tx): string {
  if (t.series_id) return 's:' + t.series_id;
  if (t.inst_of) return `p:${norm(t.description)}|${t.card_id ?? ''}|${t.date}|${t.inst_of}|${Math.round(t.amount)}`;
  return `r:${norm(t.description)}|${t.category_id ?? ''}|${t.card_id ?? ''}`;
}

const NOT_INCOME = /resgate|estorno|reembolso|transf/i;
/** Gasto variável médio (não parcelado e não recorrente) dos últimos N meses fechados */
export function variableAverage(txs: Tx[], month: string, n = 6) {
  const months = ymRange(ymAdd(month, -n), ymAdd(month, -1));
  const per = months.map(mm => {
    const m = txs.filter(t => ym(t.eff_date) === mm && t.kind !== 'T' && !t.recurring && !t.inst_of && !NOT_INCOME.test(t.description + ' ' + (t.note ?? '')));
    return { out: sum(m.filter(t => t.amount < 0).map(t => t.amount)), in: sum(m.filter(t => t.amount > 0).map(t => t.amount)) };
  });
  return { out: round2(sum(per.map(p => p.out)) / (per.length || 1)), in: round2(sum(per.map(p => p.in)) / (per.length || 1)) };
}

/* ───────────── Regras de categorização aprendidas ───────────── */
export interface Suggestion { category_id: string | null; description: string; hits: number }
export function learnRules(txs: Tx[]): Map<string, Suggestion> {
  const counts = new Map<string, Map<string, { n: number; desc: string }>>();
  for (const t of txs) {
    if (!t.category_id) continue;
    for (const src of [t.bank_text, t.description]) {
      const k = merchantKey(src ?? ''); if (!k) continue;
      const m = counts.get(k) ?? counts.set(k, new Map()).get(k)!;
      const c = m.get(t.category_id) ?? { n: 0, desc: t.description };
      c.n++; c.desc = t.description; m.set(t.category_id, c);
    }
  }
  const out = new Map<string, Suggestion>();
  for (const [k, m] of counts) {
    const best = [...m.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    out.set(k, { category_id: best[0], description: best[1].desc, hits: best[1].n });
  }
  return out;
}

export function suggest(rules: Map<string, Suggestion>, text: string, manual: { pattern: string; category_id: string | null; rename_to: string | null }[] = []): Suggestion | null {
  const n = norm(text);
  const hit = manual.find(r => n.includes(norm(r.pattern)));
  if (hit) return { category_id: hit.category_id, description: hit.rename_to || text, hits: 99 };
  return rules.get(merchantKey(text)) ?? null;
}

/* ───────────── Conciliação ───────────── */
const STOP = new Set(['LTDA', 'COMERCIO', 'BRASIL', 'LOJA', 'PARA', 'COM', 'DOS', 'DAS', 'AMAZON', 'MKTPLC', 'AMAZONMKTPLC', 'PIX', 'ENVIADO', 'DEBITO', 'VISA', 'ELECTRON', 'GASTO', 'MES']);
function tokens(s: string): string[] {
  return norm(s).replace(/^(IFD|MP|PG|DL|EC|HTM|IG|ZP|ASA)\s*\*/, '').replace(/[^A-Z ]/g, ' ').split(' ').filter(w => w.length >= 3 && !STOP.has(w));
}
/** estabelecimentos parecidos: compartilham uma palavra significativa (ou uma contém a outra) */
export function merchantMatch(a: string, b: string): boolean {
  const A = tokens(a), B = tokens(b);
  return A.some(x => B.some(y => x === y || (x.length >= 5 && y.includes(x)) || (y.length >= 5 && x.includes(y))));
}

export interface DocLine { date: ISODate; amount: number; description: string; import_key?: string; inst_n?: number; inst_of?: number; holder?: string }
export interface Reconciled {
  matched: { doc: DocLine; tx: Tx }[];
  adjusted: { doc: DocLine; tx: Tx; diff: number }[];   // mesma compra, valor diferente
  missing: DocLine[];                                     // no documento, não no app
  extra: Tx[];                                            // no app (no escopo), não no documento
  docTotal: number; appTotal: number;
}

/**
 * Concilia linhas de um documento (fatura/extrato) com lançamentos do app.
 * 1) valor exato e data próxima  2) mesmo estabelecimento/parcela com diferença pequena de valor.
 */
export function reconcile(doc: DocLine[], scope: Tx[], opts: { dayTol?: number; diffTol?: number } = {}): Reconciled {
  const dayTol = opts.dayTol ?? 6, diffTol = opts.diffTol ?? 0.06;
  const pool = new Set(scope);
  const res: Reconciled = { matched: [], adjusted: [], missing: [], extra: [], docTotal: sum(doc.map(d => d.amount)), appTotal: sum(scope.map(t => t.amount)) };
  const pending: DocLine[] = [];
  // passo 1: valor exato
  for (const d of doc) {
    let best: Tx | null = null, bestScore = Infinity;
    for (const t of pool) {
      if (Math.abs(t.amount - d.amount) > 0.004) continue;
      const dd = Math.abs(diffDays(t.date, d.date));
      const instOk = !d.inst_n || !t.inst_n || (d.inst_n === t.inst_n);
      const score = dd + (instOk ? 0 : 50) + (merchantKey(t.bank_text || t.description) === merchantKey(d.description) ? -3 : 0);
      const near = dd <= dayTol || (d.inst_n && t.inst_n === d.inst_n) || (t.recurring && dd <= 40 && merchantMatch(t.bank_text || t.description, d.description));
      if (near && score < bestScore) { best = t; bestScore = score; }
    }
    if (best && bestScore < 40) { res.matched.push({ doc: d, tx: best }); pool.delete(best); } else pending.push(d);
  }
  // passo 2: mesma compra com valor ajustado (centavos de parcela, câmbio, reajuste)
  for (const d of pending) {
    let best: Tx | null = null, bestScore = Infinity;
    for (const t of pool) {
      if (Math.sign(t.amount) !== Math.sign(d.amount)) continue;
      const rel = Math.abs(t.amount - d.amount) / Math.max(Math.abs(d.amount), 1);
      const sameInst = !!(d.inst_n && t.inst_n === d.inst_n && t.inst_of === d.inst_of);
      const dd = Math.abs(diffDays(t.date, d.date));
      const sameMerchant = merchantMatch(t.bank_text || t.description, d.description) || merchantMatch(t.description, d.description);
      const ok = (sameInst && rel <= 0.1) || (rel <= diffTol && dd <= 3) || (sameMerchant && rel <= 0.5 && (dd <= dayTol || (t.recurring && dd <= 40)));
      if (!ok) continue;
      const score = rel * 100 + dd + (sameMerchant ? -5 : 0) + (sameInst ? -5 : 0);
      if (score < bestScore) { best = t; bestScore = score; }
    }
    if (best) {
      const diff = round2(d.amount - best.amount);
      if (Math.abs(diff) < 0.005) res.matched.push({ doc: d, tx: best }); else res.adjusted.push({ doc: d, tx: best, diff });
      pool.delete(best);
    }
    else res.missing.push(d);
  }
  res.extra = [...pool];
  return res;
}

/**
 * Grau de independência financeira: renda passiva mensal (proventos + aluguéis, média 12m)
 * dividida pela despesa média mensal dos últimos 12 meses.
 */
export function independence(txs: Tx[], cats: Map<string, Category>, proventos12m: number, month: string) {
  const months = ymRange(ymAdd(month, -12), ymAdd(month, -1));
  const inRange = txs.filter(t => t.kind !== 'T' && months.includes(ym(t.eff_date)));
  const expense = -sum(inRange.filter(t => t.amount < 0).map(t => t.amount)) / 12;
  const rent = sum(inRange.filter(t => t.amount > 0 && /aluguel|alugu/i.test(rootOf(t.category_id, cats)?.name ?? '')).map(t => t.amount)) / 12;
  const passive = round2(rent + proventos12m / 12);
  return { passive, rent: round2(rent), dividends: round2(proventos12m / 12), expense: round2(expense), ratio: expense > 0 ? passive / expense : 0 };
}
