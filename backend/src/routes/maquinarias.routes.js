const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { getObraConAcceso, obraPermiteEdicion } = require("../services/obras.service");

const router = express.Router();

function normalizarPatente(valor) {
  if (!valor || !String(valor).trim()) return null;
  const limpia = String(valor)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);

  if (limpia.length !== 6) {
    const error = new Error("La patente debe tener exactamente 6 caracteres.");
    error.statusCode = 400;
    throw error;
  }

  return limpia.match(/.{1,2}/g).join("-");
}

/**
 * Crear maquinaria en la organización.
 * Solo admin.
 */
router.post("/", authMiddleware, requireRoles("admin"), async (req, res) => {
  try {
    const { nombre, patente } = req.body;
    const { id_organizacion } = req.usuario;

    if (!id_organizacion) {
      return res.status(400).json({
        ok: false,
        message: "El usuario no pertenece a una organización.",
      });
    }

    if (!nombre || !nombre.trim()) {
      return res.status(400).json({
        ok: false,
        message: "El nombre de la maquinaria es obligatorio.",
      });
    }

    const result = await pool.query(
      `
        INSERT INTO maquinarias (
          id_organizacion,
          nombre,
          patente,
          estado
        )
        VALUES ($1, $2, $3, 'activa')
        RETURNING
          id_maquinaria,
          id_organizacion,
          nombre,
          patente,
          estado,
          fecha_creacion
        `,
      [
        id_organizacion,
        nombre.trim(),
        normalizarPatente(patente),
      ]
    );

    return res.status(201).json({
      ok: true,
      message: "Maquinaria creada correctamente.",
      maquinaria: result.rows[0],
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        ok: false,
        message: error.message,
      });
    }

    if (error.code === "23505") {
      return res.status(409).json({
        ok: false,
        message: "Ya existe una maquinaria con esa patente en la organización.",
      });
    }

    console.error("Error creando maquinaria:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno creando maquinaria.",
    });
  }
});

/**
 * Listar maquinaria de la organización.
 * Admin ve todas.
 * Supervisor/lector no usan este listado global normalmente.
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const { id_organizacion, rol } = req.usuario;
    const { buscar, incluir_inactivas } = req.query;

    if (rol === "superadmin") {
      return res.status(403).json({
        ok: false,
        message: "El superadmin no consulta maquinaria desde este módulo.",
      });
    }

    if (!id_organizacion) {
      return res.status(400).json({
        ok: false,
        message: "El usuario no pertenece a una organización.",
      });
    }

    const params = [id_organizacion];
    let where = "WHERE id_organizacion = $1";

    if (incluir_inactivas !== "true") {
      where += " AND estado = 'activa'";
    }

    if (buscar && buscar.trim()) {
      params.push(`%${buscar.trim()}%`);
      where += ` AND (nombre ILIKE $${params.length} OR patente ILIKE $${params.length})`;
    }

    const result = await pool.query(
      `
      SELECT
        id_maquinaria,
        id_organizacion,
        nombre,
        patente,
        estado,
        fecha_creacion
      FROM maquinarias
      ${where}
      ORDER BY nombre ASC, patente ASC
      `,
      params
    );

    return res.json({
      ok: true,
      maquinarias: result.rows,
    });
  } catch (error) {
    console.error("Error listando maquinaria:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando maquinaria.",
    });
  }
});

/**
 * Actualizar maquinaria.
 * Solo admin.
 */
router.put(
  "/:id_maquinaria",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
  try {
    const { id_maquinaria } = req.params;
    const { nombre, patente } = req.body;
    const { id_organizacion } = req.usuario;

    if (!nombre || !nombre.trim()) {
      return res.status(400).json({
        ok: false,
        message: "El nombre de la maquinaria es obligatorio.",
      });
    }

    const actualResult = await pool.query(
      `
        SELECT id_maquinaria, nombre, patente, estado
        FROM maquinarias
        WHERE id_maquinaria = $1
          AND id_organizacion = $2
        LIMIT 1
        `,
      [id_maquinaria, id_organizacion]
    );

    if (actualResult.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Maquinaria no encontrada.",
      });
    }

    const actual = actualResult.rows[0];

    const result = await pool.query(
      `
        UPDATE maquinarias
        SET
          nombre = $1,
          patente = $2
        WHERE id_maquinaria = $3
          AND id_organizacion = $4
        RETURNING
          id_maquinaria,
          id_organizacion,
          nombre,
          patente,
          estado,
          fecha_creacion
        `,
      [
        nombre.trim(),
        normalizarPatente(patente),
        id_maquinaria,
        id_organizacion,
      ]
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
        "maquinaria",
        id_maquinaria,
        "actualizar",
        JSON.stringify(actual),
        JSON.stringify(result.rows[0]),
        req.usuario.id_usuario,
      ]
    );

    return res.json({
      ok: true,
      message: "Maquinaria actualizada correctamente.",
      maquinaria: result.rows[0],
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        ok: false,
        message: error.message,
      });
    }

    if (error.code === "23505") {
      return res.status(409).json({
        ok: false,
        message: "Ya existe una maquinaria con esa patente en la organización.",
      });
    }

    console.error("Error actualizando maquinaria:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno actualizando maquinaria.",
    });
  }
  }
);

/**
 * Activar o inactivar maquinaria.
 * Solo admin.
 */
router.patch(
  "/:id_maquinaria/estado",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_maquinaria } = req.params;
      const { estado } = req.body;
      const { id_organizacion } = req.usuario;

      const estadosPermitidos = ["activa", "inactiva"];

      if (!estadosPermitidos.includes(estado)) {
        return res.status(400).json({
          ok: false,
          message: "Estado inválido.",
        });
      }

      const result = await pool.query(
        `
        UPDATE maquinarias
        SET estado = $1
        WHERE id_maquinaria = $2
          AND id_organizacion = $3
        RETURNING
          id_maquinaria,
          id_organizacion,
          nombre,
          patente,
          estado,
          fecha_creacion
        `,
        [estado, id_maquinaria, id_organizacion]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Maquinaria no encontrada.",
        });
      }

      await pool.query(
        `
        INSERT INTO historial_cambios (
          entidad,
          id_entidad,
          accion,
          valor_nuevo,
          realizado_por
        )
        VALUES ($1, $2, $3, $4, $5)
        `,
        [
          "maquinaria",
          id_maquinaria,
          "cambiar_estado",
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      return res.json({
        ok: true,
        message: "Estado de maquinaria actualizado.",
        maquinaria: result.rows[0],
      });
    } catch (error) {
      console.error("Error cambiando estado de maquinaria:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno cambiando estado de maquinaria.",
      });
    }
  }
);

/**
 * Asignar maquinaria a una obra.
 * Solo admin.
 */
router.post(
  "/:id_maquinaria/obras/:id_obra",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_maquinaria, id_obra } = req.params;
      const { id_organizacion } = req.usuario;

      const maquinariaResult = await pool.query(
        `
        SELECT id_maquinaria, estado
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

      if (maquinariaResult.rows[0].estado !== "activa") {
        return res.status(400).json({
          ok: false,
          message: "No puedes asignar una maquinaria inactiva.",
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
          message: "No puedes asignar maquinaria a una obra que no está activa.",
        });
      }

      await pool.query(
        `
        INSERT INTO maquinaria_obra (id_maquinaria, id_obra)
        VALUES ($1, $2)
        ON CONFLICT (id_maquinaria, id_obra) DO NOTHING
        `,
        [id_maquinaria, id_obra]
      );

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("maquinaria_asignada", {
        id_obra,
        id_maquinaria,
      });

      return res.json({
        ok: true,
        message: "Maquinaria asignada a la obra correctamente.",
      });
    } catch (error) {
      console.error("Error asignando maquinaria a obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno asignando maquinaria a obra.",
      });
    }
  }
);

/**
 * Quitar maquinaria de una obra.
 * Solo admin.
 */
router.delete(
  "/:id_maquinaria/obras/:id_obra",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_maquinaria, id_obra } = req.params;
      const { id_organizacion } = req.usuario;

      const result = await pool.query(
        `
        DELETE FROM maquinaria_obra mo
        USING maquinarias m, obras o
        WHERE mo.id_maquinaria = m.id_maquinaria
          AND mo.id_obra = o.id_obra
          AND mo.id_maquinaria = $1
          AND mo.id_obra = $2
          AND m.id_organizacion = $3
          AND o.id_organizacion = $3
        RETURNING mo.id_maquinaria, mo.id_obra
        `,
        [id_maquinaria, id_obra, id_organizacion]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Asignación no encontrada.",
        });
      }

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("maquinaria_desasignada", {
        id_obra,
        id_maquinaria,
      });

      return res.json({
        ok: true,
        message: "Maquinaria quitada de la obra correctamente.",
      });
    } catch (error) {
      console.error("Error quitando maquinaria de obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno quitando maquinaria de obra.",
      });
    }
  }
);

/**
 * Listar maquinaria asignada a una obra.
 * Admin, supervisor y lector pueden ver si tienen acceso a la obra.
 */
router.get("/obras/:id_obra", authMiddleware, async (req, res) => {
  try {
    const { id_obra } = req.params;
    const { buscar } = req.query;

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
    let extraWhere = "";

    if (buscar && buscar.trim()) {
      params.push(`%${buscar.trim()}%`);
      extraWhere = `AND (m.nombre ILIKE $${params.length} OR m.patente ILIKE $${params.length})`;
    }

    const result = await pool.query(
      `
      SELECT
        m.id_maquinaria,
        m.id_organizacion,
        m.nombre,
        m.patente,
        m.estado,
        m.fecha_creacion
      FROM maquinarias m
      INNER JOIN maquinaria_obra mo
        ON mo.id_maquinaria = m.id_maquinaria
      WHERE mo.id_obra = $1
        AND m.estado = 'activa'
        ${extraWhere}
      ORDER BY m.nombre ASC, m.patente ASC
      `,
      params
    );

    return res.json({
      ok: true,
      obra,
      maquinarias: result.rows,
    });
  } catch (error) {
    console.error("Error listando maquinaria de obra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando maquinaria de obra.",
    });
  }
});

/**
 * Crear maquinaria rápidamente desde una obra y asignarla automáticamente.
 * Admin y supervisor.
 */
router.post(
  "/obras/:id_obra/quick",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { id_obra } = req.params;
      const { nombre, patente } = req.body;

      if (!nombre || !nombre.trim()) {
        return res.status(400).json({
          ok: false,
          message: "El nombre de la maquinaria es obligatorio.",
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
          message: "No puedes agregar maquinaria a una obra que no está activa.",
        });
      }

      const patenteNormalizada = normalizarPatente(patente);

      await client.query("BEGIN");

      let maquinaria;

      if (patenteNormalizada) {
        const existente = await client.query(
          `
          SELECT
            id_maquinaria,
            id_organizacion,
            nombre,
            patente,
            estado,
            fecha_creacion
          FROM maquinarias
          WHERE id_organizacion = $1
            AND patente = $2
          LIMIT 1
          `,
          [obra.id_organizacion, patenteNormalizada]
        );

        if (existente.rows.length > 0) {
          maquinaria = existente.rows[0];

          if (maquinaria.estado !== "activa") {
            await client.query("ROLLBACK");
            return res.status(400).json({
              ok: false,
              message: "La maquinaria existe, pero está inactiva.",
            });
          }
        }
      }

      if (!maquinaria) {
        const creada = await client.query(
          `
          INSERT INTO maquinarias (
            id_organizacion,
            nombre,
            patente,
            estado
          )
          VALUES ($1, $2, $3, 'activa')
          RETURNING
            id_maquinaria,
            id_organizacion,
            nombre,
            patente,
            estado,
            fecha_creacion
          `,
          [obra.id_organizacion, nombre.trim(), patenteNormalizada]
        );

        maquinaria = creada.rows[0];
      }

      await client.query(
        `
        INSERT INTO maquinaria_obra (id_maquinaria, id_obra)
        VALUES ($1, $2)
        ON CONFLICT (id_maquinaria, id_obra) DO NOTHING
        `,
        [maquinaria.id_maquinaria, id_obra]
      );

      await client.query("COMMIT");

      const io = req.app.get("io");
      io.to(`obra_${id_obra}`).emit("maquinaria_asignada", {
        id_obra,
        id_maquinaria: maquinaria.id_maquinaria,
      });

      return res.status(201).json({
        ok: true,
        message: "Maquinaria creada/asignada correctamente.",
        maquinaria,
      });
    } catch (error) {
      await client.query("ROLLBACK");

      if (error.statusCode) {
        return res.status(error.statusCode).json({
          ok: false,
          message: error.message,
        });
      }

      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe una maquinaria con esa patente.",
        });
      }

      console.error("Error creando maquinaria rápida:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno creando maquinaria rápida.",
      });
    } finally {
      client.release();
    }
  }
);

/**
 * Calendario de uso de una maquinaria dentro de una obra.
 * Marca los días trabajados y expone observaciones propias del uso de maquinaria.
 */
router.get("/:id_maquinaria/calendario", authMiddleware, async (req, res) => {
  try {
    const { id_maquinaria } = req.params;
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

    const maquinariaResult = await pool.query(
      `
      SELECT
        m.id_maquinaria,
        m.id_organizacion,
        m.nombre,
        m.patente,
        m.estado
      FROM maquinarias m
      INNER JOIN maquinaria_obra mo
        ON mo.id_maquinaria = m.id_maquinaria
      WHERE m.id_maquinaria = $1
        AND mo.id_obra = $2
        AND m.id_organizacion = $3
      LIMIT 1
      `,
      [id_maquinaria, id_obra, obra.id_organizacion]
    );

    if (maquinariaResult.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Maquinaria no encontrada o no asignada a esta obra.",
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
        um.rol_en_registro,
        um.horas_trabajadas,
        um.combustible_litros,
        um.observacion,
        p.id_planilla,
        t.nombre AS tarea,
        u.nombre AS unidad,
        c.id_calle,
        c.nombre AS calle
      FROM uso_maquinaria um
      INNER JOIN registros_diarios r
        ON r.id_registro = um.id_registro
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN tareas t
        ON t.id_tarea = p.id_tarea
      INNER JOIN unidades_medida u
        ON u.id_unidad = p.id_unidad
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      WHERE um.id_maquinaria = $1
        AND c.id_obra = $2
        AND r.eliminado = FALSE
        AND p.eliminado = FALSE
        AND c.eliminado = FALSE
      ORDER BY r.fecha ASC, t.nombre ASC
      `,
      [id_maquinaria, id_obra]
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
        combustible_litros: 0,
        usos: [],
      };

      const horas = Number(uso.horas_trabajadas);
      const combustible = Number(uso.combustible_litros || 0);
      const observacion = uso.observacion?.trim() || "";

      dia.horas_totales = Number((dia.horas_totales + horas).toFixed(2));
      dia.combustible_litros = Number((dia.combustible_litros + combustible).toFixed(2));
      dia.tiene_observacion = dia.tiene_observacion || Boolean(observacion);
      dia.usos.push({
        id_registro: uso.id_registro,
        id_planilla: uso.id_planilla,
        id_calle: uso.id_calle,
        calle: uso.calle,
        tarea: uso.tarea,
        unidad: uso.unidad,
        rol_en_registro: uso.rol_en_registro,
        horas_trabajadas: horas,
        combustible_litros: uso.combustible_litros === null ? null : combustible,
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
        combustible_litros: 0,
        registros: 0,
      };

      calleResumen.horas_totales = Number(
        (calleResumen.horas_totales + horas).toFixed(2)
      );
      calleResumen.combustible_litros = Number(
        (calleResumen.combustible_litros + combustible).toFixed(2)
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
      maquinaria: maquinariaResult.rows[0],
      dias: Array.from(diasPorFecha.values()),
      resumen_calles: Array.from(callesResumen.values()).sort((a, b) =>
        a.calle.localeCompare(b.calle, "es")
      ),
      observaciones_uso: observacionesUso.sort((a, b) =>
        a.fecha.localeCompare(b.fecha)
      ),
    });
  } catch (error) {
    console.error("Error generando calendario de maquinaria:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno generando calendario de maquinaria.",
    });
  }
});

module.exports = router;
