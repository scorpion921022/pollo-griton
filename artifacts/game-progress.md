# Chicken Scream — progreso y diseño

## Design brief
- **Promesa:** tu voz es el mando: susurra para caminar, grita para saltar.
- **Sensación:** caótica, ruidosa, divertida en grupo; un fallo da risa, no frustra.
- **Verbo principal:** gritar (volumen → salto). **Secundarios:** hablar/cacarear (caminar), recoger huevos.
- **Bucle de 5–30 s:** acercarte al borde con voz baja → medir el grito → aterrizar.
- **Cambio en 1–5 min:** huecos más anchos, alturas, pinchos y plataformas móviles; en infinito, la dificultad sube con la distancia.
- **Perder/aprender/reiniciar:** caer o tocar pinchos → reapareces en el último checkpoint en 0,8 s (niveles) o fin de la partida (infinito).
- **Recompensa/riesgo:** 3 huevos dorados por nivel en sitios arriesgados; récord de distancia en infinito.
- **Jugador experto:** dosifica el volumen (saltos cortos vs largos), no grita todo el rato.
- **Siguiente decisión:** la cámara va adelantada; el medidor de voz muestra los umbrales de caminar y saltar.
- **No objetivos:** cuentas de usuario, anti-trampas, física con motor externo.

## Contrato del bucle
El jugador **grita** para **llegar a la bandera / recorrer más metros** mientras **los huecos, pinchos y plataformas móviles** suponen un riesgo; si lo logra, **desbloquea el siguiente nivel / sube en la tabla de récords**; si falla, **reaparece en el checkpoint / la partida termina con su distancia**.

## Plan de niveles
- Vista lateral 2.5D; la cámara va adelantada en +X.
- Nivel 1: suelo continuo con dos escalones (aprender a caminar y saltar) → huecos pequeños.
- 2–3: huecos crecientes y alturas. 4: pinchos. 5: plataformas móviles. 6: escaleras de alturas. 7: mezcla. 8: el gallinero final.
- Checkpoints cada ~35 u. Pinchos rojos con brillo como aviso.
- Infinito: trozos generados con RNG con semilla (compartida en multijugador), y la dificultad crece con la distancia.

## Arquitectura
- `server/index.js`: HTTP (PORT) + HTTPS autofirmado (LAN, para el micrófono), estáticos de `dist/`, `/api/records`, WebSocket `/ws` para las salas.
- Cliente: Vite + TS + Three.js. La física 2D AABB es propia y va a paso fijo de 1/60 s.

## Estado
- [x] Scaffold (threejs-gameplay-systems)
- [x] Jugable en niveles (8, verificados con bot)
- [x] Infinito + récords (verificado a 850 m, 5 semillas)
- [x] Multijugador (carrera e infinito, probado con 2 navegadores)
- [x] QA en navegador (escritorio + móvil, 0 errores de consola)
