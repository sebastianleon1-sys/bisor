const express = require("express");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const { getObraConAcceso, obraPermiteEdicion } = require("../services/obras.service");

const router = express.Router();

async function getPlanillaConContexto(idPlanilla) {
  const result = await pool.query(
    `
    SELECT
      p.id_planilla,
      p.id_calle,
      p.id_tarea,
      p.id_unidad,
      p.mes,
      p.anio,
      p.meta_esperada,
      p.tipo_meta,
      p.dias_laborales_considerados,
      p.fecha_inicio,
      p.fecha_fin,
      p.descripcion,
      c.id_obra,
      c.nombre AS calle,
      o.id_organizacion,
      o.nombre AS obra,
      o.estado AS estado_obra,
      t.nombre AS tarea,
      u.nombre AS unidad
    FROM planillas p
    INNER JOIN calles c
      ON c.id_calle = p.id_calle
    INNER JOIN obras o
      ON o.id_obra = c.id_obra
    INNER JOIN tareas t
      ON t.id_tarea = p.id_tarea
    INNER JOIN unidades_medida u
      ON u.id_unidad = p.id_unidad
    WHERE p.id_planilla = $1
      AND p.eliminado = FALSE
      AND c.eliminado = FALSE
    LIMIT 1
    `,
    [idPlanilla]
  );

  return result.rows[0] || null;
}

function normalizarTextoBusqueda(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function esPlanillaTransporteBotadero(planilla) {
  const texto = normalizarTextoBusqueda(
    `${planilla?.tarea || ""} ${planilla?.descripcion || ""}`
  );

  return (
    texto.includes("transporte a botadero") ||
    texto.includes("trasnporte a botadero")
  );
}

function validarM3Transportados(valor, requerido) {
  if (valor === undefined || valor === null || valor === "") {
    return requerido
      ? {
          ok: false,
          message: "Los metros cúbicos transportados son obligatorios.",
        }
      : {
          ok: true,
          valor: null,
        };
  }

  const numero = Number(valor);

  if (Number.isNaN(numero) || numero < 0) {
    return {
      ok: false,
      message: "Los metros cúbicos transportados deben ser un número mayor o igual a 0.",
    };
  }

  return {
    ok: true,
    valor: Number(numero.toFixed(2)),
  };
}

function normalizarFechaSql(fecha) {
  if (!fecha) return null;
  if (fecha instanceof Date) {
    return new Date(fecha.toISOString().slice(0, 10) + "T00:00:00");
  }
  return new Date(`${String(fecha).slice(0, 10)}T00:00:00`);
}

function nombreUnidadMensaje(unidad) {
  const normalizada = String(unidad || "")
    .trim()
    .toLowerCase();

  const unidades = {
    m2: "metros cuadrados",
    "m²": "metros cuadrados",
    m3: "metros cúbicos",
    "m³": "metros cúbicos",
    ml: "metros lineales",
    m: "metros",
  };

  return unidades[normalizada] || unidad || "";
}

function validarFechaDentroPlanilla(fecha, planilla) {
  const date = new Date(`${fecha}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return false;
  }

  if (planilla.fecha_inicio && planilla.fecha_fin) {
    const inicio = normalizarFechaSql(planilla.fecha_inicio);
    const fin = normalizarFechaSql(planilla.fecha_fin);

    return date >= inicio && date <= fin;
  }

  return (
    date.getMonth() + 1 === Number(planilla.mes) &&
    date.getFullYear() === Number(planilla.anio)
  );
}

async function validarMaquinariasAsignadas(idObra, maquinarias = []) {
  if (!Array.isArray(maquinarias) || maquinarias.length === 0) {
    return {
      ok: true,
    };
  }

  const ids = maquinarias.map((m) => Number(m.id_maquinaria));

  const result = await pool.query(
    `
    SELECT m.id_maquinaria
    FROM maquinarias m
    INNER JOIN maquinaria_obra mo
      ON mo.id_maquinaria = m.id_maquinaria
    WHERE mo.id_obra = $1
      AND m.id_maquinaria = ANY($2::bigint[])
      AND m.estado = 'activa'
    `,
    [idObra, ids]
  );

  const idsValidos = new Set(result.rows.map((r) => Number(r.id_maquinaria)));

  const invalida = ids.find((id) => !idsValidos.has(Number(id)));

  if (invalida) {
    return {
      ok: false,
      message: "Una o más maquinarias no están activas o no están asignadas a la obra.",
    };
  }

  return {
    ok: true,
  };
}

async function validarTrabajadoresObra(idObra, trabajadores = []) {
  if (!Array.isArray(trabajadores) || trabajadores.length === 0) {
    return {
      ok: true,
    };
  }

  const ids = trabajadores.map((t) => Number(t.id_trabajador));

  const result = await pool.query(
    `
    SELECT id_trabajador
    FROM trabajadores_obra
    WHERE id_obra = $1
      AND id_trabajador = ANY($2::bigint[])
      AND estado = 'activo'
    `,
    [idObra, ids]
  );

  const idsValidos = new Set(result.rows.map((r) => Number(r.id_trabajador)));

  const invalido = ids.find((id) => !idsValidos.has(Number(id)));

  if (invalido) {
    return {
      ok: false,
      message: "Uno o más trabajadores no están activos o no pertenecen a la obra.",
    };
  }

  return {
    ok: true,
  };
}

function validarHoras(items, nombreCampo) {
  if (!Array.isArray(items)) {
    return {
      ok: false,
      message: `${nombreCampo} debe ser una lista.`,
    };
  }

  for (const item of items) {
    const horas = Number(item.horas_trabajadas);

    if (!horas || horas <= 0) {
      return {
        ok: false,
        message: `Todas las horas de ${nombreCampo} deben ser mayores a 0.`,
      };
    }
  }

  return {
    ok: true,
  };
}

function validarCombustible(items, nombreCampo) {
  if (!Array.isArray(items)) {
    return {
      ok: false,
      message: `${nombreCampo} debe ser una lista.`,
    };
  }

  for (const item of items) {
    if (
      item.combustible_litros === undefined ||
      item.combustible_litros === null ||
      item.combustible_litros === ""
    ) {
      continue;
    }

    const combustible = Number(item.combustible_litros);

    if (Number.isNaN(combustible) || combustible < 0) {
      return {
        ok: false,
        message: `El combustible de ${nombreCampo} debe ser un número mayor o igual a 0.`,
      };
    }
  }

  return {
    ok: true,
  };
}

function normalizarUsoMaquinaria(items = []) {
  return items.map((item) => ({
    id_maquinaria: Number(item.id_maquinaria),
    horas_trabajadas: Number(item.horas_trabajadas),
    combustible_litros:
      item.combustible_litros === undefined ||
      item.combustible_litros === null ||
      item.combustible_litros === ""
        ? null
        : Number(item.combustible_litros),
    observacion:
      item.observacion && String(item.observacion).trim()
        ? String(item.observacion).trim()
        : null,
  }));
}

function normalizarUsoTrabajador(items = []) {
  return items.map((item) => ({
    id_trabajador: Number(item.id_trabajador),
    horas_trabajadas: Number(item.horas_trabajadas),
    observacion:
      item.observacion && String(item.observacion).trim()
        ? String(item.observacion).trim()
        : null,
  }));
}

async function validarTotalAEjecutar({
  client,
  idPlanilla,
  totalAEjecutar,
  avanceNuevo,
  unidad,
  idRegistroExcluir = null,
}) {
  const result = await client.query(
    `
    SELECT COALESCE(SUM(avance_dia), 0) AS avance_acumulado
    FROM registros_diarios
    WHERE id_planilla = $1
      AND eliminado = FALSE
      AND tipo_registro = 'normal'
      AND ($2::bigint IS NULL OR id_registro <> $2::bigint)
    `,
    [idPlanilla, idRegistroExcluir]
  );

  const acumulado = Number(result.rows[0]?.avance_acumulado || 0);
  const total = Number(totalAEjecutar || 0);
  const nuevoAcumulado = Number((acumulado + Number(avanceNuevo || 0)).toFixed(2));
  const unidadTexto = unidad ? ` ${nombreUnidadMensaje(unidad)}` : "";
  const formatearConUnidad = (valor) =>
    `${Number(valor || 0).toLocaleString("es-CL", {
      maximumFractionDigits: 2,
    })}${unidadTexto}`;

  if (nuevoAcumulado > total) {
    return {
      ok: false,
      message:
        `Este registro supera el total a ejecutar de la planilla. ` +
        `Llevas ${formatearConUnidad(acumulado)}, ` +
        `intentas agregar ${formatearConUnidad(avanceNuevo)}, ` +
        `y el total a ejecutar es ${formatearConUnidad(total)}.`,
    };
  }

  return {
    ok: true,
  };
}

/**
 * Crear registro diario normal.
 */
router.post(
  "/planillas/:id_planilla/registros",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica", "supervisor"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { id_planilla } = req.params;
      const {
        fecha,
        largo_metros,
        ancho_metros,
        m3_transportados,
        observacion,
        maquinarias_principales,
        maquinarias_apoyo,
        trabajadores,
      } = req.body;

      if (!fecha) {
        return res.status(400).json({
          ok: false,
          message: "La fecha es obligatoria.",
        });
      }

      if (largo_metros === undefined || largo_metros === null) {
        return res.status(400).json({
          ok: false,
          message: "El largo en metros es obligatorio.",
        });
      }

      if (ancho_metros === undefined || ancho_metros === null) {
        return res.status(400).json({
          ok: false,
          message: "El ancho en metros es obligatorio.",
        });
      }

      const largoNumero = Number(largo_metros);
      const anchoNumero = Number(ancho_metros);

      if (Number.isNaN(largoNumero) || largoNumero <= 0) {
        return res.status(400).json({
          ok: false,
          message: "El largo debe ser un número mayor a 0.",
        });
      }

      if (Number.isNaN(anchoNumero) || anchoNumero <= 0) {
        return res.status(400).json({
          ok: false,
          message: "El ancho debe ser un número mayor a 0.",
        });
      }

      const avanceNumero = Number((largoNumero * anchoNumero).toFixed(2));

      const principales = Array.isArray(maquinarias_principales)
        ? maquinarias_principales
        : [];

      const planilla = await getPlanillaConContexto(id_planilla);

      if (!planilla) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: planilla.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se pueden crear registros en una obra que no está activa.",
        });
      }

      if (!validarFechaDentroPlanilla(fecha, planilla)) {
        return res.status(400).json({
          ok: false,
          message: "La fecha del registro debe estar dentro del rango de la planilla.",
        });
      }

      const apoyo = Array.isArray(maquinarias_apoyo) ? maquinarias_apoyo : [];
      const trabajadoresLista = Array.isArray(trabajadores) ? trabajadores : [];
      const trabajadoresNormalizados = normalizarUsoTrabajador(trabajadoresLista);

      const validacionHorasPrincipales = validarHoras(
        principales,
        "maquinarias principales"
      );

      if (!validacionHorasPrincipales.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionHorasPrincipales.message,
        });
      }

      const validacionHorasApoyo = validarHoras(apoyo, "maquinarias de apoyo");

      if (!validacionHorasApoyo.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionHorasApoyo.message,
        });
      }

      const validacionCombustiblePrincipales = validarCombustible(
        principales,
        "maquinarias principales"
      );

      if (!validacionCombustiblePrincipales.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionCombustiblePrincipales.message,
        });
      }

      const validacionCombustibleApoyo = validarCombustible(
        apoyo,
        "maquinarias de apoyo"
      );

      if (!validacionCombustibleApoyo.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionCombustibleApoyo.message,
        });
      }

      const validacionHorasTrabajadores = validarHoras(trabajadoresLista, "trabajadores");

      if (!validacionHorasTrabajadores.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionHorasTrabajadores.message,
        });
      }

      const maquinariasPrincipalesNormalizadas = normalizarUsoMaquinaria(principales);
      const apoyoNormalizado = normalizarUsoMaquinaria(apoyo);
      const todasLasMaquinarias = [
        ...maquinariasPrincipalesNormalizadas,
        ...apoyoNormalizado,
      ];

      const validacionMaquinarias = await validarMaquinariasAsignadas(
        planilla.id_obra,
        todasLasMaquinarias
      );

      if (!validacionMaquinarias.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionMaquinarias.message,
        });
      }

      const validacionTrabajadores = await validarTrabajadoresObra(
        planilla.id_obra,
        trabajadoresNormalizados
      );

      if (!validacionTrabajadores.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionTrabajadores.message,
        });
      }

      const validacionTotal = await validarTotalAEjecutar({
        client,
        idPlanilla: id_planilla,
        totalAEjecutar: planilla.meta_esperada,
        avanceNuevo: avanceNumero,
        unidad: planilla.unidad,
      });

      if (!validacionTotal.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionTotal.message,
        });
      }

      const validacionM3Transportados = validarM3Transportados(
        m3_transportados,
        esPlanillaTransporteBotadero(planilla)
      );

      if (!validacionM3Transportados.ok) {
        return res.status(400).json({
          ok: false,
          message: validacionM3Transportados.message,
        });
      }

      await client.query("BEGIN");

      const registroResult = await client.query(
        `
        INSERT INTO registros_diarios (
          id_planilla,
          fecha,
          tipo_registro,
          avance_dia,
          largo_metros,
          ancho_metros,
          m3_transportados,
          observacion,
          creado_por
        )
        VALUES ($1, $2, 'normal', $3, $4, $5, $6, $7, $8)
        RETURNING
          id_registro,
          id_planilla,
          fecha,
          tipo_registro,
          avance_dia,
          largo_metros,
          ancho_metros,
          m3_transportados,
          observacion,
          creado_por,
          fecha_creacion
        `,
        [
          id_planilla,
          fecha,
          avanceNumero,
          largoNumero,
          anchoNumero,
          validacionM3Transportados.valor,
          observacion || null,
          req.usuario.id_usuario,
        ]
      );

      const registro = registroResult.rows[0];

      for (const maquinaria of maquinariasPrincipalesNormalizadas) {
        await client.query(
          `
          INSERT INTO uso_maquinaria (
            id_registro,
            id_maquinaria,
            rol_en_registro,
            horas_trabajadas,
            combustible_litros,
            observacion
          )
          VALUES ($1, $2, 'principal', $3, $4, $5)
          `,
          [
            registro.id_registro,
            maquinaria.id_maquinaria,
            maquinaria.horas_trabajadas,
            maquinaria.combustible_litros,
            maquinaria.observacion,
          ]
        );
      }

      for (const maquinaria of apoyoNormalizado) {
        await client.query(
          `
          INSERT INTO uso_maquinaria (
            id_registro,
            id_maquinaria,
            rol_en_registro,
            horas_trabajadas,
            combustible_litros,
            observacion
          )
          VALUES ($1, $2, 'apoyo', $3, $4, $5)
          `,
          [
            registro.id_registro,
            maquinaria.id_maquinaria,
            maquinaria.horas_trabajadas,
            maquinaria.combustible_litros,
            maquinaria.observacion,
          ]
        );
      }

      for (const trabajador of trabajadoresNormalizados) {
        await client.query(
          `
          INSERT INTO uso_trabajador (
            id_registro,
            id_trabajador,
            horas_trabajadas,
            observacion
          )
          VALUES ($1, $2, $3, $4)
          `,
          [
            registro.id_registro,
            trabajador.id_trabajador,
            trabajador.horas_trabajadas,
            trabajador.observacion,
          ]
        );
      }

      await client.query(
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
          "registro_diario",
          registro.id_registro,
          "crear",
          JSON.stringify({
            registro,
            maquinarias_principales: maquinariasPrincipalesNormalizadas,
            maquinarias_apoyo: apoyoNormalizado,
            trabajadores: trabajadoresNormalizados,
          }),
          req.usuario.id_usuario,
        ]
      );

      await client.query("COMMIT");

      const io = req.app.get("io");
      io.to(`obra_${planilla.id_obra}`).emit("registro_creado", {
        id_obra: planilla.id_obra,
        id_planilla,
        registro,
      });

      return res.status(201).json({
        ok: true,
        message: "Registro diario creado correctamente.",
        registro,
      });
    } catch (error) {
      await client.query("ROLLBACK");

      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe un registro para esta planilla en esa fecha.",
        });
      }

      console.error("Error creando registro diario:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno creando registro diario.",
      });
    } finally {
      client.release();
    }
  }
);

/**
 * Crear registro “No se trabajó”.
 */
router.post(
  "/planillas/:id_planilla/registros/no-trabajado",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica", "supervisor"),
  async (req, res) => {
    try {
      const { id_planilla } = req.params;
      const { fecha, observacion } = req.body;

      if (!fecha) {
        return res.status(400).json({
          ok: false,
          message: "La fecha es obligatoria.",
        });
      }

      if (!observacion || !observacion.trim()) {
        return res.status(400).json({
          ok: false,
          message: "La observación es obligatoria cuando se marca que no se trabajó.",
        });
      }

      const planilla = await getPlanillaConContexto(id_planilla);

      if (!planilla) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: planilla.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Planilla no encontrada o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se pueden crear registros en una obra que no está activa.",
        });
      }

      if (!validarFechaDentroPlanilla(fecha, planilla)) {
        return res.status(400).json({
          ok: false,
          message: "La fecha del registro debe estar dentro del rango de la planilla.",
        });
      }

      const result = await pool.query(
        `
        INSERT INTO registros_diarios (
          id_planilla,
          fecha,
          tipo_registro,
          avance_dia,
          observacion,
          creado_por
        )
        VALUES ($1, $2, 'no_trabajado', 0, $3, $4)
        RETURNING
          id_registro,
          id_planilla,
          fecha,
          tipo_registro,
          avance_dia,
          largo_metros,
          ancho_metros,
          m3_transportados,
          observacion,
          creado_por,
          fecha_creacion
        `,
        [id_planilla, fecha, observacion.trim(), req.usuario.id_usuario]
      );

      const registro = result.rows[0];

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
          "registro_diario",
          registro.id_registro,
          "crear_no_trabajado",
          JSON.stringify(registro),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${planilla.id_obra}`).emit("registro_creado", {
        id_obra: planilla.id_obra,
        id_planilla,
        registro,
      });

      return res.status(201).json({
        ok: true,
        message: "Registro de día no trabajado creado correctamente.",
        registro,
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe un registro para esta planilla en esa fecha.",
        });
      }

      console.error("Error creando registro no trabajado:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno creando registro no trabajado.",
      });
    }
  }
);

/**
 * Listar registros de una planilla.
 */
router.get("/planillas/:id_planilla/registros", authMiddleware, async (req, res) => {
  try {
    const { id_planilla } = req.params;

    const planilla = await getPlanillaConContexto(id_planilla);

    if (!planilla) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada.",
      });
    }

    const obra = await getObraConAcceso({
      idObra: planilla.id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Planilla no encontrada o sin acceso.",
      });
    }

    const result = await pool.query(
      `
      SELECT
        r.id_registro,
        r.id_planilla,
        r.fecha,
        r.tipo_registro,
        r.avance_dia,
        r.largo_metros,
        r.ancho_metros,
        r.m3_transportados,
        r.observacion,
        r.creado_por,
        r.fecha_creacion,
        r.actualizado_en
      FROM registros_diarios r
      WHERE r.id_planilla = $1
        AND r.eliminado = FALSE
      ORDER BY r.fecha ASC
      `,
      [id_planilla]
    );

    return res.json({
      ok: true,
      planilla,
      registros: result.rows,
    });
  } catch (error) {
    console.error("Error listando registros diarios:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando registros diarios.",
    });
  }
});

/**
 * Obtener detalle completo de un registro.
 */
router.get("/registros/:id_registro", authMiddleware, async (req, res) => {
  try {
    const { id_registro } = req.params;

    const registroResult = await pool.query(
      `
      SELECT
        r.id_registro,
        r.id_planilla,
        r.fecha,
        r.tipo_registro,
        r.avance_dia,
        r.largo_metros,
        r.ancho_metros,
        r.m3_transportados,
        r.observacion,
        r.creado_por,
        r.fecha_creacion,
        r.actualizado_en,
        p.id_calle,
        c.id_obra
      FROM registros_diarios r
      INNER JOIN planillas p
        ON p.id_planilla = r.id_planilla
      INNER JOIN calles c
        ON c.id_calle = p.id_calle
      WHERE r.id_registro = $1
        AND r.eliminado = FALSE
        AND p.eliminado = FALSE
        AND c.eliminado = FALSE
      LIMIT 1
      `,
      [id_registro]
    );

    if (registroResult.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Registro no encontrado.",
      });
    }

    const registro = registroResult.rows[0];

    const obra = await getObraConAcceso({
      idObra: registro.id_obra,
      usuario: req.usuario,
    });

    if (!obra) {
      return res.status(404).json({
        ok: false,
        message: "Registro no encontrado o sin acceso.",
      });
    }

    const maquinariasResult = await pool.query(
      `
      SELECT
        um.id_uso_maquinaria,
        um.id_maquinaria,
        m.nombre,
        m.patente,
        um.rol_en_registro,
        um.horas_trabajadas,
        um.combustible_litros,
        um.observacion
      FROM uso_maquinaria um
      INNER JOIN maquinarias m
        ON m.id_maquinaria = um.id_maquinaria
      WHERE um.id_registro = $1
      ORDER BY um.rol_en_registro ASC, m.nombre ASC
      `,
      [id_registro]
    );

    const trabajadoresResult = await pool.query(
      `
      SELECT
        ut.id_uso_trabajador,
        ut.id_trabajador,
        t.nombre,
        t.apellido,
        o.nombre AS oficio,
        ut.horas_trabajadas,
        ut.observacion
      FROM uso_trabajador ut
      INNER JOIN trabajadores_obra t
        ON t.id_trabajador = ut.id_trabajador
      INNER JOIN oficios o
        ON o.id_oficio = t.id_oficio
      WHERE ut.id_registro = $1
      ORDER BY t.nombre ASC, t.apellido ASC
      `,
      [id_registro]
    );

    return res.json({
      ok: true,
      registro,
      maquinarias: maquinariasResult.rows,
      trabajadores: trabajadoresResult.rows,
    });
  } catch (error) {
    console.error("Error obteniendo registro diario:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno obteniendo registro diario.",
    });
  }
});

/**
 * Actualizar detalle de un registro diario.
 */
router.put(
  "/registros/:id_registro",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { id_registro } = req.params;
      const {
        tipo_registro,
        largo_metros,
        ancho_metros,
        m3_transportados,
        observacion,
        maquinarias_principales,
        maquinarias_apoyo,
        trabajadores,
      } = req.body;

      const actualResult = await client.query(
        `
        SELECT r.*, p.id_planilla, c.id_obra
        FROM registros_diarios r
        INNER JOIN planillas p
          ON p.id_planilla = r.id_planilla
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        WHERE r.id_registro = $1
          AND r.eliminado = FALSE
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
        LIMIT 1
        `,
        [id_registro]
      );

      if (actualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado.",
        });
      }

      const actual = actualResult.rows[0];
      const planilla = await getPlanillaConContexto(actual.id_planilla);
      const obra = await getObraConAcceso({
        idObra: actual.id_obra,
        usuario: req.usuario,
      });

      if (!obra || !planilla) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede editar un registro de una obra que no está activa.",
        });
      }

      const tipo = tipo_registro || actual.tipo_registro;

      if (!["normal", "no_trabajado"].includes(tipo)) {
        return res.status(400).json({
          ok: false,
          message: "Tipo de registro inválido.",
        });
      }

      let avanceNumero = 0;
      let largoNumero = null;
      let anchoNumero = null;
      let m3TransportadosNumero = null;
      let principalesNormalizadas = [];
      let apoyoNormalizado = [];
      const trabajadoresLista = Array.isArray(trabajadores) ? trabajadores : [];
      let trabajadoresNormalizados = [];

      if (tipo === "normal") {
        largoNumero = Number(largo_metros);
        anchoNumero = Number(ancho_metros);

        if (Number.isNaN(largoNumero) || largoNumero <= 0) {
          return res.status(400).json({
            ok: false,
            message: "El largo debe ser un número mayor a 0.",
          });
        }

        if (Number.isNaN(anchoNumero) || anchoNumero <= 0) {
          return res.status(400).json({
            ok: false,
            message: "El ancho debe ser un número mayor a 0.",
          });
        }

        const principales = Array.isArray(maquinarias_principales)
          ? maquinarias_principales
          : [];
        const apoyo = Array.isArray(maquinarias_apoyo) ? maquinarias_apoyo : [];
        const validaciones = [
          validarHoras(principales, "maquinarias principales"),
          validarHoras(apoyo, "maquinarias de apoyo"),
          validarHoras(trabajadoresLista, "trabajadores"),
          validarCombustible(principales, "maquinarias principales"),
          validarCombustible(apoyo, "maquinarias de apoyo"),
        ];
        const invalida = validaciones.find((validacion) => !validacion.ok);

        if (invalida) {
          return res.status(400).json({
            ok: false,
            message: invalida.message,
          });
        }

        principalesNormalizadas = normalizarUsoMaquinaria(principales);
        apoyoNormalizado = normalizarUsoMaquinaria(apoyo);
        trabajadoresNormalizados = normalizarUsoTrabajador(trabajadoresLista);

        const validacionMaquinarias = await validarMaquinariasAsignadas(
          planilla.id_obra,
          [...principalesNormalizadas, ...apoyoNormalizado]
        );

        if (!validacionMaquinarias.ok) {
          return res.status(400).json({
            ok: false,
            message: validacionMaquinarias.message,
          });
        }

        const validacionTrabajadores = await validarTrabajadoresObra(
          planilla.id_obra,
          trabajadoresNormalizados
        );

        if (!validacionTrabajadores.ok) {
          return res.status(400).json({
            ok: false,
            message: validacionTrabajadores.message,
          });
        }

        avanceNumero = Number((largoNumero * anchoNumero).toFixed(2));

        const validacionTotal = await validarTotalAEjecutar({
          client,
          idPlanilla: actual.id_planilla,
          totalAEjecutar: planilla.meta_esperada,
          avanceNuevo: avanceNumero,
          unidad: planilla.unidad,
          idRegistroExcluir: id_registro,
        });

        if (!validacionTotal.ok) {
          return res.status(400).json({
            ok: false,
            message: validacionTotal.message,
          });
        }

        const validacionM3Transportados = validarM3Transportados(
          m3_transportados,
          esPlanillaTransporteBotadero(planilla)
        );

        if (!validacionM3Transportados.ok) {
          return res.status(400).json({
            ok: false,
            message: validacionM3Transportados.message,
          });
        }

        m3TransportadosNumero = validacionM3Transportados.valor;
      } else if (!observacion || !observacion.trim()) {
        return res.status(400).json({
          ok: false,
          message: "La observación es obligatoria cuando se marca que no se trabajó.",
        });
      }

      await client.query("BEGIN");

      const registroResult = await client.query(
        `
        UPDATE registros_diarios
        SET
          tipo_registro = $1,
          avance_dia = $2,
          largo_metros = $3,
          ancho_metros = $4,
          m3_transportados = $5,
          observacion = $6,
          actualizado_en = NOW()
        WHERE id_registro = $7
        RETURNING
          id_registro,
          id_planilla,
          fecha,
          tipo_registro,
          avance_dia,
          largo_metros,
          ancho_metros,
          m3_transportados,
          observacion,
          creado_por,
          fecha_creacion,
          actualizado_en
        `,
        [
          tipo,
          avanceNumero,
          largoNumero,
          anchoNumero,
          m3TransportadosNumero,
          observacion || null,
          id_registro,
        ]
      );

      await client.query("DELETE FROM uso_maquinaria WHERE id_registro = $1", [
        id_registro,
      ]);
      await client.query("DELETE FROM uso_trabajador WHERE id_registro = $1", [
        id_registro,
      ]);

      if (tipo === "normal") {
        for (const maquinaria of principalesNormalizadas) {
          await client.query(
            `
            INSERT INTO uso_maquinaria (
              id_registro,
              id_maquinaria,
              rol_en_registro,
              horas_trabajadas,
              combustible_litros,
              observacion
            )
            VALUES ($1, $2, 'principal', $3, $4, $5)
            `,
            [
              id_registro,
              maquinaria.id_maquinaria,
              maquinaria.horas_trabajadas,
              maquinaria.combustible_litros,
              maquinaria.observacion,
            ]
          );
        }

        for (const maquinaria of apoyoNormalizado) {
          await client.query(
            `
            INSERT INTO uso_maquinaria (
              id_registro,
              id_maquinaria,
              rol_en_registro,
              horas_trabajadas,
              combustible_litros,
              observacion
            )
            VALUES ($1, $2, 'apoyo', $3, $4, $5)
            `,
            [
              id_registro,
              maquinaria.id_maquinaria,
              maquinaria.horas_trabajadas,
              maquinaria.combustible_litros,
              maquinaria.observacion,
            ]
          );
        }

        for (const trabajador of trabajadoresNormalizados) {
          await client.query(
            `
            INSERT INTO uso_trabajador (
              id_registro,
              id_trabajador,
              horas_trabajadas,
              observacion
            )
            VALUES ($1, $2, $3, $4)
            `,
            [
              id_registro,
              trabajador.id_trabajador,
              trabajador.horas_trabajadas,
              trabajador.observacion,
            ]
          );
        }
      }

      await client.query(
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
          "registro_diario",
          id_registro,
          "actualizar",
          JSON.stringify(actual),
          JSON.stringify({
            registro: registroResult.rows[0],
            maquinarias_principales: principalesNormalizadas,
            maquinarias_apoyo: apoyoNormalizado,
            trabajadores: trabajadoresNormalizados,
          }),
          req.usuario.id_usuario,
        ]
      );

      await client.query("COMMIT");

      const io = req.app.get("io");
      io.to(`obra_${actual.id_obra}`).emit("registro_actualizado", {
        id_obra: actual.id_obra,
        id_planilla: actual.id_planilla,
        registro: registroResult.rows[0],
      });

      return res.json({
        ok: true,
        message: "Registro actualizado correctamente.",
        registro: registroResult.rows[0],
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Error actualizando registro diario:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno actualizando registro diario.",
      });
    } finally {
      client.release();
    }
  }
);

/**
 * Eliminar registro definitivamente.
 */
router.delete(
  "/registros/:id_registro",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_registro } = req.params;

      const actualResult = await pool.query(
        `
        SELECT
          r.*,
          p.id_calle,
          c.id_obra
        FROM registros_diarios r
        INNER JOIN planillas p
          ON p.id_planilla = r.id_planilla
        INNER JOIN calles c
          ON c.id_calle = p.id_calle
        WHERE r.id_registro = $1
          AND r.eliminado = FALSE
          AND p.eliminado = FALSE
          AND c.eliminado = FALSE
        LIMIT 1
        `,
        [id_registro]
      );

      if (actualResult.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado.",
        });
      }

      const actual = actualResult.rows[0];

      const obra = await getObraConAcceso({
        idObra: actual.id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Registro no encontrado o sin acceso.",
        });
      }

      if (!obraPermiteEdicion(obra.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede eliminar un registro de una obra que no está activa.",
        });
      }

      const result = await pool.query(
        `
        DELETE FROM registros_diarios
        WHERE id_registro = $1
        RETURNING
          id_registro,
          id_planilla,
          fecha
        `,
        [id_registro]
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
          "registro_diario",
          id_registro,
          "eliminar_definitivo",
          JSON.stringify(actual),
          JSON.stringify(result.rows[0]),
          req.usuario.id_usuario,
        ]
      );

      const io = req.app.get("io");
      io.to(`obra_${actual.id_obra}`).emit("registro_eliminado", {
        id_obra: actual.id_obra,
        id_planilla: actual.id_planilla,
        id_registro,
      });

      return res.json({
        ok: true,
        message: "Registro eliminado correctamente.",
        registro: result.rows[0],
      });
    } catch (error) {
      console.error("Error eliminando registro:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno eliminando registro.",
      });
    }
  }
);

module.exports = router;
