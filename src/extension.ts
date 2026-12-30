import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { collectFiles, soundCandidates, type ModelFiles } from './files';

const SETTINGS_KEY = 'viewSettings';

interface ExportFile {
  label: string;
  extension: string;
  data: ArrayBuffer;
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(MdlEditorProvider.viewType, new MdlEditorProvider(context.extensionUri, context.globalState), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true
    })
  );
}

class MdlEditorProvider implements vscode.CustomReadonlyEditorProvider {
  static readonly viewType = 'goldsrcMdlViewer.preview';

  /** Visores abiertos, para que compartan los cambios de luz y fondo. */
  private readonly open = new Set<vscode.Webview>();

  constructor(private readonly extensionUri: vscode.Uri, private readonly state: vscode.Memento) {}

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => {} };
  }

  async resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): Promise<void> {
    const { webview } = panel;
    const roots = ['media', 'out'].map(dir => vscode.Uri.joinPath(this.extensionUri, dir));
    webview.options = { enableScripts: true, localResourceRoots: roots };

    const disposables: vscode.Disposable[] = [];
    let watched = new Set<string>();
    let version = 0;
    const send = async () => {
      const current = ++version;
      let message: unknown;
      try {
        const files = await readModel(document.uri);
        watched = files.related;
        message = { type: 'model', ...files.payload, settings: this.state.get(SETTINGS_KEY) };
      } catch (err) {
        message = {
          type: 'error',
          message: vscode.l10n.t('The file could not be read: {0}', err instanceof Error ? err.message : String(err)),
          settings: this.state.get(SETTINGS_KEY)
        };
      }
      // Si mientras tanto empezó otra lectura, esta ya quedó vieja.
      if (current === version) await webview.postMessage(message);
    };

    // La webview avisa cuando está lista; también al recrearse.
    disposables.push(webview.onDidReceiveMessage(async msg => {
      switch (msg?.type) {
        case 'ready': return send();
        case 'settings': return this.saveSettings(webview, msg.value);
        case 'copy':
          await vscode.env.clipboard.writeText(String(msg.text));
          return webview.postMessage({ type: 'copied' });
        case 'save': return exportFile(document.uri, String(msg.name), msg.files);
        case 'sound': {
          const name = String(msg.name);
          return webview.postMessage({ type: 'sound', name, data: await readSound(document.uri, name) });
        }
      }
    }));

    // Recarga cuando cambia el modelo o alguno de sus archivos compañeros.
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.joinPath(document.uri, '..'), '*.[mM][dD][lL]')
    );
    let timer: NodeJS.Timeout | undefined;
    const onChange = (uri: vscode.Uri) => {
      if (!watched.has(baseName(uri).toLowerCase())) return;
      clearTimeout(timer);
      timer = setTimeout(() => void send(), 300);
    };
    disposables.push(watcher, watcher.onDidChange(onChange), watcher.onDidCreate(onChange));
    this.open.add(webview);
    panel.onDidDispose(() => {
      this.open.delete(webview);
      version++;
      clearTimeout(timer);
      disposables.forEach(d => d.dispose());
    });

    webview.html = await this.getHtml(webview);
  }

  private async saveSettings(from: vscode.Webview, change: object): Promise<void> {
    const value = { ...this.state.get<object>(SETTINGS_KEY), ...change };
    for (const webview of this.open) {
      if (webview !== from) void webview.postMessage({ type: 'settings', value });
    }
    await this.state.update(SETTINGS_KEY, value);
  }

  private async getHtml(webview: vscode.Webview): Promise<string> {
    const asset = (...path: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...path)).toString();
    const values: Record<string, string> = {
      // Sin traducción para el idioma de VS Code, la interfaz queda en inglés.
      lang: vscode.l10n.bundle ? vscode.env.language : 'en',
      l10n: escapeHtml(JSON.stringify(vscode.l10n.bundle ?? {})),
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('hex'),
      styleUri: asset('media', 'viewer.css'),
      scriptUri: asset('out', 'webview', 'main.js')
    };
    const template = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.extensionUri, 'media', 'viewer.html'));
    return new TextDecoder().decode(template).replace(/\{\{(t:)?(.+?)\}\}/g, (_, text: string | undefined, key: string) =>
      text ? escapeHtml(vscode.l10n.t(key)) : values[key] ?? '');
  }
}

async function readModel(uri: vscode.Uri): Promise<ModelFiles> {
  const dir = vscode.Uri.joinPath(uri, '..');
  let names: string[] = [];
  try {
    names = (await vscode.workspace.fs.readDirectory(dir)).map(([name]) => name);
  } catch {
    // Sin acceso a la carpeta igual se puede mostrar el archivo abierto.
  }
  return collectFiles(baseName(uri), names, name => vscode.workspace.fs.readFile(vscode.Uri.joinPath(dir, name)));
}

async function readSound(model: vscode.Uri, name: string): Promise<ArrayBuffer | null> {
  for (const path of soundCandidates(model.path, name)) {
    try {
      const bytes = await vscode.workspace.fs.readFile(model.with({ path }));
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    } catch {
      // No está en esta carpeta: se prueba la siguiente.
    }
  }
  return null;
}

/** Guarda una imagen donde elija el usuario; la extensión elegida define el formato. */
async function exportFile(model: vscode.Uri, name: string, files: ExportFile[]): Promise<void> {
  const target = await vscode.window.showSaveDialog({
    title: vscode.l10n.t('Export image'),
    defaultUri: vscode.Uri.joinPath(model, '..', `${name}.${files[0].extension}`),
    filters: Object.fromEntries(files.map(f => [f.label, [f.extension]]))
  });
  if (!target) return;
  const file = files.find(f => target.path.toLowerCase().endsWith('.' + f.extension)) ?? files[0];
  try {
    await vscode.workspace.fs.writeFile(target, new Uint8Array(file.data));
    void vscode.window.showInformationMessage(vscode.l10n.t('Saved {0}.', baseName(target)));
  } catch (err) {
    void vscode.window.showErrorMessage(vscode.l10n.t('The image could not be saved: {0}', err instanceof Error ? err.message : String(err)));
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
}

function baseName(uri: vscode.Uri): string {
  return uri.path.slice(uri.path.lastIndexOf('/') + 1);
}
