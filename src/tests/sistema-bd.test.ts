/**
 * BarberControl v1.4 | Pruebas de sistema funcionales (Actividad 14.1)
 * src/tests/sistema-bd.test.ts
 *
 * Prueban el sistema COMPLETO: HTTP -> Express -> validadores -> servicios ->
 * Prisma -> PostgreSQL (restricción EXCLUDE, trigger de bitácora y vista de
 * agenda). Cada caso verifica un requisito de la ERS (Semana 1) o de la
 * Actividad 7.1 (RF-05); la matriz de trazabilidad está en el reporte PDF.
 *
 * Requisitos para ejecutarlas:
 *   1. PostgreSQL con la base creada por barbercontrol.sql
 *   2. DATABASE_URL en el archivo .env (igual que para npm run dev)
 *   3. npm run test:sistema:bd
 *
 * Las citas de prueba se agendan en un lunes futuro (al menos 60 días
 * adelante) y llevan "PS-14.1" en observaciones; al empezar y al terminar se
 * borran, así que la base queda como estaba. CONSERVAR_DATOS=1 las deja para
 * revisarlas a mano.
 */
import { after, before } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { app } from '../app';
import { cerrarConexion, prisma } from '../config/database';
import { ahoraLocal } from '../utils/fechas';
import { casoDeSistema, guardarResultados } from './sistema/registro-sistema';

// ---------------------------------------------------------------------
// Preparación
// ---------------------------------------------------------------------

const MARCA = 'PS-14.1';
const DOMINIO_PRUEBAS = '@pruebas.barbercontrol.mx';

/** Usuarios y barberos del script 7.1. */
const ADMIN = 1; // Roberto: administrador (también es el barbero 1)
const USUARIO_BARBERO_3 = 3; // Miguel = barbero 3
const USUARIO_BARBERO_4 = 4; // Andrés = barbero 4
const JUAN = 5;
const CARLOS = 6;
const JORGE = 7;

let servidor: Server;
let baseUrl: string;

/** Primer lunes que esté al menos 60 días en el futuro (AAAA-MM-DD). */
function lunesDePrueba(): string {
  const hoy = ahoraLocal();
  const dia = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate() + 60));
  while (dia.getUTCDay() !== 1) dia.setUTCDate(dia.getUTCDate() + 1);
  return dia.toISOString().slice(0, 10);
}

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const LUNES = lunesDePrueba();
const DOMINGO = sumarDias(LUNES, 6);

async function limpiarDatosDePrueba(): Promise<void> {
  await prisma.$executeRaw`DELETE FROM historial_estado_cita
    WHERE id_cita IN (SELECT id_cita FROM cita WHERE observaciones LIKE ${MARCA + '%'})`;
  await prisma.$executeRaw`DELETE FROM cita WHERE observaciones LIKE ${MARCA + '%'}`;
  await prisma.$executeRaw`DELETE FROM usuario WHERE correo LIKE ${'%' + DOMINIO_PRUEBAS}`;
}

before(async () => {
  await limpiarDatosDePrueba();
  servidor = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    servidor.once('listening', resolve);
    servidor.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});

after(async () => {
  guardarResultados('sistema-bd');
  if (process.env.CONSERVAR_DATOS !== '1') await limpiarDatosDePrueba();
  await new Promise<void>((resolve) => servidor.close(() => resolve()));
  await cerrarConexion();
});

// ---------------------------------------------------------------------
// Ayudantes HTTP
// ---------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cuerpo = any;

interface Respuesta {
  status: number;
  cuerpo: Cuerpo;
}

async function pedir(metodo: string, ruta: string, cuerpo?: unknown): Promise<Respuesta> {
  const respuesta = await fetch(`${baseUrl}${ruta}`, {
    method: metodo,
    headers: cuerpo === undefined ? undefined : { 'content-type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await respuesta.text();
  return { status: respuesta.status, cuerpo: texto ? JSON.parse(texto) : null };
}

/** "409 HORARIO_OCUPADO" o "201" */
function resumen(r: Respuesta): string {
  return r.cuerpo?.error ? `${r.status} ${r.cuerpo.error.codigo}` : `${r.status}`;
}

function agendar(idCliente: number, idBarbero: number, idServicio: number, fechaHora: string, caso: string) {
  return pedir('POST', '/api/citas', {
    idCliente,
    idBarbero,
    idServicio,
    fechaHoraInicio: fechaHora,
    observaciones: `${MARCA} ${caso}`,
  });
}

function cambiarEstado(folio: string, idUsuario: number, idEstado: number) {
  return pedir('PATCH', `/api/citas/${folio}/estado`, { idUsuario, idEstado });
}

/** Agenda una cita que el caso necesita como dato de partida (falla si no se crea). */
async function citaDePartida(idCliente: number, idBarbero: number, idServicio: number, hora: string, caso: string) {
  const r = await agendar(idCliente, idBarbero, idServicio, `${LUNES} ${hora}`, caso);
  if (r.status !== 201) throw new Error(`No se pudo preparar la cita de partida: ${resumen(r)}`);
  return r.cuerpo.folio as string;
}

const hhmm = (iso: string) => String(iso).slice(11, 16);

// Citas compartidas entre casos (se crean en el orden de ejecución).
let folioJuanBarbero4 = '';
let folioCU01 = '';
let folioFinalizada = '';

// =====================================================================
// RF-01 · Autenticación de usuarios y roles
// =====================================================================

casoDeSistema({
  id: 'PS-F01',
  requisito: 'RF-01',
  descripcion: 'El registro crea la cuenta con rol Cliente y no expone la contraseña',
  entrada: `POST /api/clientes {nombre, apellidos, correo "Ana.PS14@Pruebas.BarberControl.mx", password, aceptoAvisoPrivacidad: true}; después el mismo correo en minúsculas`,
  esperado: '201, rol Cliente, correo en minúsculas, sin passwordHash | 2º registro: 409 CORREO_DUPLICADO',
  async ejecutar() {
    const datos = { nombre: 'Ana', apellidos: 'Prueba Sistema', password: 'Secreta2026', aceptoAvisoPrivacidad: true };
    const r1 = await pedir('POST', '/api/clientes', { ...datos, correo: 'Ana.PS14@Pruebas.BarberControl.mx' });
    const r2 = await pedir('POST', '/api/clientes', { ...datos, correo: 'ana.ps14@pruebas.barbercontrol.mx' });
    const expone = r1.cuerpo && ('passwordHash' in r1.cuerpo || 'password' in r1.cuerpo);
    const obtenido = `${resumen(r1)}, rol ${r1.cuerpo?.rol}, correo ${r1.cuerpo?.correo}, ${expone ? 'CON' : 'sin'} passwordHash | 2º registro: ${resumen(r2)}`;
    return {
      obtenido,
      cumple:
        r1.status === 201 && r1.cuerpo.rol === 'Cliente' && r1.cuerpo.correo === 'ana.ps14@pruebas.barbercontrol.mx' &&
        !expone && r2.status === 409 && r2.cuerpo.error.codigo === 'CORREO_DUPLICADO',
    };
  },
});

casoDeSistema({
  id: 'PS-F02',
  requisito: 'RF-01',
  descripcion: 'Un cliente no puede cancelar la cita de otro cliente',
  entrada: `Cita de Juan (id 5) con el barbero 4, ${LUNES} 10:00 · PATCH /estado {idUsuario: 6 (Carlos), idEstado: 4}`,
  esperado: '403 SIN_PERMISO y la cita sigue Pendiente',
  async ejecutar() {
    folioJuanBarbero4 = await citaDePartida(JUAN, 4, 1, '10:00', 'PS-F02');
    const r = await cambiarEstado(folioJuanBarbero4, CARLOS, 4);
    const cita = await pedir('GET', `/api/citas/${folioJuanBarbero4}`);
    return {
      obtenido: `${resumen(r)} y la cita sigue ${cita.cuerpo.estado.nombre}`,
      cumple: r.status === 403 && r.cuerpo.error.codigo === 'SIN_PERMISO' && cita.cuerpo.estado.nombre === 'Pendiente',
    };
  },
});

casoDeSistema({
  id: 'PS-F03',
  requisito: 'RF-01',
  descripcion: 'Un barbero no puede atender la cita asignada a otro barbero',
  entrada: 'La cita de PS-F02 (barbero 4) · PATCH /estado {idUsuario: 3 (barbero Miguel), idEstado: 2}',
  esperado: '403 SIN_PERMISO',
  async ejecutar() {
    const r = await cambiarEstado(folioJuanBarbero4, USUARIO_BARBERO_3, 2);
    return { obtenido: resumen(r), cumple: r.status === 403 && r.cuerpo.error.codigo === 'SIN_PERMISO' };
  },
});

casoDeSistema({
  id: 'PS-F04',
  requisito: 'RF-01',
  descripcion: 'Una operación restringida sin credenciales es rechazada (verificación de la ERS)',
  entrada: 'La cita de Juan (PS-F02) · PATCH /estado {idUsuario: 1, idEstado: 4} sin token ni sesión',
  esperado: '401 (se exige iniciar sesión) y la cita sigue Pendiente',
  defecto: 'D-14-01',
  async ejecutar() {
    const r = await cambiarEstado(folioJuanBarbero4, ADMIN, 4);
    const cita = await pedir('GET', `/api/citas/${folioJuanBarbero4}`);
    return {
      obtenido: `${resumen(r)} y la cita queda ${cita.cuerpo.estado.nombre} (el sistema confía en el idUsuario del cuerpo)`,
      cumple: r.status === 401 && cita.cuerpo.estado.nombre === 'Pendiente',
    };
  },
});

// =====================================================================
// RF-02 · Gestión del catálogo de servicios
// =====================================================================

casoDeSistema({
  id: 'PS-F05',
  requisito: 'RF-02',
  descripcion: 'El catálogo muestra los servicios activos con nombre, duración y precio',
  entrada: 'GET /api/servicios',
  esperado: '200 con 5 servicios; cada uno con nombre, duración múltiplo de 15 y precio mayor que 0',
  async ejecutar() {
    const r = await pedir('GET', '/api/servicios');
    const servicios = (r.cuerpo ?? []) as Cuerpo[];
    const completos = servicios.filter(
      (s) => s.nombre && s.duracionMin > 0 && s.duracionMin % 15 === 0 && Number(s.precio) > 0,
    );
    return {
      obtenido: `${r.status} con ${servicios.length} servicios; ${completos.length} con nombre, duración múltiplo de 15 y precio`,
      cumple: r.status === 200 && servicios.length === 5 && completos.length === 5,
    };
  },
});

casoDeSistema({
  id: 'PS-F06',
  requisito: 'RF-02',
  descripcion: 'La cita toma la duración y el precio del catálogo',
  entrada: `POST /api/citas Juan, barbero 1, servicio 2 "Corte + Barba" (60 min, $250), ${LUNES} 12:00`,
  esperado: '201, duración 60, precio 250.00, fin 13:00',
  async ejecutar() {
    const r = await agendar(JUAN, 1, 2, `${LUNES} 12:00`, 'PS-F06');
    const c = r.cuerpo;
    return {
      obtenido: `${resumen(r)}, duración ${c?.duracionMinAplicada}, precio ${Number(c?.precioAplicado).toFixed(2)}, fin ${hhmm(c?.fechaHoraFin)}`,
      cumple: r.status === 201 && c.duracionMinAplicada === 60 && Number(c.precioAplicado) === 250 && hhmm(c.fechaHoraFin) === '13:00',
    };
  },
});

casoDeSistema({
  id: 'PS-F07',
  requisito: 'RF-02',
  descripcion: 'El administrador da de alta un servicio nuevo desde el sistema',
  entrada: 'POST /api/servicios {idUsuario: 1, nombre "Mascarilla facial", duracionMin 45, precio 180}',
  esperado: '201 y el servicio aparece en GET /api/servicios',
  defecto: 'D-14-02',
  async ejecutar() {
    const r = await pedir('POST', '/api/servicios', {
      idUsuario: ADMIN,
      nombre: 'Mascarilla facial',
      duracionMin: 45,
      precio: 180,
    });
    const lista = await pedir('GET', '/api/servicios');
    const aparece = (lista.cuerpo as Cuerpo[]).some((s) => s.nombre === 'Mascarilla facial');
    return {
      obtenido: `${resumen(r)}; el servicio ${aparece ? 'sí' : 'no'} aparece en el catálogo`,
      cumple: r.status === 201 && aparece,
    };
  },
});

// =====================================================================
// RF-03 · Agendamiento anti-solapamiento (CU-01)
// =====================================================================

casoDeSistema({
  id: 'PS-F08',
  requisito: 'RF-03 / CU-01',
  descripcion: 'Flujo básico de CU-01: agendar y consultar la cita por folio',
  entrada: `POST /api/citas Carlos, barbero 2, servicio 1, ${LUNES} 10:00 · GET /api/citas/{folio}`,
  esperado: '201 con folio BC-AAAA-NNNNNN y estado Pendiente | GET 200 con los mismos datos e historial inicial',
  async ejecutar() {
    const r = await agendar(CARLOS, 2, 1, `${LUNES} 10:00`, 'PS-F08');
    folioCU01 = r.cuerpo?.folio ?? '';
    const g = await pedir('GET', `/api/citas/${folioCU01}`);
    const historial = g.cuerpo?.historial ?? [];
    return {
      obtenido: `${resumen(r)} folio ${folioCU01} estado ${r.cuerpo?.estado?.nombre} | GET ${g.status} estado ${g.cuerpo?.estado?.nombre}, inicio ${hhmm(g.cuerpo?.fechaHoraInicio)}, historial ${historial.length} registro(s)`,
      cumple:
        r.status === 201 && /^BC-\d{4}-\d{6}$/.test(folioCU01) && r.cuerpo.estado.nombre === 'Pendiente' &&
        g.status === 200 && g.cuerpo.estado.nombre === 'Pendiente' && hhmm(g.cuerpo.fechaHoraInicio) === '10:00' &&
        historial.length === 1,
    };
  },
});

casoDeSistema({
  id: 'PS-F09',
  requisito: 'RF-03',
  descripcion: 'Rechaza el traslape con el mismo barbero y permite otro barbero a la misma hora',
  entrada: `Cita de PS-F08 (barbero 2, 10:00-10:30) · POST Jorge barbero 2 a las 10:15 · POST Jorge barbero 3 a las 10:00`,
  esperado: 'Barbero 2: 409 HORARIO_OCUPADO | Barbero 3: 201',
  async ejecutar() {
    const mismo = await agendar(JORGE, 2, 1, `${LUNES} 10:15`, 'PS-F09a');
    const otro = await agendar(JORGE, 3, 1, `${LUNES} 10:00`, 'PS-F09b');
    return {
      obtenido: `Barbero 2: ${resumen(mismo)} | Barbero 3: ${resumen(otro)}`,
      cumple: mismo.status === 409 && mismo.cuerpo.error.codigo === 'HORARIO_OCUPADO' && otro.status === 201,
    };
  },
});

casoDeSistema({
  id: 'PS-F10',
  requisito: 'RF-03 / CU-01 6a',
  descripcion: 'Intento forzado de registrar citas concurrentes (verificación de la ERS)',
  entrada: `10 POST /api/citas SIMULTÁNEOS: barbero 2, servicio 1, ${LUNES} 16:00 (clientes 5, 6 y 7 alternados)`,
  esperado: 'Exactamente 1 respuesta 201 y 9 respuestas 409 HORARIO_OCUPADO; 1 sola cita activa en la BD',
  async ejecutar() {
    const clientes = [JUAN, CARLOS, JORGE];
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, (_, i) => agendar(clientes[i % 3], 2, 1, `${LUNES} 16:00`, `PS-F10 #${i + 1}`)),
    );
    const creadas = respuestas.filter((r) => r.status === 201).length;
    const ocupadas = respuestas.filter((r) => r.status === 409 && r.cuerpo.error.codigo === 'HORARIO_OCUPADO').length;
    const [{ total }] = await prisma.$queryRaw<{ total: number }[]>`
      SELECT COUNT(*)::int AS total FROM cita
      WHERE id_barbero = 2 AND id_estado <> 4 AND fecha_hora_inicio = ${`${LUNES} 16:00`}::timestamp`;
    return {
      obtenido: `${creadas} × 201, ${ocupadas} × 409 HORARIO_OCUPADO; ${total} cita(s) activa(s) en la BD`,
      cumple: creadas === 1 && ocupadas === 9 && total === 1,
    };
  },
});

casoDeSistema({
  id: 'PS-F11',
  requisito: 'RF-03',
  descripcion: 'Solo se agenda dentro del horario del barbero, en fecha futura y en bloques de 15 min',
  entrada: `Barbero 2: ${LUNES} 14:00 (comida) · ${DOMINGO} 11:00 (domingo) · 2025-01-06 10:00 (pasado) · ${LUNES} 10:10`,
  esperado: '422 FUERA_DE_HORARIO | 422 FUERA_DE_HORARIO | 422 FECHA_PASADA | 422 HORA_NO_VALIDA',
  async ejecutar() {
    const r = await Promise.all([
      agendar(JORGE, 2, 1, `${LUNES} 14:00`, 'PS-F11a'),
      agendar(JORGE, 2, 1, `${DOMINGO} 11:00`, 'PS-F11b'),
      agendar(JORGE, 2, 1, '2025-01-06 10:00', 'PS-F11c'),
      agendar(JORGE, 2, 1, `${LUNES} 10:10`, 'PS-F11d'),
    ]);
    const obtenido = r.map(resumen).join(' | ');
    return {
      obtenido,
      cumple: obtenido === '422 FUERA_DE_HORARIO | 422 FUERA_DE_HORARIO | 422 FECHA_PASADA | 422 HORA_NO_VALIDA',
    };
  },
});

// =====================================================================
// RF-04 · Panel de agenda diaria y cambio de estados
// =====================================================================

casoDeSistema({
  id: 'PS-F12',
  requisito: 'RF-04',
  descripcion: 'La agenda del día lista las citas activas en orden y oculta las canceladas',
  entrada: `Cita de Juan con barbero 3 a las 17:00 que Juan cancela · GET /api/agenda/${LUNES} y ?incluirCanceladas=true`,
  esperado: '200; citas ordenadas por hora; la cancelada no aparece y con incluirCanceladas=true sí aparece',
  async ejecutar() {
    const folio = await citaDePartida(JUAN, 3, 1, '17:00', 'PS-F12');
    const cancelar = await cambiarEstado(folio, JUAN, 4);
    const agenda = await pedir('GET', `/api/agenda/${LUNES}`);
    const conCanceladas = await pedir('GET', `/api/agenda/${LUNES}?incluirCanceladas=true`);
    const filas = (agenda.cuerpo?.citas ?? []) as Cuerpo[];
    const horas = filas.map((f) => String(f.fecha_hora_inicio));
    const ordenada = horas.every((h, i) => i === 0 || horas[i - 1] <= h);
    const oculta = !filas.some((f) => f.folio === folio);
    const visible = (conCanceladas.cuerpo?.citas as Cuerpo[]).some((f) => f.folio === folio && f.estado === 'Cancelada');
    return {
      obtenido: `${agenda.status}; ${filas.length} citas activas ${ordenada ? 'en orden' : 'DESORDENADAS'}; cancelada ${oculta ? 'oculta' : 'VISIBLE'}; con incluirCanceladas ${visible ? 'aparece' : 'NO aparece'} (cancelación: ${resumen(cancelar)})`,
      cumple: cancelar.status === 200 && agenda.status === 200 && ordenada && oculta && visible,
    };
  },
});

casoDeSistema({
  id: 'PS-F13',
  requisito: 'RF-04 / RF-05',
  descripcion: 'El barbero asignado lleva la cita de Pendiente a En Atención y a Finalizada, con bitácora',
  entrada: `Cita de Jorge con barbero 3, ${LUNES} 12:00 · PATCH /estado idUsuario 3: idEstado 2 y luego 3`,
  esperado: '200 En Atención | 200 Finalizada | historial: Pendiente → En Atención → Finalizada, cambios hechos por el usuario 3',
  async ejecutar() {
    folioFinalizada = await citaDePartida(JORGE, 3, 1, '12:00', 'PS-F13');
    const atender = await cambiarEstado(folioFinalizada, USUARIO_BARBERO_3, 2);
    const finalizar = await cambiarEstado(folioFinalizada, USUARIO_BARBERO_3, 3);
    const historial = (finalizar.cuerpo?.historial ?? []) as Cuerpo[];
    const pasos = historial.map((h) => h.estadoNuevo.nombre).join(' → ');
    const usuarios = historial.slice(1).map((h) => h.idUsuario);
    return {
      obtenido: `${resumen(atender)} ${atender.cuerpo?.estado?.nombre} | ${resumen(finalizar)} ${finalizar.cuerpo?.estado?.nombre} | historial: ${pasos}, usuarios ${usuarios.join(', ')}`,
      cumple:
        atender.status === 200 && finalizar.status === 200 && finalizar.cuerpo.estado.nombre === 'Finalizada' &&
        pasos === 'Pendiente → En Atención → Finalizada' && usuarios.every((u) => u === USUARIO_BARBERO_3),
    };
  },
});

casoDeSistema({
  id: 'PS-F14',
  requisito: 'RF-04 / RF-05',
  descripcion: 'Rechaza saltos de estado que no siguen el ciclo de vida',
  entrada: `Cita Pendiente de Carlos con barbero 4 (15:00): pasar a Finalizada · Cita Finalizada de PS-F13: el admin la cancela`,
  esperado: '422 TRANSICION_NO_PERMITIDA | 422 TRANSICION_NO_PERMITIDA',
  async ejecutar() {
    const folio = await citaDePartida(CARLOS, 4, 1, '15:00', 'PS-F14');
    const saltar = await cambiarEstado(folio, USUARIO_BARBERO_4, 3);
    const regresar = await cambiarEstado(folioFinalizada, ADMIN, 4);
    const obtenido = `${resumen(saltar)} | ${resumen(regresar)}`;
    return { obtenido, cumple: obtenido === '422 TRANSICION_NO_PERMITIDA | 422 TRANSICION_NO_PERMITIDA' };
  },
});

casoDeSistema({
  id: 'PS-F15',
  requisito: 'RF-05 / RF-03',
  descripcion: 'Cancelar una cita libera el horario para otro cliente',
  entrada: `Cita de Juan con barbero 1, ${LUNES} 17:00 · Carlos pide la misma hora · Juan cancela · Carlos vuelve a pedirla`,
  esperado: '409 HORARIO_OCUPADO | 200 Cancelada | 201',
  async ejecutar() {
    const folio = await citaDePartida(JUAN, 1, 1, '17:00', 'PS-F15');
    const antes = await agendar(CARLOS, 1, 1, `${LUNES} 17:00`, 'PS-F15a');
    const cancelar = await cambiarEstado(folio, JUAN, 4);
    const despues = await agendar(CARLOS, 1, 1, `${LUNES} 17:00`, 'PS-F15b');
    return {
      obtenido: `${resumen(antes)} | ${resumen(cancelar)} ${cancelar.cuerpo?.estado?.nombre} | ${resumen(despues)}`,
      cumple: antes.status === 409 && cancelar.status === 200 && despues.status === 201,
    };
  },
});

casoDeSistema({
  id: 'PS-F16',
  requisito: 'RF-03 (HU-09)',
  descripcion: 'Reprogramar respeta el anti-solapamiento y recalcula la hora de fin',
  entrada: `Cita de Jorge con barbero 2, ${LUNES} 11:00 · PATCH {idUsuario 7, fechaHoraInicio 11:30} · PATCH a las 10:00 (ocupado por PS-F08)`,
  esperado: '200 con inicio 11:30 y fin 12:00 | 409 HORARIO_OCUPADO',
  async ejecutar() {
    const folio = await citaDePartida(JORGE, 2, 1, '11:00', 'PS-F16');
    const libre = await pedir('PATCH', `/api/citas/${folio}`, { idUsuario: JORGE, fechaHoraInicio: `${LUNES} 11:30` });
    const ocupado = await pedir('PATCH', `/api/citas/${folio}`, { idUsuario: JORGE, fechaHoraInicio: `${LUNES} 10:00` });
    return {
      obtenido: `${resumen(libre)} con inicio ${hhmm(libre.cuerpo?.fechaHoraInicio)} y fin ${hhmm(libre.cuerpo?.fechaHoraFin)} | ${resumen(ocupado)}`,
      cumple:
        libre.status === 200 && hhmm(libre.cuerpo.fechaHoraInicio) === '11:30' && hhmm(libre.cuerpo.fechaHoraFin) === '12:00' &&
        ocupado.status === 409 && ocupado.cuerpo.error.codigo === 'HORARIO_OCUPADO',
    };
  },
});

casoDeSistema({
  id: 'PS-F17',
  requisito: 'RF-04',
  descripcion: 'La hora de la agenda se interpreta igual en el navegador de la barbería',
  entrada: `GET /api/agenda/${LUNES}: valor fecha_hora_inicio de la cita de PS-F08 (10:00) leído con new Date() en America/Chihuahua`,
  esperado: '10:00',
  defecto: 'D-14-03',
  async ejecutar() {
    const agenda = await pedir('GET', `/api/agenda/${LUNES}`);
    const fila = (agenda.cuerpo.citas as Cuerpo[]).find((f) => f.folio === folioCU01);
    const valor = String(fila?.fecha_hora_inicio);
    const enPantalla = new Date(valor).toLocaleTimeString('es-MX', {
      timeZone: 'America/Chihuahua',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    return { obtenido: `${enPantalla} (la API envía "${valor}", con Z = UTC)`, cumple: enPantalla === '10:00' };
  },
});
