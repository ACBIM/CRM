import type { PropsWithChildren } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import type { UserRole } from '@/lib/types';
import { useAuth } from './AuthProvider';

export function RequireAuth({ children }: PropsWithChildren) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <p>Chargement...</p>;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <>{children}</>;
}

export function RequireRole({
  roles,
  children,
  redirectTo,
}: PropsWithChildren<{
  roles: UserRole[];
  redirectTo?: string;
}>) {
  const { user } = useAuth();

  if (!user) {
    return null;
  }

  if (!roles.includes(user.role)) {
    return redirectTo ? <Navigate to={redirectTo} replace /> : <p>Acces refuse.</p>;
  }

  return <>{children}</>;
}
