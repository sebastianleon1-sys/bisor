ALTER TABLE uso_maquinaria
  ADD COLUMN IF NOT EXISTS observacion TEXT;

ALTER TABLE uso_trabajador
  ADD COLUMN IF NOT EXISTS observacion TEXT;
