const bcrypt = require("bcrypt");
const pool = require("./pool");
const { normalizeRut } = require("../utils/rut");

async function createSuperadmin() {
  try {
    const nombre = "Super";
    const apellido = "Admin";
    const rut = normalizeRut("11111111-1");
    const password = "admin123";

    const existing = await pool.query(
      "SELECT id_usuario FROM usuarios WHERE rut = $1",
      [rut]
    );

    if (existing.rows.length > 0) {
      console.log("El superadmin ya existe.");
      process.exit(0);
    }

    const passwordHash = await bcrypt.hash(password, 10);

    await pool.query(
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
      VALUES (NULL, $1, $2, $3, $4, 'superadmin', 'activo')
      `,
      [nombre, apellido, rut, passwordHash]
    );

    console.log("Superadmin creado correctamente.");
    console.log("RUT: 11111111-1");
    console.log("Contraseña: admin123");
    process.exit(0);
  } catch (error) {
    console.error("Error creando superadmin:", error);
    process.exit(1);
  }
}

createSuperadmin();