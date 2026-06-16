const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { getObraConAcceso, obraPermiteEdicion } = require("../services/obras.service");

const router = express.Router();

/**
 * Crear calle dentro de una obra.
 * Admin y supervisor pueden crear.
 * Lector no.
 */
router.post(
  "/obras/:id_obra/calles",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_obra } = req.params;
      const { nombre } = req.body;

      if (!nombre || !nombre.trim()) {
        return res.status(400).json({
          ok: false,
          message: "El nombre de la calle es obligatorio.",
        });
      }

      if (nombre.trim().length > 150) {
        return res.status(400).json({
          ok: false,
          message: "El nombre de la calle no puede superar los 150 caracteres.",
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
          message: "No se pueden crear calles en una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        INSERT INTO calles (
          id_obra,
          nombre
        )
        VALUES ($1, $2)
        RETURNING
          id_calle,
          id_obra,
          nombre,
          fecha_creacion
        `,
        [id_obra, nombre.trim()]
      );

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("calle_creada", {
        id_obra,
        calle: result.rows[0],
      });

      return res.status(201).json({
        ok: true,
        message: "Calle creada correctamente.",
        calle: result.rows[0],
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe una calle con ese nombre en esta obra.",
        });
      }

      console.error("Error creando calle:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno creando calle.",
      });
    }
  }
);

/**
 * Listar calles de una obra.
 */
router.get("/obras/:id_obra/calles", authMiddleware, async (req, res) => {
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

    const result = await pool.query(
      `
      SELECT
        c.id_calle,
        c.id_obra,
        c.nombre,
        c.fecha_creacion,
        c.id_grupo,
        cg.nombre AS grupo_nombre
      FROM calles c
      LEFT JOIN calle_grupos cg
        ON cg.id_grupo = c.id_grupo
      WHERE c.id_obra = $1
        AND c.eliminado = FALSE
      ORDER BY cg.nombre NULLS FIRST, c.nombre ASC
      `,
      [id_obra]
    );

    return res.json({
      ok: true,
      obra,
      calles: result.rows,
    });
  } catch (error) {
    console.error("Error listando calles:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando calles.",
    });
  }
});

/**
 * Obtener una calle específica.
 */
router.get("/calles/:id_calle", authMiddleware, async (req, res) => {
  try {
    const { id_calle } = req.params;

    const calleResult = await pool.query(
      `
      SELECT
        c.id_calle,
        c.id_obra,
        c.nombre,
        c.fecha_creacion,
        o.estado AS estado_obra
      FROM calles c
      INNER JOIN obras o
        ON o.id_obra = c.id_obra
      WHERE c.id_calle = $1
        AND c.eliminado = FALSE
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

    return res.json({
      ok: true,
      calle,
    });
  } catch (error) {
    console.error("Error obteniendo calle:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno obteniendo calle.",
    });
  }
});

/**
 * Editar calle.
 * Admin y supervisor.
 */
router.put(
  "/calles/:id_calle",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_calle } = req.params;
      const { nombre } = req.body;

      if (!nombre || !nombre.trim()) {
        return res.status(400).json({
          ok: false,
          message: "El nombre de la calle es obligatorio.",
        });
      }

      const calleActualResult = await pool.query(
        `
        SELECT id_calle, id_obra, nombre
        FROM calles
        WHERE id_calle = $1
          AND eliminado = FALSE
        LIMIT 1
        `,
        [id_calle]
      );

      if (calleActualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Calle no encontrada.",
        });
      }

      const calleActual = calleActualResult.rows[0];

      const obra = await getObraConAcceso({
        idObra: calleActual.id_obra,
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
          message: "No se puede editar una calle de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        UPDATE calles
        SET nombre = $1
        WHERE id_calle = $2
        RETURNING
          id_calle,
          id_obra,
          nombre,
          fecha_creacion
        `,
        [nombre.trim(), id_calle]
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
          "actualizar",
          JSON.stringify(calleActual),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${calleActual.id_obra}`).emit("calle_actualizada", {
        id_obra: calleActual.id_obra,
        calle: result.rows[0],
      });

      return res.json({
        ok: true,
        message: "Calle actualizada correctamente.",
        calle: result.rows[0],
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe una calle con ese nombre en esta obra.",
        });
      }

      console.error("Error editando calle:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno editando calle.",
      });
    }
  }
);

router.post(
  "/obras/:id_obra/calles/agrupar",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { id_obra } = req.params;
      const { nombre, calles } = req.body;
      const idsCalles = Array.isArray(calles)
        ? [...new Set(calles.map(Number).filter(Number.isFinite))]
        : [];

      if (!nombre || !nombre.trim()) {
        return res.status(400).json({
          ok: false,
          message: "El nombre de la carpeta es obligatorio.",
        });
      }

      if (nombre.trim().length > 150) {
        return res.status(400).json({
          ok: false,
          message: "El nombre de la carpeta no puede superar los 150 caracteres.",
        });
      }

      if (idsCalles.length < 2) {
        return res.status(400).json({
          ok: false,
          message: "Selecciona al menos 2 calles para agrupar.",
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
          message: "No se pueden agrupar calles en una obra que no está activa.",
        });
      }

      const callesResult = await client.query(
        `
        SELECT id_calle
        FROM calles
        WHERE id_obra = $1
          AND eliminado = FALSE
          AND id_calle = ANY($2::bigint[])
        `,
        [id_obra, idsCalles]
      );

      if (callesResult.rows.length !== idsCalles.length) {
        return res.status(400).json({
          ok: false,
          message: "Una o más calles seleccionadas no pertenecen a esta obra.",
        });
      }

      await client.query("BEGIN");

      const grupoResult = await client.query(
        `
        INSERT INTO calle_grupos (id_obra, nombre)
        VALUES ($1, $2)
        ON CONFLICT (id_obra, nombre)
        DO UPDATE SET nombre = EXCLUDED.nombre
        RETURNING id_grupo, id_obra, nombre, fecha_creacion
        `,
        [id_obra, nombre.trim()]
      );

      const grupo = grupoResult.rows[0];

      const actualizadas = await client.query(
        `
        UPDATE calles
        SET id_grupo = $1
        WHERE id_obra = $2
          AND eliminado = FALSE
          AND id_calle = ANY($3::bigint[])
        RETURNING id_calle, id_obra, nombre, fecha_creacion, id_grupo
        `,
        [grupo.id_grupo, id_obra, idsCalles]
      );

      await client.query("COMMIT");

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("calles_agrupadas", {
        id_obra,
        grupo,
        calles: actualizadas.rows,
      });

      return res.status(201).json({
        ok: true,
        message: "Calles agrupadas correctamente.",
        grupo,
        calles: actualizadas.rows,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});

      console.error("Error agrupando calles:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno agrupando calles.",
      });
    } finally {
      client.release();
    }
  }
);

router.put(
  "/calles/:id_calle/grupo",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_calle } = req.params;
      const { id_grupo } = req.body;

      const calleResult = await pool.query(
        `
        SELECT id_calle, id_obra, nombre
        FROM calles
        WHERE id_calle = $1
          AND eliminado = FALSE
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
          message: "No se puede mover una calle de una obra que no está activa.",
        });
      }

      if (id_grupo) {
        const grupoResult = await pool.query(
          `
          SELECT id_grupo
          FROM calle_grupos
          WHERE id_grupo = $1
            AND id_obra = $2
          LIMIT 1
          `,
          [id_grupo, calle.id_obra]
        );

        if (grupoResult.rows.length === 0) {
          return res.status(404).json({
            ok: false,
            message: "Carpeta no encontrada para esta obra.",
          });
        }
      }

      const result = await pool.query(
        `
        UPDATE calles
        SET id_grupo = $1
        WHERE id_calle = $2
        RETURNING id_calle, id_obra, nombre, fecha_creacion, id_grupo
        `,
        [id_grupo || null, id_calle]
      );

      const io = req.app.get("io");
      io.to(`obra_${calle.id_obra}`).emit("calles_agrupadas", {
        id_obra: calle.id_obra,
        calles: result.rows,
      });

      return res.json({
        ok: true,
        message: "Calle movida correctamente.",
        calle: result.rows[0],
      });
    } catch (error) {
      console.error("Error moviendo calle:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno moviendo calle.",
      });
    }
  }
);

router.delete(
  "/obras/:id_obra/calles/grupos/:id_grupo",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { id_obra, id_grupo } = req.params;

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
          message: "No se puede eliminar una carpeta de una obra que no está activa.",
        });
      }

      const grupoResult = await client.query(
        `
        SELECT id_grupo, id_obra, nombre
        FROM calle_grupos
        WHERE id_grupo = $1
          AND id_obra = $2
        LIMIT 1
        `,
        [id_grupo, id_obra]
      );

      if (grupoResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Carpeta no encontrada.",
        });
      }

      await client.query("BEGIN");
      await client.query("UPDATE calles SET id_grupo = NULL WHERE id_grupo = $1", [
        id_grupo,
      ]);
      await client.query("DELETE FROM calle_grupos WHERE id_grupo = $1", [id_grupo]);
      await client.query("COMMIT");

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("calles_agrupadas", {
        id_obra,
        grupo_eliminado: id_grupo,
      });

      return res.json({
        ok: true,
        message: "Carpeta eliminada correctamente.",
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("Error eliminando carpeta:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno eliminando carpeta.",
      });
    } finally {
      client.release();
    }
  }
);

/**
 * Eliminar calle a papelera.
 * Admin y supervisor.
 */
router.delete(
  "/calles/:id_calle",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_calle } = req.params;

      const calleActualResult = await pool.query(
        `
        SELECT id_calle, id_obra, nombre
        FROM calles
        WHERE id_calle = $1
          AND eliminado = FALSE
        LIMIT 1
        `,
        [id_calle]
      );

      if (calleActualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Calle no encontrada.",
        });
      }

      const calleActual = calleActualResult.rows[0];

      const obra = await getObraConAcceso({
        idObra: calleActual.id_obra,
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
          message: "No se puede eliminar una calle de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        UPDATE calles
        SET
          eliminado = TRUE,
          eliminado_en = NOW(),
          eliminado_por = $1
        WHERE id_calle = $2
        RETURNING
          id_calle,
          id_obra,
          nombre,
          eliminado,
          eliminado_en,
          eliminado_por
        `,
        [req.usuario.id_usuario, id_calle]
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
          "eliminar_papelera",
          JSON.stringify(calleActual),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${calleActual.id_obra}`).emit("calle_eliminada", {
        id_obra: calleActual.id_obra,
        id_calle,
      });

      return res.json({
        ok: true,
        message: "Calle enviada a papelera correctamente.",
        calle: result.rows[0],
      });
    } catch (error) {
      console.error("Error eliminando calle:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno eliminando calle.",
      });
    }
  }
);

module.exports = router;
