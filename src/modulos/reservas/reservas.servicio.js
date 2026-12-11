/**
 * reservas.servicio.js — Ciclo de vida de las reservas para retirar en el local.
 *
 * Pendiente → En preparación → Lista para retirar → Entregada; Cancelada y Vencida
 * devuelven el stock. Cada operación corre en una transacción con la reserva bloqueada.
 */
import { errorConflicto, errorNoEncontrado, errorProhibido, errorValidacion } from '../../compartido/errores.js';
import { aplicarDeltaStock } from '../productos/stock.js';
import * as productosRepo from '../productos/productos.repositorio.js';
import * as cuentasRepo from '../cuentas/cuentas.repositorio.js';
import * as repo from './reservas.repositorio.js';
import {
  ESTADOS,
  ESTADOS_CANCELABLES_POR_CLIENTE,
  SIGUIENTE_ESTADO,
  agruparItems,
  calcularDiferencias,
  efectosDeEntrega,
  esFinal,
  generarCodigo,
  totalReserva,
} from './reservas.reglas.js';

const INTENTOS_CODIGO = 20;

export const crearReservasServicio = ({ bd, config, cuentas, archivos, avisos }) => {
  const horas = config.reservaHorasVencimiento;

  // ---------- Presentación ----------

  const itemPublico = (i) => ({
    productoId: i.producto_id,
    nombre: i.nombre,
    precio: i.precio,
    cantidad: i.cantidad,
    subtotal: Math.round(i.precio * i.cantidad * 100) / 100,
  });

  /** El código de retiro solo lo ve el cliente dueño: el administrador debe pedírselo. */
  const reservaPublica = (r, items, usuario) => {
    const lista = items.map(itemPublico);
    return {
      id: r.id,
      clienteId: r.cliente_id,
      cliente: { id: r.cliente_id, nombre: r.cliente_nombre, telefono: r.cliente_telefono },
      estado: r.estado,
      codigo: usuario.rol === 'cliente' ? r.codigo : undefined,
      nota: r.nota,
      horaRetiro: r.hora_retiro,
      venceEn: r.vence_en,
      items: lista,
      total: totalReserva(lista),
      formaPago: r.forma_pago,
      montoPagado: r.monto_pagado,
      comprobanteArchivoId: r.comprobante_archivo_id,
      entregadaEn: r.entregada_en,
      creadaEn: r.creada_en,
      actualizadaEn: r.actualizada_en,
    };
  };

  const conItems = async (ej, reserva, usuario) =>
    reservaPublica(reserva, await repo.listarItems(ej, [reserva.id]), usuario);

  // ---------- Acceso ----------

  /** Busca la reserva y verifica que el usuario pueda verla (otro cliente → 404). */
  const obtenerAutorizada = async (ej, id, usuario, { bloquear = false } = {}) => {
    const reserva = await repo.buscarPorId(ej, id, { bloquear });
    if (!reserva) throw errorNoEncontrado('La reserva no existe.');
    if (usuario.rol === 'cliente' && reserva.cliente_id !== usuario.clienteId) {
      throw errorNoEncontrado('La reserva no existe.');
    }
    return reserva;
  };

  const exigirCliente = (usuario) => {
    if (!usuario.clienteId) throw errorProhibido('Tu usuario no tiene un cliente asociado.');
    return usuario.clienteId;
  };

  const validarHoraRetiro = (horaRetiro) => {
    if (horaRetiro && new Date(horaRetiro).getTime() < Date.now() - 60_000) {
      throw errorValidacion('La hora de retiro no puede estar en el pasado.', undefined, 'HORA_RETIRO_INVALIDA');
    }
  };

  // ---------- Stock ----------

  const devolverStock = async (tx, reservaId, motivo, usuarioId) => {
    const items = await repo.listarItems(tx, [reservaId]);
    for (const i of [...items].sort((a, b) => a.producto_id - b.producto_id)) {
      await aplicarDeltaStock(tx, {
        productoId: i.producto_id,
        delta: i.cantidad,
        motivo,
        referencia: `reserva ${reservaId}`,
        usuarioId,
      });
    }
  };

  /** Inserta con un código libre; ante un choque concurrente reintenta con otro (SAVEPOINT). */
  const insertarConCodigo = async (tx, datos) => {
    const enUso = await repo.codigosActivos(tx);
    for (let intento = 0; intento < INTENTOS_CODIGO; intento++) {
      let codigo = generarCodigo();
      for (let i = 0; enUso.has(codigo) && i < 50; i++) codigo = generarCodigo();
      await tx.consulta('SAVEPOINT codigo_reserva');
      try {
        const reserva = await repo.insertar(tx, { ...datos, codigo });
        await tx.consulta('RELEASE SAVEPOINT codigo_reserva');
        return reserva;
      } catch (error) {
        await tx.consulta('ROLLBACK TO SAVEPOINT codigo_reserva');
        if (error.code !== '23505') throw error;
        enUso.add(codigo);
      }
    }
    throw errorConflicto('CODIGO_NO_DISPONIBLE', 'No se pudo generar un código de retiro. Intenta de nuevo.');
  };

  // ---------- Vencimiento ----------

  /** Vence las reservas activas cuyo plazo pasó: devuelve el stock y no genera cargo. */
  const vencerReservasExpiradas = () =>
    bd.transaccion(async (tx) => {
      const vencidas = await repo.bloquearVencidas(tx);
      for (const r of vencidas) {
        await repo.cambiarEstado(tx, r.id, r.estado, ESTADOS.VENCIDA);
        await devolverStock(tx, r.id, 'vencimiento', null);
      }
      return vencidas.length;
    });

  const vencerSinFallar = async () => {
    try {
      await vencerReservasExpiradas();
    } catch (error) {
      console.error('[vencimiento] Falló el vencimiento perezoso:', error.message);
    }
  };

  // ---------- Consultas ----------

  const listar = async (usuario, { estado, clienteId } = {}) => {
    await vencerSinFallar();
    const filtro = usuario.rol === 'cliente' ? { clienteId: exigirCliente(usuario), estado } : { clienteId, estado };
    const reservas = await repo.listar(bd, filtro);
    const items = await repo.listarItems(bd, reservas.map((r) => r.id));
    return reservas.map((r) => reservaPublica(r, items.filter((i) => i.reserva_id === r.id), usuario));
  };

  const obtener = async (id, usuario) => {
    await vencerSinFallar();
    return conItems(bd, await obtenerAutorizada(bd, id, usuario), usuario);
  };

  // ---------- Cliente: crear, editar ----------

  const crear = async (usuario, { items, nota, horaRetiro }) => {
    const clienteId = exigirCliente(usuario);
    validarHoraRetiro(horaRetiro);
    const pedido = agruparItems(items);

    const reserva = await bd.transaccion(async (tx) => {
      await cuentas.verificarLimite(tx, clienteId);
      const nueva = await insertarConCodigo(tx, { clienteId, nota, horaRetiro, horasVencimiento: horas });
      for (const { productoId, cantidad } of pedido) {
        const producto = await aplicarDeltaStock(tx, {
          productoId,
          delta: -cantidad,
          motivo: 'reserva',
          referencia: `reserva ${nueva.id}`,
          usuarioId: usuario.id,
          exigirActivo: true,
        });
        await repo.insertarItem(tx, { reservaId: nueva.id, productoId, nombre: producto.nombre, precio: producto.precio, cantidad });
      }
      return conItems(tx, await repo.buscarPorId(tx, nueva.id), usuario);
    });

    await avisos.avisarAdmins({
      titulo: 'Nuevo pedido',
      cuerpo: `${reserva.cliente.nombre} reservó ${reserva.items.length} producto(s) por $${reserva.total.toFixed(2)}.`,
      datos: { tipo: 'reserva_nueva', reservaId: reserva.id },
    });
    return reserva;
  };

  const editar = async (id, usuario, { items, nota, horaRetiro }) => {
    validarHoraRetiro(horaRetiro);
    const nuevos = agruparItems(items);

    return bd.transaccion(async (tx) => {
      const reserva = await obtenerAutorizada(tx, id, usuario, { bloquear: true });
      if (reserva.estado !== ESTADOS.PENDIENTE) {
        throw errorConflicto('RESERVA_NO_EDITABLE', 'Solo se puede editar una reserva Pendiente.', { estado: reserva.estado });
      }
      const anteriores = await repo.listarItems(tx, [id]);
      const viejos = anteriores.map((i) => ({ productoId: i.producto_id, cantidad: i.cantidad }));
      const diferencias = calcularDiferencias(viejos, nuevos);

      for (const productoId of Object.keys(diferencias).map(Number).sort((a, b) => a - b)) {
        const diferencia = diferencias[productoId];
        await aplicarDeltaStock(tx, {
          productoId,
          delta: -diferencia,
          motivo: 'edicion_reserva',
          referencia: `reserva ${id}`,
          usuarioId: usuario.id,
          exigirActivo: diferencia > 0, // devolver stock siempre se permite
        });
      }

      // Se conserva el nombre y precio copiados para los productos que ya estaban.
      const copiados = new Map(anteriores.map((i) => [i.producto_id, i]));
      await repo.borrarItems(tx, id);
      for (const { productoId, cantidad } of nuevos) {
        const fuente = copiados.get(productoId) ?? (await productosRepo.buscarPorId(tx, productoId));
        await repo.insertarItem(tx, { reservaId: id, productoId, nombre: fuente.nombre, precio: fuente.precio, cantidad });
      }

      const actualizada = await repo.actualizarEdicion(tx, id, {
        nota: nota === undefined ? reserva.nota : nota,
        horaRetiro: horaRetiro === undefined ? reserva.hora_retiro : horaRetiro,
        horasVencimiento: horas,
      });
      if (!actualizada) throw errorConflicto('RESERVA_NO_EDITABLE', 'La reserva cambió de estado mientras se editaba.');
      return conItems(tx, await repo.buscarPorId(tx, id), usuario);
    });
  };

  // ---------- Administrador: avanzar ----------

  const avanzar = async (id, usuario, { estado: esperado } = {}) => {
    const reserva = await bd.transaccion(async (tx) => {
      const actual = await obtenerAutorizada(tx, id, usuario, { bloquear: true });
      const siguiente = SIGUIENTE_ESTADO[actual.estado];
      if (!siguiente || (esperado && esperado !== siguiente)) {
        throw errorConflicto('TRANSICION_INVALIDA', `No se puede pasar de "${actual.estado}" a "${esperado ?? 'siguiente'}".`, {
          estadoActual: actual.estado,
          siguientePermitido: siguiente ?? null,
        });
      }
      await repo.cambiarEstado(tx, id, actual.estado, siguiente);
      return conItems(tx, await repo.buscarPorId(tx, id), usuario);
    });

    if (reserva.estado === ESTADOS.LISTA) {
      await avisos.avisarCliente(reserva.clienteId, {
        titulo: 'Tu pedido está listo',
        cuerpo: `Tu reserva #${reserva.id} está lista para retirar. Recuerda tu código.`,
        datos: { tipo: 'reserva_lista', reservaId: reserva.id },
      });
    }
    return reserva;
  };

  // ---------- Cancelar ----------

  const cancelar = (id, usuario) =>
    bd.transaccion(async (tx) => {
      const reserva = await obtenerAutorizada(tx, id, usuario, { bloquear: true });
      if (esFinal(reserva.estado)) {
        throw errorConflicto('TRANSICION_INVALIDA', `La reserva ya está "${reserva.estado}".`, { estadoActual: reserva.estado });
      }
      if (usuario.rol === 'cliente' && !ESTADOS_CANCELABLES_POR_CLIENTE.includes(reserva.estado)) {
        throw errorConflicto('TRANSICION_INVALIDA', 'Tu pedido ya está listo: solo el administrador puede cancelarlo.', {
          estadoActual: reserva.estado,
        });
      }
      await repo.cambiarEstado(tx, id, reserva.estado, ESTADOS.CANCELADA, { canceladaPor: usuario.id });
      await devolverStock(tx, id, 'cancelacion', usuario.id);
      return conItems(tx, await repo.buscarPorId(tx, id), usuario);
    });

  // ---------- Entregar ----------

  const entregar = (id, usuario, { codigo, formaPago, montoPagado, comprobanteArchivoId }) =>
    bd.transaccion(async (tx) => {
      const reserva = await obtenerAutorizada(tx, id, usuario, { bloquear: true });
      if (reserva.estado !== ESTADOS.LISTA) {
        throw errorConflicto('TRANSICION_INVALIDA', 'Solo se puede entregar una reserva "Lista para retirar".', {
          estadoActual: reserva.estado,
        });
      }
      if (reserva.codigo !== codigo) throw errorConflicto('CODIGO_INCORRECTO', 'El código de retiro no es correcto.');

      const items = await repo.listarItems(tx, [id]);
      const total = totalReserva(items);
      if (formaPago === 'parcial' && !(montoPagado > 0 && montoPagado < total)) {
        throw errorValidacion(
          `En pago parcial el monto pagado debe ser mayor que 0 y menor que el total (${total.toFixed(2)}).`,
          { total },
          'MONTO_PAGADO_INVALIDO',
        );
      }
      if (comprobanteArchivoId) await archivos.verificarAcceso(tx, comprobanteArchivoId, usuario);

      const { cargo, pago } = efectosDeEntrega(total, formaPago, montoPagado);
      await repo.registrarEntrega(tx, id, { formaPago, montoPagado: pago, comprobanteArchivoId, entregadaPor: usuario.id });

      const base = { clienteId: reserva.cliente_id, referencia: String(id), creadoPor: usuario.id };
      await cuentasRepo.insertarMovimiento(tx, {
        ...base,
        tipo: 'cargo',
        monto: cargo,
        origen: 'reserva',
        descripcion: `Reserva #${id} entregada`,
      });
      if (pago > 0) {
        await cuentasRepo.insertarMovimiento(tx, {
          ...base,
          tipo: 'pago',
          monto: pago,
          origen: 'entrega',
          descripcion: `Pago al retirar la reserva #${id} (${formaPago})`,
        });
      }
      return conItems(tx, await repo.buscarPorId(tx, id), usuario);
    });

  return { listar, obtener, crear, editar, avanzar, cancelar, entregar, vencerReservasExpiradas };
};
