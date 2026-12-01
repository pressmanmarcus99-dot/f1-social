/**
 * Fixed-timestep accumulator. Simulation always advances in constant `step`
 * increments regardless of render frame rate; `advance` returns the
 * interpolation alpha (0..1) for rendering between the last two sim states.
 */
export class FixedTimestepLoop {
  private accumulator = 0;
  simTime = 0;

  constructor(
    readonly step: number = 1 / 120,
    private readonly maxFrameTime: number = 0.25,
    private readonly maxStepsPerFrame: number = 10,
  ) {}

  advance(frameSeconds: number, update: (dt: number) => void): number {
    this.accumulator += Math.min(Math.max(frameSeconds, 0), this.maxFrameTime);
    let steps = 0;
    while (this.accumulator >= this.step && steps < this.maxStepsPerFrame) {
      update(this.step);
      this.simTime += this.step;
      this.accumulator -= this.step;
      steps++;
    }
    // Spiral-of-death guard: drop time we could not simulate.
    if (this.accumulator >= this.step) this.accumulator %= this.step;
    return this.accumulator / this.step;
  }
}
