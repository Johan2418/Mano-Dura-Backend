-- 002_movimientos_inmutables.sql — El libro de movimientos es de solo inserción.
-- Cualquier UPDATE o DELETE sobre movimientos falla; las correcciones se hacen con un ajuste.

CREATE OR REPLACE FUNCTION impedir_cambio_movimientos() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El libro de movimientos no admite modificaciones ni borrados';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER movimientos_solo_insercion
  BEFORE UPDATE OR DELETE ON movimientos
  FOR EACH ROW EXECUTE FUNCTION impedir_cambio_movimientos();
