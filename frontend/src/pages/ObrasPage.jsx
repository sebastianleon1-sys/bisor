import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../api/api";
import { useAuth } from "../context/useAuth";
import { Link, useNavigate } from "react-router-dom";
import { esAdminEmpresa } from "../utils/permisos";

export default function ObrasPage() {
  const { usuario } = useAuth();
  const navigate = useNavigate();

  const [obras, setObras] = useState([]);
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [mostrarCrearObra, setMostrarCrearObra] = useState(false);
  const [mostrarImportar, setMostrarImportar] = useState(false);
  const [busquedaObra, setBusquedaObra] = useState("");

  const puedeCrear = esAdminEmpresa(usuario);

  const cargarObras = useCallback(async () => {
    try {
      setCargando(true);
      const response = await api.get("/obras");
      setObras(response.data.obras);
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando obras.");
    } finally {
      setCargando(false);
    }
  }, []);

  async function crearObra(e) {
    e.preventDefault();

    if (!nombre.trim()) return;

    try {
      setError("");

      await api.post("/obras", {
        nombre,
        descripcion,
      });

      setNombre("");
      setDescripcion("");
      setMostrarCrearObra(false);
      await cargarObras();
    } catch (error) {
      setError(error.response?.data?.message || "Error creando obra.");
    }
  }

  async function eliminarObra(obra) {
    const confirmado = window.confirm(
      `Esta acción eliminará permanentemente la obra "${obra.nombre}" y toda su información asociada. ¿Quieres continuar?`
    );

    if (!confirmado) return;

    const texto = window.prompt('Escribe "ELIMINAR" para confirmar el borrado definitivo.');

    if (texto !== "ELIMINAR") {
      setError("Eliminación cancelada. Debes escribir ELIMINAR para confirmar.");
      return;
    }

    try {
      setError("");
      await api.delete(`/obras/${obra.id_obra}`);
      await cargarObras();
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando obra.");
    }
  }

  function abrirImportador() {
    setError("");
    setMostrarCrearObra(false);
    setMostrarImportar(true);
  }

  function cerrarImportador() {
    setMostrarImportar(false);
  }

  async function importarGuardado(obra) {
    setMostrarImportar(false);
    await cargarObras();
    navigate(`/obras/${obra.id_obra}`);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarObras();
  }, [cargarObras]);

  const obrasFiltradas = useMemo(() => {
    const busqueda = busquedaObra.trim().toLowerCase();

    if (!busqueda) return obras;

    return obras.filter((obra) => {
      const fechaCreacion = obra.fecha_creacion
        ? new Date(obra.fecha_creacion).toLocaleDateString("es-CL")
        : "";

      return [obra.nombre, obra.descripcion, obra.estado, fechaCreacion]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(busqueda));
    });
  }, [busquedaObra, obras]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h2>Obras</h2>
          <p>Administra y consulta las obras de tu organización.</p>
        </div>
      </div>

      {puedeCrear && (
        <div className="toolbar-row">
          <button
            type="button"
            className="small-button"
            onClick={() => setMostrarCrearObra((prev) => !prev)}
          >
            {mostrarCrearObra ? "Cancelar" : "+ Agregar obra"}
          </button>
          <button
            type="button"
            className="small-button action-analytics"
            onClick={abrirImportador}
          >
            Importar datos
          </button>
        </div>
      )}

      {mostrarImportar && (
        <ImportarDatosSlide onClose={cerrarImportador} onImported={importarGuardado} />
      )}

      {puedeCrear && mostrarCrearObra && (
        <form className="panel-form" onSubmit={crearObra}>
          <h3>Nueva obra</h3>

          <div className="form-grid">
            <label>
              Nombre
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Mejoramiento calles sector norte"
              />
            </label>

            <label>
              Descripción
              <input
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Descripción opcional"
              />
            </label>
          </div>

          <button>Crear obra</button>
        </form>
      )}

      {error && <div className="form-error">{error}</div>}

      {cargando ? (
        <p>Cargando obras...</p>
      ) : (
        <div className="table-card">
          <div className="table-header table-header-stacked">
            <div>
              <h3>Obras registradas</h3>
              <p>
                {obrasFiltradas.length} de {obras.length} obra(s)
              </p>
            </div>

            <label className="compact-search">
              Buscar obra
              <input
                value={busquedaObra}
                onChange={(e) => setBusquedaObra(e.target.value)}
                placeholder="Nombre, descripción, estado o fecha"
              />
            </label>
          </div>

          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Descripción</th>
                <th>Estado</th>
                <th>Fecha creación</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {obrasFiltradas.map((obra) => (
                <tr key={obra.id_obra}>
                  <td data-label="Nombre">{obra.nombre}</td>
                  <td data-label="Descripción">
                    {obra.descripcion || "Sin descripción"}
                  </td>
                  <td data-label="Estado">
                    <span className={`badge badge-${obra.estado}`}>{obra.estado}</span>
                  </td>
                  <td data-label="Fecha creación">
                    {new Date(obra.fecha_creacion).toLocaleDateString("es-CL")}
                  </td>
                  <td className="actions-cell" data-label="Acciones">
                    <div className="table-actions">
                      <Link
                        className="small-button action-primary"
                        to={`/obras/${obra.id_obra}`}
                      >
                        Ver obra
                      </Link>
                      <Link
                        className="small-button action-analytics"
                        to={`/obras/${obra.id_obra}?tab=estadistica`}
                      >
                        Ver estadística
                      </Link>
                      {puedeCrear && (
                        <button
                          type="button"
                          className="small-button danger-button"
                          onClick={() => eliminarObra(obra)}
                        >
                          Eliminar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}

              {obras.length > 0 && obrasFiltradas.length === 0 && (
                <tr>
                  <td colSpan="5">No hay obras para esa búsqueda.</td>
                </tr>
              )}

              {obras.length === 0 && (
                <tr>
                  <td colSpan="5">No hay obras registradas.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ImportarDatosSlide({ onClose, onImported }) {
  const [nombreObra, setNombreObra] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [archivoGantt, setArchivoGantt] = useState(null);
  const [preview, setPreview] = useState(null);
  const [calleSeleccionada, setCalleSeleccionada] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const calles = preview?.calles || [];
  const calleActiva =
    calles.find((calle) => calle.nombre === calleSeleccionada) || calles[0] || null;
  const tieneErrores = (preview?.errores || []).length > 0;

  async function leerExcel(e) {
    e.preventDefault();

    if (!archivoGantt) {
      setError("Selecciona la carta Gantt exportada a Excel.");
      return;
    }

    try {
      setLeyendo(true);
      setError("");
      setPreview(null);

      const formData = new FormData();
      formData.append("gantt", archivoGantt);

      const response = await api.post("/obras/importar/preview", formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      setPreview(response.data);
      setCalleSeleccionada(response.data.calles?.[0]?.nombre || "");
    } catch (error) {
      setError(error.response?.data?.message || "No se pudo leer el Excel.");
    } finally {
      setLeyendo(false);
    }
  }

  async function guardarImportacion() {
    if (!nombreObra.trim()) {
      setError("Indica el nombre de la obra.");
      return;
    }

    if (!preview || calles.length === 0) {
      setError("Primero lee un Excel con datos válidos.");
      return;
    }

    if (tieneErrores) {
      setError("Corrige los errores detectados antes de guardar.");
      return;
    }

    try {
      setGuardando(true);
      setError("");

      const response = await api.post("/obras/importar", {
        nombre: nombreObra,
        descripcion,
        calles,
      });

      await onImported(response.data.obra);
    } catch (error) {
      const errores = error.response?.data?.errores;
      setError(
        Array.isArray(errores)
          ? errores.join(" ")
          : error.response?.data?.message || "No se pudo guardar la importación."
      );
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="slide-overlay" role="presentation">
      <aside className="import-slide" aria-label="Importar datos desde Excel">
        <div className="slide-header">
          <div>
            <h3>Importar datos</h3>
            <p>Importa calles, grupos y fechas desde la carta Gantt exportada.</p>
          </div>
          <button type="button" className="subtle-button icon-button" onClick={onClose}>
            X
          </button>
        </div>

        <form className="import-form" onSubmit={leerExcel}>
          <label>
            Nombre de la obra
            <input
              value={nombreObra}
              onChange={(e) => setNombreObra(e.target.value)}
              placeholder="Mejoramiento sector norte"
            />
          </label>

          <label>
            Descripción
            <input
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Opcional"
            />
          </label>

          <label>
            Carta Gantt exportada
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => {
                setArchivoGantt(e.target.files?.[0] || null);
                setPreview(null);
                setError("");
              }}
            />
          </label>

          <button type="submit" disabled={leyendo || !archivoGantt}>
            {leyendo ? "Leyendo..." : "Leer datos"}
          </button>
        </form>

        {error && <div className="form-error import-error-message">{error}</div>}

        {preview && (
          <div className="import-preview">
            <div className="summary-strip mini">
              <div>
                <span>Calles</span>
                <strong>{preview.resumen?.total_calles || 0}</strong>
              </div>
              <div>
                <span>Planillas</span>
                <strong>{preview.resumen?.total_planillas || 0}</strong>
              </div>
              <div>
                <span>Errores</span>
                <strong>{preview.errores?.length || 0}</strong>
              </div>
              <div>
                <span>Gantt</span>
                <strong>{preview.resumen?.total_grupos_gantt || 0}</strong>
              </div>
            </div>

            {(preview.advertencias || []).length > 0 && (
              <div className="info-box compact-info">
                Revisa las advertencias detectadas en la carta Gantt antes de guardar.
              </div>
            )}

            {tieneErrores && (
              <div className="import-errors">
                {preview.errores.map((item, index) => (
                  <p key={`${item.hoja}-${item.fila}-${index}`}>
                    {item.hoja} fila {item.fila}: {item.message}
                  </p>
                ))}
              </div>
            )}

            <div className="import-browser">
              <div className="import-street-list">
                {calles.map((calle) => (
                  <button
                    type="button"
                    key={calle.nombre}
                    className={calleActiva?.nombre === calle.nombre ? "active" : ""}
                    onClick={() => setCalleSeleccionada(calle.nombre)}
                  >
                    <span>{calle.nombre}</span>
                    <small>
                      {calle.planillas.length} partida(s)
                      {calle.fecha_inicio && calle.fecha_fin
                        ? ` · ${formatearFecha(calle.fecha_inicio)} - ${formatearFecha(calle.fecha_fin)}`
                        : ""}
                    </small>
                  </button>
                ))}

                {calles.length === 0 && (
                  <div className="import-empty-state">
                    <strong>No se detectaron calles o frentes.</strong>
                    <span>
                      La carta Gantt debe incluir grupos y calles/frentes con fechas de
                      inicio y termino.
                    </span>
                  </div>
                )}
              </div>

              <div className="import-partidas">
                {calleActiva ? (
                  <>
                    <h4>{calleActiva.nombre}</h4>
                    {calleActiva.planillas.length > 0 ? (
                      <div className="compact-table-card">
                        <table>
                          <thead>
                          <tr>
                            <th>Partida</th>
                            <th>Unidad</th>
                            <th>Cantidad</th>
                            <th>Costo UF</th>
                            <th>Inicio</th>
                            <th>Fin</th>
                            <th>Dias</th>
                          </tr>
                          </thead>
                          <tbody>
                            {calleActiva.planillas.map((planilla, index) => (
                              <tr key={`${planilla.partida}-${index}`}>
                                <td>{planilla.partida}</td>
                                <td>{planilla.unidad}</td>
                                <td>{formatearCantidad(planilla.cantidad)}</td>
                                <td>{formatearCantidad(planilla.costo_unitario_uf || 0)}</td>
                                <td>{formatearFecha(planilla.fecha_inicio)}</td>
                                <td>{formatearFecha(planilla.fecha_fin)}</td>
                                <td>
                                  {formatearCantidad(
                                    planilla.dias_laborales_considerados
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="import-empty-state">
                        <strong>Sin partidas asociadas.</strong>
                        <span>
                          Esta calle/frente viene desde la carta Gantt. Se guardará como
                          calle de la obra; las planillas se crearán cuando la Gantt
                          exportada incluya partidas con unidad, cantidad y fechas.
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="empty-list-message">Selecciona una calle.</p>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="slide-actions">
          <button type="button" className="subtle-button" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={guardarImportacion}
            disabled={guardando || !preview || calles.length === 0 || tieneErrores}
          >
            {guardando ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </aside>
    </div>
  );
}

function formatearCantidad(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return valor;

  return numero.toLocaleString("es-CL", {
    maximumFractionDigits: 2,
  });
}

function formatearFecha(valor) {
  if (!valor) return "-";

  return new Date(`${valor}T00:00:00`).toLocaleDateString("es-CL");
}
