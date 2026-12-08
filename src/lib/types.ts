import type { ISODate } from './util';
import type { AssetClass, Bucket } from './import/b3';

export type Kind = 'D' | 'R' | 'T';

export interface Household { id: string; name: string; join_code: string }
export interface Member { household_id: string; user_id: string; display_name: string; role: 'owner' | 'member' }

export interface Account { id: string; household_id: string; name: string; kind: string; initial_balance: number; initial_date: ISODate | null; color: string | null; archived: boolean }
export interface Card { id: string; household_id: string; name: string; closing_day: number; due_day: number; credit_limit: number | null; pay_account_id: string | null; holder: string | null; color: string | null; archived: boolean }
export interface Category { id: string; household_id: string; parent_id: string | null; name: string; kind: Kind; color: string | null; archived: boolean }

export interface Tx {
  id: string; household_id: string; kind: Kind;
  date: ISODate; eff_date: ISODate; amount: number; description: string;
  category_id: string | null; account_id: string | null; card_id: string | null;
  status: 'P' | 'C'; series_id: string | null; inst_n: number | null; inst_of: number | null;
  recurring: boolean; note: string | null; bank_text: string | null; import_key: string | null;
  created_by: string | null; created_at?: string; updated_at?: string;
}

export interface Budget { household_id: string; category_id: string; amount: number }
export interface Goal { id: string; household_id: string; name: string; target: number; deadline: ISODate | null; color: string | null; done: boolean }
export interface GoalEntry { id: string; household_id: string; goal_id: string; date: ISODate; amount: number; note: string | null }
export interface Rule { id: string; household_id: string; pattern: string; rename_to: string | null; category_id: string | null }
export interface Note { id: string; household_id: string; month: ISODate | null; body: string; created_by: string | null; created_at: string }

export interface Asset {
  id: string; household_id: string; ticker: string; name: string | null; class: AssetClass; bucket: Bucket; currency: string;
  broker: string | null; owner: string | null; target_weight: number | null; quote_source: 'brapi' | 'manual';
  price: number | null; price_at: string | null; index_rate: string | null; maturity: ISODate | null; archived: boolean;
}
export interface InvOp {
  id: string; household_id: string; asset_id: string; date: ISODate; kind: 'C' | 'V' | 'P' | 'B' | 'S' | 'A';
  qty: number; price: number; fees: number; amount: number; subkind: string | null; note: string | null; import_key: string | null;
}
export interface InvSettings { household_id: string; targets: Record<Bucket, number>; benchmark: string }
export interface InvSnapshot { household_id: string; month: ISODate; market: number; invested: number; by_bucket: Record<string, number> | null }

export type { AssetClass, Bucket };
