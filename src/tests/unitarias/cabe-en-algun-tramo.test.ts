/**
 * BarberControl v1.3 | Pruebas unitarias de caja negra
 * FUNCIÓN CRÍTICA 1: cabeEnAlgunTramo(inicio, duracionMin, tramos)  — src/services/disponibilidad.ts
 *
 * Regla de negocio: la cita completa (inicio + duración) debe quedar dentro de
 * UN tramo de trabajo del barbero. Si la acepta por error, se agenda a alguien
 * en la hora de comida o fuera del horario; si la rechaza por error, se pierde
 * una cita válida.
 *
 * Horario de prueba (el del script 7.1): 10:00-14:00 y 15:00-19:00.
 *
 * Clases de equivalencia (sobre el intervalo [inicio, fin]):
 *   CE-1 (válida)   la cita queda completa en el tramo matutino
 *   CE-2 (válida)   la cita queda completa en el tramo vespertino
 *   CE-3 (inválida) empieza antes de abrir (inicio < 10:00)
 *   CE-4 (inválida) cruza la hora de comida (empieza en la mañana y termina después de 14:00)
 *   CE-5 (inválida) empieza durante la hora de comida (14:00 <= inicio < 15:00)
 *   CE-6 (inválida) termina después de cerrar (fin > 19:00) o empieza ya cerrado
 *   CE-7 (inválida) el barbero no tiene tramos ese día (p. ej. domingo)
 *   CE-8 (inválida) la duración es mayor que cualquier tramo
 *
 * Valores límite: cada frontera (10:00, 14:00, 15:00, 19:00) se prueba en el
 * minuto anterior, en el propio minuto y en el siguiente. Las fronteras son
 * inclusivas: se puede empezar a las 10:00 y terminar exactamente a las 14:00.
 */
import { cabeEnAlgunTramo } from '../../services/disponibilidad';
import { horaLocal } from '../../utils/fechas';
import { ejecutarCasos, type CasoDePrueba } from './registro-de-casos';

const HORARIO = [
  { horaInicio: new Date('1970-01-01T10:00:00Z'), horaFin: new Date('1970-01-01T14:00:00Z') },
  { horaInicio: new Date('1970-01-01T15:00:00Z'), horaFin: new Date('1970-01-01T19:00:00Z') },
];
const DIA = '2026-12-04'; // viernes

const CABE = 'CABE';
const NO_CABE = 'NO CABE';

function cita(
  id: string, tecnica: string, descripcion: string,
  hora: string, duracion: number, esperado: string, tramos = HORARIO,
): CasoDePrueba {
  const textoTramos = tramos.length ? '10:00-14:00 y 15:00-19:00' : 'sin tramos';
  return {
    id, tecnica, descripcion,
    entrada: `inicio ${hora}, duración ${duracion} min, horario ${textoTramos}`,
    esperado,
    obtener: () => (cabeEnAlgunTramo(horaLocal(`${DIA} ${hora}`), duracion, tramos) ? CABE : NO_CABE),
  };
}

const casos: CasoDePrueba[] = [
  // --- Clases de equivalencia (un representante típico de cada clase) ---
  cita('CP-H01', 'CE-1 (válida)', 'Cita a media mañana', '11:00', 60, CABE),
  cita('CP-H02', 'CE-2 (válida)', 'Cita a media tarde', '16:30', 30, CABE),
  cita('CP-H03', 'CE-3 (inválida)', 'Cita antes de abrir', '08:00', 30, NO_CABE),
  cita('CP-H04', 'CE-4 (inválida)', 'Cita que invade la hora de comida', '13:30', 60, NO_CABE),
  cita('CP-H05', 'CE-5 (inválida)', 'Cita que empieza en la hora de comida', '14:30', 30, NO_CABE),
  cita('CP-H06', 'CE-6 (inválida)', 'Cita después del cierre', '19:30', 30, NO_CABE),
  cita('CP-H07', 'CE-7 (inválida)', 'Barbero sin horario ese día', '11:00', 30, NO_CABE, []),

  // --- Valores límite: apertura 10:00 (inicio) ---
  cita('CP-H08', 'VL apertura: 09:59', 'Un minuto antes de abrir', '09:59', 30, NO_CABE),
  cita('CP-H09', 'VL apertura: 10:00', 'Justo a la hora de abrir', '10:00', 30, CABE),
  cita('CP-H10', 'VL apertura: 10:01', 'Un minuto después de abrir', '10:01', 30, CABE),

  // --- Valores límite: inicio de la comida 14:00 (fin de la cita) ---
  cita('CP-H11', 'VL comida: fin 13:59', 'Termina un minuto antes de la comida', '12:59', 60, CABE),
  cita('CP-H12', 'VL comida: fin 14:00', 'Termina justo a las 14:00', '13:00', 60, CABE),
  cita('CP-H13', 'VL comida: fin 14:01', 'Termina un minuto después de las 14:00', '13:01', 60, NO_CABE),

  // --- Valores límite: regreso de la comida 15:00 (inicio) ---
  cita('CP-H14', 'VL regreso: 14:59', 'Empieza un minuto antes del regreso', '14:59', 30, NO_CABE),
  cita('CP-H15', 'VL regreso: 15:00', 'Empieza justo al regreso', '15:00', 30, CABE),
  cita('CP-H16', 'VL regreso: 15:01', 'Empieza un minuto después del regreso', '15:01', 30, CABE),

  // --- Valores límite: cierre 19:00 (fin de la cita) ---
  cita('CP-H17', 'VL cierre: fin 18:59', 'Termina un minuto antes del cierre', '17:59', 60, CABE),
  cita('CP-H18', 'VL cierre: fin 19:00', 'Termina justo al cierre', '18:00', 60, CABE),
  cita('CP-H19', 'VL cierre: fin 19:01', 'Termina un minuto después del cierre', '18:01', 60, NO_CABE),
  cita('CP-H20', 'VL cierre: inicio 19:00', 'Empieza justo cuando cierra', '19:00', 15, NO_CABE),

  // --- Valores límite: duración (múltiplos de 15 del catálogo) ---
  cita('CP-H21', 'VL duración: 15 min', 'Servicio más corto en el último bloque', '18:45', 15, CABE),
  cita('CP-H22', 'VL duración: 240 min', 'Duración igual al tramo completo', '10:00', 240, CABE),
  cita('CP-H23', 'CE-8 / VL duración: 255 min', 'Duración mayor que cualquier tramo', '10:00', 255, NO_CABE),
];

ejecutarCasos('cabe-en-algun-tramo', casos);
