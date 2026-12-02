/**
 * BarberControl v1.3 | Registro de casos de prueba
 * src/tests/unitarias/registro-de-casos.ts
 *
 * Cada caso de prueba se declara con: ID, técnica (clase de equivalencia o
 * valor límite), entrada, resultado esperado y la acción que produce el
 * resultado obtenido.
 *
 * Si se define la variable RESULTADOS_DIR, al terminar se guarda un JSON con
 * el resultado de cada caso. Sin esa variable las pruebas corren normal.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

export interface CasoDePrueba {
  id: string;
  tecnica: string; // p. ej. "CE-3 (inválida)" o "VL: 14:00"
  descripcion: string;
  entrada: string;
  esperado: string;
  obtener: () => string;
}

interface Resultado extends Omit<CasoDePrueba, 'obtener'> {
  obtenido: string;
  estado: 'PASA' | 'FALLA';
}

const resultados: Resultado[] = [];

/** Registra los casos como pruebas de node:test y guarda el resultado de cada uno. */
export function ejecutarCasos(nombreArchivo: string, casos: CasoDePrueba[]): void {
  for (const { obtener, ...caso } of casos) {
    test(`${caso.id} | ${caso.descripcion}`, () => {
      let obtenido: string;
      try {
        obtenido = obtener();
      } catch (error) {
        obtenido = `EXCEPCIÓN: ${(error as Error).message}`;
      }
      resultados.push({ ...caso, obtenido, estado: obtenido === caso.esperado ? 'PASA' : 'FALLA' });
      assert.equal(obtenido, caso.esperado);
    });
  }

  const carpeta = process.env.RESULTADOS_DIR;
  if (carpeta) {
    process.on('exit', () => {
      mkdirSync(carpeta, { recursive: true });
      writeFileSync(join(carpeta, `${nombreArchivo}.json`), JSON.stringify(resultados, null, 2));
    });
  }
}
