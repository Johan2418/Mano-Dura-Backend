/**
 * bd.js — Adaptador de base de datos.
 *
 * Interfaz común: { consulta(sql, params), transaccion(async (cliente) => ...), cerrar() }.
 * `consulta` devuelve { filas, cantidad }. Dentro de una transacción, `cliente`
 * expone la misma `consulta` y `ejecutarScript(sql)` (varias sentencias, sin parámetros). Hay dos implementaciones: pg (Pool) y PGlite (pruebas).
 *
 * NUMERIC y BIGINT se convierten a número de JavaScript al leer.
 */
import pg from 'pg';

const OID_NUMERIC = 1700;
const OID_INT8 = 20;

const aNumero = (v) => (v === null ? null : Number(v));

const normalizar = (resultado) => ({
  filas: resultado.rows,
  cantidad: resultado.rowCount ?? resultado.affectedRows ?? resultado.rows.length,
});

/** Adaptador para PostgreSQL real (Neon) usando un Pool de pg. */
export const crearBdPg = (urlConexion) => {
  pg.types.setTypeParser(OID_NUMERIC, aNumero);
  pg.types.setTypeParser(OID_INT8, aNumero);

  const usarSsl = /sslmode=(require|verify-full|verify-ca)/.test(urlConexion);
  // Se quita sslmode de la URL para que la opción ssl explícita mande.
  const connectionString = urlConexion.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, '');
  const pool = new pg.Pool({
    connectionString,
    ssl: usarSsl ? { rejectUnauthorized: true } : undefined,
    max: 10,
  });
  pool.on('error', (error) => console.error('[bd] Error en conexión inactiva:', error.message));

  const consulta = async (sql, params = []) => normalizar(await pool.query(sql, params));

  const transaccion = async (trabajo) => {
    const conexion = await pool.connect();
    try {
      await conexion.query('BEGIN');
      const cliente = {
        consulta: async (sql, params = []) => normalizar(await conexion.query(sql, params)),
        ejecutarScript: async (sql) => { await conexion.query(sql); },
      };
      const resultado = await trabajo(cliente);
      await conexion.query('COMMIT');
      return resultado;
    } catch (error) {
      await conexion.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      conexion.release();
    }
  };

  return { consulta, transaccion, cerrar: () => pool.end() };
};

/** Adaptador para PGlite (Postgres embebido, usado en pruebas y humo local). */
export const crearBdPglite = async (opciones = {}) => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite({
    ...opciones,
    parsers: { [OID_NUMERIC]: aNumero, [OID_INT8]: aNumero },
  });
  await db.waitReady;

  const consulta = async (sql, params = []) => normalizar(await db.query(sql, params));

  const transaccion = (trabajo) =>
    db.transaction(async (tx) => {
      const cliente = {
        consulta: async (sql, params = []) => normalizar(await tx.query(sql, params)),
        ejecutarScript: async (sql) => { await tx.exec(sql); },
      };
      return trabajo(cliente);
    });

  return {
    consulta,
    transaccion,
    cerrar: () => db.close(),
  };
};
