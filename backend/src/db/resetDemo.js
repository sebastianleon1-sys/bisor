const bcrypt = require("bcrypt");
const pool = require("./pool");
const { normalizeRut } = require("../utils/rut");

async function resetDemo() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(`
      TRUNCATE
        historial_cambios,
        uso_trabajador,
        uso_maquinaria,
        registros_diarios,
        planillas,
        trabajadores_obra,
        maquinaria_obra,
        maquinarias,
        usuario_obra,
        calles,
        obras,
        usuarios,
        organizaciones
      RESTART IDENTITY CASCADE
    `);

    await client.query("DELETE FROM unidades_medida");

    await client.query(`
      INSERT INTO unidades_medida (nombre, activa, predeterminada)
      VALUES
        ('m2', TRUE, TRUE),
        ('m3', TRUE, TRUE),
        ('ml', TRUE, TRUE),
        ('kg', TRUE, TRUE),
        ('pulgadas cuadradas', TRUE, TRUE),
        ('unidad', TRUE, TRUE)
    `);

    const org = await client.query(
      `
      INSERT INTO organizaciones (nombre, rut_empresa, estado)
      VALUES ($1, $2, 'activa')
      RETURNING id_organizacion, nombre
      `,
      ["Empresa Demo", normalizeRut("76543210-9")]
    );

    const passwordHash = await bcrypt.hash("admin123", 10);
    const admin = await client.query(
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
      RETURNING id_usuario, id_organizacion, nombre, apellido, rut, rol, estado
      `,
      [
        org.rows[0].id_organizacion,
        "Admin",
        "Demo",
        normalizeRut("22222222-2"),
        passwordHash,
      ]
    );

    await client.query("COMMIT");

    console.log(
      JSON.stringify(
        {
          ok: true,
          organizacion: org.rows[0],
          admin: admin.rows[0],
          unidades: ["m2", "m3", "ml", "kg", "pulgadas cuadradas", "unidad"],
        },
        null,
        2
      )
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

resetDemo().catch((error) => {
  console.error("Error reseteando base demo:", error);
  process.exit(1);
});
