/**
 * BarberControl v1.3 | Pruebas unitarias de caja negra
 * FUNCIÓN CRÍTICA 2: validarNuevaCita(cuerpo)  — src/validators/cita.validator.ts
 *
 * Es la puerta de entrada de POST /api/citas: todo lo que deja pasar llega a
 * las reglas de agenda y a PostgreSQL. Debe aceptar solo datos con formato
 * correcto y rechazar lo demás con un error 400 que diga qué está mal.
 *
 * Cada caso parte de una cita válida y cambia UN solo campo, para que el
 * resultado dependa únicamente de la clase que se está probando.
 *
 * Clases de equivalencia
 *   Cuerpo:        CE-C1 objeto JSON (válida) | CE-C2 null, arreglo o texto (inválida)
 *   Identificadores (idCliente, idBarbero, idServicio; columnas INTEGER de PostgreSQL):
 *                  CE-I1 entero entre 1 y 2 147 483 647 (válida)
 *                  CE-I2 cero o negativo | CE-I3 decimal | CE-I4 texto o booleano
 *                  CE-I5 ausente o null | CE-I6 entero mayor que 2 147 483 647 (inválidas)
 *   fechaHoraInicio:
 *                  CE-F1 "AAAA-MM-DD HH:mm" o "AAAA-MM-DDTHH:mm" con fecha real (válida)
 *                  CE-F2 otro formato | CE-F3 fecha u hora imposible | CE-F4 ausente | CE-F5 no es texto
 *   observaciones (opcional, máx. 255):
 *                  CE-O1 ausente, vacía o solo espacios -> sin valor (válida)
 *                  CE-O2 texto de 1 a 255 caracteres (válida)
 *                  CE-O3 más de 255 caracteres | CE-O4 no es texto (inválidas)
 *
 * Valores límite: ids 0/1/2 y 2 147 483 646/647/648; hora 23:59/24:00 y
 * minuto 59/60; 28-29 de febrero en año bisiesto y no bisiesto; largo del
 * texto de la fecha 16/17; observaciones de 0/1/255/256 caracteres.
 */
import { ErrorDeValidacion } from '../../errors/errores';
import { formatearFechaHora } from '../../utils/fechas';
import { validarNuevaCita } from '../../validators/cita.validator';
import { ejecutarCasos, type CasoDePrueba } from './registro-de-casos';

const CITA_VALIDA = { idCliente: 5, idBarbero: 2, idServicio: 1, fechaHoraInicio: '2026-12-04 11:00' };
type Campo = 'idCliente' | 'idBarbero' | 'idServicio' | 'fechaHoraInicio' | 'observaciones';

/** Muestra el resultado de validar en una sola línea comparable. */
function resultadoDe(cuerpo: unknown, campo: Campo): string {
  try {
    const cita = validarNuevaCita(cuerpo);
    const valor = cita[campo];
    const texto = valor instanceof Date ? formatearFechaHora(valor) : valor === undefined ? 'sin valor' : String(valor);
    return `ACEPTA (${campo} = ${texto})`;
  } catch (error) {
    if (error instanceof ErrorDeValidacion) return `RECHAZA 400: ${error.detalles.join(' | ')}`;
    throw error;
  }
}

/** Entrada en texto legible (solo el campo que cambia). */
function describir(valor: unknown): string {
  if (valor === undefined) return '(ausente)';
  if (typeof valor === 'string' && valor.length > 20) {
    const recortado = valor.trim();
    const espacios = valor.length - recortado.length;
    return `"${recortado[0]}…" (${valor.length} caracteres${espacios ? `, ${espacios} son espacios en los extremos` : ''})`;
  }
  return JSON.stringify(valor);
}

function campo(
  id: string, tecnica: string, descripcion: string,
  nombre: Campo, valor: unknown, esperado: string,
): CasoDePrueba {
  const cuerpo: Record<string, unknown> = { ...CITA_VALIDA };
  if (valor === undefined) delete cuerpo[nombre];
  else cuerpo[nombre] = valor;
  return {
    id, tecnica, descripcion,
    entrada: `${nombre}: ${describir(valor)}`,
    esperado,
    obtener: () => resultadoDe(cuerpo, nombre),
  };
}

const acepta = (nombre: Campo, valor: string) => `ACEPTA (${nombre} = ${valor})`;
const rechaza = (...mensajes: string[]) => `RECHAZA 400: ${mensajes.join(' | ')}`;
const NO_ES_ENTERO = (c: string) => rechaza(`${c} debe ser un número entero positivo`);
const MUY_GRANDE = (c: string) => rechaza(`${c} no puede ser mayor que 2147483647`);
const MAL_FORMATO = rechaza('fechaHoraInicio debe tener el formato AAAA-MM-DD HH:mm');
const NO_ES_OBJETO = rechaza('El cuerpo de la petición debe ser un objeto JSON');
const LARGO = (n: number, extremos = 0) => ' '.repeat(extremos) + 'x'.repeat(n) + ' '.repeat(extremos);

const casos: CasoDePrueba[] = [
  // --- Cuerpo de la petición ---
  {
    id: 'CP-V01', tecnica: 'CE-C1 (válida)', descripcion: 'Cita completa y correcta',
    entrada: JSON.stringify(CITA_VALIDA),
    esperado: acepta('fechaHoraInicio', '2026-12-04 11:00'),
    obtener: () => resultadoDe(CITA_VALIDA, 'fechaHoraInicio'),
  },
  {
    id: 'CP-V02', tecnica: 'CE-C2 (inválida)', descripcion: 'Cuerpo null',
    entrada: 'null', esperado: NO_ES_OBJETO, obtener: () => resultadoDe(null, 'idCliente'),
  },
  {
    id: 'CP-V03', tecnica: 'CE-C2 (inválida)', descripcion: 'Cuerpo es un arreglo',
    entrada: '[ ]', esperado: NO_ES_OBJETO, obtener: () => resultadoDe([], 'idCliente'),
  },
  {
    id: 'CP-V04', tecnica: 'CE-C1 + CE-I5 + CE-F4', descripcion: 'Objeto vacío: reporta todos los faltantes juntos',
    entrada: '{ }',
    esperado: rechaza('idCliente es obligatorio', 'idBarbero es obligatorio', 'idServicio es obligatorio', 'fechaHoraInicio es obligatorio'),
    obtener: () => resultadoDe({}, 'idCliente'),
  },

  // --- Identificadores: clases de equivalencia ---
  campo('CP-V05', 'CE-I2 (inválida)', 'Id negativo', 'idBarbero', -3, NO_ES_ENTERO('idBarbero')),
  campo('CP-V06', 'CE-I3 (inválida)', 'Id decimal', 'idBarbero', 1.5, NO_ES_ENTERO('idBarbero')),
  campo('CP-V07', 'CE-I4 (inválida)', 'Id como texto', 'idBarbero', '2', NO_ES_ENTERO('idBarbero')),
  campo('CP-V08', 'CE-I4 (inválida)', 'Id booleano', 'idBarbero', true, NO_ES_ENTERO('idBarbero')),
  campo('CP-V09', 'CE-I5 (inválida)', 'Id ausente', 'idBarbero', undefined, rechaza('idBarbero es obligatorio')),
  campo('CP-V10', 'CE-I5 (inválida)', 'Id en null', 'idBarbero', null, rechaza('idBarbero es obligatorio')),

  // --- Identificadores: valores límite inferiores ---
  campo('CP-V11', 'VL inferior: 0', 'Id cero', 'idBarbero', 0, NO_ES_ENTERO('idBarbero')),
  campo('CP-V12', 'VL inferior: 1', 'Id mínimo válido', 'idBarbero', 1, acepta('idBarbero', '1')),
  campo('CP-V13', 'VL inferior: 2', 'Id inmediato superior al mínimo', 'idBarbero', 2, acepta('idBarbero', '2')),

  // --- Identificadores: valores límite superiores (máximo de INTEGER en PostgreSQL) ---
  campo('CP-V14', 'VL superior: 2147483646', 'Id inmediato inferior al máximo', 'idBarbero', 2147483646, acepta('idBarbero', '2147483646')),
  campo('CP-V15', 'VL superior: 2147483647', 'Id máximo que cabe en la BD', 'idBarbero', 2147483647, acepta('idBarbero', '2147483647')),
  campo('CP-V16', 'VL superior: 2147483648', 'Id un número arriba del máximo', 'idBarbero', 2147483648, MUY_GRANDE('idBarbero')),
  campo('CP-V17', 'CE-I6 (inválida)', 'Id enorme (9007199254740991)', 'idBarbero', Number.MAX_SAFE_INTEGER, MUY_GRANDE('idBarbero')),
  campo('CP-V18', 'CE-I6 (inválida)', 'idCliente arriba del máximo', 'idCliente', 2147483648, MUY_GRANDE('idCliente')),
  campo('CP-V19', 'CE-I6 (inválida)', 'idServicio arriba del máximo', 'idServicio', 2147483648, MUY_GRANDE('idServicio')),

  // --- fechaHoraInicio: clases de equivalencia ---
  campo('CP-V20', 'CE-F1 (válida)', 'Formato con "T" entre fecha y hora', 'fechaHoraInicio', '2026-12-04T11:00', acepta('fechaHoraInicio', '2026-12-04 11:00')),
  campo('CP-V21', 'CE-F2 (inválida)', 'Formato día/mes/año', 'fechaHoraInicio', '04/12/2026 11:00', MAL_FORMATO),
  campo('CP-V22', 'CE-F2 (inválida)', 'Día sin cero a la izquierda', 'fechaHoraInicio', '2026-12-4 11:00', MAL_FORMATO),
  campo('CP-V23', 'CE-F3 (inválida)', 'Día que no existe (31 de noviembre)', 'fechaHoraInicio', '2026-11-31 10:00', MAL_FORMATO),
  campo('CP-V24', 'CE-F4 (inválida)', 'Fecha ausente', 'fechaHoraInicio', undefined, rechaza('fechaHoraInicio es obligatorio')),
  campo('CP-V25', 'CE-F5 (inválida)', 'Fecha enviada como número', 'fechaHoraInicio', 202612041100, rechaza('fechaHoraInicio debe ser texto')),

  // --- fechaHoraInicio: valores límite ---
  campo('CP-V26', 'VL hora: 23:59', 'Último minuto del día', 'fechaHoraInicio', '2026-12-04 23:59', acepta('fechaHoraInicio', '2026-12-04 23:59')),
  campo('CP-V27', 'VL hora: 24:00', 'Hora 24 no existe', 'fechaHoraInicio', '2026-12-04 24:00', MAL_FORMATO),
  campo('CP-V28', 'VL minuto: 60', 'Minuto 60 no existe', 'fechaHoraInicio', '2026-12-04 11:60', MAL_FORMATO),
  campo('CP-V29', 'VL febrero: 28/02/2027', 'Último día de febrero (año normal)', 'fechaHoraInicio', '2027-02-28 10:00', acepta('fechaHoraInicio', '2027-02-28 10:00')),
  campo('CP-V30', 'VL febrero: 29/02/2027', '29 de febrero en año no bisiesto', 'fechaHoraInicio', '2027-02-29 10:00', MAL_FORMATO),
  campo('CP-V31', 'VL febrero: 29/02/2028', '29 de febrero en año bisiesto', 'fechaHoraInicio', '2028-02-29 10:00', acepta('fechaHoraInicio', '2028-02-29 10:00')),
  campo('CP-V32', 'VL largo: 17 caracteres', 'Fecha con segundos (un carácter de más)', 'fechaHoraInicio', '2026-12-04 11:00:00', rechaza('fechaHoraInicio no puede pasar de 16 caracteres')),

  // --- observaciones: clases de equivalencia y límites ---
  campo('CP-V33', 'CE-O1 (válida)', 'Sin observaciones', 'observaciones', undefined, acepta('observaciones', 'sin valor')),
  campo('CP-V34', 'VL largo: 0 (vacía)', 'Observaciones vacías', 'observaciones', '', acepta('observaciones', 'sin valor')),
  campo('CP-V35', 'CE-O1 (válida)', 'Observaciones con solo espacios', 'observaciones', '   ', acepta('observaciones', 'sin valor')),
  campo('CP-V36', 'VL largo: 1', 'Observación de un carácter', 'observaciones', 'x', acepta('observaciones', 'x')),
  campo('CP-V37', 'VL largo: 255', 'Observación del largo máximo', 'observaciones', LARGO(255), acepta('observaciones', LARGO(255))),
  campo('CP-V38', 'VL largo: 256', 'Observación un carácter arriba del máximo', 'observaciones', LARGO(256), rechaza('observaciones no puede pasar de 255 caracteres')),
  campo('CP-V39', 'CE-O2 (válida)', '255 caracteres + espacios en los extremos', 'observaciones', LARGO(255, 2), acepta('observaciones', LARGO(255))),
  campo('CP-V40', 'CE-O4 (inválida)', 'Observaciones como número', 'observaciones', 5, rechaza('observaciones debe ser texto')),
];

ejecutarCasos('validar-nueva-cita', casos);
