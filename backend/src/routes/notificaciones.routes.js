const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { getObraConAcceso, obraPermiteEdicion } = require("../services/obras.service");
const { normalizeRut } = require("../utils/rut");

const router = express.Router();

function emitirNotificacion(req, notificacion) {
  const io = req.app.get("io");
  if (io && notificacion?.id_usuario) {
    io.to(`usuario_${notificacion.id_usuario}`).emit("notificacion_creada", notificacion);
  }
}

async function crearNotificacion(client, req, data) {
  const result = await client.query(
    `
    INSERT INTO notificaciones (
      id_usuario,
      id_obra,
      tipo,
      titulo,
      mensaje,
      metadata
    )
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING
      id_notificacion,
      id_usuario,
      id_obra,
      tipo,
      titulo,
      mensaje,
      metadata,
      leida,
      creada_en,
      leida_en
    `,
    [
      data.id_usuario,
      data.id_obra || null,
      data.tipo,
      data.titulo,
      data.mensaje,
      JSON.stringify(data.metadata || {}),
    ]
  );

  const notificacion = result.rows[0];
  emitirNotificacion(req, notificacion);
  return notificacion;
}

function nombreTipoRecurso(tipo) {
  return tipo === "maquinaria" ? "maquinaria" : "trabajador";
}

function validarPayloadSolicitud(tipoRecurso, payload) {
  if (!["maquinaria", "trabajador"].includes(tipoRecurso)) {
    return "Tipo de recurso inválido.";
  }

  if (!payload || typeof payload !== "object") {
    return "Los datos del recurso son obligatorios.";
  }

  if (!payload.nombre || !String(payload.nombre).trim()) {
    return "El nombre del recurso es obligatorio.";
  }

  if (tipoRecurso === "trabajador" && !payload.id_oficio) {
    return "El oficio del trabajador es obligatorio.";
  }

  return "";
}

async function crearMaquinariaDesdeSolicitud(client, obra, payload) {
  const patenteNormalizada =
    payload.patente && String(payload.patente).trim()
      ? String(payload.patente).trim().toUpperCase()
      : null;

  let maquinaria = null;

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
        const error = new Error("La maquinaria existe, pero está inactiva.");
        error.statusCode = 400;
        throw error;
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
      [obra.id_organizacion, String(payload.nombre).trim(), patenteNormalizada]
    );

    maquinaria = creada.rows[0];
  }

  await client.query(
    `
    INSERT INTO maquinaria_obra (id_maquinaria, id_obra)
    VALUES ($1, $2)
    ON CONFLICT (id_maquinaria, id_obra) DO NOTHING
    `,
    [maquinaria.id_maquinaria, obra.id_obra]
  );

  return {
    id: maquinaria.id_maquinaria,
    recurso: maquinaria,
  };
}

async function crearTrabajadorDesdeSolicitud(client, obra, payload) {
  const oficioResult = await client.query(
    `
    SELECT id_oficio
    FROM oficios
    WHERE id_oficio = $1
      AND id_obra = $2
      AND activo = TRUE
    LIMIT 1
    `,
    [payload.id_oficio, obra.id_obra]
  );

  if (oficioResult.rows.length === 0) {
    const error = new Error("Oficio inválido o inactivo.");
    error.statusCode = 400;
    throw error;
  }

  const rutNormalizado = payload.rut ? normalizeRut(payload.rut) : null;

  const result = await client.query(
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
    [
      obra.id_obra,
      payload.id_oficio,
      String(payload.nombre).trim(),
      payload.apellido || null,
      rutNormalizado,
    ]
  );

  return {
    id: result.rows[0].id_trabajador,
    recurso: result.rows[0],
  };
}

router.get("/notificaciones", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `
      SELECT
        id_notificacion,
        id_usuario,
        id_obra,
        tipo,
        titulo,
        mensaje,
        metadata,
        leida,
        creada_en,
        leida_en
      FROM notificaciones
      WHERE id_usuario = $1
      ORDER BY creada_en DESC
      LIMIT 60
      `,
      [req.usuario.id_usuario]
    );

    const pendientesResult = await pool.query(
      `
      SELECT COUNT(*)::int AS total
      FROM notificaciones
      WHERE id_usuario = $1
        AND leida = FALSE
      `,
      [req.usuario.id_usuario]
    );

    return res.json({
      ok: true,
      notificaciones: result.rows,
      no_leidas: pendientesResult.rows[0]?.total || 0,
    });
  } catch (error) {
    console.error("Error listando notificaciones:", error);
    return res.status(500).json({
      ok: false,
      message: "Error interno listando notificaciones.",
    });
  }
});

router.patch("/notificaciones/:id_notificacion/leida", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `
      UPDATE notificaciones
      SET leida = TRUE,
          leida_en = NOW()
      WHERE id_notificacion = $1
        AND id_usuario = $2
      RETURNING id_notificacion
      `,
      [req.params.id_notificacion, req.usuario.id_usuario]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Notificación no encontrada.",
      });
    }

    return res.json({
      ok: true,
      message: "Notificación marcada como leída.",
    });
  } catch (error) {
    console.error("Error marcando notificación:", error);
    return res.status(500).json({
      ok: false,
      message: "Error interno marcando notificación.",
    });
  }
});

router.patch("/notificaciones/leidas", authMiddleware, async (req, res) => {
  try {
    await pool.query(
      `
      UPDATE notificaciones
      SET leida = TRUE,
          leida_en = COALESCE(leida_en, NOW())
      WHERE id_usuario = $1
        AND leida = FALSE
      `,
      [req.usuario.id_usuario]
    );

    return res.json({
      ok: true,
      message: "Notificaciones marcadas como leídas.",
    });
  } catch (error) {
    console.error("Error marcando notificaciones:", error);
    return res.status(500).json({
      ok: false,
      message: "Error interno marcando notificaciones.",
    });
  }
});

router.delete("/notificaciones/:id_notificacion", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `
      DELETE FROM notificaciones
      WHERE id_notificacion = $1
        AND id_usuario = $2
      RETURNING id_notificacion
      `,
      [req.params.id_notificacion, req.usuario.id_usuario]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Notificación no encontrada.",
      });
    }

    return res.json({
      ok: true,
      message: "Notificación eliminada.",
    });
  } catch (error) {
    console.error("Error eliminando notificación:", error);
    return res.status(500).json({
      ok: false,
      message: "Error interno eliminando notificación.",
    });
  }
});

router.delete("/notificaciones", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `
      DELETE FROM notificaciones
      WHERE id_usuario = $1
      `,
      [req.usuario.id_usuario]
    );

    return res.json({
      ok: true,
      message: "Notificaciones vaciadas.",
      total: result.rowCount,
    });
  } catch (error) {
    console.error("Error vaciando notificaciones:", error);
    return res.status(500).json({
      ok: false,
      message: "Error interno vaciando notificaciones.",
    });
  }
});

router.post(
  "/solicitudes-recursos",
  authMiddleware,
  requireRoles("supervisor"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { id_obra, tipo_recurso, payload } = req.body;
      const errorPayload = validarPayloadSolicitud(tipo_recurso, payload);

      if (errorPayload) {
        return res.status(400).json({
          ok: false,
          message: errorPayload,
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
          message: "No se pueden solicitar recursos en una obra que no está activa.",
        });
      }

      if (tipo_recurso === "trabajador") {
        const oficioResult = await pool.query(
          `
          SELECT id_oficio
          FROM oficios
          WHERE id_oficio = $1
            AND id_obra = $2
            AND activo = TRUE
          LIMIT 1
          `,
          [payload.id_oficio, id_obra]
        );

        if (oficioResult.rows.length === 0) {
          return res.status(400).json({
            ok: false,
            message: "Oficio inválido o inactivo.",
          });
        }
      }

      await client.query("BEGIN");

      const solicitudResult = await client.query(
        `
        INSERT INTO solicitudes_recursos (
          id_obra,
          id_solicitante,
          tipo_recurso,
          payload,
          estado
        )
        VALUES ($1, $2, $3, $4, 'pendiente')
        RETURNING
          id_solicitud,
          id_obra,
          id_solicitante,
          id_revisor,
          tipo_recurso,
          payload,
          estado,
          motivo_rechazo,
          id_recurso_creado,
          creado_en,
          revisado_en
        `,
        [id_obra, req.usuario.id_usuario, tipo_recurso, JSON.stringify(payload)]
      );

      const solicitud = solicitudResult.rows[0];
      const adminsResult = await client.query(
        `
        SELECT id_usuario
        FROM usuarios
        WHERE id_organizacion = $1
          AND rol = 'admin'
          AND estado = 'activo'
        `,
        [obra.id_organizacion]
      );

      for (const admin of adminsResult.rows) {
        await crearNotificacion(client, req, {
          id_usuario: admin.id_usuario,
          id_obra: obra.id_obra,
          tipo: "solicitud_recurso",
          titulo: "Nueva solicitud de recurso",
          mensaje: `${req.usuario.nombre || "Un supervisor"} solicitó crear ${nombreTipoRecurso(tipo_recurso)} en ${obra.nombre}.`,
          metadata: {
            id_solicitud: solicitud.id_solicitud,
            tipo_recurso,
          },
        });
      }

      await client.query("COMMIT");

      const io = req.app.get("io");
      if (io) {
        io.to(`obra_${obra.id_obra}`).emit("solicitud_recurso_creada", solicitud);
      }

      return res.status(201).json({
        ok: true,
        message: "Solicitud enviada al administrador.",
        solicitud,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Error creando solicitud de recurso:", error);
      return res.status(500).json({
        ok: false,
        message: "Error interno enviando solicitud.",
      });
    } finally {
      client.release();
    }
  }
);

router.get(
  "/solicitudes-recursos",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    try {
      const estado = req.query.estado || "pendiente";
      const params = [req.usuario.id_organizacion];
      let estadoWhere = "";

      if (estado !== "todas") {
        params.push(estado);
        estadoWhere = `AND sr.estado = $${params.length}`;
      }

      const result = await pool.query(
        `
        SELECT
          sr.id_solicitud,
          sr.id_obra,
          o.nombre AS obra,
          sr.id_solicitante,
          CONCAT_WS(' ', u.nombre, u.apellido) AS solicitante,
          sr.id_revisor,
          sr.tipo_recurso,
          sr.payload,
          sr.estado,
          sr.motivo_rechazo,
          sr.id_recurso_creado,
          sr.creado_en,
          sr.revisado_en
        FROM solicitudes_recursos sr
        INNER JOIN obras o
          ON o.id_obra = sr.id_obra
        INNER JOIN usuarios u
          ON u.id_usuario = sr.id_solicitante
        WHERE o.id_organizacion = $1
          ${estadoWhere}
        ORDER BY sr.creado_en DESC
        LIMIT 80
        `,
        params
      );

      return res.json({
        ok: true,
        solicitudes: result.rows,
      });
    } catch (error) {
      console.error("Error listando solicitudes:", error);
      return res.status(500).json({
        ok: false,
        message: "Error interno listando solicitudes.",
      });
    }
  }
);

router.patch(
  "/solicitudes-recursos/:id_solicitud/aprobar",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const solicitudResult = await client.query(
        `
        SELECT
          sr.*,
          o.id_organizacion,
          o.nombre AS obra_nombre,
          o.estado AS obra_estado
        FROM solicitudes_recursos sr
        INNER JOIN obras o
          ON o.id_obra = sr.id_obra
        WHERE sr.id_solicitud = $1
          AND o.id_organizacion = $2
        FOR UPDATE
        `,
        [req.params.id_solicitud, req.usuario.id_organizacion]
      );

      if (solicitudResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          ok: false,
          message: "Solicitud no encontrada.",
        });
      }

      const solicitud = solicitudResult.rows[0];

      if (solicitud.estado !== "pendiente") {
        await client.query("ROLLBACK");
        return res.status(400).json({
          ok: false,
          message: "Esta solicitud ya fue revisada.",
        });
      }

      if (!obraPermiteEdicion(solicitud.obra_estado)) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          ok: false,
          message: "No se pueden crear recursos en una obra que no está activa.",
        });
      }

      const obra = {
        id_obra: solicitud.id_obra,
        id_organizacion: solicitud.id_organizacion,
        nombre: solicitud.obra_nombre,
        estado: solicitud.obra_estado,
      };

      const creado =
        solicitud.tipo_recurso === "maquinaria"
          ? await crearMaquinariaDesdeSolicitud(client, obra, solicitud.payload)
          : await crearTrabajadorDesdeSolicitud(client, obra, solicitud.payload);

      const actualizadaResult = await client.query(
        `
        UPDATE solicitudes_recursos
        SET estado = 'aprobada',
            id_revisor = $1,
            id_recurso_creado = $2,
            revisado_en = NOW()
        WHERE id_solicitud = $3
        RETURNING
          id_solicitud,
          id_obra,
          id_solicitante,
          id_revisor,
          tipo_recurso,
          payload,
          estado,
          motivo_rechazo,
          id_recurso_creado,
          creado_en,
          revisado_en
        `,
        [req.usuario.id_usuario, creado.id, solicitud.id_solicitud]
      );

      await crearNotificacion(client, req, {
        id_usuario: solicitud.id_solicitante,
        id_obra: solicitud.id_obra,
        tipo: "solicitud_aprobada",
        titulo: "Solicitud aprobada",
        mensaje: `Se aprobó tu solicitud para crear ${nombreTipoRecurso(solicitud.tipo_recurso)} en ${solicitud.obra_nombre}.`,
        metadata: {
          id_solicitud: solicitud.id_solicitud,
          tipo_recurso: solicitud.tipo_recurso,
          id_recurso_creado: creado.id,
        },
      });

      await client.query("COMMIT");

      const io = req.app.get("io");
      if (io) {
        const evento =
          solicitud.tipo_recurso === "maquinaria"
            ? "maquinaria_asignada"
            : "trabajador_creado";
        io.to(`obra_${solicitud.id_obra}`).emit(evento, {
          id_obra: solicitud.id_obra,
          [`id_${solicitud.tipo_recurso}`]: creado.id,
          [solicitud.tipo_recurso]: creado.recurso,
        });
        io.to(`obra_${solicitud.id_obra}`).emit(
          "solicitud_recurso_actualizada",
          actualizadaResult.rows[0]
        );
      }

      return res.json({
        ok: true,
        message: "Solicitud aprobada correctamente.",
        solicitud: actualizadaResult.rows[0],
        recurso: creado.recurso,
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
          message: "Ya existe un recurso con esos datos.",
        });
      }

      console.error("Error aprobando solicitud:", error);
      return res.status(500).json({
        ok: false,
        message: "Error interno aprobando solicitud.",
      });
    } finally {
      client.release();
    }
  }
);

router.patch(
  "/solicitudes-recursos/:id_solicitud/rechazar",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { motivo_rechazo } = req.body;
      await client.query("BEGIN");

      const solicitudResult = await client.query(
        `
        SELECT
          sr.*,
          o.nombre AS obra_nombre,
          o.id_organizacion
        FROM solicitudes_recursos sr
        INNER JOIN obras o
          ON o.id_obra = sr.id_obra
        WHERE sr.id_solicitud = $1
          AND o.id_organizacion = $2
        FOR UPDATE
        `,
        [req.params.id_solicitud, req.usuario.id_organizacion]
      );

      if (solicitudResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          ok: false,
          message: "Solicitud no encontrada.",
        });
      }

      const solicitud = solicitudResult.rows[0];

      if (solicitud.estado !== "pendiente") {
        await client.query("ROLLBACK");
        return res.status(400).json({
          ok: false,
          message: "Esta solicitud ya fue revisada.",
        });
      }

      const actualizadaResult = await client.query(
        `
        UPDATE solicitudes_recursos
        SET estado = 'rechazada',
            id_revisor = $1,
            motivo_rechazo = $2,
            revisado_en = NOW()
        WHERE id_solicitud = $3
        RETURNING
          id_solicitud,
          id_obra,
          id_solicitante,
          id_revisor,
          tipo_recurso,
          payload,
          estado,
          motivo_rechazo,
          id_recurso_creado,
          creado_en,
          revisado_en
        `,
        [
          req.usuario.id_usuario,
          motivo_rechazo && String(motivo_rechazo).trim()
            ? String(motivo_rechazo).trim()
            : null,
          solicitud.id_solicitud,
        ]
      );

      await crearNotificacion(client, req, {
        id_usuario: solicitud.id_solicitante,
        id_obra: solicitud.id_obra,
        tipo: "solicitud_rechazada",
        titulo: "Solicitud rechazada",
        mensaje: `Se rechazó tu solicitud para crear ${nombreTipoRecurso(solicitud.tipo_recurso)} en ${solicitud.obra_nombre}.`,
        metadata: {
          id_solicitud: solicitud.id_solicitud,
          tipo_recurso: solicitud.tipo_recurso,
          motivo_rechazo: motivo_rechazo || null,
        },
      });

      await client.query("COMMIT");

      const io = req.app.get("io");
      if (io) {
        io.to(`obra_${solicitud.id_obra}`).emit(
          "solicitud_recurso_actualizada",
          actualizadaResult.rows[0]
        );
      }

      return res.json({
        ok: true,
        message: "Solicitud rechazada correctamente.",
        solicitud: actualizadaResult.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Error rechazando solicitud:", error);
      return res.status(500).json({
        ok: false,
        message: "Error interno rechazando solicitud.",
      });
    } finally {
      client.release();
    }
  }
);

module.exports = router;
