const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { countWorkingDays } = require("../services/calendar.service");
const { getObraConAcceso, obraPermiteEdicion } = require("../services/obras.service");

const router = express.Router();

async function getCalleConObra(idCalle) {
  const result = await pool.query(
    `
    SELECT
      c.id_calle,
      c.id_obra,
      c.nombre AS nombre_calle,
      o.id_organizacion,
      o.nombre AS nombre_obra,
      o.estado AS estado_obra
    FROM calles c
    INNER JOIN obras o
      ON o.id_obra = c.id_obra
    WHERE c.id_calle = $1
      AND c.eliminado = FALSE
    LIMIT 1
    `,
    [idCalle]
  );

  return result.rows[0] || null;
}

function calcularEsperadoDiario(metaEsperada, diasLaboralesConsiderados) {
  const meta = Number(metaEsperada);
  const dias = Number(diasLaboralesConsiderados);

  if (!dias || dias <= 0) {
    return 0;
  }

  return Number((meta / dias).toFixed(2));
}

function fechaSqlToIso(value) {
  if (!value) return null;

  if (typeof value === "string") {
    return value.slice(0, 10);
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  return String(value).slice(0, 10);
}

function calcularIndicadoresCorte(planilla, fechaCorte = new Date()) {
  const meta = Number(planilla.meta_esperada || 0);
  const diasLaborales = Number(planilla.dias_laborales_considerados || 0);
  const avanceCorte = Number(planilla.avance_real_corte || 0);
  const fechaInicio = fechaSqlToIso(planilla.fecha_inicio);
  const fechaFin = fechaSqlToIso(planilla.fecha_fin);
  const corte = fechaSqlToIso(fechaCorte);

  if (!meta || !diasLaborales || !fechaInicio || !fechaFin || !corte) {
    return {
      avance_esperado_hoy: 0,
      diferencia_esperada: Number(avanceCorte.toFixed(2)),
      diferencia_porcentaje_corte: 0,
      dias_esperados_acumulados: 0,
    };
  }

  let diasEsperados = 0;

  if (corte < fechaInicio) {
    diasEsperados = 0;
  } else if (corte >= fechaFin) {
    diasEsperados = diasLaborales;
  } else {
    diasEsperados = countWorkingDays(fechaInicio, corte);
  }

  const esperadoDiario = meta / diasLaborales;
  const esperadoHoy = Number((esperadoDiario * diasEsperados).toFixed(2));
  const diferencia = Number((avanceCorte - esperadoHoy).toFixed(2));
  const diferenciaPorcentaje =
    esperadoHoy > 0 ? Number(((diferencia / esperadoHoy) * 100).toFixed(2)) : 0;

  return {
    avance_esperado_hoy: esperadoHoy,
    diferencia_esperada: diferencia,
    diferencia_porcentaje_corte: diferenciaPorcentaje,
    dias_esperados_acumulados: diasEsperados,
  };
}

/**
 * Crear planilla mensual dentro de una calle.
 * Admin y supervisor.
 */
router.post(
  "/calles/:id_calle/planillas",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_calle } = req.params;
      const {
        id_tarea,
        id_unidad,
        fecha_inicio,
        fecha_fin,
        descripcion,
        meta_esperada,
        costo_unitario_uf = 0,
        tipo_meta = "mensual",
        dias_laborales_considerados,
        confirmar_eliminacion_registros = false,
      } = req.body;

      if (
        !id_tarea ||
        !id_unidad ||
        !fecha_inicio ||
        !fecha_fin ||
        meta_esperada === undefined ||
        !tipo_meta ||
        !dias_laborales_considerados
      ) {
        return res.status(400).json({
          ok: false,
          message:
            "Tarea, unidad, fechas, total a ejecutar, tipo de total y días laborales considerados son obligatorios.",
        });
      }

      const fechaInicio = new Date(fecha_inicio);
      const fechaFin = new Date(fecha_fin);
      const metaNumero = Number(meta_esperada);
      const costoUnitarioNumero = Number(costo_unitario_uf || 0);
      const diasNumero = Number(dias_laborales_considerados);
      const descripcionNormalizada =
        descripcion && descripcion.trim() ? descripcion.trim() : null;

      if (Number.isNaN(fechaInicio.getTime()) || Number.isNaN(fechaFin.getTime())) {
        return res.status(400).json({
          ok: false,
          message: "fecha_inicio y fecha_fin deben ser fechas válidas.",
        });
      }

      if (fechaInicio > fechaFin) {
        return res.status(400).json({
          ok: false,
          message: "fecha_inicio debe ser anterior o igual a fecha_fin.",
        });
      }

      const mesNumero = fechaInicio.getUTCMonth() + 1;
      const anioNumero = fechaInicio.getUTCFullYear();

      if (metaNumero < 0) {
        return res.status(400).json({
          ok: false,
          message: "El total a ejecutar no puede ser negativo.",
        });
      }

      if (!Number.isFinite(costoUnitarioNumero) || costoUnitarioNumero < 0) {
        return res.status(400).json({
          ok: false,
          message: "El costo por unidad en UF debe ser un número mayor o igual a 0.",
        });
      }

      if (diasNumero <= 0) {
        return res.status(400).json({
          ok: false,
          message: "Los días laborales considerados deben ser mayores a 0.",
        });
      }

      if (!["mensual", "semanal"].includes(tipo_meta)) {
        return res.status(400).json({
          ok: false,
          message: "El tipo de total a ejecutar debe ser mensual o semanal.",
        });
      }

      if (descripcionNormalizada && descripcionNormalizada.length > 50) {
        return res.status(400).json({
          ok: false,
          message: "La descripción de la planilla debe tener máximo 50 caracteres.",
        });
      }

      const calle = await getCalleConObra(id_calle);

      if (!calle) {
        return res.status(404).json({
          ok: false,
          message: "Calle no encontrada.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: calle.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Calle no encontrada o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se pueden crear planillas en una obra que no está activa.",
        });
      }

      const tareaResult = await pool.query(
        `
        SELECT id_tarea
        FROM tareas
        WHERE id_tarea = $1
          AND id_obra = $2
          AND activa = TRUE
        LIMIT 1
        `,
        [id_tarea, calle.id_obra]
      );

      if (tareaResult.rows.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "Tarea inválida o inactiva.",
        });
      }

      const unidadResult = await pool.query(
        `
        SELECT id_unidad
        FROM unidades_medida
        WHERE id_unidad = $1
          AND activa = TRUE
        LIMIT 1
        `,
        [id_unidad]
      );

      if (unidadResult.rows.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "Unidad de medida inválida o inactiva.",
        });
      }

      const result = await pool.query(
        `
        INSERT INTO planillas (
          id_calle,
          id_tarea,
          id_unidad,
          mes,
          anio,
          fecha_inicio,
          fecha_fin,
          descripcion,
          meta_esperada,
          costo_unitario_uf,
          tipo_meta,
          dias_laborales_considerados
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING
          id_planilla,
          id_calle,
          id_tarea,
          id_unidad,
          mes,
          anio,
          fecha_inicio,
          fecha_fin,
          descripcion,
          meta_esperada,
          costo_unitario_uf,
          tipo_meta,
          dias_laborales_considerados,
          fecha_creacion
        `,
        [
          id_calle,
          id_tarea,
          id_unidad,
          mesNumero,
          anioNumero,
          fecha_inicio,
          fecha_fin,
          descripcionNormalizada,
          metaNumero,
          costoUnitarioNumero,
          tipo_meta,
          diasNumero,
        ]
      );

      const planilla = result.rows[0];

      const io = req.app.get("io");
      io.to(`obra_${calle.id_obra}`).emit("planilla_creada", {
        id_obra: calle.id_obra,
        id_calle,
        planilla,
      });

      return res.status(201).json({
        ok: true,
        message: "Planilla creada correctamente.",
        planilla: {
          ...planilla,
          avance_esperado_diario: calcularEsperadoDiario(
            planilla.meta_esperada,
            planilla.dias_laborales_considerados
          ),
        },
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe una planilla con esa tarea para esta calle, mes y año.",
        });
      }

      console.error("Error creando planilla:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno creando planilla.",
      });
    }
  }
);

/**
 * Listar planillas de una calle.
 */
router.get("/calles/:id_calle/planillas", authMiddleware, async (req, res) => {
  try {
    const { id_calle } = req.params;
    const { mes, anio } = req.query;

    const calle = await getCalleConObra(id_calle);

    if (!calle) {
      return res.status(404).json({
        ok: false,
        message: "Calle no encontrada.",
      });
    }

    const obra = await getObraConAcceso({
      idObra: calle.id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Calle no encontrada o sin acceso.",
      });
    }

    const fechaCorte = new Date();
    const fechaCorteIso = fechaSqlToIso(fechaCorte);
    const params = [id_calle, fechaCorteIso];
    let where = `
      WHERE p.id_calle = $1
        AND p.eliminado = FALSE
    `;

    if (mes) {
      params.push(Number(mes));
      where += ` AND p.mes = $${params.length}`;
    }

    if (anio) {
      params.push(Number(anio));
      where += ` AND p.anio = $${params.length}`;
    }

    const result = await pool.query(
      `
      SELECT
        p.id_planilla,
        p.id_calle,
        c.nombre AS calle,
        p.id_tarea,
        t.nombre AS tarea,
        p.id_unidad,
        u.nombre AS unidad,
        p.mes,
        p.anio,
        p.fecha_inicio,
        p.fecha_fin,
        p.descripcion,
        p.meta_esperada,
        p.costo_unitario_uf,
        p.tipo_meta,
        p.dias_laborales_considerados,
        ROUND((p.meta_esperada / p.dias_laborales_considerados), 2) AS avance_esperado_diario,
        COALESCE(avance.avance_real_total, 0) AS avance_real_total,
        COALESCE(avance.avance_real_corte, 0) AS avance_real_corte,
        p.fecha_creacion
      FROM planillas p
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida u
        ON u.id_unidad = p.id_unidad
      LEFT JOIN LATERAL (
        SELECT
          SUM(avance_dia) AS avance_real_total,
          SUM(avance_dia) FILTER (WHERE fecha <= $2) AS avance_real_corte
        FROM registros_diarios
        WHERE id_planilla = p.id_planilla
          AND eliminado = FALSE
          AND tipo_registro = 'normal'
      ) avance ON TRUE
      ${where}
      ORDER BY p.anio DESC, p.mes DESC, t.nombre ASC
      `,
      params
    );

    return res.json({
      ok: true,
      obra,
      calle,
      planillas: result.rows.map((planilla) => ({
        ...planilla,
        meta_esperada: Number(planilla.meta_esperada),
        dias_laborales_considerados: Number(planilla.dias_laborales_considerados),
        costo_unitario_uf: Number(planilla.costo_unitario_uf),
        avance_esperado_diario: Number(planilla.avance_esperado_diario),
        avance_real_total: Number(planilla.avance_real_total),
        avance_real_corte: Number(planilla.avance_real_corte),
        ...calcularIndicadoresCorte(planilla, fechaCorteIso),
      })),
    });
  } catch (error) {
    console.error("Error listando planillas:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando planillas.",
    });
  }
});

/**
 * Obtener una planilla específica.
 */
router.get("/planillas/:id_planilla", authMiddleware, async (req, res) => {
  try {
    const { id_planilla } = req.params;

    const result = await pool.query(
      `
      SELECT
        p.id_planilla,
        p.id_calle,
        c.id_obra,
        c.nombre AS calle,
        o.nombre AS obra,
        o.estado AS estado_obra,
        p.id_tarea,
        t.nombre AS tarea,
        p.id_unidad,
        u.nombre AS unidad,
        p.mes,
        p.anio,
        p.fecha_inicio,
        p.fecha_fin,
        p.descripcion,
        p.meta_esperada,
        p.costo_unitario_uf,
        p.tipo_meta,
        p.dias_laborales_considerados,
        ROUND((p.meta_esperada / p.dias_laborales_considerados), 2) AS avance_esperado_diario,
        p.fecha_creacion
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
      [id_planilla]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada.",
      });
    }

    const planilla = result.rows[0];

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

    return res.json({
      ok: true,
      planilla,
    });
  } catch (error) {
    console.error("Error obteniendo planilla:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno obteniendo planilla.",
    });
  }
});

/**
 * Editar planilla.
 * Admin y supervisor.
 * No se permite editar si la obra no está activa.
 */
router.put(
  "/planillas/:id_planilla",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_planilla } = req.params;
      const {
        id_tarea,
        id_unidad,
        fecha_inicio,
        fecha_fin,
        descripcion,
        meta_esperada,
        costo_unitario_uf = 0,
        tipo_meta = "mensual",
        dias_laborales_considerados,
      } = req.body;

      const actualResult = await pool.query(
        `
        SELECT
          p.*,
          c.id_obra
        FROM planillas p
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        WHERE p.id_planilla = $1
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
        LIMIT 1
        `,
        [id_planilla]
      );

      if (actualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada.",
        });
      }

      const actual = actualResult.rows[0];

      const obra = await getObraConAcceso({
        idObra: actual.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede editar una planilla de una obra que no está activa.",
        });
      }

      if (
        !id_tarea ||
        !id_unidad ||
        !fecha_inicio ||
        !fecha_fin ||
        meta_esperada === undefined ||
        !tipo_meta ||
        !dias_laborales_considerados
      ) {
        return res.status(400).json({
          ok: false,
          message:
            "Tarea, unidad, fechas, total a ejecutar, tipo de total y días laborales considerados son obligatorios.",
        });
      }

      const fechaInicio = new Date(fecha_inicio);
      const fechaFin = new Date(fecha_fin);
      const metaNumero = Number(meta_esperada);
      const costoUnitarioNumero = Number(costo_unitario_uf || 0);
      const diasNumero = Number(dias_laborales_considerados);
      const descripcionNormalizada =
        descripcion && descripcion.trim() ? descripcion.trim() : null;

      if (Number.isNaN(fechaInicio.getTime()) || Number.isNaN(fechaFin.getTime())) {
        return res.status(400).json({
          ok: false,
          message: "fecha_inicio y fecha_fin deben ser fechas válidas.",
        });
      }

      if (fechaInicio > fechaFin) {
        return res.status(400).json({
          ok: false,
          message: "fecha_inicio debe ser anterior o igual a fecha_fin.",
        });
      }

      const mesNumero = fechaInicio.getUTCMonth() + 1;
      const anioNumero = fechaInicio.getUTCFullYear();

      if (!Number.isFinite(metaNumero) || metaNumero < 0) {
        return res.status(400).json({
          ok: false,
          message: "El total a ejecutar debe ser un número mayor o igual a 0.",
        });
      }

      if (!Number.isFinite(costoUnitarioNumero) || costoUnitarioNumero < 0) {
        return res.status(400).json({
          ok: false,
          message: "El costo por unidad en UF debe ser un número mayor o igual a 0.",
        });
      }

      if (!Number.isFinite(diasNumero) || diasNumero <= 0) {
        return res.status(400).json({
          ok: false,
          message: "Los días laborales considerados deben ser mayores a 0.",
        });
      }

      if (!["mensual", "semanal"].includes(tipo_meta)) {
        return res.status(400).json({
          ok: false,
          message: "El tipo de total a ejecutar debe ser mensual o semanal.",
        });
      }

      if (descripcionNormalizada && descripcionNormalizada.length > 50) {
        return res.status(400).json({
          ok: false,
          message: "La descripción de la planilla debe tener máximo 50 caracteres.",
        });
      }

      const tareaResult = await pool.query(
        `
        SELECT id_tarea
        FROM tareas
        WHERE id_tarea = $1
          AND id_obra = $2
          AND activa = TRUE
        LIMIT 1
        `,
        [id_tarea, actual.id_obra]
      );

      if (tareaResult.rows.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "Tarea inválida o inactiva para esta obra.",
        });
      }

      const unidadResult = await pool.query(
        `
        SELECT id_unidad
        FROM unidades_medida
        WHERE id_unidad = $1
          AND activa = TRUE
        LIMIT 1
        `,
        [id_unidad]
      );

      if (unidadResult.rows.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "Unidad de medida inválida o inactiva.",
        });
      }

      const registrosFueraRangoResult = await pool.query(
        `
        SELECT
          id_registro,
          fecha,
          tipo_registro,
          avance_dia
        FROM registros_diarios
        WHERE id_planilla = $1
          AND eliminado = FALSE
          AND (fecha < $2 OR fecha > $3)
        ORDER BY fecha ASC
        `,
        [id_planilla, fecha_inicio, fecha_fin]
      );

      if (registrosFueraRangoResult.rows.length > 0 && !confirmar_eliminacion_registros) {
        return res.status(409).json({
          ok: false,
          code: "REGISTROS_FUERA_RANGO",
          message:
            "Al mover el rango de fecha hay información registrada que se eliminará para siempre.",
          registros_fuera_rango: registrosFueraRangoResult.rows.map((registro) => ({
            ...registro,
            avance_dia: Number(registro.avance_dia || 0),
          })),
        });
      }

      const client = await pool.connect();
      let result;
      let registrosEliminados = [];

      try {
        await client.query("BEGIN");

        if (registrosFueraRangoResult.rows.length > 0) {
          const deleteResult = await client.query(
            `
            DELETE FROM registros_diarios
            WHERE id_planilla = $1
              AND eliminado = FALSE
              AND (fecha < $2 OR fecha > $3)
            RETURNING
              id_registro,
              id_planilla,
              fecha,
              tipo_registro,
              avance_dia,
              observacion
            `,
            [id_planilla, fecha_inicio, fecha_fin]
          );

          registrosEliminados = deleteResult.rows;
        }

        result = await client.query(
          `
          UPDATE planillas
          SET
            id_tarea = $1,
            id_unidad = $2,
            mes = $3,
            anio = $4,
            fecha_inicio = $5,
            fecha_fin = $6,
            descripcion = $7,
            meta_esperada = $8,
            costo_unitario_uf = $9,
            tipo_meta = $10,
            dias_laborales_considerados = $11
          WHERE id_planilla = $12
          RETURNING
            id_planilla,
            id_calle,
            id_tarea,
            id_unidad,
            mes,
            anio,
            fecha_inicio,
            fecha_fin,
            descripcion,
            meta_esperada,
            costo_unitario_uf,
            tipo_meta,
            dias_laborales_considerados,
            fecha_creacion
          `,
          [
            id_tarea,
            id_unidad,
            mesNumero,
            anioNumero,
            fecha_inicio,
            fecha_fin,
            descripcionNormalizada,
            metaNumero,
            costoUnitarioNumero,
            tipo_meta,
            diasNumero,
            id_planilla,
          ]
        );

        await client.query(
          `
          INSERT INTO historial_cambios (
            entidad,
            id_entidad,
            accion,
            valor_anterior,
            valor_nuevo,
            realizado_por
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          `,
          [
            "planilla",
            id_planilla,
            "actualizar",
            JSON.stringify(actual),
            JSON.stringify({
              ...result.rows[0],
              registros_eliminados_por_rango: registrosEliminados,
            }),
            req.usuario.id_usuario,
          ]
        );

        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      const io = req.app.get("io");
      io.to(`obra_${actual.id_obra}`).emit("planilla_actualizada", {
        id_obra: actual.id_obra,
        id_calle: actual.id_calle,
        planilla: result.rows[0],
        registros_eliminados: registrosEliminados.map((registro) => ({
          ...registro,
          avance_dia: Number(registro.avance_dia || 0),
        })),
      });

      return res.json({
        ok: true,
        message: "Planilla actualizada correctamente.",
        planilla: {
          ...result.rows[0],
          avance_esperado_diario: calcularEsperadoDiario(
            result.rows[0].meta_esperada,
            result.rows[0].dias_laborales_considerados
          ),
        },
        registros_eliminados: registrosEliminados.map((registro) => ({
          ...registro,
          avance_dia: Number(registro.avance_dia || 0),
        })),
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe una planilla con esa tarea para esta calle, mes y año.",
        });
      }

      console.error("Error editando planilla:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno editando planilla.",
      });
    }
  }
);

/**
 * Enviar planilla a papelera.
 * Admin y supervisor.
 */
router.delete(
  "/planillas/:id_planilla",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_planilla } = req.params;

      const actualResult = await pool.query(
        `
        SELECT
          p.*,
          c.id_obra
        FROM planillas p
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        WHERE p.id_planilla = $1
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
        LIMIT 1
        `,
        [id_planilla]
      );

      if (actualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada.",
        });
      }

      const actual = actualResult.rows[0];

      const obra = await getObraConAcceso({
        idObra: actual.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede eliminar una planilla de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        UPDATE planillas
        SET
          eliminado = TRUE,
          eliminado_en = NOW(),
          eliminado_por = $1
        WHERE id_planilla = $2
        RETURNING
          id_planilla,
          id_calle,
          eliminado,
          eliminado_en,
          eliminado_por
        `,
        [req.usuario.id_usuario, id_planilla]
      );

      await pool.query(
        `
        INSERT INTO historial_cambios (
          entidad,
          id_entidad,
          accion,
          valor_anterior,
          valor_nuevo,
          realizado_por
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [
          "planilla",
          id_planilla,
          "eliminar_papelera",
          JSON.stringify(actual),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${actual.id_obra}`).emit("planilla_eliminada", {
        id_obra: actual.id_obra,
        id_calle: actual.id_calle,
        id_planilla,
      });

      return res.json({
        ok: true,
        message: "Planilla enviada a papelera correctamente.",
        planilla: result.rows[0],
      });
    } catch (error) {
      console.error("Error eliminando planilla:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno eliminando planilla.",
      });
    }
  }
);

/**
 * Obtener estadísticas de una planilla.
 * Incluye avance total, comparativas, resumen de máquinas y trabajadores.
 */
router.get("/planillas/:id_planilla/estadisticas", authMiddleware, async (req, res) => {
  try {
    const { id_planilla } = req.params;

    const planillaResult = await pool.query(
      `
      SELECT
        p.id_planilla,
        p.id_calle,
        c.id_obra,
        p.meta_esperada,
        ROUND((p.meta_esperada / p.dias_laborales_considerados), 2) AS avance_esperado_diario,
        p.dias_laborales_considerados,
        p.descripcion,
        u.nombre AS unidad,
        t.nombre AS tarea,
        o.estado AS estado_obra
      FROM planillas p
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN obras o
        ON o.id_obra = c.id_obra
      INNER JOIN unidades_medida u
        ON u.id_unidad = p.id_unidad
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      WHERE p.id_planilla = $1
        AND p.eliminado = FALSE
        AND c.eliminado = FALSE
      LIMIT 1
      `,
      [id_planilla]
    );

    if (planillaResult.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada.",
      });
    }

    const planilla = planillaResult.rows[0];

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

    // Obtener avance total
    const avanceResult = await pool.query(
      `
      SELECT
        COALESCE(SUM(avance_dia), 0) as avance_total,
        COALESCE(SUM(m3_transportados), 0) as m3_transportados_total,
        COUNT(*) as registros_normales
      FROM registros_diarios
      WHERE id_planilla = $1
        AND tipo_registro = 'normal'
        AND eliminado = FALSE
      `,
      [id_planilla]
    );

    const avanceTotal = Number(avanceResult.rows[0].avance_total || 0);
    const m3TransportadosTotal = Number(avanceResult.rows[0].m3_transportados_total || 0);
    const registrosNormales = Number(avanceResult.rows[0].registros_normales || 0);

    // Obtener resumen de máquinas
    const maquinariasResult = await pool.query(
      `
      SELECT
        m.id_maquinaria,
        m.nombre,
        m.patente,
        COALESCE(SUM(um.horas_trabajadas), 0) as horas_totales,
        COALESCE(SUM(um.combustible_litros), 0) as combustible_litros
      FROM uso_maquinaria um
      INNER JOIN maquinarias m
        ON m.id_maquinaria = um.id_maquinaria
      INNER JOIN registros_diarios r
        ON r.id_registro = um.id_registro
      WHERE r.id_planilla = $1
        AND r.eliminado = FALSE
      GROUP BY m.id_maquinaria, m.nombre, m.patente
      ORDER BY horas_totales DESC, m.nombre ASC
      `,
      [id_planilla]
    );

    // Obtener resumen de trabajadores
    const trabajadoresResult = await pool.query(
      `
      SELECT
        t.id_trabajador,
        t.nombre,
        t.apellido,
        o.nombre AS oficio,
        COALESCE(SUM(ut.horas_trabajadas), 0) as horas_totales
      FROM uso_trabajador ut
      INNER JOIN trabajadores_obra t
        ON t.id_trabajador = ut.id_trabajador
      INNER JOIN oficios o
        ON o.id_oficio = t.id_oficio
      INNER JOIN registros_diarios r
        ON r.id_registro = ut.id_registro
      WHERE r.id_planilla = $1
        AND r.eliminado = FALSE
      GROUP BY t.id_trabajador, t.nombre, t.apellido, o.nombre
      ORDER BY horas_totales DESC, t.nombre ASC, t.apellido ASC
      `,
      [id_planilla]
    );

    // Calcular comparativas
    const metaEsperada = Number(planilla.meta_esperada);
    const diferencia = avanceTotal - metaEsperada;
    const porcentajeAvance =
      metaEsperada > 0 ? ((avanceTotal / metaEsperada) * 100).toFixed(2) : 0;

    return res.json({
      ok: true,
      estadisticas: {
        avanceTotal,
        metaEsperada,
        diferencia,
        porcentajeAvance: Number(porcentajeAvance),
        registrosNormales,
        esperadoDiario: Number(planilla.avance_esperado_diario),
        diasLaborales: Number(planilla.dias_laborales_considerados),
        unidad: planilla.unidad,
        m3TransportadosTotal,
      },
      maquinarias: maquinariasResult.rows.map((m) => ({
        id_maquinaria: m.id_maquinaria,
        nombre: m.nombre,
        patente: m.patente,
        horas_totales: Number(m.horas_totales),
        combustible_litros: Number(m.combustible_litros),
      })),
      trabajadores: trabajadoresResult.rows.map((t) => ({
        id_trabajador: t.id_trabajador,
        nombre: t.nombre,
        apellido: t.apellido,
        oficio: t.oficio,
        horas_totales: Number(t.horas_totales),
      })),
    });
  } catch (error) {
    console.error("Error obteniendo estadísticas de planilla:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno obteniendo estadísticas.",
    });
  }
});

module.exports = router;
