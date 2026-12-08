// Assistente com IA (Claude): interpreta lançamentos por texto/voz/foto e responde perguntas sobre as finanças.
// POST /api/assistant  { mode: 'parse' | 'chat', text?, image?: { data: base64, type }, context, history? }
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser } from './_auth.js';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(501).json({ error: 'Assistente desligado: configure ANTHROPIC_API_KEY na Vercel.' });
  const user = await requireUser(req);
  if (!user) return res.status(401).json({ error: 'não autenticado' });

  const { mode, text = '', image, context = {}, history = [] } = (req.body ?? {}) as any;
  const today = context.today ?? new Date().toISOString().slice(0, 10);

  let system: string;
  const content: any[] = [];
  if (mode === 'parse') {
    system = `Você transforma a mensagem ou a foto de um comprovante/nota fiscal em UM lançamento financeiro de uma família brasileira.
Hoje é ${today}. Responda SOMENTE com JSON válido, sem texto antes ou depois, no formato:
{"kind":"D"|"R","amount":number positivo,"date":"YYYY-MM-DD","description":"estabelecimento ou descrição curta em MAIÚSCULAS","category_id":string|null,"card_id":string|null,"account_id":string|null,"installments":number|null,"note":string|null,"confidence":"alta"|"media"|"baixa"}
Regras: "ontem", "sexta" etc. são relativos a hoje. "no crédito"/"no cartão X" → card_id do cartão mais parecido; "débito", "pix", "dinheiro" → card_id null e account_id da conta mais provável. "em 3x" → installments 3 e amount = valor total.
Em nota fiscal use o valor total pago e a data da compra. Escolha category_id somente entre as categorias fornecidas (prefira subcategorias); se nenhuma servir, null.
Categorias, contas e cartões disponíveis:\n${JSON.stringify({ categories: context.categories, accounts: context.accounts, cards: context.cards, examples: context.examples })}`;
  } else {
    system = `Você é o assistente financeiro do app Lastro, da família do usuário. Responda em português do Brasil, direto e curto (até 6 linhas, listas quando ajudar), com valores em R$.
Use SOMENTE os dados abaixo; se a resposta não estiver neles, diga o que falta. Não invente números. Não dê recomendação de compra ou venda de ativos específicos.
Hoje é ${today}. Dados:\n${JSON.stringify(context)}`;
  }
  if (image?.data) content.push({ type: 'image', source: { type: 'base64', media_type: image.type || 'image/jpeg', data: image.data } });
  content.push({ type: 'text', text: text || 'Leia o comprovante.' });

  const messages = mode === 'chat'
    ? [...(history as any[]).slice(-10).map((m: any) => ({ role: m.role, content: String(m.content) })), { role: 'user', content }]
    : [{ role: 'user', content }];

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: mode === 'parse' ? 400 : 900, system, messages }),
  });
  const j: any = await r.json();
  if (!r.ok) return res.status(502).json({ error: j?.error?.message ?? 'falha na IA' });
  const out = (j.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('').trim();
  if (mode === 'parse') {
    const m = out.match(/\{[\s\S]*\}/);
    try { return res.status(200).json({ tx: JSON.parse(m ? m[0] : out) }); }
    catch { return res.status(200).json({ error: 'Não consegui entender. Tente escrever valor e local, ex.: "45,90 Armazém Urbano no débito".' }); }
  }
  return res.status(200).json({ answer: out });
}

export const config = { api: { bodyParser: { sizeLimit: '8mb' } } };
