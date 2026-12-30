# GoldSrc MDL Viewer

[English](README.md) · **Español**

Extensión de VS Code para ver modelos `.mdl` de **Counter-Strike 1.6 y Half-Life (GoldSrc, StudioModel v10)** con sus texturas y animaciones, sin salir del editor.

Es de solo lectura: nunca modifica los modelos.

![Un jugador de Counter-Strike con sus huesos a la vista](docs/images/es/visor-1.png)

![Un jugador de Counter-Strike con sus hitboxes a la vista](docs/images/es/visor-2.png)

![Vista de una textura con su mapa UV](docs/images/es/mapa-uv.png)

## Contenido

- [Instalación](#instalación)
- [Primeros pasos](#primeros-pasos)
- [Controles](#controles)
- [El panel lateral](#el-panel-lateral)
- [Ejemplos de uso](#ejemplos-de-uso)
- [Archivos que forman un modelo](#archivos-que-forman-un-modelo)
- [Compatibilidad](#compatibilidad)
- [Solución de problemas](#solución-de-problemas)
- [Desarrollo](#desarrollo)
- [Licencia](#licencia)

## Instalación

Requiere VS Code 1.85 o posterior, con WebGL2 disponible.

En la vista **Extensiones** de VS Code, buscá **GoldSrc MDL Viewer** y elegí **Instalar**.

Para instalarla desde un archivo `.vsix`, abrí el menú `…` de esa misma vista y elegí **Instalar desde VSIX**.

La interfaz está en inglés y en español. Usa el español si VS Code está en ese idioma, y el inglés en cualquier otro caso. Para cambiarlo, usá el comando **Preferencias: Configurar idioma de pantalla**.

Si ya había una versión anterior instalada, recargá la ventana con el comando **Desarrollador: Recargar ventana**.

Para generar el `.vsix` a partir del código, mirá [Desarrollo](#desarrollo).

## Primeros pasos

1. Abrí en VS Code la carpeta `models` del juego, o cualquier carpeta con archivos `.mdl`.
2. Hacé clic en un `.mdl`. El visor se abre y reproduce la primera secuencia.
3. Elegí otra animación en la lista **Secuencias** del panel lateral.
4. Arrastrá sobre el modelo para girarlo y usá la rueda para acercarte.

Si modificás el archivo con otro programa, el visor lo recarga solo y conserva la secuencia, la cámara, el cuerpo y la skin elegidos.

## Controles

### Cámara

| Acción | Control |
| --- | --- |
| Rotar | Arrastrar |
| Desplazar | `Shift` + arrastrar, o arrastrar con el botón derecho o central |
| Zoom | Rueda |
| Encuadrar el modelo | `R`, doble clic o botón **Encuadrar** |
| Vistas fijas (frente, arriba…) | Sección **Cámara** del panel |

### Reproducción

| Acción | Control |
| --- | --- |
| Reproducir o pausar | `Espacio` |
| Frame anterior / siguiente | `←` / `→` (pausa la animación) |
| Ir a un frame | Barra inferior |
| Ir a un evento | Clic en su marca sobre la barra, o en la lista de eventos |
| Escuchar los sonidos de los eventos | Casilla **Sonido** |
| Secuencia anterior / siguiente | `↑` / `↓` con la lista de secuencias enfocada |

Los atajos no actúan mientras el foco está en un botón, un menú o un campo de texto. Un clic sobre el modelo los vuelve a activar.

Los sonidos se buscan en la carpeta `sound` del mod y después en la de `valve`. Para eso, el modelo tiene que estar dentro de la carpeta `models` del juego. Si falta el archivo, la lista de eventos lo indica.

### Barra superior

| Control | Función |
| --- | --- |
| **Texturizado / Sólido / Wireframe** | Modo de dibujo |
| **1ª persona** | Fija la cámara en el origen mirando al frente. Mientras está activa no se puede rotar ni hacer zoom; el acercamiento se ajusta con **Campo de visión** |
| **Auto-rotar** | Gira la cámara alrededor del modelo |

## El panel lateral

Las secciones que no se aplican al modelo abierto no aparecen.

### Secuencias

Lista de animaciones con su cantidad de frames y su velocidad. Se puede filtrar por nombre. **Pose base** muestra el modelo sin animar.

Debajo de la lista se ven los datos de la secuencia elegida: si está marcada como bucle, cuánto dura, a qué velocidad avanza, su activity con el peso y los eventos que dispara, como sonidos de pasos.

- **Mezcla:** aparece en las secuencias con varias animaciones combinables. En los jugadores de CS son dos controles, *yaw* (izquierda y derecha) y *pitch* (arriba y abajo).
- **Piernas:** aparece en los personajes y criaturas con esqueleto de jugador, no en las armas. Usa otra secuencia para las piernas, como hace el juego.

### Cuerpo y skin

Cambia el submodelo de cada bodygroup y la familia de texturas.

**Valor body** es el número que corresponde a los submodelos elegidos, el que se asigna a `body` en un plugin. También funciona al revés: si escribís un número, se eligen sus submodelos.

### Controllers

Mueve las partes articuladas que define el modelo, como una torreta, la cabeza o la boca.

### Vista

| Opción | Función |
| --- | --- |
| **Wireframe encima** | Dibuja la malla sobre el modelo |
| **Suavizar texturas** | Activa el filtrado; sin él se ven los píxeles originales |
| **Ocultar caras traseras** | Igual que en el juego. Desactivala si falta alguna superficie |
| **Espejar** | Invierte la imagen horizontalmente |
| **Huesos** | Muestra el esqueleto |
| **Hitboxes** | Muestra las cajas de impacto, con un color por zona del cuerpo |
| **Attachments** | Muestra los puntos de anclaje, como la boca del cañón |
| **Normales** | Dibuja la normal de cada vértice, para revisar el sombreado |
| **Piso** | Muestra una grilla de 16 unidades |
| **Ejes** | Muestra los ejes del origen: X rojo, Y verde, Z azul |
| **Posición de ojos** | Marca la altura de los ojos que define el modelo |
| **Caja del jugador** | Dibuja una caja de 32 × 32 × 72 unidades, para comparar tamaños |
| **Bounding box / Clipping box** | Muestra las cajas guardadas en el archivo. Se deshabilitan si el modelo no las define |

### Cámara

- **Vistas fijas:** frente, atrás, izquierda, derecha, arriba y abajo.
- **Campo de visión:** en grados horizontales para una pantalla 4:3, como en el juego. La 1ª persona guarda su propio valor, que empieza en 90.
- **Proyección:** la ortográfica quita la perspectiva y sirve para comparar proporciones.

### Iluminación y fondo

Cambia la dirección, la intensidad y el color de la luz, y el color de fondo. Subir **Ambiente** ayuda con modelos oscuros como `p_aug.mdl`. Estos ajustes se guardan y se aplican a todos los modelos; **Restablecer** vuelve a los originales.

### Guías de pantalla

Muestra una mira, líneas al centro y el recorte de una pantalla 4:3, 5:4, 16:9 o 16:10. **Ver fuera de pantalla** deja visible, atenuado, lo que queda afuera del recorte.

### Texturas

Miniaturas con tamaño y propiedades (chrome, máscara, aditiva, fullbright, flat). Un clic abre la textura con su **mapa UV**: las líneas muestran qué parte de la imagen usa cada triángulo.

| Control | Función |
| --- | --- |
| Rueda y arrastrar | Zoom y desplazamiento |
| **Ajustar** o `R` | Encuadra la textura |
| **Exportar textura** | Guarda un BMP de 8 bits, con la paleta original, o un PNG |
| **Exportar mapa UV** | Guarda solo las líneas en un PNG transparente, para usar como capa en un editor de imágenes |
| **Volver al modelo** o `Esc` | Cierra la vista |

### Huesos, Hitboxes y Attachments

Al elegir un elemento, se resalta en el modelo y se muestran sus datos. En hitboxes y attachments aparece además su línea para el archivo `.qc`, con un botón para copiarla.

Para quitar el resaltado, volvé a hacer clic en el elemento o presioná `Esc`.

### Información

Datos generales del archivo, incluidas sus cajas, la posición de los ojos y los flags por nombre.

## Ejemplos de uso

**Ver un arma como en el juego**

1. Abrí un modelo `v_`, por ejemplo `v_ak47.mdl`.
2. Activá **1ª persona** y **Espejar**.
3. En **Guías de pantalla**, elegí la relación de aspecto de tu monitor y activá **Mira**.

**Revisar los sonidos de una recarga**

1. En `v_ak47.mdl`, elegí la secuencia de recarga.
2. Activá **Sonido** en la barra inferior.
3. Hacé clic en las marcas de la barra para ir a cada sonido.

**Preparar una skin**

1. En **Texturas**, hacé clic en la que quieras editar.
2. Exportá la textura y el mapa UV.
3. Abrí las dos imágenes como capas en tu editor. La extensión no vuelve a importar la textura al modelo.

**Ver a un jugador corriendo mientras apunta**

1. Abrí `player/urban/urban.mdl`.
2. Elegí la secuencia `ref_aim_carbine`.
3. En **Piernas**, elegí `run`.
4. Mové **Mezcla yaw** y **Mezcla pitch** para cambiar hacia dónde apunta.

**Ver la mochila de la bomba o el kit de desactivación**

En **Cuerpo y skin**, cambiá `backpack`. En `leet.mdl` muestra la bomba y en `urban.mdl`, el kit.

## Archivos que forman un modelo

Algunos modelos están repartidos en varios archivos, que deben estar en la misma carpeta:

| Archivo | Contenido |
| --- | --- |
| `orange.mdl` | Malla, huesos y animaciones |
| `orangeT.mdl` | Texturas |
| `hostage01.mdl`, `hostage02.mdl`… | Más animaciones |

El visor los busca solo, sin distinguir mayúsculas de minúsculas. Si abrís uno de los auxiliares, muestra el modelo principal y lo avisa en el panel.

Al copiar un modelo a otra carpeta, copiá también estos archivos.

## Compatibilidad

| Formato | Se abre |
| --- | --- |
| StudioModel v10 (CS 1.6, Half-Life y sus mods) | Sí |
| StudioModel de otras versiones, como `valve/models/doctor.mdl` (v9) | No |
| Modelos de Quake | No |
| Modelos de Source (CS:S, HL2, CS:GO) | No |

Se probó con los 489 `.mdl` de `cstrike/models` y `valve/models`: todos se abren salvo `doctor.mdl`. No se probó en Antigravity IDE ni en otros editores derivados de VS Code.

Diferencias con el juego:

- La iluminación se ajusta a mano. No reproduce la del mapa ni los ajustes de brillo del juego.
- De los eventos solo se reproducen los sonidos; los fogonazos y demás efectos se listan, pero no se ven.
- El modelo se anima en el lugar, sin avanzar.

## Solución de problemas

| Lo que ves | Qué hacer |
| --- | --- |
| Modelo gris, sin texturas, y el aviso "El modelo usa texturas externas…" | Copiá su archivo `T.mdl` a la misma carpeta |
| "Falta o es inválido el archivo del grupo de secuencias…" | Copiá los archivos `01.mdl`, `02.mdl`… a la misma carpeta |
| "Sin datos de animación: se muestra la pose base." | Suele tener la misma causa que el aviso anterior |
| "Versión de StudioModel no soportada" o "No es un StudioModel de GoldSrc" | El archivo es de otro motor o versión; mirá [Compatibilidad](#compatibilidad) |
| "Archivo dañado…" o "No se pudo interpretar el modelo…" | Volvé a copiar el archivo desde su origen |
| "No se pudo iniciar WebGL2…" | Activá la aceleración por hardware de VS Code y revisá los drivers de video |
| Faltan superficies al mirar el modelo desde atrás | Desactivá **Ocultar caras traseras** |
| Un arma `v_` se ve cortada | Está hecha para verse desde los ojos del jugador; usá **1ª persona** |
| Un evento dice "sonido no disponible" | Abrí el modelo desde la carpeta `models` del juego y comprobá que el `.wav` exista en `sound` |
| El `.mdl` se abre con otro editor | Clic derecho en la pestaña, **Volver a abrir el editor con…**, y elegí **GoldSrc MDL Preview** |

## Desarrollo

Se necesita Node.js 22.7 o posterior.

```bash
git clone https://github.com/manuel-edlp/goldsrc-mdl-viewer.git
cd goldsrc-mdl-viewer
npm install
npm run compile
```

Con la carpeta abierta en VS Code, `F5` compila y abre una ventana de prueba con la extensión.

| Comando | Función |
| --- | --- |
| `npm run compile` | Compila a `out/` |
| `npm test` | Compila y ejecuta los tests; no necesita archivos del juego |
| `npm run package` | Compila y genera el `.vsix` (descarga `vsce` si hace falta) |

### Comparar con Crowbar

Estos scripts contrastan el visor con lo que exporta Crowbar: el primero, huesos, animaciones y mallas con los SMD; el segundo, cajas, hitboxes, attachments, activities, eventos y texturas con los QC y BMP. Requieren haber compilado antes.

```bash
node test/verify-crowbar.mjs <carpeta models> <carpeta decompiled>
node test/verify-qc.mjs <carpeta models> <carpeta decompiled>
```

Terminan con `0 diferencias` si todo coincide. Los archivos cuyo nombre comparten varios modelos se cuentan como `ambiguous` y no se comparan, porque Crowbar los sobrescribe al exportar a una misma carpeta.

### Cómo funciona

1. `extension.ts` registra el visor para los `.mdl` y vigila los cambios en disco.
2. `files.ts` lee el modelo y sus archivos auxiliares, y los envía sin procesar a la webview.
3. `mdl.ts` interpreta el formato.
4. `anim.ts` decodifica cada secuencia la primera vez que se usa y calcula la pose de los huesos.
5. `renderer.ts` dibuja el modelo; la GPU deforma la malla según esa pose.

Solo se dibuja cuando algo cambia, así que un modelo en pausa no consume GPU.

### Traducciones

Los textos del código están en inglés, dentro de `t('…')` o de `{{t:…}}` en el HTML. Cada uno tiene su traducción en `l10n/bundle.l10n.es.json`; si falta alguna, `npm test` falla. El nombre y la descripción de la extensión están en `package.nls.json` y `package.nls.es.json`.

Para sumar un idioma, creá los dos archivos con su código, por ejemplo `bundle.l10n.pt-br.json` y `package.nls.pt-br.json`.

### Estructura

| Ruta | Contenido |
| --- | --- |
| `src/extension.ts` | Registro del editor, envío de datos, recarga, exportación y preferencias |
| `src/files.ts` | Búsqueda de archivos auxiliares y sonidos |
| `src/webview/mdl.ts` | Parser del formato |
| `src/webview/anim.ts` | Decodificación, mezcla y poses |
| `src/webview/renderer.ts` | Shaders y dibujo con WebGL2 |
| `src/webview/names.ts` | Nombres de flags y activities, líneas QC y valor body |
| `src/webview/texture.ts` | Mapa UV y exportación a BMP |
| `src/webview/textureView.ts` | Vista de textura |
| `src/webview/sounds.ts` | Sonidos de los eventos |
| `src/webview/dom.ts` | Controles de la interfaz |
| `src/webview/main.ts` | Interfaz y reproducción |
| `src/webview/l10n.ts` | Traducción de la interfaz |
| `l10n/`, `package.nls*.json` | Textos en español e inglés |
| `media/` | HTML y CSS del visor |
| `test/` | Tests y comparación con Crowbar |
| `CHANGELOG.md` | Cambios de cada versión |

`mdl.ts` y `anim.ts` no dependen de VS Code ni del navegador, por lo que se pueden usar y probar directamente con Node.

## Licencia

[MIT](LICENSE) © Manuel Morullo

Proyecto independiente, sin relación con Valve. Half-Life y Counter-Strike son marcas de Valve Corporation. La extensión no incluye archivos del juego.
