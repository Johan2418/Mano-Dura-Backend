/** notificaciones.rutas.js — /push-tokens: registrar o quitar el token Expo del dispositivo. */
import { Router } from 'express';
import { z } from 'zod';
import { validar } from '../../compartido/middlewares/validacion.js';

const esquemaToken = z.object({
  token: z.string().trim().min(10, 'Token no válido.').max(300),
  plataforma: z.enum(['android', 'ios', 'web']).optional(),
});
const esquemaBaja = z.object({ token: z.string().trim().min(1).max(300) });

export const crearNotificacionesRutas = ({ servicio, requiereAuth }) => {
  const rutas = Router();
  rutas.use(requiereAuth);

  rutas.post('/', validar({ body: esquemaToken }), async (req, res) => {
    res.status(201).json({ pushToken: await servicio.registrarToken(req.usuario, req.valido.body) });
  });

  rutas.delete('/', validar({ body: esquemaBaja }), async (req, res) => {
    await servicio.eliminarToken(req.usuario, req.valido.body.token);
    res.status(204).end();
  });

  return rutas;
};
