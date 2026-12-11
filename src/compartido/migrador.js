/**
 * migrador.js — Aplica en orden los archivos .sql de migraciones/ que falten.
 *
 * Registra cada archivo en `migraciones_aplicadas`; volver a ejecutar no repite nada.
 * Cada migración corre en su propia transacción.
 */
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const DIRECTORIO_MIGRACIONES = fileURLToPath(new URL('../../migraciones/', import.meta.url));

export const aplicarMigraciones = async (bd, directorio = DIRECTORIO_MIGRACIONES, registrar = () => {}) => {
  await bd.consulta(`CREATE TABLE IF NOT EXISTS migraciones_aplicadas (
    nombre TEXT PRIMARY KEY,
    aplicada_en TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);

  const { filas } = await bd.consulta('SELECT nombre FROM migraciones_aplicadas');
  const aplicadas = new Set(filas.map((f) => f.nombre));
  const archivos = (await readdir(directorio)).filter((a) => a.endsWith('.sql')).sort();

  const nuevas = [];
  for (const archivo of archivos) {
    if (aplicadas.has(archivo)) continue;
    const sql = await readFile(path.join(directorio, archivo), 'utf8');
    await bd.transaccion(async (cliente) => {
      await cliente.ejecutarScript(sql);
      await cliente.consulta('INSERT INTO migraciones_aplicadas (nombre) VALUES ($1)', [archivo]);
    });
    registrar(`Migración aplicada: ${archivo}`);
    nuevas.push(archivo);
  }
  return nuevas;
};
