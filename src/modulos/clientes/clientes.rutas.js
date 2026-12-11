/** clientes.rutas.js — /clientes (solo administrador): clientes, límite, cargos y ajustes. */
import { Router } from 'express';
import { z } from 'zod';
import { idParam, monto, redondear2, validar } from '../../compartido/middlewares/validacion.js';
import { soloAdmin } from '../../compartido/middlewares/roles.js';

const telefono = z
  .string()
  .refine((t) => t.replace(/\D/g, '').length >= 7, 'El teléfono debe tener al menos 7 dígitos.')
  .refine((t) => t.replace(/\D/g, '').length <= 15, 'El teléfono no puede tener más de 15 dígitos.');

const limite = z.coerce.number().min(0).max(9999999999).transform(redondear2);

const esquemaMostrador = z.object({
  nombre: z.string().trim().min(2, 'El nombre es obligatorio.').max(120),
  telefono,
  limiteCredito: limite.nullable().optional(),
});

const esquemaLimite = z.object({ limiteCredito: limite.nullable() });
const esquemaCargo = z.object({ monto, descripcion: z.string().trim().max(300).optional() });
const esquemaAjuste = z.object({
  monto: z.coerce
    .number()
    .min(-9999999999)
    .max(9999999999)
    .transform(redondear2)
    .refine((n) => n !== 0, 'El ajuste no puede ser 0.'),
  descripcion: z.string().trim().min(3, 'La descripción es obligatoria.').max(300),
});
const esquemaListado = z.object({ busqueda: z.string().trim().max(100).optional() });

export const crearClientesRutas = ({ servicio, cuentas, requiereAuth }) => {
  const rutas = Router();
  rutas.use(requiereAuth, soloAdmin);

  rutas.get('/', validar({ query: esquemaListado }), async (req, res) => {
    res.json({ clientes: await servicio.listar(req.valido.query) });
  });

  rutas.post('/', validar({ body: esquemaMostrador }), async (req, res) => {
    res.status(201).json({ cliente: await servicio.registrarMostrador(req.valido.body) });
  });

  rutas.get('/:id', validar({ params: idParam }), async (req, res) => {
    res.json({ cliente: await servicio.detalle(req.valido.params.id) });
  });

  rutas.patch('/:id/limite-credito', validar({ params: idParam, body: esquemaLimite }), async (req, res) => {
    res.json({ cliente: await servicio.actualizarLimite(req.valido.params.id, req.valido.body.limiteCredito) });
  });

  rutas.post('/:id/cargos', validar({ params: idParam, body: esquemaCargo }), async (req, res) => {
    res.status(201).json({ movimiento: await cuentas.anotarCargo(req.valido.params.id, req.valido.body, req.usuario) });
  });

  rutas.post('/:id/ajustes', validar({ params: idParam, body: esquemaAjuste }), async (req, res) => {
    res.status(201).json({ movimiento: await cuentas.registrarAjuste(req.valido.params.id, req.valido.body, req.usuario) });
  });

  return rutas;
};
