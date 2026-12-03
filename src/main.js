import { Game } from './game.js';

const canvas = document.getElementById('game');
const ui = document.getElementById('ui');
const game = new Game(canvas, ui);
window.__game = game;
game.init().catch((e) => {
  console.error(e);
  ui.innerHTML = `<div class="fatal"><h1>Something went wrong</h1><pre>${String(e && e.stack || e)}</pre></div>`;
});
