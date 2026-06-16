-- Keep only the 5 required units: ml, m2, m3, kg, pulgadas cuadradas
DELETE FROM unidades_medida
WHERE nombre NOT IN ('ml', 'm2', 'm3', 'kg', 'pulgadas cuadradas')
  AND NOT EXISTS (
    SELECT 1
    FROM planillas p
    WHERE p.id_unidad = unidades_medida.id_unidad
  );
