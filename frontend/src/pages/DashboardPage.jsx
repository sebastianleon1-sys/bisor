import { useAuth } from "../context/useAuth";

export default function DashboardPage() {
  const { usuario } = useAuth();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h2>Dashboard</h2>
          <p>Bienvenido al sistema de control diario de obras.</p>
        </div>
      </div>

      <div className="cards-grid">
        <div className="card">
          <h3>Usuario</h3>
          <p>
            {usuario?.nombre} {usuario?.apellido}
          </p>
        </div>

        <div className="card">
          <h3>Rol</h3>
          <p>{usuario?.rol}</p>
        </div>

        <div className="card">
          <h3>Estado</h3>
          <p>Sistema conectado</p>
        </div>
      </div>
    </div>
  );
}
