export const ROLES_ADMIN_OBRA = ["admin", "oficina_tecnica"];
export const ROLES_REGISTRO_DIARIO = ["admin", "oficina_tecnica", "supervisor"];
export const ROLES_COSTOS = ["admin", "oficina_tecnica"];

export function puedeAdministrarObra(usuario) {
  return ROLES_ADMIN_OBRA.includes(usuario?.rol);
}

export function puedeRegistrarDiario(usuario) {
  return ROLES_REGISTRO_DIARIO.includes(usuario?.rol);
}

export function puedeVerCostos(usuario) {
  return ROLES_COSTOS.includes(usuario?.rol);
}

export function esAdminEmpresa(usuario) {
  return usuario?.rol === "admin";
}

export function esCarchecker(usuario) {
  return usuario?.rol === "carchecker";
}
