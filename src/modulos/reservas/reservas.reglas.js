/**
 * reservas.reglas.js — Reglas puras de las reservas (sin base de datos ni HTTP).
 *
 * Mantiene los nombres de estado de la app móvil (src/utils/solicitudes.js).
 */

export const ESTADOS = {
  PENDIENTE: 'Pendiente',
  EN_PREPARACION: 'En preparación',
  LISTA: 'Lista para retirar',
  ENTREGADA: 'Entregada',
  CANCELADA: 'Cancelada',
  VENCIDA: 'Vencida',
};

/** Único paso que el administrador puede avanzar desde cada estado (Entregada requiere /entregar). */
export const SIGUIENTE_ESTADO = {
  [ESTADOS.PENDIENTE]: ESTADOS.EN_PREPARACION,
  [ESTADOS.EN_PREPARACION]: ESTADOS.LISTA,
};

/** Estados que ocupan su código de retiro y mantienen el stock apartado. */
export const ESTADOS_ACTIVOS = [ESTADOS.PENDIENTE, ESTADOS.EN_PREPARACION, ESTADOS.LISTA];

/** El cliente puede cancelar antes de que el pedido esté listo (decisión A3). */
export const ESTADOS_CANCELABLES_POR_CLIENTE = [ESTADOS.PENDIENTE, ESTADOS.EN_PREPARACION];

export const FORMAS_PAGO = ['efectivo', 'transferencia', 'credito', 'parcial'];

export const esFinal = (estado) => !ESTADOS_ACTIVOS.includes(estado);

/** Une ítems repetidos del mismo producto y los ordena por id (orden fijo de bloqueo). */
export const agruparItems = (items) => {
  const cantidades = new Map();
  for (const { productoId, cantidad } of items) {
    cantidades.set(productoId, (cantidades.get(productoId) ?? 0) + cantidad);
  }
  return [...cantidades.entries()]
    .map(([productoId, cantidad]) => ({ productoId, cantidad }))
    .sort((a, b) => a.productoId - b.productoId);
};

/**
 * Diferencia por producto entre ítems viejos y nuevos: { [productoId]: nuevo − viejo }.
 * Positivo = hay que apartar más stock; negativo = hay que devolverlo.
 */
export const calcularDiferencias = (viejos, nuevos) => {
  const diferencias = {};
  for (const i of nuevos) diferencias[i.productoId] = (diferencias[i.productoId] ?? 0) + i.cantidad;
  for (const i of viejos) diferencias[i.productoId] = (diferencias[i.productoId] ?? 0) - i.cantidad;
  for (const id of Object.keys(diferencias)) if (diferencias[id] === 0) delete diferencias[id];
  return diferencias;
};

export const totalReserva = (items) =>
  Math.round(items.reduce((suma, i) => suma + i.precio * i.cantidad, 0) * 100) / 100;

/** Código de retiro de 4 dígitos con ceros a la izquierda ('0000'-'9999'). */
export const generarCodigo = (azar = Math.random) => String(Math.floor(azar() * 10000)).padStart(4, '0');

/**
 * Montos que genera una entrega según la forma de pago (sección 3.2.1):
 * siempre un cargo por el total; el pago depende de la forma elegida.
 */
export const efectosDeEntrega = (total, formaPago, montoPagado) => {
  switch (formaPago) {
    case 'efectivo':
    case 'transferencia':
      return { cargo: total, pago: total };
    case 'credito':
      return { cargo: total, pago: 0 };
    case 'parcial':
      return { cargo: total, pago: montoPagado };
    default:
      throw new Error(`Forma de pago desconocida: ${formaPago}`);
  }
};
