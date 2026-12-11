/**
 * sembrado.js — Datos iniciales idempotentes.
 *
 * - Administrador desde ADMIN_CORREO / ADMIN_CLAVE / ADMIN_NOMBRE (solo si no existe).
 * - Los 5 productos iniciales de la app (solo si la tabla está vacía).
 * - Con SEMBRAR_DEMO=true: clientes ana@mitienda.com y luis@mitienda.com (clave 123456).
 */
import { generarHash } from '../modulos/auth/auth.servicio.js';

export const PRODUCTOS_INICIALES = [
  { id: 1, nombre: 'Agua mineral 1L', precio: 1.2, stock: 10 },
  { id: 2, nombre: 'Gaseosa cola 2L', precio: 2.5, stock: 6 },
  { id: 3, nombre: 'Papas fritas', precio: 1.75, stock: 4 },
  { id: 4, nombre: 'Galletas de chocolate', precio: 1.1, stock: 8 },
  { id: 5, nombre: 'Arroz 1kg', precio: 1.6, stock: 5 },
];

export const CLIENTES_DEMO = [
  { correo: 'ana@mitienda.com', nombre: 'Ana', telefono: '0990000001' },
  { correo: 'luis@mitienda.com', nombre: 'Luis', telefono: '0990000002' },
];

const existeCorreo = async (tx, correo) =>
  (await tx.consulta('SELECT 1 FROM usuarios WHERE correo = $1', [correo])).filas.length > 0;

const crearUsuario = async (tx, { correo, clave, nombre, rol }) => {
  const { filas } = await tx.consulta(
    'INSERT INTO usuarios (correo, clave_hash, nombre, rol) VALUES ($1, $2, $3, $4) RETURNING id',
    [correo, await generarHash(clave), nombre, rol],
  );
  return filas[0].id;
};

export const sembrar = (bd, config, registrar = () => {}) =>
  bd.transaccion(async (tx) => {
    const { correo, clave, nombre } = config.admin;
    if (correo && clave) {
      const correoNormal = correo.toLowerCase();
      if (await existeCorreo(tx, correoNormal)) registrar(`Administrador ${correoNormal} ya existe.`);
      else {
        await crearUsuario(tx, { correo: correoNormal, clave, nombre, rol: 'admin' });
        registrar(`Administrador creado: ${correoNormal}`);
      }
    } else {
      registrar('ADMIN_CORREO/ADMIN_CLAVE no definidos: no se crea administrador.');
    }

    const { filas } = await tx.consulta('SELECT COUNT(*)::int AS n FROM productos');
    if (filas[0].n === 0) {
      for (const p of PRODUCTOS_INICIALES) {
        await tx.consulta('INSERT INTO productos (id, nombre, precio, stock) VALUES ($1, $2, $3, $4)', [p.id, p.nombre, p.precio, p.stock]);
        await tx.consulta(
          `INSERT INTO movimientos_stock (producto_id, delta, stock_resultante, motivo, referencia) VALUES ($1, $2, $2, 'alta', 'sembrado')`,
          [p.id, p.stock],
        );
      }
      await tx.consulta(`SELECT setval(pg_get_serial_sequence('productos', 'id'), (SELECT MAX(id) FROM productos))`);
      registrar(`Productos iniciales: ${PRODUCTOS_INICIALES.length}`);
    }

    if (config.sembrarDemo) {
      for (const demo of CLIENTES_DEMO) {
        if (await existeCorreo(tx, demo.correo)) continue;
        const usuarioId = await crearUsuario(tx, { ...demo, clave: '123456', rol: 'cliente' });
        await tx.consulta(
          `INSERT INTO clientes (nombre, telefono, usuario_id) VALUES ($1, $2, $3)
           ON CONFLICT (telefono) DO UPDATE SET usuario_id = EXCLUDED.usuario_id WHERE clientes.usuario_id IS NULL`,
          [demo.nombre, demo.telefono, usuarioId],
        );
        registrar(`Cliente demo creado: ${demo.correo}`);
      }
    }
  });
