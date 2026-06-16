INSERT INTO unidades_medida (nombre, activa, predeterminada)
VALUES
('m²', TRUE, TRUE),
('m³', TRUE, TRUE),
('metros lineales', TRUE, TRUE),
('ml', TRUE, TRUE),
('kg', TRUE, TRUE),
('pulgada cuadrada', TRUE, TRUE),
('unidad', TRUE, TRUE),
('viajes', TRUE, TRUE),
('horas', TRUE, TRUE),
('toneladas', TRUE, TRUE)
ON CONFLICT (nombre) DO NOTHING;
