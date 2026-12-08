// Vercel Cron (segunda, 8h de Brasília): e-mail semanal com contas a vencer, atrasadas e alertas de orçamento.
// Requer SUPABASE_SERVICE_ROLE_KEY e RESEND_API_KEY (e opcionalmente MAIL_FROM).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const iso = (d: Date) => d.toISOString().slice(0, 10);
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).end();
  const url = process.env.VITE_SUPABASE_URL, service = process.env.SUPABASE_SERVICE_ROLE_KEY, resend = process.env.RESEND_API_KEY;
  if (!url || !service || !resend) return res.status(501).json({ error: 'configure SUPABASE_SERVICE_ROLE_KEY e RESEND_API_KEY' });
  const db = createClient(url, service, { auth: { persistSession: false } });
  const now = new Date(Date.now() - 3 * 3600e3); // horário de Brasília
  const today = iso(now), in7 = iso(new Date(now.getTime() + 7 * 86400e3));
  const month = today.slice(0, 7);
  const { data: houses } = await db.from('households').select('id,name,notify_email');
  let sent = 0;
  for (const h of houses ?? []) {
    if (h.notify_email === false) continue;
    const [{ data: due }, { data: budgets }, { data: monthTx }, { data: cats }, { data: members }] = await Promise.all([
      db.from('transactions').select('description,amount,eff_date,card_id').eq('household_id', h.id).eq('status', 'P').lte('eff_date', in7).is('card_id', null).order('eff_date'),
      db.from('budgets').select('category_id,amount').eq('household_id', h.id),
      db.from('transactions').select('amount,category_id,kind').eq('household_id', h.id).gte('eff_date', `${month}-01`).lte('eff_date', `${month}-31`),
      db.from('categories').select('id,name,parent_id').eq('household_id', h.id),
      db.from('members').select('user_id').eq('household_id', h.id),
    ]);
    const root = new Map<string, string>(); const name = new Map<string, string>();
    for (const c of cats ?? []) { name.set(c.id, c.name); root.set(c.id, c.parent_id ?? c.id); }
    const spent = new Map<string, number>();
    for (const t of monthTx ?? []) if (t.kind === 'D' && t.category_id) { const r = root.get(t.category_id)!; spent.set(r, (spent.get(r) ?? 0) - Number(t.amount)); }
    const alerts = (budgets ?? []).map(b => ({ name: name.get(b.category_id) ?? '?', plan: Number(b.amount), real: spent.get(b.category_id) ?? 0 })).filter(b => b.real >= b.plan * 0.95);
    if (!due?.length && !alerts.length) continue;
    const overdue = (due ?? []).filter(t => t.eff_date < today);
    const html = `<div style="font-family:Inter,Arial,sans-serif;color:#06222e">
      <h2 style="margin:0 0 8px">Lastro · semana de ${today.split('-').reverse().join('/')}</h2>
      ${overdue.length ? `<p style="color:#c8175a"><b>${overdue.length} conta(s) atrasada(s)</b></p>` : ''}
      ${due?.length ? `<h3>Contas a vencer nos próximos 7 dias</h3><table cellpadding="6">${due.map(t => `<tr><td>${t.eff_date.split('-').reverse().slice(0, 2).join('/')}</td><td>${esc(t.description)}</td><td align="right">${brl(Number(t.amount))}</td></tr>`).join('')}</table>` : ''}
      ${alerts.length ? `<h3>Orçamento</h3><ul>${alerts.map(a => `<li><b>${esc(a.name)}</b>: ${brl(a.real)} de ${brl(a.plan)} (${Math.round(a.real / a.plan * 100)}%)</li>`).join('')}</ul>` : ''}
    </div>`;
    for (const m of members ?? []) {
      const { data: u } = await db.auth.admin.getUserById(m.user_id);
      if (!u?.user?.email) continue;
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.MAIL_FROM || 'Lastro <onboarding@resend.dev>', to: u.user.email, subject: `Lastro: ${due?.length ?? 0} contas na semana${alerts.length ? ` · ${alerts.length} alerta(s) de orçamento` : ''}`, html }),
      });
      if (r.ok) sent++;
    }
  }
  return res.status(200).json({ sent });
}
