/**
 * BarberControl v1.4 | Pruebas de sistema HTTP sin base de datos
 * src/tests/sistema-http.test.ts
 *
 * Prueban la aplicación Express completa (parser JSON, rutas, validadores y
 * middleware de errores) mediante HTTP real en un puerto efímero.
 * Todos los casos se detienen antes de consultar PostgreSQL:
 *   PS-V01 a PS-V06  validación de entradas de la API
 *   PS-NF02 a PS-NF04 seguridad básica de la API
 * Las pruebas funcionales con base de datos están en sistema-bd.test.ts.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { app } from '../app';

let servidor: Server;
let baseUrl: string;

before(async () => {
  servidor = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    servidor.once('listening', resolve);
    servidor.once('error', reject);
  });
  const direccion = servidor.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${direccion.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    servidor.close((error) => (error ? reject(error) : resolve()));
  });
});

async function solicitar(ruta: string, init?: RequestInit): Promise<Response> {
  return fetch(`${baseUrl}${ruta}`, init);
}

function json(body: unknown, method = 'POST'): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

test('PS-V01 · Rechaza el registro de cliente con datos incompletos', async () => {
  const respuesta = await solicitar('/api/clientes', json({
    nombre: '', apellidos: '', correo: 'correo-invalido', password: '123', aceptoAvisoPrivacidad: false,
  }));
  const cuerpo = await respuesta.json() as { error: { codigo: string; detalles: string[] } };
  assert.equal(respuesta.status, 400);
  assert.equal(cuerpo.error.codigo, 'VALIDACION');
  assert.ok(cuerpo.error.detalles.length >= 1);
});

test('PS-V02 · Rechaza identificadores que exceden el INTEGER de PostgreSQL al agendar', async () => {
  const respuesta = await solicitar('/api/citas', json({
    idCliente: 2147483648,
    idBarbero: 2,
    idServicio: 1,
    fechaHoraInicio: '2026-12-04 10:00',
  }));
  const cuerpo = await respuesta.json() as { error: { codigo: string; detalles: string[] } };
  assert.equal(respuesta.status, 400);
  assert.equal(cuerpo.error.codigo, 'VALIDACION');
  assert.ok(cuerpo.error.detalles.some((detalle) => detalle.includes('idCliente')));
});

test('PS-V03 · Trata observaciones compuestas solo por espacios como campo opcional vacío', async () => {
  const respuesta = await solicitar('/api/citas', json({
    idCliente: 5,
    idBarbero: 2,
    idServicio: 1,
    fechaHoraInicio: 'fecha-invalida',
    observaciones: '   ',
  }));
  const cuerpo = await respuesta.json() as { error: { detalles: string[] } };
  assert.equal(respuesta.status, 400); // La fecha inválida detiene el flujo antes del acceso a BD.
  assert.ok(cuerpo.error.detalles.some((detalle) => detalle.includes('fechaHoraInicio')));
  assert.ok(!cuerpo.error.detalles.some((detalle) => detalle.includes('observaciones')));
});

test('PS-V04 · Rechaza filtros de consulta fuera del rango INTEGER', async () => {
  const respuesta = await solicitar('/api/citas?pagina=2147483648');
  const cuerpo = await respuesta.json() as { error: { codigo: string; detalles: string[] } };
  assert.equal(respuesta.status, 400);
  assert.equal(cuerpo.error.codigo, 'VALIDACION');
  assert.ok(cuerpo.error.detalles.some((detalle) => detalle.includes('pagina')));
});

test('PS-V05 · Rechaza una fecha inválida al consultar la agenda', async () => {
  const respuesta = await solicitar('/api/agenda/2026-02-31');
  const cuerpo = await respuesta.json() as { error: { codigo: string } };
  assert.equal(respuesta.status, 400);
  assert.equal(cuerpo.error.codigo, 'VALIDACION');
});

test('PS-V06 · Rechaza una transición de estado no permitida desde el formato de petición', async () => {
  const respuesta = await solicitar('/api/citas/BC-PRUEBA/estado', json({ idUsuario: 5, idEstado: 1 }, 'PATCH'));
  const cuerpo = await respuesta.json() as { error: { codigo: string; detalles: string[] } };
  assert.equal(respuesta.status, 400);
  assert.equal(cuerpo.error.codigo, 'VALIDACION');
  assert.ok(cuerpo.error.detalles.some((detalle) => detalle.includes('idEstado')));
});

test('PS-NF02 · Responde con JSON 400 ante un cuerpo JSON mal formado', async () => {
  const respuesta = await solicitar('/api/clientes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{ nombre: "sin comillas" }',
  });
  const cuerpo = await respuesta.json() as { error: { codigo: string } };
  assert.equal(respuesta.status, 400);
  assert.equal(cuerpo.error.codigo, 'JSON_INVALIDO');
});

test('PS-NF03 · Limita el cuerpo de las peticiones a 100 KB', async () => {
  const cuerpoGrande = JSON.stringify({ datos: 'x'.repeat(101 * 1024) });
  const respuesta = await solicitar('/api/clientes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: cuerpoGrande,
  });
  const resultado = await respuesta.json() as { error: { codigo: string } };
  assert.equal(respuesta.status, 413);
  assert.equal(resultado.error.codigo, 'CUERPO_DEMASIADO_GRANDE');
});

test('PS-NF04 · No revela el encabezado X-Powered-By', async () => {
  const respuesta = await solicitar('/api/ruta-que-no-existe');
  const cuerpo = await respuesta.json() as { error: { codigo: string } };
  assert.equal(respuesta.status, 404);
  assert.equal(cuerpo.error.codigo, 'RUTA_NO_ENCONTRADA');
  assert.equal(respuesta.headers.get('x-powered-by'), null);
});
