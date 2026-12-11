/** auth.rutas.js — /auth: registro, login y usuario actual. */
import { Router } from 'express';
import { z } from 'zod';
import { validar } from '../../compartido/middlewares/validacion.js';

const esquemaLogin = z.object({
  correo: z.string().trim().min(1, 'El correo es obligatorio.'),
  clave: z.string().min(1, 'La clave es obligatoria.'),
});

const esquemaRegistro = z.object({
  nombre: z.string().trim().min(2, 'El nombre es obligatorio.').max(120),
  correo: z.email('Correo no válido.').trim().max(200),
  clave: z.string().min(6, 'La clave debe tener al menos 6 caracteres.').max(200),
  telefono: z
    .string()
    .refine((t) => t.replace(/\D/g, '').length >= 7, 'El teléfono debe tener al menos 7 dígitos.')
    .refine((t) => t.replace(/\D/g, '').length <= 15, 'El teléfono no puede tener más de 15 dígitos.'),
});

export const crearAuthRutas = ({ servicio, requiereAuth, limitadorAuth }) => {
  const rutas = Router();

  rutas.post('/registro', limitadorAuth, validar({ body: esquemaRegistro }), async (req, res) => {
    res.status(201).json(await servicio.registrar(req.valido.body));
  });

  rutas.post('/login', limitadorAuth, validar({ body: esquemaLogin }), async (req, res) => {
    res.json(await servicio.iniciarSesion(req.valido.body));
  });

  rutas.get('/yo', requiereAuth, async (req, res) => {
    res.json({ usuario: await servicio.perfil(req.usuario) });
  });

  return rutas;
};
