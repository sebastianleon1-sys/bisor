const express = require("express");
const bcrypt = require("bcrypt");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { normalizeRut } = require("../utils/rut");

const router = express.Router();

/**
 * Crear organización cliente.
 * Solo superadmin.
 */
router.post(
  "/",
  authMiddleware,
  requireRoles("superadmin"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const {
        nombre_organizacion,
        rut_empresa,
        admin_nombre,
        admin_apellido,
        admin_rut,
        admin_password,
      } = req.body;

      if (!nombre_organizacion || !admin_nombre || !admin_rut || !admin_password) {
        return res.status(400).json({
          ok: false,
          message:
            "nombre_organizacion, admin_nombre, admin_rut y admin_password son obligatorios.",
        });
      }

      const adminRutNormalizado = normalizeRut(admin_rut);
      const rutEmpresaNormalizado = rut_empresa
        ? normalizeRut(rut_empresa)
        : null;

      await client.query("BEGIN");

      const rutExistente = await client.query(
        "SELECT id_usuario FROM usuarios WHERE rut = $1",
        [adminRutNormalizado]
      );

      if (rutExistente.rows.length > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          ok: false,
          message: "Ya existe un usuario con ese RUT.",
        });
      }

      const orgResult = await client.query(
        `
        INSERT INTO organizaciones (nombre, rut_empresa, estado)
        VALUES ($1, $2, 'activa')
        RETURNING id_organizacion, nombre, rut_empresa, estado
        `,
        [nombre_organizacion, rutEmpresaNormalizado]
      );

      const organizacion = orgResult.rows[0];

      const passwordHash = await bcrypt.hash(admin_password, 10);

      const userResult = await client.query(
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
        VALUES ($1, $2, $3, $4, $5, 'admin', 'activo')
        RETURNING 
          id_usuario,
          id_organizacion,
          nombre,
          apellido,
          rut,
          rol,
          estado
        `,
        [
          organizacion.id_organizacion,
          admin_nombre,
          admin_apellido || null,
          adminRutNormalizado,
          passwordHash,
        ]
      );

      const administrador = userResult.rows[0];

      await client.query("COMMIT");

      return res.status(201).json({
        ok: true,
        message: "Organización creada correctamente.",
        organizacion,
        administrador,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Error creando organización:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno creando organización.",
      });
    } finally {
      client.release();
    }
  }
);

/**
 * Listar organizaciones.
 * Solo superadmin.
 */
router.get(
  "/",
  authMiddleware,
  requireRoles("superadmin"),
  async (req, res) => {
    try {
      const result = await pool.query(
        `
        SELECT
          id_organizacion,
          nombre,
          rut_empresa,
          estado,
          fecha_creacion
        FROM organizaciones
        ORDER BY fecha_creacion DESC
        `
      );

      return res.json({
        ok: true,
        organizaciones: result.rows,
      });
    } catch (error) {
      console.error("Error listando organizaciones:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno listando organizaciones.",
      });
    }
  }
);

/**
 * Suspender organización.
 * Solo superadmin.
 */
router.patch(
  "/:id_organizacion/estado",
  authMiddleware,
  requireRoles("superadmin"),
  async (req, res) => {
    try {
      const { id_organizacion } = req.params;
      const { estado } = req.body;

      const estadosPermitidos = ["activa", "suspendida", "inactiva"];

      if (!estadosPermitidos.includes(estado)) {
        return res.status(400).json({
          ok: false,
          message: "Estado inválido.",
        });
      }

      const result = await pool.query(
        `
        UPDATE organizaciones
        SET estado = $1
        WHERE id_organizacion = $2
        RETURNING id_organizacion, nombre, rut_empresa, estado
        `,
        [estado, id_organizacion]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Organización no encontrada.",
        });
      }

      return res.json({
        ok: true,
        message: "Estado de organización actualizado.",
        organizacion: result.rows[0],
      });
    } catch (error) {
      console.error("Error actualizando organización:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno actualizando organización.",
      });
    }
  }
);

module.exports = router;