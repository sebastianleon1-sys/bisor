import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api from "../api/api";
import { joinObra } from "../api/realtime";
import { useAuth } from "../context/useAuth";
import { puedeVerCostos } from "../utils/permisos";

function formatearNumero(valor, decimales = 2) {
  return Number(valor || 0).toLocaleString("es-CL", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
}

function formatearCantidad(valor) {
  return Number(valor || 0).toLocaleString("es-CL", {
    maximumFractionDigits: 2,
  });
}

export default function CostosPage() {
  const { usuario } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [obras, setObras] = useState([]);
  const [idObraSeleccionada, setIdObraSeleccionada] = useState(
    searchParams.get("obra") || ""
  );
  const [costos, setCostos] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const [paginaPartidas, setPaginaPartidas] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [cargandoCostos, setCargandoCostos] = useState(false);
  const [exportandoCostos, setExportandoCostos] = useState(false);
  const [error, setError] = useState("");
  const tieneAccesoCostos = puedeVerCostos(usuario);

  const cargarObras = useCallback(async () => {
    if (!tieneAccesoCostos) {
      setCargando(false);
      return;
    }

    try {
      setCargando(true);
      setError("");

      const response = await api.get("/obras");
      const obrasDisponibles = response.data.obras || [];
      setObras(obrasDisponibles);

      setIdObraSeleccionada((actual) => {
        if (actual && obrasDisponibles.some((obra) => String(obra.id_obra) === actual)) {
          return actual;
        }

        return obrasDisponibles[0] ? String(obrasDisponibles[0].id_obra) : "";
      });
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando obras.");
    } finally {
      setCargando(false);
    }
  }, [tieneAccesoCostos]);

  const cargarCostos = useCallback(async () => {
    if (!tieneAccesoCostos) {
      setCostos(null);
      return;
    }

    if (!idObraSeleccionada) {
      setCostos(null);
      return;
    }

    try {
      setCargandoCostos(true);
      setError("");

      const response = await api.get(`/obras/${idObraSeleccionada}/costos`);
      setCostos(response.data);
    } catch (error) {
      setCostos(null);
      setError(error.response?.data?.message || "Error cargando costos.");
    } finally {
      setCargandoCostos(false);
    }
  }, [idObraSeleccionada, tieneAccesoCostos]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarObras();
  }, [cargarObras]);

  useEffect(() => {
    if (!tieneAccesoCostos || !idObraSeleccionada) return;

    setSearchParams({ obra: idObraSeleccionada }, { replace: true });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarCostos();
  }, [cargarCostos, idObraSeleccionada, setSearchParams, tieneAccesoCostos]);

  useEffect(() => {
    if (!tieneAccesoCostos || !idObraSeleccionada) return undefined;

    const recargar = () => cargarCostos();

    return joinObra(idObraSeleccionada, {
      planilla_creada: recargar,
      planilla_actualizada: recargar,
      planilla_eliminada: recargar,
      planilla_restaurada: recargar,
      registro_creado: recargar,
      registro_actualizado: recargar,
      registro_eliminado: recargar,
      registro_restaurado: recargar,
    });
  }, [cargarCostos, idObraSeleccionada, tieneAccesoCostos]);

  const partidasFiltradas = useMemo(() => {
    const partidas = costos?.partidas || [];
    const texto = busqueda.trim().toLowerCase();

    if (!texto) return partidas;

    return partidas.filter((partida) =>
      [partida.partida, partida.unidad, partida.calles]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(texto))
    );
  }, [busqueda, costos]);

  const obraSeleccionada = obras.find(
    (obra) => String(obra.id_obra) === String(idObraSeleccionada)
  );
  const tamanoPagina = 45;
  const totalPaginasPartidas = Math.max(
    1,
    Math.ceil(partidasFiltradas.length / tamanoPagina)
  );
  const paginaActualPartidas = Math.min(paginaPartidas, totalPaginasPartidas);
  const partidasPagina = partidasFiltradas.slice(
    (paginaActualPartidas - 1) * tamanoPagina,
    paginaActualPartidas * tamanoPagina
  );

  async function descargarCostos() {
    if (!idObraSeleccionada) return;

    try {
      setExportandoCostos(true);
      setError("");
      const response = await api.get(`/obras/${idObraSeleccionada}/costos/export`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      const contentDisposition = response.headers["content-disposition"] || "";
      const filename =
        contentDisposition.match(/filename="([^"]+)"/)?.[1] ||
        `costos-obra-${idObraSeleccionada}.xlsx`;

      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setError(error.response?.data?.message || "Error exportando costos.");
    } finally {
      setExportandoCostos(false);
    }
  }

  if (!tieneAccesoCostos) {
    return (
      <div className="page">
        <div className="table-card">
          <h2>Acceso restringido</h2>
          <p className="muted-text">Tu perfil no tiene acceso al módulo de costos.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page costs-page">
      <div className="page-header costs-page-header">
        <div>
          <h2>Costos</h2>
          <p>Consolidado por partida, agrupando las planillas de distintas calles.</p>
        </div>

        <div className="completion-card" aria-label="Porcentaje completado obra total">
          <span>Completado obra total</span>
          <strong>{formatearCantidad(costos?.resumen?.porcentaje_obra)}%</strong>
        </div>
      </div>

      <div className="costs-toolbar table-card">
        <label>
          Obra
          <select
            value={idObraSeleccionada}
            onChange={(e) => setIdObraSeleccionada(e.target.value)}
            disabled={cargando || obras.length === 0}
          >
            {obras.map((obra) => (
              <option key={obra.id_obra} value={obra.id_obra}>
                {obra.nombre}
              </option>
            ))}
          </select>
        </label>

        <label>
          Buscar partida
          <input
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              setPaginaPartidas(1);
            }}
            placeholder="Partida, unidad o calle"
          />
        </label>
      </div>

      {error && <div className="form-error">{error}</div>}

      {cargando ? (
        <p>Cargando obras...</p>
      ) : obras.length === 0 ? (
        <div className="table-card">
          <p className="empty-list-message">No hay obras disponibles.</p>
        </div>
      ) : (
        <>
          <div className="summary-strip costs-summary">
            <div>
              <span>Obra</span>
              <strong>{obraSeleccionada?.nombre || "-"}</strong>
            </div>
            <div>
              <span>Partidas</span>
              <strong>{costos?.resumen?.total_partidas || 0}</strong>
            </div>
            <div>
              <span>Costo ejecutado</span>
              <strong>{formatearNumero(costos?.resumen?.costo_total_uf, 4)} UF</strong>
            </div>
            <div>
              <span>Costo presupuestado</span>
              <strong>
                {formatearNumero(costos?.resumen?.costo_presupuestado_uf, 4)} UF
              </strong>
            </div>
          </div>

          <div className="table-card compact-table-card">
            <div className="table-header table-header-stacked">
              <div>
                <h3>Costos por partida</h3>
                <p>
                  {partidasFiltradas.length} de {costos?.partidas?.length || 0} partida(s)
                </p>
              </div>

              {idObraSeleccionada && (
                <div className="button-row">
                  <button
                    type="button"
                    className="small-button action-primary"
                    onClick={descargarCostos}
                    disabled={exportandoCostos || cargandoCostos}
                  >
                    {exportandoCostos ? "Exportando..." : "Exportar Excel"}
                  </button>
                  <Link
                    className="small-button subtle-button"
                    to={`/obras/${idObraSeleccionada}?tab=estadistica`}
                  >
                    Ver estadística
                  </Link>
                </div>
              )}
            </div>

            {cargandoCostos ? (
              <p>Cargando costos...</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Partida</th>
                    <th>Metros registrados</th>
                    <th>Costo unitario</th>
                    <th>Costo total esperado</th>
                    <th>Costo total avanzado</th>
                    <th>Avance</th>
                  </tr>
                </thead>
                <tbody>
                  {partidasPagina.map((partida) => (
                    <tr key={`${partida.id_tarea}-${partida.id_unidad}`}>
                      <td data-label="Partida">
                        <strong>{partida.partida}</strong>
                        <span className="table-subtext">
                          {partida.total_calles} calle(s) · {partida.total_planillas}{" "}
                          planilla(s)
                        </span>
                        {partida.calles && (
                          <details className="table-subdetails">
                            <summary>Ver calles</summary>
                            <span>{partida.calles}</span>
                          </details>
                        )}
                      </td>
                      <td data-label="Metros registrados">
                        {formatearCantidad(partida.metros_registrados)} {partida.unidad}
                        <span className="table-subtext">
                          Total a ejecutar {formatearCantidad(partida.cantidad_total)}{" "}
                          {partida.unidad}
                        </span>
                      </td>
                      <td data-label="Costo unitario">
                        {formatearNumero(partida.costo_unitario_uf, 4)} UF/
                        {partida.unidad}
                        {partida.costo_unitario_variable && (
                          <span className="table-subtext">Promedio ponderado</span>
                        )}
                      </td>
                      <td data-label="Costo total esperado">
                        <strong>
                          {formatearNumero(partida.costo_presupuestado_uf, 4)} UF
                        </strong>
                      </td>
                      <td data-label="Costo total avanzado">
                        <strong>{formatearNumero(partida.costo_total_uf, 4)} UF</strong>
                      </td>
                      <td data-label="Avance">
                        <div className="cost-progress">
                          <span>{formatearCantidad(partida.porcentaje_avance)}%</span>
                          <div>
                            <i style={{ width: `${partida.porcentaje_avance}%` }} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}

                  {(costos?.partidas?.length || 0) > 0 &&
                    partidasFiltradas.length === 0 && (
                      <tr>
                        <td colSpan="6">No hay partidas para esa búsqueda.</td>
                      </tr>
                    )}

                  {(!costos?.partidas || costos.partidas.length === 0) && (
                    <tr>
                      <td colSpan="6">
                        Esta obra todavía no tiene planillas para calcular costos.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
            <Paginador
              pagina={paginaActualPartidas}
              total={totalPaginasPartidas}
              onChange={setPaginaPartidas}
            />
          </div>
        </>
      )}
    </div>
  );
}

function Paginador({ pagina, total, onChange }) {
  if (total <= 1) return null;

  return (
    <div className="pagination-row">
      {Array.from({ length: total }, (_, index) => index + 1).map((numero) => (
        <button
          type="button"
          className={`pagination-button ${numero === pagina ? "active" : ""}`}
          key={numero}
          onClick={() => onChange(numero)}
        >
          {numero}
        </button>
      ))}
    </div>
  );
}
