import { useEffect, useRef, useState } from 'react';
import { Page } from '../App';
import { useStore } from '../lib/store';
import { ask, dictation } from '../lib/assistant';

type Msg = { role: 'user' | 'assistant'; content: string };
const SUGG = ['Quanto ainda posso gastar em Alimentação este mês?', 'Como está a fatura do cartão?', 'Quanto gastei nos últimos 7 dias?', 'Quais contas vencem nos próximos 15 dias?', 'Em que categoria estou acima da média?', 'Como está minha carteira por classe?'];

export default function Assistente() {
  const s = useStore();
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem('lastro-chat') ?? '[]'); } catch { return []; } });
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [mic, setMic] = useState<{ stop: () => void } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { try { sessionStorage.setItem('lastro-chat', JSON.stringify(msgs.slice(-30))); } catch { /* sem storage */ } end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    const history = msgs; setMsgs([...msgs, { role: 'user', content: text }]); setQ(''); setBusy(true);
    try { const a = await ask(text, history, s.data, s.cat); setMsgs(m => [...m, { role: 'assistant', content: a }]); }
    catch (e: any) { setMsgs(m => [...m, { role: 'assistant', content: `Erro: ${e.message}` }]); }
    setBusy(false);
  }
  return (
    <Page title="Assistente" actions={msgs.length ? <button className="btn sm" onClick={() => setMsgs([])}>Nova conversa</button> : undefined}>
      <div className="card" style={{ maxWidth: 820 }}>
        {!msgs.length && <><p className="mute" style={{ marginTop: 0 }}>Pergunte sobre orçamento, faturas, contas a pagar, gastos e carteira. As respostas usam só os dados do Lastro.</p>
          <div className="row">{SUGG.map(x => <button key={x} className="btn sm" onClick={() => send(x)}>{x}</button>)}</div></>}
        <div className="grid" style={{ gap: 10, marginTop: 8 }}>
          {msgs.map((m, i) => <div key={i} style={{ justifySelf: m.role === 'user' ? 'end' : 'start', maxWidth: '88%', background: m.role === 'user' ? 'var(--ink)' : 'var(--panel2)', color: m.role === 'user' ? 'var(--bg)' : 'var(--ink)', padding: '10px 14px', borderRadius: 14, whiteSpace: 'pre-wrap' }}>{m.content}</div>)}
          {busy && <div className="mute small">Pensando…</div>}
          <div ref={end} />
        </div>
        <form className="row" style={{ marginTop: 14 }} onSubmit={e => { e.preventDefault(); send(q); }}>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Pergunte algo…" aria-label="Pergunta" style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={() => { if (mic) return mic.stop(); const d = dictation(t => setQ(t), () => setMic(null)); if (d) setMic(d); }}>{mic ? 'Parar' : 'Falar'}</button>
          <button className="btn pri" disabled={busy || !q.trim()}>Enviar</button>
        </form>
      </div>
    </Page>
  );
}
