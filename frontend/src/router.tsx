import { Navigate, useRoutes } from 'react-router-dom';

import { AppLayout } from './components/layout/AppLayout';
import { RequireAuth, RequireRole } from './modules/auth/AuthGuards';
import { CatalogPage } from './pages/CatalogPage';
import { DashboardPage } from './pages/DashboardPage';
import { EstimateEditorPage } from './pages/EstimateEditorPage';
import { EstimatesPage } from './pages/EstimatesPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { LoginPage } from './pages/LoginPage';
import { OrdersPage } from './pages/OrdersPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { OrganizationDetailPage } from './pages/OrganizationDetailPage';
import { SettingsPage } from './pages/SettingsPage';
import { TasksPage } from './pages/TasksPage';
import { UsersPage } from './pages/UsersPage';

export function AppRoutes() {
  return useRoutes([
    { path: '/login', element: <LoginPage /> },
    {
      element: (
        <RequireAuth>
          <AppLayout />
        </RequireAuth>
      ),
      children: [
        {
          path: '/',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <DashboardPage />
            </RequireRole>
          ),
        },
        {
          path: '/organizations',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <OrganizationsPage />
            </RequireRole>
          ),
        },
        {
          path: '/organizations/:id',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <OrganizationDetailPage />
            </RequireRole>
          ),
        },
        {
          path: '/estimates',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <EstimatesPage />
            </RequireRole>
          ),
        },
        {
          path: '/estimates/new',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <EstimateEditorPage />
            </RequireRole>
          ),
        },
        {
          path: '/estimates/:id/edit',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <EstimateEditorPage />
            </RequireRole>
          ),
        },
        {
          path: '/catalog',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <CatalogPage />
            </RequireRole>
          ),
        },
        {
          path: '/orders',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <OrdersPage />
            </RequireRole>
          ),
        },
        {
          path: '/tasks',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL', 'LECTURE']}>
              <TasksPage />
            </RequireRole>
          ),
        },
        {
          path: '/invoices',
          element: (
            <RequireRole roles={['ADMIN', 'COMMERCIAL']} redirectTo="/tasks">
              <InvoicesPage />
            </RequireRole>
          ),
        },
        {
          path: '/users',
          element: (
            <RequireRole roles={['ADMIN']}>
              <UsersPage />
            </RequireRole>
          ),
        },
        {
          path: '/settings',
          element: (
            <RequireRole roles={['ADMIN']}>
              <SettingsPage />
            </RequireRole>
          ),
        },
      ],
    },
    { path: '*', element: <Navigate to="/" replace /> },
  ]);
}
