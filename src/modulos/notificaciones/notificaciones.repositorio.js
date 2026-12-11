/** notificaciones.repositorio.js — SQL de tokens push de Expo. */

export const guardarToken = async (ej, { usuarioId, token, plataforma }) => {
  const { filas } = await ej.consulta(
    `INSERT INTO push_tokens (usuario_id, token, plataforma) VALUES ($1, $2, $3)
     ON CONFLICT (token) DO UPDATE
       SET usuario_id = EXCLUDED.usuario_id, plataforma = EXCLUDED.plataforma, actualizado_en = now()
     RETURNING id, usuario_id, token, plataforma, creado_en, actualizado_en`,
    [usuarioId, token, plataforma ?? null],
  );
  return filas[0];
};

export const eliminarTokenDeUsuario = async (ej, usuarioId, token) => {
  const { cantidad } = await ej.consulta('DELETE FROM push_tokens WHERE usuario_id = $1 AND token = $2', [usuarioId, token]);
  return cantidad;
};

export const eliminarToken = (ej, token) => ej.consulta('DELETE FROM push_tokens WHERE token = $1', [token]);

export const tokensDeAdmins = async (ej) => {
  const { filas } = await ej.consulta(
    `SELECT t.token FROM push_tokens t JOIN usuarios u ON u.id = t.usuario_id WHERE u.rol = 'admin'`,
  );
  return filas.map((f) => f.token);
};

export const tokensDeUsuario = async (ej, usuarioId) => {
  const { filas } = await ej.consulta('SELECT token FROM push_tokens WHERE usuario_id = $1', [usuarioId]);
  return filas.map((f) => f.token);
};

export const tokensDeCliente = async (ej, clienteId) => {
  const { filas } = await ej.consulta(
    `SELECT t.token FROM push_tokens t JOIN clientes c ON c.usuario_id = t.usuario_id WHERE c.id = $1`,
    [clienteId],
  );
  return filas.map((f) => f.token);
};
