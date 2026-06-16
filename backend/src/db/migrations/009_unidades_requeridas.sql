INSERT INTO unidades_medida (nombre, activa, predeterminada)
VALUES
('ml', TRUE, TRUE),
('kg', TRUE, TRUE),
('pulgada cuadrada', TRUE, TRUE)
ON CONFLICT (nombre) DO UPDATE
SET activa = TRUE;
