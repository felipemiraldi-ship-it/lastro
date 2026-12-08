import { useState } from 'react';
import { Page } from '../App';
import { useStore } from '../lib/store';
import type { Goal } from '../lib/types';
import { brl, diffDays, fmtDate, parseMoney, round2, sum, today } from '../lib/util';
import { Empty, Modal, Money } from '../components/ui';

export default function Metas() {
  const s = useStore();
  const { data } = s;
  const [edit, setEdit] = useState<Partial<Goal> | null>(null);
  const [entry, setEntry] = useState<{ goal: Goal; v: string } | null>(null);
  const saved = (g: Goal) => sum(data.goal_entries.filter(e => e.goal_id === g.id).map(e => e.amount));

  async function saveGoal() {
    if (!edit?.name || !edit.target) return;
    const row = { name: edit.name, target: edit.target, deadline: edit.deadline || null, done: !!edit.done };
    if (edit.id) await s.update('goals', edit.id, row); else await s.insert('goals', [row]);
    setEdit(null);
  }
  async function addEntry() {
    if (!entry) return; const v = parseMoney(entry.v); if (!v) return;
    await s.insert('goal_entries', [{ goal_id: entry.goal.id, amount: round2(v), date: today() }]);
    setEntry(null); s.toast('Aporte registrado na meta');
  }

  return (
    <Page title="Metas e planos" actions={<button className="btn pri" onClick={() => setEdit({ name: '', target: 0 })}>Nova meta</button>}>
      {data.goals.length ? <div className="grid g3">{data.goals.map(g => {
        const v = saved(g); const p = Math.min(1, v / g.target);
        const months = g.deadline ? Math.max(1, Math.ceil(diffDays(g.deadline, today()) / 30.4)) : null;
        const perMonth = months ? Math.max(0, (g.target - v) / months) : null;
        return <div className="card grid" key={g.id} style={{ gap: 10 }}>
          <div className="split"><h3 style={{ margin: 0 }}>{g.name}</h3>{g.done && <span className="chip g">concluída</span>}</div>
          <div className="big" style={{ fontSize: 30 }}>{brl(v)}</div>
          <div className="prog"><i style={{ width: `${p * 100}%` }} /></div>
          <div className="split small mute"><span>{Math.round(p * 100)}% de {brl(g.target)}</span>{g.deadline && <span>até {fmtDate(g.deadline)}</span>}</div>
          {perMonth != null && v < g.target && <div className="note">Guardar <b className="num">{brl(perMonth)}</b> por mês para chegar no prazo.</div>}
          <div className="row"><button className="btn sm pri" onClick={() => setEntry({ goal: g, v: '' })}>Guardar</button><button className="btn sm" onClick={() => setEdit(g)}>Editar</button></div>
          <details><summary className="small mute">Histórico</summary>
            {data.goal_entries.filter(e => e.goal_id === g.id).sort((a, b) => b.date.localeCompare(a.date)).map(e => <div key={e.id} className="split small"><span>{fmtDate(e.date)}</span><Money v={e.amount} sign /></div>)}</details>
        </div>;
      })}</div> : <Empty>Crie metas como reserva de emergência, viagem ou troca de carro e acompanhe quanto falta por mês.</Empty>}

      <Modal open={!!edit} title={edit?.id ? 'Editar meta' : 'Nova meta'} onClose={() => setEdit(null)}
        footer={<>{edit?.id && <button className="btn danger" onClick={async () => { await s.remove('goals', [edit.id!]); setEdit(null); }}>Excluir</button>}<span style={{ flex: 1 }} /><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn pri" onClick={saveGoal}>Salvar</button></>}>
        {edit && <div className="form">
          <label className="f w"><span>Nome</span><input value={edit.name ?? ''} onChange={e => setEdit({ ...edit, name: e.target.value })} placeholder="Reserva de emergência" /></label>
          <label className="f"><span>Valor alvo</span><input inputMode="decimal" defaultValue={edit.target ? String(edit.target).replace('.', ',') : ''} onChange={e => setEdit({ ...edit, target: parseMoney(e.target.value) })} /></label>
          <label className="f"><span>Prazo</span><input type="date" value={edit.deadline ?? ''} onChange={e => setEdit({ ...edit, deadline: e.target.value })} /></label>
          <label className="c w"><input type="checkbox" checked={!!edit.done} onChange={e => setEdit({ ...edit, done: e.target.checked })} />Meta concluída</label>
        </div>}
      </Modal>
      <Modal open={!!entry} title={`Guardar em ${entry?.goal.name ?? ''}`} onClose={() => setEntry(null)} footer={<><button className="btn" onClick={() => setEntry(null)}>Cancelar</button><button className="btn pri" onClick={addEntry}>Registrar</button></>}>
        <label className="f"><span>Valor (use negativo para retirar)</span><input inputMode="decimal" autoFocus value={entry?.v ?? ''} onChange={e => setEntry(entry && { ...entry, v: e.target.value })} /></label>
      </Modal>
    </Page>
  );
}
