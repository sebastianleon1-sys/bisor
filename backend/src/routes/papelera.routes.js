const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { getObraConAcceso, obraPermiteEdicion } = require("../services/obras.service");

const router = express.Router();

function calcularFechaExpiracion(eliminadoEn) {
  const fecha = new Date(eliminadoEn);
  fecha.setDate(fecha.getDate() + 30);
  return fecha;
}

function estaDentroDe30Dias(eliminadoEn) {
  const expiracion = calcularFechaExpiracion(eliminadoEn);
  return new Date() <= expiracion;
}

async function purgarPapeleraExpirada(idObra) {
  await pool.query(
    `
    DELETE FROM registros_diarios r
    USING planillas p, calles c
    WHERE r.id_planilla = p.id_planilla
      AND p.id_calle = c.id_calle
      AND c.id_obra = $1
      AND r.eliminado = TRUE
      AND r.eliminado_en < NOW() - INTERVAL '30 days'
    `,
    [idObra]
  );

  await pool.query(
    `
    DELETE FROM planillas p
    USING calles c
    WHERE p.id_calle = c.id_calle
      AND c.id_obra = $1
      AND p.eliminado = TRUE
      AND p.eliminado_en < NOW() - INTERVAL '30 days'
    `,
    [idObra]
  );

  await pool.query(
    `
    DELETE FROM calles
    WHERE id_obra = $1
      AND eliminado = TRUE
      AND eliminado_en < NOW() - INTERVAL '30 days'
    `,
    [idObra]
  );
}

/**
 * Papelera de una obra.
 * Muestra calles, planillas y registros eliminados.
 */
router.get(
  "/obras/:id_obra/papelera",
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

      await purgarPapeleraExpirada(id_obra);

      const callesResult = await pool.query(
        `
      SELECT
        c.id_calle,
        c.id_obra,
        c.nombre,
        c.eliminado_en,
        c.eliminado_por,
        u.nombre AS eliminado_por_nombre,
        u.apellido AS eliminado_por_apellido
      FROM calles c
      LEFT JOIN usuarios u
        ON u.id_usuario = c.eliminado_por
      WHERE c.id_obra = $1
        AND c.eliminado = TRUE
      ORDER BY c.eliminado_en DESC
      `,
        [id_obra]
      );

      const planillasResult = await pool.query(
        `
      SELECT
        p.id_planilla,
        p.id_calle,
        c.id_obra,
        c.nombre AS calle,
        t.nombre AS tarea,
        um.nombre AS unidad,
        p.mes,
        p.anio,
        p.meta_esperada,
        p.tipo_meta,
        p.dias_laborales_considerados,
        p.eliminado_en,
        p.eliminado_por,
        u.nombre AS eliminado_por_nombre,
        u.apellido AS eliminado_por_apellido
      FROM planillas p
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida um
        ON um.id_unidad = p.id_unidad
      LEFT JOIN usuarios u
        ON u.id_usuario = p.eliminado_por
      WHERE c.id_obra = $1
        AND p.eliminado = TRUE
      ORDER BY p.eliminado_en DESC
      `,
        [id_obra]
      );

      const registrosResult = await pool.query(
        `
      SELECT
        r.id_registro,
        r.id_planilla,
        c.id_obra,
        c.nombre AS calle,
        t.nombre AS tarea,
        um.nombre AS unidad,
        p.mes,
        p.anio,
        r.fecha,
        r.tipo_registro,
        r.avance_dia,
        r.observacion,
        r.eliminado_en,
        r.eliminado_por,
        u.nombre AS eliminado_por_nombre,
        u.apellido AS eliminado_por_apellido
      FROM registros_diarios r
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida um
        ON um.id_unidad = p.id_unidad
      LEFT JOIN usuarios u
        ON u.id_usuario = r.eliminado_por
      WHERE c.id_obra = $1
        AND r.eliminado = TRUE
      ORDER BY r.eliminado_en DESC
      `,
        [id_obra]
      );

      const agregarExpiracion = (items) =>
        items.map((item) => ({
          ...item,
          recuperable_hasta: item.eliminado_en
            ? calcularFechaExpiracion(item.eliminado_en)
            : null,
          recuperable: item.eliminado_en ? estaDentroDe30Dias(item.eliminado_en) : false,
        }));

      return res.json({
        ok: true,
        obra,
        papelera: {
          calles: agregarExpiracion(callesResult.rows),
          planillas: agregarExpiracion(planillasResult.rows),
          registros: agregarExpiracion(registrosResult.rows),
        },
      });
    } catch (error) {
      console.error("Error obteniendo papelera:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno obteniendo papelera.",
      });
    }
  }
);

/**
 * Restaurar calle.
 */
router.patch(
  "/papelera/calles/:id_calle/restaurar",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_calle } = req.params;

      const calleResult = await pool.query(
        `
        SELECT id_calle, id_obra, nombre, eliminado, eliminado_en
        FROM calles
        WHERE id_calle = $1
        LIMIT 1
        `,
        [id_calle]
      );

      if (calleResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Calle no encontrada.",
        });
      }

      const calle = calleResult.rows[0];

      if (!calle.eliminado) {
        return res.status(400).json({
          ok: false,
          message: "La calle no está en papelera.",
        });
      }

      if (!estaDentroDe30Dias(calle.eliminado_en)) {
        return res.status(400).json({
          ok: false,
          message: "La calle ya superó los 30 días de recuperación.",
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
          message: "No se puede restaurar información de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        UPDATE calles
        SET
          eliminado = FALSE,
          eliminado_en = NULL,
          eliminado_por = NULL
        WHERE id_calle = $1
        RETURNING id_calle, id_obra, nombre, fecha_creacion
        `,
        [id_calle]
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
          "calle",
          id_calle,
          "restaurar",
          JSON.stringify(calle),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${calle.id_obra}`).emit("calle_restaurada", {
        id_obra: calle.id_obra,
        calle: result.rows[0],
      });

      return res.json({
        ok: true,
        message: "Calle restaurada correctamente.",
        calle: result.rows[0],
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message:
            "No se puede restaurar porque ya existe una calle activa con ese nombre en la obra.",
        });
      }

      console.error("Error restaurando calle:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno restaurando calle.",
      });
    }
  }
);

/**
 * Restaurar planilla.
 */
router.patch(
  "/papelera/planillas/:id_planilla/restaurar",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_planilla } = req.params;

      const planillaResult = await pool.query(
        `
        SELECT
          p.id_planilla,
          p.id_calle,
          p.id_tarea,
          p.mes,
          p.anio,
          p.eliminado,
          p.eliminado_en,
          c.id_obra,
          c.eliminado AS calle_eliminada
        FROM planillas p
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        WHERE p.id_planilla = $1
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

      if (!planilla.eliminado) {
        return res.status(400).json({
          ok: false,
          message: "La planilla no está en papelera.",
        });
      }

      if (planilla.calle_eliminada) {
        return res.status(400).json({
          ok: false,
          message:
            "No se puede restaurar la planilla porque su calle está en papelera. Restaura primero la calle.",
        });
      }

      if (!estaDentroDe30Dias(planilla.eliminado_en)) {
        return res.status(400).json({
          ok: false,
          message: "La planilla ya superó los 30 días de recuperación.",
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

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede restaurar información de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        UPDATE planillas
        SET
          eliminado = FALSE,
          eliminado_en = NULL,
          eliminado_por = NULL
        WHERE id_planilla = $1
        RETURNING
          id_planilla,
          id_calle,
          id_tarea,
          id_unidad,
          mes,
          anio,
          meta_esperada,
          tipo_meta,
          dias_laborales_considerados,
          fecha_creacion
        `,
        [id_planilla]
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
          "restaurar",
          JSON.stringify(planilla),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${planilla.id_obra}`).emit("planilla_restaurada", {
        id_obra: planilla.id_obra,
        id_calle: planilla.id_calle,
        planilla: result.rows[0],
      });

      return res.json({
        ok: true,
        message: "Planilla restaurada correctamente.",
        planilla: result.rows[0],
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message:
            "No se puede restaurar porque ya existe una planilla activa con esa tarea, calle, mes y año.",
        });
      }

      console.error("Error restaurando planilla:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno restaurando planilla.",
      });
    }
  }
);

/**
 * Restaurar registro diario.
 */
router.patch(
  "/papelera/registros/:id_registro/restaurar",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_registro } = req.params;

      const registroResult = await pool.query(
        `
        SELECT
          r.id_registro,
          r.id_planilla,
          r.fecha,
          r.eliminado,
          r.eliminado_en,
          p.eliminado AS planilla_eliminada,
          c.eliminado AS calle_eliminada,
          c.id_obra
        FROM registros_diarios r
        INNER JOIN planillas p
          ON p.id_planilla = r.id_planilla
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        WHERE r.id_registro = $1
        LIMIT 1
        `,
        [id_registro]
      );

      if (registroResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado.",
        });
      }

      const registro = registroResult.rows[0];

      if (!registro.eliminado) {
        return res.status(400).json({
          ok: false,
          message: "El registro no está en papelera.",
        });
      }

      if (registro.calle_eliminada) {
        return res.status(400).json({
          ok: false,
          message:
            "No se puede restaurar el registro porque su calle está en papelera. Restaura primero la calle.",
        });
      }

      if (registro.planilla_eliminada) {
        return res.status(400).json({
          ok: false,
          message:
            "No se puede restaurar el registro porque su planilla está en papelera. Restaura primero la planilla.",
        });
      }

      if (!estaDentroDe30Dias(registro.eliminado_en)) {
        return res.status(400).json({
          ok: false,
          message: "El registro ya superó los 30 días de recuperación.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: registro.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede restaurar información de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        UPDATE registros_diarios
        SET
          eliminado = FALSE,
          eliminado_en = NULL,
          eliminado_por = NULL
        WHERE id_registro = $1
        RETURNING
          id_registro,
          id_planilla,
          fecha,
          tipo_registro,
          avance_dia,
          observacion,
          creado_por,
          fecha_creacion
        `,
        [id_registro]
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
          "registro_diario",
          id_registro,
          "restaurar",
          JSON.stringify(registro),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${registro.id_obra}`).emit("registro_restaurado", {
        id_obra: registro.id_obra,
        id_planilla: registro.id_planilla,
        registro: result.rows[0],
      });

      return res.json({
        ok: true,
        message: "Registro restaurado correctamente.",
        registro: result.rows[0],
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message:
            "No se puede restaurar porque ya existe un registro activo para esa planilla y fecha.",
        });
      }

      console.error("Error restaurando registro:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno restaurando registro.",
      });
    }
  }
);

router.delete(
  "/papelera/registros/:id_registro",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_registro } = req.params;

      const registroResult = await pool.query(
        `
        SELECT
          r.*,
          c.id_obra
        FROM registros_diarios r
        INNER JOIN planillas p ON p.id_planilla = r.id_planilla
        INNER JOIN calles c ON c.id_calle = p.id_calle
        WHERE r.id_registro = $1
          AND r.eliminado = TRUE
        LIMIT 1
        `,
        [id_registro]
      );

      if (registroResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado en papelera.",
        });
      }

      const registro = registroResult.rows[0];
      const obra = await getObraConAcceso({
        idObra: registro.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado o sin acceso.",
        });
      }

      await pool.query("DELETE FROM registros_diarios WHERE id_registro = $1", [
        id_registro,
      ]);

      const io = req.app.get("io");
      io.to(`obra_${registro.id_obra}`).emit("registro_eliminado", {
        id_obra: registro.id_obra,
        id_planilla: registro.id_planilla,
        id_registro,
      });

      return res.json({
        ok: true,
        message: "Registro eliminado definitivamente.",
      });
    } catch (error) {
      console.error("Error eliminando registro de papelera:", error);
      return res.status(500).json({
        ok: false,
        message: "Error interno eliminando registro.",
      });
    }
  }
);

router.delete(
  "/obras/:id_obra/papelera",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    const client = await pool.connect();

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

      await client.query("BEGIN");
      const registros = await client.query(
        `
        DELETE FROM registros_diarios r
        USING planillas p, calles c
        WHERE r.id_planilla = p.id_planilla
          AND p.id_calle = c.id_calle
          AND c.id_obra = $1
          AND r.eliminado = TRUE
        RETURNING r.id_registro
        `,
        [id_obra]
      );
      const planillas = await client.query(
        `
        DELETE FROM planillas p
        USING calles c
        WHERE p.id_calle = c.id_calle
          AND c.id_obra = $1
          AND p.eliminado = TRUE
        RETURNING p.id_planilla
        `,
        [id_obra]
      );
      const calles = await client.query(
        `
        DELETE FROM calles
        WHERE id_obra = $1
          AND eliminado = TRUE
        RETURNING id_calle
        `,
        [id_obra]
      );
      await client.query("COMMIT");

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("papelera_vaciada", {
        id_obra,
      });

      return res.json({
        ok: true,
        message: "Papelera vaciada correctamente.",
        eliminados: {
          registros: registros.rowCount,
          planillas: planillas.rowCount,
          calles: calles.rowCount,
        },
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Error vaciando papelera:", error);
      return res.status(500).json({
        ok: false,
        message: "Error interno vaciando papelera.",
      });
    } finally {
      client.release();
    }
  }
);

module.exports = router;
