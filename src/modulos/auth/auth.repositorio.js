/** auth.repositorio.js — SQL de usuarios. */

export const buscarPorCorreo = async (ej, correo) => {
  const { filas } = await ej.consulta(
    `SELECT u.id, u.correo, u.nombre, u.rol, u.clave_hash, c.id AS cliente_id
       FROM usuarios u LEFT JOIN clientes c ON c.usuario_id = u.id
      WHERE u.correo = $1`,
    [correo],
  );
  return filas[0] ?? null;
};

export const crearUsuario = async (ej, { correo, claveHash, nombre, rol }) => {
  const { filas } = await ej.consulta(
    `INSERT INTO usuarios (correo, clave_hash, nombre, rol) VALUES ($1, $2, $3, $4)
     RETURNING id, correo, nombre, rol`,
    [correo, claveHash, nombre, rol],
  );
  return filas[0];
};

export const listarIdsAdmin = async (ej) => {
  const { filas } = await ej.consulta(`SELECT id FROM usuarios WHERE rol = 'admin'`);
  return filas.map((f) => f.id);
};
