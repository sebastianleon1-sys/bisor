CREATE TABLE IF NOT EXISTS calle_grupos (
  id_grupo BIGSERIAL PRIMARY KEY,
  id_obra BIGINT NOT NULL REFERENCES obras(id_obra) ON DELETE CASCADE,
  nombre VARCHAR(150) NOT NULL,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT calle_grupos_nombre_obra_unique
  UNIQUE (id_obra, nombre)
);

ALTER TABLE calles
  ADD COLUMN IF NOT EXISTS id_grupo BIGINT REFERENCES calle_grupos(id_grupo) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_calle_grupos_obra_nombre
  ON calle_grupos (id_obra, nombre);

CREATE INDEX IF NOT EXISTS idx_calles_grupo_activas_nombre
  ON calles (id_grupo, nombre)
  WHERE eliminado = FALSE;
