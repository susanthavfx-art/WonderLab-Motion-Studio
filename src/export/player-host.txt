import manifest from '../../game.json';
import { OBJECT_KEYS } from '../assets/object-settings.js';

// Player host only. No project store, editor, library, uploads or export code.
export function mountCharacterEditor({view}) {
  return { tick() {}, capture() { return {}; },
    async load(file, settings) {
      if (!view && file) throw Error('WebGL is required for this character.');
      await view?.load(file, settings);
    }
  };
}
export function mountObjectEditor({view}) {
  return { capture() { return {}; },
    async stage(files, settings, environment) {
      const staged = [];
      try {
        for (const key of OBJECT_KEYS) {
          if (!view && files[key]) throw Error('WebGL is required for scenery.');
          const candidate = await view?.prepare(key, files[key], settings[key]);
          if (view && !candidate) throw Error('Scenery loading was interrupted.');
          staged.push(candidate);
        }
        return {
          commit() { staged.forEach(s => s?.commit()); view?.configureEnvironment(environment); },
          discard() { staged.forEach(s => s?.discard()); },
        };
      } catch (e) { staged.forEach(s => s?.discard()); throw e; }
    }
  };
}
export function mountProjectStudio({apply}) {
  document.title = manifest.branding.title;
  document.body.classList.add('standalone-player');
  const status = document.createElement('div');
  status.id = 'playerLoadStatus';
  status.setAttribute('role','status');
  status.textContent = 'Loading game…';
  document.body.append(status);
  const app = document.getElementById('app');
  app.inert = true;
  // Keep non-player control nodes inert/hidden for shared controller bindings.
  // Runtime never mounts asset/project editors or opens IndexedDB.
  const boot = async () => {
    try {
      const files = {};
      for (const [slot, asset] of Object.entries(manifest.assets)) {
        const response = await fetch(import.meta.env.BASE_URL + asset.path);
        if (!response.ok) throw Error('Missing game asset: ' + slot);
        const bytes = await response.arrayBuffer();
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
        if (bytes.byteLength !== asset.bytes || hash !== asset.sha256) throw Error('Damaged game asset: ' + slot);
        files[slot] = new File([bytes],asset.name,{type:asset.type});
      }
      await apply(manifest, files);
      document.getElementById('runnerPanel').classList.add('focused');
      document.getElementById('expandRunner').hidden = true;
      status.textContent = 'Ready · Enable webcam or choose keyboard. Camera is off.';
      const credits = document.createElement('a');
      credits.href = import.meta.env.BASE_URL + 'CREDITS.txt';
      credits.target = '_blank'; credits.rel = 'noopener'; credits.textContent = ' Credits & licenses';
      status.append(credits);
      app.inert = false;
      document.body.dataset.gameReady = 'true';
    } catch (e) {
      status.textContent = 'Could not load game: ' + e.message + ' Restore the exported files and reload.';
      document.body.dataset.gameReady = 'error';
    }
  };
  // main.js finishes installing control bindings before hydration.
  queueMicrotask(boot);
  return { markDirty() {} };
}
