ALTER TABLE usuarios
  DROP CONSTRAINT IF EXISTS usuarios_rol_check;

ALTER TABLE usuarios
  ADD CONSTRAINT usuarios_rol_check
  CHECK (
    rol IN (
      'superadmin',
      'admin',
      'oficina_tecnica',
      'supervisor',
      'carchecker',
      'lector'
    )
  );
