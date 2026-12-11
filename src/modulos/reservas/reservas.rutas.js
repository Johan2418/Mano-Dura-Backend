/** reservas.rutas.js — /reservas: crear y editar (cliente), avanzar y entregar (admin), cancelar (ambos). */
import { Router } from 'express';
import { z } from 'zod';
import { idParam, monto, validar } from '../../compartido/middlewares/validacion.js';
import { soloAdmin, soloCliente } from '../../compartido/middlewares/roles.js';
import { ESTADOS, FORMAS_PAGO } from './reservas.reglas.js';

const item = z.object({
  productoId: z.coerce.number().int().positive(),
  cantidad: z.coerce.number().int().positive('La cantidad debe ser mayor que 0.').max(1000),
});

const esquemaReserva = z.object({
  items: z.array(item).min(1, 'La reserva debe tener al menos un producto.').max(50),
  nota: z.string().trim().max(500).nullable().optional(),
  horaRetiro: z.iso.datetime({ offset: true }).nullable().optional(),
});

const esquemaListado = z.object({
  estado: z.enum(Object.values(ESTADOS)).optional(),
  clienteId: z.coerce.number().int().positive().optional(),
});

const esquemaAvanzar = z.object({ estado: z.enum(Object.values(ESTADOS)).optional() });

const esquemaEntrega = z.object({
  codigo: z.string().regex(/^\d{4}$/, 'El código tiene 4 dígitos.'),
  formaPago: z.enum(FORMAS_PAGO),
  montoPagado: monto.optional(),
  comprobanteArchivoId: z.coerce.number().int().positive().nullable().optional(),
});

export const crearReservasRutas = ({ servicio, requiereAuth }) => {
  const rutas = Router();
  rutas.use(requiereAuth);

  rutas.get('/', validar({ query: esquemaListado }), async (req, res) => {
    res.json({ reservas: await servicio.listar(req.usuario, req.valido.query) });
  });

  rutas.get('/:id', validar({ params: idParam }), async (req, res) => {
    res.json({ reserva: await servicio.obtener(req.valido.params.id, req.usuario) });
  });

  rutas.post('/', soloCliente, validar({ body: esquemaReserva }), async (req, res) => {
    res.status(201).json({ reserva: await servicio.crear(req.usuario, req.valido.body) });
  });

  rutas.put('/:id', soloCliente, validar({ params: idParam, body: esquemaReserva }), async (req, res) => {
    res.json({ reserva: await servicio.editar(req.valido.params.id, req.usuario, req.valido.body) });
  });

  rutas.post('/:id/avanzar', soloAdmin, validar({ params: idParam, body: esquemaAvanzar }), async (req, res) => {
    res.json({ reserva: await servicio.avanzar(req.valido.params.id, req.usuario, req.valido.body) });
  });

  rutas.post('/:id/cancelar', validar({ params: idParam }), async (req, res) => {
    res.json({ reserva: await servicio.cancelar(req.valido.params.id, req.usuario) });
  });

  rutas.post('/:id/entregar', soloAdmin, validar({ params: idParam, body: esquemaEntrega }), async (req, res) => {
    res.json({ reserva: await servicio.entregar(req.valido.params.id, req.usuario, req.valido.body) });
  });

  return rutas;
};
