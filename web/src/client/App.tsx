import { BrowserRouter, Navigate, Route, Routes } from 'react-router';

import { AuthGate, AuthProvider, useMe } from './auth';
import Layout from './components/Layout';
import AccountPage from './pages/AccountPage';
import AddPage from './pages/AddPage';
import ImportPage from './pages/ImportPage';
import LoginPage from './pages/LoginPage';
import RecipeDetailPage from './pages/RecipeDetailPage';
import RecipeEditorPage from './pages/RecipeEditorPage';
import RecipeListPage from './pages/RecipeListPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import SharedPage from './pages/SharedPage';
import UsersPage from './pages/UsersPage';

function AdminOnly({ children }: { children: React.ReactNode }) {
  const { me } = useMe();
  return me?.isAdmin ? <>{children}</> : <Navigate to="/" replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/prihlasenie" element={<LoginPage />} />
      <Route path="/nove-heslo/:token" element={<ResetPasswordPage />} />
      <Route
        element={
          <AuthGate>
            <Layout />
          </AuthGate>
        }
      >
        <Route path="/" element={<RecipeListPage />} />
        <Route path="/recept/:id" element={<RecipeDetailPage />} />
        <Route path="/recept/:id/upravit" element={<RecipeEditorPage />} />
        <Route path="/novy" element={<RecipeEditorPage />} />
        <Route path="/pridat" element={<AddPage />} />
        <Route path="/citam" element={<ImportPage />} />
        <Route path="/zdielane" element={<SharedPage />} />
        <Route path="/kategorie" element={<Navigate to="/" replace />} />
        <Route path="/ucet" element={<AccountPage />} />
        <Route
          path="/pouzivatelia"
          element={
            <AdminOnly>
              <UsersPage />
            </AdminOnly>
          }
        />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
