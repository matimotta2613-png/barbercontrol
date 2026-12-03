/**
 * BarberControl v1.4 | Registro de casos de prueba de sistema
 * src/tests/sistema/registro-sistema.ts
 *
 * Cada caso declara: ID, requisito de la ERS que verifica, entrada,
 * resultado esperado y la función que lo ejecuta contra el sistema completo.
 * Si se define RESULTADOS_DIR, al terminar se guarda un JSON con el
 * resultado obtenido de cada caso (de ahí salen las tablas del reporte).
 *
 * Un caso que documenta un defecto ABIERTO se marca con "defecto": se ejecuta
 * y se registra como FALLA, pero node:test lo reporta como TODO para que la
 * suite no bloquee el pipeline mientras el defecto sigue planeado.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

export interface CasoDeSistema {
  id: string;
  requisito: string;
  descripcion: string;
  entrada: string;
  esperado: string;
  defecto?: string;
  ejecutar: () => Promise<{ obtenido: string; cumple: boolean }>;
}

interface ResultadoDeCaso extends Omit<CasoDeSistema, 'ejecutar'> {
  obtenido: string;
  estado: 'PASA' | 'FALLA';
  duracionMs: number;
}

const resultados: ResultadoDeCaso[] = [];

export function casoDeSistema(caso: CasoDeSistema): void {
  const { ejecutar, ...datos } = caso;
  const opciones = caso.defecto ? { todo: `${caso.defecto} abierto` } : {};
  test(`${caso.id} | ${caso.requisito} | ${caso.descripcion}`, opciones, async () => {
    const inicio = performance.now();
    let obtenido: string;
    let cumple: boolean;
    try {
      ({ obtenido, cumple } = await ejecutar());
    } catch (error) {
      obtenido = `EXCEPCIÓN: ${(error as Error).message}`;
      cumple = false;
    }
    resultados.push({
      ...datos,
      obtenido,
      estado: cumple ? 'PASA' : 'FALLA',
      duracionMs: Math.round(performance.now() - inicio),
    });
    if (!cumple) throw new Error(`Esperado: ${caso.esperado}\nObtenido: ${obtenido}`);
  });
}

export function guardarResultados(nombreArchivo: string): void {
  const carpeta = process.env.RESULTADOS_DIR;
  if (!carpeta) return;
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, `${nombreArchivo}.json`), JSON.stringify(resultados, null, 2));
}
