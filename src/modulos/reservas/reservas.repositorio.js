/** reservas.repositorio.js — SQL de reservas y sus ítems. */
import { ESTADOS, ESTADOS_ACTIVOS } from './reservas.reglas.js';

const SELECT_RESERVA = `
  SELECT r.*, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono, c.usuario_id AS cliente_usuario_id
    FROM reservas r JOIN clientes c ON c.id = r.cliente_id`;

export const codigosActivos = async (ej) => {
  const { filas } = await ej.consulta('SELECT codigo FROM reservas WHERE estado = ANY($1)', [ESTADOS_ACTIVOS]);
  return new Set(filas.map((f) => f.codigo));
};

/** Inserta la reserva; vence_en = (hora de retiro o ahora) + horas de plazo. */
export const insertar = async (ej, { clienteId, codigo, nota, horaRetiro, horasVencimiento }) => {
  const { filas } = await ej.consulta(
    `INSERT INTO reservas (cliente_id, codigo, nota, hora_retiro, vence_en)
     VALUES ($1, $2, $3, $4::timestamptz, COALESCE($4::timestamptz, now()) + $5 * interval '1 hour')
     RETURNING *`,
    [clienteId, codigo, nota ?? null, horaRetiro ?? null, horasVencimiento],
  );
  return filas[0];
};

export const insertarItem = (ej, i) =>
  ej.consulta(
    `INSERT INTO reserva_items (reserva_id, producto_id, nombre, precio, cantidad) VALUES ($1, $2, $3, $4, $5)`,
    [i.reservaId, i.productoId, i.nombre, i.precio, i.cantidad],
  );

export const borrarItems = (ej, reservaId) => ej.consulta('DELETE FROM reserva_items WHERE reserva_id = $1', [reservaId]);

export const buscarPorId = async (ej, id, { bloquear = false } = {}) => {
  const { filas } = await ej.consulta(`${SELECT_RESERVA} WHERE r.id = $1 ${bloquear ? 'FOR UPDATE OF r' : ''}`, [id]);
  return filas[0] ?? null;
};

export const listarItems = async (ej, reservaIds) => {
  if (reservaIds.length === 0) return [];
  const { filas } = await ej.consulta(
    'SELECT * FROM reserva_items WHERE reserva_id = ANY($1) ORDER BY reserva_id, id',
    [reservaIds],
  );
  return filas;
};

export const listar = async (ej, { clienteId, estado } = {}) => {
  const condiciones = [];
  const params = [];
  if (clienteId) {
    params.push(clienteId);
    condiciones.push(`r.cliente_id = $${params.length}`);
  }
  if (estado) {
    params.push(estado);
    condiciones.push(`r.estado = $${params.length}`);
  }
  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const { filas } = await ej.consulta(`${SELECT_RESERVA} ${donde} ORDER BY r.creada_en DESC, r.id DESC`, params);
  return filas;
};

/** Cambia el estado solo si sigue en `estadoActual` (evita pisar cambios concurrentes). */
export const cambiarEstado = async (ej, id, estadoActual, estadoNuevo, { canceladaPor = null } = {}) => {
  const { filas } = await ej.consulta(
    `UPDATE reservas SET estado = $3, cancelada_por = COALESCE($4, cancelada_por), actualizada_en = now()
      WHERE id = $1 AND estado = $2 RETURNING *`,
    [id, estadoActual, estadoNuevo, canceladaPor],
  );
  return filas[0] ?? null;
};

export const actualizarEdicion = async (ej, id, { nota, horaRetiro, horasVencimiento }) => {
  const { filas } = await ej.consulta(
    `UPDATE reservas
        SET nota = $2, hora_retiro = $3::timestamptz,
            vence_en = COALESCE($3::timestamptz, creada_en) + $4 * interval '1 hour',
            actualizada_en = now()
      WHERE id = $1 AND estado = $5 RETURNING *`,
    [id, nota ?? null, horaRetiro ?? null, horasVencimiento, ESTADOS.PENDIENTE],
  );
  return filas[0] ?? null;
};

export const registrarEntrega = async (ej, id, { formaPago, montoPagado, comprobanteArchivoId, entregadaPor }) => {
  const { filas } = await ej.consulta(
    `UPDATE reservas
        SET estado = $2, forma_pago = $3, monto_pagado = $4, comprobante_archivo_id = $5,
            entregada_por = $6, entregada_en = now(), actualizada_en = now()
      WHERE id = $1 AND estado = $7 RETURNING *`,
    [id, ESTADOS.ENTREGADA, formaPago, montoPagado, comprobanteArchivoId ?? null, entregadaPor, ESTADOS.LISTA],
  );
  return filas[0] ?? null;
};

/** Bloquea las reservas activas ya vencidas (las que otra transacción tiene tomadas se saltan). */
export const bloquearVencidas = async (ej) => {
  const { filas } = await ej.consulta(
    `SELECT id, estado FROM reservas
      WHERE estado = ANY($1) AND vence_en <= now()
      ORDER BY id
      FOR UPDATE SKIP LOCKED`,
    [ESTADOS_ACTIVOS],
  );
  return filas;
};
