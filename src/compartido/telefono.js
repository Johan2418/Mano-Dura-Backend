/** telefono.js — Normaliza un teléfono dejando solo dígitos (ej.: "+593 99-123" → "59399123"). */
export const normalizarTelefono = (telefono) => String(telefono ?? '').replace(/\D/g, '');
