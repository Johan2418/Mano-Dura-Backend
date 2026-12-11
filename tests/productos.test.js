import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { PDF, PNG, crearEntorno } from './ayudante.js';

let e;
let cliente;
beforeAll(async () => {
  e = await crearEntorno();
  cliente = await e.registrarCliente();
});
afterAll(() => e.cerrar());

const admin = () => e.api(e.tokenAdmin);

describe('catálogo', () => {
  test('lista los 5 productos iniciales con precio numérico', async () => {
    const res = await e.api(cliente.token).get('/productos');
    expect(res.status).toBe(200);
    expect(res.body.productos).toHaveLength(5);
    expect(res.body.productos.find((p) => p.id === 3)).toMatchObject({ nombre: 'Papas fritas', precio: 1.75, stock: 4 });
  });

  test('sin token devuelve 401', async () => {
    expect((await e.api().get('/productos')).status).toBe(401);
  });

  test('un cliente no puede crear productos', async () => {
    const res = await e.api(cliente.token).post('/productos').send({ nombre: 'X', precio: 1 });
    expect(res.status).toBe(403);
  });
});

describe('administración de productos', () => {
  let id;

  test('crear valida precio > 0 y stock >= 0', async () => {
    expect((await admin().post('/productos').send({ nombre: 'Malo', precio: 0 })).status).toBe(400);
    expect((await admin().post('/productos').send({ nombre: 'Malo', precio: 1, stock: -1 })).status).toBe(400);
  });

  test('crear registra movimiento de alta', async () => {
    const res = await admin().post('/productos').send({ nombre: 'Leche 1L', precio: '1.05', stock: 3, latitud: -0.18, longitud: -78.47 });
    expect(res.status).toBe(201);
    expect(res.body.producto).toMatchObject({ nombre: 'Leche 1L', precio: 1.05, stock: 3, activo: true, latitud: -0.18 });
    id = res.body.producto.id;
    const hist = await admin().get(`/productos/${id}/movimientos-stock`);
    expect(hist.body.movimientos[0]).toMatchObject({ motivo: 'alta', delta: 3, stockResultante: 3 });
  });

  test('actualizar cambia campos pero no permite tocar stock', async () => {
    const ok = await admin().patch(`/productos/${id}`).send({ nombre: 'Leche entera 1L', precio: 1.1 });
    expect(ok.body.producto).toMatchObject({ nombre: 'Leche entera 1L', precio: 1.1 });
    expect((await admin().patch(`/productos/${id}`).send({ stock: 99 })).status).toBe(400);
  });

  test('reposición suma stock y queda en el historial', async () => {
    const res = await admin().post(`/productos/${id}/reposicion`).send({ cantidad: 5, nota: 'Proveedor' });
    expect(res.body.producto.stock).toBe(8);
    expect((await admin().post(`/productos/${id}/reposicion`).send({ cantidad: 0 })).status).toBe(400);
  });

  test('conteo fija el stock absoluto y registra el delta', async () => {
    const res = await admin().post(`/productos/${id}/conteo`).send({ stock: 2 });
    expect(res.body.producto.stock).toBe(2);
    const hist = await admin().get(`/productos/${id}/movimientos-stock`);
    expect(hist.body.movimientos.map((m) => m.motivo)).toEqual(['conteo', 'reposicion', 'alta']);
    expect(hist.body.movimientos[0]).toMatchObject({ delta: -6, stockResultante: 2 });
  });

  test('eliminar es baja lógica: el cliente deja de verlo, el admin no', async () => {
    const res = await admin().delete(`/productos/${id}`);
    expect(res.body.producto.activo).toBe(false);
    const delCliente = await e.api(cliente.token).get('/productos');
    expect(delCliente.body.productos.some((p) => p.id === id)).toBe(false);
    expect((await e.api(cliente.token).get(`/productos/${id}`)).status).toBe(404);
    const delAdmin = await admin().get('/productos?incluirInactivos=true');
    expect(delAdmin.body.productos.some((p) => p.id === id)).toBe(true);
  });

  test('producto inexistente devuelve 404', async () => {
    expect((await admin().post('/productos/9999/reposicion').send({ cantidad: 1 })).status).toBe(404);
  });
});

describe('imagen de producto', () => {
  test('el admin sube una imagen pública descargable sin token', async () => {
    const res = await admin().post('/productos/1/imagen').attach('archivo', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    expect(res.body.producto.imagenUrl).toMatch(/^\/api\/v1\/archivos\/\d+$/);
    const descarga = await e.agente.get(res.body.producto.imagenUrl);
    expect(descarga.status).toBe(200);
    expect(descarga.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(descarga.body, PNG)).toBe(0);
  });

  test('rechaza un PDF como imagen de producto', async () => {
    const res = await admin().post('/productos/1/imagen').attach('archivo', PDF, { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('TIPO_ARCHIVO_NO_PERMITIDO');
  });

  test('rechaza un archivo cuyo contenido no coincide con el tipo declarado', async () => {
    const res = await admin()
      .post('/productos/1/imagen')
      .attach('archivo', Buffer.from('no soy png'), { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
  });

  test('rechaza archivos de más de 5 MB', async () => {
    const grande = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await admin().post('/productos/1/imagen').attach('archivo', grande, { filename: 'g.png', contentType: 'image/png' });
    expect(res.status).toBe(413);
    expect(res.body.error.codigo).toBe('ARCHIVO_DEMASIADO_GRANDE');
  });
});
