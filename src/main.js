import './core/blocky.js';
import { Sandbox } from './sandbox.js';

const box = new Sandbox(document.getElementById('game'), document.getElementById('ui'));
window.__game = box;
box.start().catch((e) => {
  console.error(e);
  document.getElementById('ui').innerHTML = `<pre style="color:#fff;padding:16px">${String(e && e.stack || e)}</pre>`;
});
