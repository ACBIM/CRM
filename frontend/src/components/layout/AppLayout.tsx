import { NavLink, Outlet } from 'react-router-dom';
import type { PropsWithChildren } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/modules/auth/AuthProvider';
import { ApiClient } from '@/lib/api';
import './AppLayout.css';

const baseNavigation = [
  { label: 'Tableau de bord', to: '/' },
  { label: 'Organisations', to: '/organizations' },
  { label: 'Devis', to: '/estimates' },
  { label: 'Commandes', to: '/orders' },
  { label: 'Taches', to: '/tasks' },
  { label: 'Factures', to: '/invoices' },
  { label: 'Catalogue', to: '/catalog' },
];

const adminNavigation = [
  { label: 'Utilisateurs', to: '/users' },
  { label: 'Parametres', to: '/settings' },
];

const formatRole = (role: string) => {
  const map: Record<string, string> = {
    ADMIN: 'Admin',
    COMMERCIAL: 'Commercial',
    LECTURE: 'Lecture',
  };
  return map[role] ?? role;
};

export function AppLayout({ children }: PropsWithChildren) {
  const { user, logout } = useAuth();
  const content = children ?? <Outlet />;
  const { data: publicSettings } = useQuery({
    queryKey: ['settings-public'],
    queryFn: () => ApiClient.getCompanySettingsPublic(),
    enabled: Boolean(user),
  });
  const logoSrc = publicSettings?.logoDataUrl ?? '';
  const logoWidthMm = publicSettings?.logoWidthMm ?? 40;

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="app-sidebar-brand">
          {logoSrc ? (
            <img
              src={logoSrc}
              alt="Logo ACBIM"
              className="app-sidebar-logo"
              style={{ width: `${logoWidthMm}mm` }}
            />
          ) : null}
          <div className="app-sidebar-title">ACBIM CRM</div>
        </div>
        <nav>
          {(user?.role === 'LECTURE'
            ? baseNavigation.filter((item) => item.to === '/tasks')
            : [...baseNavigation, ...(user?.role === 'ADMIN' ? adminNavigation : [])]
          ).map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        {user ? (
          <div className="app-sidebar-footer">
            <div className="app-user-name">
              {user.firstName} {user.lastName}
            </div>
            <div className="app-user-role">{formatRole(user.role)}</div>
            <button type="button" className="app-logout" onClick={logout}>
              Deconnexion
            </button>
          </div>
        ) : null}
      </aside>
      <main className="app-content">{content}</main>
    </div>
  );
}
