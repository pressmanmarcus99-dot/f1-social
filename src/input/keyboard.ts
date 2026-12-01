import type { RawControls } from './types';

export type Action = 'accelerate' | 'brake' | 'left' | 'right' | 'upshift' | 'downshift' | 'camera';
export type Bindings = Record<Action, string[]>;

/** Default keyboard layout from the spec. Values are KeyboardEvent.code strings. */
export const DEFAULT_BINDINGS: Bindings = {
  accelerate: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  upshift: ['KeyE'],
  downshift: ['KeyQ'],
  camera: ['KeyC'],
};

export const cloneBindings = (b: Bindings): Bindings => ({
  accelerate: [...b.accelerate],
  brake: [...b.brake],
  left: [...b.left],
  right: [...b.right],
  upshift: [...b.upshift],
  downshift: [...b.downshift],
  camera: [...b.camera],
});

interface KeyEventLike {
  code: string;
  repeat?: boolean;
  preventDefault?: () => void;
}
interface TargetLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addEventListener(type: string, listener: (e: any) => void): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  removeEventListener(type: string, listener: (e: any) => void): void;
}

/**
 * Keyboard state. Platform-independent: it is fed key codes (from a DOM
 * event target, or directly from tests / a desktop wrapper) and produces
 * RawControls. Digital keys give 0/1 values; smoothing is applied separately.
 */
export class KeyboardSource {
  bindings: Bindings;
  private down = new Set<string>();
  private pulses = { upshift: false, downshift: false, camera: false };

  constructor(bindings: Bindings = DEFAULT_BINDINGS) {
    this.bindings = cloneBindings(bindings);
  }

  rebind(action: Action, codes: string[]): void {
    this.bindings[action] = [...codes];
  }

  keyDown(code: string, repeat = false): void {
    this.down.add(code);
    if (repeat) return;
    for (const a of ['upshift', 'downshift', 'camera'] as const) {
      if (this.bindings[a].includes(code)) this.pulses[a] = true;
    }
  }

  keyUp(code: string): void {
    this.down.delete(code);
  }

  releaseAll(): void {
    this.down.clear();
  }

  isBound(code: string): boolean {
    return Object.values(this.bindings).some((codes) => codes.includes(code));
  }

  private active(action: Action): boolean {
    return this.bindings[action].some((c) => this.down.has(c));
  }

  /** Attach to a DOM-like event target (window / document). Returns a detach function. */
  attach(target: TargetLike, blurTarget: TargetLike = target): () => void {
    const onDown = (e: KeyEventLike) => {
      if (this.isBound(e.code)) e.preventDefault?.();
      this.keyDown(e.code, e.repeat === true);
    };
    const onUp = (e: KeyEventLike) => this.keyUp(e.code);
    const onBlur = () => this.releaseAll();
    target.addEventListener('keydown', onDown);
    target.addEventListener('keyup', onUp);
    blurTarget.addEventListener('blur', onBlur);
    return () => {
      target.removeEventListener('keydown', onDown);
      target.removeEventListener('keyup', onUp);
      blurTarget.removeEventListener('blur', onBlur);
    };
  }

  /** Read current state; one-shot pulses (shifts, camera) are consumed. */
  poll(): RawControls {
    const raw: RawControls = {
      throttle: this.active('accelerate') ? 1 : 0,
      brake: this.active('brake') ? 1 : 0,
      steer: (this.active('left') ? 1 : 0) - (this.active('right') ? 1 : 0),
      shiftUp: this.pulses.upshift,
      shiftDown: this.pulses.downshift,
      cameraSwitch: this.pulses.camera,
    };
    this.pulses.upshift = this.pulses.downshift = this.pulses.camera = false;
    return raw;
  }
}
