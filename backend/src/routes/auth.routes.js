const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const pool = require("../db/pool");
const { normalizeRut } = require("../utils/rut");

const router = express.Router();

router.post("/login", async (req, res) => {
  try {
    const { rut, password } = req.body;

    if (!rut || !password) {
      return res.status(400).json({
        ok: false,
        message: "RUT y contraseña son obligatorios.",
      });
    }

    const rutNormalizado = normalizeRut(rut);

    const result = await pool.query(
      `
      SELECT 
        id_usuario,
        id_organizacion,
        nombre,
        apellido,
        rut,
        password_hash,
        rol,
        estado
      FROM usuarios
      WHERE rut = $1
      LIMIT 1
      `,
      [rutNormalizado]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        ok: false,
        message: "Credenciales inválidas.",
      });
    }

    const usuario = result.rows[0];

    if (usuario.estado !== "activo") {
      return res.status(403).json({
        ok: false,
        message: "Usuario inactivo. Contacta al administrador.",
      });
    }

    const passwordValida = await bcrypt.compare(
      password,
      usuario.password_hash
    );

    if (!passwordValida) {
      return res.status(401).json({
        ok: false,
        message: "Credenciales inválidas.",
      });
    }

    const token = jwt.sign(
      {
        id_usuario: usuario.id_usuario,
        id_organizacion: usuario.id_organizacion,
        rut: usuario.rut,
        rol: usuario.rol,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d",
      }
    );

    return res.json({
      ok: true,
      message: "Login correcto.",
      token,
      usuario: {
        id_usuario: usuario.id_usuario,
        id_organizacion: usuario.id_organizacion,
        nombre: usuario.nombre,
        apellido: usuario.apellido,
        rut: usuario.rut,
        rol: usuario.rol,
      },
    });
  } catch (error) {
    console.error("Error en login:", error);
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor.",
    });
  }
});

module.exports = router;