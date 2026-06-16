CREATE TABLE IF NOT EXISTS organizaciones (
  id_organizacion BIGSERIAL PRIMARY KEY,
  nombre VARCHAR(150) NOT NULL,
  rut_empresa VARCHAR(12),
  estado VARCHAR(20) NOT NULL DEFAULT 'activa',
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT organizaciones_estado_check
  CHECK (estado IN ('activa', 'suspendida', 'inactiva'))
);

CREATE TABLE IF NOT EXISTS usuarios (
  id_usuario BIGSERIAL PRIMARY KEY,
  id_organizacion BIGINT REFERENCES organizaciones(id_organizacion) ON DELETE SET NULL,
  nombre VARCHAR(100) NOT NULL,
  apellido VARCHAR(100),
  rut VARCHAR(12) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol VARCHAR(30) NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'activo',
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT usuarios_rol_check
  CHECK (rol IN ('superadmin', 'admin', 'supervisor', 'lector')),

  CONSTRAINT usuarios_estado_check
  CHECK (estado IN ('activo', 'inactivo'))
);

CREATE TABLE IF NOT EXISTS obras (
  id_obra BIGSERIAL PRIMARY KEY,
  id_organizacion BIGINT NOT NULL REFERENCES organizaciones(id_organizacion) ON DELETE CASCADE,
  nombre VARCHAR(150) NOT NULL,
  descripcion TEXT,
  estado VARCHAR(20) NOT NULL DEFAULT 'activa',
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT obras_estado_check
  CHECK (estado IN ('activa', 'pausada', 'finalizada', 'archivada')),

  CONSTRAINT obras_nombre_org_unique
  UNIQUE (id_organizacion, nombre)
);

CREATE TABLE IF NOT EXISTS usuario_obra (
  id_usuario BIGINT NOT NULL REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
  id_obra BIGINT NOT NULL REFERENCES obras(id_obra) ON DELETE CASCADE,
  PRIMARY KEY (id_usuario, id_obra)
);

CREATE TABLE IF NOT EXISTS calles (
  id_calle BIGSERIAL PRIMARY KEY,
  id_obra BIGINT NOT NULL REFERENCES obras(id_obra) ON DELETE CASCADE,
  nombre VARCHAR(150) NOT NULL,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),
  eliminado BOOLEAN NOT NULL DEFAULT FALSE,
  eliminado_en TIMESTAMP,
  eliminado_por BIGINT REFERENCES usuarios(id_usuario),

  CONSTRAINT calles_nombre_obra_unique
  UNIQUE (id_obra, nombre)
);

CREATE TABLE IF NOT EXISTS tareas (
  id_tarea SERIAL PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL UNIQUE,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  predeterminada BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS unidades_medida (
  id_unidad SERIAL PRIMARY KEY,
  nombre VARCHAR(50) NOT NULL UNIQUE,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  predeterminada BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS oficios (
  id_oficio SERIAL PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL UNIQUE,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  predeterminado BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS maquinarias (
  id_maquinaria BIGSERIAL PRIMARY KEY,
  id_organizacion BIGINT NOT NULL REFERENCES organizaciones(id_organizacion) ON DELETE CASCADE,
  nombre VARCHAR(120) NOT NULL,
  patente VARCHAR(30) NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'activa',
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT maquinarias_estado_check
  CHECK (estado IN ('activa', 'inactiva')),

  CONSTRAINT maquinaria_patente_org_unique
  UNIQUE (id_organizacion, patente)
);

CREATE TABLE IF NOT EXISTS maquinaria_obra (
  id_maquinaria BIGINT NOT NULL REFERENCES maquinarias(id_maquinaria) ON DELETE CASCADE,
  id_obra BIGINT NOT NULL REFERENCES obras(id_obra) ON DELETE CASCADE,
  PRIMARY KEY (id_maquinaria, id_obra)
);

CREATE TABLE IF NOT EXISTS trabajadores_obra (
  id_trabajador BIGSERIAL PRIMARY KEY,
  id_obra BIGINT NOT NULL REFERENCES obras(id_obra) ON DELETE CASCADE,
  id_oficio INT NOT NULL REFERENCES oficios(id_oficio),
  nombre VARCHAR(120) NOT NULL,
  apellido VARCHAR(120),
  rut VARCHAR(12),
  estado VARCHAR(20) NOT NULL DEFAULT 'activo',
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT trabajadores_estado_check
  CHECK (estado IN ('activo', 'inactivo'))
);

CREATE TABLE IF NOT EXISTS planillas (
  id_planilla BIGSERIAL PRIMARY KEY,
  id_calle BIGINT NOT NULL REFERENCES calles(id_calle) ON DELETE CASCADE,
  id_tarea INT NOT NULL REFERENCES tareas(id_tarea),
  id_unidad INT NOT NULL REFERENCES unidades_medida(id_unidad),
  mes SMALLINT NOT NULL,
  anio SMALLINT NOT NULL,
  meta_esperada NUMERIC(12,2) NOT NULL,
  tipo_meta VARCHAR(20) NOT NULL,
  dias_laborales_considerados NUMERIC(6,2) NOT NULL,
  fecha_inicio DATE,
  fecha_fin DATE,
  descripcion VARCHAR(50),
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),
  eliminado BOOLEAN NOT NULL DEFAULT FALSE,
  eliminado_en TIMESTAMP,
  eliminado_por BIGINT REFERENCES usuarios(id_usuario),

  CONSTRAINT planillas_mes_check
  CHECK (mes BETWEEN 1 AND 12),

  CONSTRAINT planillas_tipo_meta_check
  CHECK (tipo_meta IN ('mensual', 'semanal')),

  CONSTRAINT planillas_meta_check
  CHECK (meta_esperada >= 0),

  CONSTRAINT planillas_dias_check
  CHECK (dias_laborales_considerados > 0),

  CONSTRAINT planillas_fechas_check
  CHECK (
    fecha_inicio IS NULL
    OR fecha_fin IS NULL
    OR fecha_inicio <= fecha_fin
  ),

  CONSTRAINT planillas_descripcion_check
  CHECK (descripcion IS NULL OR char_length(descripcion) <= 50)
);

CREATE TABLE IF NOT EXISTS registros_diarios (
  id_registro BIGSERIAL PRIMARY KEY,
  id_planilla BIGINT NOT NULL REFERENCES planillas(id_planilla) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  tipo_registro VARCHAR(20) NOT NULL DEFAULT 'normal',
  avance_dia NUMERIC(12,2) NOT NULL DEFAULT 0,
  observacion TEXT,
  creado_por BIGINT REFERENCES usuarios(id_usuario),
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMP,
  eliminado BOOLEAN NOT NULL DEFAULT FALSE,
  eliminado_en TIMESTAMP,
  eliminado_por BIGINT REFERENCES usuarios(id_usuario),

  CONSTRAINT registros_tipo_check
  CHECK (tipo_registro IN ('normal', 'no_trabajado')),

  CONSTRAINT registros_avance_check
  CHECK (avance_dia >= 0),

  CONSTRAINT registro_unico_por_planilla_fecha
  UNIQUE (id_planilla, fecha)
);

CREATE TABLE IF NOT EXISTS uso_maquinaria (
  id_uso_maquinaria BIGSERIAL PRIMARY KEY,
  id_registro BIGINT NOT NULL REFERENCES registros_diarios(id_registro) ON DELETE CASCADE,
  id_maquinaria BIGINT NOT NULL REFERENCES maquinarias(id_maquinaria) ON DELETE CASCADE,
  rol_en_registro VARCHAR(20) NOT NULL,
  horas_trabajadas NUMERIC(8,2) NOT NULL,

  CONSTRAINT uso_maquinaria_rol_check
  CHECK (rol_en_registro IN ('principal', 'apoyo')),

  CONSTRAINT uso_maquinaria_horas_check
  CHECK (horas_trabajadas > 0)
);

CREATE TABLE IF NOT EXISTS uso_trabajador (
  id_uso_trabajador BIGSERIAL PRIMARY KEY,
  id_registro BIGINT NOT NULL REFERENCES registros_diarios(id_registro) ON DELETE CASCADE,
  id_trabajador BIGINT NOT NULL REFERENCES trabajadores_obra(id_trabajador) ON DELETE CASCADE,
  horas_trabajadas NUMERIC(8,2) NOT NULL,

  CONSTRAINT uso_trabajador_horas_check
  CHECK (horas_trabajadas > 0)
);

CREATE TABLE IF NOT EXISTS historial_cambios (
  id_historial BIGSERIAL PRIMARY KEY,
  entidad VARCHAR(80) NOT NULL,
  id_entidad BIGINT NOT NULL,
  accion VARCHAR(50) NOT NULL,
  valor_anterior JSONB,
  valor_nuevo JSONB,
  realizado_por BIGINT REFERENCES usuarios(id_usuario),
  fecha TIMESTAMP NOT NULL DEFAULT NOW()
);
