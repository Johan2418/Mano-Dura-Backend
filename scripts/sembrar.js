/** sembrar.js — Carga los datos iniciales sobre DATABASE_URL (npm run sembrar). */
import 'dotenv/config';
import { cargarConfig } from '../src/compartido/config.js';
import { crearBdPg } from '../src/compartido/bd.js';
import { sembrar } from '../src/compartido/sembrado.js';

const config = cargarConfig();
if (!config.urlBaseDatos) {
  console.error('Falta la variable DATABASE_URL.');
  process.exit(1);
}

const bd = crearBdPg(config.urlBaseDatos);
try {
  await sembrar(bd, config, console.log);
  console.log('Sembrado terminado.');
} catch (error) {
  console.error('Error al sembrar:', error.message);
  process.exitCode = 1;
} finally {
  await bd.cerrar();
}
