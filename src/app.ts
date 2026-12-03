/**
 * BarberControl v1.4 | Aplicación Express (sin arrancar el servidor)
 * src/app.ts
 */
import express from 'express';
import { manejarErrores } from './middlewares/manejar-errores';
import { rutas } from './routes';

export const app = express();

// Endurecimiento básico de la API: no revelar Express y limitar el tamaño del JSON.
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use('/api', rutas);

// Respuesta uniforme para rutas que no existen.
app.use((_req, res) => {
  res.status(404).json({
    error: {
      codigo: 'RUTA_NO_ENCONTRADA',
      mensaje: 'La ruta solicitada no existe',
      detalles: [],
    },
  });
});

app.use(manejarErrores); // siempre al final
