/** productos.rutas.js — /productos: catálogo (autenticado) e inventario (administrador). */
import { Router } from 'express';
import { z } from 'zod';
import { idParam, monto, validar } from '../../compartido/middlewares/validacion.js';
import { soloAdmin } from '../../compartido/middlewares/roles.js';
import { recibirArchivo } from '../../compartido/middlewares/subida.js';

const coordenada = z.coerce.number().finite().nullable().optional();

const camposProducto = {
  nombre: z.string().trim().min(1, 'El nombre es obligatorio.').max(120),
  precio: monto,
  imagenUrl: z.string().trim().max(500).nullable().optional(),
  latitud: coordenada,
  longitud: coordenada,
  precision: coordenada,
};

const esquemaCrear = z.object({ ...camposProducto, stock: z.coerce.number().int().min(0).default(0) });
const esquemaActualizar = z
  .object({ ...camposProducto, activo: z.boolean() })
  .partial()
  .strict(); // El stock se cambia solo con reposición o conteo.
const esquemaReposicion = z.object({
  cantidad: z.coerce.number().int().positive('La cantidad debe ser mayor que 0.'),
  nota: z.string().trim().max(200).optional(),
});
const esquemaConteo = z.object({ stock: z.coerce.number().int().min(0, 'El stock no puede ser negativo.') });
const esquemaListado = z.object({ incluirInactivos: z.enum(['true', 'false']).optional() });

export const crearProductosRutas = ({ servicio, requiereAuth }) => {
  const rutas = Router();
  rutas.use(requiereAuth);

  rutas.get('/', validar({ query: esquemaListado }), async (req, res) => {
    const incluirInactivos = req.valido.query.incluirInactivos === 'true';
    res.json({ productos: await servicio.listar(req.usuario, { incluirInactivos }) });
  });

  rutas.get('/:id', validar({ params: idParam }), async (req, res) => {
    res.json({ producto: await servicio.obtener(req.valido.params.id, req.usuario) });
  });

  rutas.post('/', soloAdmin, validar({ body: esquemaCrear }), async (req, res) => {
    res.status(201).json({ producto: await servicio.crear(req.valido.body, req.usuario) });
  });

  rutas.patch('/:id', soloAdmin, validar({ params: idParam, body: esquemaActualizar }), async (req, res) => {
    res.json({ producto: await servicio.actualizar(req.valido.params.id, req.valido.body) });
  });

  rutas.delete('/:id', soloAdmin, validar({ params: idParam }), async (req, res) => {
    res.json({ producto: await servicio.eliminar(req.valido.params.id) });
  });

  rutas.post('/:id/reposicion', soloAdmin, validar({ params: idParam, body: esquemaReposicion }), async (req, res) => {
    res.json({ producto: await servicio.reponer(req.valido.params.id, req.valido.body, req.usuario) });
  });

  rutas.post('/:id/conteo', soloAdmin, validar({ params: idParam, body: esquemaConteo }), async (req, res) => {
    res.json({ producto: await servicio.contar(req.valido.params.id, req.valido.body, req.usuario) });
  });

  rutas.post('/:id/imagen', soloAdmin, recibirArchivo, validar({ params: idParam }), async (req, res) => {
    res.json({ producto: await servicio.subirImagen(req.valido.params.id, req.file, req.usuario) });
  });

  rutas.get('/:id/movimientos-stock', soloAdmin, validar({ params: idParam }), async (req, res) => {
    res.json({ movimientos: await servicio.historialStock(req.valido.params.id, req.usuario) });
  });

  return rutas;
};
