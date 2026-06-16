const express = require("express");
const XLSX = require("xlsx");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { getObraConAcceso } = require("../services/obras.service");

const router = express.Router();

async function getPlanillaConContexto(idPlanilla) {
  const result = await pool.query(
    `
    SELECT
      p.id_planilla,
      p.id_calle,
      c.id_obra,
      o.id_organizacion,
      o.nombre AS obra,
      c.nombre AS calle,
      t.nombre AS tarea,
      u.nombre AS unidad,
      p.mes,
      p.anio,
      p.meta_esperada,
      p.tipo_meta,
      p.dias_laborales_considerados,
      ROUND((p.meta_esperada / p.dias_laborales_considerados), 2) AS avance_esperado_diario
    FROM planillas p
    INNER JOIN calles c
      ON c.id_calle = p.id_calle
    INNER JOIN obras o
      ON o.id_obra = c.id_obra
    INNER JOIN tareas t
      ON t.id_tarea = p.id_tarea
    INNER JOIN unidades_medida u
      ON u.id_unidad = p.id_unidad
    WHERE p.id_planilla = $1
      AND p.eliminado = FALSE
      AND c.eliminado = FALSE
    LIMIT 1
    `,
    [idPlanilla]
  );

  return result.rows[0] || null;
}

function getDiasDelMes(mes, anio) {
  return new Date(Number(anio), Number(mes), 0).getDate();
}

function getSemanaInternaDelMes(fecha) {
  const date = new Date(`${fecha}T00:00:00`);
  const dia = date.getDate();

  if (dia >= 1 && dia <= 7) return 1;
  if (dia >= 8 && dia <= 14) return 2;
  if (dia >= 15 && dia <= 21) return 3;
  if (dia >= 22 && dia <= 28) return 4;
  return 5;
}

function calcularEsperadoHastaDia(planilla, diaMes) {
  const esperadoDiario = Number(planilla.avance_esperado_diario);
  const diasDelMes = getDiasDelMes(planilla.mes, planilla.anio);
  const diaSeguro = Math.min(Math.max(Number(diaMes), 1), diasDelMes);

  return Number((esperadoDiario * diaSeguro).toFixed(2));
}

function calcularPorcentaje(real, esperado) {
  const realNum = Number(real);
  const esperadoNum = Number(esperado);

  if (!esperadoNum || esperadoNum <= 0) return 0;

  return Number(((realNum / esperadoNum) * 100).toFixed(2));
}

function limitarPorcentaje(valor) {
  const numero = Number(valor || 0);

  if (!Number.isFinite(numero)) return 0;
  if (numero < 0) return 0;
  if (numero > 100) return 100;

  return Number(numero.toFixed(2));
}

function toNumber(value, decimals = 2) {
  return Number(Number(value || 0).toFixed(decimals));
}

function safeSheetName(name) {
  return String(name || "Hoja")
    .replace(/[\[\]*?:/\\]/g, " ")
    .slice(0, 31);
}

function safeFileName(name) {
  return String(name || "obra")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function buildBar(value, max = 100, size = 24) {
  const total = Number(max || 0);
  const current = Number(value || 0);
  const ratio = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
  const filled = Math.round(ratio * size);

  return `${"#".repeat(filled)}${"-".repeat(size - filled)} ${toNumber(ratio * 100)}%`;
}

function addSheet(workbook, name, rows) {
  const worksheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Sin_datos: "" }], {
    skipHeader: false,
  });
  const headers = rows.length ? Object.keys(rows[0]) : ["Sin_datos"];

  worksheet["!cols"] = headers.map((header) => ({
    wch: Math.max(
      String(header).length + 2,
      ...rows.map((row) => Math.min(String(row[header] ?? "").length + 2, 42))
    ),
  }));

  XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName(name));
}

function sendWorkbook(res, workbook, filename) {
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  return res.send(buffer);
}

function normalizarFecha(fecha) {
  if (!fecha) return null;

  if (typeof fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    const [anio, mes, dia] = fecha.split("-").map(Number);

    return new Date(anio, mes - 1, dia);
  }

  const date = new Date(fecha);

  if (Number.isNaN(date.getTime())) return null;

  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function diferenciaDias(fechaInicio, fechaFin) {
  const msDia = 24 * 60 * 60 * 1000;

  return Math.floor((fechaFin.getTime() - fechaInicio.getTime()) / msDia) + 1;
}

function calcularEsperadoAcumulado(planilla, fechaCorte = new Date()) {
  const metaEsperada = Number(planilla.meta_esperada);
  const diasLaborales = Number(planilla.dias_laborales_considerados);

  if (!metaEsperada || !diasLaborales || diasLaborales <= 0) return 0;

  const inicio =
    normalizarFecha(planilla.fecha_inicio) ||
    new Date(Number(planilla.anio), Number(planilla.mes) - 1, 1);
  const fin =
    normalizarFecha(planilla.fecha_fin) ||
    new Date(Number(planilla.anio), Number(planilla.mes), 0);
  const corte = normalizarFecha(fechaCorte);

  if (!corte || corte < inicio) return 0;

  if (corte >= fin) return Number(metaEsperada.toFixed(2));

  const diasPeriodo = diferenciaDias(inicio, fin);
  const diasCalendarioTranscurridos = diferenciaDias(inicio, corte);
  const diasEsperadosAcumulados = Math.min(
    Math.ceil((diasCalendarioTranscurridos / diasPeriodo) * diasLaborales),
    diasLaborales
  );
  const esperadoDiario = metaEsperada / diasLaborales;

  return Number((esperadoDiario * diasEsperadosAcumulados).toFixed(2));
}

function calcularDiasEsperadosAcumulados(planilla, fechaCorte = new Date()) {
  const diasLaborales = Number(planilla.dias_laborales_considerados);

  if (!diasLaborales || diasLaborales <= 0) return 0;

  const inicio =
    normalizarFecha(planilla.fecha_inicio) ||
    new Date(Number(planilla.anio), Number(planilla.mes) - 1, 1);
  const fin =
    normalizarFecha(planilla.fecha_fin) ||
    new Date(Number(planilla.anio), Number(planilla.mes), 0);
  const corte = normalizarFecha(fechaCorte);

  if (!corte || corte < inicio) return 0;

  if (corte >= fin) return Number(diasLaborales);

  const diasPeriodo = diferenciaDias(inicio, fin);
  const diasCalendarioTranscurridos = diferenciaDias(inicio, corte);

  return Math.min(
    Math.ceil((diasCalendarioTranscurridos / diasPeriodo) * diasLaborales),
    diasLaborales
  );
}

/**
 * Resumen completo de una obra.
 */
router.get("/obras/:id_obra/resumen", authMiddleware, async (req, res) => {
  try {
    const { id_obra } = req.params;
    const fechaCorte = normalizarFecha(req.query.fecha_corte || new Date());

    if (!fechaCorte) {
      return res.status(400).json({
        ok: false,
        message: "fecha_corte debe ser una fecha válida.",
      });
    }

    const obra = await getObraConAcceso({
      idObra: id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Obra no encontrada o sin acceso.",
      });
    }

    const planillasResult = await pool.query(
      `
      SELECT
        p.id_planilla,
        c.id_calle,
        c.nombre AS calle,
        t.nombre AS tarea,
        u.nombre AS unidad,
        p.mes,
        p.anio,
        p.fecha_inicio,
        p.fecha_fin,
        p.descripcion,
        p.meta_esperada,
        p.tipo_meta,
        p.dias_laborales_considerados,
        ROUND((p.meta_esperada / p.dias_laborales_considerados), 2) AS avance_esperado_diario,
        COALESCE(SUM(r.avance_dia), 0) AS avance_real_total,
        COUNT(r.id_registro) AS total_registros,
        COUNT(r.id_registro) FILTER (WHERE r.tipo_registro = 'normal') AS dias_trabajados,
        COUNT(r.id_registro) FILTER (WHERE r.tipo_registro = 'no_trabajado') AS dias_no_trabajados,
        MIN(r.fecha) AS primer_registro,
        MAX(r.fecha) AS ultimo_registro
      FROM planillas p
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida u
        ON u.id_unidad = p.id_unidad
      LEFT JOIN registros_diarios r
        ON r.id_planilla = p.id_planilla
       AND r.eliminado = FALSE
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
      GROUP BY
        p.id_planilla,
        c.id_calle,
        c.nombre,
        t.nombre,
        u.nombre,
        p.mes,
        p.anio,
        p.fecha_inicio,
        p.fecha_fin,
        p.descripcion,
        p.meta_esperada,
        p.tipo_meta,
        p.dias_laborales_considerados
      ORDER BY c.nombre ASC, p.fecha_inicio ASC, t.nombre ASC
      `,
      [id_obra]
    );

    const maquinariaResult = await pool.query(
      `
      SELECT
        m.id_maquinaria,
        m.nombre,
        m.patente,
        SUM(um.horas_trabajadas) AS horas_totales,
        COALESCE(SUM(um.combustible_litros), 0) AS combustible_litros,
        COUNT(DISTINCT r.id_registro) AS registros_usada,
        STRING_AGG(DISTINCT t.nombre, ', ' ORDER BY t.nombre) AS tareas
      FROM uso_maquinaria um
      INNER JOIN registros_diarios r
        ON r.id_registro = um.id_registro
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN maquinarias m
        ON m.id_maquinaria = um.id_maquinaria
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
        AND r.eliminado = FALSE
      GROUP BY m.id_maquinaria, m.nombre, m.patente
      ORDER BY horas_totales DESC, m.nombre ASC
      `,
      [id_obra]
    );

    const diasNoTrabajadosResult = await pool.query(
      `
      SELECT
        r.id_registro,
        r.fecha,
        r.observacion,
        p.id_planilla,
        p.descripcion,
        c.nombre AS calle,
        t.nombre AS tarea
      FROM registros_diarios r
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
        AND r.eliminado = FALSE
        AND r.tipo_registro = 'no_trabajado'
      ORDER BY r.fecha DESC, c.nombre ASC, t.nombre ASC
      `,
      [id_obra]
    );

    const observacionesRegistrosResult = await pool.query(
      `
      SELECT
        c.id_calle,
        c.nombre AS calle,
        p.id_planilla,
        p.descripcion,
        t.nombre AS tarea,
        COUNT(r.id_registro)::int AS total_observaciones,
        MIN(r.fecha) AS primera_observacion,
        MAX(r.fecha) AS ultima_observacion
      FROM registros_diarios r
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
        AND r.eliminado = FALSE
        AND r.observacion IS NOT NULL
        AND TRIM(r.observacion) <> ''
      GROUP BY c.id_calle, c.nombre, p.id_planilla, p.descripcion, t.nombre
      ORDER BY c.nombre ASC, ultima_observacion DESC, t.nombre ASC
      `,
      [id_obra]
    );

    const trabajadoresResult = await pool.query(
      `
      SELECT
        tr.id_trabajador,
        tr.nombre,
        tr.apellido,
        o.nombre AS oficio,
        SUM(ut.horas_trabajadas) AS horas_totales,
        COUNT(DISTINCT r.id_registro) AS registros_trabajados,
        STRING_AGG(DISTINCT t.nombre, ', ' ORDER BY t.nombre) AS tareas
      FROM uso_trabajador ut
      INNER JOIN registros_diarios r
        ON r.id_registro = ut.id_registro
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN trabajadores_obra tr
        ON tr.id_trabajador = ut.id_trabajador
      INNER JOIN oficios o
        ON o.id_oficio = tr.id_oficio
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
        AND r.eliminado = FALSE
      GROUP BY tr.id_trabajador, tr.nombre, tr.apellido, o.nombre
      ORDER BY horas_totales DESC, tr.nombre ASC, tr.apellido ASC
      `,
      [id_obra]
    );

    const planillas = planillasResult.rows.map((planilla) => {
      const avanceReal = Number(planilla.avance_real_total);
      const metaEsperada = Number(planilla.meta_esperada);
      const avanceEsperadoHoy = calcularEsperadoAcumulado(planilla, fechaCorte);
      const diasEsperadosAcumulados = calcularDiasEsperadosAcumulados(
        planilla,
        fechaCorte
      );
      const diferenciaEsperada = Number((avanceReal - avanceEsperadoHoy).toFixed(2));
      const diferenciaMeta = Number((avanceReal - metaEsperada).toFixed(2));

      return {
        ...planilla,
        meta_esperada: metaEsperada,
        dias_laborales_considerados: Number(planilla.dias_laborales_considerados),
        avance_esperado_diario: Number(planilla.avance_esperado_diario),
        avance_real_total: avanceReal,
        avance_esperado_hoy: avanceEsperadoHoy,
        dias_esperados_acumulados: diasEsperadosAcumulados,
        diferencia_esperada: diferenciaEsperada,
        diferencia_meta: diferenciaMeta,
        porcentaje_esperado: calcularPorcentaje(avanceReal, avanceEsperadoHoy),
        porcentaje_meta: calcularPorcentaje(avanceReal, metaEsperada),
        total_registros: Number(planilla.total_registros),
        dias_trabajados: Number(planilla.dias_trabajados),
        dias_no_trabajados: Number(planilla.dias_no_trabajados),
      };
    });

    const resumen = planillas.reduce(
      (acc, planilla) => {
        acc.total_planillas += 1;
        acc.meta_total += planilla.meta_esperada;
        acc.avance_real_total += planilla.avance_real_total;
        acc.avance_esperado_hoy += planilla.avance_esperado_hoy;
        acc.total_registros += planilla.total_registros;
        acc.dias_trabajados += planilla.dias_trabajados;
        acc.dias_no_trabajados += planilla.dias_no_trabajados;

        if (planilla.meta_esperada > 0) {
          acc.planillas_con_meta += 1;
          acc.porcentaje_real_obra += calcularPorcentaje(
            planilla.avance_real_total,
            planilla.meta_esperada
          );
          acc.porcentaje_esperado_obra += calcularPorcentaje(
            planilla.avance_esperado_hoy,
            planilla.meta_esperada
          );
        }

        return acc;
      },
      {
        total_planillas: 0,
        meta_total: 0,
        avance_real_total: 0,
        avance_esperado_hoy: 0,
        total_registros: 0,
        dias_trabajados: 0,
        dias_no_trabajados: 0,
        planillas_con_meta: 0,
        porcentaje_real_obra: 0,
        porcentaje_esperado_obra: 0,
      }
    );

    resumen.meta_total = Number(resumen.meta_total.toFixed(2));
    resumen.avance_real_total = Number(resumen.avance_real_total.toFixed(2));
    resumen.avance_esperado_hoy = Number(resumen.avance_esperado_hoy.toFixed(2));
    resumen.diferencia_esperada = Number(
      (resumen.avance_real_total - resumen.avance_esperado_hoy).toFixed(2)
    );
    resumen.porcentaje_esperado = calcularPorcentaje(
      resumen.avance_real_total,
      resumen.avance_esperado_hoy
    );
    resumen.porcentaje_meta = calcularPorcentaje(
      resumen.avance_real_total,
      resumen.meta_total
    );
    resumen.porcentaje_real_obra =
      resumen.planillas_con_meta > 0
        ? Number((resumen.porcentaje_real_obra / resumen.planillas_con_meta).toFixed(2))
        : 0;
    resumen.porcentaje_esperado_obra =
      resumen.planillas_con_meta > 0
        ? Number(
            (resumen.porcentaje_esperado_obra / resumen.planillas_con_meta).toFixed(2)
          )
        : 0;
    resumen.diferencia_porcentaje_obra = Number(
      (resumen.porcentaje_real_obra - resumen.porcentaje_esperado_obra).toFixed(2)
    );
    resumen.total_horas_maquinaria = Number(
      maquinariaResult.rows
        .reduce((total, item) => total + Number(item.horas_totales), 0)
        .toFixed(2)
    );
    resumen.total_combustible_maquinaria = Number(
      maquinariaResult.rows
        .reduce((total, item) => total + Number(item.combustible_litros), 0)
        .toFixed(2)
    );
    resumen.total_horas_trabajadores = Number(
      trabajadoresResult.rows
        .reduce((total, item) => total + Number(item.horas_totales), 0)
        .toFixed(2)
    );
    resumen.total_observaciones_registros = observacionesRegistrosResult.rows.reduce(
      (total, item) => total + Number(item.total_observaciones || 0),
      0
    );
    resumen.fecha_corte = fechaCorte.toISOString().slice(0, 10);

    const observacionesPorCalle = new Map();

    for (const item of observacionesRegistrosResult.rows) {
      const key = String(item.id_calle);
      const calle = observacionesPorCalle.get(key) || {
        id_calle: item.id_calle,
        calle: item.calle,
        total_observaciones: 0,
        planillas: [],
      };

      calle.total_observaciones += Number(item.total_observaciones || 0);
      calle.planillas.push({
        id_planilla: item.id_planilla,
        tarea: item.tarea,
        descripcion: item.descripcion,
        total_observaciones: Number(item.total_observaciones || 0),
        primera_observacion: item.primera_observacion,
        ultima_observacion: item.ultima_observacion,
      });
      observacionesPorCalle.set(key, calle);
    }

    return res.json({
      ok: true,
      obra,
      resumen,
      planillas,
      dias_no_trabajados: diasNoTrabajadosResult.rows,
      observaciones_registros: Array.from(observacionesPorCalle.values()),
      maquinaria: maquinariaResult.rows.map((item) => ({
        ...item,
        horas_totales: Number(item.horas_totales),
        combustible_litros: Number(item.combustible_litros),
        registros_usada: Number(item.registros_usada),
      })),
      trabajadores: trabajadoresResult.rows.map((item) => ({
        ...item,
        horas_totales: Number(item.horas_totales),
        registros_trabajados: Number(item.registros_trabajados),
      })),
    });
  } catch (error) {
    console.error("Error generando resumen de obra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno generando resumen de obra.",
    });
  }
});

router.get("/obras/:id_obra/resumen/export", authMiddleware, async (req, res) => {
  try {
    const { id_obra } = req.params;
    const fechaCorte = normalizarFecha(req.query.fecha_corte || new Date());

    if (!fechaCorte) {
      return res.status(400).json({
        ok: false,
        message: "fecha_corte debe ser una fecha válida.",
      });
    }

    const obra = await getObraConAcceso({
      idObra: id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Obra no encontrada o sin acceso.",
      });
    }

    const planillasResult = await pool.query(
      `
      SELECT
        p.id_planilla,
        c.nombre AS calle,
        t.nombre AS tarea,
        u.nombre AS unidad,
        p.fecha_inicio,
        p.fecha_fin,
        p.descripcion,
        p.meta_esperada,
        p.dias_laborales_considerados,
        ROUND((p.meta_esperada / p.dias_laborales_considerados), 2) AS avance_esperado_diario,
        COALESCE(SUM(r.avance_dia), 0) AS avance_real_total,
        COUNT(r.id_registro) AS total_registros,
        COUNT(r.id_registro) FILTER (WHERE r.tipo_registro = 'normal') AS dias_trabajados,
        COUNT(r.id_registro) FILTER (WHERE r.tipo_registro = 'no_trabajado') AS dias_no_trabajados
      FROM planillas p
      INNER JOIN calles c ON c.id_calle = p.id_calle
      INNER JOIN tareas t ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida u ON u.id_unidad = p.id_unidad
      LEFT JOIN registros_diarios r ON r.id_planilla = p.id_planilla AND r.eliminado = FALSE
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
      GROUP BY
        p.id_planilla,
        c.nombre,
        t.nombre,
        u.nombre,
        p.fecha_inicio,
        p.fecha_fin,
        p.descripcion,
        p.meta_esperada,
        p.dias_laborales_considerados
      ORDER BY c.nombre ASC, p.fecha_inicio ASC, t.nombre ASC
      `,
      [id_obra]
    );

    const maquinariaResult = await pool.query(
      `
      SELECT
        m.nombre,
        m.patente,
        SUM(um.horas_trabajadas) AS horas_totales,
        COALESCE(SUM(um.combustible_litros), 0) AS combustible_litros,
        COUNT(DISTINCT r.id_registro) AS registros_usada,
        STRING_AGG(DISTINCT t.nombre, ', ' ORDER BY t.nombre) AS tareas
      FROM uso_maquinaria um
      INNER JOIN registros_diarios r ON r.id_registro = um.id_registro
      INNER JOIN planillas p ON p.id_planilla = r.id_planilla
      INNER JOIN calles c ON c.id_calle = p.id_calle
      INNER JOIN tareas t ON t.id_tarea = p.id_tarea
      INNER JOIN maquinarias m ON m.id_maquinaria = um.id_maquinaria
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
        AND r.eliminado = FALSE
      GROUP BY m.id_maquinaria, m.nombre, m.patente
      ORDER BY horas_totales DESC, m.nombre ASC
      `,
      [id_obra]
    );

    const trabajadoresResult = await pool.query(
      `
      SELECT
        tr.nombre,
        tr.apellido,
        o.nombre AS oficio,
        SUM(ut.horas_trabajadas) AS horas_totales,
        COUNT(DISTINCT r.id_registro) AS registros_trabajados,
        STRING_AGG(DISTINCT t.nombre, ', ' ORDER BY t.nombre) AS tareas
      FROM uso_trabajador ut
      INNER JOIN registros_diarios r ON r.id_registro = ut.id_registro
      INNER JOIN planillas p ON p.id_planilla = r.id_planilla
      INNER JOIN calles c ON c.id_calle = p.id_calle
      INNER JOIN tareas t ON t.id_tarea = p.id_tarea
      INNER JOIN trabajadores_obra tr ON tr.id_trabajador = ut.id_trabajador
      INNER JOIN oficios o ON o.id_oficio = tr.id_oficio
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
        AND r.eliminado = FALSE
      GROUP BY tr.id_trabajador, tr.nombre, tr.apellido, o.nombre
      ORDER BY horas_totales DESC, tr.nombre ASC, tr.apellido ASC
      `,
      [id_obra]
    );

    const diasNoTrabajadosResult = await pool.query(
      `
      SELECT
        r.fecha,
        c.nombre AS calle,
        t.nombre AS tarea,
        p.descripcion,
        r.observacion
      FROM registros_diarios r
      INNER JOIN planillas p ON p.id_planilla = r.id_planilla
      INNER JOIN calles c ON c.id_calle = p.id_calle
      INNER JOIN tareas t ON t.id_tarea = p.id_tarea
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
        AND r.eliminado = FALSE
        AND r.tipo_registro = 'no_trabajado'
      ORDER BY r.fecha DESC, c.nombre ASC, t.nombre ASC
      `,
      [id_obra]
    );

    const planillas = planillasResult.rows.map((planilla) => {
      const avanceReal = Number(planilla.avance_real_total);
      const metaEsperada = Number(planilla.meta_esperada);
      const avanceEsperadoHoy = calcularEsperadoAcumulado(planilla, fechaCorte);
      const diferenciaEsperada = toNumber(avanceReal - avanceEsperadoHoy);

      return {
        Calle: planilla.calle,
        Tarea: planilla.tarea,
        Descripcion: planilla.descripcion || "",
        Unidad: planilla.unidad,
        Inicio: planilla.fecha_inicio,
        Fin: planilla.fecha_fin,
        Meta: toNumber(metaEsperada),
        Registrado: toNumber(avanceReal),
        Esperado_a_la_fecha: avanceEsperadoHoy,
        Diferencia: diferenciaEsperada,
        Avance_meta_pct: calcularPorcentaje(avanceReal, metaEsperada),
        Dias_trabajados: Number(planilla.dias_trabajados),
        Dias_no_trabajados: Number(planilla.dias_no_trabajados),
        Registros: Number(planilla.total_registros),
      };
    });

    const resumen = planillas.reduce(
      (acc, planilla) => {
        acc.total_planillas += 1;
        acc.meta_total += planilla.Meta;
        acc.registrado_total += planilla.Registrado;
        acc.esperado_total += planilla.Esperado_a_la_fecha;
        acc.dias_trabajados += planilla.Dias_trabajados;
        acc.dias_no_trabajados += planilla.Dias_no_trabajados;
        if (planilla.Meta > 0) {
          acc.planillas_con_meta += 1;
          acc.avance_promedio += planilla.Avance_meta_pct;
        }
        return acc;
      },
      {
        total_planillas: 0,
        planillas_con_meta: 0,
        meta_total: 0,
        registrado_total: 0,
        esperado_total: 0,
        avance_promedio: 0,
        dias_trabajados: 0,
        dias_no_trabajados: 0,
      }
    );

    const avancePromedio =
      resumen.planillas_con_meta > 0
        ? toNumber(resumen.avance_promedio / resumen.planillas_con_meta)
        : 0;
    const esperadoPromedio =
      resumen.meta_total > 0
        ? calcularPorcentaje(resumen.esperado_total, resumen.meta_total)
        : 0;

    const workbook = XLSX.utils.book_new();

    addSheet(workbook, "Resumen", [
      { Indicador: "Obra", Valor: obra.nombre },
      { Indicador: "Estado", Valor: obra.estado },
      { Indicador: "Fecha corte", Valor: fechaCorte.toISOString().slice(0, 10) },
      { Indicador: "Total planillas", Valor: resumen.total_planillas },
      { Indicador: "Meta total", Valor: toNumber(resumen.meta_total) },
      { Indicador: "Registrado total", Valor: toNumber(resumen.registrado_total) },
      { Indicador: "Esperado total", Valor: toNumber(resumen.esperado_total) },
      { Indicador: "Avance promedio %", Valor: avancePromedio },
      { Indicador: "Esperado promedio %", Valor: esperadoPromedio },
      { Indicador: "Diferencia %", Valor: toNumber(avancePromedio - esperadoPromedio) },
      {
        Indicador: "Horas maquinaria",
        Valor: toNumber(
          maquinariaResult.rows.reduce(
            (total, item) => total + Number(item.horas_totales || 0),
            0
          )
        ),
      },
      {
        Indicador: "Horas trabajadores",
        Valor: toNumber(
          trabajadoresResult.rows.reduce(
            (total, item) => total + Number(item.horas_totales || 0),
            0
          )
        ),
      },
    ]);
    addSheet(workbook, "Avance planillas", planillas);
    addSheet(
      workbook,
      "Maquinaria",
      maquinariaResult.rows.map((item) => ({
        Maquinaria: item.nombre,
        Patente: item.patente || "",
        Horas: toNumber(item.horas_totales),
        Combustible_litros: toNumber(item.combustible_litros),
        Registros: Number(item.registros_usada || 0),
        Tareas: item.tareas || "",
      }))
    );
    addSheet(
      workbook,
      "Trabajadores",
      trabajadoresResult.rows.map((item) => ({
        Trabajador: `${item.nombre} ${item.apellido || ""}`.trim(),
        Oficio: item.oficio || "",
        Horas: toNumber(item.horas_totales),
        Registros: Number(item.registros_trabajados || 0),
        Tareas: item.tareas || "",
      }))
    );
    addSheet(
      workbook,
      "Dias no trabajados",
      diasNoTrabajadosResult.rows.map((item) => ({
        Fecha: item.fecha,
        Calle: item.calle,
        Tarea: item.tarea,
        Descripcion: item.descripcion || "",
        Observacion: item.observacion || "",
      }))
    );
    addSheet(workbook, "Graficos", [
      { Serie: "Avance real", Valor: avancePromedio, Barra: buildBar(avancePromedio) },
      {
        Serie: "Avance esperado",
        Valor: esperadoPromedio,
        Barra: buildBar(esperadoPromedio),
      },
      {
        Serie: "Horas maquinaria",
        Valor: toNumber(
          maquinariaResult.rows.reduce(
            (total, item) => total + Number(item.horas_totales || 0),
            0
          )
        ),
        Barra: buildBar(
          maquinariaResult.rows.reduce(
            (total, item) => total + Number(item.horas_totales || 0),
            0
          ),
          Math.max(
            1,
            maquinariaResult.rows.reduce(
              (total, item) => total + Number(item.horas_totales || 0),
              0
            ),
            trabajadoresResult.rows.reduce(
              (total, item) => total + Number(item.horas_totales || 0),
              0
            )
          )
        ),
      },
      {
        Serie: "Horas trabajadores",
        Valor: toNumber(
          trabajadoresResult.rows.reduce(
            (total, item) => total + Number(item.horas_totales || 0),
            0
          )
        ),
        Barra: buildBar(
          trabajadoresResult.rows.reduce(
            (total, item) => total + Number(item.horas_totales || 0),
            0
          ),
          Math.max(
            1,
            maquinariaResult.rows.reduce(
              (total, item) => total + Number(item.horas_totales || 0),
              0
            ),
            trabajadoresResult.rows.reduce(
              (total, item) => total + Number(item.horas_totales || 0),
              0
            )
          )
        ),
      },
    ]);

    return sendWorkbook(
      res,
      workbook,
      `estadisticas-${safeFileName(obra.nombre)}-${fechaCorte.toISOString().slice(0, 10)}.xlsx`
    );
  } catch (error) {
    console.error("Error exportando resumen de obra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno exportando resumen de obra.",
    });
  }
});

/**
 * Consolidado de costos por partida de una obra.
 * Agrupa la misma tarea y unidad aunque exista en varias calles.
 */
router.get(
  "/obras/:id_obra/costos",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_obra } = req.params;

      const obra = await getObraConAcceso({
        idObra: id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Obra no encontrada o sin acceso.",
        });
      }

      const partidasResult = await pool.query(
        `
      WITH avance_planilla AS (
        SELECT
          p.id_planilla,
          COALESCE(SUM(r.avance_dia) FILTER (WHERE r.tipo_registro = 'normal'), 0) AS avance_real_total
        FROM planillas p
        LEFT JOIN registros_diarios r
          ON r.id_planilla = p.id_planilla
         AND r.eliminado = FALSE
        GROUP BY p.id_planilla
      )
      SELECT
        t.id_tarea,
        t.nombre AS partida,
        u.id_unidad,
        u.nombre AS unidad,
        COUNT(DISTINCT p.id_planilla) AS total_planillas,
        COUNT(DISTINCT c.id_calle) AS total_calles,
        STRING_AGG(DISTINCT c.nombre, ', ' ORDER BY c.nombre) AS calles,
        COALESCE(SUM(p.meta_esperada), 0) AS cantidad_total,
        COALESCE(SUM(ap.avance_real_total), 0) AS metros_registrados,
        COALESCE(SUM(ap.avance_real_total * p.costo_unitario_uf), 0) AS costo_total_uf,
        COALESCE(
          SUM(ROUND((p.meta_esperada * p.costo_unitario_uf)::numeric, 2)),
          0
        ) AS costo_presupuestado_uf,
        MIN(p.costo_unitario_uf) AS costo_unitario_min_uf,
        MAX(p.costo_unitario_uf) AS costo_unitario_max_uf,
        CASE
          WHEN SUM(ap.avance_real_total) > 0
            THEN SUM(ap.avance_real_total * p.costo_unitario_uf) / SUM(ap.avance_real_total)
          ELSE MAX(p.costo_unitario_uf)
        END AS costo_unitario_uf
      FROM planillas p
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida u
        ON u.id_unidad = p.id_unidad
      INNER JOIN avance_planilla ap
        ON ap.id_planilla = p.id_planilla
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
        AND p.eliminado = FALSE
      GROUP BY t.id_tarea, t.nombre, u.id_unidad, u.nombre
      ORDER BY t.nombre ASC, u.nombre ASC
      `,
        [id_obra]
      );

      const partidas = partidasResult.rows.map((partida) => {
        const cantidadTotal = Number(partida.cantidad_total || 0);
        const metrosRegistrados = Number(partida.metros_registrados || 0);
        const costoUnitario = Number(partida.costo_unitario_uf || 0);
        const costoMin = Number(partida.costo_unitario_min_uf || 0);
        const costoMax = Number(partida.costo_unitario_max_uf || 0);

        return {
          id_tarea: partida.id_tarea,
          partida: partida.partida,
          id_unidad: partida.id_unidad,
          unidad: partida.unidad,
          total_planillas: Number(partida.total_planillas || 0),
          total_calles: Number(partida.total_calles || 0),
          calles: partida.calles || "",
          cantidad_total: Number(cantidadTotal.toFixed(2)),
          metros_registrados: Number(metrosRegistrados.toFixed(2)),
          costo_unitario_uf: Number(costoUnitario.toFixed(4)),
          costo_unitario_variable: costoMin !== costoMax,
          costo_total_uf: Number(Number(partida.costo_total_uf || 0).toFixed(4)),
          costo_presupuestado_uf: Number(
            Number(partida.costo_presupuestado_uf || 0).toFixed(4)
          ),
          porcentaje_avance:
            cantidadTotal > 0
              ? limitarPorcentaje((metrosRegistrados / cantidadTotal) * 100)
              : 0,
        };
      });

      const resumen = partidas.reduce(
        (acc, partida) => {
          acc.total_partidas += 1;
          acc.total_planillas += partida.total_planillas;
          acc.cantidad_total += partida.cantidad_total;
          acc.metros_registrados += partida.metros_registrados;
          acc.costo_total_uf += partida.costo_total_uf;
          acc.costo_presupuestado_uf += partida.costo_presupuestado_uf;

          if (partida.cantidad_total > 0) {
            acc.partidas_con_meta += 1;
            acc.porcentaje_obra += partida.porcentaje_avance;
          }

          return acc;
        },
        {
          total_partidas: 0,
          total_planillas: 0,
          partidas_con_meta: 0,
          cantidad_total: 0,
          metros_registrados: 0,
          costo_total_uf: 0,
          costo_presupuestado_uf: 0,
          porcentaje_obra: 0,
        }
      );

      resumen.cantidad_total = Number(resumen.cantidad_total.toFixed(2));
      resumen.metros_registrados = Number(resumen.metros_registrados.toFixed(2));
      resumen.costo_total_uf = Number(resumen.costo_total_uf.toFixed(4));
      resumen.costo_presupuestado_uf = Number(resumen.costo_presupuestado_uf.toFixed(4));
      resumen.porcentaje_obra =
        resumen.partidas_con_meta > 0
          ? limitarPorcentaje(resumen.porcentaje_obra / resumen.partidas_con_meta)
          : 0;

      return res.json({
        ok: true,
        obra,
        resumen,
        partidas,
      });
    } catch (error) {
      console.error("Error generando costos de obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno generando costos de obra.",
      });
    }
  }
);

router.get(
  "/obras/:id_obra/costos/export",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_obra } = req.params;

      const obra = await getObraConAcceso({
        idObra: id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Obra no encontrada o sin acceso.",
        });
      }

      const partidasResult = await pool.query(
        `
        WITH avance_planilla AS (
          SELECT
            p.id_planilla,
            COALESCE(
              SUM(r.avance_dia) FILTER (WHERE r.tipo_registro = 'normal'),
              0
            ) AS avance_real_total
          FROM planillas p
          LEFT JOIN registros_diarios r
            ON r.id_planilla = p.id_planilla
           AND r.eliminado = FALSE
          GROUP BY p.id_planilla
        )
        SELECT
          t.nombre AS partida,
          u.nombre AS unidad,
          COUNT(DISTINCT p.id_planilla) AS total_planillas,
          COUNT(DISTINCT c.id_calle) AS total_calles,
          STRING_AGG(DISTINCT c.nombre, ', ' ORDER BY c.nombre) AS calles,
          COALESCE(SUM(p.meta_esperada), 0) AS cantidad_total,
          COALESCE(SUM(ap.avance_real_total), 0) AS metros_registrados,
          COALESCE(SUM(ap.avance_real_total * p.costo_unitario_uf), 0) AS costo_total_uf,
          COALESCE(
            SUM(ROUND((p.meta_esperada * p.costo_unitario_uf)::numeric, 2)),
            0
          ) AS costo_presupuestado_uf,
          MIN(p.costo_unitario_uf) AS costo_unitario_min_uf,
          MAX(p.costo_unitario_uf) AS costo_unitario_max_uf,
          CASE
            WHEN SUM(ap.avance_real_total) > 0
              THEN SUM(ap.avance_real_total * p.costo_unitario_uf) / SUM(ap.avance_real_total)
            ELSE MAX(p.costo_unitario_uf)
          END AS costo_unitario_uf
        FROM planillas p
        INNER JOIN calles c ON c.id_calle = p.id_calle
        INNER JOIN tareas t ON t.id_tarea = p.id_tarea
        INNER JOIN unidades_medida u ON u.id_unidad = p.id_unidad
        INNER JOIN avance_planilla ap ON ap.id_planilla = p.id_planilla
        WHERE c.id_obra = $1
          AND c.eliminado = FALSE
          AND p.eliminado = FALSE
        GROUP BY t.id_tarea, t.nombre, u.id_unidad, u.nombre
        ORDER BY t.nombre ASC, u.nombre ASC
        `,
        [id_obra]
      );

      const partidas = partidasResult.rows.map((partida) => {
        const cantidadTotal = Number(partida.cantidad_total || 0);
        const metrosRegistrados = Number(partida.metros_registrados || 0);
        const costoMin = Number(partida.costo_unitario_min_uf || 0);
        const costoMax = Number(partida.costo_unitario_max_uf || 0);
        const porcentajeAvance =
          cantidadTotal > 0
            ? limitarPorcentaje((metrosRegistrados / cantidadTotal) * 100)
            : 0;

        return {
          Partida: partida.partida,
          Unidad: partida.unidad,
          Calles: partida.calles || "",
          Total_calles: Number(partida.total_calles || 0),
          Total_planillas: Number(partida.total_planillas || 0),
          Cantidad_total: toNumber(cantidadTotal),
          Registrado: toNumber(metrosRegistrados),
          Avance_pct: porcentajeAvance,
          Costo_unitario_UF: toNumber(partida.costo_unitario_uf, 4),
          Costo_unitario_variable: costoMin !== costoMax ? "Si" : "No",
          Costo_ejecutado_UF: toNumber(partida.costo_total_uf, 4),
          Costo_presupuestado_UF: toNumber(partida.costo_presupuestado_uf, 4),
          Diferencia_presupuesto_UF: toNumber(
            Number(partida.costo_presupuestado_uf || 0) -
              Number(partida.costo_total_uf || 0),
            4
          ),
        };
      });

      const resumen = partidas.reduce(
        (acc, partida) => {
          acc.total_partidas += 1;
          acc.total_planillas += partida.Total_planillas;
          acc.cantidad_total += partida.Cantidad_total;
          acc.registrado += partida.Registrado;
          acc.costo_ejecutado += partida.Costo_ejecutado_UF;
          acc.costo_presupuestado += partida.Costo_presupuestado_UF;
          if (partida.Cantidad_total > 0) {
            acc.partidas_con_meta += 1;
            acc.avance += partida.Avance_pct;
          }
          return acc;
        },
        {
          total_partidas: 0,
          total_planillas: 0,
          partidas_con_meta: 0,
          cantidad_total: 0,
          registrado: 0,
          costo_ejecutado: 0,
          costo_presupuestado: 0,
          avance: 0,
        }
      );

      const avanceObra =
        resumen.partidas_con_meta > 0
          ? limitarPorcentaje(resumen.avance / resumen.partidas_con_meta)
          : 0;
      const maxCosto = Math.max(1, resumen.costo_ejecutado, resumen.costo_presupuestado);
      const workbook = XLSX.utils.book_new();

      addSheet(workbook, "Resumen", [
        { Indicador: "Obra", Valor: obra.nombre },
        { Indicador: "Estado", Valor: obra.estado },
        { Indicador: "Total partidas", Valor: resumen.total_partidas },
        { Indicador: "Total planillas", Valor: resumen.total_planillas },
        { Indicador: "Cantidad total", Valor: toNumber(resumen.cantidad_total) },
        { Indicador: "Registrado", Valor: toNumber(resumen.registrado) },
        { Indicador: "Avance obra %", Valor: avanceObra },
        { Indicador: "Costo ejecutado UF", Valor: toNumber(resumen.costo_ejecutado, 4) },
        {
          Indicador: "Costo presupuestado UF",
          Valor: toNumber(resumen.costo_presupuestado, 4),
        },
        {
          Indicador: "Saldo presupuesto UF",
          Valor: toNumber(resumen.costo_presupuestado - resumen.costo_ejecutado, 4),
        },
      ]);
      addSheet(workbook, "Costos por partida", partidas);
      addSheet(workbook, "Graficos", [
        {
          Serie: "Costo ejecutado UF",
          Valor: toNumber(resumen.costo_ejecutado, 4),
          Barra: buildBar(resumen.costo_ejecutado, maxCosto),
        },
        {
          Serie: "Costo presupuestado UF",
          Valor: toNumber(resumen.costo_presupuestado, 4),
          Barra: buildBar(resumen.costo_presupuestado, maxCosto),
        },
        { Serie: "Avance obra", Valor: avanceObra, Barra: buildBar(avanceObra) },
        ...partidas.slice(0, 12).map((partida) => ({
          Serie: partida.Partida,
          Valor: partida.Costo_ejecutado_UF,
          Barra: buildBar(
            partida.Costo_ejecutado_UF,
            Math.max(...partidas.map((item) => item.Costo_ejecutado_UF), 1)
          ),
        })),
      ]);

      return sendWorkbook(
        res,
        workbook,
        `costos-${safeFileName(obra.nombre)}-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (error) {
      console.error("Error exportando costos de obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno exportando costos de obra.",
      });
    }
  }
);

/**
 * Resumen mensual completo de una planilla.
 */
router.get("/planillas/:id_planilla/resumen", authMiddleware, async (req, res) => {
  try {
    const { id_planilla } = req.params;

    const planilla = await getPlanillaConContexto(id_planilla);

    if (!planilla) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada.",
      });
    }

    const obra = await getObraConAcceso({
      idObra: planilla.id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada o sin acceso.",
      });
    }

    const avanceResult = await pool.query(
      `
      SELECT
        COALESCE(SUM(avance_dia), 0) AS avance_real_total,
        COUNT(*) AS total_registros,
        COUNT(*) FILTER (WHERE tipo_registro = 'normal') AS total_dias_trabajados,
        COUNT(*) FILTER (WHERE tipo_registro = 'no_trabajado') AS total_dias_no_trabajados,
        MIN(fecha) AS primer_registro,
        MAX(fecha) AS ultimo_registro
      FROM registros_diarios
      WHERE id_planilla = $1
        AND eliminado = FALSE
      `,
      [id_planilla]
    );

    const maquinariaResult = await pool.query(
      `
      SELECT
        m.id_maquinaria,
        m.nombre,
        m.patente,
        um.rol_en_registro,
        SUM(um.horas_trabajadas) AS horas_totales
      FROM uso_maquinaria um
      INNER JOIN registros_diarios r
        ON r.id_registro = um.id_registro
      INNER JOIN maquinarias m
        ON m.id_maquinaria = um.id_maquinaria
      WHERE r.id_planilla = $1
        AND r.eliminado = FALSE
      GROUP BY m.id_maquinaria, m.nombre, m.patente, um.rol_en_registro
      ORDER BY m.nombre ASC, um.rol_en_registro ASC
      `,
      [id_planilla]
    );

    const trabajadoresResult = await pool.query(
      `
      SELECT
        t.id_trabajador,
        t.nombre,
        t.apellido,
        o.nombre AS oficio,
        SUM(ut.horas_trabajadas) AS horas_totales
      FROM uso_trabajador ut
      INNER JOIN registros_diarios r
        ON r.id_registro = ut.id_registro
      INNER JOIN trabajadores_obra t
        ON t.id_trabajador = ut.id_trabajador
      INNER JOIN oficios o
        ON o.id_oficio = t.id_oficio
      WHERE r.id_planilla = $1
        AND r.eliminado = FALSE
      GROUP BY t.id_trabajador, t.nombre, t.apellido, o.nombre
      ORDER BY t.nombre ASC, t.apellido ASC
      `,
      [id_planilla]
    );

    const oficiosResult = await pool.query(
      `
      SELECT
        o.nombre AS oficio,
        SUM(ut.horas_trabajadas) AS horas_totales
      FROM uso_trabajador ut
      INNER JOIN registros_diarios r
        ON r.id_registro = ut.id_registro
      INNER JOIN trabajadores_obra t
        ON t.id_trabajador = ut.id_trabajador
      INNER JOIN oficios o
        ON o.id_oficio = t.id_oficio
      WHERE r.id_planilla = $1
        AND r.eliminado = FALSE
      GROUP BY o.nombre
      ORDER BY o.nombre ASC
      `,
      [id_planilla]
    );

    const observacionesResult = await pool.query(
      `
      SELECT
        fecha,
        tipo_registro,
        observacion
      FROM registros_diarios
      WHERE id_planilla = $1
        AND eliminado = FALSE
        AND observacion IS NOT NULL
        AND TRIM(observacion) <> ''
      ORDER BY fecha ASC
      `,
      [id_planilla]
    );

    const avance = avanceResult.rows[0];
    const avanceRealTotal = Number(avance.avance_real_total);
    const metaEsperada = Number(planilla.meta_esperada);
    const diferencia = Number((avanceRealTotal - metaEsperada).toFixed(2));
    const porcentajeCumplimiento = calcularPorcentaje(avanceRealTotal, metaEsperada);

    return res.json({
      ok: true,
      planilla,
      resumen: {
        avance_real_total: avanceRealTotal,
        meta_esperada: metaEsperada,
        diferencia,
        porcentaje_cumplimiento: porcentajeCumplimiento,
        total_registros: Number(avance.total_registros),
        total_dias_trabajados: Number(avance.total_dias_trabajados),
        total_dias_no_trabajados: Number(avance.total_dias_no_trabajados),
        primer_registro: avance.primer_registro,
        ultimo_registro: avance.ultimo_registro,
      },
      maquinaria: maquinariaResult.rows,
      trabajadores: trabajadoresResult.rows,
      oficios: oficiosResult.rows,
      observaciones: observacionesResult.rows,
    });
  } catch (error) {
    console.error("Error generando resumen de planilla:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno generando resumen de planilla.",
    });
  }
});

/**
 * Resumen acumulado hasta una fecha.
 */
router.get("/planillas/:id_planilla/resumen/diario", authMiddleware, async (req, res) => {
  try {
    const { id_planilla } = req.params;
    const { fecha } = req.query;

    if (!fecha) {
      return res.status(400).json({
        ok: false,
        message: "La fecha es obligatoria.",
      });
    }

    const planilla = await getPlanillaConContexto(id_planilla);

    if (!planilla) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada.",
      });
    }

    const obra = await getObraConAcceso({
      idObra: planilla.id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada o sin acceso.",
      });
    }

    const fechaObj = new Date(`${fecha}T00:00:00`);

    if (Number.isNaN(fechaObj.getTime())) {
      return res.status(400).json({
        ok: false,
        message: "Fecha inválida.",
      });
    }

    const diaMes = fechaObj.getDate();

    const acumuladoResult = await pool.query(
      `
        SELECT
          COALESCE(SUM(avance_dia), 0) AS avance_real_acumulado
        FROM registros_diarios
        WHERE id_planilla = $1
          AND eliminado = FALSE
          AND fecha <= $2
        `,
      [id_planilla, fecha]
    );

    const diaResult = await pool.query(
      `
        SELECT
          id_registro,
          fecha,
          tipo_registro,
          avance_dia,
          observacion
        FROM registros_diarios
        WHERE id_planilla = $1
          AND eliminado = FALSE
          AND fecha = $2
        LIMIT 1
        `,
      [id_planilla, fecha]
    );

    const avanceRealAcumulado = Number(acumuladoResult.rows[0].avance_real_acumulado);
    const avanceEsperadoAcumulado = calcularEsperadoHastaDia(planilla, diaMes);
    const diferencia = Number((avanceRealAcumulado - avanceEsperadoAcumulado).toFixed(2));

    return res.json({
      ok: true,
      planilla,
      fecha,
      registro_dia: diaResult.rows[0] || null,
      resumen: {
        avance_real_acumulado: avanceRealAcumulado,
        avance_esperado_acumulado: avanceEsperadoAcumulado,
        diferencia,
        porcentaje_cumplimiento_acumulado: calcularPorcentaje(
          avanceRealAcumulado,
          avanceEsperadoAcumulado
        ),
      },
    });
  } catch (error) {
    console.error("Error generando resumen diario:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno generando resumen diario.",
    });
  }
});

/**
 * Resumen semanal interno del mes.
 * Semana 1: 1-7
 * Semana 2: 8-14
 * Semana 3: 15-21
 * Semana 4: 22-28
 * Semana 5: 29-fin de mes
 */
router.get(
  "/planillas/:id_planilla/resumen/semanal",
  authMiddleware,
  async (req, res) => {
    try {
      const { id_planilla } = req.params;

      const planilla = await getPlanillaConContexto(id_planilla);

      if (!planilla) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: planilla.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada o sin acceso.",
        });
      }

      const registrosResult = await pool.query(
        `
        SELECT
          id_registro,
          fecha,
          tipo_registro,
          avance_dia,
          observacion
        FROM registros_diarios
        WHERE id_planilla = $1
          AND eliminado = FALSE
        ORDER BY fecha ASC
        `,
        [id_planilla]
      );

      const diasDelMes = getDiasDelMes(planilla.mes, planilla.anio);
      const esperadoDiario = Number(planilla.avance_esperado_diario);

      const semanas = [
        { semana: 1, desde_dia: 1, hasta_dia: 7 },
        { semana: 2, desde_dia: 8, hasta_dia: 14 },
        { semana: 3, desde_dia: 15, hasta_dia: 21 },
        { semana: 4, desde_dia: 22, hasta_dia: 28 },
        { semana: 5, desde_dia: 29, hasta_dia: diasDelMes },
      ].filter((s) => s.desde_dia <= diasDelMes);

      const registros = registrosResult.rows;

      const resumenSemanas = semanas.map((semana) => {
        const registrosSemana = registros.filter((r) => {
          const fechaISO = r.fecha.toISOString
            ? r.fecha.toISOString().slice(0, 10)
            : String(r.fecha).slice(0, 10);

          const semanaRegistro = getSemanaInternaDelMes(fechaISO);

          return semanaRegistro === semana.semana;
        });

        const avanceReal = registrosSemana.reduce(
          (total, r) => total + Number(r.avance_dia),
          0
        );

        const cantidadDiasCalendario = semana.hasta_dia - semana.desde_dia + 1;

        const avanceEsperado = Number(
          (esperadoDiario * cantidadDiasCalendario).toFixed(2)
        );

        const observaciones = registrosSemana
          .filter((r) => r.observacion && r.observacion.trim() !== "")
          .map((r) => ({
            fecha: r.fecha,
            tipo_registro: r.tipo_registro,
            observacion: r.observacion,
          }));

        return {
          semana: semana.semana,
          desde_dia: semana.desde_dia,
          hasta_dia: semana.hasta_dia,
          avance_real: Number(avanceReal.toFixed(2)),
          avance_esperado: avanceEsperado,
          diferencia: Number((avanceReal - avanceEsperado).toFixed(2)),
          porcentaje_cumplimiento: calcularPorcentaje(avanceReal, avanceEsperado),
          total_registros: registrosSemana.length,
          total_dias_trabajados: registrosSemana.filter(
            (r) => r.tipo_registro === "normal"
          ).length,
          total_dias_no_trabajados: registrosSemana.filter(
            (r) => r.tipo_registro === "no_trabajado"
          ).length,
          observaciones,
        };
      });

      return res.json({
        ok: true,
        planilla,
        semanas: resumenSemanas,
      });
    } catch (error) {
      console.error("Error generando resumen semanal:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno generando resumen semanal.",
      });
    }
  }
);

/**
 * Resumen individual de maquinaria.
 */
router.get("/maquinarias/:id_maquinaria/resumen", authMiddleware, async (req, res) => {
  try {
    const { id_maquinaria } = req.params;
    const { id_obra, mes, anio } = req.query;
    const { id_organizacion, rol } = req.usuario;

    if (rol === "superadmin") {
      return res.status(403).json({
        ok: false,
        message: "El superadmin no consulta maquinaria desde este módulo.",
      });
    }

    const maquinariaResult = await pool.query(
      `
        SELECT
          id_maquinaria,
          id_organizacion,
          nombre,
          patente,
          estado
        FROM maquinarias
        WHERE id_maquinaria = $1
          AND id_organizacion = $2
        LIMIT 1
        `,
      [id_maquinaria, id_organizacion]
    );

    if (maquinariaResult.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Maquinaria no encontrada.",
      });
    }

    const params = [id_maquinaria, id_organizacion];
    let extraWhere = "";

    if (id_obra) {
      const obra = await getObraConAcceso({
        idObra: id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Obra no encontrada o sin acceso.",
        });
      }

      params.push(id_obra);
      extraWhere += ` AND o.id_obra = $${params.length}`;
    }

    if (mes) {
      params.push(Number(mes));
      extraWhere += ` AND p.mes = $${params.length}`;
    }

    if (anio) {
      params.push(Number(anio));
      extraWhere += ` AND p.anio = $${params.length}`;
    }

    const resumenResult = await pool.query(
      `
        SELECT
          COALESCE(SUM(um.horas_trabajadas), 0) AS horas_totales,
          COALESCE(SUM(um.horas_trabajadas) FILTER (WHERE um.rol_en_registro = 'principal'), 0) AS horas_principal,
          COALESCE(SUM(um.horas_trabajadas) FILTER (WHERE um.rol_en_registro = 'apoyo'), 0) AS horas_apoyo,
          COUNT(DISTINCT r.fecha) AS dias_utilizada
        FROM uso_maquinaria um
        INNER JOIN registros_diarios r
          ON r.id_registro = um.id_registro
        INNER JOIN planillas p
          ON p.id_planilla = r.id_planilla
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        INNER JOIN obras o
          ON o.id_obra = c.id_obra
        WHERE um.id_maquinaria = $1
          AND o.id_organizacion = $2
          AND r.eliminado = FALSE
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
          ${extraWhere}
        `,
      params
    );

    const porPlanillaResult = await pool.query(
      `
        SELECT
          o.nombre AS obra,
          c.nombre AS calle,
          p.id_planilla,
          t.nombre AS tarea,
          p.mes,
          p.anio,
          SUM(um.horas_trabajadas) AS horas_totales
        FROM uso_maquinaria um
        INNER JOIN registros_diarios r
          ON r.id_registro = um.id_registro
        INNER JOIN planillas p
          ON p.id_planilla = r.id_planilla
        INNER JOIN tareas t
          ON t.id_tarea = p.id_tarea
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        INNER JOIN obras o
          ON o.id_obra = c.id_obra
        WHERE um.id_maquinaria = $1
          AND o.id_organizacion = $2
          AND r.eliminado = FALSE
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
          ${extraWhere}
        GROUP BY o.nombre, c.nombre, p.id_planilla, t.nombre, p.mes, p.anio
        ORDER BY p.anio DESC, p.mes DESC, o.nombre ASC, c.nombre ASC, t.nombre ASC
        `,
      params
    );

    const porTareaResult = await pool.query(
      `
        SELECT
          t.nombre AS tarea,
          SUM(um.horas_trabajadas) AS horas_totales
        FROM uso_maquinaria um
        INNER JOIN registros_diarios r
          ON r.id_registro = um.id_registro
        INNER JOIN planillas p
          ON p.id_planilla = r.id_planilla
        INNER JOIN tareas t
          ON t.id_tarea = p.id_tarea
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        INNER JOIN obras o
          ON o.id_obra = c.id_obra
        WHERE um.id_maquinaria = $1
          AND o.id_organizacion = $2
          AND r.eliminado = FALSE
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
          ${extraWhere}
        GROUP BY t.nombre
        ORDER BY t.nombre ASC
        `,
      params
    );

    const observacionesResult = await pool.query(
      `
        SELECT
          r.fecha,
          o.nombre AS obra,
          c.nombre AS calle,
          t.nombre AS tarea,
          p.id_planilla,
          um.horas_trabajadas,
          um.rol_en_registro,
          r.observacion
        FROM uso_maquinaria um
        INNER JOIN registros_diarios r
          ON r.id_registro = um.id_registro
        INNER JOIN planillas p
          ON p.id_planilla = r.id_planilla
        INNER JOIN tareas t
          ON t.id_tarea = p.id_tarea
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        INNER JOIN obras o
          ON o.id_obra = c.id_obra
        WHERE um.id_maquinaria = $1
          AND o.id_organizacion = $2
          AND r.eliminado = FALSE
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
          AND r.observacion IS NOT NULL
          AND TRIM(r.observacion) <> ''
          ${extraWhere}
        ORDER BY r.fecha ASC
        `,
      params
    );

    return res.json({
      ok: true,
      maquinaria: maquinariaResult.rows[0],
      resumen: resumenResult.rows[0],
      por_planilla: porPlanillaResult.rows,
      por_tarea: porTareaResult.rows,
      observaciones: observacionesResult.rows,
    });
  } catch (error) {
    console.error("Error generando resumen de maquinaria:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno generando resumen de maquinaria.",
    });
  }
});

module.exports = router;
