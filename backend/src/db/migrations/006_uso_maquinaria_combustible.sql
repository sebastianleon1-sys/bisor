ALTER TABLE uso_maquinaria
  ADD COLUMN IF NOT EXISTS combustible_litros NUMERIC(10,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uso_maquinaria_combustible_check'
  ) THEN
    ALTER TABLE uso_maquinaria
      ADD CONSTRAINT uso_maquinaria_combustible_check
      CHECK (combustible_litros IS NULL OR combustible_litros >= 0);
  END IF;
END $$;
