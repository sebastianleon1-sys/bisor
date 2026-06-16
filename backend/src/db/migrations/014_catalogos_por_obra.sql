ALTER TABLE tareas
ADD COLUMN IF NOT EXISTS id_obra BIGINT REFERENCES obras(id_obra) ON DELETE CASCADE;

ALTER TABLE oficios
ADD COLUMN IF NOT EXISTS id_obra BIGINT REFERENCES obras(id_obra) ON DELETE CASCADE;

ALTER TABLE tareas
DROP CONSTRAINT IF EXISTS tareas_nombre_key;

ALTER TABLE oficios
DROP CONSTRAINT IF EXISTS oficios_nombre_key;

WITH tareas_usadas AS (
  SELECT DISTINCT
    c.id_obra,
    t.id_tarea AS id_tarea_original,
    t.nombre,
    t.activa,
    t.predeterminada
  FROM planillas p
  INNER JOIN calles c
    ON c.id_calle = p.id_calle
  INNER JOIN tareas t
    ON t.id_tarea = p.id_tarea
  WHERE t.id_obra IS NULL
),
tareas_creadas AS (
  INSERT INTO tareas (id_obra, nombre, activa, predeterminada)
  SELECT
    id_obra,
    nombre,
    activa,
    predeterminada
  FROM tareas_usadas
  RETURNING id_tarea, id_obra, nombre
)
UPDATE planillas p
SET id_tarea = tc.id_tarea
FROM calles c, tareas t_original, tareas_creadas tc
WHERE c.id_calle = p.id_calle
  AND t_original.id_tarea = p.id_tarea
  AND tc.id_obra = c.id_obra
  AND LOWER(tc.nombre) = LOWER(t_original.nombre);

WITH oficios_usados AS (
  SELECT DISTINCT
    tr.id_obra,
    o.id_oficio AS id_oficio_original,
    o.nombre,
    o.activo,
    o.predeterminado
  FROM trabajadores_obra tr
  INNER JOIN oficios o
    ON o.id_oficio = tr.id_oficio
  WHERE o.id_obra IS NULL
),
oficios_creados AS (
  INSERT INTO oficios (id_obra, nombre, activo, predeterminado)
  SELECT
    id_obra,
    nombre,
    activo,
    predeterminado
  FROM oficios_usados
  RETURNING id_oficio, id_obra, nombre
)
UPDATE trabajadores_obra tr
SET id_oficio = oc.id_oficio
FROM oficios o_original, oficios_creados oc
WHERE o_original.id_oficio = tr.id_oficio
  AND oc.id_obra = tr.id_obra
  AND LOWER(oc.nombre) = LOWER(o_original.nombre);

DELETE FROM tareas
WHERE id_obra IS NULL;

DELETE FROM oficios
WHERE id_obra IS NULL;

ALTER TABLE tareas
ALTER COLUMN id_obra SET NOT NULL;

ALTER TABLE oficios
ALTER COLUMN id_obra SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tareas_obra_nombre_lower_unique
ON tareas (id_obra, LOWER(nombre));

CREATE UNIQUE INDEX IF NOT EXISTS oficios_obra_nombre_lower_unique
ON oficios (id_obra, LOWER(nombre));
