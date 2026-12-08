import type { Tx } from './types';
import { catLabel } from '../components/ui';
import type { Account, Card, Category } from './types';

/** Exporta no mesmo layout do Meu Planner (permite voltar ou levar para outro app) */
export async function exportXlsx(list: Tx[], ctx: { cat: Map<string, Category>; acc: Map<string, Account>; card: Map<string, Card> }, filename: string) {
  const rows = list.map(t => {
    const c = t.category_id ? ctx.cat.get(t.category_id) : undefined;
    const root = c?.parent_id ? ctx.cat.get(c.parent_id) : c;
    const suffix = t.inst_of ? `; Gasto Parcelado - Parcela ${t.inst_n}/${t.inst_of}` : t.recurring ? `; ${t.amount >= 0 ? 'Receita' : 'Gasto'} Recorrente` : '';
    return {
      'Data do evento': toDate(t.date), 'Data de efetivação': toDate(t.eff_date),
      Categoria: root?.name ?? (t.kind === 'T' ? 'Transferência' : ''), Subcategoria: c?.parent_id ? c.name : '',
      'Conta': ctx.acc.get(t.account_id ?? '')?.name ?? '', 'Cartão de crédito': ctx.card.get(t.card_id ?? '')?.name ?? '',
      Descrição: t.description + suffix, Valor: t.amount, Status: t.status === 'C' ? 'Concluído' : 'Pendente',
      'Categoria completa': catLabel(t.category_id, ctx.cat), Observação: t.note ?? '',
    };
  });
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true });
  ws['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 20 }, { wch: 22 }, { wch: 24 }, { wch: 24 }, { wch: 50 }, { wch: 12 }, { wch: 11 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Lançamentos');
  XLSX.writeFile(wb, filename);
}

function toDate(iso: string) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
