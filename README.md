# 🐔 Pollo Gritón (Chicken Scream)

Un juego de plataformas arcade en el que **tu voz es el mando**:

- **Habla o cacarea** → el pollo camina (más fuerte = más rápido).
- **¡GRITA!** → el pollo salta (cuanto más fuerte gritas, más alto salta).

Está hecho con Three.js en estilo plano 2D: pilares con césped, agua y bolas de pinchos. La **cámara frontal se usa de fondo**, así que tú sales detrás del juego, como en un filtro. Puedes desactivarla con el botón 📷 del menú; entonces se ve un fondo de montañas al atardecer. Funciona **en una red local sin internet** y también se puede desplegar en **Render**.

## Personajes

Hay 10 personajes originales, dibujados como dibujos vectoriales y animados: **Pollo, Pato, Pingüino, Rana, Cerdito, Gato, Vaca, Oveja, Zorro y Búho**. Abren la boca o el pico según tu voz, parpadean, mueven las patas, las alas y la cola. El personaje se elige en el menú y en multijugador los demás lo ven.

## Modos

| Modo | Qué es |
| --- | --- |
| 🏁 **Niveles** | 8 niveles hechos a mano que se desbloquean uno tras otro. Cada uno tiene 3 huevos dorados, checkpoints, pinchos y plataformas móviles. Se guardan tu mejor tiempo y los huevos conseguidos. |
| ♾️ **Infinito** | Un camino generado sin fin que se vuelve más difícil con la distancia. Se guarda tu récord y hay una tabla de récords en el servidor. |
| 🐔 **Multijugador** | Salas de hasta 8 jugadores con código de 4 letras, y una lista de salas abiertas en la red. Todos los pollos aparecen en pantalla con su nombre y color. **Carrera:** el primero en llegar a la bandera gana. **Infinito:** todos van por el mismo camino y gana quien llegue más lejos. |

Sin micrófono también se puede jugar: `→`/`D` para caminar y `Espacio`/`↑` para saltar (mantén pulsado para saltar más). En el móvil salen botones táctiles.

## Jugar en red local (sin internet)

Hace falta internet **solo una vez**, para instalar:

```bash
npm install
```

```bash
npm run build
```

Después ya funciona sin conexión:

```bash
npm start
```

El servidor muestra en pantalla las direcciones:

```
Local:      http://localhost:3000
Red local:  http://192.168.1.10:3000
🎤 Para usar el MICRÓFONO desde otros dispositivos abre:
https://192.168.1.10:3443
```

> **Importante (micrófono y cámara):** los navegadores solo dejan usar el micrófono y la cámara en `localhost` o con **HTTPS**. Por eso el servidor también abre `https://…:3443` con un certificado autofirmado, que se genera solo en `data/cert/`. La primera vez el navegador mostrará un aviso de seguridad: pulsa *Avanzado → Continuar*. Las salas son las mismas entres por http o por https.

Variables opcionales: `PORT` (3000), `HTTPS_PORT` (3443), `NO_HTTPS=1` para desactivar HTTPS, y `DATA_DIR`, que es donde se guardan los récords y el certificado.

## Desplegar en Render

1. En Render ve a **New → Blueprint** y elige este repositorio, que ya trae `render.yaml`.
   También puedes crear un **Web Service** a mano con:
   - Build: `npm ci --include=dev && npm run build`
   - Start: `npm start`
2. Render ya pone HTTPS, así que el micrófono funciona directamente. Los WebSockets del multijugador también funcionan en Render.

> En el plan gratuito de Render el disco se borra al reiniciar, así que la tabla de récords del servidor se reinicia. Los récords personales se guardan en el navegador de cada jugador.

## Desarrollo

```bash
npm run server
```

```bash
npm run dev
```

El primer comando arranca la API y el WebSocket en el puerto 3000. El segundo arranca Vite en `http://127.0.0.1:5188`, con proxy hacia `/api` y `/ws`.

Comprobaciones:

```bash
npm run verify:levels
```

```bash
npm run verify:endless
```

`verify:levels` usa un bot de búsqueda en haz sobre la física real para demostrar que los 8 niveles se pueden terminar. `verify:endless` hace lo mismo con el modo infinito: comprueba con varias semillas que se puede llegar a 850 m.

## Estructura

```
server/index.js        Servidor HTTP/HTTPS, récords y salas multijugador (WebSocket)
src/app/App.ts         Menús, pantallas, HUD, entrada y flujo multijugador
src/game/Game.ts       Bucle, cámara, simulación con paso fijo, jugadores remotos
src/world/levels.ts    Los 8 niveles y el generador infinito con semilla
src/world/physics.ts   Física 2D del pollo (voz → caminar/saltar)
src/world/WorldView.ts Plataformas, pinchos, huevos, banderas y cielo con rayos
src/entities/art.ts     Dibujos vectoriales de los 10 personajes (Canvas2D)
src/entities/Critter.ts Rig animado (patas, alas, boca con la voz, parpadeo)
src/audio/Voice.ts     Micrófono → volumen normalizado y calibración
src/audio/Sfx.ts       Efectos de sonido sintetizados (no hay archivos)
```
