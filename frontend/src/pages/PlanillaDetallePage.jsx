import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import api from "../api/api";
import { joinObra } from "../api/realtime";
import { useAuth } from "../context/useAuth";
import SearchSelect from "../components/SearchSelect";
import { puedeAdministrarObra, puedeRegistrarDiario } from "../utils/permisos";

const formVacio = (fecha = "") => ({
  tipo_registro: "normal",
  fecha,
  largo_metros: "",
  ancho_metros: "",
  profundidad_metros: "",
  cantidad: "",
  m3_transportados: "",
  observacion: "",
  maquinarias_principales: [],
  maquinarias_apoyo: [],
  trabajadores: [],
});

const diasSemana = ["Lun", "Mar", "Mie", "Jue", "Vie", "Sab", "Dom"];

function fechaLocal(valor) {
  if (!valor) return "";
  if (typeof valor === "string") return valor.slice(0, 10);
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    const anio = valor.getFullYear();
    const mes = String(valor.getMonth() + 1).padStart(2, "0");
    const dia = String(valor.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
  }
  return "";
}

function numeroDecimal(valor) {
  if (valor === "" || valor === null || valor === undefined) return 0;
  return Number(String(valor).replace(",", "."));
}

function valorDecimalNoNegativo(valor) {
  const texto = String(valor || "")
    .replace(",", ".")
    .replace(/[^\d.]/g, "");
  if (!texto) return "";
  const [entero, ...decimales] = texto.split(".");
  return decimales.length > 0 ? `${entero}.${decimales.join("")}` : entero;
}

function formatearPatente(valor) {
  const limpio = String(valor || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  return limpio.match(/.{1,2}/g)?.join("-") || "";
}

function crearFecha(valor) {
  const fecha = fechaLocal(valor);
  return fecha ? new Date(`${fecha}T00:00:00`) : null;
}

function sumarDias(fecha, dias) {
  const copia = new Date(fecha);
  copia.setDate(copia.getDate() + dias);
  return copia;
}

function fechaIsoLocal(fecha) {
  return [
    String(fecha.getFullYear()).padStart(4, "0"),
    String(fecha.getMonth() + 1).padStart(2, "0"),
    String(fecha.getDate()).padStart(2, "0"),
  ].join("-");
}

function domingoPascua(anio) {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;

  return new Date(anio, mes - 1, dia);
}

function feriadosChile(anio) {
  const feriados = new Set([
    `${anio}-01-01`,
    `${anio}-05-01`,
    `${anio}-05-21`,
    `${anio}-06-29`,
    `${anio}-07-16`,
    `${anio}-08-15`,
    `${anio}-09-18`,
    `${anio}-09-19`,
    `${anio}-10-12`,
    `${anio}-10-31`,
    `${anio}-11-01`,
    `${anio}-12-08`,
    `${anio}-12-25`,
  ]);

  const pascua = domingoPascua(anio);
  feriados.add(fechaIsoLocal(sumarDias(pascua, -2)));
  feriados.add(fechaIsoLocal(sumarDias(pascua, -1)));

  return feriados;
}

function esFeriado(fecha) {
  return feriadosChile(fecha.getFullYear()).has(fechaIsoLocal(fecha));
}

function esDiaHabil(fecha) {
  const dia = fecha.getDay();
  return dia !== 0 && dia !== 6 && !esFeriado(fecha);
}

function contarDiasHabiles(inicio, fin) {
  if (!inicio || !fin || inicio > fin) return 0;

  let total = 0;
  for (let cursor = new Date(inicio); cursor <= fin; cursor = sumarDias(cursor, 1)) {
    if (esDiaHabil(cursor)) total += 1;
  }

  return total;
}

function formatearNumero(valor) {
  return Number(valor || 0).toLocaleString("es-CL", { maximumFractionDigits: 2 });
}

function formatearFecha(valor) {
  const fecha = crearFecha(valor);
  return fecha ? fecha.toLocaleDateString("es-CL") : "Sin fecha";
}

function normalizarTextoBusqueda(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function esPlanillaTransporteBotadero(planilla) {
  const texto = normalizarTextoBusqueda(
    `${planilla?.tarea || ""} ${planilla?.descripcion || ""}`
  );

  return (
    texto.includes("transporte a botadero") || texto.includes("trasnporte a botadero")
  );
}

function calcularPorcentaje(valor, total) {
  const totalNumero = Number(total || 0);
  if (!totalNumero || totalNumero <= 0) return 0;
  return (Number(valor || 0) / totalNumero) * 100;
}

function TextoValorTotal({ valor, unidad, total, signed = false }) {
  const numero = Number(valor || 0);
  const signo = signed && numero > 0 ? "+" : "";

  return (
    <span className="metric-inline">
      <strong>
        {signo}
        {formatearNumero(numero)} {unidad}
      </strong>
      <small>
        {formatearNumero(calcularPorcentaje(valor, total))}% del total a ejecutar
      </small>
    </span>
  );
}

function getConfigUnidad(unidad = "") {
  const texto = unidad.toLowerCase().trim();

  if (texto.includes("m³") || texto.includes("m3")) {
    return {
      tipo: "volumen",
      etiqueta: "Volumen",
      unidadResultado: unidad,
      campos: ["largo_metros", "ancho_metros", "profundidad_metros"],
    };
  }

  if (texto.includes("metro lineal") || texto === "ml") {
    return {
      tipo: "lineal",
      etiqueta: "Avance",
      unidadResultado: unidad,
      campos: ["largo_metros"],
    };
  }

  if (texto.includes("kg")) {
    return {
      tipo: "cantidad",
      etiqueta: "Peso",
      unidadResultado: unidad,
      campos: ["cantidad"],
    };
  }

  if (texto.includes("pulgada")) {
    return {
      tipo: "area-pulgada",
      etiqueta: "Área",
      unidadResultado: unidad,
      campos: ["largo_metros", "ancho_metros"],
      unidadMedida: "pulg",
    };
  }

  return {
    tipo: "area",
    etiqueta: "Área",
    unidadResultado: unidad || "m²",
    campos: ["largo_metros", "ancho_metros"],
    unidadMedida: "m",
  };
}

function calcularAvanceFormulario(form, config) {
  const largo = numeroDecimal(form.largo_metros);
  const ancho = numeroDecimal(form.ancho_metros);
  const profundidad = numeroDecimal(form.profundidad_metros);
  const cantidad = numeroDecimal(form.cantidad);

  if (config.tipo === "volumen") return largo * ancho * profundidad;
  if (config.tipo === "lineal") return largo;
  if (config.tipo === "cantidad") return cantidad;
  return largo * ancho;
}

function nombreMesAnio(fecha) {
  return fecha.toLocaleDateString("es-CL", {
    month: "long",
    year: "numeric",
  });
}

export default function PlanillaDetallePage() {
  const { idPlanilla } = useParams();
  const location = useLocation();
  const { usuario } = useAuth();
  const fechaRestauradaRef = useRef(null);

  const [planilla, setPlanilla] = useState(null);
  const [registros, setRegistros] = useState([]);
  const [maquinarias, setMaquinarias] = useState([]);
  const [trabajadores, setTrabajadores] = useState([]);
  const [estadisticas, setEstadisticas] = useState(null);
  const [estadisticasMaquinarias, setEstadisticasMaquinarias] = useState([]);
  const [estadisticasTrabajadores, setEstadisticasTrabajadores] = useState([]);
  const [detalleDia, setDetalleDia] = useState(null);
  const [fechaSeleccionada, setFechaSeleccionada] = useState("");
  const [vistaDiaActiva, setVistaDiaActiva] = useState(false);
  const [modoEdicion, setModoEdicion] = useState(false);
  const [mostrarNuevaMaquinaria, setMostrarNuevaMaquinaria] = useState(false);
  const [mostrarNuevoTrabajador, setMostrarNuevoTrabajador] = useState(false);
  const [oficios, setOficios] = useState([]);
  const [nuevaMaquinaria, setNuevaMaquinaria] = useState({ nombre: "", patente: "" });
  const [nuevoTrabajador, setNuevoTrabajador] = useState({
    nombre: "",
    apellido: "",
    rut: "",
    id_oficio: "",
  });
  const [form, setForm] = useState(formVacio());
  const [cargando, setCargando] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mostrarEditorRango, setMostrarEditorRango] = useState(false);
  const [rangoForm, setRangoForm] = useState({ fecha_inicio: "", fecha_fin: "" });
  const [confirmacionRango, setConfirmacionRango] = useState(null);

  const puedeRegistrar = puedeRegistrarDiario(usuario);
  const puedeAdministrar = puedeAdministrarObra(usuario);
  const obraActiva = planilla?.estado_obra === "activa";
  const puedeCrearRegistro = puedeRegistrar && obraActiva;
  const puedeModificarRegistro = puedeAdministrar && obraActiva;
  const fechaActual = fechaLocal(new Date());
  const configUnidad = getConfigUnidad(planilla?.unidad);
  const avanceCalculado = calcularAvanceFormulario(form, configUnidad);
  const esTransporteBotadero = esPlanillaTransporteBotadero(planilla);

  const rango = useMemo(() => {
    if (!planilla) return { inicio: "", fin: "" };

    const inicio =
      planilla.fecha_inicio ||
      `${planilla.anio}-${String(planilla.mes).padStart(2, "0")}-01`;
    const ultimoDia = new Date(planilla.anio, planilla.mes, 0).getDate();
    const fin =
      planilla.fecha_fin ||
      `${planilla.anio}-${String(planilla.mes).padStart(2, "0")}-${String(ultimoDia).padStart(2, "0")}`;

    return { inicio: fechaLocal(inicio), fin: fechaLocal(fin) };
  }, [planilla]);

  const registrosPorFecha = useMemo(() => {
    const mapa = new Map();
    for (const registro of registros) {
      mapa.set(fechaLocal(registro.fecha), registro);
    }
    return mapa;
  }, [registros]);

  const diasCalendario = useMemo(() => {
    if (!rango.inicio || !rango.fin) return [];

    const inicio = crearFecha(rango.inicio);
    const fin = crearFecha(rango.fin);
    if (!inicio || !fin) return [];
    const dias = [];
    let cursor = new Date(inicio);

    while (cursor <= fin) {
      const mesInicio = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const mesFin = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
      const segmentoInicio = cursor > mesInicio ? new Date(cursor) : mesInicio;
      const segmentoFin = mesFin < fin ? mesFin : fin;
      const mesKey = `${cursor.getFullYear()}-${cursor.getMonth()}`;

      dias.push({
        tipo: "mes",
        key: `mes-${mesKey}`,
        etiqueta: nombreMesAnio(cursor),
      });

      const primerDiaSemana = (segmentoInicio.getDay() + 6) % 7;
      for (let index = 0; index < primerDiaSemana; index += 1) {
        dias.push({
          tipo: "spacer",
          key: `spacer-${mesKey}-${index}`,
        });
      }

      for (let dia = segmentoInicio; dia <= segmentoFin; dia = sumarDias(dia, 1)) {
        const fecha = dia.toISOString().slice(0, 10);
        const esDomingo = dia.getDay() === 0;
        const esDiaFeriado = esFeriado(dia);
        dias.push({
          tipo: "dia",
          fecha,
          numero: dia.getDate(),
          registro: registrosPorFecha.get(fecha),
          tieneObservacion: Boolean(registrosPorFecha.get(fecha)?.observacion?.trim()),
          esHoy: fecha === fechaActual,
          esDomingo,
          esFeriado: esDiaFeriado,
        });
      }

      cursor = sumarDias(segmentoFin, 1);
    }

    return dias;
  }, [fechaActual, rango, registrosPorFecha]);

  const rendimiento = useMemo(() => {
    if (!planilla || !rango.inicio) return null;

    const hoy = crearFecha(fechaActual);
    const fechaFin = crearFecha(rango.fin);
    const fechaInicio = crearFecha(rango.inicio);
    if (!hoy || !fechaFin || !fechaInicio) return null;

    let corte = fechaActual;
    if (hoy > fechaFin) corte = rango.fin;
    const fechaCorte = crearFecha(corte);
    const diasTranscurridos = contarDiasHabiles(fechaInicio, fechaCorte);
    const diasEsperados = Math.min(
      diasTranscurridos,
      Number(planilla.dias_laborales_considerados || 0)
    );
    const esperado = Number(planilla.avance_esperado_diario || 0) * diasEsperados;
    const acumulado = registros
      .filter(
        (registro) =>
          registro.tipo_registro === "normal" &&
          fechaLocal(registro.fecha) <= fechaLocal(corte)
      )
      .reduce((total, registro) => total + Number(registro.avance_dia || 0), 0);
    const diferencia = acumulado - esperado;
    const inicioRestante = hoy < fechaInicio ? fechaInicio : hoy;
    let diasHabilesRestantes = 0;

    if (inicioRestante <= fechaFin) {
      for (
        let cursor = new Date(inicioRestante);
        cursor <= fechaFin;
        cursor = sumarDias(cursor, 1)
      ) {
        const fechaCursor = fechaIsoLocal(cursor);
        const esHoyRegistrado =
          fechaCursor === fechaActual && registrosPorFecha.has(fechaCursor);

        if (esDiaHabil(cursor) && !esHoyRegistrado) {
          diasHabilesRestantes += 1;
        }
      }
    }

    const pendientePorEjecutar = Math.max(
      0,
      Number(planilla.meta_esperada || 0) - acumulado
    );
    const avanceIdealHoy =
      diasHabilesRestantes > 0 ? pendientePorEjecutar / diasHabilesRestantes : 0;

    return {
      corte,
      diasEsperados,
      esperado,
      acumulado,
      diferencia,
      diasHabilesRestantes,
      avanceIdealHoy,
    };
  }, [fechaActual, planilla, rango, registros, registrosPorFecha]);

  function abrirEditorRango() {
    setRangoForm({
      fecha_inicio: rango.inicio,
      fecha_fin: rango.fin,
    });
    setError("");
    setMostrarEditorRango(true);
  }

  function cerrarEditorRango() {
    if (guardando) return;
    setMostrarEditorRango(false);
    setConfirmacionRango(null);
  }

  function actualizarRango(campo, valor) {
    setRangoForm((prev) => ({ ...prev, [campo]: valor }));
    setConfirmacionRango(null);
  }

  function registrosFueraDeRango(fechaInicioIso, fechaFinIso) {
    return registros
      .filter((registro) => {
        const fecha = fechaLocal(registro.fecha);
        return fecha < fechaInicioIso || fecha > fechaFinIso;
      })
      .sort((a, b) => fechaLocal(a.fecha).localeCompare(fechaLocal(b.fecha)));
  }

  async function guardarRangoFechas(confirmarEliminacion = false) {
    const fechaInicio = crearFecha(rangoForm.fecha_inicio);
    const fechaFin = crearFecha(rangoForm.fecha_fin);

    if (!fechaInicio || !fechaFin) {
      setError("Debes ingresar fecha de inicio y fecha de término.");
      return;
    }

    if (fechaInicio > fechaFin) {
      setError("La fecha de inicio debe ser anterior o igual a la fecha de término.");
      return;
    }

    const diasHabiles = contarDiasHabiles(fechaInicio, fechaFin);
    if (diasHabiles <= 0) {
      setError("El rango debe tener al menos un día hábil.");
      return;
    }

    const registrosAEliminar = registrosFueraDeRango(
      rangoForm.fecha_inicio,
      rangoForm.fecha_fin
    );

    if (registrosAEliminar.length > 0 && !confirmarEliminacion) {
      setConfirmacionRango(registrosAEliminar);
      setError("");
      return;
    }

    try {
      setGuardando(true);
      setError("");
      await api.put(`/planillas/${idPlanilla}`, {
        id_tarea: planilla.id_tarea,
        id_unidad: planilla.id_unidad,
        fecha_inicio: rangoForm.fecha_inicio,
        fecha_fin: rangoForm.fecha_fin,
        descripcion: planilla.descripcion || "",
        meta_esperada: Number(planilla.meta_esperada || 0),
        costo_unitario_uf: Number(planilla.costo_unitario_uf || 0),
        tipo_meta: planilla.tipo_meta || "mensual",
        dias_laborales_considerados: diasHabiles,
        confirmar_eliminacion_registros: confirmarEliminacion,
      });

      setMostrarEditorRango(false);
      setConfirmacionRango(null);
      await cargarDatos(fechaSeleccionada);
    } catch (error) {
      if (error.response?.data?.code === "REGISTROS_FUERA_RANGO") {
        setConfirmacionRango(error.response.data.registros_fuera_rango || []);
        setError("");
        return;
      }

      setError(error.response?.data?.message || "Error actualizando el rango de fechas.");
    } finally {
      setGuardando(false);
    }
  }

  async function cargarDatos(fechaPreferida) {
    try {
      setCargando(true);
      setError("");

      const planillaResponse = await api.get(`/planillas/${idPlanilla}`);
      const planillaData = planillaResponse.data.planilla;
      setPlanilla(planillaData);

      const registrosResponse = await api.get(`/planillas/${idPlanilla}/registros`);
      setRegistros(registrosResponse.data.registros);
      setFechaSeleccionada(fechaPreferida || "");

      const [
        maquinariasResponse,
        trabajadoresResponse,
        oficiosResponse,
        estadisticasResponse,
      ] = await Promise.allSettled([
        api.get(`/maquinarias/obras/${planillaData.id_obra}`),
        api.get(`/obras/${planillaData.id_obra}/trabajadores`),
        api.get(`/catalogos/oficios?id_obra=${planillaData.id_obra}`),
        api.get(`/planillas/${idPlanilla}/estadisticas`),
      ]);

      if (maquinariasResponse.status === "fulfilled") {
        setMaquinarias(maquinariasResponse.value.data.maquinarias || []);
      } else {
        setMaquinarias([]);
      }

      if (trabajadoresResponse.status === "fulfilled") {
        setTrabajadores(trabajadoresResponse.value.data.trabajadores || []);
      } else {
        setTrabajadores([]);
      }

      if (oficiosResponse.status === "fulfilled") {
        setOficios(oficiosResponse.value.data.items || []);
      } else {
        setOficios([]);
      }

      if (estadisticasResponse.status === "fulfilled") {
        setEstadisticas(estadisticasResponse.value.data.estadisticas);
        setEstadisticasMaquinarias(estadisticasResponse.value.data.maquinarias || []);
        setEstadisticasTrabajadores(estadisticasResponse.value.data.trabajadores || []);
      } else {
        setEstadisticas(null);
        setEstadisticasMaquinarias([]);
        setEstadisticasTrabajadores([]);
      }
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando la planilla.");
    } finally {
      setCargando(false);
    }
  }

  async function cargarDetalle(fecha) {
    const registro = registrosPorFecha.get(fecha);
    setFechaSeleccionada(fecha);
    setModoEdicion(false);
    setError("");

    if (!registro) {
      setDetalleDia(null);
      setForm(formVacio(fecha));
      return;
    }

    try {
      setCargandoDetalle(true);
      const response = await api.get(`/registros/${registro.id_registro}`);
      setDetalleDia(response.data);
      llenarFormularioDesdeDetalle(response.data);
    } catch (error) {
      setError(error.response?.data?.message || "Error cargando el registro.");
    } finally {
      setCargandoDetalle(false);
    }
  }

  async function abrirDia(fecha) {
    const fechaObj = crearFecha(fecha);
    const hoy = crearFecha(fechaActual);

    // Validar que no sea una fecha futura
    if (fechaObj > hoy) {
      alert(
        "No puedes registrar un día futuro. Solo puedes registrar en días pasados y el día actual."
      );
      return;
    }

    await cargarDetalle(fecha);
    setVistaDiaActiva(true);
  }

  function volverAlCalendario() {
    setVistaDiaActiva(false);
    setModoEdicion(false);
    setDetalleDia(null);
    setForm(formVacio());
    setFechaSeleccionada("");
  }

  function llenarFormularioDesdeDetalle(detalle) {
    const principales = detalle.maquinarias
      .filter((m) => m.rol_en_registro === "principal")
      .map((m) => ({
        id_maquinaria: String(m.id_maquinaria),
        horas_trabajadas: String(m.horas_trabajadas || ""),
        combustible_litros:
          m.combustible_litros === null ? "" : String(m.combustible_litros),
        observacion: m.observacion || "",
        mostrar_observacion: Boolean(m.observacion),
      }));
    const apoyo = detalle.maquinarias
      .filter((m) => m.rol_en_registro === "apoyo")
      .map((m) => ({
        id_maquinaria: String(m.id_maquinaria),
        horas_trabajadas: String(m.horas_trabajadas || ""),
        combustible_litros:
          m.combustible_litros === null ? "" : String(m.combustible_litros),
        observacion: m.observacion || "",
        mostrar_observacion: Boolean(m.observacion),
      }));

    setForm({
      tipo_registro: detalle.registro.tipo_registro,
      fecha: fechaLocal(detalle.registro.fecha),
      largo_metros: detalle.registro.largo_metros
        ? String(detalle.registro.largo_metros)
        : "",
      ancho_metros: detalle.registro.ancho_metros
        ? String(detalle.registro.ancho_metros)
        : "",
      profundidad_metros: "",
      m3_transportados:
        detalle.registro.m3_transportados === null ||
        detalle.registro.m3_transportados === undefined
          ? ""
          : String(detalle.registro.m3_transportados),
      cantidad:
        !detalle.registro.largo_metros && detalle.registro.avance_dia
          ? String(detalle.registro.avance_dia)
          : "",
      observacion: detalle.registro.observacion || "",
      maquinarias_principales: principales.length > 0 ? principales : [],
      maquinarias_apoyo: apoyo,
      trabajadores: detalle.trabajadores.map((t) => ({
        id_trabajador: String(t.id_trabajador),
        horas_trabajadas: String(t.horas_trabajadas || ""),
        observacion: t.observacion || "",
        mostrar_observacion: Boolean(t.observacion),
      })),
    });
  }

  function actualizarCampo(campo, valor) {
    setForm((prev) => ({ ...prev, [campo]: valor }));
  }

  function actualizarLista(lista, index, campo, valor) {
    const valorNormalizado = ["horas_trabajadas", "combustible_litros"].includes(campo)
      ? valorDecimalNoNegativo(valor)
      : valor;

    setForm((prev) => {
      const copia = [...prev[lista]];
      copia[index] = { ...copia[index], [campo]: valorNormalizado };
      return { ...prev, [lista]: copia };
    });
  }

  function agregarItem(lista) {
    setForm((prev) => ({
      ...prev,
      [lista]: [
        ...prev[lista],
        lista === "trabajadores"
          ? {
              id_trabajador: "",
              horas_trabajadas: "",
              observacion: "",
              mostrar_observacion: false,
            }
          : {
              id_maquinaria: "",
              horas_trabajadas: "",
              combustible_litros: "",
              observacion: "",
              mostrar_observacion: false,
            },
      ],
    }));
  }

  function quitarItem(lista, index) {
    setForm((prev) => ({ ...prev, [lista]: prev[lista].filter((_, i) => i !== index) }));
  }

  function payloadFormulario() {
    if (form.tipo_registro === "no_trabajado") {
      return {
        fecha: fechaSeleccionada,
        tipo_registro: "no_trabajado",
        observacion: form.observacion,
      };
    }

    const normalizarMaquinaria = (item) => ({
      id_maquinaria: Number(item.id_maquinaria),
      horas_trabajadas: Number(item.horas_trabajadas),
      combustible_litros:
        item.combustible_litros === "" || item.combustible_litros === null
          ? null
          : Number(item.combustible_litros),
      observacion: item.observacion?.trim() || null,
    });

    const avance = calcularAvanceFormulario(form, configUnidad);
    const largo = numeroDecimal(form.largo_metros);
    const ancho = numeroDecimal(form.ancho_metros);
    const profundidad = numeroDecimal(form.profundidad_metros);

    return {
      fecha: fechaSeleccionada,
      tipo_registro: "normal",
      largo_metros:
        configUnidad.tipo === "cantidad" ? avance : largo || numeroDecimal(form.cantidad),
      ancho_metros:
        configUnidad.tipo === "volumen"
          ? ancho * profundidad
          : configUnidad.tipo === "lineal" || configUnidad.tipo === "cantidad"
            ? 1
            : ancho,
      m3_transportados: esTransporteBotadero
        ? numeroDecimal(form.m3_transportados)
        : null,
      observacion: form.observacion,
      maquinarias_principales: form.maquinarias_principales
        .filter((m) => m.id_maquinaria && m.horas_trabajadas)
        .map(normalizarMaquinaria),
      maquinarias_apoyo: form.maquinarias_apoyo
        .filter((m) => m.id_maquinaria && m.horas_trabajadas)
        .map(normalizarMaquinaria),
      trabajadores: form.trabajadores
        .filter((t) => t.id_trabajador && t.horas_trabajadas)
        .map((t) => ({
          id_trabajador: Number(t.id_trabajador),
          horas_trabajadas: Number(t.horas_trabajadas),
          observacion: t.observacion?.trim() || null,
        })),
    };
  }

  async function guardarRegistro(e) {
    e.preventDefault();

    if (
      form.tipo_registro === "normal" &&
      esTransporteBotadero &&
      !String(form.m3_transportados || "").trim()
    ) {
      setError("Debes ingresar los metros cúbicos transportados.");
      return;
    }

    const confirmado = window.confirm(
      "¿Seguro que todos los datos del registro diario son correctos?"
    );

    if (!confirmado) return;

    try {
      setGuardando(true);
      setError("");

      const registroActual = registrosPorFecha.get(fechaSeleccionada);

      if (registroActual && modoEdicion && puedeModificarRegistro) {
        await api.put(`/registros/${registroActual.id_registro}`, payloadFormulario());
      } else if (registroActual) {
        setError("Solo el administrador puede modificar registros existentes.");
        return;
      } else if (form.tipo_registro === "no_trabajado") {
        await api.post(`/planillas/${idPlanilla}/registros/no-trabajado`, {
          fecha: fechaSeleccionada,
          observacion: form.observacion,
        });
      } else {
        await api.post(`/planillas/${idPlanilla}/registros`, payloadFormulario());
      }

      setModoEdicion(false);
      await cargarDatos(fechaSeleccionada);
      setVistaDiaActiva(false);
    } catch (error) {
      setError(error.response?.data?.message || "Error guardando registro.");
    } finally {
      setGuardando(false);
    }
  }

  async function eliminarRegistro() {
    const registroActual = registrosPorFecha.get(fechaSeleccionada);
    if (!registroActual) return;

    const confirmado = window.confirm(
      "¿Seguro que deseas eliminar este registro diario definitivamente? El día volverá a quedar sin datos."
    );

    if (!confirmado) return;

    try {
      setGuardando(true);
      setError("");
      await api.delete(`/registros/${registroActual.id_registro}`);
      setDetalleDia(null);
      setModoEdicion(false);
      setFechaSeleccionada("");
      setForm(formVacio());
      await cargarDatos();
      setVistaDiaActiva(false);
    } catch (error) {
      setError(error.response?.data?.message || "Error eliminando registro.");
    } finally {
      setGuardando(false);
    }
  }

  async function crearMaquinariaRapida() {
    if (!nuevaMaquinaria.nombre.trim()) {
      setError("El nombre de la maquinaria es obligatorio.");
      return;
    }

    try {
      setGuardando(true);
      setError("");
      if (puedeAdministrar) {
        await api.post(`/maquinarias/obras/${planilla.id_obra}/quick`, nuevaMaquinaria);
      } else {
        await api.post("/solicitudes-recursos", {
          id_obra: planilla.id_obra,
          tipo_recurso: "maquinaria",
          payload: nuevaMaquinaria,
        });
        window.alert("Solicitud enviada al administrador.");
      }
      setNuevaMaquinaria({ nombre: "", patente: "" });
      setMostrarNuevaMaquinaria(false);
      await cargarDatos(fechaSeleccionada);
    } catch (error) {
      setError(
        error.response?.data?.message ||
          (puedeAdministrar ? "Error creando maquinaria." : "Error enviando solicitud.")
      );
    } finally {
      setGuardando(false);
    }
  }

  async function crearTrabajadorRapido() {
    if (!nuevoTrabajador.nombre.trim() || !nuevoTrabajador.id_oficio) {
      setError("El nombre y oficio del trabajador son obligatorios.");
      return;
    }

    try {
      setGuardando(true);
      setError("");
      const payload = {
        ...nuevoTrabajador,
        id_oficio: Number(nuevoTrabajador.id_oficio),
      };

      if (puedeAdministrar) {
        await api.post(`/obras/${planilla.id_obra}/trabajadores`, payload);
      } else {
        await api.post("/solicitudes-recursos", {
          id_obra: planilla.id_obra,
          tipo_recurso: "trabajador",
          payload,
        });
        window.alert("Solicitud enviada al administrador.");
      }
      setNuevoTrabajador({ nombre: "", apellido: "", rut: "", id_oficio: "" });
      setMostrarNuevoTrabajador(false);
      await cargarDatos(fechaSeleccionada);
    } catch (error) {
      setError(
        error.response?.data?.message ||
          (puedeAdministrar ? "Error creando trabajador." : "Error enviando solicitud.")
      );
    } finally {
      setGuardando(false);
    }
  }

  useEffect(() => {
    cargarDatos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idPlanilla]);

  useEffect(() => {
    if (vistaDiaActiva && fechaSeleccionada && registros.length >= 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      cargarDetalle(fechaSeleccionada);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registrosPorFecha]);

  useEffect(() => {
    const fechaRegistro = location.state?.openDate;

    if (!planilla || !fechaRegistro || fechaRestauradaRef.current === fechaRegistro) {
      return;
    }

    fechaRestauradaRef.current = fechaRegistro;
    setFechaSeleccionada(fechaRegistro);
    setVistaDiaActiva(true);
    cargarDetalle(fechaRegistro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state?.openDate, planilla]);

  useEffect(() => {
    const idObra = planilla?.id_obra;
    if (!idObra) return undefined;

    const recargarSiCorresponde = (payload = {}) => {
      if (!payload.id_planilla || String(payload.id_planilla) === String(idPlanilla)) {
        cargarDatos(fechaSeleccionada);
      }
    };

    const recargarRecursos = () => cargarDatos(fechaSeleccionada);

    return joinObra(idObra, {
      registro_creado: recargarSiCorresponde,
      registro_actualizado: recargarSiCorresponde,
      registro_eliminado: recargarSiCorresponde,
      registro_restaurado: recargarSiCorresponde,
      planilla_actualizada: recargarSiCorresponde,
      maquinaria_asignada: recargarRecursos,
      maquinaria_desasignada: recargarRecursos,
      trabajador_creado: recargarRecursos,
      trabajador_actualizado: recargarRecursos,
      trabajador_estado_actualizado: recargarRecursos,
      trabajador_eliminado: recargarRecursos,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fechaSeleccionada, idPlanilla, planilla?.id_obra]);

  if (cargando) {
    return (
      <div className="page">
        <p>Cargando planilla...</p>
      </div>
    );
  }

  if (error && !planilla) {
    return (
      <div className="page">
        <div className="form-error">{error}</div>
        <Link className="text-link" to="/obras">
          Volver a obras
        </Link>
      </div>
    );
  }

  const registroSeleccionado = registrosPorFecha.get(fechaSeleccionada);
  const mostrarFormulario =
    (puedeCrearRegistro && !registroSeleccionado) ||
    (puedeModificarRegistro && registroSeleccionado && modoEdicion);
  const volverA = location.state?.backTo || `/calles/${planilla?.id_calle}`;
  const etiquetaVolver = location.state?.backLabel || "Volver a planillas";
  const estadoVolverDesdeMaquinaria = {
    backTo: `/planillas/${idPlanilla}`,
    backLabel: "Volver al registro diario",
    backState: {
      openDate: fechaSeleccionada || null,
      backTo: volverA,
      backLabel: etiquetaVolver,
    },
  };

  return (
    <div className="page planilla-page">
      <div className="page-header compact-header">
        <div>
          <Link className="text-link" to={volverA} state={location.state?.backState}>
            ← {etiquetaVolver}
          </Link>
          <h2 className="planilla-title">
            <span>{planilla?.tarea}</span>
            {planilla?.descripcion && <span>{planilla.descripcion}</span>}
          </h2>
          <p>
            {planilla?.calle} · {formatearFecha(rango.inicio)} -{" "}
            {formatearFecha(rango.fin)}
          </p>
        </div>

        <span className={`badge badge-${planilla?.estado_obra}`}>
          Obra {planilla?.estado_obra}
        </span>
      </div>

      {error && <div className="form-error">{error}</div>}

      {!vistaDiaActiva ? (
        <>
          {rendimiento && (
            <section className="table-card performance-panel">
              <div
                className={`performance-equation ${
                  rendimiento.diferencia < 0
                    ? "behind"
                    : rendimiento.diferencia > 0
                      ? "ahead"
                      : "on-track"
                }`}
              >
                <p className="performance-date">
                  Corte al {formatearFecha(rendimiento.corte)}
                </p>
                <div className="performance-line current">
                  <span>Al día de hoy llevas</span>
                  <TextoValorTotal
                    valor={rendimiento.acumulado}
                    unidad={planilla?.unidad}
                    total={planilla?.meta_esperada}
                  />
                </div>
                <div className="performance-line expected">
                  <span>Deberías llevar</span>
                  <TextoValorTotal
                    valor={rendimiento.esperado}
                    unidad={planilla?.unidad}
                    total={planilla?.meta_esperada}
                  />
                </div>
                <div className="performance-line difference">
                  <span>
                    Vas{" "}
                    {rendimiento.diferencia < 0
                      ? "atrasado por"
                      : rendimiento.diferencia > 0
                        ? "adelantado por"
                        : "al día"}
                  </span>
                  <TextoValorTotal
                    valor={rendimiento.diferencia}
                    unidad={planilla?.unidad}
                    total={planilla?.meta_esperada}
                    signed
                  />
                </div>
                <small className="performance-days">
                  Cálculo sobre {formatearNumero(rendimiento.diasEsperados)} día(s)
                  esperados al corte.
                </small>
              </div>

              {esTransporteBotadero && (
                <div className="summary-strip mini transport-m3-card">
                  <div>
                    <span>M³ transportados</span>
                    <strong>
                      {formatearNumero(estadisticas?.m3TransportadosTotal)} m³
                    </strong>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="table-card planilla-calendar-card">
            <div className="table-header">
              <div>
                <h3>Calendario</h3>
                <p>Los días verdes tienen registro. Los grises están pendientes.</p>
              </div>
              {puedeAdministrar && obraActiva && (
                <button
                  type="button"
                  className="small-button action-primary"
                  onClick={abrirEditorRango}
                >
                  Editar rango de fecha
                </button>
              )}
            </div>

            <div className="calendar-legend">
              <span>
                <i className="legend-box legend-worked" /> Registrado
              </span>
              <span>
                <i className="legend-box legend-empty" /> Pendiente
              </span>
              <span>
                <i className="legend-dot" /> Observación del registro
              </span>
            </div>

            <div className="calendar-grid planilla-calendar-grid">
              {diasSemana.map((dia) => (
                <div className="calendar-weekday" key={dia}>
                  {dia}
                </div>
              ))}

              {diasCalendario.map((dia) =>
                dia.tipo === "mes" ? (
                  <div className="calendar-month-label" key={dia.key}>
                    {dia.etiqueta}
                  </div>
                ) : dia.tipo === "spacer" ? (
                  <div className="calendar-day spacer" key={dia.key} />
                ) : (
                  <button
                    type="button"
                    key={dia.fecha}
                    className={`calendar-day ${!dia.registro ? "empty" : dia.registro.tipo_registro === "no_trabajado" ? "no-worked" : "worked"} ${
                      dia.esHoy ? "today" : ""
                    } ${dia.esDomingo ? "sunday" : ""} ${dia.esFeriado ? "holiday" : ""}`}
                    onClick={() => abrirDia(dia.fecha)}
                  >
                    <span>{dia.numero}</span>
                    {dia.registro && (
                      <strong>
                        {formatearNumero(dia.registro.avance_dia)} {planilla?.unidad}
                      </strong>
                    )}
                    {dia.tieneObservacion && <i className="calendar-note-dot" />}
                  </button>
                )
              )}
            </div>
          </section>

          <div className="summary-strip planilla-metrics">
            <div>
              <span>Total a ejecutar</span>
              <strong>
                {formatearNumero(planilla?.meta_esperada)} {planilla?.unidad}
              </strong>
            </div>
            <div>
              <span>Esperado diario</span>
              <strong>
                {formatearNumero(planilla?.avance_esperado_diario)} {planilla?.unidad}
              </strong>
            </div>
            <div className="today-required-card">
              <span>Hoy debes avanzar</span>
              <strong>
                {formatearNumero(rendimiento?.avanceIdealHoy)} {planilla?.unidad}
              </strong>
              <small>
                {formatearNumero(rendimiento?.diasHabilesRestantes)} día(s) hábil(es)
              </small>
            </div>
          </div>
        </>
      ) : (
        <section className="table-card day-slide-card">
          <div className="table-header">
            <div>
              <h3>{formatearFecha(fechaSeleccionada)}</h3>
              <p>{registroSeleccionado ? "Registro diario" : "Nuevo registro"}</p>
            </div>
            <button
              type="button"
              className="small-button subtle-button"
              onClick={volverAlCalendario}
            >
              Volver
            </button>
          </div>

          {cargandoDetalle && <p className="muted-text">Cargando detalle...</p>}

          {!mostrarFormulario && detalleDia && (
            <div className="day-readonly">
              <div className="summary-strip mini">
                <div>
                  <span>Tipo</span>
                  <strong>{detalleDia.registro.tipo_registro}</strong>
                </div>
                <div>
                  <span>Avance</span>
                  <strong>
                    {formatearNumero(detalleDia.registro.avance_dia)} {planilla?.unidad}
                  </strong>
                </div>
                {esTransporteBotadero && (
                  <div>
                    <span>M³ transportados</span>
                    <strong>
                      {formatearNumero(detalleDia.registro.m3_transportados)} m³
                    </strong>
                  </div>
                )}
              </div>

              {detalleDia.registro.tipo_registro === "normal" && (
                <>
                  <p>
                    Largo {formatearNumero(detalleDia.registro.largo_metros)} m · Ancho{" "}
                    {formatearNumero(detalleDia.registro.ancho_metros)} m
                  </p>

                  {detalleDia.maquinarias && detalleDia.maquinarias.length > 0 && (
                    <div className="summary-strip mini">
                      <div>
                        <span>Combustible</span>
                        <strong>
                          {formatearNumero(
                            detalleDia.maquinarias.reduce(
                              (total, m) => total + Number(m.combustible_litros || 0),
                              0
                            )
                          )}{" "}
                          L
                        </strong>
                      </div>
                      <div>
                        <span>Horas máquinas</span>
                        <strong>
                          {formatearNumero(
                            detalleDia.maquinarias.reduce(
                              (total, m) => total + Number(m.horas_trabajadas || 0),
                              0
                            )
                          )}{" "}
                          h
                        </strong>
                      </div>
                    </div>
                  )}

                  <div className="compact-list">
                    {detalleDia.maquinarias.map((maquinaria) => (
                      <Link
                        className="compact-list-link"
                        key={maquinaria.id_uso_maquinaria}
                        to={`/maquinarias/${maquinaria.id_maquinaria}/calendario?obra=${planilla?.id_obra}`}
                        state={estadoVolverDesdeMaquinaria}
                      >
                        <strong>
                          {maquinaria.nombre}
                          {maquinaria.patente ? ` · ${maquinaria.patente}` : ""}
                        </strong>
                        <span>
                          {maquinaria.rol_en_registro} ·{" "}
                          {formatearNumero(maquinaria.horas_trabajadas)} h
                          {maquinaria.combustible_litros !== null
                            ? ` · ${formatearNumero(maquinaria.combustible_litros)} L`
                            : ""}
                        </span>
                        {maquinaria.observacion && (
                          <span className="resource-observation">
                            {maquinaria.observacion}
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>

                  {detalleDia.trabajadores && detalleDia.trabajadores.length > 0 && (
                    <div className="compact-list">
                      {detalleDia.trabajadores.map((trabajador) => (
                        <Link
                          className="compact-list-link"
                          key={trabajador.id_uso_trabajador}
                          to={`/trabajadores/${trabajador.id_trabajador}/calendario?obra=${planilla?.id_obra}`}
                          state={{
                            backTo: `/planillas/${idPlanilla}`,
                            backLabel: "Volver al registro diario",
                            openDate: fechaSeleccionada || null,
                            backState: {
                              openDate: fechaSeleccionada || null,
                              backTo: volverA,
                              backLabel: etiquetaVolver,
                            },
                          }}
                        >
                          <strong>
                            {trabajador.nombre} {trabajador.apellido || ""}
                          </strong>
                          <span>
                            {trabajador.oficio} ·{" "}
                            {formatearNumero(trabajador.horas_trabajadas)} h
                          </span>
                          {trabajador.observacion && (
                            <span className="resource-observation">
                              {trabajador.observacion}
                            </span>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              )}

              {detalleDia.registro.observacion && (
                <div className="observation-box">
                  <span>Observación</span>
                  <p>{detalleDia.registro.observacion}</p>
                </div>
              )}

              <div className="button-row">
                {puedeAdministrar && obraActiva && (
                  <>
                    <button type="button" onClick={() => setModoEdicion(true)}>
                      Modificar
                    </button>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={eliminarRegistro}
                      disabled={guardando}
                    >
                      Eliminar
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="subtle-button"
                  onClick={volverAlCalendario}
                >
                  Aceptar
                </button>
              </div>
            </div>
          )}

          {mostrarFormulario && (
            <form className="inner-form compact-form" onSubmit={guardarRegistro}>
              <div className="tabs">
                <button
                  type="button"
                  className={form.tipo_registro === "normal" ? "tab active" : "tab"}
                  onClick={() => actualizarCampo("tipo_registro", "normal")}
                >
                  Registro normal
                </button>
                <button
                  type="button"
                  className={form.tipo_registro === "no_trabajado" ? "tab active" : "tab"}
                  onClick={() => actualizarCampo("tipo_registro", "no_trabajado")}
                >
                  No trabajado
                </button>
              </div>

              {form.tipo_registro === "normal" ? (
                <>
                  <CamposAvance
                    form={form}
                    config={configUnidad}
                    actualizarCampo={actualizarCampo}
                  />

                  <div className="calculated-box compact">
                    <span>{configUnidad.etiqueta}</span>
                    <strong>
                      {formatearNumero(avanceCalculado)} {configUnidad.unidadResultado}
                    </strong>
                  </div>

                  {esTransporteBotadero && (
                    <div className="form-grid compact-two">
                      <label>
                        Metros cúbicos transportados
                        <input
                          type="text"
                          inputMode="decimal"
                          pattern="[0-9]+([,.][0-9]+)?"
                          value={form.m3_transportados}
                          onChange={(e) =>
                            actualizarCampo(
                              "m3_transportados",
                              valorDecimalNoNegativo(e.target.value)
                            )
                          }
                          required
                        />
                      </label>
                    </div>
                  )}

                  <SeccionMaquinaria
                    titulo="Maquinaria principal"
                    lista="maquinarias_principales"
                    items={form.maquinarias_principales}
                    maquinarias={maquinarias}
                    actualizarLista={actualizarLista}
                    agregarItem={agregarItem}
                    quitarItem={quitarItem}
                  />

                  <SeccionMaquinaria
                    titulo="Maquinaria de apoyo"
                    lista="maquinarias_apoyo"
                    items={form.maquinarias_apoyo}
                    maquinarias={maquinarias}
                    actualizarLista={actualizarLista}
                    agregarItem={agregarItem}
                    quitarItem={quitarItem}
                  />

                  <SeccionTrabajadores
                    items={form.trabajadores}
                    trabajadores={trabajadores}
                    actualizarLista={actualizarLista}
                    agregarItem={agregarItem}
                    quitarItem={quitarItem}
                  />

                  {puedeRegistrar && obraActiva && (
                    <RecursosRapidos
                      puedeAdministrar={puedeAdministrar}
                      mostrarNuevaMaquinaria={mostrarNuevaMaquinaria}
                      setMostrarNuevaMaquinaria={setMostrarNuevaMaquinaria}
                      nuevaMaquinaria={nuevaMaquinaria}
                      setNuevaMaquinaria={setNuevaMaquinaria}
                      crearMaquinariaRapida={crearMaquinariaRapida}
                      mostrarNuevoTrabajador={mostrarNuevoTrabajador}
                      setMostrarNuevoTrabajador={setMostrarNuevoTrabajador}
                      nuevoTrabajador={nuevoTrabajador}
                      setNuevoTrabajador={setNuevoTrabajador}
                      oficios={oficios}
                      crearTrabajadorRapido={crearTrabajadorRapido}
                      guardando={guardando}
                    />
                  )}
                </>
              ) : (
                <p className="muted-text">
                  Este día quedará marcado como registrado, pero sin avance acumulado.
                </p>
              )}

              <label>
                Observación del registro
                <textarea
                  value={form.observacion}
                  onChange={(e) => actualizarCampo("observacion", e.target.value)}
                  required={form.tipo_registro === "no_trabajado"}
                />
              </label>

              <div className="button-row">
                <button disabled={guardando}>
                  {guardando ? "Guardando..." : "Guardar"}
                </button>
                {modoEdicion && (
                  <button
                    type="button"
                    className="subtle-button"
                    onClick={() => {
                      setModoEdicion(false);
                      if (detalleDia) llenarFormularioDesdeDetalle(detalleDia);
                    }}
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="button"
                  className="subtle-button"
                  onClick={volverAlCalendario}
                >
                  Volver
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="resources-stack">
        <ResumenRecursos
          titulo="Maquinaria"
          items={estadisticasMaquinarias}
          getItemTo={(maquinaria) =>
            `/maquinarias/${maquinaria.id_maquinaria}/calendario?obra=${planilla?.id_obra}`
          }
          getItemState={() => estadoVolverDesdeMaquinaria}
          renderItem={(maquinaria) => (
            <>
              <strong>
                {maquinaria.nombre}
                {maquinaria.patente ? ` · ${maquinaria.patente}` : ""}
              </strong>
              <span>
                {formatearNumero(maquinaria.horas_totales)} h ·{" "}
                {formatearNumero(maquinaria.combustible_litros)} L
              </span>
            </>
          )}
        />
        <ResumenRecursos
          titulo="Trabajadores"
          items={estadisticasTrabajadores}
          getItemTo={(trabajador) =>
            `/trabajadores/${trabajador.id_trabajador}/calendario?obra=${planilla?.id_obra}`
          }
          getItemState={() => ({
            backTo: `/planillas/${idPlanilla}`,
            backLabel: "Volver al registro diario",
            backState: {
              openDate: fechaSeleccionada || null,
              backTo: volverA,
              backLabel: etiquetaVolver,
            },
          })}
          renderItem={(trabajador) => (
            <>
              <strong>
                {trabajador.nombre} {trabajador.apellido || ""}
              </strong>
              <span>
                {trabajador.oficio} · {formatearNumero(trabajador.horas_totales)} h
              </span>
            </>
          )}
        />
      </section>

      {estadisticas && (
        <p className="muted-text">
          Total ejecutado: {formatearNumero(estadisticas.avanceTotal)} de{" "}
          {formatearNumero(estadisticas.metaEsperada)} {planilla?.unidad}.
        </p>
      )}

      {mostrarEditorRango && (
        <div
          className="modal-overlay"
          role="presentation"
          onMouseDown={cerrarEditorRango}
        >
          <form
            className="modal-card range-modal"
            onSubmit={(e) => {
              e.preventDefault();
              guardarRangoFechas(false);
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3>Editar rango de fecha</h3>
                <p>{planilla?.tarea}</p>
              </div>
              <button
                type="button"
                className="small-button subtle-button"
                onClick={cerrarEditorRango}
                disabled={guardando}
              >
                Cerrar
              </button>
            </div>

            <div className="form-grid compact-two">
              <label>
                Fecha de inicio
                <input
                  type="date"
                  value={rangoForm.fecha_inicio}
                  onChange={(e) => actualizarRango("fecha_inicio", e.target.value)}
                  required
                />
              </label>
              <label>
                Fecha de término
                <input
                  type="date"
                  value={rangoForm.fecha_fin}
                  onChange={(e) => actualizarRango("fecha_fin", e.target.value)}
                  required
                />
              </label>
            </div>

            <div className="range-preview">
              <span>Días hábiles considerados</span>
              <strong>
                {formatearNumero(
                  contarDiasHabiles(
                    crearFecha(rangoForm.fecha_inicio),
                    crearFecha(rangoForm.fecha_fin)
                  )
                )}
              </strong>
            </div>

            {confirmacionRango && confirmacionRango.length > 0 && (
              <div className="range-warning">
                <strong>Hay información registrada fuera del nuevo rango.</strong>
                <p>
                  Al guardar se eliminarán para siempre {confirmacionRango.length}{" "}
                  registro(s) diario(s). ¿Deseas continuar?
                </p>
                <div className="range-warning-list">
                  {confirmacionRango.slice(0, 5).map((registro) => (
                    <span key={registro.id_registro}>
                      {formatearFecha(registro.fecha)} ·{" "}
                      {formatearNumero(registro.avance_dia)} {planilla?.unidad}
                    </span>
                  ))}
                  {confirmacionRango.length > 5 && (
                    <span>+ {confirmacionRango.length - 5} registro(s) más</span>
                  )}
                </div>
              </div>
            )}

            <div className="button-row modal-actions">
              {confirmacionRango && confirmacionRango.length > 0 ? (
                <>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => guardarRangoFechas(true)}
                    disabled={guardando}
                  >
                    {guardando ? "Guardando..." : "Continuar"}
                  </button>
                  <button
                    type="button"
                    className="subtle-button"
                    onClick={() => setConfirmacionRango(null)}
                    disabled={guardando}
                  >
                    No
                  </button>
                </>
              ) : (
                <button disabled={guardando}>
                  {guardando ? "Guardando..." : "Guardar rango"}
                </button>
              )}
              <button
                type="button"
                className="subtle-button"
                onClick={cerrarEditorRango}
                disabled={guardando}
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function CamposAvance({ form, config, actualizarCampo }) {
  const unidadMedida = config.unidadMedida || "m";
  const campos = {
    largo_metros: {
      label:
        config.tipo === "lineal"
          ? `Avance (${config.unidadResultado})`
          : `Largo (${unidadMedida})`,
    },
    ancho_metros: { label: `Ancho (${unidadMedida})` },
    profundidad_metros: { label: `Profundidad (${unidadMedida})` },
    cantidad: { label: `Cantidad (${config.unidadResultado})` },
  };

  return (
    <div className="form-grid compact-two">
      {config.campos.map((campo) => (
        <label key={campo}>
          {campos[campo].label}
          <input
            type="text"
            inputMode="decimal"
            pattern="[0-9]+([,.][0-9]+)?"
            value={form[campo]}
            onChange={(e) =>
              actualizarCampo(campo, valorDecimalNoNegativo(e.target.value))
            }
            required
          />
        </label>
      ))}
    </div>
  );
}

function SeccionMaquinaria({
  titulo,
  lista,
  items,
  maquinarias,
  actualizarLista,
  agregarItem,
  quitarItem,
  requerida = false,
}) {
  return (
    <div className="subsection compact-section">
      <div className="subsection-header">
        <h4>{titulo}</h4>
        <button type="button" className="small-button" onClick={() => agregarItem(lista)}>
          + Agregar
        </button>
      </div>

      {items.length === 0 && <p className="muted-text">Sin registros.</p>}

      {items.map((item, index) => (
        <div className="resource-entry" key={index}>
          <div className="form-grid machine-row">
            <SearchSelect
              label="Maquinaria"
              value={item.id_maquinaria}
              onChange={(value) => actualizarLista(lista, index, "id_maquinaria", value)}
              options={maquinarias}
              getOptionValue={(m) => m.id_maquinaria}
              getOptionLabel={(m) => `${m.nombre}${m.patente ? ` - ${m.patente}` : ""}`}
              placeholder="Buscar maquinaria"
              required={requerida}
            />
            <label>
              Horas
              <input
                type="text"
                inputMode="decimal"
                value={item.horas_trabajadas}
                onChange={(e) =>
                  actualizarLista(lista, index, "horas_trabajadas", e.target.value)
                }
                required={requerida}
              />
            </label>
            <label>
              Combustible (L)
              <input
                type="text"
                inputMode="decimal"
                value={item.combustible_litros}
                onChange={(e) =>
                  actualizarLista(lista, index, "combustible_litros", e.target.value)
                }
                placeholder="Opcional"
              />
            </label>
            <button
              type="button"
              className="small-button subtle-button"
              onClick={() =>
                actualizarLista(
                  lista,
                  index,
                  "mostrar_observacion",
                  !item.mostrar_observacion
                )
              }
            >
              {item.mostrar_observacion ? "Ocultar observación" : "Añadir observación"}
            </button>
            {(items.length > 1 || !requerida) && (
              <button
                type="button"
                className="small-button danger-button"
                onClick={() => quitarItem(lista, index)}
              >
                Quitar
              </button>
            )}
          </div>
          {item.mostrar_observacion && (
            <label className="resource-observation-field">
              Observación de maquinaria
              <textarea
                value={item.observacion || ""}
                onChange={(e) =>
                  actualizarLista(lista, index, "observacion", e.target.value)
                }
              />
            </label>
          )}
        </div>
      ))}
    </div>
  );
}

function SeccionTrabajadores({
  items,
  trabajadores,
  actualizarLista,
  agregarItem,
  quitarItem,
}) {
  return (
    <div className="subsection compact-section">
      <div className="subsection-header">
        <h4>Trabajadores</h4>
        <button
          type="button"
          className="small-button"
          onClick={() => agregarItem("trabajadores")}
        >
          + Agregar
        </button>
      </div>

      {items.length === 0 && <p className="muted-text">Sin trabajadores.</p>}

      {items.map((item, index) => (
        <div className="resource-entry" key={index}>
          <div className="form-grid worker-row">
            <SearchSelect
              label="Trabajador"
              value={item.id_trabajador}
              onChange={(value) =>
                actualizarLista("trabajadores", index, "id_trabajador", value)
              }
              options={trabajadores}
              getOptionValue={(t) => t.id_trabajador}
              getOptionLabel={(t) =>
                `${t.nombre} ${t.apellido || ""} - ${t.oficio}${t.rut ? ` - ${t.rut}` : ""}`
              }
              placeholder="Buscar trabajador"
            />
            <label>
              Horas
              <input
                type="text"
                inputMode="decimal"
                value={item.horas_trabajadas}
                onChange={(e) =>
                  actualizarLista(
                    "trabajadores",
                    index,
                    "horas_trabajadas",
                    e.target.value
                  )
                }
              />
            </label>
            <button
              type="button"
              className="small-button subtle-button"
              onClick={() =>
                actualizarLista(
                  "trabajadores",
                  index,
                  "mostrar_observacion",
                  !item.mostrar_observacion
                )
              }
            >
              {item.mostrar_observacion ? "Ocultar observación" : "Añadir observación"}
            </button>
            <button
              type="button"
              className="small-button danger-button"
              onClick={() => quitarItem("trabajadores", index)}
            >
              Quitar
            </button>
          </div>
          {item.mostrar_observacion && (
            <label className="resource-observation-field">
              Observación de trabajador
              <textarea
                value={item.observacion || ""}
                onChange={(e) =>
                  actualizarLista("trabajadores", index, "observacion", e.target.value)
                }
              />
            </label>
          )}
        </div>
      ))}
    </div>
  );
}

function RecursosRapidos(props) {
  return (
    <details className="quick-create-box compact-details">
      <summary>Crear recurso rápido</summary>

      <div className="button-row">
        <button
          type="button"
          className="small-button"
          onClick={() => props.setMostrarNuevaMaquinaria((prev) => !prev)}
        >
          + Maquinaria
        </button>
        <button
          type="button"
          className="small-button"
          onClick={() => props.setMostrarNuevoTrabajador((prev) => !prev)}
        >
          + Trabajador
        </button>
      </div>

      {props.mostrarNuevaMaquinaria && (
        <div className="form-grid compact-two">
          <label>
            Nombre maquinaria
            <input
              value={props.nuevaMaquinaria.nombre}
              onChange={(e) =>
                props.setNuevaMaquinaria((prev) => ({ ...prev, nombre: e.target.value }))
              }
            />
          </label>
          <label>
            Patente opcional
            <input
              value={props.nuevaMaquinaria.patente}
              onChange={(e) =>
                props.setNuevaMaquinaria((prev) => ({
                  ...prev,
                  patente: formatearPatente(e.target.value),
                }))
              }
              maxLength={8}
              placeholder="AB-CD-12"
            />
          </label>
          <button
            type="button"
            disabled={props.guardando}
            onClick={props.crearMaquinariaRapida}
          >
            {props.puedeAdministrar ? "Guardar maquinaria" : "Enviar solicitud"}
          </button>
        </div>
      )}

      {props.mostrarNuevoTrabajador && (
        <div className="form-grid compact-two">
          <label>
            Nombre
            <input
              value={props.nuevoTrabajador.nombre}
              onChange={(e) =>
                props.setNuevoTrabajador((prev) => ({ ...prev, nombre: e.target.value }))
              }
            />
          </label>
          <label>
            Oficio
            <select
              value={props.nuevoTrabajador.id_oficio}
              onChange={(e) =>
                props.setNuevoTrabajador((prev) => ({
                  ...prev,
                  id_oficio: e.target.value,
                }))
              }
            >
              <option value="">Seleccionar</option>
              {props.oficios.map((oficio) => (
                <option key={oficio.id_oficio} value={oficio.id_oficio}>
                  {oficio.nombre}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={props.guardando}
            onClick={props.crearTrabajadorRapido}
          >
            {props.puedeAdministrar ? "Guardar trabajador" : "Enviar solicitud"}
          </button>
        </div>
      )}
    </details>
  );
}

function ResumenRecursos({ titulo, items, renderItem, getItemTo, getItemState }) {
  return (
    <div className="table-card resource-summary">
      <div className="table-header">
        <h3>{titulo}</h3>
        <p>{items.length}</p>
      </div>
      <div className="compact-list">
        {items.map((item) => {
          const key = item.id_maquinaria || item.id_trabajador;
          const to = typeof getItemTo === "function" ? getItemTo(item) : null;
          const state = typeof getItemState === "function" ? getItemState(item) : null;

          return to ? (
            <Link className="compact-list-link" key={key} to={to} state={state}>
              {renderItem(item)}
            </Link>
          ) : (
            <div key={key}>{renderItem(item)}</div>
          );
        })}
        {items.length === 0 && <p className="muted-text">Sin datos registrados.</p>}
      </div>
    </div>
  );
}
