/** migrar.js — Aplica las migraciones pendientes sobre DATABASE_URL (npm run migrar). */
import 'dotenv/config';
import { crearBdPg } from '../src/compartido/bd.js';
import { aplicarMigraciones } from '../src/compartido/migrador.js';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Falta la variable DATABASE_URL.');
  process.exit(1);
}

const bd = crearBdPg(url);
try {
  const nuevas = await aplicarMigraciones(bd, undefined, console.log);
  console.log(nuevas.length ? `Listo: ${nuevas.length} migración(es) aplicada(s).` : 'La base ya estaba al día.');
} catch (error) {
  console.error('Error al migrar:', error.message);
  process.exitCode = 1;
} finally {
  await bd.cerrar();
}
