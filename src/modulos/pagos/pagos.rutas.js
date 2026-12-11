/** pagos.rutas.js — /pagos: subir comprobante (cliente), aprobar o rechazar (admin). */
import { Router } from 'express';
import { z } from 'zod';
import { idParam, monto, validar } from '../../compartido/middlewares/validacion.js';
import { soloAdmin, soloCliente } from '../../compartido/middlewares/roles.js';
import { recibirArchivo, verificarArchivo } from '../../compartido/middlewares/subida.js';

const esquemaComprobante = z.object({ monto, nota: z.string().trim().max(300).optional() });
const esquemaRechazo = z.object({ motivo: z.string().trim().min(3, 'El motivo es obligatorio.').max(300) });
const esquemaListado = z.object({
  estado: z.enum(['por_aprobar', 'aprobado', 'rechazado']).optional(),
  clienteId: z.coerce.number().int().positive().optional(),
});

export const crearPagosRutas = ({ servicio, requiereAuth }) => {
  const rutas = Router();
  rutas.use(requiereAuth);

  rutas.post('/', soloCliente, recibirArchivo, validar({ body: esquemaComprobante }), async (req, res) => {
    verificarArchivo(req.file);
    res.status(201).json({ pago: await servicio.subirComprobante(req.usuario, req.file, req.valido.body) });
  });

  rutas.get('/', validar({ query: esquemaListado }), async (req, res) => {
    res.json({ pagos: await servicio.listar(req.usuario, req.valido.query) });
  });

  rutas.get('/:id', validar({ params: idParam }), async (req, res) => {
    res.json({ pago: await servicio.obtener(req.valido.params.id, req.usuario) });
  });

  rutas.post('/:id/aprobar', soloAdmin, validar({ params: idParam }), async (req, res) => {
    res.json({ pago: await servicio.aprobar(req.valido.params.id, req.usuario) });
  });

  rutas.post('/:id/rechazar', soloAdmin, validar({ params: idParam, body: esquemaRechazo }), async (req, res) => {
    res.json({ pago: await servicio.rechazar(req.valido.params.id, req.usuario, req.valido.body) });
  });

  return rutas;
};
