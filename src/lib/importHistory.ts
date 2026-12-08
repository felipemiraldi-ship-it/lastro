// Grava um histórico importado (Meu Planner) criando contas, cartões e categorias que faltarem.
import type { ImportedOp, ImportedTx } from './import/types';
import type { Data, Table } from './store';
import type { Account, Asset, Card, Category, Tx } from './types';
import { CLASS_BUCKET, guessClass } from './import/b3';
import { norm, uid } from './util';

type Insert = <T extends Table>(t: T, rows: Partial<Data[T][number]>[]) => Promise<Data[T]>;

export async function importTransactions(rows: ImportedTx[], data: Data, insert: Insert, opts: { account_id?: string | null; card_id?: string | null; onProgress?: (msg: string) => void } = {}) {
  const say = opts.onProgress ?? (() => {});
  const existing = new Set(data.transactions.map(t => t.import_key).filter(Boolean));
  const fresh = rows.filter(r => !existing.has(r.import_key));
  if (!fresh.length) return { inserted: 0, skipped: rows.length };

  // contas
  const accByName = new Map<string, Account>(data.accounts.map(a => [norm(a.name), a]));
  const newAccs = [...new Set(fresh.map(r => r.account).filter((x): x is string => !!x && !accByName.has(norm(x))))];
  if (newAccs.length) { say(`Criando ${newAccs.length} conta(s)…`); for (const a of await insert('accounts', newAccs.map(name => ({ name, kind: 'corrente' })))) accByName.set(norm(a.name), a); }

  // cartões: dia de vencimento = dia mais comum da efetivação; fechamento ~7 dias antes
  const cardByName = new Map<string, Card>(data.cards.map(c => [norm(c.name), c]));
  const newCards = [...new Set(fresh.map(r => r.card).filter((x): x is string => !!x && !cardByName.has(norm(x))))];
  if (newCards.length) {
    say(`Criando ${newCards.length} cartão(ões)…`);
    const payload = newCards.map(name => {
      const days = fresh.filter(r => r.card === name && r.eff_date).map(r => +r.eff_date!.slice(8));
      const freq = new Map<number, number>(); days.forEach(d => freq.set(d, (freq.get(d) ?? 0) + 1));
      const due = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
      const accName = fresh.find(r => r.card === name && r.account)?.account;
      return { name, due_day: due, closing_day: ((due - 8 + 31) % 31) || 1, pay_account_id: accName ? accByName.get(norm(accName))?.id ?? null : null };
    });
    for (const c of await insert('cards', payload)) cardByName.set(norm(c.name), c);
  }

  // categorias e subcategorias
  const catKey = (parent: string | null, name: string) => `${parent ?? ''}|${norm(name)}`;
  const cats = new Map<string, Category>(data.categories.map(c => [catKey(c.parent_id, c.name), c]));
  const roots = new Map<string, { kind: 'D' | 'R' | 'T'; pos: number; neg: number }>();
  for (const r of fresh) if (r.category) {
    const e = roots.get(r.category) ?? { kind: r.kind ?? 'D', pos: 0, neg: 0 };
    if (r.amount >= 0) e.pos++; else e.neg++;
    if (r.kind === 'T') e.kind = 'T';
    roots.set(r.category, e);
  }
  const newRoots = [...roots.entries()].filter(([n]) => !cats.has(catKey(null, n)));
  if (newRoots.length) {
    say(`Criando ${newRoots.length} categoria(s)…`);
    for (const c of await insert('categories', newRoots.map(([name, e]) => ({ name, parent_id: null, kind: (e.kind === 'T' ? 'T' : e.pos > e.neg ? 'R' : 'D') as 'D' | 'R' | 'T' })))) cats.set(catKey(null, c.name), c);
  }
  const subs = new Map<string, { parent: Category; name: string }>();
  for (const r of fresh) if (r.category && r.subcategory) {
    const p = cats.get(catKey(null, r.category))!;
    if (!cats.has(catKey(p.id, r.subcategory))) subs.set(catKey(p.id, r.subcategory), { parent: p, name: r.subcategory });
  }
  if (subs.size) for (const c of await insert('categories', [...subs.values()].map(x => ({ name: x.name, parent_id: x.parent.id, kind: x.parent.kind })))) cats.set(catKey(c.parent_id, c.name), c);

  // séries de parcelas e recorrências
  const series = new Map<string, string>();
  const sid = (k: string) => series.get(k) ?? series.set(k, uid()).get(k)!;

  const txRows: Partial<Tx>[] = fresh.map(r => {
    const root = r.category ? cats.get(catKey(null, r.category)) : undefined;
    const sub = root && r.subcategory ? cats.get(catKey(root.id, r.subcategory)) : undefined;
    const card = r.card ? cardByName.get(norm(r.card)) : undefined;
    const acc = r.account ? accByName.get(norm(r.account)) : undefined;
    const sk = r.inst_of ? `p|${norm(r.description)}|${r.card ?? ''}|${r.date}|${r.inst_of}` : r.recurring ? `r|${norm(r.description)}|${r.category ?? ''}|${r.subcategory ?? ''}` : null;
    return {
      kind: r.kind ?? (r.amount >= 0 ? 'R' : 'D'), date: r.date, eff_date: r.eff_date ?? r.date, amount: r.amount,
      description: r.description, bank_text: r.bank_text ?? null,
      category_id: r.category_id ?? sub?.id ?? root?.id ?? null,
      account_id: opts.account_id !== undefined && opts.account_id !== null ? opts.account_id : acc?.id ?? card?.pay_account_id ?? null,
      card_id: opts.card_id !== undefined ? opts.card_id : card?.id ?? null,
      status: r.status ?? 'C', inst_n: r.inst_n ?? null, inst_of: r.inst_of ?? null, recurring: !!r.recurring,
      series_id: sk ? sid(sk) : null, import_key: r.import_key, note: r.holder ? `Cartão final ${r.holder}` : null,
    };
  });
  say(`Gravando ${txRows.length} lançamentos…`);
  await insert('transactions', txRows);
  return { inserted: txRows.length, skipped: rows.length - fresh.length };
}

export async function importOps(ops: ImportedOp[], data: Data, insert: Insert, owner?: string) {
  const existing = new Set(data.inv_ops.map(o => o.import_key).filter(Boolean));
  const fresh = ops.filter(o => !existing.has(o.import_key));
  const byTicker = new Map<string, Asset>(data.assets.filter(a => (a.owner ?? '') === (owner ?? '')).map(a => [a.ticker, a]));
  const need = [...new Map(fresh.filter(o => !byTicker.has(o.ticker)).map(o => [o.ticker, o])).values()];
  if (need.length) {
    const created = await insert('assets', need.map(o => {
      const cls = guessClass(o.ticker, o.name);
      return { ticker: o.ticker, name: o.name ?? null, class: cls, bucket: CLASS_BUCKET[cls], broker: o.broker ?? null, owner: owner || null, quote_source: ['tesouro', 'cdb', 'lci_lca', 'debenture', 'outro'].includes(cls) ? 'manual' as const : 'brapi' as const };
    }));
    for (const a of created) byTicker.set(a.ticker, a);
  }
  await insert('inv_ops', fresh.map(o => ({ asset_id: byTicker.get(o.ticker)!.id, date: o.date, kind: o.kind, qty: o.qty, price: o.price, amount: o.amount, fees: 0, subkind: o.subkind ?? null, import_key: o.import_key })));
  return { inserted: fresh.length, skipped: ops.length - fresh.length, newAssets: need.length };
}
