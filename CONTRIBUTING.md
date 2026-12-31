# Contributing

Notes for working on the code. To use the extension, see the [README](README.md).

## Setup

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

Run `npm test` before sending a pull request.

## How it works

1. `extension.ts` registers the viewer for `.mdl` files and watches for changes on disk.
2. `files.ts` reads the model and its auxiliary files, and sends them unprocessed to the webview.
3. `mdl.ts` parses the format.
4. `anim.ts` decodes each sequence the first time it is used and computes the bone pose.
5. `renderer.ts` draws the model; the GPU deforms the mesh to match the pose.

A frame is drawn only when something changes, so a paused model doesn't use the GPU.

## Structure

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

## Translations

Text in the code is in English, inside `t('…')`, or `{{t:…}}` in the HTML. Each one has its translation in `l10n/bundle.l10n.es.json`; `npm test` fails if one is missing. The extension's description and editor name are in `package.nls.json` and `package.nls.es.json`.

To add a language, create both files with its code, for example `bundle.l10n.pt-br.json` and `package.nls.pt-br.json`.

## Comparing with Crowbar

These scripts check the viewer against Crowbar's output: the first compares bones, animations and meshes with the SMD files; the second compares boxes, hitboxes, attachments, activities, events and textures with the QC and BMP files. Compile first.

```bash
node test/verify-crowbar.mjs <models folder> <decompiled folder>
node test/verify-qc.mjs <models folder> <decompiled folder>
```

They end with `0 diferencias` (0 differences) if everything matches. Files whose name is shared by several models are counted as `ambiguous` and skipped, because Crowbar overwrites them when exporting to a single folder.

## Publishing a version

Pushing a `v*` tag runs [publish.yml](.github/workflows/publish.yml), which tests, packages and publishes to the Visual Studio Marketplace and Open VSX. Both use Trusted Publishing, so no access token is stored.

1. Bump the version: `npm version 0.4.2 --no-git-tag-version`.
2. Describe the change in [CHANGELOG.md](CHANGELOG.md).
3. Commit and push to `main`.
4. Tag that commit and push the tag:

```bash
git tag v0.4.2
git push origin v0.4.2
```

The tag must match the version in `package.json`. Follow the run in the **Actions** tab on GitHub.

Do not rename `publish.yml`: both stores trust that file by name. The Open VSX step also needs the repository variable `OVSX_TRUSTED` set to `true`.
