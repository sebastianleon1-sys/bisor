import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import api from "../api/api";
import { joinObra } from "../api/realtime";
import { useAuth } from "../context/useAuth";
import { puedeAdministrarObra } from "../utils/permisos";

function crearFecha(valor) {
  if (!valor) return null;
  const fecha = typeof valor === "string" ? valor.slice(0, 10) : valor;
  const date = new Date(`${fecha}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sumarDias(fecha, dias) {
  const copia = new Date(fecha);
  copia.setDate(copia.getDate() + dias);
  return copia;
}

function contarDiasHabiles(inicio, fin) {
  if (!inicio || !fin || inicio > fin) return 0;

  let total = 0;
  for (let cursor = new Date(inicio); cursor <= fin; cursor = sumarDias(cursor, 1)) {
    const dia = cursor.getDay();
    if (dia !== 0 && dia !== 6) total += 1;
  }

  return total;
}

export default function ObraDetallePage() {
  const { idObra } = useParams();
  const [searchParams] = useSearchParams();
  const { usuario } = useAuth();

  const [obra, setObra] = useState(null);
  const [calles, setCalles] = useState([]);
  const [estadisticas, setEstadisticas] = useState(null);
  const mostrandoEstadistica = searchParams.get("tab") === "estadistica";
  const [vistaEstadistica, setVistaEstadistica] = useState("avance");
  const [recursoDestacado, setRecursoDestacado] = useState("");
  const [filtroCalle, setFiltroCalle] = useState("");
  const [filtroTarea, setFiltroTarea] = useState("");
  const [filtroMagnitud, setFiltroMagnitud] = useState("");
  const [busquedaCalle, setBusquedaCalle] = useState("");
  const [busquedaPlanilla, setBusquedaPlanilla] = useState("");
  const [busquedaMaquinaria, setBusquedaMaquinaria] = useState("");
  const [busquedaTrabajador, setBusquedaTrabajador] = useState("");
  const [calleObservacionesActiva, setCalleObservacionesActiva] = useState("");
  const [nombreCalle, setNombreCalle] = useState("");
  const [callesSeleccionadas, setCallesSeleccionadas] = useState([]);
  const [nombreGrupoCalles, setNombreGrupoCalles] = useState("");
  const [gruposAbiertos, setGruposAbiertos] = useState({});
  const [mostrarCrearCalle, setMostrarCrearCalle] = useState(false);
  const [mostrarAgruparCalles, setMostrarAgruparCalles] = useState(false);
  const [editandoCalleId, setEditandoCalleId] = useState(null);
  const [nombreCalleEditado, setNombreCalleEditado] = useState("");
  const [calleArrastrada, setCalleArrastrada] = useState(null);
  const [grupoSobreArrastre, setGrupoSobreArrastre] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [exportandoEstadisticas, setExportandoEstadisticas] = useState(false);
  const [error, setError] = useState("");
  const pulsacionArrastreRef = useRef(null);

  const puedeAdministrar = puedeAdministrarObra(usuario);

  const cargarDetalle = useCallback(async () => {
    try {
      setCargando(true);
      setError("");

      const [obraResponse, callesResponse] = await Promise.all([
        api.get(`/obras/${idObra}`),
        api.get(`/obras/${idObra}/calles`),
      ]);

      setObra(obraResponse.data.obra);
      setCalles(callesResponse.data.calles);
      setCallesSeleccionadas((prev) => {
        const disponibles = new Set(
          callesResponse.data.calles.map((calle) => Number(calle.id_calle))
        );
        return prev.filter((id) => disponibles.has(Number(id)));
      });

      if (!mostrandoEstadistica) {
        setEstadisticas(null);
        return;
      }

      try {
        const estadisticasResponse = await api.get(`/obras/${idObra}/resumen`);
        setEstadisticas(estadisticasResponse.data);
      } catch (error) {
        setEstadisticas({
          resumen: null,
          planillas: [],
          maquinaria: [],
          trabajadores: [],
        });
        setError(
          error.response?.data?.message ||
            "La obra cargó, pero no se pudo cargar su estadística."
        );
      }
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando detalle de la obra.");
    } finally {
      setCargando(false);
    }
  }, [idObra, mostrandoEstadistica]);

  async function crearCalle(e) {
    e.preventDefault();

    const nombres = [
      ...new Set(
        nombreCalle
          .split(/[\n,;]+/)
          .map((nombre) => nombre.trim())
          .filter(Boolean)
      ),
    ];

    if (nombres.length === 0) return;

    try {
      setError("");

      const fallidas = [];

      for (const nombre of nombres) {
        try {
          await api.post(`/obras/${idObra}/calles`, { nombre });
        } catch (error) {
          fallidas.push({
            nombre,
            message: error.response?.data?.message || "No se pudo crear.",
          });
        }
      }

      await cargarDetalle();

      if (fallidas.length === 0) {
        setNombreCalle("");
        setMostrarCrearCalle(nombres.length > 1 ? true : false);
        return;
      }

      setNombreCalle(fallidas.map((item) => item.nombre).join("\n"));
      setError(
        `Se agregaron ${nombres.length - fallidas.length} calle(s). ` +
          `No se pudieron agregar: ${fallidas
            .map((item) => `${item.nombre} (${item.message})`)
            .join(", ")}`
      );
    } catch (error) {
      setError(error.response?.data?.message || "Error creando calle.");
    }
  }

  async function eliminarCalle(idCalle) {
    const confirmado = window.confirm(
      "¿Seguro que deseas enviar esta calle a papelera? Podrá recuperarse durante 30 días."
    );

    if (!confirmado) return;

    try {
      setError("");

      await api.delete(`/calles/${idCalle}`);
      await cargarDetalle();
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando calle.");
    }
  }

  function iniciarEdicionCalle(calle) {
    setEditandoCalleId(calle.id_calle);
    setNombreCalleEditado(calle.nombre || "");
    setError("");
  }

  function cancelarEdicionCalle() {
    setEditandoCalleId(null);
    setNombreCalleEditado("");
  }

  async function guardarEdicionCalle(event, idCalle) {
    event.preventDefault();

    if (!nombreCalleEditado.trim()) {
      setError("El nombre de la calle es obligatorio.");
      return;
    }

    try {
      setError("");
      await api.put(`/calles/${idCalle}`, { nombre: nombreCalleEditado.trim() });
      cancelarEdicionCalle();
      await cargarDetalle();
    } catch (error) {
      setError(error.response?.data?.message || "Error editando calle.");
    }
  }

  function alternarSeleccionCalle(idCalle) {
    const id = Number(idCalle);
    setCallesSeleccionadas((prev) =>
      prev.includes(id) ? prev.filter((actual) => actual !== id) : [...prev, id]
    );
  }

  async function agruparCalles(e) {
    e.preventDefault();

    if (callesSeleccionadas.length < 2) {
      setError("Selecciona al menos 2 calles para agrupar.");
      return;
    }

    if (!nombreGrupoCalles.trim()) {
      setError("Indica el nombre de la carpeta.");
      return;
    }

    try {
      setError("");

      await api.post(`/obras/${idObra}/calles/agrupar`, {
        nombre: nombreGrupoCalles,
        calles: callesSeleccionadas,
      });

      setNombreGrupoCalles("");
      setCallesSeleccionadas([]);
      setMostrarAgruparCalles(false);
      await cargarDetalle();
    } catch (error) {
      setError(error.response?.data?.message || "Error agrupando calles.");
    }
  }

  async function moverCalleAGrupo(idCalle, idGrupo) {
    const calle = calles.find((item) => String(item.id_calle) === String(idCalle));
    const grupoActual = calle?.id_grupo ? String(calle.id_grupo) : null;
    const grupoDestino = idGrupo ? String(idGrupo) : null;

    if (grupoActual === grupoDestino) return;

    try {
      setError("");
      await api.put(`/calles/${idCalle}/grupo`, { id_grupo: idGrupo });
      const grupoNombreDestino =
        idGrupo && grupoDestino
          ? calles.find((item) => String(item.id_grupo) === grupoDestino)?.grupo_nombre ||
            null
          : null;

      setCalles((prev) =>
        prev.map((item) =>
          String(item.id_calle) === String(idCalle)
            ? {
                ...item,
                id_grupo: idGrupo || null,
                grupo_nombre: grupoNombreDestino,
              }
            : item
        )
      );
      await cargarDetalle();
    } catch (error) {
      setError(error.response?.data?.message || "Error moviendo calle.");
    }
  }

  async function eliminarGrupoCalles(idGrupo) {
    const confirmado = window.confirm(
      "¿Eliminar esta carpeta? Las calles volverán a quedar sin carpeta."
    );

    if (!confirmado) return;

    try {
      setError("");
      await api.delete(`/obras/${idObra}/calles/grupos/${idGrupo}`);
      await cargarDetalle();
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando carpeta.");
    }
  }

  function iniciarArrastreCalle(event, idCalle) {
    const calle = calles.find((item) => String(item.id_calle) === String(idCalle));
    event.dataTransfer.setData("text/plain", String(idCalle));
    event.dataTransfer.effectAllowed = "move";
    setCalleArrastrada({
      id_calle: Number(idCalle),
      id_grupo: calle?.id_grupo ? Number(calle.id_grupo) : null,
    });
  }

  function esControlInteractivo(elemento) {
    return Boolean(
      elemento?.closest?.("button, a, input, textarea, select, label, form")
    );
  }

  function finalizarArrastreCalle() {
    setCalleArrastrada(null);
    setGrupoSobreArrastre(null);
    if (pulsacionArrastreRef.current?.timeout) {
      window.clearTimeout(pulsacionArrastreRef.current.timeout);
    }
    pulsacionArrastreRef.current = null;
  }

  function iniciarPulsacionCalle(event, idCalle) {
    if (!puedeAdministrar || obra?.estado !== "activa" || esControlInteractivo(event.target)) {
      return;
    }

    const calle = calles.find((item) => String(item.id_calle) === String(idCalle));
    const inicio = {
      x: event.clientX,
      y: event.clientY,
    };

    const timeout = window.setTimeout(() => {
      pulsacionArrastreRef.current = {
        ...pulsacionArrastreRef.current,
        activo: true,
      };
      setCalleArrastrada({
        id_calle: Number(idCalle),
        id_grupo: calle?.id_grupo ? Number(calle.id_grupo) : null,
      });
    }, 360);

    pulsacionArrastreRef.current = {
      idCalle: Number(idCalle),
      idGrupoActual: calle?.id_grupo ? Number(calle.id_grupo) : null,
      inicio,
      timeout,
      activo: false,
    };
  }

  function moverPulsacionCalle(event) {
    const estado = pulsacionArrastreRef.current;
    if (!estado) return;

    const distancia = Math.hypot(
      event.clientX - estado.inicio.x,
      event.clientY - estado.inicio.y
    );

    if (!estado.activo && distancia > 10) {
      finalizarArrastreCalle();
      return;
    }

    if (!estado.activo) return;

    const destino = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest("[data-street-drop-target]");

    setGrupoSobreArrastre(destino?.dataset.groupId || null);
  }

  function finalizarPulsacionCalle(event) {
    const estado = pulsacionArrastreRef.current;

    if (!estado) return;

    if (estado.timeout) {
      window.clearTimeout(estado.timeout);
    }

    if (!estado.activo) {
      pulsacionArrastreRef.current = null;
      return;
    }

    const destino = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest("[data-street-drop-target]");
    const grupoDestino = destino?.dataset.groupId || null;
    const idGrupoDestino = grupoDestino === "sin-grupo" ? null : grupoDestino;

    finalizarArrastreCalle();
    moverCalleAGrupo(estado.idCalle, idGrupoDestino);
  }

  function permitirSoltarCalle(event, idGrupo = null) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setGrupoSobreArrastre(idGrupo ? String(idGrupo) : "sin-grupo");
  }

  function salirZonaSoltar(event, idGrupo = null) {
    const zona = idGrupo ? String(idGrupo) : "sin-grupo";
    const destino = event.currentTarget;

    if (!destino.contains(event.relatedTarget) && grupoSobreArrastre === zona) {
      setGrupoSobreArrastre(null);
    }
  }

  function soltarCalleEnGrupo(event, idGrupo) {
    event.preventDefault();
    const idCalle = Number(event.dataTransfer.getData("text/plain"));
    finalizarArrastreCalle();
    if (!idCalle) return;
    moverCalleAGrupo(idCalle, idGrupo);
  }

  function alternarGrupo(nombreGrupo) {
    setGruposAbiertos((prev) => ({
      ...prev,
      [nombreGrupo]: !(prev[nombreGrupo] ?? true),
    }));
  }

  useEffect(() => {
    async function inicializar() {
      await cargarDetalle();
    }

    inicializar();
  }, [cargarDetalle]);

  useEffect(() => {
    const recargar = () => cargarDetalle();

    return joinObra(idObra, {
      calle_creada: recargar,
      calle_actualizada: recargar,
      calle_eliminada: recargar,
      calle_restaurada: recargar,
      calles_agrupadas: recargar,
      planilla_creada: recargar,
      planilla_actualizada: recargar,
      planilla_eliminada: recargar,
      planilla_restaurada: recargar,
      registro_creado: recargar,
      registro_actualizado: recargar,
      registro_eliminado: recargar,
      registro_restaurado: recargar,
      maquinaria_asignada: recargar,
      maquinaria_desasignada: recargar,
      trabajador_creado: recargar,
      trabajador_actualizado: recargar,
      trabajador_estado_actualizado: recargar,
      trabajador_eliminado: recargar,
    });
  }, [cargarDetalle, idObra]);

  const formatearNumero = (valor) =>
    Number(valor || 0).toLocaleString("es-CL", {
      maximumFractionDigits: 2,
    });

  const formatearFecha = (fecha) =>
    fecha ? new Date(fecha).toLocaleDateString("es-CL") : "Sin fecha";

  const obtenerEstadoAvance = (diferencia) => {
    const valor = Number(diferencia || 0);

    if (valor > 0) return "adelantado";
    if (valor < 0) return "atrasado";
    return "al-dia";
  };

  const opcionesCalles = useMemo(() => {
    const nombres = new Set();

    for (const planilla of estadisticas?.planillas || []) {
      if (planilla.calle) nombres.add(planilla.calle);
    }

    return Array.from(nombres).sort((a, b) => a.localeCompare(b, "es"));
  }, [estadisticas]);

  const opcionesTareas = useMemo(() => {
    const nombres = new Set();

    for (const planilla of estadisticas?.planillas || []) {
      if (planilla.tarea) nombres.add(planilla.tarea);
    }

    return Array.from(nombres).sort((a, b) => a.localeCompare(b, "es"));
  }, [estadisticas]);

  const planillasFiltradas = useMemo(() => {
    const planillas = (estadisticas?.planillas || []).filter((planilla) => {
      const busqueda = busquedaPlanilla.trim().toLowerCase();
      const coincideCalle = !filtroCalle || planilla.calle === filtroCalle;
      const coincideTarea = !filtroTarea || planilla.tarea === filtroTarea;
      const diferencia = Number(planilla.diferencia_esperada || 0);
      const coincideMagnitud =
        !filtroMagnitud ||
        (filtroMagnitud === "atrasadas" && diferencia < 0) ||
        (filtroMagnitud === "adelantadas" && diferencia > 0);
      const coincideBusqueda =
        !busqueda ||
        [
          planilla.calle,
          planilla.tarea,
          planilla.descripcion,
          planilla.unidad,
          formatearFecha(planilla.fecha_inicio),
          formatearFecha(planilla.fecha_fin),
        ]
          .filter(Boolean)
          .some((valor) => String(valor).toLowerCase().includes(busqueda));

      return coincideCalle && coincideTarea && coincideMagnitud && coincideBusqueda;
    });

    if (filtroMagnitud === "atrasadas") {
      return [...planillas].sort(
        (a, b) =>
          Math.abs(Number(b.diferencia_esperada || 0)) -
          Math.abs(Number(a.diferencia_esperada || 0))
      );
    }

    if (filtroMagnitud === "adelantadas") {
      return [...planillas].sort(
        (a, b) => Number(b.diferencia_esperada || 0) - Number(a.diferencia_esperada || 0)
      );
    }

    return planillas;
  }, [busquedaPlanilla, estadisticas, filtroCalle, filtroMagnitud, filtroTarea]);

  const diasHabilesRestantesObra = useMemo(() => {
    const planillas = estadisticas?.planillas || [];
    const fechaCorte = crearFecha(estadisticas?.resumen?.fecha_corte || new Date());
    const fechasFin = planillas
      .map((planilla) => crearFecha(planilla.fecha_fin))
      .filter(Boolean);
    const fechaFinObra = fechasFin.length
      ? fechasFin.reduce((mayor, fecha) => (fecha > mayor ? fecha : mayor), fechasFin[0])
      : null;

    return contarDiasHabiles(fechaCorte, fechaFinObra);
  }, [estadisticas]);

  const maquinariaFiltrada = useMemo(() => {
    const busqueda = busquedaMaquinaria.trim().toLowerCase();

    if (!busqueda) return estadisticas?.maquinaria || [];

    return (estadisticas?.maquinaria || []).filter((maquinaria) =>
      [maquinaria.nombre, maquinaria.patente, maquinaria.tareas]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(busqueda))
    );
  }, [busquedaMaquinaria, estadisticas]);

  const trabajadoresFiltrados = useMemo(() => {
    const busqueda = busquedaTrabajador.trim().toLowerCase();

    if (!busqueda) return estadisticas?.trabajadores || [];

    return (estadisticas?.trabajadores || []).filter((trabajador) =>
      [trabajador.nombre, trabajador.apellido, trabajador.oficio, trabajador.tareas]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(busqueda))
    );
  }, [busquedaTrabajador, estadisticas]);

  const callesFiltradas = useMemo(() => {
    const busqueda = busquedaCalle.trim().toLowerCase();

    if (!busqueda) return calles;

    return calles.filter((calle) =>
      String(calle.nombre || "")
        .toLowerCase()
        .includes(busqueda)
    );
  }, [busquedaCalle, calles]);

  const gruposCalles = useMemo(() => {
    const grupos = new Map();
    const sinGrupo = [];

    for (const calle of callesFiltradas) {
      if (!calle.id_grupo) {
        sinGrupo.push(calle);
        continue;
      }

      const key = String(calle.id_grupo);
      const grupo = grupos.get(key) || {
        id_grupo: calle.id_grupo,
        nombre: calle.grupo_nombre || "Carpeta sin nombre",
        calles: [],
      };

      grupo.calles.push(calle);
      grupos.set(key, grupo);
    }

    return {
      sinGrupo,
      grupos: Array.from(grupos.values()).sort((a, b) =>
        a.nombre.localeCompare(b.nombre, "es")
      ),
    };
  }, [callesFiltradas]);

  const filtrosActivos = Boolean(
    filtroCalle || filtroTarea || filtroMagnitud || busquedaPlanilla
  );

  const calleObservacionesSeleccionada = useMemo(() => {
    const callesConObservaciones = estadisticas?.observaciones_registros || [];
    return (
      callesConObservaciones.find(
        (calle) => String(calle.id_calle) === String(calleObservacionesActiva)
      ) ||
      callesConObservaciones[0] ||
      null
    );
  }, [calleObservacionesActiva, estadisticas]);

  function irARecursos(tipo) {
    setVistaEstadistica("recursos");
    setRecursoDestacado(tipo);
    window.setTimeout(() => setRecursoDestacado(""), 1200);
  }

  function volverAEstadisticas() {
    setVistaEstadistica("total");
  }

  async function descargarEstadisticas() {
    try {
      setExportandoEstadisticas(true);
      setError("");
      const response = await api.get(`/obras/${idObra}/resumen/export`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      const contentDisposition = response.headers["content-disposition"] || "";
      const filename =
        contentDisposition.match(/filename="([^"]+)"/)?.[1] ||
        `estadisticas-obra-${idObra}.xlsx`;

      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setError(error.response?.data?.message || "Error exportando estadísticas.");
    } finally {
      setExportandoEstadisticas(false);
    }
  }

  const estadoVolverEstadistica = {
    backTo: `/obras/${idObra}?tab=estadistica`,
    backLabel: "Volver a estadísticas",
  };

  if (cargando) {
    return (
      <div className="page">
        <p>Cargando obra...</p>
      </div>
    );
  }

  if (error && !obra) {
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
          <Link className="text-link" to="/obras">
            ← Volver a obras
          </Link>
          <h2>{obra?.nombre}</h2>
          <p>{obra?.descripcion || "Sin descripción"}</p>
        </div>

        <div className="page-header-actions">
          {mostrandoEstadistica && (
            <button
              type="button"
              className="small-button action-primary"
              onClick={descargarEstadisticas}
              disabled={exportandoEstadisticas}
            >
              {exportandoEstadisticas ? "Exportando..." : "Exportar Excel"}
            </button>
          )}
          <span className={`badge badge-${obra?.estado}`}>{obra?.estado}</span>
        </div>
      </div>

      {error && <div className="form-error">{error}</div>}

      {!mostrandoEstadistica && puedeAdministrar && obra?.estado === "activa" && (
        <div className="toolbar-row">
          <button
            type="button"
            className="small-button"
            onClick={() => setMostrarCrearCalle((prev) => !prev)}
          >
            {mostrarCrearCalle ? "Cancelar" : "+ Crear calle"}
          </button>
          <button
            type="button"
            className="small-button"
            disabled={callesSeleccionadas.length < 2}
            onClick={() => setMostrarAgruparCalles((prev) => !prev)}
          >
            Agrupar
          </button>
        </div>
      )}

      {!mostrandoEstadistica &&
        puedeAdministrar &&
        obra?.estado === "activa" &&
        mostrarCrearCalle && (
          <form className="panel-form" onSubmit={crearCalle}>
            <h3>Nueva calle</h3>

            <div className="form-grid form-grid-action">
              <label>
                Nombre de calle(s)
                <textarea
                  value={nombreCalle}
                  onChange={(e) => setNombreCalle(e.target.value)}
                  placeholder={"Los Pinos\nLos Aromos\nLos Robles"}
                />
                <span className="field-hint">
                  Puedes pegar varias calles separadas por salto de línea, coma o punto y
                  coma.
                </span>
              </label>

              <div className="form-action">
                <button>Agregar calle(s)</button>
              </div>
            </div>
          </form>
        )}

      {!mostrandoEstadistica &&
        puedeAdministrar &&
        obra?.estado === "activa" &&
        mostrarAgruparCalles && (
          <form className="panel-form" onSubmit={agruparCalles}>
            <h3>Agrupar calles</h3>

            <div className="form-grid form-grid-action">
              <label>
                Nombre de la carpeta
                <input
                  value={nombreGrupoCalles}
                  onChange={(e) => setNombreGrupoCalles(e.target.value)}
                  placeholder="Ej: Sector norte"
                />
                <span className="field-hint">
                  {callesSeleccionadas.length} calle(s) seleccionada(s).
                </span>
              </label>

              <div className="form-action">
                <button disabled={callesSeleccionadas.length < 2}>Crear carpeta</button>
              </div>
            </div>
          </form>
        )}

      {!mostrandoEstadistica && puedeAdministrar && obra?.estado !== "activa" && (
        <div className="info-box">
          Esta obra no está activa. Solo puedes consultar la información.
        </div>
      )}

      {!mostrandoEstadistica && (
        <div className="table-card">
          <div className="table-header table-header-stacked">
            <div>
              <h3>Calles registradas</h3>
              <p>
                {callesFiltradas.length} de {calles.length} calle(s)
              </p>
            </div>

            <label className="compact-search">
              Buscar calle
              <input
                value={busquedaCalle}
                onChange={(e) => setBusquedaCalle(e.target.value)}
                placeholder="Nombre de calle"
              />
            </label>
          </div>

          <div className="street-list">
            <div className="street-list-head">
              <span></span>
              <span>Nombre</span>
              <span>Fecha de creación</span>
              <span>Acciones</span>
            </div>

            {gruposCalles.grupos.map((grupo) => {
              const abierto = gruposAbiertos[grupo.id_grupo] ?? true;
              const zonaActiva = grupoSobreArrastre === String(grupo.id_grupo);

              return (
                <div
                  className={`street-folder ${zonaActiva ? "drag-over" : ""}`}
                  key={grupo.id_grupo}
                  data-street-drop-target
                  data-group-id={String(grupo.id_grupo)}
                  onDragOver={
                    puedeAdministrar && obra?.estado === "activa"
                      ? (event) => permitirSoltarCalle(event, grupo.id_grupo)
                      : undefined
                  }
                  onDragLeave={
                    puedeAdministrar && obra?.estado === "activa"
                      ? (event) => salirZonaSoltar(event, grupo.id_grupo)
                      : undefined
                  }
                  onDrop={
                    puedeAdministrar && obra?.estado === "activa"
                      ? (event) => soltarCalleEnGrupo(event, grupo.id_grupo)
                      : undefined
                  }
                >
                  <div
                    className="street-folder-header"
                  >
                    <button
                      type="button"
                      className="street-folder-toggle"
                      onClick={() => alternarGrupo(grupo.id_grupo)}
                    >
                      <span aria-hidden="true">{abierto ? "▾" : "▸"}</span>
                      <strong>{grupo.nombre}</strong>
                      <small>{grupo.calles.length} calle(s)</small>
                    </button>
                    {puedeAdministrar && obra?.estado === "activa" && (
                      <button
                        type="button"
                        className="small-button danger-button icon-button folder-delete-action"
                        onClick={() => eliminarGrupoCalles(grupo.id_grupo)}
                        aria-label={`Eliminar carpeta ${grupo.nombre}`}
                        title="Eliminar carpeta"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M3 6h18" />
                          <path d="M8 6V4h8v2" />
                          <path d="M6 6l1 16h10l1-16" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                        </svg>
                      </button>
                    )}
                  </div>

                  {abierto &&
                    grupo.calles.map((calle) => (
                      <CalleRow
                        key={calle.id_calle}
                        calle={calle}
                        puedeAdministrar={puedeAdministrar}
                        obraActiva={obra?.estado === "activa"}
                        seleccionada={callesSeleccionadas.includes(
                          Number(calle.id_calle)
                        )}
                        onToggle={() => alternarSeleccionCalle(calle.id_calle)}
                        onDragStart={
                          puedeAdministrar && obra?.estado === "activa"
                            ? (event) => iniciarArrastreCalle(event, calle.id_calle)
                            : undefined
                        }
                        onDragEnd={finalizarArrastreCalle}
                        onPointerDown={(event) =>
                          iniciarPulsacionCalle(event, calle.id_calle)
                        }
                        onPointerMove={moverPulsacionCalle}
                        onPointerUp={finalizarPulsacionCalle}
                        onPointerCancel={finalizarArrastreCalle}
                        arrastrando={
                          String(calleArrastrada?.id_calle) === String(calle.id_calle)
                        }
                        onDelete={() => eliminarCalle(calle.id_calle)}
                        editando={String(editandoCalleId) === String(calle.id_calle)}
                        nombreEditado={nombreCalleEditado}
                        onStartEdit={() => iniciarEdicionCalle(calle)}
                        onChangeEdit={setNombreCalleEditado}
                        onSaveEdit={(event) => guardarEdicionCalle(event, calle.id_calle)}
                        onCancelEdit={cancelarEdicionCalle}
                      />
                    ))}
                </div>
              );
            })}

            <div
              className={`street-ungroup-zone ${
                grupoSobreArrastre === "sin-grupo" ? "drag-over" : ""
              }`}
              data-street-drop-target
              data-group-id="sin-grupo"
              onDragOver={
                puedeAdministrar && obra?.estado === "activa"
                  ? (event) => permitirSoltarCalle(event, null)
                  : undefined
              }
              onDragLeave={
                puedeAdministrar && obra?.estado === "activa"
                  ? (event) => salirZonaSoltar(event, null)
                  : undefined
              }
              onDrop={
                puedeAdministrar && obra?.estado === "activa"
                  ? (event) => soltarCalleEnGrupo(event, null)
                  : undefined
              }
            >
              {calleArrastrada && calleArrastrada.id_grupo && (
                <div className="street-drop-hint">Soltar aquí para sacar de carpeta</div>
              )}

              {gruposCalles.sinGrupo.map((calle) => (
                <CalleRow
                  key={calle.id_calle}
                  calle={calle}
                  puedeAdministrar={puedeAdministrar}
                  obraActiva={obra?.estado === "activa"}
                  seleccionada={callesSeleccionadas.includes(Number(calle.id_calle))}
                  onToggle={() => alternarSeleccionCalle(calle.id_calle)}
                  onDragStart={
                    puedeAdministrar && obra?.estado === "activa"
                      ? (event) => iniciarArrastreCalle(event, calle.id_calle)
                      : undefined
                  }
                  onDragEnd={finalizarArrastreCalle}
                  onPointerDown={(event) =>
                    iniciarPulsacionCalle(event, calle.id_calle)
                  }
                  onPointerMove={moverPulsacionCalle}
                  onPointerUp={finalizarPulsacionCalle}
                  onPointerCancel={finalizarArrastreCalle}
                  arrastrando={
                    String(calleArrastrada?.id_calle) === String(calle.id_calle)
                  }
                  onDelete={() => eliminarCalle(calle.id_calle)}
                  editando={String(editandoCalleId) === String(calle.id_calle)}
                  nombreEditado={nombreCalleEditado}
                  onStartEdit={() => iniciarEdicionCalle(calle)}
                  onChangeEdit={setNombreCalleEditado}
                  onSaveEdit={(event) => guardarEdicionCalle(event, calle.id_calle)}
                  onCancelEdit={cancelarEdicionCalle}
                />
              ))}
            </div>

            {calles.length > 0 && callesFiltradas.length === 0 && (
              <p className="muted-text">No hay calles para esa búsqueda.</p>
            )}

            {calles.length === 0 && (
              <p className="muted-text">No hay calles registradas en esta obra.</p>
            )}
          </div>
        </div>
      )}

      {mostrandoEstadistica && (
        <div className="stats-view">
          <div className="tabs stats-tabs">
            <button
              type="button"
              className={`tab ${vistaEstadistica === "avance" ? "active" : ""}`}
              onClick={() => setVistaEstadistica("avance")}
            >
              Avance por planilla
            </button>
            <button
              type="button"
              className={`tab ${vistaEstadistica === "recursos" ? "active" : ""}`}
              onClick={() => setVistaEstadistica("recursos")}
            >
              Maquinaria y personal
            </button>
            <button
              type="button"
              className={`tab ${vistaEstadistica === "total" ? "active" : ""}`}
              onClick={() => setVistaEstadistica("total")}
            >
              Total de obra
            </button>
          </div>

          {vistaEstadistica === "avance" && (
            <div className="table-card compact-table-card">
              <div className="table-header table-header-stacked">
                <div>
                  <h3>Avance por planilla</h3>
                  <p>
                    {planillasFiltradas.length} de {estadisticas?.planillas?.length || 0}{" "}
                    planilla(s)
                  </p>
                </div>

                <div className="filter-bar">
                  <label>
                    Buscar
                    <input
                      value={busquedaPlanilla}
                      onChange={(e) => setBusquedaPlanilla(e.target.value)}
                      placeholder="Calle, tarea o descripción"
                    />
                  </label>

                  <label>
                    Calle
                    <select
                      value={filtroCalle}
                      onChange={(e) => setFiltroCalle(e.target.value)}
                    >
                      <option value="">Todas</option>
                      {opcionesCalles.map((calle) => (
                        <option key={calle} value={calle}>
                          {calle}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Tarea
                    <select
                      value={filtroTarea}
                      onChange={(e) => setFiltroTarea(e.target.value)}
                    >
                      <option value="">Todas</option>
                      {opcionesTareas.map((tarea) => (
                        <option key={tarea} value={tarea}>
                          {tarea}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Magnitud
                    <select
                      value={filtroMagnitud}
                      onChange={(e) => setFiltroMagnitud(e.target.value)}
                    >
                      <option value="">Todas</option>
                      <option value="atrasadas">Atrasadas: mayor a menor</option>
                      <option value="adelantadas">Adelantadas: mayor a menor</option>
                    </select>
                  </label>

                  {filtrosActivos && (
                    <button
                      type="button"
                      className="small-button subtle-button"
                      onClick={() => {
                        setFiltroCalle("");
                        setFiltroTarea("");
                        setFiltroMagnitud("");
                        setBusquedaPlanilla("");
                      }}
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </div>

              <div className="stats-planilla-list">
                {planillasFiltradas.map((planilla) => (
                  <article className="stats-planilla-row" key={planilla.id_planilla}>
                    <div>
                      <Link
                        className="table-link stats-planilla-title"
                        to={`/planillas/${planilla.id_planilla}`}
                        state={estadoVolverEstadistica}
                      >
                        {planilla.tarea}
                      </Link>
                      {Number(planilla.avance_real_total || 0) >=
                        Number(planilla.meta_esperada || 0) &&
                        Number(planilla.meta_esperada || 0) > 0 && (
                          <span className="completed-pill">✓ Completada</span>
                        )}
                      <span>
                        {planilla.calle}
                        {planilla.descripcion ? ` · ${planilla.descripcion}` : ""}
                      </span>
                      <small>
                        {formatearFecha(planilla.fecha_inicio)} -{" "}
                        {formatearFecha(planilla.fecha_fin)}
                      </small>
                    </div>

                    <div className="stats-planilla-metrics">
                      <span>
                        Registrado
                        <strong>
                          {formatearNumero(planilla.avance_real_total)} {planilla.unidad}
                        </strong>
                      </span>
                      <span>
                        Esperado
                        <strong>
                          {formatearNumero(planilla.avance_esperado_hoy)}{" "}
                          {planilla.unidad}
                        </strong>
                      </span>
                      <span>
                        Total a ejecutar
                        <strong>
                          {formatearNumero(planilla.meta_esperada)} {planilla.unidad}
                        </strong>
                      </span>
                    </div>

                    <span
                      className={`status-pill status-${obtenerEstadoAvance(
                        planilla.diferencia_esperada
                      )}`}
                    >
                      {formatearNumero(planilla.diferencia_esperada)} {planilla.unidad}
                    </span>
                  </article>
                ))}

                {estadisticas?.planillas?.length > 0 &&
                  planillasFiltradas.length === 0 && (
                    <p className="empty-list-message">
                      No hay planillas para los filtros seleccionados.
                    </p>
                  )}

                {(!estadisticas?.planillas || estadisticas.planillas.length === 0) && (
                  <p className="empty-list-message">
                    No hay planillas registradas para resumir.
                  </p>
                )}
              </div>
            </div>
          )}

          {vistaEstadistica === "recursos" && (
            <div className="stats-columns">
              <div
                className={`table-card resource-highlight-card ${
                  recursoDestacado === "maquinaria" ? "highlight-ring" : ""
                }`}
              >
                <div className="table-header table-header-stacked">
                  <div>
                    <h3>Uso de maquinaria</h3>
                    <p>
                      {maquinariaFiltrada.length} de{" "}
                      {estadisticas?.maquinaria?.length || 0} equipo(s)
                    </p>
                  </div>

                  <label className="compact-search">
                    Buscar maquinaria
                    <input
                      value={busquedaMaquinaria}
                      onChange={(e) => setBusquedaMaquinaria(e.target.value)}
                      placeholder="Nombre, patente o tarea"
                    />
                  </label>
                </div>

                <table>
                  <thead>
                    <tr>
                      <th>Maquinaria</th>
                      <th>Horas</th>
                      <th>Uso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {maquinariaFiltrada.map((maquinaria) => (
                      <tr key={maquinaria.id_maquinaria}>
                        <td data-label="Maquinaria">
                          <Link
                            className="table-link"
                            to={`/maquinarias/${maquinaria.id_maquinaria}/calendario?obra=${obra?.id_obra}`}
                            state={{
                              backTo: `/obras/${obra?.id_obra}?tab=estadistica`,
                              backLabel: "Volver a estadísticas",
                            }}
                          >
                            {maquinaria.nombre}
                            {maquinaria.patente ? ` · ${maquinaria.patente}` : ""}
                          </Link>
                        </td>
                        <td data-label="Horas">
                          {formatearNumero(maquinaria.horas_totales)} h
                          <span className="table-subtext">
                            {formatearNumero(maquinaria.combustible_litros)} L combustible
                          </span>
                        </td>
                        <td data-label="Uso">
                          {maquinaria.tareas || "Sin tarea asociada"}
                        </td>
                      </tr>
                    ))}

                    {estadisticas?.maquinaria?.length > 0 &&
                      maquinariaFiltrada.length === 0 && (
                        <tr>
                          <td colSpan="3">No hay maquinaria para esa búsqueda.</td>
                        </tr>
                      )}

                    {(!estadisticas?.maquinaria ||
                      estadisticas.maquinaria.length === 0) && (
                      <tr>
                        <td colSpan="3">No hay maquinaria registrada en los avances.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div
                className={`table-card resource-highlight-card ${
                  recursoDestacado === "trabajadores" ? "highlight-ring" : ""
                }`}
              >
                <div className="table-header table-header-stacked">
                  <div>
                    <h3>Horas por trabajador</h3>
                    <p>
                      {trabajadoresFiltrados.length} de{" "}
                      {estadisticas?.trabajadores?.length || 0} trabajador(es)
                    </p>
                  </div>

                  <label className="compact-search">
                    Buscar trabajador
                    <input
                      value={busquedaTrabajador}
                      onChange={(e) => setBusquedaTrabajador(e.target.value)}
                      placeholder="Nombre, oficio o tarea"
                    />
                  </label>
                </div>

                <table>
                  <thead>
                    <tr>
                      <th>Trabajador</th>
                      <th>Horas</th>
                      <th>Uso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trabajadoresFiltrados.map((trabajador) => (
                      <tr key={trabajador.id_trabajador}>
                        <td data-label="Trabajador">
                          <Link
                            className="table-link"
                            to={`/trabajadores/${trabajador.id_trabajador}/calendario?obra=${obra?.id_obra}`}
                            state={{
                              backTo: `/obras/${obra?.id_obra}?tab=estadistica`,
                              backLabel: "Volver a estadísticas",
                            }}
                          >
                            {trabajador.nombre} {trabajador.apellido}
                          </Link>
                          <span className="table-subtext">{trabajador.oficio}</span>
                        </td>
                        <td data-label="Horas">
                          {formatearNumero(trabajador.horas_totales)} h
                        </td>
                        <td data-label="Uso">
                          {trabajador.tareas || "Sin tarea asociada"}
                        </td>
                      </tr>
                    ))}

                    {estadisticas?.trabajadores?.length > 0 &&
                      trabajadoresFiltrados.length === 0 && (
                        <tr>
                          <td colSpan="3">No hay trabajadores para esa búsqueda.</td>
                        </tr>
                      )}

                    {(!estadisticas?.trabajadores ||
                      estadisticas.trabajadores.length === 0) && (
                      <tr>
                        <td colSpan="3">
                          No hay trabajadores registrados en los avances.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {vistaEstadistica === "total" && (
            <section className="stats-summary-section">
              <div className="section-heading">
                <h3>Resumen total de obra</h3>
                <p>
                  Consolidado general por porcentaje para no mezclar unidades distintas.
                </p>
              </div>

              <div className="stats-grid">
                <div className="stat-card">
                  <span>Avance de obra</span>
                  <strong>
                    {formatearNumero(estadisticas?.resumen?.porcentaje_real_obra)}%
                  </strong>
                  <p>Promedio de avance sobre el total a ejecutar de cada planilla</p>
                </div>
                <div className="stat-card">
                  <span>Esperado a la fecha</span>
                  <strong>
                    {formatearNumero(estadisticas?.resumen?.porcentaje_esperado_obra)}%
                  </strong>
                  <p>Al {formatearFecha(estadisticas?.resumen?.fecha_corte)}</p>
                </div>
                <div
                  className={`stat-card stat-card-${obtenerEstadoAvance(
                    estadisticas?.resumen?.diferencia_porcentaje_obra
                  )}`}
                >
                  <span>Diferencia</span>
                  <strong>
                    {formatearNumero(estadisticas?.resumen?.diferencia_porcentaje_obra)}%
                  </strong>
                  <p>Comparado con lo que debería llevar</p>
                </div>
                <div className="stat-card">
                  <span>Días hábiles restantes</span>
                  <strong>{diasHabilesRestantesObra}</strong>
                  <p>Hasta la última fecha de término de planilla</p>
                </div>
              </div>

              <div className="stats-action-divider">
                <span>Accesos rápidos</span>
              </div>

              <div className="stats-grid stats-grid-small">
                <button
                  type="button"
                  className="stat-card stat-card-button"
                  onClick={() => irARecursos("maquinaria")}
                >
                  <span>Maquinaria</span>
                  <strong>
                    {formatearNumero(estadisticas?.resumen?.total_horas_maquinaria)} h
                  </strong>
                  <p>{estadisticas?.maquinaria?.length || 0} equipo(s) usado(s)</p>
                </button>
                <button
                  type="button"
                  className="stat-card stat-card-button"
                  onClick={() => irARecursos("trabajadores")}
                >
                  <span>Trabajadores</span>
                  <strong>
                    {formatearNumero(estadisticas?.resumen?.total_horas_trabajadores)} h
                  </strong>
                  <p>
                    {estadisticas?.trabajadores?.length || 0} persona(s) registrada(s)
                  </p>
                </button>
                <button
                  type="button"
                  className="stat-card stat-card-button"
                  onClick={() => setVistaEstadistica("no_trabajados")}
                >
                  <span>Días trabajados</span>
                  <strong>{estadisticas?.resumen?.dias_trabajados || 0}</strong>
                  <p>
                    {estadisticas?.resumen?.dias_no_trabajados || 0} día(s) no
                    trabajado(s)
                  </p>
                </button>
                <button
                  type="button"
                  className="stat-card stat-card-button"
                  onClick={() => setVistaEstadistica("observaciones")}
                >
                  <span>Observaciones</span>
                  <strong>
                    {estadisticas?.resumen?.total_observaciones_registros || 0}
                  </strong>
                  <p>
                    {estadisticas?.observaciones_registros?.length || 0} calle(s) con
                    observaciones
                  </p>
                </button>
              </div>
            </section>
          )}

          {vistaEstadistica === "no_trabajados" && (
            <section className="table-card stats-slide-card no-worked-slide">
              <div className="table-header">
                <div>
                  <h3>Días no trabajados</h3>
                  <p>
                    {estadisticas?.dias_no_trabajados?.length || 0} registro(s) marcados
                    como no trabajado.
                  </p>
                </div>

                <button
                  type="button"
                  className="small-button subtle-button"
                  onClick={volverAEstadisticas}
                >
                  Volver
                </button>
              </div>

              <div className="no-worked-list">
                {(estadisticas?.dias_no_trabajados || []).map((registro) => (
                  <article className="no-worked-row" key={registro.id_registro}>
                    <div>
                      <strong>{formatearFecha(registro.fecha)}</strong>
                      <span>
                        {registro.calle} · {registro.tarea}
                        {registro.descripcion ? ` · ${registro.descripcion}` : ""}
                      </span>
                    </div>
                    <p>{registro.observacion || "Sin observación."}</p>
                    <Link
                      className="small-button subtle-button"
                      to={`/planillas/${registro.id_planilla}`}
                      state={estadoVolverEstadistica}
                    >
                      Ver planilla
                    </Link>
                  </article>
                ))}

                {(!estadisticas?.dias_no_trabajados ||
                  estadisticas.dias_no_trabajados.length === 0) && (
                  <p className="empty-list-message">
                    No hay días marcados como no trabajado en esta obra.
                  </p>
                )}
              </div>
            </section>
          )}

          {vistaEstadistica === "observaciones" && (
            <section className="table-card stats-slide-card observations-slide">
              <div className="table-header">
                <div>
                  <h3>Observaciones de registros diarios</h3>
                  <p>
                    {estadisticas?.resumen?.total_observaciones_registros || 0}{" "}
                    observación(es) en registros diarios.
                  </p>
                </div>

                <button
                  type="button"
                  className="small-button subtle-button"
                  onClick={volverAEstadisticas}
                >
                  Volver
                </button>
              </div>

              {estadisticas?.observaciones_registros?.length > 0 ? (
                <div className="observations-browser">
                  <div className="observations-streets-list">
                    {estadisticas.observaciones_registros.map((calle) => (
                      <button
                        type="button"
                        className={`observation-street-button ${
                          String(calle.id_calle) ===
                          String(calleObservacionesSeleccionada?.id_calle)
                            ? "active"
                            : ""
                        }`}
                        key={calle.id_calle}
                        onClick={() => setCalleObservacionesActiva(calle.id_calle)}
                      >
                        <strong>{calle.calle}</strong>
                        <span>
                          {calle.planillas.length} planilla(s) ·{" "}
                          {calle.total_observaciones} observación(es)
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="observations-planillas-list">
                    {calleObservacionesSeleccionada?.planillas.map((planilla) => (
                      <Link
                        className="observation-planilla-link"
                        key={planilla.id_planilla}
                        to={`/planillas/${planilla.id_planilla}`}
                        state={estadoVolverEstadistica}
                      >
                        <div>
                          <strong>{planilla.tarea}</strong>
                          <span>
                            {planilla.descripcion || "Sin descripción"} · Última{" "}
                            {formatearFecha(planilla.ultima_observacion)}
                          </span>
                        </div>
                        <small>{planilla.total_observaciones} observación(es)</small>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="empty-list-message">
                  No hay observaciones en registros diarios de esta obra.
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function CalleRow({
  calle,
  puedeAdministrar,
  obraActiva,
  seleccionada,
  editando = false,
  nombreEditado = "",
  onToggle,
  onDragStart,
  onDragEnd,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  arrastrando = false,
  onDelete,
  onStartEdit,
  onChangeEdit,
  onSaveEdit,
  onCancelEdit,
}) {
  return (
    <div
      className={`street-list-row ${arrastrando ? "dragging" : ""}`}
      draggable={Boolean(onDragStart) && !editando}
      onDragStart={editando ? undefined : onDragStart}
      onDragEnd={onDragEnd}
      onPointerDown={editando ? undefined : onPointerDown}
      onPointerMove={editando ? undefined : onPointerMove}
      onPointerUp={editando ? undefined : onPointerUp}
      onPointerCancel={editando ? undefined : onPointerCancel}
    >
      <label className="street-select-box">
        <input
          type="checkbox"
          checked={seleccionada}
          onChange={onToggle}
          aria-label={`Seleccionar calle ${calle.nombre}`}
        />
      </label>
      {editando ? (
        <form className="street-inline-edit" onSubmit={onSaveEdit}>
          <input
            value={nombreEditado}
            onChange={(event) => onChangeEdit(event.target.value)}
            autoFocus
            aria-label={`Nombre de calle ${calle.nombre}`}
          />
          <button
            type="submit"
            className="small-button icon-button"
            aria-label={`Guardar calle ${calle.nombre}`}
            title="Guardar"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </button>
          <button
            type="button"
            className="small-button subtle-button icon-button"
            onClick={onCancelEdit}
            aria-label="Cancelar edición"
            title="Cancelar"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </form>
      ) : (
        <strong>{calle.nombre}</strong>
      )}
      <span>{new Date(calle.fecha_creacion).toLocaleDateString("es-CL")}</span>
      <div className="table-actions">
        <Link
          className="small-button action-primary street-planillas-button"
          to={`/calles/${calle.id_calle}`}
        >
          Ver planillas
        </Link>

        {puedeAdministrar && obraActiva && (
          <>
            {!editando && (
              <button
                type="button"
                className="small-button icon-button"
                onClick={onStartEdit}
                aria-label={`Editar calle ${calle.nombre}`}
                title="Editar calle"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </button>
            )}
            <button
              type="button"
              className="small-button danger-button icon-button"
              onClick={onDelete}
              aria-label={`Eliminar calle ${calle.nombre}`}
              title="Eliminar calle"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M6 6l1 16h10l1-16" />
                <path d="M10 11v6" />
                <path d="M14 11v6" />
              </svg>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
