import { NavLink } from 'react-router-dom';
import { Page } from '../App';
import { Icon } from '../components/ui';
import { supabase } from '../lib/supabase';

export default function Mais({ nav }: { nav: { to: string; label: string; icon: string }[] }) {
  return (
    <Page title="Mais">
      <div className="card">
        {nav.map(n => <NavLink key={n.to} to={n.to} end={n.to === '/'} className="tx" style={{ gridTemplateColumns: '40px 1fr', textDecoration: 'none', color: 'inherit' }}>
          <span className="ic"><Icon name={n.icon} /></span><span className="t">{n.label}</span>
        </NavLink>)}
        <button className="tx" style={{ gridTemplateColumns: '40px 1fr' }} onClick={() => supabase.auth.signOut()}><span className="ic">⎋</span><span className="t">Sair</span></button>
      </div>
    </Page>
  );
}
