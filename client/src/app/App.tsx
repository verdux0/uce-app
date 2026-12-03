import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AuthProvider, useAuth } from './AuthContext';
import { Layout } from './Layout';
import { ToastProvider } from '../components/Toast';
import { Loading } from '../components/ui';
import { AuthLayout } from '../modules/auth/AuthLayout';
import { LoginPage } from '../modules/auth/LoginPage';
import { RegisterPage } from '../modules/auth/RegisterPage';
import { ForgotPasswordPage, ResetPasswordPage } from '../modules/auth/PasswordPages';
import { VerifyEmailPage } from '../modules/auth/VerifyEmailPage';
import { HomePage } from '../modules/dashboard/HomePage';
import { TablesPage } from '../modules/tables/TablesPage';
import { TableDetailPage } from '../modules/tables/TableDetailPage';
import { TableFormPage } from '../modules/tables/TableFormPage';
import { AttendeesPage } from '../modules/tables/AttendeesPage';
import { AccountPage } from '../modules/account/AccountPage';
import { ContactPage } from '../modules/contact/ContactPage';
import { MenuPage } from '../modules/menu/MenuPage';
import { EventsPage } from '../modules/events/EventsPage';
import { EventDetailPage, EventFormPage } from '../modules/events/EventFormPage';
import { LibraryPage } from '../modules/library/LibraryPage';
import { DocumentFormPage } from '../modules/library/DocumentFormPage';
import { DataExplorerPage } from '../modules/admin/DataExplorerPage';
import { AdminPage, RolesPage, UsersPage } from '../modules/admin/AdminPage';
import { PeoplePage, PersonDetailPage } from '../modules/admin/PeoplePages';
import { CampaignEditPage, CampaignsPage, SignatureDetailPage, SignaturesPage } from '../modules/admin/SignaturePages';
import { CatalogPage, ProductEditPage, SettingsPage } from '../modules/admin/CatalogPages';
import { ADMIN_PERMISSIONS } from '../modules/admin/api';
import { UserDetailPage } from '../modules/admin/UserDetailPage';
import { RoleEditPage } from '../modules/admin/RoleEditPage';
import { SecurityLogPage } from '../modules/security/SecurityLogPage';
import { NotFoundPage } from './NotFoundPage';
import { PersonToolPage } from '../modules/tools/PersonToolPage';
import { SignatureToolPage } from '../modules/tools/SignatureToolPage';
import { SaleToolPage } from '../modules/tools/SaleToolPage';
import { PropagandaToolPage } from '../modules/tools/PropagandaToolPage';

/** Rutas que necesitan sesión. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/entrar" replace state={{ from: location.pathname }} />;
  return children;
}

/** Oculta una sección si no hay permiso (el servidor la protege igualmente). */
function RequirePermission({ anyOf, children }: { anyOf: string[]; children?: ReactNode }) {
  const { can } = useAuth();
  return anyOf.some(can) ? (children ?? <Outlet />) : <NotFoundPage />;
}

/** Las pantallas de acceso no tienen sentido con sesión iniciada. */
function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user ? <Navigate to="/" replace /> : children;
}

export function App() {
  return (
    // En GitHub Pages la app vive en /<repo>/: BASE_URL lo indica Vite al compilar.
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/entrar" element={<GuestOnly><LoginPage /></GuestOnly>} />
              <Route path="/registro" element={<GuestOnly><RegisterPage /></GuestOnly>} />
              <Route path="/recuperar" element={<ForgotPasswordPage />} />
              <Route path="/restablecer" element={<ResetPasswordPage />} />
              <Route path="/verificar" element={<VerifyEmailPage />} />
            </Route>

            <Route element={<RequireAuth><Layout /></RequireAuth>}>
              <Route index element={<HomePage />} />
              {/* Mesas: solo militantes o con permiso, también entrando por URL (el servidor lo exige igualmente). */}
              <Route element={<RequirePermission anyOf={['tables.view']} />}>
                <Route path="mesas" element={<TablesPage scope="current" />} />
                <Route path="mesas/finalizadas" element={<TablesPage scope="finished" />} />
                <Route path="mesas/nueva" element={<RequirePermission anyOf={['tables.create']}><TableFormPage /></RequirePermission>} />
                <Route path="mesas/:id" element={<TableDetailPage />} />
                <Route path="mesas/:id/editar" element={<RequirePermission anyOf={['tables.edit', 'tables.manage']}><TableFormPage /></RequirePermission>} />
                <Route path="mesas/:id/asistentes" element={<RequirePermission anyOf={['tables.attendees.view']}><AttendeesPage /></RequirePermission>} />
                <Route path="mesas/:id/persona" element={<PersonToolPage />} />
                <Route path="mesas/:id/firma" element={<SignatureToolPage />} />
                <Route path="mesas/:id/venta" element={<SaleToolPage />} />
                <Route path="mesas/:id/propaganda" element={<PropagandaToolPage />} />
              </Route>
              <Route path="eventos" element={<EventsPage />} />
              <Route path="eventos/nuevo" element={<RequirePermission anyOf={['events.create', 'events.edit']}><EventFormPage /></RequirePermission>} />
              <Route path="eventos/:id" element={<EventDetailPage />} />
              <Route path="eventos/:id/editar" element={<RequirePermission anyOf={['events.create', 'events.edit']}><EventFormPage /></RequirePermission>} />
              <Route path="biblioteca" element={<LibraryPage />} />
              <Route path="biblioteca/nuevo" element={<RequirePermission anyOf={['documents.manage']}><DocumentFormPage /></RequirePermission>} />
              <Route path="biblioteca/:id/editar" element={<RequirePermission anyOf={['documents.manage']}><DocumentFormPage /></RequirePermission>} />
              <Route path="menu" element={<MenuPage />} />
              <Route path="cuenta" element={<AccountPage />} />
              <Route path="contacto" element={<ContactPage />} />
              <Route path="admin" element={<RequirePermission anyOf={ADMIN_PERMISSIONS}><AdminPage /></RequirePermission>} />
              <Route path="admin/usuarios" element={<RequirePermission anyOf={['users.view']}><UsersPage /></RequirePermission>} />
              <Route path="admin/usuarios/:id" element={<RequirePermission anyOf={['users.view']}><UserDetailPage /></RequirePermission>} />
              <Route path="admin/roles" element={<RequirePermission anyOf={['users.view']}><RolesPage /></RequirePermission>} />
              <Route path="admin/roles/:id" element={<RequirePermission anyOf={['users.manage']}><RoleEditPage /></RequirePermission>} />
              <Route path="admin/personas" element={<RequirePermission anyOf={['people.view']}><PeoplePage /></RequirePermission>} />
              <Route path="admin/personas/:id" element={<RequirePermission anyOf={['people.view']}><PersonDetailPage /></RequirePermission>} />
              <Route path="admin/firmas" element={<RequirePermission anyOf={['signatures.view']}><SignaturesPage /></RequirePermission>} />
              <Route path="admin/firmas/:id" element={<RequirePermission anyOf={['signatures.view']}><SignatureDetailPage /></RequirePermission>} />
              <Route path="admin/campanas" element={<RequirePermission anyOf={['signatures.manage']}><CampaignsPage /></RequirePermission>} />
              <Route path="admin/campanas/:id" element={<RequirePermission anyOf={['signatures.manage']}><CampaignEditPage /></RequirePermission>} />
              <Route path="admin/catalogo" element={<RequirePermission anyOf={['sales.manage']}><CatalogPage /></RequirePermission>} />
              <Route path="admin/catalogo/:id" element={<RequirePermission anyOf={['sales.manage']}><ProductEditPage /></RequirePermission>} />
              <Route path="admin/datos" element={<RequirePermission anyOf={['data.explore']}><DataExplorerPage /></RequirePermission>} />
              <Route path="admin/ajustes" element={<RequirePermission anyOf={['settings.manage']}><SettingsPage /></RequirePermission>} />
              <Route path="seguridad" element={<RequirePermission anyOf={['security.view']}><SecurityLogPage /></RequirePermission>} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
