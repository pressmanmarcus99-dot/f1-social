import { Game } from './game/game';
import { Hud } from './ui/hud';
import { Lobby } from './ui/lobby';
import { DEFAULT_CONFIG } from './game/config';

declare global {
  interface Window {
    /** Test/debug hook used by scripts/e2e.mjs. */
    __f1?: Game;
  }
}

function boot(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #game canvas');
  const hud = new Hud(document);
  try {
    const lobby = new Lobby(document);
    const game = new Game(canvas, hud, lobby);
    window.__f1 = game;
    // ?autostart skips the lobby (used by the automated browser tests).
    if (new URLSearchParams(window.location.search).has('autostart')) game.startSession({ ...DEFAULT_CONFIG });
    game.start();
  } catch (err) {
    console.error(err);
    hud.showError(err instanceof Error ? err.message : String(err));
  }
}

boot();
