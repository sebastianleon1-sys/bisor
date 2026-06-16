import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../api/api";
import { joinObra } from "../api/realtime";
import { useAuth } from "../context/useAuth";
import { puedeAdministrarObra } from "../utils/permisos";

function formatearNumero(valor) {
  return Number(valor || 0).toLocaleString("es-CL", { maximumFractionDigits: 2 });
}

function formatearPorcentaje(valor) {
  const numero = Number(valor || 0);
  const signo = numero > 0 ? "+" : "";

  return `${signo}${formatearNumero(numero)}%`;
}

function claseDiferencia(planilla) {
  const diferencia = Number(planilla.diferencia_esperada || 0);

  if (diferencia < 0) return "behind";
  if (diferencia > 0) return "ahead";
  return "neutral";
}

function porcentajeDiferenciaPlanilla(planilla) {
  const total = Number(planilla.meta_esperada || 0);
  if (!total || total <= 0) return 0;

  return (Number(planilla.diferencia_esperada || 0) / total) * 100;
}

function textoDiferencia(planilla) {
  const esperado = Number(planilla.avance_esperado_hoy || 0);

  if (esperado <= 0) return "Sin esperado al corte";

  const diferencia = Number(planilla.diferencia_esperada || 0);
  const porcentaje = formatearPorcentaje(porcentajeDiferenciaPlanilla(planilla));

  if (diferencia < 0) return `${porcentaje} · Atrasado`;
  if (diferencia > 0) return `${porcentaje} · Adelantado`;
  return "0% · Al día";
}

function fechaInput(valor) {
  return valor ? String(valor).slice(0, 10) : "";
}

function soloDecimal(valor) {
  const texto = String(valor || "")
    .replace(",", ".")
    .replace(/[^\d.]/g, "");
  const [entero, ...decimales] = texto.split(".");
  return decimales.length > 0 ? `${entero}.${decimales.join("")}` : entero;
}

function crearFecha(valor) {
  const fecha = fechaInput(valor);
  return fecha ? new Date(`${fecha}T00:00:00`) : null;
}

function esFeriadoBasico(fecha) {
  const mes = fecha.getMonth() + 1;
  const dia = fecha.getDate();
  return [
    "1-1",
    "5-1",
    "5-21",
    "6-29",
    "7-16",
    "8-15",
    "9-18",
    "9-19",
    "10-12",
    "10-31",
    "11-1",
    "12-8",
    "12-25",
  ].includes(`${mes}-${dia}`);
}

function calcularDiasLaborales(inicioValor, finValor) {
  const inicio = crearFecha(inicioValor);
  const fin = crearFecha(finValor);
  if (!inicio || !fin || inicio > fin) return 0;

  let total = 0;
  for (let cursor = new Date(inicio); cursor <= fin; cursor.setDate(cursor.getDate() + 1)) {
    const dia = cursor.getDay();
    if (dia !== 0 && dia !== 6 && !esFeriadoBasico(cursor)) total += 1;
  }

  return total;
}

export default function CalleDetallePage() {
  const { idCalle } = useParams();
  const { usuario } = useAuth();

  const [calle, setCalle] = useState(null);
  const [planillas, setPlanillas] = useState([]);
  const [tareas, setTareas] = useState([]);
  const [unidades, setUnidades] = useState([]);

  const today = new Date();
  const defaultMes = today.getMonth() + 1;
  const defaultAnio = today.getFullYear();

  const defaultPeriodo = () => {
    const mes = String(defaultMes).padStart(2, "0");
    const ultimoDia = new Date(defaultAnio, defaultMes, 0).getDate();

    return {
      fecha_inicio: `${defaultAnio}-${mes}-01`,
      fecha_fin: `${defaultAnio}-${mes}-${String(ultimoDia).padStart(2, "0")}`,
    };
  };

  const [form, setForm] = useState({
    id_tarea: "",
    id_unidad: "",
    fecha_inicio: defaultPeriodo().fecha_inicio,
    fecha_fin: defaultPeriodo().fecha_fin,
    descripcion: "",
    meta_esperada: "",
    costo_unitario_uf: "",
    tipo_meta: "mensual",
    dias_laborales_considerados: "",
  });

  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mostrarCrearPlanilla, setMostrarCrearPlanilla] = useState(false);
  const [busquedaPlanilla, setBusquedaPlanilla] = useState("");
  const [editandoPlanillaId, setEditandoPlanillaId] = useState(null);
  const [editForm, setEditForm] = useState({
    id_tarea: "",
    id_unidad: "",
    fecha_inicio: "",
    fecha_fin: "",
    descripcion: "",
    meta_esperada: "",
    costo_unitario_uf: "",
    tipo_meta: "mensual",
    dias_laborales_considerados: "",
  });

  const puedeAdministrar = puedeAdministrarObra(usuario);

  const cargarDatos = useCallback(async () => {
    try {
      setCargando(true);
      setError("");

      const calleResponse = await api.get(`/calles/${idCalle}`);
      const calleData = calleResponse.data.calle;

      const [planillasResponse, tareasResponse, unidadesResponse] = await Promise.all([
        api.get(`/calles/${idCalle}/planillas`),
        api.get(`/catalogos/tareas?id_obra=${calleData.id_obra}`),
        api.get("/catalogos/unidades"),
      ]);

      setCalle(calleData);
      setPlanillas(planillasResponse.data.planillas);
      setTareas(tareasResponse.data.items);
      setUnidades(unidadesResponse.data.items);
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando la calle.");
    } finally {
      setCargando(false);
    }
  }, [idCalle]);

  function actualizarCampo(campo, valor) {
    const valorNormalizado = ["meta_esperada", "costo_unitario_uf"].includes(campo)
      ? soloDecimal(valor)
      : valor;

    setForm((prev) => ({
      ...prev,
      [campo]: valorNormalizado,
    }));
  }

  function actualizarCampoEdicion(campo, valor) {
    const valorNormalizado = ["meta_esperada", "costo_unitario_uf"].includes(campo)
      ? soloDecimal(valor)
      : valor;

    setEditForm((prev) => ({
      ...prev,
      [campo]: valorNormalizado,
    }));
  }

  function calcularPeriodoDefault(mes, anio) {
    const mesNumero = Number(mes);
    const anioNumero = Number(anio);
    const mesFormateado = String(mesNumero).padStart(2, "0");
    const ultimoDia = new Date(anioNumero, mesNumero, 0).getDate();

    return {
      fecha_inicio: `${anioNumero}-${mesFormateado}-01`,
      fecha_fin: `${anioNumero}-${mesFormateado}-${String(ultimoDia).padStart(2, "0")}`,
    };
  }

  async function crearPlanilla(e) {
    e.preventDefault();

    try {
      setGuardando(true);
      setError("");

      await api.post(`/calles/${idCalle}/planillas`, {
        id_tarea: Number(form.id_tarea),
        id_unidad: Number(form.id_unidad),
        fecha_inicio: form.fecha_inicio,
        fecha_fin: form.fecha_fin,
        descripcion: form.descripcion,
        meta_esperada: Number(form.meta_esperada),
        costo_unitario_uf: Number(form.costo_unitario_uf || 0),
        tipo_meta: "mensual",
        dias_laborales_considerados: calcularDiasLaborales(
          form.fecha_inicio,
          form.fecha_fin
        ),
      });

      const nuevoMes = new Date().getMonth() + 1;
      const nuevoAnio = new Date().getFullYear();

      setForm({
        id_tarea: "",
        id_unidad: "",
        ...calcularPeriodoDefault(nuevoMes, nuevoAnio),
        descripcion: "",
        meta_esperada: "",
        costo_unitario_uf: "",
        tipo_meta: "mensual",
        dias_laborales_considerados: "",
      });
      setMostrarCrearPlanilla(false);
      setEditandoPlanillaId(null);

      await cargarDatos();
    } catch (error) {
      setError(error.response?.data?.message || "Error creando planilla.");
    } finally {
      setGuardando(false);
    }
  }

  async function eliminarPlanilla(idPlanilla) {
    const confirmado = window.confirm(
      "¿Seguro que deseas enviar esta planilla a papelera? Podrá recuperarse durante 30 días."
    );

    if (!confirmado) return;

    try {
      setError("");
      await api.delete(`/planillas/${idPlanilla}`);
      await cargarDatos();
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando planilla.");
    }
  }

  function iniciarEdicion(planilla) {
    setMostrarCrearPlanilla(false);
    setEditandoPlanillaId(planilla.id_planilla);
    setEditForm({
      id_tarea: String(planilla.id_tarea || ""),
      id_unidad: String(planilla.id_unidad || ""),
      fecha_inicio: fechaInput(planilla.fecha_inicio),
      fecha_fin: fechaInput(planilla.fecha_fin),
      descripcion: planilla.descripcion || "",
      meta_esperada: String(planilla.meta_esperada ?? ""),
      costo_unitario_uf: String(planilla.costo_unitario_uf ?? ""),
      tipo_meta: planilla.tipo_meta || "mensual",
      dias_laborales_considerados: String(planilla.dias_laborales_considerados ?? ""),
    });
    setError("");
  }

  function cancelarEdicion() {
    setEditandoPlanillaId(null);
    setEditForm({
      id_tarea: "",
      id_unidad: "",
      fecha_inicio: "",
      fecha_fin: "",
      descripcion: "",
      meta_esperada: "",
      costo_unitario_uf: "",
      tipo_meta: "mensual",
      dias_laborales_considerados: "",
    });
  }

  async function actualizarPlanilla(e) {
    e.preventDefault();

    if (!editandoPlanillaId) return;

    try {
      setGuardando(true);
      setError("");

      await api.put(`/planillas/${editandoPlanillaId}`, {
        id_tarea: Number(editForm.id_tarea),
        id_unidad: Number(editForm.id_unidad),
        fecha_inicio: editForm.fecha_inicio,
        fecha_fin: editForm.fecha_fin,
        descripcion: editForm.descripcion,
        meta_esperada: Number(editForm.meta_esperada),
        costo_unitario_uf: Number(editForm.costo_unitario_uf || 0),
        tipo_meta: editForm.tipo_meta || "mensual",
        dias_laborales_considerados: calcularDiasLaborales(
          editForm.fecha_inicio,
          editForm.fecha_fin
        ),
      });

      cancelarEdicion();
      await cargarDatos();
    } catch (error) {
      setError(error.response?.data?.message || "Error actualizando planilla.");
    } finally {
      setGuardando(false);
    }
  }

  function nombreMes(numeroMes) {
    const fecha = new Date(2026, Number(numeroMes) - 1, 1);
    return fecha.toLocaleDateString("es-CL", { month: "long" });
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarDatos();
  }, [cargarDatos]);

  useEffect(() => {
    const idObra = calle?.id_obra;
    if (!idObra) return undefined;

    const recargar = () => cargarDatos();

    return joinObra(idObra, {
      planilla_creada: recargar,
      planilla_actualizada: recargar,
      planilla_eliminada: recargar,
      planilla_restaurada: recargar,
      registro_creado: recargar,
      registro_actualizado: recargar,
      registro_eliminado: recargar,
      registro_restaurado: recargar,
    });
  }, [calle?.id_obra, cargarDatos]);

  const obraActiva = calle?.estado_obra === "activa";
  const planillasFiltradas = useMemo(() => {
    const busqueda = busquedaPlanilla.trim().toLowerCase();
    const ordenarPorDiferencia = (items) =>
      [...items].sort(
        (a, b) => porcentajeDiferenciaPlanilla(a) - porcentajeDiferenciaPlanilla(b)
      );

    if (!busqueda) return ordenarPorDiferencia(planillas);

    return ordenarPorDiferencia(planillas.filter((planilla) => {
      const periodo =
        planilla.fecha_inicio && planilla.fecha_fin
          ? `${new Date(planilla.fecha_inicio).toLocaleDateString("es-CL")} ${new Date(planilla.fecha_fin).toLocaleDateString("es-CL")}`
          : `${nombreMes(planilla.mes)} ${planilla.anio}`;

      return [
        planilla.tarea,
        planilla.descripcion,
        planilla.unidad,
        periodo,
        textoDiferencia(planilla),
        formatearPorcentaje(porcentajeDiferenciaPlanilla(planilla)),
      ]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(busqueda));
    }));
  }, [busquedaPlanilla, planillas]);

  if (cargando) {
    return (
      <div className="page">
        <p>Cargando calle...</p>
      </div>
    );
  }

  if (error && !calle) {
    return (
      <div className="page">
        <div className="form-error">{error}</div>
        <Link className="text-link" to="/obras">
          Volver a obras
        </Link>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <Link className="text-link" to={`/obras/${calle?.id_obra}`}>
            ← Volver a la obra
          </Link>
          <h2>{calle?.nombre}</h2>
          <p>Planillas mensuales asociadas a esta calle.</p>
        </div>

        <span className={`badge badge-${calle?.estado_obra}`}>
          Obra {calle?.estado_obra}
        </span>
      </div>

      {error && <div className="form-error">{error}</div>}

      {puedeAdministrar && obraActiva && (
        <div className="toolbar-row">
          <button
            type="button"
            className="small-button"
            onClick={() => {
              cancelarEdicion();
              setMostrarCrearPlanilla((prev) => !prev);
            }}
          >
            {mostrarCrearPlanilla ? "Cancelar" : "+ Agregar planilla"}
          </button>
        </div>
      )}

      {puedeAdministrar && obraActiva && mostrarCrearPlanilla && (
        <form className="panel-form" onSubmit={crearPlanilla}>
          <h3>Nueva planilla mensual</h3>

          <div className="form-grid">
            <label>
              Tarea
              <select
                value={form.id_tarea}
                onChange={(e) => actualizarCampo("id_tarea", e.target.value)}
                required
              >
                <option value="">Seleccionar tarea</option>
                {tareas.map((tarea) => (
                  <option key={tarea.id_tarea} value={tarea.id_tarea}>
                    {tarea.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Unidad
              <select
                value={form.id_unidad}
                onChange={(e) => actualizarCampo("id_unidad", e.target.value)}
                required
              >
                <option value="">Seleccionar unidad</option>
                {unidades.map((unidad) => (
                  <option key={unidad.id_unidad} value={unidad.id_unidad}>
                    {unidad.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Fecha de inicio
              <input
                type="date"
                value={form.fecha_inicio}
                onChange={(e) => actualizarCampo("fecha_inicio", e.target.value)}
                required
              />
            </label>

            <label>
              Fecha de fin
              <input
                type="date"
                value={form.fecha_fin}
                onChange={(e) => actualizarCampo("fecha_fin", e.target.value)}
                required
              />
            </label>

            <label>
              Total a ejecutar
              <input
                type="text"
                inputMode="decimal"
                value={form.meta_esperada}
                onChange={(e) => actualizarCampo("meta_esperada", e.target.value)}
                placeholder="1800"
                required
              />
            </label>

            <label>
              Días laborales considerados
              <input
                value={calcularDiasLaborales(form.fecha_inicio, form.fecha_fin)}
                readOnly
              />
            </label>

            <label>
              Costo por unidad UF
              <input
                type="text"
                inputMode="decimal"
                value={form.costo_unitario_uf}
                onChange={(e) => actualizarCampo("costo_unitario_uf", e.target.value)}
                placeholder="0.125"
              />
            </label>

            <label className="form-grid-full">
              Descripción breve
              <input
                maxLength="50"
                value={form.descripcion}
                onChange={(e) => actualizarCampo("descripcion", e.target.value)}
                placeholder="Ej: excavación acceso norte"
              />
            </label>
          </div>

          <button disabled={guardando}>
            {guardando ? "Creando..." : "Crear planilla"}
          </button>
        </form>
      )}

      {puedeAdministrar && obraActiva && editandoPlanillaId && (
        <form className="panel-form" onSubmit={actualizarPlanilla}>
          <h3>Editar planilla</h3>

          <div className="form-grid">
            <label>
              Tarea
              <select
                value={editForm.id_tarea}
                onChange={(e) => actualizarCampoEdicion("id_tarea", e.target.value)}
                required
              >
                <option value="">Seleccionar tarea</option>
                {tareas.map((tarea) => (
                  <option key={tarea.id_tarea} value={tarea.id_tarea}>
                    {tarea.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Unidad
              <select
                value={editForm.id_unidad}
                onChange={(e) => actualizarCampoEdicion("id_unidad", e.target.value)}
                required
              >
                <option value="">Seleccionar unidad</option>
                {unidades.map((unidad) => (
                  <option key={unidad.id_unidad} value={unidad.id_unidad}>
                    {unidad.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Fecha de inicio
              <input
                type="date"
                value={editForm.fecha_inicio}
                onChange={(e) => actualizarCampoEdicion("fecha_inicio", e.target.value)}
                required
              />
            </label>

            <label>
              Fecha de fin
              <input
                type="date"
                value={editForm.fecha_fin}
                onChange={(e) => actualizarCampoEdicion("fecha_fin", e.target.value)}
                required
              />
            </label>

            <label>
              Total a ejecutar
              <input
                type="text"
                inputMode="decimal"
                value={editForm.meta_esperada}
                onChange={(e) => actualizarCampoEdicion("meta_esperada", e.target.value)}
                required
              />
            </label>

            <label>
              Días laborales considerados
              <input
                value={calcularDiasLaborales(editForm.fecha_inicio, editForm.fecha_fin)}
                readOnly
              />
            </label>

            <label>
              Costo por unidad UF
              <input
                type="text"
                inputMode="decimal"
                value={editForm.costo_unitario_uf}
                onChange={(e) =>
                  actualizarCampoEdicion("costo_unitario_uf", e.target.value)
                }
                placeholder="0.125"
              />
            </label>

            <label className="form-grid-full">
              Descripción breve
              <input
                maxLength="50"
                value={editForm.descripcion}
                onChange={(e) => actualizarCampoEdicion("descripcion", e.target.value)}
                placeholder="Ej: excavación acceso norte"
              />
            </label>
          </div>

          <div className="form-actions">
            <button type="button" className="subtle-button" onClick={cancelarEdicion}>
              Cancelar
            </button>
            <button disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar cambios"}
            </button>
          </div>
        </form>
      )}

      {puedeAdministrar && !obraActiva && (
        <div className="info-box">
          Esta obra no está activa. Solo puedes consultar sus planillas.
        </div>
      )}

      <div className="table-card">
        <div className="table-header table-header-stacked">
          <div>
            <h3>Planillas</h3>
            <p>
              {planillasFiltradas.length} de {planillas.length} planilla(s)
            </p>
          </div>

          <label className="compact-search">
            Buscar planilla
            <input
              value={busquedaPlanilla}
              onChange={(e) => setBusquedaPlanilla(e.target.value)}
              placeholder="Tarea, avance o periodo"
            />
          </label>
        </div>

        <div className="planilla-list">
          {planillasFiltradas.length > 0 && (
            <div className="planilla-list-head">
              <span>Tarea</span>
              <span>Estado al corte de hoy</span>
              <span>Acciones</span>
            </div>
          )}

          {planillasFiltradas.map((planilla) => (
            <div className="planilla-list-row" key={planilla.id_planilla}>
              <strong>
                {planilla.tarea}
                {Number(planilla.avance_real_total || 0) >=
                  Number(planilla.meta_esperada || 0) &&
                  Number(planilla.meta_esperada || 0) > 0 && (
                    <span className="completed-pill">✓ Completada</span>
                  )}
              </strong>
              <div className={`planilla-cutoff-diff ${claseDiferencia(planilla)}`}>
                <span>{textoDiferencia(planilla)}</span>
              </div>
              <div className="table-actions">
                <Link
                  className="small-button"
                  to={`/planillas/${planilla.id_planilla}`}
                  state={{
                    backTo: `/calles/${calle?.id_calle}`,
                    backLabel: "Volver a planillas",
                  }}
                >
                  Ver registro
                </Link>

                {puedeAdministrar && obraActiva && (
                  <>
                    <button
                      type="button"
                      className="small-button icon-button"
                      aria-label={`Editar planilla ${planilla.tarea}`}
                      title="Editar planilla"
                      onClick={() => iniciarEdicion(planilla)}
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24">
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      className="small-button danger-button icon-button"
                      aria-label={`Eliminar planilla ${planilla.tarea}`}
                      title="Eliminar planilla"
                      onClick={() => eliminarPlanilla(planilla.id_planilla)}
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24">
                        <path d="M3 6h18" />
                        <path d="M8 6V4h8v2" />
                        <path d="M19 6l-1 16H6L5 6" />
                        <path d="M10 11v6" />
                        <path d="M14 11v6" />
                      </svg>
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}

          {planillas.length > 0 && planillasFiltradas.length === 0 && (
            <p className="empty-list-message">No hay planillas para esa búsqueda.</p>
          )}

          {planillas.length === 0 && (
            <p className="empty-list-message">
              No hay planillas registradas para esta calle.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
