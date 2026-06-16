DROP TABLE IF EXISTS planilla_material_traslados;

ALTER TABLE registros_diarios
  DROP CONSTRAINT IF EXISTS registros_material_m3_check,
  DROP COLUMN IF EXISTS id_material,
  DROP COLUMN IF EXISTS m3_pedidos,
  DROP COLUMN IF EXISTS m3_usado_material;

DROP TABLE IF EXISTS materiales_obra;
