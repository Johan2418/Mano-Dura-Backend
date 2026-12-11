/** archivos.rutas.js — /archivos: subir (autenticado, privado) y descargar. */
import { Router } from 'express';
import { idParam, validar } from '../../compartido/middlewares/validacion.js';
import { recibirArchivo } from '../../compartido/middlewares/subida.js';

export const crearArchivosRutas = ({ servicio, requiereAuth, authOpcional }) => {
  const rutas = Router();

  rutas.post('/', requiereAuth, recibirArchivo, async (req, res) => {
    res.status(201).json({ archivo: await servicio.guardar(req.file, req.usuario, { publico: false }) });
  });

  rutas.get('/:id', authOpcional, validar({ params: idParam }), async (req, res) => {
    const archivo = await servicio.descargar(req.valido.params.id, req.usuario);
    res.set({
      'Content-Type': archivo.mime,
      'Content-Length': String(archivo.datos.length),
      'Content-Disposition': `inline; filename="archivo-${archivo.id}"`,
      'Cache-Control': archivo.publico ? 'public, max-age=86400' : 'private, no-store',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    res.send(archivo.datos);
  });

  return rutas;
};
