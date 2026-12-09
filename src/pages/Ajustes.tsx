import { useEffect, useState } from 'react';
import { Page } from '../App';
import { useStore } from '../lib/store';
import { supabase } from '../lib/supabase';
import { accountBalance } from '../lib/finance';
import type { Account, Card, Category, Rule } from '../lib/types';
import { brl, parseMoney, round2, today } from '../lib/util';
import { catLabel, CategorySelect, Modal, Money } from '../components/ui';
import { exportXlsx } from '../lib/exporter';

const PALETTE = ['#06222e', '#ff2e7e', '#0a7c6f', '#3d93ad', '#a86400', '#7b5cff', '#d1195f', '#2f6f3e', '#8a6d3b', '#5a6b78'];

export default function Ajustes() {
  const s = useStore();
  const { data } = s;
  const [acc, setAcc] = useState<Partial<Account> & { current?: string } | null>(null);
  const [card, setCard] = useState<Partial<Card> | null>(null);
  const [cat, setCat] = useState<Partial<Category> | null>(null);
  const [rule, setRule] = useState<Partial<Rule> | null>(null);
  const [myName, setMyName] = useState(s.members.find(m => m.user_id === s.me)?.display_name ?? '');
  const [notify, setNotify] = useState((s.hh as any).notify_email !== false);

  async function saveAcc() {
    if (!acc?.name) return;
    const row: Partial<Account> = { name: acc.name, kind: acc.kind ?? 'corrente', archived: !!acc.archived, initial_balance: acc.initial_balance ?? 0 };
    if (acc.current != null && acc.current !== '') {
      // ajusta o saldo inicial para que o saldo de hoje fique igual ao informado
      const base = acc.id ? accountBalance({ ...(acc as Account), initial_balance: 0 }, data.transactions, today()) : 0;
      row.initial_balance = round2(parseMoney(acc.current) - base);
    }
    if (acc.id) await s.update('accounts', acc.id, row); else await s.insert('accounts', [row]);
    setAcc(null); s.toast('Conta salva');
  }
  async function saveCard() {
    if (!card?.name) return;
    const row = { name: card.name, closing_day: card.closing_day ?? 1, due_day: card.due_day ?? 10, credit_limit: card.credit_limit ?? null, pay_account_id: card.pay_account_id ?? data.accounts[0]?.id ?? null, archived: !!card.archived };
    if (card.id) await s.update('cards', card.id, row); else await s.insert('cards', [row]);
    setCard(null); s.toast('Cartão salvo');
  }
  async function saveCat() {
    if (!cat?.name) return;
    const parent = cat.parent_id ? s.cat.get(cat.parent_id) : undefined;
    const row = { name: cat.name, parent_id: cat.parent_id ?? null, kind: parent?.kind ?? cat.kind ?? 'D', color: cat.color ?? null, archived: !!cat.archived };
    try { if (cat.id) await s.update('categories', cat.id, row); else await s.insert('categories', [row]); setCat(null); } catch (e: any) { s.toast(e.message); }
  }
  async function saveRule() {
    if (!rule?.pattern) return;
    const row = { pattern: rule.pattern.trim(), category_id: rule.category_id ?? null, rename_to: rule.rename_to || null };
    try { if (rule.id) await s.update('rules', rule.id, row); else await s.insert('rules', [row]); setRule(null); } catch (e: any) { s.toast(e.message); }
  }
  async function saveName() {
    await supabase.from('members').update({ display_name: myName }).eq('household_id', s.hh.id).eq('user_id', s.me);
    s.toast('Nome atualizado');
  }
  function backup() {
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), household: s.hh, data }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `lastro-backup-${today()}.json`; a.click();
  }

  const roots = data.categories.filter(c => !c.parent_id).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  return (
    <Page title="Ajustes">
      <div className="grid g2">
        <div className="card">
          <h2>Casa</h2>
          <p style={{ marginTop: 0 }}><b>{s.hh.name}</b> · código de convite <code className="num" style={{ fontSize: 18 }}>{s.hh.join_code}</code></p>
          <p className="small mute">Para a Patricia entrar: ela cria uma conta no Lastro e escolhe “Entrar numa casa existente” com este código.</p>
          <table><tbody>{s.members.map(m => <tr key={m.user_id}><td>{m.display_name || 'Sem nome'}{m.user_id === s.me && <span className="chip" style={{ marginLeft: 6 }}>você</span>}</td><td className="small mute">{m.role === 'owner' ? 'criou a casa' : 'membro'}</td></tr>)}</tbody></table>
          <label className="c" style={{ marginTop: 12 }}><input type="checkbox" checked={notify} onChange={async e => { const v = e.target.checked; setNotify(v); const { error } = await supabase.from('households').update({ notify_email: v }).eq('id', s.hh.id); if (error) { setNotify(!v); s.toast(error.message); return; } (s.hh as any).notify_email = v; s.toast(v ? 'Lembretes semanais ligados' : 'Lembretes semanais desligados'); }} />Lembrete semanal por e-mail (contas a vencer e alertas de orçamento)</label>
          <div className="row" style={{ marginTop: 12 }}><input value={myName} onChange={e => setMyName(e.target.value)} style={{ flex: 1 }} aria-label="Seu nome" /><button className="btn sm" onClick={saveName}>Salvar meu nome</button></div>
        </div>
        <div className="card">
          <h2>Dados</h2>
          <div className="grid" style={{ gap: 8 }}>
            <button className="btn" onClick={() => exportXlsx(data.transactions, s, `lastro-lancamentos-${today()}.xlsx`)}>Exportar todos os lançamentos (Excel)</button>
            <button className="btn" onClick={backup}>Baixar backup completo (JSON)</button>
            <p className="small mute" style={{ margin: 0 }}>{data.transactions.length} lançamentos · {data.categories.length} categorias · {data.assets.length} ativos · {data.inv_ops.length} operações</p>
          </div>
        </div>
      </div>

      <div className="grid g2 sec">
        <div className="card">
          <div className="split"><h2>Contas</h2><button className="btn sm pri" onClick={() => setAcc({ name: '', kind: 'corrente' })}>Nova</button></div>
          <table><tbody>{data.accounts.map(a => <tr key={a.id} className="click" onClick={() => setAcc(a)}><td>{a.name}{a.archived && <span className="chip" style={{ marginLeft: 6 }}>arquivada</span>}<div className="small mute">{a.kind}</div></td><td className="r"><Money v={accountBalance(a, data.transactions, today())} /></td></tr>)}</tbody></table>
        </div>
        <div className="card">
          <div className="split"><h2>Cartões</h2><button className="btn sm pri" onClick={() => setCard({ name: '', closing_day: 18, due_day: 25 })}>Novo</button></div>
          <table><tbody>{data.cards.map(c => <tr key={c.id} className="click" onClick={() => setCard(c)}><td>{c.name}{c.archived && <span className="chip" style={{ marginLeft: 6 }}>arquivado</span>}</td><td className="small mute r">fecha dia {c.closing_day} · vence dia {c.due_day}</td></tr>)}</tbody></table>
          <p className="small mute">Confira os dias de fechamento: na importação eles são estimados pelo histórico.</p>
        </div>
      </div>

      <div className="grid g2 sec">
        <div className="card">
          <div className="split"><h2>Categorias</h2><button className="btn sm pri" onClick={() => setCat({ name: '', kind: 'D', parent_id: null })}>Nova</button></div>
          {roots.map(r => <details key={r.id} style={{ borderBottom: '1px solid var(--line)', padding: '6px 0' }}>
            <summary className="split" style={{ cursor: 'pointer' }}><span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: r.color ?? 'var(--line)', marginRight: 8 }} />{r.name} <span className="small mute">{r.kind === 'D' ? 'despesa' : r.kind === 'R' ? 'receita' : 'transferência'}</span></span>
              <span className="row"><button className="btn sm ghost" onClick={e => { e.preventDefault(); setCat(r); }}>Editar</button><button className="btn sm ghost" onClick={e => { e.preventDefault(); setCat({ name: '', parent_id: r.id, kind: r.kind }); }}>+ sub</button></span></summary>
            {data.categories.filter(c => c.parent_id === r.id).sort((a, b) => a.name.localeCompare(b.name)).map(c => <div key={c.id} className="split small" style={{ padding: '4px 0 4px 26px' }}><span>{c.name}</span><button className="btn sm ghost" onClick={() => setCat(c)}>Editar</button></div>)}
          </details>)}
        </div>
        <div className="card">
          <div className="split"><h2>Regras de categorização</h2><button className="btn sm pri" onClick={() => setRule({ pattern: '' })}>Nova</button></div>
          <p className="small mute" style={{ marginTop: 0 }}>O Lastro já aprende com o histórico ({s.learned.size} estabelecimentos). Regras manuais têm prioridade: se a descrição do banco contiver o texto, aplica a categoria e o nome.</p>
          <table><tbody>{data.rules.map(r => <tr key={r.id} className="click" onClick={() => setRule(r)}><td><code>{r.pattern}</code></td><td className="small">{r.rename_to && <>→ {r.rename_to}<br /></>}<span className="mute">{catLabel(r.category_id, s.cat)}</span></td></tr>)}</tbody></table>
        </div>
      </div>

      <div className="grid g2 sec">
        <Seguranca />
        <ApagarDados />
      </div>

      <Modal open={!!acc} title={acc?.id ? 'Editar conta' : 'Nova conta'} onClose={() => setAcc(null)}
        footer={<><button className="btn" onClick={() => setAcc(null)}>Cancelar</button><button className="btn pri" onClick={saveAcc}>Salvar</button></>}>
        {acc && <div className="form">
          <label className="f w"><span>Nome</span><input value={acc.name ?? ''} onChange={e => setAcc({ ...acc, name: e.target.value })} /></label>
          <label className="f"><span>Tipo</span><select value={acc.kind ?? 'corrente'} onChange={e => setAcc({ ...acc, kind: e.target.value })}><option value="corrente">Conta corrente</option><option value="poupanca">Poupança</option><option value="carteira">Dinheiro</option><option value="beneficio">Benefício (VR/VA)</option><option value="investimento">Conta de investimento</option><option value="outro">Outro</option></select></label>
          <label className="f"><span>Saldo atual hoje (R$)</span><input inputMode="decimal" placeholder={acc.id ? brl(accountBalance(acc as Account, data.transactions, today())) : '0,00'} value={acc.current ?? ''} onChange={e => setAcc({ ...acc, current: e.target.value })} /></label>
          <p className="w small mute" style={{ margin: 0 }}>Informe o saldo que aparece no banco hoje; o Lastro calcula o saldo inicial a partir dos lançamentos concluídos.</p>
          <label className="c w"><input type="checkbox" checked={!!acc.archived} onChange={e => setAcc({ ...acc, archived: e.target.checked })} />Arquivar</label>
        </div>}
      </Modal>
      <Modal open={!!card} title={card?.id ? 'Editar cartão' : 'Novo cartão'} onClose={() => setCard(null)}
        footer={<><button className="btn" onClick={() => setCard(null)}>Cancelar</button><button className="btn pri" onClick={saveCard}>Salvar</button></>}>
        {card && <div className="form">
          <label className="f w"><span>Nome</span><input value={card.name ?? ''} onChange={e => setCard({ ...card, name: e.target.value })} /></label>
          <label className="f"><span>Dia do fechamento</span><input type="number" min={1} max={31} value={card.closing_day ?? 1} onChange={e => setCard({ ...card, closing_day: +e.target.value })} /></label>
          <label className="f"><span>Dia do vencimento</span><input type="number" min={1} max={31} value={card.due_day ?? 10} onChange={e => setCard({ ...card, due_day: +e.target.value })} /></label>
          <label className="f"><span>Limite</span><input inputMode="decimal" defaultValue={card.credit_limit ? String(card.credit_limit).replace('.', ',') : ''} onChange={e => setCard({ ...card, credit_limit: parseMoney(e.target.value) || null })} /></label>
          <label className="f"><span>Pago pela conta</span><select value={card.pay_account_id ?? ''} onChange={e => setCard({ ...card, pay_account_id: e.target.value || null })}>{data.accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label className="c w"><input type="checkbox" checked={!!card.archived} onChange={e => setCard({ ...card, archived: e.target.checked })} />Arquivar</label>
        </div>}
      </Modal>
      <Modal open={!!cat} title={cat?.id ? 'Editar categoria' : cat?.parent_id ? 'Nova subcategoria' : 'Nova categoria'} onClose={() => setCat(null)}
        footer={<><button className="btn" onClick={() => setCat(null)}>Cancelar</button><button className="btn pri" onClick={saveCat}>Salvar</button></>}>
        {cat && <div className="form">
          <label className="f w"><span>Nome</span><input value={cat.name ?? ''} onChange={e => setCat({ ...cat, name: e.target.value })} /></label>
          {!cat.parent_id && <label className="f"><span>Tipo</span><select value={cat.kind ?? 'D'} onChange={e => setCat({ ...cat, kind: e.target.value as Category['kind'] })}><option value="D">Despesa</option><option value="R">Receita</option><option value="T">Transferência</option></select></label>}
          {!cat.parent_id && <div className="f w"><span className="small mute">Cor</span><div className="row">{PALETTE.map(c => <button key={c} aria-label={c} onClick={() => setCat({ ...cat, color: c })} style={{ width: 32, height: 32, borderRadius: 8, background: c, border: cat.color === c ? '3px solid var(--acc)' : '1px solid var(--line)', cursor: 'pointer' }} />)}</div></div>}
          <label className="c w"><input type="checkbox" checked={!!cat.archived} onChange={e => setCat({ ...cat, archived: e.target.checked })} />Arquivar (some das listas, mantém o histórico)</label>
        </div>}
      </Modal>
      <Modal open={!!rule} title="Regra" onClose={() => setRule(null)}
        footer={<>{rule?.id && <button className="btn danger" onClick={async () => { await s.remove('rules', [rule.id!]); setRule(null); }}>Excluir</button>}<span style={{ flex: 1 }} /><button className="btn" onClick={() => setRule(null)}>Cancelar</button><button className="btn pri" onClick={saveRule}>Salvar</button></>}>
        {rule && <div className="form">
          <label className="f w"><span>Quando a descrição do banco contiver</span><input value={rule.pattern ?? ''} onChange={e => setRule({ ...rule, pattern: e.target.value })} placeholder="BM COMERCIO DE CULI" /></label>
          <label className="f"><span>Renomear para</span><input value={rule.rename_to ?? ''} onChange={e => setRule({ ...rule, rename_to: e.target.value })} placeholder="ALMOÇO" /></label>
          <label className="f"><span>Categoria</span><CategorySelect cats={data.categories} value={rule.category_id ?? null} onChange={v => setRule({ ...rule, category_id: v })} /></label>
        </div>}
      </Modal>
    </Page>
  );
}

/** Verificação em duas etapas (TOTP: Google Authenticator, 1Password, app Senhas do iPhone) */
function Seguranca() {
  const s = useStore();
  const [factors, setFactors] = useState<{ id: string; status: string }[]>([]);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState(''); const [err, setErr] = useState('');
  const load = () => supabase.auth.mfa.listFactors().then(({ data }) => setFactors((data?.totp ?? []).map(f => ({ id: f.id, status: f.status }))));
  useEffect(() => { load(); }, []);
  async function start() {
    setErr('');
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Lastro ${Date.now()}` });
    if (error) return setErr(error.message);
    if (data.type !== 'totp') return;
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }
  async function verify() {
    if (!enroll) return;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code: code.trim() });
    if (error) return setErr('Código inválido. Confira o horário do celular e tente de novo.');
    setEnroll(null); setCode(''); load(); s.toast('Verificação em duas etapas ativada');
  }
  async function remove(id: string) { await supabase.auth.mfa.unenroll({ factorId: id }); load(); s.toast('Verificação em duas etapas desativada'); }
  const active = factors.filter(f => f.status === 'verified');
  return <div className="card grid" style={{ gap: 10, alignContent: 'start' }}>
    <h2 style={{ margin: 0 }}>Segurança</h2>
    {active.length ? <><p style={{ margin: 0 }}><span className="chip g">ativa</span> Verificação em duas etapas ligada: o login pede um código do app autenticador.</p>
      <button className="btn sm danger" onClick={() => remove(active[0].id)}>Desativar</button></>
      : !enroll ? <><p className="mute" style={{ margin: 0 }}>Proteja o login com um código de 6 dígitos gerado no celular (app Senhas do iPhone, Google Authenticator ou 1Password).</p><button className="btn sm pri" onClick={start}>Ativar verificação em duas etapas</button></>
      : <><img src={enroll.qr} alt="QR code para o app autenticador" style={{ width: 180, height: 180, background: '#fff', borderRadius: 12, padding: 8 }} />
        <p className="small mute" style={{ margin: 0 }}>Escaneie com o app autenticador ou digite a chave <code style={{ overflowWrap: 'anywhere' }}>{enroll.secret}</code></p>
        <div className="row"><input inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value)} placeholder="000000" style={{ width: 140 }} aria-label="Código" /><button className="btn sm pri" onClick={verify}>Confirmar</button></div></>}
    {err && <p className="err" style={{ margin: 0 }}>{err}</p>}
  </div>;
}

function ApagarDados() {
  const s = useStore();
  const [what, setWhat] = useState<'tx' | 'inv' | 'all'>('tx');
  const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(false);
  async function run() {
    if (confirm !== 'APAGAR') return;
    setBusy(true);
    try {
      if (what !== 'inv') await s.remove('transactions', s.data.transactions.map(t => t.id));
      if (what !== 'tx') { await s.remove('inv_ops', s.data.inv_ops.map(o => o.id)); await s.remove('assets', s.data.assets.map(a => a.id)); }
      if (what === 'all') {
        for (const t of ['goal_entries', 'goals', 'rules', 'notes'] as const) await s.remove(t, s.data[t].map((r: any) => r.id));
        await s.remove('budgets', s.data.budgets.map(b => b.category_id));
        await s.remove('cards', s.data.cards.map(c => c.id)); await s.remove('accounts', s.data.accounts.map(a => a.id));
        await s.remove('categories', s.data.categories.filter(c => c.parent_id).map(c => c.id)); await s.remove('categories', s.data.categories.filter(c => !c.parent_id).map(c => c.id));
      }
      setConfirm(''); s.toast('Dados apagados');
    } catch (e: any) { s.toast(e.message); }
    setBusy(false);
  }
  return <div className="card grid" style={{ gap: 10, alignContent: 'start' }}>
    <h2 style={{ margin: 0 }}>Apagar dados</h2>
    <p className="small mute" style={{ margin: 0 }}>Exclusão definitiva para todos da casa. Baixe o backup antes.</p>
    <select value={what} onChange={e => setWhat(e.target.value as 'tx' | 'inv' | 'all')} aria-label="O que apagar"><option value="tx">Todos os lançamentos ({s.data.transactions.length})</option><option value="inv">Todos os investimentos ({s.data.assets.length} ativos)</option><option value="all">Tudo (lançamentos, contas, cartões, categorias, metas, investimentos)</option></select>
    <div className="row"><input value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Digite APAGAR" aria-label="Confirmação" style={{ flex: 1 }} /><button className="btn danger" disabled={confirm !== 'APAGAR' || busy} onClick={run}>{busy ? 'Apagando…' : 'Apagar'}</button></div>
  </div>;
}
