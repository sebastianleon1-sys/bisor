CREATE INDEX IF NOT EXISTS idx_obras_org_fecha
  ON obras (id_organizacion, fecha_creacion DESC);

CREATE INDEX IF NOT EXISTS idx_usuario_obra_obra_usuario
  ON usuario_obra (id_obra, id_usuario);

CREATE INDEX IF NOT EXISTS idx_calles_obra_activas_nombre
  ON calles (id_obra, nombre)
  WHERE eliminado = FALSE;

CREATE INDEX IF NOT EXISTS idx_calles_eliminadas_obra_fecha
  ON calles (id_obra, eliminado_en DESC)
  WHERE eliminado = TRUE;

CREATE INDEX IF NOT EXISTS idx_planillas_calle_activas_periodo
  ON planillas (id_calle, anio DESC, mes DESC, fecha_inicio, id_tarea)
  WHERE eliminado = FALSE;

CREATE INDEX IF NOT EXISTS idx_planillas_calle_eliminadas_fecha
  ON planillas (id_calle, eliminado_en DESC)
  WHERE eliminado = TRUE;

CREATE INDEX IF NOT EXISTS idx_planillas_tarea_activas
  ON planillas (id_tarea)
  WHERE eliminado = FALSE;

CREATE INDEX IF NOT EXISTS idx_planillas_unidad_activas
  ON planillas (id_unidad)
  WHERE eliminado = FALSE;

CREATE INDEX IF NOT EXISTS idx_registros_planilla_activos_fecha
  ON registros_diarios (id_planilla, fecha)
  WHERE eliminado = FALSE;

CREATE INDEX IF NOT EXISTS idx_registros_planilla_normales_fecha
  ON registros_diarios (id_planilla, fecha)
  INCLUDE (avance_dia)
  WHERE eliminado = FALSE AND tipo_registro = 'normal';

CREATE INDEX IF NOT EXISTS idx_registros_eliminados_planilla_fecha
  ON registros_diarios (id_planilla, eliminado_en DESC)
  WHERE eliminado = TRUE;

CREATE INDEX IF NOT EXISTS idx_uso_maquinaria_registro
  ON uso_maquinaria (id_registro);

CREATE INDEX IF NOT EXISTS idx_uso_maquinaria_maquinaria
  ON uso_maquinaria (id_maquinaria);

CREATE INDEX IF NOT EXISTS idx_uso_trabajador_registro
  ON uso_trabajador (id_registro);

CREATE INDEX IF NOT EXISTS idx_uso_trabajador_trabajador
  ON uso_trabajador (id_trabajador);

CREATE INDEX IF NOT EXISTS idx_maquinaria_obra_obra_maquinaria
  ON maquinaria_obra (id_obra, id_maquinaria);

CREATE INDEX IF NOT EXISTS idx_trabajadores_obra_estado_nombre
  ON trabajadores_obra (id_obra, estado, nombre, apellido);
