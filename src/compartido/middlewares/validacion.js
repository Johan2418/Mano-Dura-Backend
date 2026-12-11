/**
 * validacion.js — Valida body, params y query con esquemas zod.
 *
 * Los datos ya convertidos quedan en req.valido = { body, params, query }.
 */
import { z } from 'zod';
import { errorValidacion } from '../errores.js';

const describir = (issues) => issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message }));

export const validar =
  (esquemas = {}) =>
  (req, _res, next) => {
    const valido = {};
    for (const parte of ['body', 'params', 'query']) {
      if (!esquemas[parte]) continue;
      const resultado = esquemas[parte].safeParse(req[parte] ?? {});
      if (!resultado.success) {
        throw errorValidacion('Los datos enviados no son válidos.', describir(resultado.error.issues));
      }
      valido[parte] = resultado.data;
    }
    req.valido = valido;
    next();
  };

/** Esquemas reutilizables. */
export const idParam = z.object({ id: z.coerce.number().int().positive() });
export const redondear2 = (n) => Math.round(n * 100) / 100;
export const monto = z.coerce
  .number()
  .max(9999999999)
  .transform(redondear2)
  .refine((n) => n > 0, 'Debe ser mayor que 0.');
