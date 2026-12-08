// Estado global: carrega todas as tabelas da casa, mantém em memória e sincroniza em tempo real.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { Account, Asset, Budget, Card, Category, Goal, GoalEntry, Household, InvOp, InvSettings, InvSnapshot, Member, Note, Rule, Tx } from './types';
import { learnRules, type Suggestion } from './finance';

export interface Data {
  accounts: Account[]; cards: Card[]; categories: Category[]; transactions: Tx[]; budgets: Budget[];
  goals: Goal[]; goal_entries: GoalEntry[]; rules: Rule[]; notes: Note[];
  assets: Asset[]; inv_ops: InvOp[]; inv_settings: InvSettings[]; inv_snapshots: InvSnapshot[];
}
export type Table = keyof Data;
const TABLES: Table[] = ['accounts', 'cards', 'categories', 'transactions', 'budgets', 'goals', 'goal_entries', 'rules', 'notes', 'assets', 'inv_ops', 'inv_settings', 'inv_snapshots'];
const KEY: Partial<Record<Table, (r: any) => string>> = {
  budgets: r => r.category_id, inv_settings: r => r.household_id, inv_snapshots: r => r.month,
};
const keyOf = (t: Table, r: any) => (KEY[t] ? KEY[t]!(r) : r.id) as string;
const empty = (): Data => Object.fromEntries(TABLES.map(t => [t, []])) as unknown as Data;
const NUMERIC = new Set(['amount', 'initial_balance', 'credit_limit', 'target', 'qty', 'price', 'fees', 'market', 'invested', 'target_weight']);
function coerce<T>(r: T): T {
  const o: any = { ...r };
  for (const k in o) if (NUMERIC.has(k) && o[k] != null) o[k] = Number(o[k]);
  return o;
}

async function fetchAll(table: Table, hh: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').eq('household_id', hh).range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []).map(coerce));
    if (!data || data.length < 1000) break;
  }
  return out;
}

interface Ctx {
  hh: Household; members: Member[]; me: string; data: Data; loading: boolean; error: string | null;
  cat: Map<string, Category>; acc: Map<string, Account>; card: Map<string, Card>; asset: Map<string, Asset>;
  learned: Map<string, Suggestion>;
  insert: <T extends Table>(t: T, rows: Partial<Data[T][number]>[]) => Promise<Data[T]>;
  update: <T extends Table>(t: T, id: string, patch: Partial<Data[T][number]>) => Promise<void>;
  updateMany: <T extends Table>(t: T, ids: string[], patch: Partial<Data[T][number]>) => Promise<void>;
  remove: (t: Table, ids: string[]) => Promise<void>;
  upsert: <T extends Table>(t: T, rows: Partial<Data[T][number]>[], onConflict: string) => Promise<void>;
  reload: () => Promise<void>;
  toast: (msg: string, undo?: () => void) => void;
}
const C = createContext<Ctx | null>(null);
export const useStore = () => { const c = useContext(C); if (!c) throw new Error('store'); return c; };

export function StoreProvider({ hh, members, me, children }: { hh: Household; members: Member[]; me: string; children: ReactNode }) {
  const [data, setData] = useState<Data>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toastState, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const timer = useRef<number>(0);

  const apply = useCallback((t: Table, rows: any[], del = false) => {
    setData(d => {
      const m = new Map((d[t] as any[]).map(r => [keyOf(t, r), r]));
      for (const r of rows) { const k = keyOf(t, r); if (del) m.delete(k); else m.set(k, coerce({ ...(m.get(k) ?? {}), ...r })); }
      return { ...d, [t]: [...m.values()] };
    });
  }, []);

  const reload = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await Promise.all(TABLES.map(t => fetchAll(t, hh.id)));
      setData(Object.fromEntries(TABLES.map((t, i) => [t, res[i]])) as unknown as Data);
    } catch (e: any) { setError(e.message ?? String(e)); }
    setLoading(false);
  }, [hh.id]);

  useEffect(() => {
    reload();
    const ch = supabase.channel('hh-' + hh.id);
    for (const t of TABLES) {
      ch.on('postgres_changes' as any, { event: '*', schema: 'public', table: t, filter: `household_id=eq.${hh.id}` }, (p: any) => {
        if (p.eventType === 'DELETE') apply(t, [p.old], true); else apply(t, [p.new]);
      });
    }
    ch.subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [hh.id, reload, apply]);

  const toast = useCallback((msg: string, undo?: () => void) => {
    setToast({ msg, undo }); clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), undo ? 7000 : 3500);
  }, []);

  const insert: Ctx['insert'] = useCallback(async (t, rows) => {
    const out: any[] = [];
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map(r => ({ household_id: hh.id, ...r }));
      const { data: d, error: e } = await supabase.from(t).insert(chunk).select();
      if (e) throw new Error(e.message);
      out.push(...(d ?? [])); apply(t, d ?? []);
    }
    return out as any;
  }, [hh.id, apply]);

  const upsert: Ctx['upsert'] = useCallback(async (t, rows, onConflict) => {
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map(r => ({ household_id: hh.id, ...r }));
      const { data: d, error: e } = await supabase.from(t).upsert(chunk, { onConflict }).select();
      if (e) throw new Error(e.message);
      apply(t, d ?? []);
    }
  }, [hh.id, apply]);

  const update: Ctx['update'] = useCallback(async (t, id, patch) => {
    const col = t === 'budgets' ? 'category_id' : t === 'inv_settings' ? 'household_id' : t === 'inv_snapshots' ? 'month' : 'id';
    const { data: d, error: e } = await supabase.from(t).update(patch as any).eq('household_id', hh.id).eq(col, id).select();
    if (e) throw new Error(e.message);
    apply(t, d ?? []);
  }, [hh.id, apply]);

  const updateMany: Ctx['updateMany'] = useCallback(async (t, ids, patch) => {
    for (let i = 0; i < ids.length; i += 200) {
      const { data: d, error: e } = await supabase.from(t).update(patch as any).in('id', ids.slice(i, i + 200)).select();
      if (e) throw new Error(e.message);
      apply(t, d ?? []);
    }
  }, [apply]);

  const remove: Ctx['remove'] = useCallback(async (t, ids) => {
    const col = t === 'budgets' ? 'category_id' : 'id';
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200);
      const { error: e } = await supabase.from(t).delete().eq('household_id', hh.id).in(col, part);
      if (e) throw new Error(e.message);
      apply(t, part.map(id => ({ [col]: id })), true);
    }
  }, [hh.id, apply]);

  const value = useMemo<Ctx>(() => ({
    hh, members, me, data, loading, error, reload, insert, update, updateMany, remove, upsert, toast,
    cat: new Map(data.categories.map(c => [c.id, c])), acc: new Map(data.accounts.map(a => [a.id, a])),
    card: new Map(data.cards.map(c => [c.id, c])), asset: new Map(data.assets.map(a => [a.id, a])),
    learned: learnRules(data.transactions),
  }), [hh, members, me, data, loading, error, reload, insert, update, updateMany, remove, upsert, toast]);

  return (
    <C.Provider value={value}>
      {children}
      {toastState && (
        <div className="toast" role="status">
          <span>{toastState.msg}</span>
          {toastState.undo && <button onClick={() => { toastState.undo!(); setToast(null); }}>Desfazer</button>}
        </div>
      )}
    </C.Provider>
  );
}
