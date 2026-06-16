const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { normalizeRut } = require("../utils/rut");
const { getObraConAcceso, obraPermiteEdicion } = require("../services/obras.service");

const router = express.Router();

/**
 * Crear trabajador dentro de una obra.
 * Admin y supervisor.
 */
router.post(
  "/obras/:id_obra/trabajadores",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_obra } = req.params;
      const { nombre, apellido, rut, id_oficio } = req.body;

      if (!nombre || !nombre.trim()) {
        return res.status(400).json({
          ok: false,
          message: "El nombre del trabajador es obligatorio.",
        });
      }

      if (!id_oficio) {
        return res.status(400).json({
          ok: false,
          message: "El oficio del trabajador es obligatorio.",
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

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se pueden crear trabajadores en una obra que no está activa.",
        });
      }

      const oficioResult = await pool.query(
        `
        SELECT id_oficio
        FROM oficios
        WHERE id_oficio = $1
          AND id_obra = $2
          AND activo = TRUE
        LIMIT 1
        `,
        [id_oficio, id_obra]
      );

      if (oficioResult.rows.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "Oficio inválido o inactivo.",
        });
      }

      const rutNormalizado = rut ? normalizeRut(rut) : null;

      const result = await pool.query(
        `
        INSERT INTO trabajadores_obra (
          id_obra,
          id_oficio,
          nombre,
          apellido,
          rut,
          estado
        )
        VALUES ($1, $2, $3, $4, $5, 'activo')
        RETURNING
          id_trabajador,
          id_obra,
          id_oficio,
          nombre,
          apellido,
          rut,
          estado,
          fecha_creacion
        `,
        [id_obra, id_oficio, nombre.trim(), apellido || null, rutNormalizado]
      );

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("trabajador_creado", {
        id_obra,
        trabajador: result.rows[0],
      });

      return res.status(201).json({
        ok: true,
        message: "Trabajador creado correctamente.",
        trabajador: result.rows[0],
      });
    } catch (error) {
      console.error("Error creando trabajador:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno creando trabajador.",
      });
    }
  }
);

/**
 * Listar trabajadores de una obra.
 * Admin, supervisor y lector si tienen acceso.
 */
router.get("/obras/:id_obra/trabajadores", authMiddleware, async (req, res) => {
  try {
    const { id_obra } = req.params;
    const { buscar, incluir_inactivos } = req.query;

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

    const params = [id_obra];
    let where = `
      WHERE t.id_obra = $1
    `;

    if (incluir_inactivos !== "true") {
      where += " AND t.estado = 'activo'";
    }

    if (buscar && buscar.trim()) {
      params.push(`%${buscar.trim()}%`);
      where += `
        AND (
          t.nombre ILIKE $${params.length}
          OR t.apellido ILIKE $${params.length}
          OR t.rut ILIKE $${params.length}
          OR o.nombre ILIKE $${params.length}
        )
      `;
    }

    const result = await pool.query(
      `
      SELECT
        t.id_trabajador,
        t.id_obra,
        t.id_oficio,
        o.nombre AS oficio,
        t.nombre,
        t.apellido,
        t.rut,
        t.estado,
        t.fecha_creacion
      FROM trabajadores_obra t
      INNER JOIN oficios o
        ON o.id_oficio = t.id_oficio
      ${where}
      ORDER BY t.nombre ASC, t.apellido ASC
      `,
      params
    );

    return res.json({
      ok: true,
      obra,
      trabajadores: result.rows,
    });
  } catch (error) {
    console.error("Error listando trabajadores:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando trabajadores.",
    });
  }
});

/**
 * Obtener trabajador específico.
 */
router.get("/trabajadores/:id_trabajador", authMiddleware, async (req, res) => {
  try {
    const { id_trabajador } = req.params;

    const trabajadorResult = await pool.query(
      `
      SELECT
        t.id_trabajador,
        t.id_obra,
        t.id_oficio,
        o.nombre AS oficio,
        t.nombre,
        t.apellido,
        t.rut,
        t.estado,
        t.fecha_creacion
      FROM trabajadores_obra t
      INNER JOIN oficios o
        ON o.id_oficio = t.id_oficio
      WHERE t.id_trabajador = $1
      LIMIT 1
      `,
      [id_trabajador]
    );

    if (trabajadorResult.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Trabajador no encontrado.",
      });
    }

    const trabajador = trabajadorResult.rows[0];

    const obra = await getObraConAcceso({
      idObra: trabajador.id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Trabajador no encontrado o sin acceso.",
      });
    }

    return res.json({
      ok: true,
      trabajador,
    });
  } catch (error) {
    console.error("Error obteniendo trabajador:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno obteniendo trabajador.",
    });
  }
});

/**
 * Editar trabajador.
 * Admin y supervisor.
 */
router.put(
  "/trabajadores/:id_trabajador",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_trabajador } = req.params;
      const { nombre, apellido, rut, id_oficio } = req.body;

      if (!nombre || !nombre.trim()) {
        return res.status(400).json({
          ok: false,
          message: "El nombre del trabajador es obligatorio.",
        });
      }

      if (!id_oficio) {
        return res.status(400).json({
          ok: false,
          message: "El oficio del trabajador es obligatorio.",
        });
      }

      const actualResult = await pool.query(
        `
        SELECT
          id_trabajador,
          id_obra,
          id_oficio,
          nombre,
          apellido,
          rut,
          estado
        FROM trabajadores_obra
        WHERE id_trabajador = $1
        LIMIT 1
        `,
        [id_trabajador]
      );

      if (actualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Trabajador no encontrado.",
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
          message: "Trabajador no encontrado o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede editar un trabajador de una obra que no está activa.",
        });
      }

      const oficioResult = await pool.query(
        `
        SELECT id_oficio
        FROM oficios
        WHERE id_oficio = $1
          AND id_obra = $2
          AND activo = TRUE
        LIMIT 1
        `,
        [id_oficio, actual.id_obra]
      );

      if (oficioResult.rows.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "Oficio inválido o inactivo.",
        });
      }

      const rutNormalizado = rut ? normalizeRut(rut) : null;

      const result = await pool.query(
        `
        UPDATE trabajadores_obra
        SET
          nombre = $1,
          apellido = $2,
          rut = $3,
          id_oficio = $4
        WHERE id_trabajador = $5
        RETURNING
          id_trabajador,
          id_obra,
          id_oficio,
          nombre,
          apellido,
          rut,
          estado,
          fecha_creacion
        `,
        [nombre.trim(), apellido || null, rutNormalizado, id_oficio, id_trabajador]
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
          "trabajador_obra",
          id_trabajador,
          "actualizar",
          JSON.stringify(actual),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${actual.id_obra}`).emit("trabajador_actualizado", {
        id_obra: actual.id_obra,
        trabajador: result.rows[0],
      });

      return res.json({
        ok: true,
        message: "Trabajador actualizado correctamente.",
        trabajador: result.rows[0],
      });
    } catch (error) {
      console.error("Error editando trabajador:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno editando trabajador.",
      });
    }
  }
);

/**
 * Activar/inactivar trabajador.
 * Admin y supervisor.
 */
router.patch(
  "/trabajadores/:id_trabajador/estado",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_trabajador } = req.params;
      const { estado } = req.body;

      const estadosPermitidos = ["activo", "inactivo"];

      if (!estadosPermitidos.includes(estado)) {
        return res.status(400).json({
          ok: false,
          message: "Estado inválido.",
        });
      }

      const actualResult = await pool.query(
        `
        SELECT id_trabajador, id_obra, estado
        FROM trabajadores_obra
        WHERE id_trabajador = $1
        LIMIT 1
        `,
        [id_trabajador]
      );

      if (actualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Trabajador no encontrado.",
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
          message: "Trabajador no encontrado o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message:
            "No se puede cambiar el estado de un trabajador de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        UPDATE trabajadores_obra
        SET estado = $1
        WHERE id_trabajador = $2
        RETURNING
          id_trabajador,
          id_obra,
          id_oficio,
          nombre,
          apellido,
          rut,
          estado,
          fecha_creacion
        `,
        [estado, id_trabajador]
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
          "trabajador_obra",
          id_trabajador,
          "cambiar_estado",
          JSON.stringify(actual),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${actual.id_obra}`).emit("trabajador_estado_actualizado", {
        id_obra: actual.id_obra,
        trabajador: result.rows[0],
      });

      return res.json({
        ok: true,
        message: "Estado del trabajador actualizado.",
        trabajador: result.rows[0],
      });
    } catch (error) {
      console.error("Error cambiando estado de trabajador:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno cambiando estado de trabajador.",
      });
    }
  }
);

/**
 * Eliminar trabajador de una obra.
 * Solo admin.
 */
router.delete(
  "/obras/:id_obra/trabajadores/:id_trabajador",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_obra, id_trabajador } = req.params;
      const { id_organizacion } = req.usuario;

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

      const result = await pool.query(
        `
        DELETE FROM trabajadores_obra
        WHERE id_trabajador = $1
          AND id_obra = $2
        RETURNING id_trabajador, id_obra
        `,
        [id_trabajador, id_obra]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Trabajador no encontrado en esta obra.",
        });
      }

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("trabajador_eliminado", {
        id_obra,
        id_trabajador,
      });

      return res.json({
        ok: true,
        message: "Trabajador quitado de la obra correctamente.",
      });
    } catch (error) {
      console.error("Error eliminando trabajador de obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno eliminando trabajador.",
      });
    }
  }
);

/**
 * Calendario de uso de un trabajador dentro de una obra.
 * Marca los días trabajados y expone observaciones propias del uso del trabajador.
 */
router.get("/trabajadores/:id_trabajador/calendario", authMiddleware, async (req, res) => {
  try {
    const { id_trabajador } = req.params;
    const { id_obra } = req.query;

    if (!id_obra) {
      return res.status(400).json({
        ok: false,
        message: "id_obra es obligatorio.",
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

    const trabajadorResult = await pool.query(
      `
      SELECT
        t.id_trabajador,
        t.id_obra,
        t.nombre,
        t.apellido,
        t.rut,
        t.estado,
        o.nombre AS oficio
      FROM trabajadores_obra t
      INNER JOIN oficios o
        ON o.id_oficio = t.id_oficio
      WHERE t.id_trabajador = $1
        AND t.id_obra = $2
      LIMIT 1
      `,
      [id_trabajador, id_obra]
    );

    if (trabajadorResult.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Trabajador no encontrado o no pertenece a esta obra.",
      });
    }

    const usosResult = await pool.query(
      `
      SELECT
        r.id_registro,
        r.fecha,
        r.tipo_registro,
        r.avance_dia,
        r.observacion AS observacion_registro,
        ut.horas_trabajadas,
        ut.observacion,
        p.id_planilla,
        t.nombre AS tarea,
        u.nombre AS unidad,
        c.id_calle,
        c.nombre AS calle
      FROM uso_trabajador ut
      INNER JOIN registros_diarios r
        ON r.id_registro = ut.id_registro
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida u
        ON u.id_unidad = p.id_unidad
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      WHERE ut.id_trabajador = $1
        AND c.id_obra = $2
        AND r.eliminado = FALSE
        AND p.eliminado = FALSE
        AND c.eliminado = FALSE
      ORDER BY r.fecha ASC, t.nombre ASC
      `,
      [id_trabajador, id_obra]
    );

    const diasPorFecha = new Map();
    const callesResumen = new Map();
    const observacionesUso = [];

    for (const uso of usosResult.rows) {
      const fecha =
        typeof uso.fecha === "string"
          ? uso.fecha.slice(0, 10)
          : uso.fecha.toISOString().slice(0, 10);
      const dia = diasPorFecha.get(fecha) || {
        fecha,
        trabajo: true,
        tiene_observacion: false,
        horas_totales: 0,
        usos: [],
      };

      const horas = Number(uso.horas_trabajadas);
      const observacion = uso.observacion?.trim() || "";

      dia.horas_totales = Number((dia.horas_totales + horas).toFixed(2));
      dia.tiene_observacion = dia.tiene_observacion || Boolean(observacion);
      dia.usos.push({
        id_registro: uso.id_registro,
        id_planilla: uso.id_planilla,
        id_calle: uso.id_calle,
        calle: uso.calle,
        tarea: uso.tarea,
        unidad: uso.unidad,
        horas_trabajadas: horas,
        avance_dia: Number(uso.avance_dia),
        tipo_registro: uso.tipo_registro,
        observacion,
        observacion_registro: uso.observacion_registro?.trim() || "",
      });

      diasPorFecha.set(fecha, dia);

      const calleResumen = callesResumen.get(Number(uso.id_calle)) || {
        id_calle: uso.id_calle,
        calle: uso.calle,
        horas_totales: 0,
        registros: 0,
      };

      calleResumen.horas_totales = Number(
        (calleResumen.horas_totales + horas).toFixed(2)
      );
      calleResumen.registros += 1;
      callesResumen.set(Number(uso.id_calle), calleResumen);

      if (observacion) {
        observacionesUso.push({
          id_registro: uso.id_registro,
          id_planilla: uso.id_planilla,
          fecha,
          calle: uso.calle,
          tarea: uso.tarea,
          observacion,
        });
      }
    }

    return res.json({
      ok: true,
      obra,
      trabajador: trabajadorResult.rows[0],
      dias: Array.from(diasPorFecha.values()).sort((a, b) =>
        a.fecha.localeCompare(b.fecha)
      ),
      resumen_calles: Array.from(callesResumen.values()).sort(
        (a, b) => b.horas_totales - a.horas_totales
      ),
      observaciones_uso: observacionesUso.sort((a, b) =>
        b.fecha.localeCompare(a.fecha)
      ),
    });
  } catch (error) {
    console.error("Error generando calendario de trabajador:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno generando calendario de trabajador.",
    });
  }
});

module.exports = router;
