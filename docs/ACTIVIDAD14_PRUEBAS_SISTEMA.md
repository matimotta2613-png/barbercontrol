# Actividad 14.1 — Plan de pruebas del sistema (BarberControl v1.4)

Pruebas de sistema que verifican los requisitos de la ERS (Semana 1: RF-01 a RF-04 y RNF-01) y RF-05 (Actividad 7.1) sobre el sistema completo: HTTP → Express → servicios → Prisma → PostgreSQL. La matriz de trazabilidad, los resultados y el reporte de defectos están en el PDF de la actividad.

## Suites

| Archivo / script | Casos | Tipo | Necesita BD |
|---|---|---|:-:|
| `src/tests/sistema-bd.test.ts` | PS-F01 a PS-F17 | Funcionales de punta a punta (RF-01 a RF-05, CU-01) | Sí |
| `src/scripts/prueba-rendimiento.ts` | PS-NF01 | No funcional: rendimiento RNF-01 (30 usuarios simultáneos, máximo 1.5 s) | Sí + servidor encendido |
| `src/tests/sistema-http.test.ts` | PS-V01 a PS-V06, PS-NF02 a PS-NF04 | Validación de entradas y seguridad básica de la API | No |

Los casos que documentan un defecto abierto (PS-F04 → D-14-01, PS-F07 → D-14-02, PS-F17 → D-14-03) se ejecutan y fallan, pero `node:test` los reporta como **TODO** para que no bloqueen el pipeline mientras el defecto está planeado.

## Cómo ejecutarlas

```bash
npm install
npx prisma generate
# Base de datos limpia (solo si hace falta recrearla):
#   psql -U postgres -c "DROP DATABASE IF EXISTS barbercontrol" -c "CREATE DATABASE barbercontrol"
#   psql -U postgres -d barbercontrol -f barbercontrol.sql

npm run test:sistema         # PS-V y PS-NF02..04 (sin BD)
npm run test:sistema:bd      # PS-F01..PS-F17 (usa DATABASE_URL del .env)

# Rendimiento: terminal 1
npm run dev
# terminal 2
npm run prueba:rendimiento   # PS-NF01, imprime la tabla de tiempos y PASA/FALLA
```

Las pruebas agendan en fechas futuras (un lunes a más de 60 días y un martes a más de 90 días) y marcan sus citas con `PS-14.1` o `PS-NF01` en observaciones; se borran al empezar y al terminar, así que la base queda como estaba. Con `CONSERVAR_DATOS=1` se conservan para revisarlas.

Si se define `RESULTADOS_DIR`, `sistema-bd.test.ts` y `prueba-rendimiento.ts` guardan sus resultados en JSON en esa carpeta.

## Defectos registrados

| ID | Severidad | Estado | Resumen |
|---|---|---|---|
| D-14-01 | Crítica | Abierto (HU-05, Sprint 3) | Las operaciones restringidas aceptan cualquier `idUsuario` sin credenciales: se puede actuar como administrador |
| D-14-02 | Media | Abierto (HU-12) | No existe el alta de servicios para el administrador (RF-02) |
| D-14-03 | Media | Abierto | Las horas locales se envían con sufijo `Z` (UTC); un navegador en Chihuahua muestra 6 h menos |
| D-14-04 | Baja | Corregido | PS-V06 usaba `POST` en una ruta `PATCH` y siempre recibía 404 |
