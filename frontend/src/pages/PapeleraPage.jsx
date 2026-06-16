import { useCallback, useEffect, useState } from "react";
import api from "../api/api";
import { useAuth } from "../context/useAuth";
import { puedeAdministrarObra } from "../utils/permisos";

const secciones = [
  { key: "calles", titulo: "Calles", id: "id_calle", endpoint: "calles" },
  { key: "planillas", titulo: "Planillas", id: "id_planilla", endpoint: "planillas" },
  { key: "registros", titulo: "Registros", id: "id_registro", endpoint: "registros" },
];

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M6 6l1 16h10l1-16" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

export default function PapeleraPage() {
  const { usuario } = useAuth();
  const [obras, setObras] = useState([]);
  const [idObra, setIdObra] = useState("");
  const [papelera, setPapelera] = useState({ calles: [], planillas: [], registros: [] });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const puedeAdministrar = puedeAdministrarObra(usuario);

  const cargarObras = useCallback(async () => {
    const response = await api.get("/obras");
    const obrasData = response.data.obras || [];
    setObras(obrasData);
    setIdObra((prev) => prev || String(obrasData[0]?.id_obra || ""));
  }, []);

  const cargarPapelera = useCallback(async () => {
    if (!idObra) {
      setPapelera({ calles: [], planillas: [], registros: [] });
      return;
    }

    const response = await api.get(`/obras/${idObra}/papelera`);
    setPapelera(response.data.papelera);
  }, [idObra]);

  useEffect(() => {
    async function inicializar() {
      try {
        setCargando(true);
        setError("");
        await cargarObras();
      } catch (error) {
        setError(error.response?.data?.message || "Error cargando obras.");
      } finally {
        setCargando(false);
      }
    }

    inicializar();
  }, [cargarObras]);

  useEffect(() => {
    if (!idObra) return;

    async function cargar() {
      try {
        setError("");
        await cargarPapelera();
      } catch (error) {
        setError(error.response?.data?.message || "Error cargando papelera.");
      }
    }

    cargar();
  }, [cargarPapelera, idObra]);

  async function restaurar(seccion, item) {
    try {
      setError("");
      await api.patch(`/papelera/${seccion.endpoint}/${item[seccion.id]}/restaurar`);
      await cargarPapelera();
    } catch (error) {
      setError(error.response?.data?.message || "Error restaurando elemento.");
    }
  }

  async function eliminarRegistroDefinitivo(registro) {
    const confirmado = window.confirm(
      "Eliminarás este registro diario PARA SIEMPRE. Esta acción no se puede deshacer. ¿Continuar?"
    );

    if (!confirmado) return;

    try {
      setError("");
      await api.delete(`/papelera/registros/${registro.id_registro}`);
      await cargarPapelera();
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando registro.");
    }
  }

  async function vaciarPapelera() {
    const total =
      (papelera.calles?.length || 0) +
      (papelera.planillas?.length || 0) +
      (papelera.registros?.length || 0);

    if (total === 0) return;

    const confirmado = window.confirm(
      `Vas a eliminar definitivamente ${total} elemento(s) de la papelera. Esta acción no se puede deshacer. ¿Vaciar papelera?`
    );

    if (!confirmado) return;

    try {
      setError("");
      await api.delete(`/obras/${idObra}/papelera`);
      await cargarPapelera();
    } catch (error) {
      setError(error.response?.data?.message || "Error vaciando papelera.");
    }
  }

  const formatearFecha = (fecha) =>
    fecha ? new Date(fecha).toLocaleDateString("es-CL") : "Sin fecha";

  if (!puedeAdministrar) {
    return (
      <div className="page">
        <div className="info-box">Solo el administrador puede recuperar información.</div>
      </div>
    );
  }

  if (cargando) {
    return (
      <div className="page">
        <p>Cargando papelera...</p>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h2>Papelera</h2>
          <p>Recupera información eliminada antes de que pasen 30 días.</p>
        </div>
        <button
          type="button"
          className="small-button danger-button"
          onClick={vaciarPapelera}
          disabled={
            !idObra ||
            ((papelera.calles?.length || 0) +
              (papelera.planillas?.length || 0) +
              (papelera.registros?.length || 0) ===
              0)
          }
        >
          Vaciar papelera
        </button>
      </div>

      {error && <div className="form-error">{error}</div>}

      <section className="table-card">
        <div className="table-header table-header-stacked">
          <div>
            <h3>Obra</h3>
            <p>
              Los elementos vencidos se eliminan definitivamente al cargar esta vista.
            </p>
          </div>
          <label className="compact-search">
            Seleccionar obra
            <select value={idObra} onChange={(e) => setIdObra(e.target.value)}>
              <option value="">Seleccionar</option>
              {obras.map((obra) => (
                <option key={obra.id_obra} value={obra.id_obra}>
                  {obra.nombre}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {secciones.map((seccion) => (
        <section className="table-card" key={seccion.key}>
          <div className="table-header">
            <h3>{seccion.titulo}</h3>
            <p>{papelera[seccion.key]?.length || 0} elemento(s)</p>
          </div>
          <div className="compact-list">
            {(papelera[seccion.key] || []).map((item) => (
              <div key={item[seccion.id]} className="trash-row">
                <div>
                  <strong>
                    {item.nombre || item.tarea || formatearFecha(item.fecha)}
                  </strong>
                  <span>
                    {item.calle ? `${item.calle} · ` : ""}
                    Recuperable hasta {formatearFecha(item.recuperable_hasta)}
                  </span>
                </div>
                <button
                  type="button"
                  className="small-button"
                  disabled={!item.recuperable}
                  onClick={() => restaurar(seccion, item)}
                >
                  Restaurar
                </button>
                {seccion.key === "registros" && (
                  <button
                    type="button"
                    className="small-button danger-button icon-button"
                    onClick={() => eliminarRegistroDefinitivo(item)}
                    aria-label="Eliminar registro definitivamente"
                    title="Eliminar definitivamente"
                  >
                    <TrashIcon />
                  </button>
                )}
              </div>
            ))}
            {(papelera[seccion.key] || []).length === 0 && (
              <p className="empty-list-message">No hay elementos en esta sección.</p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
