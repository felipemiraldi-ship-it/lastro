import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { configured, supabase } from './lib/supabase';
import { StoreProvider, useStore } from './lib/store';
import type { Household, Member } from './lib/types';
import { Icon, Logo } from './components/ui';
import { TxForm, type TxDraft } from './components/TxForm';
import Inicio from './pages/Inicio';
import Lancamentos from './pages/Lancamentos';
import Cartoes from './pages/Cartoes';
import Orcamento from './pages/Orcamento';
import Planejamento from './pages/Planejamento';
import Metas from './pages/Metas';
import Investimentos from './pages/Investimentos';
import Conciliar from './pages/Conciliar';
import Importar from './pages/Importar';
import Ajustes from './pages/Ajustes';
import Mais from './pages/Mais';
import Assistente from './pages/Assistente';
import Simuladores from './pages/Simuladores';
import Pendencias from './pages/Pendencias';
import Analises from './pages/Analises';

const NAV = [
  { to: '/', label: 'Início', icon: 'home' },
  { to: '/lancamentos', label: 'Lançamentos', icon: 'list' },
  { to: '/cartoes', label: 'Cartões', icon: 'card' },
  { to: '/orcamento', label: 'Orçamento', icon: 'pie' },
  { to: '/pendencias', label: 'Pendências', icon: 'bell' },
  { to: '/planejamento', label: 'Planejamento', icon: 'cal' },
  { to: '/analises', label: 'Análises', icon: 'bars' },
  { to: '/metas', label: 'Metas', icon: 'flag' },
  { to: '/investimentos', label: 'Investimentos', icon: 'up' },
  { to: '/assistente', label: 'Assistente', icon: 'chat' },
  { to: '/conciliar', label: 'Conciliar', icon: 'check' },
  { to: '/simuladores', label: 'Simuladores', icon: 'calc' },
  { to: '/importar', label: 'Importar', icon: 'inbox' },
  { to: '/ajustes', label: 'Ajustes', icon: 'gear' },
];
const BNAV = [NAV[0], NAV[1], NAV[8], NAV[9], { to: '/mais', label: 'Mais', icon: 'more' }];

interface UI { openTx: (d?: TxDraft) => void; month: string; setMonth: (m: string) => void; privacy: boolean; togglePrivacy: () => void; theme: string; cycleTheme: () => void }
const UICtx = createContext<UI | null>(null);
export const useUI = () => useContext(UICtx)!;

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (!configured) return <Setup />;
  if (session === undefined) return <div className="center mute">Carregando…</div>;
  if (!session) return <Login />;
  return <MfaGate><Household_ session={session} /></MfaGate>;
}

function MfaGate({ children }: { children: ReactNode }) {
  const [need, setNeed] = useState<string | null | undefined>(undefined);
  const [code, setCode] = useState(''); const [err, setErr] = useState('');
  useEffect(() => {
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(async ({ data }) => {
      if (data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2') {
        const f = await supabase.auth.mfa.listFactors();
        setNeed(f.data?.totp?.find(x => x.status === 'verified')?.id ?? null);
      } else setNeed(null);
    });
  }, []);
  if (need === undefined) return <div className="center mute">Carregando…</div>;
  if (!need) return <>{children}</>;
  async function go(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: need!, code: code.trim() });
    if (error) setErr('Código inválido'); else setNeed(null);
  }
  return <div className="center"><form className="card auth grid" onSubmit={go}>
    <div className="brand" style={{ color: 'var(--ink)', padding: 0 }}><Logo />Lastro</div>
    <h2 style={{ margin: 0 }}>Código de verificação</h2>
    <p className="mute" style={{ margin: 0 }}>Digite o código de 6 dígitos do seu app autenticador.</p>
    <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value)} autoFocus aria-label="Código" />
    {err && <p className="err" style={{ margin: 0 }}>{err}</p>}
    <button className="btn pri">Entrar</button>
    <button type="button" className="btn ghost" onClick={() => supabase.auth.signOut()}>Sair</button>
  </form></div>;
}

function Setup() {
  return <div className="center"><div className="card auth"><div className="brand" style={{ color: 'var(--ink)' }}><Logo />Lastro</div>
    <p>Falta configurar o banco de dados. Defina <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (veja o README).</p></div></div>;
}

function Login() {
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [mode, setMode] = useState<'in' | 'up'>('in');
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    const r = mode === 'in' ? await supabase.auth.signInWithPassword({ email, password: pw }) : await supabase.auth.signUp({ email, password: pw });
    if (r.error) setMsg(r.error.message);
    else if (mode === 'up' && !r.data.session) setMsg('Conta criada. Confirme pelo link enviado ao seu e-mail e depois entre.');
    setBusy(false);
  }
  return (
    <div className="center"><form className="card auth" onSubmit={go}>
      <div className="brand" style={{ color: 'var(--ink)', padding: '0 0 12px' }}><Logo />Lastro</div>
      <h1 style={{ fontSize: 28, marginBottom: 6 }}>{mode === 'in' ? 'Entrar' : 'Criar conta'}</h1>
      <p className="mute" style={{ marginTop: 0 }}>As finanças da casa, do dia a dia aos investimentos.</p>
      <div className="grid">
        <label className="f"><span>E-mail</span><input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" /></label>
        <label className="f"><span>Senha</span><input type="password" required minLength={6} value={pw} onChange={e => setPw(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {msg && <p className="err" style={{ margin: 0 }}>{msg}</p>}
        <button className="btn pri" disabled={busy}>{busy ? 'Aguarde…' : mode === 'in' ? 'Entrar' : 'Criar conta'}</button>
        <button type="button" className="btn ghost" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'Ainda não tenho conta' : 'Já tenho conta'}</button>
      </div>
    </form></div>
  );
}

function Household_({ session }: { session: Session }) {
  const [state, setState] = useState<{ hh: Household; members: Member[] } | null | undefined>(undefined);
  const load = async () => {
    const { data: mem } = await supabase.from('members').select('household_id').eq('user_id', session.user.id).limit(1);
    if (!mem?.length) return setState(null);
    const h = mem[0].household_id;
    const [{ data: hh }, { data: members }] = await Promise.all([
      supabase.from('households').select('*').eq('id', h).single(),
      supabase.from('members').select('*').eq('household_id', h),
    ]);
    setState({ hh: hh as Household, members: (members ?? []) as Member[] });
  };
  useEffect(() => { load(); }, [session.user.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state === undefined) return <div className="center mute">Carregando…</div>;
  if (state === null) return <Onboarding onDone={load} />;
  return <StoreProvider hh={state.hh} members={state.members} me={session.user.id}><Shell /></StoreProvider>;
}

function Onboarding({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState(''); const [house, setHouse] = useState('Casa Miraldi'); const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  async function create() { const r = await supabase.rpc('create_household', { p_name: house, p_display: name }); if (r.error) setErr(r.error.message); else onDone(); }
  async function join() { const r = await supabase.rpc('join_household', { p_code: code, p_display: name }); if (r.error) setErr(r.error.message); else onDone(); }
  return (
    <div className="center"><div className="card auth grid">
      <div className="brand" style={{ color: 'var(--ink)', padding: 0 }}><Logo />Lastro</div>
      <label className="f"><span>Seu nome</span><input value={name} onChange={e => setName(e.target.value)} placeholder="Felipe" /></label>
      <div className="card flat grid"><h3>Criar a casa</h3>
        <label className="f"><span>Nome da casa</span><input value={house} onChange={e => setHouse(e.target.value)} /></label>
        <button className="btn pri" onClick={create}>Criar</button></div>
      <div className="card flat grid"><h3>Entrar numa casa existente</h3>
        <label className="f"><span>Código de convite</span><input value={code} onChange={e => setCode(e.target.value)} placeholder="Ex.: 4F7A21C9" /></label>
        <button className="btn" onClick={join}>Entrar</button></div>
      {err && <p className="err">{err}</p>}
    </div></div>
  );
}

function Shell() {
  const s = useStore();
  const [draft, setDraft] = useState<TxDraft | null>(null);
  const [open, setOpen] = useState(false);
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [privacy, setPrivacy] = useState(() => pref('lastro-privacy') === '1');
  const [theme, setTheme] = useState(() => pref('lastro-theme') || 'auto');
  useEffect(() => { document.body.classList.toggle('privacy', privacy); savePref('lastro-privacy', privacy ? '1' : '0'); }, [privacy]);
  useEffect(() => { if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; savePref('lastro-theme', theme); }, [theme]);
  const ui: UI = { openTx: d => { setDraft(d ?? null); setOpen(true); }, month, setMonth, privacy, togglePrivacy: () => setPrivacy(p => !p), theme, cycleTheme: () => setTheme(t => t === 'auto' ? 'dark' : t === 'dark' ? 'light' : 'auto') };
  const myName = s.members.find(m => m.user_id === s.me)?.display_name;
  return (
    <UICtx.Provider value={ui}>
      <BrowserRouter>
        <div className="app">
          <nav className="rail" aria-label="Seções">
            <div className="brand"><Logo />Lastro</div>
            {NAV.map(n => <NavLink key={n.to} to={n.to} end={n.to === '/'}><Icon name={n.icon} />{n.label}</NavLink>)}
            <div className="foot"><span>{s.hh.name}{myName ? ` · ${myName}` : ''}</span><button onClick={() => supabase.auth.signOut()}>Sair</button></div>
          </nav>
          <main className="main">
            {s.error && <div className="note err" style={{ marginBottom: 12 }}>Erro ao carregar: {s.error} <button className="btn sm" onClick={s.reload}>Tentar de novo</button></div>}
            {s.loading && !s.data.transactions.length ? <div className="center mute">Abrindo seus dados…</div> :
              <Routes>
                <Route path="/" element={<Inicio />} />
                <Route path="/lancamentos" element={<Lancamentos />} />
                <Route path="/cartoes" element={<Cartoes />} />
                <Route path="/orcamento" element={<Orcamento />} />
                <Route path="/planejamento" element={<Planejamento />} />
                <Route path="/metas" element={<Metas />} />
                <Route path="/investimentos/*" element={<Investimentos />} />
                <Route path="/conciliar" element={<Conciliar />} />
                <Route path="/assistente" element={<Assistente />} />
                <Route path="/pendencias" element={<Pendencias />} />
                <Route path="/analises" element={<Analises />} />
                <Route path="/simuladores" element={<Simuladores />} />
                <Route path="/importar" element={<Importar />} />
                <Route path="/ajustes" element={<Ajustes />} />
                <Route path="/mais" element={<Mais nav={NAV} />} />
                <Route path="*" element={<Navigate to="/" />} />
              </Routes>}
          </main>
        </div>
        <nav className="bnav" aria-label="Seções">{BNAV.map(n => <NavLink key={n.to} to={n.to} end={n.to === '/'}><Icon name={n.icon} className="" />{n.label}</NavLink>)}</nav>
        <button className="fab" aria-label="Novo lançamento" title="Novo lançamento" onClick={() => ui.openTx()}>+</button>
        <TxForm open={open} draft={draft} onClose={() => setOpen(false)} />
      </BrowserRouter>
    </UICtx.Provider>
  );
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Lastro`; }, [title]);
  const ui = useContext(UICtx);
  return <><div className="top"><h1>{title}</h1>{actions}
    {ui && <span className="row" style={{ gap: 2 }}>
      <button className="ib" title={ui.privacy ? 'Mostrar valores' : 'Esconder valores'} aria-label={ui.privacy ? 'Mostrar valores' : 'Esconder valores'} onClick={ui.togglePrivacy}><Icon name={ui.privacy ? 'eyeoff' : 'eye'} /></button>
      <button className="ib" title={`Tema: ${ui.theme === 'auto' ? 'automático' : ui.theme === 'dark' ? 'escuro' : 'claro'}`} aria-label="Alternar tema" onClick={ui.cycleTheme}><Icon name={ui.theme === 'dark' ? 'moon' : ui.theme === 'light' ? 'sun' : 'auto'} /></button>
    </span>}
  </div>{children}</>;
}

function pref(k: string) { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } }
function savePref(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* sem storage */ } }
