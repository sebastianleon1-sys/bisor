DO $$
DECLARE
  unidad_destino INT;
  unidad_antigua INT;
BEGIN
  SELECT id_unidad
  INTO unidad_destino
  FROM unidades_medida
  WHERE LOWER(nombre) = 'unidad'
  LIMIT 1;

  IF unidad_destino IS NULL THEN
    SELECT id_unidad
    INTO unidad_antigua
    FROM unidades_medida
    WHERE nombre IN ('N°', 'Nº', 'Nro', 'Nro.', 'numero', 'número')
    ORDER BY id_unidad
    LIMIT 1;

    unidad_destino := unidad_antigua;

    IF unidad_destino IS NOT NULL THEN
    UPDATE unidades_medida
    SET nombre = 'unidad'
      WHERE id_unidad = unidad_destino;
    END IF;
  END IF;

  IF unidad_destino IS NULL THEN
    INSERT INTO unidades_medida (nombre, activa, predeterminada)
    VALUES ('unidad', TRUE, TRUE)
    RETURNING id_unidad INTO unidad_destino;
  END IF;

  UPDATE planillas
  SET id_unidad = unidad_destino
  WHERE id_unidad IN (
    SELECT id_unidad
    FROM unidades_medida
    WHERE nombre IN ('N°', 'Nº', 'Nro', 'Nro.', 'numero', 'número', 'unidades')
      AND id_unidad <> unidad_destino
  );

  DELETE FROM unidades_medida
  WHERE nombre IN ('N°', 'Nº', 'Nro', 'Nro.', 'numero', 'número', 'unidades')
    AND id_unidad <> unidad_destino;
END $$;

INSERT INTO unidades_medida (nombre, activa, predeterminada)
VALUES ('unidad', TRUE, TRUE)
ON CONFLICT (nombre) DO UPDATE
SET activa = TRUE,
    predeterminada = TRUE;

ALTER TABLE registros_diarios
ADD COLUMN IF NOT EXISTS m3_transportados NUMERIC(12,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'registros_m3_transportados_check'
  ) THEN
    ALTER TABLE registros_diarios
    ADD CONSTRAINT registros_m3_transportados_check
    CHECK (m3_transportados IS NULL OR m3_transportados >= 0);
  END IF;
END $$;
