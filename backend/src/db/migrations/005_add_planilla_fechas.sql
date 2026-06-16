ALTER TABLE planillas
  ADD COLUMN IF NOT EXISTS fecha_inicio DATE,
  ADD COLUMN IF NOT EXISTS fecha_fin DATE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'planillas_fechas_check'
  ) THEN
    ALTER TABLE planillas
      ADD CONSTRAINT planillas_fechas_check
      CHECK (
        fecha_inicio IS NULL
        OR fecha_fin IS NULL
        OR fecha_inicio <= fecha_fin
      );
  END IF;
END $$;
