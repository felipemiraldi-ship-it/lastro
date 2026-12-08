import type { ISODate } from '../util';

/** Lançamento normalizado vindo de qualquer importador, antes de virar linha no banco. */
export interface ImportedTx {
  date: ISODate;            // data do evento
  eff_date?: ISODate;       // efetivação (se o arquivo informar)
  amount: number;           // negativo = saída
  description: string;
  bank_text?: string;       // texto original do banco
  kind?: 'D' | 'R' | 'T';
  category?: string;        // nome da categoria
  subcategory?: string;
  category_id?: string;     // categoria já resolvida (sugestão por regra)
  account?: string;         // nome da conta
  card?: string;            // nome do cartão
  holder?: string;          // titular / final do cartão (faturas)
  status?: 'P' | 'C';
  inst_n?: number; inst_of?: number;
  recurring?: boolean;
  section?: string;         // seção da fatura (Parcelamentos, Despesas, Créditos)
  import_key: string;
}

export interface ImportedOp {
  ticker: string;
  name?: string;
  date: ISODate;
  kind: 'C' | 'V' | 'P' | 'B' | 'S' | 'A';
  subkind?: string;
  qty: number;
  price: number;
  amount: number;
  broker?: string;
  import_key: string;
}
