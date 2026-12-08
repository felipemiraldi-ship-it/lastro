// Cliente do assistente: monta um resumo compacto dos dados e chama /api/assistant.
import { supabase } from './supabase';
import type { Data } from './store';
import type { Category } from './types';
import { accountBalance, categoryHistory, invoices, monthSummary, spendByRoot } from './finance';
import { incomeByMonth, portfolio } from './invest';
import { addDays, round2, sum, today, ym } from './util';
import { BUCKET_LABEL } from './import/b3';

async function call(body: unknown) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch('/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error ?? `Assistente indisponível (${r.status})`);
  return j;
}

function catPath(c: Category, cat: Map<string, Category>) { const p = c.parent_id ? cat.get(c.parent_id) : undefined; return p ? `${p.name} > ${c.name}` : c.name; }

export interface ParsedTx { kind: 'D' | 'R'; amount: number; date: string; description: string; category_id: string | null; card_id: string | null; account_id: string | null; installments: number | null; note: string | null; confidence?: string }

export async function parseTx(text: string, image: { data: string; type: string } | null, d: Data, cat: Map<string, Category>): Promise<ParsedTx> {
  const context = {
    today: today(),
    categories: d.categories.filter(c => !c.archived && c.kind !== 'T').map(c => ({ id: c.id, nome: catPath(c, cat), tipo: c.kind })),
    accounts: d.accounts.filter(a => !a.archived).map(a => ({ id: a.id, nome: a.name })),
    cards: d.cards.filter(c => !c.archived).map(c => ({ id: c.id, nome: c.name })),
    examples: [...d.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map(t => ({ d: t.description, cat: t.category_id, card: t.card_id })),
  };
  const j = await call({ mode: 'parse', text, image, context });
  return j.tx as ParsedTx;
}

export function chatContext(d: Data, cat: Map<string, Category>) {
  const t0 = today(), m = ym(t0);
  const txs = d.transactions;
  const spend = spendByRoot(txs, m, cat);
  const budgets = new Map(d.budgets.map(b => [b.category_id, b.amount]));
  const roots = d.categories.filter(c => !c.parent_id && c.kind === 'D');
  const pf = portfolio(d.assets, d.inv_ops);
  const week = txs.filter(t => t.date >= addDays(t0, -6) && t.date <= t0 && t.kind === 'D');
  const weekByCat = new Map<string, number>();
  for (const t of week) { const c = t.category_id ? cat.get(t.category_id) : undefined; const r = c?.parent_id ? cat.get(c.parent_id) : c; const k = r?.name ?? 'Sem categoria'; weekByCat.set(k, round2((weekByCat.get(k) ?? 0) - t.amount)); }
  return {
    hoje: t0,
    mes_atual: { mes: m, ...monthSummary(txs, m) },
    orcamento_mes: roots.map(r => ({ categoria: r.name, planejado: budgets.get(r.id) ?? null, gasto: spend.get(r.id) ?? 0, media_12m: categoryHistory(r.id, txs, m, cat).avg })).filter(x => x.planejado || x.gasto),
    gastos_ultimos_7_dias: { total: sum(week.map(t => -t.amount)), por_categoria: Object.fromEntries(weekByCat) },
    contas: d.accounts.filter(a => !a.archived).map(a => ({ conta: a.name, saldo: accountBalance(a, txs, t0) })),
    faturas_abertas: d.cards.filter(c => !c.archived).map(c => { const i = invoices(c, txs).filter(x => !x.paid).sort((a, b) => a.month.localeCompare(b.month))[0]; return i ? { cartao: c.name, vencimento: i.due, total: i.total, itens: i.items.length } : null; }).filter(Boolean),
    a_pagar_15_dias: txs.filter(t => t.status === 'P' && !t.card_id && t.eff_date <= addDays(t0, 15)).map(t => ({ data: t.eff_date, descricao: t.description, valor: t.amount, atrasado: t.eff_date < t0 })),
    investimentos: { total: pf.total, aplicado: pf.cost, por_classe: Object.fromEntries(Object.entries(pf.byBucket).map(([k, v]) => [BUCKET_LABEL[k as keyof typeof BUCKET_LABEL], v])), proventos_12m: sum(incomeByMonth(d.inv_ops, m, 12).map(x => x.value)) },
  };
}

export async function ask(question: string, history: { role: 'user' | 'assistant'; content: string }[], d: Data, cat: Map<string, Category>): Promise<string> {
  const j = await call({ mode: 'chat', text: question, history, context: chatContext(d, cat) });
  return j.answer as string;
}

export function fileToBase64(f: File): Promise<{ data: string; type: string }> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      // reduz para ~1600px para caber no limite e acelerar
      const s = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      res({ data: c.toDataURL('image/jpeg', 0.85).split(',')[1], type: 'image/jpeg' });
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(f);
  });
}

/** Ditado pelo navegador (Safari/Chrome). Retorna null se não houver suporte. */
export function dictation(onText: (t: string) => void, onEnd: () => void): { stop: () => void } | null {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) return null;
  const r = new SR(); r.lang = 'pt-BR'; r.interimResults = true; r.continuous = false;
  r.onresult = (e: any) => onText(Array.from(e.results).map((x: any) => x[0].transcript).join(' '));
  r.onend = onEnd; r.onerror = onEnd;
  r.start();
  return { stop: () => r.stop() };
}
