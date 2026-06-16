function normalizeRut(rut) {
  if (!rut || typeof rut !== "string") {
    return "";
  }

  const clean = rut
    .replace(/\./g, "")
    .replace(/-/g, "")
    .replace(/\s/g, "")
    .toUpperCase();

  if (clean.length < 2) {
    return clean;
  }

  const body = clean.slice(0, -1);
  const dv = clean.slice(-1);

  return `${body}-${dv}`;
}

module.exports = {
  normalizeRut,
};