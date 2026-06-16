CREATE TABLE IF NOT EXISTS solicitudes_recursos (
  id_solicitud BIGSERIAL PRIMARY KEY,
  id_obra BIGINT NOT NULL REFERENCES obras(id_obra) ON DELETE CASCADE,
  id_solicitante BIGINT NOT NULL REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
  id_revisor BIGINT REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
  tipo_recurso VARCHAR(20) NOT NULL,
  payload JSONB NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
  motivo_rechazo TEXT,
  id_recurso_creado BIGINT,
  creado_en TIMESTAMP NOT NULL DEFAULT NOW(),
  revisado_en TIMESTAMP,

  CONSTRAINT solicitudes_recursos_tipo_check
  CHECK (tipo_recurso IN ('maquinaria', 'trabajador')),

  CONSTRAINT solicitudes_recursos_estado_check
  CHECK (estado IN ('pendiente', 'aprobada', 'rechazada'))
);

CREATE INDEX IF NOT EXISTS idx_solicitudes_recursos_obra_estado
  ON solicitudes_recursos (id_obra, estado, creado_en DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_recursos_solicitante
  ON solicitudes_recursos (id_solicitante, creado_en DESC);

CREATE TABLE IF NOT EXISTS notificaciones (
  id_notificacion BIGSERIAL PRIMARY KEY,
  id_usuario BIGINT NOT NULL REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
  id_obra BIGINT REFERENCES obras(id_obra) ON DELETE CASCADE,
  tipo VARCHAR(50) NOT NULL,
  titulo VARCHAR(160) NOT NULL,
  mensaje TEXT NOT NULL,
  metadata JSONB,
  leida BOOLEAN NOT NULL DEFAULT FALSE,
  creada_en TIMESTAMP NOT NULL DEFAULT NOW(),
  leida_en TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario_leida
  ON notificaciones (id_usuario, leida, creada_en DESC);
