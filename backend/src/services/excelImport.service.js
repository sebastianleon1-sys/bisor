const XLSX = require("xlsx");
const { addDays, countWorkingDays, toIsoDate } = require("./calendar.service");

const STREET_KEYWORDS = [
  "calle",
  "vereda",
  "veredas",
  "guardia",
  "obras",
  "pasaje",
  "psje",
];

const TABLE_ALIASES = {
  partida: ["partida", "tarea", "actividad"],
  unidad: ["unidad", "und", "u"],
  cantidad: ["cantidad", "cant", "meta"],
  costo_unitario_uf: [
    "pu(uf)",
    "pu (uf)",
    "pu uf",
    "costo unitario uf",
    "costo unitario",
    "precio unitario uf",
    "precio unitario",
    "valor uf",
    "uf",
  ],
  fecha_inicio: ["comienzo", "fecha inicio", "inicio", "start"],
  fecha_fin: ["fin", "fecha fin", "termino", "término", "finish"],
};

const GANTT_ALIASES = {
  edt: ["numero de edt", "número de edt", "edt", "wbs"],
  grupo: ["grupo", "hoja", "sector", "frente", "nombre", "actividad", "tarea"],
  fecha_inicio: [
    "fecha inicio",
    "fecha de inicio",
    "fecha de inicio planificada",
    "inicio",
    "comienzo",
    "start",
    "desde",
  ],
  fecha_fin: [
    "fecha fin",
    "fecha de fin",
    "fecha finalizacion",
    "fecha de finalizacion",
    "fecha de finalizacion planificada",
    "termino",
    "término",
    "fin",
    "finish",
    "hasta",
  ],
};

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function cellToString(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
}

function parseNumber(value, options = {}) {
  if (typeof value === "number") return value;

  const { singleSeparatorAsDecimal = false } = options;
  let text = cellToString(value).replace(/[^\d,.-]/g, "");

  if (!text) return null;

  const hasDot = text.includes(".");
  const hasComma = text.includes(",");

  if (hasDot && hasComma) {
    const lastDot = text.lastIndexOf(".");
    const lastComma = text.lastIndexOf(",");
    const decimalSeparator = lastDot > lastComma ? "." : ",";
    const thousandsSeparator = decimalSeparator === "." ? "," : ".";
    text = text.split(thousandsSeparator).join("");
    text = text.replace(decimalSeparator, ".");
  } else if (hasComma) {
    if (singleSeparatorAsDecimal) {
      const lastComma = text.lastIndexOf(",");
      text = `${text.slice(0, lastComma).replace(/,/g, "")}.${text.slice(lastComma + 1)}`;
    } else {
      const [, decimals = ""] = text.split(",");
      text = decimals.length === 3 ? text.replace(/,/g, "") : text.replace(",", ".");
    }
  } else if (hasDot) {
    if (singleSeparatorAsDecimal) {
      const lastDot = text.lastIndexOf(".");
      text = `${text.slice(0, lastDot).replace(/\./g, "")}.${text.slice(lastDot + 1)}`;
    } else {
      const [, decimals = ""] = text.split(".");
      if (decimals.length === 3) {
        text = text.replace(/\./g, "");
      }
    }
  }

  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function excelDateToIso(value, preferredOrder = "dmy") {
  if (!value) return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === "number") {
    const date = XLSX.SSF.parse_date_code(value);
    if (!date) return null;
    return [
      String(date.y).padStart(4, "0"),
      String(date.m).padStart(2, "0"),
      String(date.d).padStart(2, "0"),
    ].join("-");
  }

  const raw = cellToString(value).split(/\s+/)[0];
  if (!raw) return null;

  const iso = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }

  const cl = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (cl) {
    const year = cl[3].length === 2 ? `20${cl[3]}` : cl[3];
    const first = Number(cl[1]);
    const second = Number(cl[2]);
    let month;
    let day;

    if (preferredOrder === "mdy") {
      month = first > 12 ? cl[2] : cl[1];
      day = first > 12 ? cl[1] : cl[2];
    } else {
      const dayFirst = first > 12 || second <= 12;
      month = dayFirst ? cl[2] : cl[1];
      day = dayFirst ? cl[1] : cl[2];
    }

    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  return null;
}

function fillMergedCells(sheet) {
  const merges = sheet["!merges"] || [];

  for (const merge of merges) {
    const startAddress = XLSX.utils.encode_cell(merge.s);
    const startValue = sheet[startAddress]?.v;
    if (startValue === undefined) continue;

    for (let row = merge.s.r; row <= merge.e.r; row += 1) {
      for (let col = merge.s.c; col <= merge.e.c; col += 1) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        if (!sheet[address]) {
          sheet[address] = { t: "s", v: startValue };
        }
      }
    }
  }
}

function getGroupKey(value) {
  const normalized = normalizeText(value);
  const match = normalized.match(/grupo\s*(\d+)/);

  if (match) {
    return `grupo ${match[1]}`;
  }

  return normalized;
}

function isLikelyStreetName(value) {
  const normalized = normalizeText(value);
  if (!normalized) return false;
  if (normalized === "total") return false;

  return STREET_KEYWORDS.some((keyword) => {
    const pattern = new RegExp(`(^|\\s)${keyword}(\\s|$)`);
    return pattern.test(normalized);
  });
}

function isStreetHeaderRow(row) {
  const firstCell = cellToString(row[0]);
  if (!isLikelyStreetName(firstCell)) return false;

  const hasDateHeaders = row.some((cell) => {
    const normalized = normalizeText(cell);
    return ["duracion", "comienzo", "fin"].includes(normalized);
  });

  return hasDateHeaders;
}

function findColumnsByAliases(row, aliasesConfig) {
  const columns = {};

  row.forEach((cell, index) => {
    const normalized = normalizeText(cell);
    if (!normalized) return;

    Object.entries(aliasesConfig).forEach(([key, aliases]) => {
      if (columns[key] !== undefined) return;
      if (aliases.some((alias) => normalized.includes(normalizeText(alias)))) {
        columns[key] = index;
      }
    });
  });

  return columns;
}

function hasRequiredTableColumns(columns) {
  return (
    columns.partida !== undefined &&
    columns.unidad !== undefined &&
    columns.cantidad !== undefined
  );
}

function isEmptyTableRow(row, columns) {
  return ["partida", "unidad", "cantidad"].every(
    (key) => !cellToString(row[columns[key]])
  );
}

function isTotalRow(row) {
  const values = row.map(cellToString).filter(Boolean);
  if (values.length === 0) return true;

  const first = normalizeText(values[0]);
  return (
    first === "total" ||
    (values.length <= 2 && values.some((value) => parseNumber(value)))
  );
}

function ensureMinimumWorkingRange(fechaInicio, fechaFin) {
  let adjustedEnd = fechaFin;
  let dias = countWorkingDays(fechaInicio, adjustedEnd);
  let intentos = 0;

  while (fechaInicio && adjustedEnd && dias === 0 && intentos < 370) {
    const endDate = new Date(`${adjustedEnd}T00:00:00`);
    if (Number.isNaN(endDate.getTime())) break;

    adjustedEnd = toIsoDate(addDays(endDate, 1));
    dias = countWorkingDays(fechaInicio, adjustedEnd);
    intentos += 1;
  }

  return {
    fecha_fin: adjustedEnd,
    dias_laborales_considerados: dias,
  };
}

function parseProjectTableWorkbook(buffer) {
  const workbook = XLSX.read(buffer, {
    type: "buffer",
    cellDates: true,
  });

  const calles = [];
  const errores = [];
  const advertencias = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    fillMergedCells(sheet);

    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: true,
    });

    let calleActual = null;
    let columnas = null;

    rows.forEach((row, rowIndex) => {
      const fila = rowIndex + 1;
      const firstCell = cellToString(row[0]);
      const headerColumns = findColumnsByAliases(row, TABLE_ALIASES);

      if (hasRequiredTableColumns(headerColumns)) {
        columnas = {
          ...headerColumns,
          fecha_inicio:
            headerColumns.fecha_inicio !== undefined ? headerColumns.fecha_inicio : 6,
          fecha_fin: headerColumns.fecha_fin !== undefined ? headerColumns.fecha_fin : 7,
        };

        if (!calleActual) {
          errores.push({
            hoja: sheetName,
            fila,
            message:
              "Se detectó una tabla de partidas antes de detectar calle, vereda, guardia u obras.",
          });
        }

        if (calleActual) {
          calleActual.fecha_inicio =
            calleActual.fecha_inicio || excelDateToIso(row[columnas.fecha_inicio], "mdy");
          calleActual.fecha_fin =
            calleActual.fecha_fin || excelDateToIso(row[columnas.fecha_fin], "mdy");
        }

        return;
      }

      if (isStreetHeaderRow(row)) {
        calleActual = {
          nombre: firstCell,
          hoja: sheetName,
          fila,
          grupo_gantt: sheetName,
          fecha_inicio: excelDateToIso(row[6], "mdy") || null,
          fecha_fin: excelDateToIso(row[7], "mdy") || null,
          planillas: [],
        };
        calles.push(calleActual);
        columnas = null;
        return;
      }

      if (!calleActual || !columnas || isEmptyTableRow(row, columnas)) return;
      if (isTotalRow(row)) return;

      const partida = cellToString(row[columnas.partida]);
      const unidad = cellToString(row[columnas.unidad]);
      const cantidad = parseNumber(row[columnas.cantidad]);
      const costoUnitarioUf =
        columnas.costo_unitario_uf !== undefined
          ? parseNumber(row[columnas.costo_unitario_uf], {
              singleSeparatorAsDecimal: true,
            })
          : null;
      const fechaInicio = excelDateToIso(row[columnas.fecha_inicio], "mdy");
      const fechaFin = excelDateToIso(row[columnas.fecha_fin], "mdy");

      if (!partida || !unidad || cantidad === null) {
        errores.push({
          hoja: sheetName,
          fila,
          message: "Fila de partida incompleta: requiere Partida, Unidad y Cantidad.",
        });
        return;
      }

      if (!fechaInicio || !fechaFin) {
        errores.push({
          hoja: sheetName,
          fila,
          message:
            "Fila de partida incompleta: requiere Comienzo y Fin con fecha válida.",
        });
        return;
      }

      const rangoTrabajable = ensureMinimumWorkingRange(fechaInicio, fechaFin);

      calleActual.planillas.push({
        partida,
        unidad,
        cantidad,
        costo_unitario_uf: costoUnitarioUf || 0,
        fecha_inicio: fechaInicio,
        fecha_fin: rangoTrabajable.fecha_fin,
        dias_laborales_considerados: rangoTrabajable.dias_laborales_considerados,
        tipo_meta: "mensual",
      });
    });
  });

  return {
    fechasPorGrupo: {},
    totalGrupos: workbook.SheetNames.length,
    calles: calles.filter((calle) => calle.planillas.length > 0),
    errores,
    advertencias,
  };
}

function getLikelyGanttRows(rows) {
  const explicitHeaderIndex = rows.findIndex((row) => {
    const columns = findColumnsByAliases(row, GANTT_ALIASES);
    return (
      columns.grupo !== undefined &&
      columns.fecha_inicio !== undefined &&
      columns.fecha_fin !== undefined
    );
  });

  if (explicitHeaderIndex >= 0) {
    const columns = findColumnsByAliases(rows[explicitHeaderIndex], GANTT_ALIASES);
    return rows.slice(explicitHeaderIndex + 1).map((row, index) => ({
      row,
      fila: explicitHeaderIndex + index + 2,
      columns,
    }));
  }

  return rows.map((row, index) => ({
    row,
    fila: index + 1,
    columns: null,
  }));
}

function parseGanttWorkbook(buffer) {
  const tableParsed = parseProjectTableWorkbook(buffer);

  if (
    tableParsed.calles.length > 0 ||
    tableParsed.errores.length > 0 ||
    tableParsed.advertencias.length > 0
  ) {
    return tableParsed;
  }

  const workbook = XLSX.read(buffer, {
    type: "buffer",
    cellDates: true,
  });

  const fechasPorGrupo = {};
  const calles = [];
  const errores = [];
  const advertencias = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    fillMergedCells(sheet);

    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: false,
    });

    let grupoActual = null;

    getLikelyGanttRows(rows).forEach(({ row, fila, columns }) => {
      let grupo = "";
      let fechaInicio = null;
      let fechaFin = null;

      if (columns) {
        grupo = cellToString(row[columns.grupo]);
        fechaInicio = excelDateToIso(row[columns.fecha_inicio], "mdy");
        fechaFin = excelDateToIso(row[columns.fecha_fin], "mdy");
      } else {
        const textCells = row.map(cellToString).filter(Boolean);
        const dateCells = row.map((cell) => excelDateToIso(cell, "mdy")).filter(Boolean);
        grupo =
          textCells.find((value) => !excelDateToIso(value) && !parseNumber(value)) || "";
        fechaInicio = dateCells[0] || null;
        fechaFin = dateCells[1] || null;
      }

      if (!grupo && !fechaInicio && !fechaFin) return;

      const groupKey = getGroupKey(grupo);
      const esGrupo = /^grupo\s+\d+$/.test(groupKey);

      if (grupo && !fechaInicio && !fechaFin && !esGrupo && grupoActual) {
        calles.push({
          nombre: grupo,
          hoja: grupoActual.key,
          fila,
          grupo_gantt: grupoActual.nombre,
          fecha_inicio: grupoActual.fecha_inicio,
          fecha_fin: grupoActual.fecha_fin,
          planillas: [],
        });
        return;
      }

      if (grupo && !fechaInicio && !fechaFin) return;
      if (!grupo || !fechaInicio || !fechaFin) {
        errores.push({
          hoja: sheetName,
          fila,
          message: "Fila de Gantt incompleta: requiere grupo, fecha inicio y fecha fin.",
        });
        return;
      }

      if (esGrupo && fechasPorGrupo[groupKey]) {
        errores.push({
          hoja: sheetName,
          fila,
          message: `La carta Gantt trae más de una fila para "${groupKey}". Corrige el nombre del grupo para evitar fechas ambiguas.`,
        });
        return;
      }

      if (esGrupo) {
        fechasPorGrupo[groupKey] = {
          grupo,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin,
        };
        grupoActual = {
          key: groupKey,
          nombre: grupo,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin,
        };
        return;
      }

      if (!grupoActual) return;

      calles.push({
        nombre: grupo,
        hoja: grupoActual.key,
        fila,
        grupo_gantt: grupoActual.nombre,
        fecha_inicio: fechaInicio || grupoActual.fecha_inicio,
        fecha_fin: fechaFin || grupoActual.fecha_fin,
        planillas: [],
      });
    });
  });

  return {
    fechasPorGrupo,
    calles,
    errores,
    advertencias,
  };
}

function applyGanttDates(calles, ganttData) {
  const advertencias = [];
  const errores = [];

  if (!ganttData || Object.keys(ganttData.fechasPorGrupo || {}).length === 0) {
    return {
      calles,
      errores,
      advertencias,
    };
  }

  const callesConFechas = calles.map((calle) => {
    const gantt =
      ganttData.fechasPorGrupo[getGroupKey(calle.hoja)] ||
      ganttData.fechasPorGrupo[getGroupKey(calle.nombre)];

    if (!gantt) {
      const todasConFecha = calle.planillas.every(
        (planilla) => planilla.fecha_inicio && planilla.fecha_fin
      );

      if (todasConFecha || (calle.fecha_inicio && calle.fecha_fin)) {
        advertencias.push({
          hoja: calle.hoja,
          fila: calle.fila,
          message: `No se encontró fecha de Gantt para "${calle.hoja}", se usarán las fechas detectadas en la misma carta Gantt.`,
        });
      } else {
        errores.push({
          hoja: calle.hoja,
          fila: calle.fila,
          message: `No se encontró fecha de Gantt para el grupo "${calle.hoja}".`,
        });
      }

      return calle;
    }

    return {
      ...calle,
      grupo_gantt: gantt.grupo,
      fecha_inicio: calle.fecha_inicio || gantt.fecha_inicio,
      fecha_fin: calle.fecha_fin || gantt.fecha_fin,
      planillas: calle.planillas.map((planilla) => ({
        ...planilla,
        fecha_inicio: gantt.fecha_inicio,
        fecha_fin: gantt.fecha_fin,
        fecha_origen: "gantt",
      })),
    };
  });

  return {
    calles: callesConFechas,
    errores,
    advertencias,
  };
}

module.exports = {
  _private: {
    parseNumber,
  },
  applyGanttDates,
  parseGanttWorkbook,
};
