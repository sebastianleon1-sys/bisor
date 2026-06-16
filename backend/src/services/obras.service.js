const pool = require("../db/pool");

async function getObraConAcceso({ idObra, usuario }) {
  const { rol, id_usuario, id_organizacion } = usuario;

  if (rol === "superadmin") {
    return null;
  }

  if (rol === "admin") {
    const result = await pool.query(
      `
      SELECT id_obra, id_organizacion, nombre, descripcion, estado
      FROM obras
      WHERE id_obra = $1
        AND id_organizacion = $2
      LIMIT 1
      `,
      [idObra, id_organizacion]
    );

    return result.rows[0] || null;
  }

  const result = await pool.query(
    `
    SELECT o.id_obra, o.id_organizacion, o.nombre, o.descripcion, o.estado
    FROM obras o
    INNER JOIN usuario_obra uo
      ON uo.id_obra = o.id_obra
    WHERE o.id_obra = $1
      AND o.id_organizacion = $2
      AND uo.id_usuario = $3
    LIMIT 1
    `,
    [idObra, id_organizacion, id_usuario]
  );

  return result.rows[0] || null;
}

function obraPermiteEdicion(estado) {
  return estado === "activa";
}

module.exports = {
  getObraConAcceso,
  obraPermiteEdicion,
};
