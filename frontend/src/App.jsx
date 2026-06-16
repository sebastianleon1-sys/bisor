import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./context/useAuth";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import ObrasPage from "./pages/ObrasPage";
import AppLayout from "./layouts/AppLayout";
import ObraDetallePage from "./pages/ObraDetallePage";
import CalleDetallePage from "./pages/CalleDetallePage";
import PlanillaDetallePage from "./pages/PlanillaDetallePage";
import MaquinariaCalendarioPage from "./pages/MaquinariaCalendarioPage";
import TrabajadorCalendarioPage from "./pages/TrabajadorCalendarioPage";
import DatosBasePage from "./pages/DatosBasePage";
import PapeleraPage from "./pages/PapeleraPage";
import CostosPage from "./pages/CostosPage";
import CarcheckerPage from "./pages/CarcheckerPage";
import AdminPerfilPage from "./pages/AdminPerfilPage";
import ErrorBoundary from "./components/ErrorBoundary";
import { esCarchecker } from "./utils/permisos";

function ProtectedRoute({ children }) {
  const { autenticado, cargandoAuth } = useAuth();

  if (cargandoAuth) {
    return <div className="loading-screen">Cargando...</div>;
  }

  if (!autenticado) {
    return <Navigate to="/login" replace />;
  }

  return <ErrorBoundary resetKey={window.location.pathname}>{children}</ErrorBoundary>;
}

function PublicRoute({ children }) {
  const { autenticado, cargandoAuth, usuario } = useAuth();

  if (cargandoAuth) {
    return <div className="loading-screen">Cargando...</div>;
  }

  if (autenticado) {
    return <Navigate to={esCarchecker(usuario) ? "/carchecker" : "/dashboard"} replace />;
  }

  return children;
}

function DashboardRoute() {
  const { usuario } = useAuth();
  return esCarchecker(usuario) ? (
    <Navigate to="/carchecker" replace />
  ) : (
    <DashboardPage />
  );
}

function CarcheckerRoute() {
  const { usuario } = useAuth();
  return esCarchecker(usuario) ? (
    <CarcheckerPage />
  ) : (
    <Navigate to="/dashboard" replace />
  );
}

function OperacionRoute({ children }) {
  const { usuario } = useAuth();
  return esCarchecker(usuario) ? <Navigate to="/carchecker" replace /> : children;
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicRoute>
            <LoginPage />
          </PublicRoute>
        }
      />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardRoute />} />
        <Route path="carchecker" element={<CarcheckerRoute />} />
        <Route
          path="obras"
          element={
            <OperacionRoute>
              <ObrasPage />
            </OperacionRoute>
          }
        />
        <Route
          path="costos"
          element={
            <OperacionRoute>
              <CostosPage />
            </OperacionRoute>
          }
        />
        <Route
          path="perfil-admin"
          element={
            <OperacionRoute>
              <AdminPerfilPage />
            </OperacionRoute>
          }
        />
        <Route
          path="datos-base"
          element={
            <OperacionRoute>
              <DatosBasePage />
            </OperacionRoute>
          }
        />
        <Route
          path="papelera"
          element={
            <OperacionRoute>
              <PapeleraPage />
            </OperacionRoute>
          }
        />
        <Route
          path="obras/:idObra"
          element={
            <OperacionRoute>
              <ObraDetallePage />
            </OperacionRoute>
          }
        />
        <Route
          path="calles/:idCalle"
          element={
            <OperacionRoute>
              <CalleDetallePage />
            </OperacionRoute>
          }
        />
        <Route
          path="planillas/:idPlanilla"
          element={
            <OperacionRoute>
              <PlanillaDetallePage />
            </OperacionRoute>
          }
        />
        <Route
          path="maquinarias/:idMaquinaria/calendario"
          element={
            <OperacionRoute>
              <MaquinariaCalendarioPage />
            </OperacionRoute>
          }
        />
        <Route
          path="trabajadores/:idTrabajador/calendario"
          element={
            <OperacionRoute>
              <TrabajadorCalendarioPage />
            </OperacionRoute>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
