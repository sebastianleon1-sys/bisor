import { useAuth } from "../context/useAuth";

export default function CarcheckerPage() {
  const { usuario } = useAuth();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h2>Carchecker</h2>
          <p>Registro de material de camiones pendiente de implementar.</p>
        </div>
      </div>

      <div className="table-card">
        <h3>Vista asignada</h3>
        <p className="muted-text">
          {usuario?.nombre} {usuario?.apellido} tiene acceso a este modulo. La
          planilla de ingreso y salida de material quedara conectada a estadisticas en
          la siguiente etapa.
        </p>
      </div>
    </div>
  );
}
