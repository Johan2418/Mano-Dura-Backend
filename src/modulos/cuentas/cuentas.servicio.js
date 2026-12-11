/**
 * cuentas.servicio.js — Deuda y libro de movimientos de cada cliente.
 *
 * La deuda nunca se guarda: siempre se calcula sumando movimientos.
 * Las correcciones se hacen con ajustes; nada se edita ni se borra.
 */
import { errorConflicto, errorNoEncontrado } from '../../compartido/errores.js';
import * as repo from './cuentas.repositorio.js';
import * as clientesRepo from '../clientes/clientes.repositorio.js';

export const movimientoPublico = (m) => ({
  id: m.id,
  clienteId: m.cliente_id,
  tipo: m.tipo,
  monto: m.monto,
  efecto: m.tipo === 'pago' ? -m.monto : m.monto,
  origen: m.origen,
  referencia: m.referencia,
  descripcion: m.descripcion,
  creadoPor: m.creado_por,
  creadoEn: m.creado_en,
});

const redondear = (n) => Math.round(n * 100) / 100;

export const crearCuentasServicio = ({ bd, config }) => {
  const limiteDe = (cliente) => cliente.limite_credito ?? config.limiteCreditoDefecto;

  const obtenerCliente = async (ej, clienteId) => {
    const cliente = await clientesRepo.buscarPorId(ej, clienteId);
    if (!cliente) throw errorNoEncontrado('El cliente no existe.');
    return cliente;
  };

  const resumen = async (clienteId) => {
    const cliente = await obtenerCliente(bd, clienteId);
    const [deuda, movimientos] = await Promise.all([
      repo.calcularDeuda(bd, clienteId),
      repo.listarMovimientos(bd, clienteId),
    ]);
    return {
      deuda: redondear(deuda),
      limiteCredito: limiteDe(cliente),
      movimientos: movimientos.map(movimientoPublico),
      cliente,
    };
  };

  /** Lanza LIMITE_CREDITO_SUPERADO si la deuda actual supera el límite del cliente. */
  const verificarLimite = async (ej, clienteId) => {
    const cliente = await obtenerCliente(ej, clienteId);
    const deuda = redondear(await repo.calcularDeuda(ej, clienteId));
    const limite = limiteDe(cliente);
    if (deuda > limite) {
      throw errorConflicto('LIMITE_CREDITO_SUPERADO', 'Tu deuda supera el límite de crédito. Paga para volver a reservar.', {
        deuda,
        limiteCredito: limite,
      });
    }
  };

  const anotar = async (clienteId, datos, usuario) =>
    bd.transaccion(async (tx) => {
      await obtenerCliente(tx, clienteId);
      const movimiento = await repo.insertarMovimiento(tx, { ...datos, clienteId, creadoPor: usuario.id });
      return movimientoPublico(movimiento);
    });

  const anotarCargo = (clienteId, { monto, descripcion }, usuario) =>
    anotar(clienteId, { tipo: 'cargo', origen: 'manual', monto, descripcion: descripcion ?? 'Cargo directo en mostrador' }, usuario);

  const registrarAjuste = (clienteId, { monto, descripcion }, usuario) =>
    anotar(clienteId, { tipo: 'ajuste', origen: 'manual', monto, descripcion }, usuario);

  return { limiteDe, resumen, verificarLimite, anotarCargo, registrarAjuste };
};
