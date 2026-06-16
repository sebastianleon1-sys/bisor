const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { getObraConAcceso } = require("../services/obras.service");

const router = express.Router();

const catalogosPermitidos = {
  tareas: {
    tabla: "tareas",
    id: "id_tarea",
    activo: "activa",
    scopedByObra: true,
  },
  unidades: {
    tabla: "unidades_medida",
    id: "id_unidad",
    activo: "activa",
  },
  oficios: {
    tabla: "oficios",
    id: "id_oficio",
    activo: "activo",
    scopedByObra: true,
  },
};

function getCatalogoConfig(tipo) {
  return catalogosPermitidos[tipo] || null;
}

/**
 * Listar catálogo.
 * Cualquier usuario autenticado puede ver.
 */
router.get("/:tipo", authMiddleware, async (req, res) => {
  try {
    const { tipo } = req.params;
    const { incluir_inactivos, id_obra } = req.query;

    const config = getCatalogoConfig(tipo);

    if (!config) {
      return res.status(400).json({
        ok: false,
        message: "Catálogo inválido.",
      });
    }

    const mostrarInactivos = incluir_inactivos === "true";
    const params = [];
    const filtros = [];

    if (config.scopedByObra) {
      if (!id_obra) {
        return res.status(400).json({
          ok: false,
          message: "Debes indicar la obra para listar este catálogo.",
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

      params.push(id_obra);
      filtros.push(`id_obra = $${params.length}`);
    }

    if (!mostrarInactivos) {
      filtros.push(`${config.activo} = TRUE`);
    }

    const where = filtros.length > 0 ? `WHERE ${filtros.join(" AND ")}` : "";

    const result = await pool.query(
      `
      SELECT *
      FROM ${config.tabla}
      ${where}
      ORDER BY nombre ASC
      `,
      params
    );

    return res.json({
      ok: true,
      tipo,
      items: result.rows,
    });
  } catch (error) {
    console.error("Error listando catálogo:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando catálogo.",
    });
  }
});

/**
 * Crear item en catálogo.
 * Solo admin de organización.
 *
 * Nota: por ahora los catálogos son globales del sistema.
 * Más adelante, si quieres, los podemos convertir en personalizables por organización.
 */
router.post("/:tipo", authMiddleware, requireRoles("admin", "oficina_tecnica"), async (req, res) => {
  try {
    const { tipo } = req.params;
    const { nombre, id_obra } = req.body;

    const config = getCatalogoConfig(tipo);

    if (!config) {
      return res.status(400).json({
        ok: false,
        message: "Catálogo inválido.",
      });
    }

    if (!nombre || !nombre.trim()) {
      return res.status(400).json({
        ok: false,
        message: "El nombre es obligatorio.",
      });
    }

    const columnas = ["nombre"];
    const valores = [nombre.trim()];

    if (config.scopedByObra) {
      if (!id_obra) {
        return res.status(400).json({
          ok: false,
          message: "Debes indicar la obra para crear este elemento.",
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

      columnas.unshift("id_obra");
      valores.unshift(id_obra);
    }

    const result = await pool.query(
      `
        INSERT INTO ${config.tabla} (${columnas.join(", ")})
        VALUES (${valores.map((_, index) => `$${index + 1}`).join(", ")})
        RETURNING *
        `,
      valores
    );

    return res.status(201).json({
      ok: true,
      message: "Elemento creado correctamente.",
      item: result.rows[0],
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        ok: false,
        message: "Ya existe un elemento con ese nombre.",
      });
    }

    console.error("Error creando elemento de catálogo:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno creando elemento.",
    });
  }
});

/**
 * Editar item en catálogo.
 * Solo admin de organización.
 */
router.put("/:tipo/:id", authMiddleware, requireRoles("admin", "oficina_tecnica"), async (req, res) => {
  try {
    const { tipo, id } = req.params;
    const { nombre } = req.body;

    const config = getCatalogoConfig(tipo);

    if (!config) {
      return res.status(400).json({
        ok: false,
        message: "Catálogo inválido.",
      });
    }

    if (!nombre || !nombre.trim()) {
      return res.status(400).json({
        ok: false,
        message: "El nombre es obligatorio.",
      });
    }

    if (config.scopedByObra) {
      const actual = await pool.query(
        `
        SELECT id_obra
        FROM ${config.tabla}
        WHERE ${config.id} = $1
        LIMIT 1
        `,
        [id]
      );

      if (actual.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Elemento no encontrado.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: actual.rows[0].id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Elemento no encontrado o sin acceso.",
        });
      }
    }

    const result = await pool.query(
      `
        UPDATE ${config.tabla}
        SET nombre = $1
        WHERE ${config.id} = $2
        RETURNING *
        `,
      [nombre.trim(), id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Elemento no encontrado.",
      });
    }

    return res.json({
      ok: true,
      message: "Elemento actualizado correctamente.",
      item: result.rows[0],
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        ok: false,
        message: "Ya existe un elemento con ese nombre.",
      });
    }

    console.error("Error editando elemento de catálogo:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno editando elemento.",
    });
  }
});

/**
 * Activar/desactivar item.
 * Solo admin de organización.
 */
router.patch(
  "/:tipo/:id/estado",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { tipo, id } = req.params;
      const { activo } = req.body;

      const config = getCatalogoConfig(tipo);

      if (!config) {
        return res.status(400).json({
          ok: false,
          message: "Catálogo inválido.",
        });
      }

      if (typeof activo !== "boolean") {
        return res.status(400).json({
          ok: false,
          message: "El campo activo debe ser true o false.",
        });
      }

      if (config.scopedByObra) {
        const actual = await pool.query(
          `
          SELECT id_obra
          FROM ${config.tabla}
          WHERE ${config.id} = $1
          LIMIT 1
          `,
          [id]
        );

        if (actual.rows.length === 0) {
          return res.status(404).json({
            ok: false,
            message: "Elemento no encontrado.",
          });
        }

        const obra = await getObraConAcceso({
          idObra: actual.rows[0].id_obra,
          usuario: req.usuario,
        });

        if (!obra) {
          return res.status(404).json({
            ok: false,
            message: "Elemento no encontrado o sin acceso.",
          });
        }
      }

      const result = await pool.query(
        `
        UPDATE ${config.tabla}
        SET ${config.activo} = $1
        WHERE ${config.id} = $2
        RETURNING *
        `,
        [activo, id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Elemento no encontrado.",
        });
      }

      return res.json({
        ok: true,
        message: "Estado actualizado correctamente.",
        item: result.rows[0],
      });
    } catch (error) {
      console.error("Error actualizando estado de catálogo:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno actualizando estado.",
      });
    }
  }
);

/**
 * Eliminar item de catálogo.
 * Solo admin de organización.
 */
router.delete("/:tipo/:id", authMiddleware, requireRoles("admin", "oficina_tecnica"), async (req, res) => {
  try {
    const { tipo, id } = req.params;

    const config = getCatalogoConfig(tipo);

    if (!config) {
      return res.status(400).json({
        ok: false,
        message: "Catálogo inválido.",
      });
    }

    if (config.scopedByObra) {
      const actual = await pool.query(
        `
        SELECT id_obra
        FROM ${config.tabla}
        WHERE ${config.id} = $1
        LIMIT 1
        `,
        [id]
      );

      if (actual.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Elemento no encontrado.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: actual.rows[0].id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Elemento no encontrado o sin acceso.",
        });
      }
    }

    const result = await pool.query(
      `
        DELETE FROM ${config.tabla}
        WHERE ${config.id} = $1
        RETURNING *
        `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Elemento no encontrado.",
      });
    }

    return res.json({
      ok: true,
      message: "Elemento eliminado correctamente.",
    });
  } catch (error) {
    console.error("Error eliminando elemento de catálogo:", error);
    return res.status(500).json({
      ok: false,
      message: "Error interno eliminando elemento.",
    });
  }
});

module.exports = router;
