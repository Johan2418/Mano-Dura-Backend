/**
 * cuentas.repositorio.js — SQL del libro de movimientos (solo INSERT y SELECT).
 *
 * deuda = Σ cargos − Σ pagos + Σ ajustes (los ajustes llevan signo).
 */

export const SQL_EFECTO = `CASE tipo WHEN 'pago' THEN -monto ELSE monto END`;

export const SQL_DEUDAS_POR_CLIENTE = `
  SELECT cliente_id, SUM(${SQL_EFECTO}) AS deuda FROM movimientos GROUP BY cliente_id`;

export const insertarMovimiento = async (ej, m) => {
  const { filas } = await ej.consulta(
    `INSERT INTO movimientos (cliente_id, tipo, monto, origen, referencia, descripcion, creado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [m.clienteId, m.tipo, m.monto, m.origen, m.referencia ?? null, m.descripcion ?? null, m.creadoPor ?? null],
  );
  return filas[0];
};

export const calcularDeuda = async (ej, clienteId) => {
  const { filas } = await ej.consulta(
    `SELECT COALESCE(SUM(${SQL_EFECTO}), 0) AS deuda FROM movimientos WHERE cliente_id = $1`,
    [clienteId],
  );
  return filas[0].deuda;
};

export const listarMovimientos = async (ej, clienteId) => {
  const { filas } = await ej.consulta(
    `SELECT * FROM movimientos WHERE cliente_id = $1 ORDER BY creado_en DESC, id DESC`,
    [clienteId],
  );
  return filas;
};
