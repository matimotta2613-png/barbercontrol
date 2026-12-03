/**
 * BarberControl v1.4 | Prueba no funcional PS-NF01 (RNF-01 Rendimiento)
 * src/scripts/prueba-rendimiento.ts
 *
 * RNF-01 (ERS, Semana 1): "El tiempo de respuesta al verificar disponibilidad
 * de agenda no debe exceder de 1.5 s bajo 30 usuarios simultáneos".
 *
 * Criterio de éxito (las dos condiciones):
 *   1. Ninguna petición tarda más de 1500 ms (máximo <= 1500 ms).
 *   2. Ninguna petición termina en error del servidor (5xx) o de red.
 *   Los 409 HORARIO_OCUPADO son respuestas de negocio esperadas, no errores.
 *
 * Carga: 30 usuarios virtuales arrancan AL MISMO TIEMPO. Cada uno:
 *   - reserva una cita (POST /api/citas: valida horario y anti-solapamiento),
 *   - 10 veces consulta la agenda del día (GET /api/agenda/:fecha) y los
 *     horarios ocupados de un barbero (GET /api/citas?fecha=&idBarbero=),
 *   - intenta reservar otra vez su mismo horario (debe recibir 409).
 *
 * Uso (con el servidor encendido en otra terminal: npm run dev):
 *   npm run prueba:rendimiento
 * Variables opcionales: BASE_URL (http://localhost:3000), USUARIOS (30),
 * ITERACIONES (10), UMBRAL_MS (1500), RESULTADOS_DIR (guarda un JSON).
 *
 * Las citas de la prueba llevan "PS-NF01" en observaciones y se borran al
 * empezar y al terminar.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cerrarConexion, prisma } from '../config/database';
import { ahoraLocal } from '../utils/fechas';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const USUARIOS = Number(process.env.USUARIOS ?? 30);
const ITERACIONES = Number(process.env.ITERACIONES ?? 10);
const UMBRAL_MS = Number(process.env.UMBRAL_MS ?? 1500);
const MARCA = 'PS-NF01';
const CLIENTES = [5, 6, 7];
const BARBEROS = [1, 2, 3, 4];

type Operacion = 'Reservar cita (POST /api/citas)' | 'Agenda del día (GET /api/agenda)' | 'Horarios del barbero (GET /api/citas)' | 'Reservar horario ocupado (POST, 409)';

interface Medicion {
  operacion: Operacion;
  ms: number;
  status: number;
}

/** Primer martes al menos 90 días adelante (no choca con las fechas de sistema-bd). */
function martesDePrueba(): string {
  const hoy = ahoraLocal();
  const dia = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate() + 90));
  while (dia.getUTCDay() !== 2) dia.setUTCDate(dia.getUTCDate() + 1);
  return dia.toISOString().slice(0, 10);
}

async function medir(operacion: Operacion, ruta: string, cuerpo?: unknown): Promise<Medicion> {
  const inicio = performance.now();
  let status = 0;
  try {
    const respuesta = await fetch(`${BASE_URL}${ruta}`, {
      method: cuerpo === undefined ? 'GET' : 'POST',
      headers: cuerpo === undefined ? undefined : { 'content-type': 'application/json' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    await respuesta.arrayBuffer(); // el tiempo incluye recibir la respuesta completa
    status = respuesta.status;
  } catch {
    status = 0; // error de red
  }
  return { operacion, ms: performance.now() - inicio, status };
}

/** "HH:mm" del horario que le toca a cada usuario: 8 turnos de 30 min por barbero en la mañana. */
function horarioDelUsuario(i: number): { idBarbero: number; hora: string } {
  const turno = Math.floor(i / BARBEROS.length); // 0..7
  const minutos = 10 * 60 + turno * 30;
  const hora = `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
  return { idBarbero: BARBEROS[i % BARBEROS.length], hora };
}

async function usuarioVirtual(i: number, fecha: string): Promise<Medicion[]> {
  const mediciones: Medicion[] = [];
  const { idBarbero, hora } = horarioDelUsuario(i);
  const cita = {
    idCliente: CLIENTES[i % CLIENTES.length],
    idBarbero,
    idServicio: 1,
    fechaHoraInicio: `${fecha} ${hora}`,
    observaciones: `${MARCA} usuario ${i + 1}`,
  };

  mediciones.push(await medir('Reservar cita (POST /api/citas)', '/api/citas', cita));
  for (let n = 0; n < ITERACIONES; n++) {
    mediciones.push(await medir('Agenda del día (GET /api/agenda)', `/api/agenda/${fecha}`));
    mediciones.push(await medir('Horarios del barbero (GET /api/citas)', `/api/citas?fecha=${fecha}&idBarbero=${idBarbero}`));
  }
  mediciones.push(await medir('Reservar horario ocupado (POST, 409)', '/api/citas', cita));
  return mediciones;
}

function percentil(valores: number[], p: number): number {
  const ordenados = [...valores].sort((a, b) => a - b);
  const indice = Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1);
  return ordenados[Math.max(0, indice)];
}

function estadisticas(mediciones: Medicion[]) {
  const ms = mediciones.map((m) => m.ms);
  const codigos: Record<string, number> = {};
  for (const m of mediciones) codigos[m.status] = (codigos[m.status] ?? 0) + 1;
  return {
    peticiones: mediciones.length,
    minimoMs: Math.round(Math.min(...ms)),
    promedioMs: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length),
    p50Ms: Math.round(percentil(ms, 50)),
    p95Ms: Math.round(percentil(ms, 95)),
    p99Ms: Math.round(percentil(ms, 99)),
    maximoMs: Math.round(Math.max(...ms)),
    errores: mediciones.filter((m) => m.status === 0 || m.status >= 500).length,
    codigos,
  };
}

async function limpiar(): Promise<void> {
  await prisma.$executeRaw`DELETE FROM historial_estado_cita
    WHERE id_cita IN (SELECT id_cita FROM cita WHERE observaciones LIKE ${MARCA + '%'})`;
  await prisma.$executeRaw`DELETE FROM cita WHERE observaciones LIKE ${MARCA + '%'}`;
}

async function main(): Promise<void> {
  const fecha = martesDePrueba();
  await limpiar();

  const estado = await fetch(`${BASE_URL}/api/status`).then((r) => r.json()).catch(() => null);
  if (!estado || estado.status !== 'ONLINE') {
    throw new Error(`El servidor no responde en ${BASE_URL}. Enciéndelo con "npm run dev" en otra terminal.`);
  }

  console.log(`PS-NF01 · RNF-01 · ${USUARIOS} usuarios simultáneos · ${ITERACIONES} consultas dobles c/u · fecha ${fecha}`);
  console.log(`Servidor: ${BASE_URL} · ${estado.db.motor} · Node.js ${process.version}`);

  const inicio = performance.now();
  const porUsuario = await Promise.all(Array.from({ length: USUARIOS }, (_, i) => usuarioVirtual(i, fecha)));
  const duracionTotalMs = Math.round(performance.now() - inicio);
  const todas = porUsuario.flat();

  const operaciones = [...new Set(todas.map((m) => m.operacion))];
  const tabla = operaciones.map((operacion) => ({ operacion, ...estadisticas(todas.filter((m) => m.operacion === operacion)) }));
  const global = estadisticas(todas);

  const reservasCreadas = todas.filter((m) => m.operacion === 'Reservar cita (POST /api/citas)' && m.status === 201).length;
  const rechazosCorrectos = todas.filter((m) => m.operacion === 'Reservar horario ocupado (POST, 409)' && m.status === 409).length;

  console.table(
    [...tabla, { operacion: 'TOTAL', ...global }].map(({ codigos, ...fila }) => ({
      ...fila,
      codigos: Object.entries(codigos).map(([c, n]) => `${c}×${n}`).join(' '),
    })),
  );

  const cumpleTiempo = global.maximoMs <= UMBRAL_MS;
  const sinErrores = global.errores === 0;
  const veredicto = cumpleTiempo && sinErrores ? 'PASA' : 'FALLA';
  console.log(`Reservas creadas: ${reservasCreadas}/${USUARIOS} · rechazos 409 correctos: ${rechazosCorrectos}/${USUARIOS}`);
  console.log(`Criterio: máximo <= ${UMBRAL_MS} ms -> ${global.maximoMs} ms (${cumpleTiempo ? 'cumple' : 'NO cumple'}) · errores 5xx/red = 0 -> ${global.errores} (${sinErrores ? 'cumple' : 'NO cumple'})`);
  console.log(`Duración total de la prueba: ${duracionTotalMs} ms · Resultado PS-NF01: ${veredicto}`);

  const carpeta = process.env.RESULTADOS_DIR;
  if (carpeta) {
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(
      join(carpeta, 'rendimiento-rnf01.json'),
      JSON.stringify(
        {
          fecha, usuarios: USUARIOS, iteraciones: ITERACIONES, umbralMs: UMBRAL_MS, motor: estado.db.motor,
          node: process.version, duracionTotalMs, tabla, global, reservasCreadas, rechazosCorrectos, veredicto,
          muestras: todas.map((m) => ({ ...m, ms: Math.round(m.ms * 10) / 10 })),
        },
        null,
        2,
      ),
    );
  }

  await limpiar();
  process.exitCode = veredicto === 'PASA' ? 0 : 1;
}

main()
  .catch((error) => {
    console.error('[PS-NF01]', (error as Error).message);
    process.exitCode = 1;
  })
  .finally(() => cerrarConexion());
