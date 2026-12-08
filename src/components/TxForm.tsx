import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import type { Kind, Tx } from '../lib/types';
import { cardDueDate, installmentDates, splitInstallments, suggest } from '../lib/finance';
import { addMonths, brl, parseMoney, round2, today, uid } from '../lib/util';
import { CategorySelect, Modal } from './ui';

export interface TxDraft extends Partial<Tx> { toAccount?: string }

export function TxForm({ open, draft, onClose }: { open: boolean; draft: TxDraft | null; onClose: () => void }) {
  const s = useStore();
  const { data, card: cardMap } = s;
  const editing = !!draft?.id;
  const accounts = data.accounts.filter(a => !a.archived);
  const cards = data.cards.filter(c => !c.archived);

  const [kind, setKind] = useState<Kind>('D');
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [date, setDate] = useState(today());
  const [eff, setEff] = useState(today());
  const [effTouched, setEffTouched] = useState(false);
  const [acc, setAcc] = useState<string>('');
  const [card, setCard] = useState<string>('');
  const [toAcc, setToAcc] = useState<string>('');
  const [cat, setCat] = useState<string | null>(null);
  const [status, setStatus] = useState<'P' | 'C'>('C');
  const [mode, setMode] = useState<'unica' | 'parcelado' | 'recorrente'>('unica');
  const [n, setN] = useState(2);
  const [valueIs, setValueIs] = useState<'total' | 'parcela'>('total');
  const [months, setMonths] = useState(12);
  const [note, setNote] = useState('');
  const [scope, setScope] = useState<'one' | 'next'>('one');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [suggested, setSuggested] = useState(false);

  useEffect(() => {
    if (!open) return;
    const d = draft ?? {};
    setKind(d.kind ?? 'D'); setAmount(d.amount != null ? String(Math.abs(d.amount)).replace('.', ',') : '');
    setDesc(d.description ?? ''); setDate(d.date ?? today()); setEff(d.eff_date ?? d.date ?? today()); setEffTouched(!!d.id);
    setAcc(d.account_id ?? accounts[0]?.id ?? ''); setCard(d.card_id ?? ''); setToAcc(d.toAccount ?? '');
    setCat(d.category_id ?? null); setStatus(d.status ?? 'C'); setMode('unica'); setN(2); setNote(d.note ?? '');
    setScope('one'); setErr(''); setSuggested(false); setValueIs('total'); setMonths(12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft]);

  // cartão: efetivação = vencimento da fatura; conta = conta de pagamento do cartão
  useEffect(() => {
    if (!card || effTouched) return;
    const c = cardMap.get(card); if (!c) return;
    const due = cardDueDate(c, date);
    setEff(due); if (c.pay_account_id) setAcc(c.pay_account_id);
    setStatus(due > today() ? 'P' : 'C');
  }, [card, date, effTouched, cardMap]);
  useEffect(() => { if (!card && !effTouched) { setEff(date); setStatus(date > today() ? 'P' : 'C'); } }, [card, date, effTouched]);

  const value = Math.abs(parseMoney(amount));
  const perInst = useMemo(() => mode === 'parcelado' && value ? (valueIs === 'total' ? splitInstallments(value, n) : Array(n).fill(value)) : [], [mode, value, valueIs, n]);

  function onDescBlur() {
    if (cat || !desc) return;
    const sg = suggest(s.learned, desc, data.rules);
    if (sg?.category_id) { setCat(sg.category_id); setSuggested(true); }
  }

  async function save() {
    setErr('');
    if (!value || !Number.isFinite(value)) return setErr('Informe um valor.');
    if (kind === 'T' && (!acc || !toAcc || acc === toAcc)) return setErr('Escolha contas de origem e destino diferentes.');
    setBusy(true);
    try {
      const sign = kind === 'R' ? 1 : -1;
      const base: Partial<Tx> = { kind, description: desc.trim() || '(sem descrição)', category_id: cat, account_id: acc || null, card_id: card || null, note: note || null };
      if (editing && draft?.id) {
        const patch: Partial<Tx> = { ...base, amount: round2(sign * value), date, eff_date: eff, status };
        if (kind === 'T') patch.amount = draft.amount! < 0 ? -value : value;
        if (scope === 'next' && draft.series_id) {
          const ids = data.transactions.filter(t => t.series_id === draft.series_id && t.eff_date >= draft.eff_date!).map(t => t.id);
          const { date: _d, eff_date: _e, status: _s, ...rest } = patch;
          await s.update('transactions', draft.id, patch);
          await s.updateMany('transactions', ids.filter(id => id !== draft.id), rest);
        } else await s.update('transactions', draft.id, patch);
        s.toast('Lançamento atualizado');
      } else if (kind === 'T') {
        const sid = uid();
        await s.insert('transactions', [
          { ...base, category_id: null, card_id: null, amount: -value, date, eff_date: eff, status, series_id: sid, account_id: acc, description: base.description },
          { ...base, category_id: null, card_id: null, amount: value, date, eff_date: eff, status, series_id: sid, account_id: toAcc, description: base.description },
        ]);
        s.toast('Transferência registrada');
      } else if (mode === 'parcelado') {
        const sid = uid(); const c = card ? cardMap.get(card) : undefined;
        const dates = installmentDates(eff, n, c?.due_day);
        await s.insert('transactions', perInst.map((v, i) => ({ ...base, amount: round2(sign * v), date, eff_date: dates[i], status: (dates[i] <= today() ? 'C' : 'P') as 'P' | 'C', series_id: sid, inst_n: i + 1, inst_of: n })));
        s.toast(`${n} parcelas criadas`);
      } else if (mode === 'recorrente') {
        const sid = uid();
        await s.insert('transactions', Array.from({ length: months }, (_, i) => {
          const e = addMonths(eff, i);
          return { ...base, amount: round2(sign * value), date: addMonths(date, i), eff_date: e, status: (i === 0 ? status : e <= today() ? 'C' : 'P') as 'P' | 'C', series_id: sid, recurring: true };
        }));
        s.toast(`Recorrência criada para ${months} meses`);
      } else {
        await s.insert('transactions', [{ ...base, amount: round2(sign * value), date, eff_date: eff, status }]);
        s.toast('Lançamento salvo');
      }
      onClose();
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  async function del() {
    if (!draft?.id) return;
    const rows = scope === 'next' && draft.series_id
      ? data.transactions.filter(t => t.series_id === draft.series_id && t.eff_date >= draft.eff_date!)
      : data.transactions.filter(t => t.id === draft.id || (draft.kind === 'T' && t.series_id && t.series_id === draft.series_id));
    setBusy(true);
    try {
      await s.remove('transactions', rows.map(r => r.id));
      onClose();
      s.toast(rows.length > 1 ? `${rows.length} lançamentos excluídos` : 'Lançamento excluído', () => {
        s.insert('transactions', rows.map(({ created_at: _c, updated_at: _u, ...r }) => r)).catch(e => s.toast(e.message));
      });
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  const inSeries = editing && !!draft?.series_id && draft.kind !== 'T';
  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Editar lançamento' : 'Novo lançamento'}
      footer={<>
        {editing && <button className="btn danger" disabled={busy} onClick={del}>Excluir</button>}
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn pri" disabled={busy} onClick={save}>{busy ? 'Salvando…' : 'Salvar'}</button>
      </>}>
      <div className="form">
        {!editing && <div className="w seg" role="tablist">
          {(['D', 'R', 'T'] as Kind[]).map(k => <button key={k} className={`${k} ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{k === 'D' ? 'Despesa' : k === 'R' ? 'Receita' : 'Transferência'}</button>)}
        </div>}
        <label className="f"><span>Valor (R$)</span><input inputMode="decimal" autoFocus value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" /></label>
        <label className="f"><span>Data {card ? 'da compra' : ''}</span><input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="f w"><span>Descrição</span><input value={desc} onChange={e => setDesc(e.target.value)} onBlur={onDescBlur} list="desc-list" placeholder="Ex.: Armazém Urbano" /></label>
        <datalist id="desc-list">{[...new Set(data.transactions.slice(-400).map(t => t.description))].slice(0, 200).map(d => <option key={d} value={d} />)}</datalist>
        {kind === 'T' ? <>
          <label className="f"><span>De</span><select value={acc} onChange={e => setAcc(e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label className="f"><span>Para</span><select value={toAcc} onChange={e => setToAcc(e.target.value)}><option value="">Escolha…</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        </> : <>
          <label className="f"><span>Categoria {suggested && <em className="chip g">sugerida</em>}</span><CategorySelect cats={data.categories} kind={kind} value={cat} onChange={v => { setCat(v); setSuggested(false); }} /></label>
          {kind === 'D' && <label className="f"><span>Cartão de crédito</span><select value={card} onChange={e => { setCard(e.target.value); setEffTouched(false); }}><option value="">Nenhum (débito/Pix/dinheiro)</option>{cards.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
          <label className="f"><span>Conta</span><select value={acc} onChange={e => setAcc(e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        </>}
        <label className="f"><span>{card ? 'Vencimento da fatura' : 'Efetivação'}</span><input type="date" value={eff} onChange={e => { setEff(e.target.value); setEffTouched(true); }} /></label>
        <label className="f"><span>Situação</span><select value={status} onChange={e => setStatus(e.target.value as 'P' | 'C')}><option value="C">Concluído</option><option value="P">Pendente</option></select></label>
        {!editing && kind !== 'T' && <div className="w">
          <div className="seg">
            {(['unica', 'parcelado', 'recorrente'] as const).map(m => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'unica' ? 'Única' : m === 'parcelado' ? 'Parcelada' : 'Recorrente'}</button>)}
          </div>
          {mode === 'parcelado' && <div className="form" style={{ marginTop: 12 }}>
            <label className="f"><span>Parcelas</span><input type="number" min={2} max={72} value={n} onChange={e => setN(Math.max(2, Math.min(72, +e.target.value || 2)))} /></label>
            <label className="f"><span>O valor informado é</span><select value={valueIs} onChange={e => setValueIs(e.target.value as 'total' | 'parcela')}><option value="total">O total da compra</option><option value="parcela">O valor de cada parcela</option></select></label>
            {value > 0 && <p className="w small mute" style={{ margin: 0 }}>{n}× de {brl(perInst[1] ?? perInst[0])}{perInst[0] !== perInst[1] ? ` (1ª: ${brl(perInst[0])})` : ''} · total {brl(perInst.reduce((a, b) => a + b, 0))}</p>}
          </div>}
          {mode === 'recorrente' && <label className="f" style={{ marginTop: 12 }}><span>Repetir por quantos meses</span><input type="number" min={2} max={60} value={months} onChange={e => setMonths(Math.max(2, Math.min(60, +e.target.value || 12)))} /></label>}
        </div>}
        {inSeries && <label className="f w"><span>Aplicar a</span><select value={scope} onChange={e => setScope(e.target.value as 'one' | 'next')}><option value="one">Somente este lançamento</option><option value="next">Este e os próximos da série{draft?.inst_of ? ` (parcela ${draft.inst_n}/${draft.inst_of} em diante)` : ''}</option></select></label>}
        <label className="f w"><span>Observação</span><input value={note} onChange={e => setNote(e.target.value)} /></label>
        {draft?.bank_text && <p className="w small mute" style={{ margin: 0 }}>Texto do banco: {draft.bank_text}</p>}
        {err && <p className="w err">{err}</p>}
      </div>
    </Modal>
  );
}
