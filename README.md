# Surco

**[Probarlo en surco.luisaldrichguz.net](https://surco.luisaldrichguz.net/)** · [Ficha del proyecto](https://luisaldrichguz.net/projects/surco)

Graba tus vinilos desde el navegador. Busca el álbum, baja la aguja y descarga las rolas
en FLAC con portada y etiquetas. Sin servidor: el audio nunca sale de tu computadora.

![Grabando un lado](docs/grabando.gif)

| Buscar el disco | Ajustar los cortes |
|---|---|
| ![Buscar el disco](docs/buscar.gif) | ![Ajustar los cortes con zoom](docs/cortando.gif) |

Las animaciones usan audio simulado.

![Reproducir el disco](docs/reproducir.gif)

## Qué hace

- Búsqueda por nombre o código de barras ([MusicBrainz](https://musicbrainz.org) + [Cover Art Archive](https://coverartarchive.org))
- Captura sin filtros de llamada (sin cancelación de eco, supresión de ruido ni ganancia automática)
- Apple Lossless (.m4a), FLAC y WAV en 24 bits, o MP3 a 320 kbps, con portada y etiquetas
- Marcas las rolas en la lista: una se graba sola; varias se graban de corrido, un lado a la vez, y se separan solas
- La grabación de corrido se conserva: al recortar una rola ves la grabación completa y puedes recuperar lo que le falte
- Si una rola se quedó con el final de otra, las unes desde el recorte y mueves la barra, sin volver a grabar
- Si la lista de internet trae una rola menos, la agregas desde el recorte y la sacas de la grabación que ya tienes
- Reproductor y recorte no destructivo en la barra inferior, con zoom hasta 2 segundos
- Escucha en vivo, con onda en pantalla y selector de salida (Chrome)
- Limpieza no destructiva: anti-retumbe, clics, zumbido de 60 Hz y estática (con huella del surco vacío, 6 a 12 dB y solo en agudos). La toma original queda intacta
- **Reproducir disco:** escuchas tus rolas grabadas en orden. Solo suena lo que grabaste en Surco: no importa archivos de audio
- Portadas en 3D y vinilo girando a 33⅓
- La colección se guarda en el navegador (IndexedDB)

## Usarlo

```bash
npm install
npm run dev
```

Funciona con cualquier entrada de audio: tornamesa USB, interfaz o line-in.

### Tornamesa USB (por ejemplo, Audio-Technica AT-LP120X USB)

1. Pon el switch trasero **PHONO/LINE** en **LINE**.
2. Conecta el USB y dale **Conectar tornamesa** (suele aparecer como `USB Audio CODEC`).
3. En tu sistema, deja como **salida** tus bocinas o audífonos, no la tornamesa.
4. Revisa que la velocidad (33/45) sea la del disco.

La resolución real la pone el hardware: el USB de esta tornamesa entrega 16 bits y hasta 48 kHz.
Surco guarda en 24 bits, así que con una interfaz de 24 bits aprovechas todo.

## Publicarlo

`npm run build` genera un sitio estático en `dist/`. Sirve en cualquier hosting estático;
el micrófono requiere HTTPS (o `localhost`).

La versión pública corre en un VPS con Caddy: `./scripts/deploy.sh` prueba, compila, sube
`dist/` y recarga el bloque de [`infra/surco.caddy`](infra/surco.caddy), que trae la CSP y
el permiso de micrófono.

## Cómo está armado

React 19, TypeScript y Vite, sin backend.

| Carpeta / archivo | Qué hay |
|---|---|
| `src/audio/` | Captura (AudioWorklet), cortes, limpieza y codificadores WAV y FLAC |
| `src/ui/` | Barra de grabación, editor, estante y portadas en 3D |
| `src/musicbrainz.ts` | Búsqueda de discos, con reintentos |
| `src/store.ts` | Colección y audio en IndexedDB |
| `src/export.ts` | FLAC, WAV, MP3 y ZIP con etiquetas |

## Desarrollo

`npm test`. La prueba de FLAC usa el decodificador oficial (`brew install flac`) para
comprobar que sale bit a bit lo que entró; sin él, se omite.

## Pendientes

Todavía sin comprobar:

- [ ] Grabar con una tornamesa real (hasta ahora las pruebas son con audio simulado)
- [ ] Un lado completo de 20 minutos o más
- [ ] Probar en Firefox y Safari

Por hacer:

- [ ] Guardar la grabación por trozos: hoy vive en memoria hasta que la detienes, y si se cierra la pestaña se pierde
- [ ] Respaldar e importar la colección: hoy solo existe en ese navegador
- [ ] Interfaz en inglés
- [ ] Correr las pruebas en GitHub Actions
- [ ] Funcionar sin conexión (PWA)

## Licencia

MIT. El codificador MP3 es [lamejs](https://github.com/gideonstele/lamejs) (LGPL).

Graba solo discos que sean tuyos y para uso personal.
