const express = require("express");
const bcrypt = require("bcrypt");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { normalizeRut } = require("../utils/rut");

const router = express.Router();

/**
 * Crear usuario dentro de la organización.
 * Solo admin de organización.
 */
router.post("/", authMiddleware, requireRoles("admin"), async (req, res) => {
  try {
    const { nombre, apellido, rut, password, rol } = req.body;
    const { id_organizacion } = req.usuario;

    if (!id_organizacion) {
      return res.status(400).json({
        ok: false,
        message: "El usuario administrador no pertenece a una organización.",
      });
    }

    if (!nombre || !rut || !password || !rol) {
      return res.status(400).json({
        ok: false,
        message: "nombre, rut, password y rol son obligatorios.",
      });
    }

    const rolesPermitidos = ["oficina_tecnica", "supervisor", "carchecker", "lector"];

    if (!rolesPermitidos.includes(rol)) {
      return res.status(400).json({
        ok: false,
        message:
          "El admin solo puede crear usuarios oficina técnica, supervisor, carchecker o lector.",
      });
    }

    const rutNormalizado = normalizeRut(rut);
    const passwordHash = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `
        INSERT INTO usuarios (
          id_organizacion,
          nombre,
          apellido,
          rut,
          password_hash,
          rol,
          estado
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'activo')
        RETURNING
          id_usuario,
          id_organizacion,
          nombre,
          apellido,
          rut,
          rol,
          estado,
          fecha_creacion
        `,
      [
        id_organizacion,
        nombre.trim(),
        apellido || null,
        rutNormalizado,
        passwordHash,
        rol,
      ]
    );

    return res.status(201).json({
      ok: true,
      message: "Usuario creado correctamente.",
      usuario: result.rows[0],
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        ok: false,
        message: "Ya existe un usuario con ese RUT.",
      });
    }

    console.error("Error creando usuario:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno creando usuario.",
    });
  }
});

/**
 * Listar usuarios de la organización.
 * Solo admin.
 */
router.get("/", authMiddleware, requireRoles("admin"), async (req, res) => {
  try {
    const { id_organizacion } = req.usuario;

    const result = await pool.query(
      `
        SELECT
          id_usuario,
          id_organizacion,
          nombre,
          apellido,
          rut,
          rol,
          estado,
          fecha_creacion
        FROM usuarios
        WHERE id_organizacion = $1
          AND rol IN ('admin', 'oficina_tecnica', 'supervisor', 'carchecker', 'lector')
        ORDER BY fecha_creacion DESC
        `,
      [id_organizacion]
    );

    return res.json({
      ok: true,
      usuarios: result.rows,
    });
  } catch (error) {
    console.error("Error listando usuarios:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando usuarios.",
    });
  }
});

/**
 * Cambiar estado de usuario: activo/inactivo.
 * Solo admin.
 */
router.patch(
  "/:id_usuario/estado",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    try {
      const { id_usuario } = req.params;
      const { estado } = req.body;
      const { id_organizacion, id_usuario: adminId } = req.usuario;

      const estadosPermitidos = ["activo", "inactivo"];

      if (!estadosPermitidos.includes(estado)) {
        return res.status(400).json({
          ok: false,
          message: "Estado inválido.",
        });
      }

      if (String(id_usuario) === String(adminId)) {
        return res.status(400).json({
          ok: false,
          message: "No puedes cambiar tu propio estado.",
        });
      }

      const result = await pool.query(
        `
        UPDATE usuarios
        SET estado = $1
        WHERE id_usuario = $2
          AND id_organizacion = $3
          AND rol IN ('oficina_tecnica', 'supervisor', 'carchecker', 'lector')
        RETURNING
          id_usuario,
          id_organizacion,
          nombre,
          apellido,
          rut,
          rol,
          estado
        `,
        [estado, id_usuario, id_organizacion]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Usuario no encontrado o no editable.",
        });
      }

      return res.json({
        ok: true,
        message: "Estado de usuario actualizado.",
        usuario: result.rows[0],
      });
    } catch (error) {
      console.error("Error actualizando usuario:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno actualizando usuario.",
      });
    }
  }
);

/**
 * Cambiar rol operativo de usuario.
 * Solo admin.
 */
router.patch(
  "/:id_usuario/rol",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    try {
      const { id_usuario } = req.params;
      const { rol } = req.body;
      const { id_organizacion, id_usuario: adminId } = req.usuario;
      const rolesPermitidos = ["oficina_tecnica", "supervisor", "carchecker", "lector"];

      if (!rolesPermitidos.includes(rol)) {
        return res.status(400).json({
          ok: false,
          message:
            "El admin solo puede asignar roles oficina técnica, supervisor, carchecker o lector.",
        });
      }

      if (String(id_usuario) === String(adminId)) {
        return res.status(400).json({
          ok: false,
          message: "No puedes cambiar tu propio rol.",
        });
      }

      const result = await pool.query(
        `
        UPDATE usuarios
        SET rol = $1
        WHERE id_usuario = $2
          AND id_organizacion = $3
          AND rol IN ('oficina_tecnica', 'supervisor', 'carchecker', 'lector')
        RETURNING
          id_usuario,
          id_organizacion,
          nombre,
          apellido,
          rut,
          rol,
          estado,
          fecha_creacion
        `,
        [rol, id_usuario, id_organizacion]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Usuario no encontrado o no editable.",
        });
      }

      return res.json({
        ok: true,
        message: "Rol de usuario actualizado.",
        usuario: result.rows[0],
      });
    } catch (error) {
      console.error("Error actualizando rol de usuario:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno actualizando rol de usuario.",
      });
    }
  }
);

/**
 * Asignación masiva de usuarios a obras.
 * Solo admin.
 */
router.post("/obras/bulk", authMiddleware, requireRoles("admin"), async (req, res) => {
  const client = await pool.connect();

  try {
    const { usuarios, obras, accion = "asignar" } = req.body;
    const { id_organizacion } = req.usuario;
    const usuariosIds = [...new Set((usuarios || []).map(Number).filter(Boolean))];
    const obrasIds = [...new Set((obras || []).map(Number).filter(Boolean))];

    if (!id_organizacion) {
      return res.status(400).json({
        ok: false,
        message: "El usuario administrador no pertenece a una organización.",
      });
    }

    if (!["asignar", "quitar"].includes(accion)) {
      return res.status(400).json({
        ok: false,
        message: "Acción inválida.",
      });
    }

    if (usuariosIds.length === 0 || obrasIds.length === 0) {
      return res.status(400).json({
        ok: false,
        message: "Selecciona al menos un usuario y una obra.",
      });
    }

    await client.query("BEGIN");

    const usuariosResult = await client.query(
      `
      SELECT id_usuario
      FROM usuarios
      WHERE id_organizacion = $1
        AND ($3::text = 'quitar' OR estado = 'activo')
        AND rol IN ('oficina_tecnica', 'supervisor', 'carchecker', 'lector')
        AND id_usuario = ANY($2::bigint[])
      `,
      [id_organizacion, usuariosIds, accion]
    );
    const obrasResult = await client.query(
      `
      SELECT id_obra
      FROM obras
      WHERE id_organizacion = $1
        AND id_obra = ANY($2::bigint[])
      `,
      [id_organizacion, obrasIds]
    );
    const usuariosValidos = usuariosResult.rows.map((item) => Number(item.id_usuario));
    const obrasValidas = obrasResult.rows.map((item) => Number(item.id_obra));

    if (usuariosValidos.length !== usuariosIds.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        ok: false,
        message:
          accion === "asignar"
            ? "Hay usuarios inactivos, inexistentes o no asignables."
            : "Hay usuarios inexistentes o no asignables.",
      });
    }

    if (obrasValidas.length !== obrasIds.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        ok: false,
        message: "Hay obras inexistentes o fuera de la organización.",
      });
    }

    let result;

    if (accion === "asignar") {
      result = await client.query(
        `
        INSERT INTO usuario_obra (id_usuario, id_obra)
        SELECT u.id_usuario, o.id_obra
        FROM unnest($1::bigint[]) AS u(id_usuario)
        CROSS JOIN unnest($2::bigint[]) AS o(id_obra)
        ON CONFLICT (id_usuario, id_obra) DO NOTHING
        RETURNING id_usuario, id_obra
        `,
        [usuariosValidos, obrasValidas]
      );
    } else {
      result = await client.query(
        `
        DELETE FROM usuario_obra
        WHERE id_usuario = ANY($1::bigint[])
          AND id_obra = ANY($2::bigint[])
        RETURNING id_usuario, id_obra
        `,
        [usuariosValidos, obrasValidas]
      );
    }

    await client.query("COMMIT");

    return res.json({
      ok: true,
      message:
        accion === "asignar"
          ? "Usuarios asignados correctamente."
          : "Asignaciones quitadas correctamente.",
      total_afectadas: result.rowCount,
      total_combinaciones: usuariosValidos.length * obrasValidas.length,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Error en asignación masiva:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno procesando asignación masiva.",
    });
  } finally {
    client.release();
  }
});

/**
 * Asignar usuario a obra.
 * Solo admin.
 */
router.post(
  "/:id_usuario/obras/:id_obra",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    try {
      const { id_usuario, id_obra } = req.params;
      const { id_organizacion } = req.usuario;

      const usuarioResult = await pool.query(
        `
        SELECT id_usuario, rol, estado
        FROM usuarios
        WHERE id_usuario = $1
          AND id_organizacion = $2
          AND rol IN ('oficina_tecnica', 'supervisor', 'carchecker', 'lector')
        LIMIT 1
        `,
        [id_usuario, id_organizacion]
      );

      if (usuarioResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Usuario no encontrado o no asignable.",
        });
      }

      if (usuarioResult.rows[0].estado !== "activo") {
        return res.status(400).json({
          ok: false,
          message: "No puedes asignar obras a un usuario inactivo.",
        });
      }

      const obraResult = await pool.query(
        `
        SELECT id_obra
        FROM obras
        WHERE id_obra = $1
          AND id_organizacion = $2
        LIMIT 1
        `,
        [id_obra, id_organizacion]
      );

      if (obraResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Obra no encontrada.",
        });
      }

      await pool.query(
        `
        INSERT INTO usuario_obra (id_usuario, id_obra)
        VALUES ($1, $2)
        ON CONFLICT (id_usuario, id_obra) DO NOTHING
        `,
        [id_usuario, id_obra]
      );

      return res.json({
        ok: true,
        message: "Usuario asignado a la obra correctamente.",
      });
    } catch (error) {
      console.error("Error asignando usuario a obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno asignando usuario a obra.",
      });
    }
  }
);

/**
 * Quitar usuario de obra.
 * Solo admin.
 */
router.delete(
  "/:id_usuario/obras/:id_obra",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    try {
      const { id_usuario, id_obra } = req.params;
      const { id_organizacion } = req.usuario;

      const result = await pool.query(
        `
        DELETE FROM usuario_obra uo
        USING usuarios u, obras o
        WHERE uo.id_usuario = u.id_usuario
          AND uo.id_obra = o.id_obra
          AND uo.id_usuario = $1
          AND uo.id_obra = $2
          AND u.id_organizacion = $3
          AND o.id_organizacion = $3
        RETURNING uo.id_usuario, uo.id_obra
        `,
        [id_usuario, id_obra, id_organizacion]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Asignación no encontrada.",
        });
      }

      return res.json({
        ok: true,
        message: "Usuario quitado de la obra correctamente.",
      });
    } catch (error) {
      console.error("Error quitando usuario de obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno quitando usuario de obra.",
      });
    }
  }
);

/**
 * Ver obras asignadas a un usuario.
 * Solo admin.
 */
router.get(
  "/:id_usuario/obras",
  authMiddleware,
  requireRoles("admin"),
  async (req, res) => {
    try {
      const { id_usuario } = req.params;
      const { id_organizacion } = req.usuario;

      const result = await pool.query(
        `
        SELECT
          o.id_obra,
          o.nombre,
          o.descripcion,
          o.estado,
          o.fecha_creacion
        FROM obras o
        INNER JOIN usuario_obra uo
          ON uo.id_obra = o.id_obra
        INNER JOIN usuarios u
          ON u.id_usuario = uo.id_usuario
        WHERE u.id_usuario = $1
          AND u.id_organizacion = $2
          AND o.id_organizacion = $2
        ORDER BY o.fecha_creacion DESC
        `,
        [id_usuario, id_organizacion]
      );

      return res.json({
        ok: true,
        obras: result.rows,
      });
    } catch (error) {
      console.error("Error listando obras de usuario:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno listando obras de usuario.",
      });
    }
  }
);

module.exports = router;
