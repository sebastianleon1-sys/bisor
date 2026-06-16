ALTER TABLE planillas
ADD COLUMN IF NOT EXISTS costo_unitario_uf NUMERIC(12,4) NOT NULL DEFAULT 0;

ALTER TABLE planillas
DROP CONSTRAINT IF EXISTS planillas_costo_unitario_uf_check;

ALTER TABLE planillas
ADD CONSTRAINT planillas_costo_unitario_uf_check
CHECK (costo_unitario_uf >= 0);
