import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { authApi } from './services/auth-api';
import { useAuthStore } from './stores/auth-store';
import AppLayout from './components/layout/app-layout';

const Dashboard = lazy(() => import('./pages/dashboard'));
const Economy = lazy(() => import('./pages/economy'));
const Fines = lazy(() => import('./pages/fines'));
const Login = lazy(() => import('./pages/login'));
const Operators = lazy(() => import('./pages/operators'));
const Players = lazy(() => import('./pages/players'));
const Register = lazy(() => import('./pages/register'));
const Resources = lazy(() => import('./pages/resources'));

function PageLoader() {
  return (
    <div className="flex min-h-[60vh] w-full items-center justify-center bg-bg0 p-6 font-mono text-xs uppercase tracking-wider text-ink-dim">
      Carregando módulo de telemetria…
    </div>
  );
}

export function App() {
  const { isAuthenticated, isDemoMode, token, user, setUser } = useAuthStore();

  useEffect(() => {
    if (!isAuthenticated || isDemoMode || !token) {
      return;
    }
    let cancelled = false;
    void authApi
      .me()
      .then((freshUser) => {
        if (!cancelled && freshUser) {
          setUser(freshUser);
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isDemoMode, token, setUser]);

  if (!isAuthenticated) {
    return (
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <AppLayout>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/players" element={<Players />} />
          <Route path="/economy" element={<Economy />} />
          <Route path="/fines" element={<Fines />} />
          <Route path="/resources" element={<Resources />} />
          <Route
            path="/operators"
            element={user?.role === 'ADMIN' ? <Operators /> : <Navigate to="/" replace />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}

export default App;
