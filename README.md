# GoldSrc MDL Viewer

**English** · [Español](README.es.md)

View **Counter-Strike 1.6 and Half-Life `.mdl` models (GoldSrc, StudioModel v10)** in VS Code, with their textures and animations.

It is read-only: it never modifies your models. The interface is available in English and Spanish.

![A Counter-Strike player with its bones visible](docs/images/skeleton.png)

![A Counter-Strike player with its hitboxes visible](docs/images/viewer.png)

![A texture with its UV map](docs/images/uv-map.png)

## Contents

- [Installation](#installation)
- [Getting started](#getting-started)
- [Controls](#controls)
- [The side panel](#the-side-panel)
- [Examples](#examples)
- [Files that make up a model](#files-that-make-up-a-model)
- [Compatibility](#compatibility)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [License](#license)

## Installation

Requires VS Code 1.85 or later, with WebGL2 available.

In the VS Code **Extensions** view, search for **GoldSrc MDL Viewer** and select **Install**.

To install from a `.vsix` file, open the `…` menu in that same view and select **Install from VSIX**.

The interface uses Spanish when VS Code is in Spanish, and English otherwise. To change it, run **Preferences: Configure Display Language**.

If an earlier version was already installed, run **Developer: Reload Window**.

## Getting started

1. In VS Code, open the game's `models` folder, or any folder with `.mdl` files.
2. Click an `.mdl` file. The viewer opens and plays the first sequence.
3. Pick another animation from the **Sequences** list in the side panel.
4. Drag on the model to rotate it, and use the wheel to zoom.

If another program changes the file, the viewer reloads it and keeps the selected sequence, camera, body and skin.

## Controls

### Camera

| Action | Control |
| --- | --- |
| Rotate | Drag |
| Pan | `Shift` + drag, or drag with the right or middle button |
| Zoom | Wheel |
| Frame the model | `R`, double-click or the **Frame** button |
| Fixed views (front, top…) | **Camera** section of the panel |

### Playback

| Action | Control |
| --- | --- |
| Play or pause | `Space` |
| Previous / next frame | `←` / `→` (pauses the animation) |
| Go to a frame | Bottom bar |
| Go to an event | Click its mark on the bar, or its entry in the event list |
| Hear the event sounds | **Sound** checkbox |
| Previous / next sequence | `↑` / `↓` with the sequence list focused |

Shortcuts are inactive while a button, menu or text field has the focus. Click the model to make them work again.

Sounds are looked up in the mod's `sound` folder and then in the one in `valve`, so the model must be inside the game's `models` folder. If a file is missing, the event list says so.

### Top bar

| Control | What it does |
| --- | --- |
| **Textured / Shaded / Wireframe** | Render mode |
| **First person** | Places the camera at the origin, looking forward. Rotation and wheel zoom are disabled; use **Field of view** instead |
| **Auto-rotate** | Turns the camera around the model |

## The side panel

Sections that don't apply to the open model are hidden.

### Sequences

The list of animations, with their frame count and speed. You can filter it by name. **Base pose** shows the model without animation.

Below the list are the details of the selected sequence: whether it loops, its duration, how fast it moves, its activity and weight, and the events it triggers, such as footstep sounds.

- **Blend:** appears in sequences that combine several animations. CS players have two controls, *yaw* (left and right) and *pitch* (up and down).
- **Legs:** appears for characters and creatures with a player skeleton, not for weapons. It uses another sequence for the legs, as the game does.

### Body and skin

Changes the submodel of each bodygroup and the texture family.

**Body value** is the number for the selected submodels, the one assigned to `body` in a plugin. It also works the other way round: type a number to select its submodels.

### Controllers

Moves the jointed parts defined by the model, such as a turret, the head or the mouth.

### View

| Option | What it does |
| --- | --- |
| **Wireframe overlay** | Draws the mesh over the model |
| **Smooth textures** | Turns on filtering; without it you see the original pixels |
| **Hide back faces** | Same as the game. Turn it off if a surface is missing |
| **Mirror** | Flips the image horizontally |
| **Bones** | Shows the skeleton |
| **Hitboxes** | Shows the hitboxes, with one color per body area |
| **Attachments** | Shows the attachment points, such as the muzzle |
| **Normals** | Draws each vertex normal, to check shading |
| **Ground** | Shows a 16-unit grid |
| **Axes** | Shows the axes at the origin: X red, Y green, Z blue |
| **Eye position** | Marks the eye position defined by the model |
| **Player box** | Draws a 32 × 32 × 72 unit box, to compare sizes |
| **Bounding box / Clipping box** | Shows the boxes stored in the file. Disabled if the model doesn't define them |

### Camera

- **Fixed views:** front, back, left, right, top and bottom.
- **Field of view:** in horizontal degrees for a 4:3 screen, as in the game. First person keeps its own value, 90 by default.
- **Projection:** orthographic removes perspective, which helps to compare proportions.

### Lighting and background

Changes the direction, intensity and color of the light, and the background color. Raising **Ambient** helps with dark models such as `p_aug.mdl`. These settings are saved and apply to every model; **Reset** restores the defaults.

### Screen guides

Shows a crosshair, center lines and the frame of a 4:3, 5:4, 16:9 or 16:10 screen. **Show off-screen area** keeps what falls outside the frame visible, but dimmed.

### Textures

Thumbnails with size and properties (chrome, masked, additive, fullbright, flat). Click one to open the texture with its **UV map**: the lines show which part of the image each triangle uses.

| Control | What it does |
| --- | --- |
| Wheel and drag | Zoom and pan |
| **Fit** or `R` | Frames the texture |
| **Export texture** | Saves an 8-bit BMP with the original palette, or a PNG |
| **Export UV map** | Saves only the lines as a transparent PNG, to use as a layer in an image editor |
| **Back to model** or `Esc` | Closes the view |

### Bones, Hitboxes and Attachments

Selecting an item highlights it on the model and shows its data. Hitboxes and attachments also show their line for the `.qc` file, with a button to copy it.

To remove the highlight, click the item again or press `Esc`.

### Information

General data about the file, including its boxes, eye position and flags by name.

## Examples

**See a weapon as in the game**

1. Open a `v_` model, such as `v_ak47.mdl`.
2. Turn on **First person** and **Mirror**.
3. Under **Screen guides**, choose your monitor's aspect ratio and turn on **Crosshair**.

**Check the sounds of a reload**

1. In `v_ak47.mdl`, select the `reload` sequence.
2. Turn on **Sound** in the bottom bar.
3. Click the marks on the bar to go to each sound.

**Prepare a skin**

1. Under **Textures**, click the one you want to edit.
2. Export the texture and the UV map.
3. Open both images as layers in your editor. The extension does not import the texture back into the model.

**See a player running while aiming**

1. Open `player/urban/urban.mdl`.
2. Select the `ref_aim_carbine` sequence.
3. Under **Legs**, choose `run`.
4. Move **Blend yaw** and **Blend pitch** to change where the player aims.

**See the bomb backpack or the defuse kit**

Under **Body and skin**, change `backpack`. It shows the bomb in `leet.mdl` and the kit in `urban.mdl`.

## Files that make up a model

Some models are split into several files, which must be in the same folder:

| File | Contents |
| --- | --- |
| `orange.mdl` | Mesh, bones and animations |
| `orangeT.mdl` | Textures |
| `hostage01.mdl`, `hostage02.mdl`… | More animations |

The viewer finds them by itself, ignoring upper and lower case. If you open one of the auxiliary files, it shows the main model and says so in the panel.

When you copy a model to another folder, copy these files too.

## Compatibility

| Format | Opens |
| --- | --- |
| StudioModel v10 (CS 1.6, Half-Life and their mods) | Yes |
| Other StudioModel versions, such as `valve/models/doctor.mdl` (v9) | No |
| Quake models | No |
| Source models (CS:S, HL2, CS:GO) | No |

Tested with the 489 `.mdl` files in `cstrike/models` and `valve/models`: all of them open except `doctor.mdl`. Not tested in editors derived from VS Code.

Differences from the game:

- Lighting is adjusted by hand. It doesn't reproduce map lighting or the game's brightness settings.
- Only event sounds are played; muzzle flashes and other effects are listed but not shown.
- The model is animated in place, without moving forward.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Gray model without textures, and "The model uses external textures…" | Copy its `T.mdl` file to the same folder |
| "The file for sequence group … is missing or invalid" | Copy the `01.mdl`, `02.mdl`… files to the same folder |
| "No animation data: showing the base pose." | Usually has the same cause as the previous message |
| "Unsupported StudioModel version" or "Not a GoldSrc StudioModel" | The file is from another engine or version; see [Compatibility](#compatibility) |
| "Corrupt file…" or "The model could not be read…" | Copy the file again from its source |
| "WebGL2 could not be started…" | Turn on hardware acceleration in VS Code and check your video drivers |
| Surfaces are missing when you look from behind | Turn off **Hide back faces** |
| A `v_` weapon looks cut off | It is made to be seen from the player's eyes; use **First person** |
| An event says "sound not available" | Open the model from the game's `models` folder and check that the `.wav` exists in `sound` |
| The `.mdl` opens in another editor | Right-click the tab, select **Reopen Editor With…** and choose **GoldSrc MDL Preview** |

## Development

Requires Node.js 22.7 or later.

```bash
git clone https://github.com/manuel-edlp/goldsrc-mdl-viewer.git
cd goldsrc-mdl-viewer
npm install
npm run compile
```

With the folder open in VS Code, `F5` compiles and opens a test window with the extension.

| Command | What it does |
| --- | --- |
| `npm run compile` | Compiles to `out/` |
| `npm test` | Compiles and runs the tests; no game files needed |
| `npm run package` | Compiles and builds the `.vsix` (downloads `vsce` if needed) |

### Comparing with Crowbar

These scripts check the viewer against Crowbar's output: the first compares bones, animations and meshes with the SMD files; the second compares boxes, hitboxes, attachments, activities, events and textures with the QC and BMP files. Compile first.

```bash
node test/verify-crowbar.mjs <models folder> <decompiled folder>
node test/verify-qc.mjs <models folder> <decompiled folder>
```

They end with `0 diferencias` (0 differences) if everything matches. Files whose name is shared by several models are counted as `ambiguous` and skipped, because Crowbar overwrites them when exporting to a single folder.

### Translations

Text in the code is in English, inside `t('…')`, or `{{t:…}}` in the HTML. Each one has its translation in `l10n/bundle.l10n.es.json`; `npm test` fails if one is missing. The extension's description and editor name are in `package.nls.json` and `package.nls.es.json`.

To add a language, create both files with its code, for example `bundle.l10n.pt-br.json` and `package.nls.pt-br.json`.

### How it works

1. `extension.ts` registers the viewer for `.mdl` files and watches for changes on disk.
2. `files.ts` reads the model and its auxiliary files, and sends them unprocessed to the webview.
3. `mdl.ts` parses the format.
4. `anim.ts` decodes each sequence the first time it is used and computes the bone pose.
5. `renderer.ts` draws the model; the GPU deforms the mesh to match the pose.

A frame is drawn only when something changes, so a paused model doesn't use the GPU.

### Structure

| Path | Contents |
| --- | --- |
| `src/extension.ts` | Editor registration, data transfer, reload, export and settings |
| `src/files.ts` | Lookup of auxiliary files and sounds |
| `src/webview/mdl.ts` | Format parser |
| `src/webview/anim.ts` | Decoding, blending and poses |
| `src/webview/renderer.ts` | Shaders and WebGL2 drawing |
| `src/webview/names.ts` | Flag and activity names, QC lines and body value |
| `src/webview/texture.ts` | UV map and BMP export |
| `src/webview/textureView.ts` | Texture view |
| `src/webview/sounds.ts` | Event sounds |
| `src/webview/dom.ts` | Interface controls |
| `src/webview/l10n.ts` | Interface translation |
| `src/webview/main.ts` | Interface and playback |
| `l10n/`, `package.nls*.json` | Spanish and English text |
| `media/` | Viewer HTML and CSS |
| `test/` | Tests and comparison with Crowbar |
| `CHANGELOG.md` | Changes in each version |

`mdl.ts` and `anim.ts` don't depend on VS Code or the browser, so you can use and test them directly in Node.

## License

[MIT](LICENSE) © Manuel Morullo

Independent project, not affiliated with Valve. Half-Life and Counter-Strike are trademarks of Valve Corporation. The extension does not include game files.
