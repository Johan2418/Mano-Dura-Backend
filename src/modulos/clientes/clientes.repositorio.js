/** clientes.repositorio.js — SQL de clientes (con o sin cuenta en la app). */
import { SQL_DEUDAS_POR_CLIENTE } from '../cuentas/cuentas.repositorio.js';

const SELECT_CLIENTE = `
  SELECT c.*, u.correo, COALESCE(d.deuda, 0) AS deuda
    FROM clientes c
    LEFT JOIN usuarios u ON u.id = c.usuario_id
    LEFT JOIN (${SQL_DEUDAS_POR_CLIENTE}) d ON d.cliente_id = c.id`;

export const buscarPorTelefono = async (ej, telefono, { bloquear = false } = {}) => {
  const { filas } = await ej.consulta(
    `SELECT * FROM clientes WHERE telefono = $1 ${bloquear ? 'FOR UPDATE' : ''}`,
    [telefono],
  );
  return filas[0] ?? null;
};

export const buscarPorId = async (ej, id) => {
  const { filas } = await ej.consulta('SELECT * FROM clientes WHERE id = $1', [id]);
  return filas[0] ?? null;
};

export const buscarPorUsuario = async (ej, usuarioId) => {
  const { filas } = await ej.consulta('SELECT * FROM clientes WHERE usuario_id = $1', [usuarioId]);
  return filas[0] ?? null;
};

export const crear = async (ej, { nombre, telefono, usuarioId = null, limiteCredito = null }) => {
  const { filas } = await ej.consulta(
    `INSERT INTO clientes (nombre, telefono, usuario_id, limite_credito) VALUES ($1, $2, $3, $4) RETURNING *`,
    [nombre, telefono, usuarioId, limiteCredito],
  );
  return filas[0];
};

export const vincularUsuario = async (ej, id, usuarioId) => {
  const { filas } = await ej.consulta(
    `UPDATE clientes SET usuario_id = $2, actualizado_en = now()
      WHERE id = $1 AND usuario_id IS NULL RETURNING *`,
    [id, usuarioId],
  );
  return filas[0];
};

export const actualizarLimite = async (ej, id, limite) => {
  const { filas } = await ej.consulta(
    `UPDATE clientes SET limite_credito = $2, actualizado_en = now() WHERE id = $1 RETURNING *`,
    [id, limite],
  );
  return filas[0] ?? null;
};

export const listarConDeuda = async (ej, { busqueda } = {}) => {
  const params = [];
  let filtro = '';
  if (busqueda) {
    params.push(`%${busqueda}%`);
    filtro = 'WHERE c.nombre ILIKE $1 OR c.telefono LIKE $1';
  }
  const { filas } = await ej.consulta(`${SELECT_CLIENTE} ${filtro} ORDER BY c.nombre, c.id`, params);
  return filas;
};

export const obtenerConDeuda = async (ej, id) => {
  const { filas } = await ej.consulta(`${SELECT_CLIENTE} WHERE c.id = $1`, [id]);
  return filas[0] ?? null;
};
