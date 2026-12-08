import { useStore } from '../lib/store';
import type { Tx } from '../lib/types';
import { fmtDay } from '../lib/util';
import { useUI } from '../App';
import { catLabel, initials, Money } from './ui';

export function TxRow({ t, showDate }: { t: Tx; showDate?: boolean }) {
  const { cat, card, acc, members } = useStore();
  const { openTx } = useUI();
  const c = t.category_id ? cat.get(t.category_id) : undefined;
  const root = c?.parent_id ? cat.get(c.parent_id) : c;
  const who = members.length > 1 ? members.find(m => m.user_id === t.created_by)?.display_name : undefined;
  const meta = [
    showDate ? fmtDay(t.date) : null,
    t.kind === 'T' ? 'Transferência' : catLabel(t.category_id, cat),
    t.card_id ? card.get(t.card_id)?.name : acc.get(t.account_id ?? '')?.name,
    t.inst_of ? `${t.inst_n}/${t.inst_of}` : null,
    who,
  ].filter(Boolean).join(' · ');
  return (
    <button className="tx" onClick={() => openTx(t)}>
      <span className="ic" style={root?.color ? { background: root.color, color: '#fff' } : undefined}>{initials(root?.name ?? t.description)}</span>
      <span style={{ minWidth: 0 }}>
        <span className="t" style={{ display: 'block' }}>{t.description}{t.recurring && <span className="chip" style={{ marginLeft: 6 }}>recorrente</span>}</span>
        <span className="s" style={{ display: 'block' }}>{meta}</span>
      </span>
      <span className="a">
        <Money v={t.amount} sign />
        {t.status === 'P' && <div><span className="chip p">pendente</span></div>}
      </span>
    </button>
  );
}
