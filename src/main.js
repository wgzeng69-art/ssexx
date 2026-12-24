import './core/blocky.js';
import { Game } from './game.js';
import { MAP } from './world/trackData.js';

const canvas = document.getElementById('game');
const ui = document.getElementById('ui');
const game = new Game(canvas, ui);
window.__game = game;
window.__mapId = () => MAP.id;
game.init().catch((e) => {
  console.error(e);
  ui.innerHTML = `<div class="fatal"><h1>Something went wrong</h1><pre>${String(e && e.stack || e)}</pre></div>`;
});

// Installed as a home-screen app: cache the game for offline play. Only when the
// page was served with the web-app manifest (not the single-file build).
if ('serviceWorker' in navigator && document.querySelector('link[rel="manifest"]') && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
