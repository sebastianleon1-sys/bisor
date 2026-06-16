ALTER TABLE uso_trabajador
  DROP CONSTRAINT IF EXISTS uso_trabajador_id_trabajador_fkey;

ALTER TABLE uso_trabajador
  ADD CONSTRAINT uso_trabajador_id_trabajador_fkey
  FOREIGN KEY (id_trabajador)
  REFERENCES trabajadores_obra(id_trabajador)
  ON DELETE CASCADE;

ALTER TABLE uso_maquinaria
  DROP CONSTRAINT IF EXISTS uso_maquinaria_id_maquinaria_fkey;

ALTER TABLE uso_maquinaria
  ADD CONSTRAINT uso_maquinaria_id_maquinaria_fkey
  FOREIGN KEY (id_maquinaria)
  REFERENCES maquinarias(id_maquinaria)
  ON DELETE CASCADE;
