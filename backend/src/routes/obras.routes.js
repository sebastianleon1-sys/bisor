const express = require("express");
const multer = require("multer");
const pool = require("../db/pool");
const authMiddleware = require("../middleware/auth.middleware");
const requireRoles = require("../middleware/roles.middleware");
const {
  applyGanttDates,
  parseGanttWorkbook,
} = require("../services/excelImport.service");
const { addDays, countWorkingDays, toIsoDate } = require("../services/calendar.service");
const { getObraConAcceso } = require("../services/obras.service");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024,
  },
});

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function mergeCalles(calles = []) {
  const map = new Map();

  for (const calle of calles) {
    const nombre = String(calle.nombre || "").trim();
    if (!nombre) continue;

    const key = normalizeText(nombre);
    const existente = map.get(key) || {
      nombre,
      planillas: [],
    };

    existente.planillas.push(...(Array.isArray(calle.planillas) ? calle.planillas : []));
    existente.grupo_gantt = existente.grupo_gantt || calle.grupo_gantt || calle.hoja;
    existente.fecha_inicio = existente.fecha_inicio || calle.fecha_inicio || null;
    existente.fecha_fin = existente.fecha_fin || calle.fecha_fin || null;
    map.set(key, existente);
  }

  return Array.from(map.values()).filter((calle) => calle.planillas.length > 0);
}

async function getOrCreateCatalogItem(
  client,
  table,
  idColumn,
  activeColumn,
  nombre,
  idObra = null
) {
  const normalizedName = String(nombre || "").trim();
  const scopedByObra = table === "tareas" || table === "oficios";
  const params = scopedByObra ? [normalizedName, idObra] : [normalizedName];

  const existing = await client.query(
    `
    SELECT ${idColumn}
    FROM ${table}
    WHERE LOWER(nombre) = LOWER($1)
      ${scopedByObra ? "AND id_obra = $2" : ""}
    LIMIT 1
    `,
    params
  );

  if (existing.rows.length > 0) {
    await client.query(
      `
      UPDATE ${table}
      SET ${activeColumn} = TRUE
      WHERE ${idColumn} = $1
      `,
      [existing.rows[0][idColumn]]
    );

    return existing.rows[0][idColumn];
  }

  const created = await client.query(
    `
    INSERT INTO ${table} (${scopedByObra ? "id_obra, " : ""}nombre)
    VALUES (${scopedByObra ? "$2, " : ""}$1)
    RETURNING ${idColumn}
    `,
    params
  );

  return created.rows[0][idColumn];
}

function validateImportPayload({ nombre, calles }) {
  const errores = [];

  if (!nombre || !String(nombre).trim()) {
    errores.push("El nombre de la obra es obligatorio.");
  }

  if (!Array.isArray(calles) || calles.length === 0) {
    errores.push("No hay calles, pasajes o veredas para importar.");
    return errores;
  }

  calles.forEach((calle, calleIndex) => {
    if (!calle.nombre || !String(calle.nombre).trim()) {
      errores.push(`La calle ${calleIndex + 1} no tiene nombre.`);
    }

    if (!Array.isArray(calle.planillas)) {
      calle.planillas = [];
    }

    calle.planillas.forEach((planilla, planillaIndex) => {
      const etiqueta = `${calle.nombre} / partida ${planillaIndex + 1}`;
      const cantidad = Number(planilla.cantidad);
      const costoUnitarioUf = Number(planilla.costo_unitario_uf || 0);
      const fechaInicio = planilla.fecha_inicio
        ? new Date(`${planilla.fecha_inicio}T00:00:00`)
        : null;
      const fechaFin = planilla.fecha_fin
        ? new Date(`${planilla.fecha_fin}T00:00:00`)
        : null;
      const dias = countWorkingDays(planilla.fecha_inicio, planilla.fecha_fin);

      if (!planilla.partida || !String(planilla.partida).trim()) {
        errores.push(`${etiqueta}: falta Partida.`);
      }

      if (!planilla.unidad || !String(planilla.unidad).trim()) {
        errores.push(`${etiqueta}: falta Unidad.`);
      }

      if (!Number.isFinite(cantidad) || cantidad < 0) {
        errores.push(`${etiqueta}: Cantidad debe ser un número mayor o igual a 0.`);
      }

      if (!Number.isFinite(costoUnitarioUf) || costoUnitarioUf < 0) {
        errores.push(
          `${etiqueta}: costo unitario UF debe ser un número mayor o igual a 0.`
        );
      }

      if (!planilla.fecha_inicio || !planilla.fecha_fin) {
        errores.push(`${etiqueta}: faltan fechas.`);
      }

      if (
        fechaInicio &&
        fechaFin &&
        !Number.isNaN(fechaInicio.getTime()) &&
        !Number.isNaN(fechaFin.getTime()) &&
        fechaInicio > fechaFin
      ) {
        errores.push(`${etiqueta}: fecha inicio debe ser anterior o igual a fecha fin.`);
      }

      if (!Number.isFinite(dias) || dias <= 0) {
        errores.push(`${etiqueta}: días laborales debe ser mayor a 0.`);
      }
    });
  });

  return errores;
}

function validarFechasPreview(calles = []) {
  const errores = [];

  calles.forEach((calle) => {
    (calle.planillas || []).forEach((planilla, index) => {
      if (!planilla.fecha_inicio || !planilla.fecha_fin) {
        errores.push({
          hoja: calle.hoja || calle.grupo_gantt || calle.nombre,
          fila: calle.fila || "",
          message: `${calle.nombre} / partida ${index + 1}: faltan fechas. Revisa que la carta Gantt exportada incluya Fecha Inicio y Fecha Fin.`,
        });
      }
    });
  });

  return errores;
}

function aplicarDiasTrabajables(calles = []) {
  return calles.map((calle) => ({
    ...calle,
    planillas: (calle.planillas || []).map((planilla) => {
      let fechaFin = planilla.fecha_fin;
      let dias = countWorkingDays(planilla.fecha_inicio, fechaFin);
      let intentos = 0;

      while (planilla.fecha_inicio && fechaFin && dias === 0 && intentos < 370) {
        const finDate = new Date(`${fechaFin}T00:00:00`);
        if (Number.isNaN(finDate.getTime())) break;

        fechaFin = toIsoDate(addDays(finDate, 1));
        dias = countWorkingDays(planilla.fecha_inicio, fechaFin);
        intentos += 1;
      }

      return {
        ...planilla,
        fecha_fin: fechaFin,
        dias_laborales_considerados: dias,
      };
    }),
  }));
}

/**
 * Crear obra
 * Superadmin no crea obras operativas.
 * Admin crea obras dentro de su organización.
 */
router.post("/", authMiddleware, requireRoles("admin"), async (req, res) => {
  try {
    const { nombre, descripcion } = req.body;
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
        message: "El nombre de la obra es obligatorio.",
      });
    }

    const result = await pool.query(
      `
        INSERT INTO obras (
          id_organizacion,
          nombre,
          descripcion,
          estado
        )
        VALUES ($1, $2, $3, 'activa')
        RETURNING
          id_obra,
          id_organizacion,
          nombre,
          descripcion,
          estado,
          fecha_creacion
        `,
      [id_organizacion, nombre.trim(), descripcion || null]
    );

    return res.status(201).json({
      ok: true,
      message: "Obra creada correctamente.",
      obra: result.rows[0],
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        ok: false,
        message: "Ya existe una obra con ese nombre en esta organización.",
      });
    }

    console.error("Error creando obra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno creando obra.",
    });
  }
});

router.post(
  "/importar/preview",
  authMiddleware,
  requireRoles("admin"),
  upload.fields([{ name: "gantt", maxCount: 1 }]),
  async (req, res) => {
    try {
      const ganttFile = req.files?.gantt?.[0];

      if (!ganttFile) {
        return res.status(400).json({
          ok: false,
          message: "Debes subir la carta Gantt exportada a Excel.",
        });
      }

      const ganttParsed = parseGanttWorkbook(ganttFile.buffer);
      const callesBase = ganttParsed.calles || [];
      const ganttAplicado = applyGanttDates(callesBase, ganttParsed);
      const calles = mergeCalles(aplicarDiasTrabajables(ganttAplicado.calles));
      const totalPlanillas = calles.reduce(
        (total, calle) => total + calle.planillas.length,
        0
      );
      const ganttGrupos =
        ganttParsed.totalGrupos || Object.keys(ganttParsed.fechasPorGrupo).length;

      return res.json({
        ok: true,
        calles,
        errores: [
          ...(ganttParsed.errores || []),
          ...(ganttAplicado.errores || []),
          ...validarFechasPreview(calles),
        ],
        advertencias: [
          ...(ganttParsed.advertencias || []),
          ...ganttAplicado.advertencias,
        ],
        resumen: {
          total_calles: calles.length,
          total_planillas: totalPlanillas,
          total_grupos_gantt: ganttGrupos,
        },
      });
    } catch (error) {
      console.error("Error previsualizando importación:", error);

      return res.status(400).json({
        ok: false,
        message: "No se pudo leer el archivo Excel.",
      });
    }
  }
);

router.post("/importar", authMiddleware, requireRoles("admin"), async (req, res) => {
  const client = await pool.connect();

  try {
    const { nombre, descripcion, calles: callesPayload } = req.body;
    const { id_organizacion } = req.usuario;
    const calles = mergeCalles(aplicarDiasTrabajables(callesPayload));
    const errores = validateImportPayload({ nombre, calles });

    if (!id_organizacion) {
      errores.push("El usuario no pertenece a una organización.");
    }

    if (errores.length > 0) {
      return res.status(400).json({
        ok: false,
        message: "La importación contiene errores.",
        errores,
      });
    }

    await client.query("BEGIN");

    const obraResult = await client.query(
      `
        INSERT INTO obras (
          id_organizacion,
          nombre,
          descripcion,
          estado
        )
        VALUES ($1, $2, $3, 'activa')
        RETURNING
          id_obra,
          id_organizacion,
          nombre,
          descripcion,
          estado,
          fecha_creacion
        `,
      [id_organizacion, nombre.trim(), descripcion || null]
    );

    const obra = obraResult.rows[0];
    const callesCreadas = [];
    let totalPlanillas = 0;

    for (const calle of calles) {
      const calleResult = await client.query(
        `
          INSERT INTO calles (
            id_obra,
            nombre
          )
          VALUES ($1, $2)
          RETURNING id_calle, id_obra, nombre, fecha_creacion
          `,
        [obra.id_obra, calle.nombre.trim()]
      );

      const calleCreada = {
        ...calleResult.rows[0],
        planillas: [],
      };

      for (const planilla of calle.planillas) {
        const idTarea = await getOrCreateCatalogItem(
          client,
          "tareas",
          "id_tarea",
          "activa",
          planilla.partida,
          obra.id_obra
        );
        const idUnidad = await getOrCreateCatalogItem(
          client,
          "unidades_medida",
          "id_unidad",
          "activa",
          planilla.unidad
        );
        const fechaInicio = new Date(planilla.fecha_inicio);
        const mes = fechaInicio.getUTCMonth() + 1;
        const anio = fechaInicio.getUTCFullYear();
        const diasTrabajables = countWorkingDays(
          planilla.fecha_inicio,
          planilla.fecha_fin
        );

        const planillaResult = await client.query(
          `
            INSERT INTO planillas (
              id_calle,
              id_tarea,
              id_unidad,
              mes,
              anio,
              fecha_inicio,
              fecha_fin,
              descripcion,
              meta_esperada,
              costo_unitario_uf,
              tipo_meta,
              dias_laborales_considerados
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            RETURNING
              id_planilla,
              id_calle,
              id_tarea,
              id_unidad,
              mes,
              anio,
              fecha_inicio,
              fecha_fin,
              descripcion,
              meta_esperada,
              costo_unitario_uf,
              tipo_meta,
              dias_laborales_considerados
            `,
          [
            calleCreada.id_calle,
            idTarea,
            idUnidad,
            mes,
            anio,
            planilla.fecha_inicio,
            planilla.fecha_fin,
            null,
            Number(planilla.cantidad),
            Number(planilla.costo_unitario_uf || 0),
            planilla.tipo_meta || "mensual",
            diasTrabajables,
          ]
        );

        totalPlanillas += 1;
        calleCreada.planillas.push(planillaResult.rows[0]);
      }

      callesCreadas.push(calleCreada);
    }

    await client.query("COMMIT");

    return res.status(201).json({
      ok: true,
      message: "Datos importados correctamente.",
      obra,
      resumen: {
        total_calles: callesCreadas.length,
        total_planillas: totalPlanillas,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK");

    if (error.code === "23505") {
      return res.status(409).json({
        ok: false,
        message: "Ya existe una obra con ese nombre en esta organización.",
      });
    }

    console.error("Error importando obra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno importando datos.",
    });
  } finally {
    client.release();
  }
});

/**
 * Listar obras.
 * Admin ve todas las obras de su organización.
 * Supervisor y lector ven solo obras asignadas.
 * Superadmin no usa este módulo operativo.
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const { rol, id_usuario, id_organizacion } = req.usuario;

    if (rol === "superadmin") {
      return res.status(403).json({
        ok: false,
        message: "El superadmin no gestiona obras desde este módulo.",
      });
    }

    if (!id_organizacion) {
      return res.status(400).json({
        ok: false,
        message: "El usuario no pertenece a una organización.",
      });
    }

    let result;

    if (rol === "admin") {
      result = await pool.query(
        `
        SELECT
          id_obra,
          id_organizacion,
          nombre,
          descripcion,
          estado,
          fecha_creacion
        FROM obras
        WHERE id_organizacion = $1
        ORDER BY fecha_creacion DESC
        `,
        [id_organizacion]
      );
    } else {
      result = await pool.query(
        `
        SELECT
          o.id_obra,
          o.id_organizacion,
          o.nombre,
          o.descripcion,
          o.estado,
          o.fecha_creacion
        FROM obras o
        INNER JOIN usuario_obra uo
          ON uo.id_obra = o.id_obra
        WHERE 
          uo.id_usuario = $1
          AND o.id_organizacion = $2
        ORDER BY o.fecha_creacion DESC
        `,
        [id_usuario, id_organizacion]
      );
    }

    return res.json({
      ok: true,
      obras: result.rows,
    });
  } catch (error) {
    console.error("Error listando obras:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno listando obras.",
    });
  }
});

/**
 * Obtener una obra por ID.
 */
router.get("/:id_obra", authMiddleware, async (req, res) => {
  try {
    const { id_obra } = req.params;
    const { rol, id_usuario, id_organizacion } = req.usuario;

    if (rol === "superadmin") {
      return res.status(403).json({
        ok: false,
        message: "El superadmin no consulta obras desde este módulo.",
      });
    }

    let result;

    if (rol === "admin") {
      result = await pool.query(
        `
        SELECT
          id_obra,
          id_organizacion,
          nombre,
          descripcion,
          estado,
          fecha_creacion
        FROM obras
        WHERE id_obra = $1
          AND id_organizacion = $2
        LIMIT 1
        `,
        [id_obra, id_organizacion]
      );
    } else {
      result = await pool.query(
        `
        SELECT
          o.id_obra,
          o.id_organizacion,
          o.nombre,
          o.descripcion,
          o.estado,
          o.fecha_creacion
        FROM obras o
        INNER JOIN usuario_obra uo
          ON uo.id_obra = o.id_obra
        WHERE 
          o.id_obra = $1
          AND o.id_organizacion = $2
          AND uo.id_usuario = $3
        LIMIT 1
        `,
        [id_obra, id_organizacion, id_usuario]
      );
    }

    if (result.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Obra no encontrada o sin acceso.",
      });
    }

    return res.json({
      ok: true,
      obra: result.rows[0],
    });
  } catch (error) {
    console.error("Error obteniendo obra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno obteniendo obra.",
    });
  }
});

/**
 * Actualizar datos básicos de obra.
 * Solo admin.
 * No permite editar si está finalizada o archivada.
 */
router.put(
  "/:id_obra",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_obra } = req.params;
      const { nombre, descripcion } = req.body;

      if (!nombre || !nombre.trim()) {
        return res.status(400).json({
          ok: false,
          message: "El nombre de la obra es obligatorio.",
        });
      }

      const obraActual = await getObraConAcceso({
        idObra: id_obra,
        usuario: req.usuario,
      });

      if (!obraActual) {
        return res.status(404).json({
          ok: false,
          message: "Obra no encontrada.",
        });
      }

      if (["finalizada", "archivada"].includes(obraActual.estado)) {
        return res.status(400).json({
          ok: false,
          message: "No se puede editar una obra finalizada o archivada.",
        });
      }

      const result = await pool.query(
        `
        UPDATE obras
        SET
          nombre = $1,
          descripcion = $2
        WHERE id_obra = $3
          AND id_organizacion = $4
        RETURNING
          id_obra,
          id_organizacion,
          nombre,
          descripcion,
          estado,
          fecha_creacion
        `,
        [nombre.trim(), descripcion || null, id_obra, obraActual.id_organizacion]
      );

      return res.json({
        ok: true,
        message: "Obra actualizada correctamente.",
        obra: result.rows[0],
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          ok: false,
          message: "Ya existe una obra con ese nombre en esta organización.",
        });
      }

      console.error("Error actualizando obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno actualizando obra.",
      });
    }
  }
);

/**
 * Cambiar estado de obra.
 * Solo admin.
 */
router.patch(
  "/:id_obra/estado",
  authMiddleware,
  requireRoles("admin", "oficina_tecnica"),
  async (req, res) => {
    try {
      const { id_obra } = req.params;
      const { estado } = req.body;

      const estadosPermitidos = ["activa", "pausada", "finalizada", "archivada"];

      if (!estadosPermitidos.includes(estado)) {
        return res.status(400).json({
          ok: false,
          message: "Estado de obra inválido.",
        });
      }

      const obra = await getObraConAcceso({
        idObra: id_obra,
        usuario: req.usuario,
      });

      if (!obra) {
        return res.status(404).json({
          ok: false,
          message: "Obra no encontrada.",
        });
      }

      const result = await pool.query(
        `
        UPDATE obras
        SET estado = $1
        WHERE id_obra = $2
          AND id_organizacion = $3
        RETURNING
          id_obra,
          id_organizacion,
          nombre,
          descripcion,
          estado,
          fecha_creacion
        `,
        [estado, id_obra, obra.id_organizacion]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          ok: false,
          message: "Obra no encontrada.",
        });
      }

      return res.json({
        ok: true,
        message: "Estado de obra actualizado.",
        obra: result.rows[0],
      });
    } catch (error) {
      console.error("Error cambiando estado de obra:", error);

      return res.status(500).json({
        ok: false,
        message: "Error interno cambiando estado de obra.",
      });
    }
  }
);

/**
 * Eliminar obra permanentemente.
 * Solo admin de la organización. Esta acción borra calles, planillas,
 * registros y relaciones asociadas por cascada.
 */
router.delete("/:id_obra", authMiddleware, requireRoles("admin"), async (req, res) => {
  try {
    const { id_obra } = req.params;
    const { id_organizacion } = req.usuario;

    const result = await pool.query(
      `
        DELETE FROM obras
        WHERE id_obra = $1
          AND id_organizacion = $2
        RETURNING id_obra, nombre
        `,
      [id_obra, id_organizacion]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Obra no encontrada.",
      });
    }

    const io = req.app.get("io");
    io.to(`obra_${id_obra}`).emit("obra_eliminada", {
      id_obra,
    });

    return res.json({
      ok: true,
      message: "Obra eliminada permanentemente.",
      obra: result.rows[0],
    });
  } catch (error) {
    console.error("Error eliminando obra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno eliminando obra.",
    });
  }
});

module.exports = router;
