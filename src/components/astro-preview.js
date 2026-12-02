import LightningFS from '@isomorphic-git/lightning-fs';
import { isExcludedPreviewPath, isSafePreviewSymlink } from './preview-paths.js';

try { window.opener = null; } catch {}

const root = document.querySelector('[data-preview-runner]');
const status = root?.querySelector('[data-preview-status]');
const empty = root?.querySelector('[data-preview-empty]');
const output = root?.querySelector('[data-preview-output]');
const frame = root?.querySelector('[data-preview-frame]');
const rebuildButton = root?.querySelector('[data-preview-rebuild]');
const MAX_OUTPUT_LENGTH = 16_000;
const ANSI_ESCAPE_SEQUENCE = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const OUTPUT_ENV = { NO_COLOR: '1', npm_config_color: 'false' };
const PREVIEW_ENV = { ...OUTPUT_ENV, ASTRAEUSCMS_PREVIEW_BUILD: '1' };
const REPOSITORY_FS_NAME = 'AstraeusCMS-admin-repository';
const REPOSITORY_DIR = '/repo';
const REPOSITORY_READY_FILE = '/workspace-meta/initialized.json';

const repositoryFs = new LightningFS();
const repositoryPfs = repositoryFs.promises;
let repositoryFsPromise;
let webContainerPromise;
let activeProcess;
let previewProcess;
let runGeneration = 0;
let busy = false;
let pageActive = true;
let installedDependencies = '';

function isCurrent(generation) {
  return pageActive && generation === runGeneration;
}

function setStatus(message) {
  if (status) status.textContent = message;
}

function setEmpty(message) {
  if (!empty) return;
  empty.textContent = message;
  empty.hidden = false;
}

function setBusy(value) {
  busy = value;
  if (rebuildButton) rebuildButton.disabled = value;
}

function appendOutput(chunk) {
  if (!output) return;
  output.hidden = false;
  const text = typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
  output.textContent = `${output.textContent}${text.replace(ANSI_ESCAPE_SEQUENCE, '').replace(/\r/g, '\n')}`.slice(-MAX_OUTPUT_LENGTH);
  output.scrollTop = output.scrollHeight;
}

async function waitForIsolation() {
  if (window.isSecureContext && window.crossOriginIsolated) return;
  setStatus('Waiting for preview-only cross-origin isolation…');
  setEmpty('Preparing the isolated preview tab…');
  const readiness = window.astraeuscmsPreviewCoiReady;
  if (!readiness || typeof readiness.then !== 'function') {
    throw new Error('The preview-only COOP/COEP service worker is unavailable.');
  }
  const isolated = await readiness;
  if (!isolated || !window.crossOriginIsolated) {
    throw new Error('This browser could not enable cross-origin isolation for the preview tab.');
  }
}

async function readPreviewFiles() {
  if (!repositoryFsPromise) {
    repositoryFsPromise = repositoryFs.init(REPOSITORY_FS_NAME).catch((error) => {
      repositoryFsPromise = undefined;
      throw error;
    });
  }
  await repositoryFsPromise;
  try {
    await repositoryPfs.readFile(REPOSITORY_READY_FILE, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error('The saved browser repository is not initialized. Return to the admin and wait for it to finish loading.');
    }
    throw error;
  }

  const files = Object.create(null);
  async function visit(directory) {
    for (const name of await repositoryPfs.readdir(directory)) {
      const fullPath = `${directory}/${name}`;
      const relative = fullPath.slice(REPOSITORY_DIR.length + 1);
      if (isExcludedPreviewPath(relative)) continue;
      const stat = await repositoryPfs.lstat(fullPath);
      if (stat.isDirectory()) {
        await visit(fullPath);
      } else if (stat.isSymbolicLink()) {
        const target = await repositoryPfs.readlink(fullPath);
        if (isSafePreviewSymlink(relative, target)) {
          Object.defineProperty(files, relative, { value: { symlink: target }, enumerable: true });
        }
      } else if (stat.isFile()) {
        Object.defineProperty(files, relative, { value: await repositoryPfs.readFile(fullPath), enumerable: true });
      }
    }
  }
  await visit(REPOSITORY_DIR);
  return files;
}

function makeFileTree(files) {
  const tree = Object.create(null);
  let count = 0;
  for (const [path, contents] of Object.entries(files)) {
    if (!path || path.startsWith('/') || path.includes('\\')) throw new Error(`Invalid repository path: ${path}`);
    const segments = path.split('/');
    if (segments.some((segment) => !segment || segment === '.' || segment === '..')) throw new Error(`Unsafe repository path: ${path}`);
    if (isExcludedPreviewPath(path)) continue;

    let directory = tree;
    for (const segment of segments.slice(0, -1)) {
      let entry = directory[segment];
      if (!entry) {
        entry = { directory: Object.create(null) };
        directory[segment] = entry;
      }
      if (!entry.directory) throw new Error(`Conflicting file and directory path: ${path}`);
      directory = entry.directory;
    }

    const name = segments.at(-1);
    if (directory[name]) throw new Error(`Duplicate repository path: ${path}`);
    if (contents instanceof Uint8Array) {
      directory[name] = { file: { contents } };
    } else if (contents && typeof contents.symlink === 'string' && isSafePreviewSymlink(path, contents.symlink)) {
      directory[name] = { file: { symlink: contents.symlink } };
    } else {
      throw new Error(`Unsupported file data for ${path}`);
    }
    count += 1;
  }
  return { tree, count };
}

function fileText(contents, path) {
  if (!(contents instanceof Uint8Array)) throw new Error(`Missing or invalid ${path}.`);
  return new TextDecoder().decode(contents);
}

async function getContainer() {
  await waitForIsolation();
  if (!webContainerPromise) {
    webContainerPromise = import('@webcontainer/api')
      .then(({ WebContainer }) => WebContainer.boot({ workdirName: 'astro-preview', forwardPreviewErrors: 'exceptions-only' }))
      .catch((error) => {
        webContainerPromise = undefined;
        throw error;
      });
  }
  return webContainerPromise;
}

async function clearWorkspace(container) {
  for (const name of await container.fs.readdir('.')) {
    if (name === 'node_modules') continue;
    await container.fs.rm(name, { recursive: true });
  }
}

async function runCommand(container, command, args, generation, env = {}) {
  const process = await container.spawn(command, args, { env: { ...OUTPUT_ENV, ...env } });
  if (!isCurrent(generation)) {
    process.kill();
    throw new Error('Preview stopped.');
  }
  activeProcess = process;
  const reader = process.output.getReader();
  let outputComplete = false;
  let outputError;
  const outputTask = (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (isCurrent(generation)) appendOutput(value);
      }
    } catch (error) {
      if (isCurrent(generation)) outputError = error;
    } finally {
      outputComplete = true;
      reader.releaseLock();
    }
  })();

  const exitCode = await process.exit;
  if (activeProcess === process) activeProcess = undefined;
  if (!outputComplete) {
    await Promise.race([outputTask, new Promise((resolve) => window.setTimeout(resolve, 200))]);
    if (!outputComplete) await reader.cancel().catch(() => {});
  }
  await outputTask;
  if (outputError && isCurrent(generation)) throw outputError;
  if (!isCurrent(generation)) throw new Error('Preview stopped.');
  if (exitCode !== 0) throw new Error(`${command} exited with code ${exitCode}.`);
}

async function waitForPreviewServer(container, generation) {
  let unsubscribe = () => {};
  const ready = new Promise((resolve) => {
    unsubscribe = container.on('server-ready', (_port, url) => resolve(url));
  });
  const process = await container.spawn('npx', ['astro', 'preview', '--host', '0.0.0.0'], { env: PREVIEW_ENV });
  if (!isCurrent(generation)) {
    process.kill();
    unsubscribe();
    throw new Error('Preview stopped.');
  }
  previewProcess = process;
  const outputTask = (async () => {
    const reader = process.output.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (isCurrent(generation)) appendOutput(value);
      }
    } finally {
      reader.releaseLock();
    }
  })();
  void process.exit.then(() => {
    if (previewProcess === process) previewProcess = undefined;
    if (isCurrent(generation)) setStatus('The preview server stopped. Build again to restart it.');
  });

  let timeoutId;
  try {
    const url = await Promise.race([
      ready,
      process.exit.then((code) => { throw new Error(`Astro preview exited before starting (code ${code}).`); }),
      new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error('Astro preview did not start within 90 seconds.')), 90_000);
      }),
    ]);
    if (!isCurrent(generation)) throw new Error('Preview stopped.');
    if (frame) {
      frame.src = url;
      frame.hidden = false;
    }
    if (empty) empty.hidden = true;
    setStatus('Preview ready. This tab is showing a copy of the saved browser worktree.');
  } catch (error) {
    process.kill();
    if (previewProcess === process) previewProcess = undefined;
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    unsubscribe();
    void outputTask.catch(() => {});
  }
}

async function buildPreview() {
  if (busy || !root) return;
  const generation = ++runGeneration;
  setBusy(true);
  activeProcess?.kill();
  activeProcess = undefined;
  if (previewProcess) {
    previewProcess.kill();
    previewProcess = undefined;
  }
  if (frame) {
    frame.hidden = true;
    frame.removeAttribute('src');
  }
  setEmpty('Reading the saved browser worktree…');
  if (output) {
    output.textContent = '';
    output.hidden = true;
  }

  try {
    const files = await readPreviewFiles();
    if (!isCurrent(generation)) return;
    const manifestText = fileText(files['package.json'], 'package.json');
    const manifest = JSON.parse(manifestText);
    if (!manifest.scripts?.build) throw new Error('The repository has no package.json build script.');
    const { tree, count } = makeFileTree(files);
    if (!count) throw new Error('No project files are available to preview.');

    setStatus('Starting this tab’s browser Node.js runtime…');
    const container = await getContainer();
    if (!isCurrent(generation)) return;
    await clearWorkspace(container);
    await container.mount(tree);

    const lockfile = files['package-lock.json'];
    const dependencyKey = `${manifestText}\0${lockfile instanceof Uint8Array ? fileText(lockfile, 'package-lock.json') : ''}`;
    if (installedDependencies !== dependencyKey) {
      setStatus(lockfile instanceof Uint8Array ? 'Installing locked npm dependencies…' : 'Installing npm dependencies…');
      await runCommand(container, 'npm', [lockfile instanceof Uint8Array ? 'ci' : 'install', '--no-progress', '--color=false'], generation);
      installedDependencies = dependencyKey;
    }

    setStatus('Building the Astro site…');
    await runCommand(container, 'sh', ['-c', 'ASTRAEUSCMS_PREVIEW_BUILD=1 npm run build --ignore-scripts'], generation, PREVIEW_ENV);
    if (!isCurrent(generation)) return;
    setStatus('Starting Astro preview…');
    await waitForPreviewServer(container, generation);
  } catch (error) {
    if (isCurrent(generation)) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(`Preview failed: ${message}`);
      setEmpty(`Preview failed: ${message}`);
      if (frame) frame.hidden = true;
    }
  } finally {
    if (generation === runGeneration) setBusy(false);
  }
}

function stopPreview() {
  pageActive = false;
  runGeneration += 1;
  activeProcess?.kill();
  activeProcess = undefined;
  previewProcess?.kill();
  previewProcess = undefined;
  if (frame) {
    frame.removeAttribute('src');
    frame.hidden = true;
  }
  setBusy(false);
}

async function startPreviewRunner() {
  try {
    await waitForIsolation();
    await buildPreview();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStatus(`Preview failed: ${message}`);
    setEmpty(`Preview failed: ${message}`);
    setBusy(false);
  }
}

rebuildButton?.addEventListener('click', () => { void buildPreview(); });
window.addEventListener('pagehide', stopPreview, { once: true });
void startPreviewRunner();
