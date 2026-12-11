/** cuentas.rutas.js — /cuenta: deuda e historial del cliente en sesión. */
import { Router } from 'express';
import { soloCliente } from '../../compartido/middlewares/roles.js';
import { errorNoEncontrado } from '../../compartido/errores.js';
import { clientePublico } from '../clientes/clientes.servicio.js';

export const crearCuentasRutas = ({ servicio, requiereAuth }) => {
  const rutas = Router();

  rutas.get('/', requiereAuth, soloCliente, async (req, res) => {
    if (!req.usuario.clienteId) throw errorNoEncontrado('Tu usuario no tiene un cliente asociado.');
    const { cliente, deuda, limiteCredito, movimientos } = await servicio.resumen(req.usuario.clienteId);
    res.json({ cliente: clientePublico({ ...cliente, correo: req.usuario.correo }, { deuda, limiteCredito }), deuda, limiteCredito, movimientos });
  });

  return rutas;
};
