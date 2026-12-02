// A skater's whole visit: arrives (the Director walks them in), skates a few laps along paths that
// change from lap to lap (blended, so nobody jumps), then glides off the ice to the rim and stands
// there to be walked away. Nothing loops forever.
export type P = { x: number; z: number };
export type Path = (u: number) => P;

export class Lapper {
  /** Position relative to the centre, and heading. */
  x = 0;
  z = 0;
  hx = 1;
  hz = 0;
  lap = 0;
  state: 'skate' | 'out' | 'done' = 'skate';
  private path: Path;
  private readonly u0: number;
  private off: P = { x: 0, z: 0 };
  private goal: P = { x: 0, z: 0 };

  constructor(public u: number, public speed: number, private readonly laps: number, private readonly next: () => Path, private readonly rim: (from: P) => P) {
    this.u0 = u;
    this.path = next();
    this.sync(0);
  }

  get away(): boolean {
    return this.state === 'done';
  }
  get skating(): boolean {
    return this.state === 'skate';
  }

  private sync(dt: number): void {
    const a = this.path(this.u);
    const sg = Math.sign(this.speed) || 1;
    const b = this.path(this.u + 0.02 * sg);
    this.off.x *= Math.exp(-dt * 1.3);
    this.off.z *= Math.exp(-dt * 1.3);
    this.x = a.x + this.off.x;
    this.z = a.z + this.off.z;
    const hx = b.x - a.x;
    const hz = b.z - a.z;
    if (hx || hz) (this.hx = hx), (this.hz = hz);
  }

  step(dt: number): void {
    if (this.state === 'skate') {
      this.u += this.speed * dt;
      if (Math.abs(this.u - this.u0) >= Math.PI * 2 * (this.lap + 1)) {
        this.lap++;
        if (this.lap >= this.laps) {
          this.state = 'out';
          this.goal = this.rim({ x: this.x, z: this.z });
          const hl = Math.hypot(this.hx, this.hz) || 1;
          (this.hx /= hl), (this.hz /= hl);
          return;
        }
        // A different path for the next lap, picked up from where the skater is.
        const old = { x: this.x, z: this.z };
        this.path = this.next();
        const a = this.path(this.u);
        this.off = { x: old.x - a.x, z: old.z - a.z };
      }
      this.sync(dt);
    } else if (this.state === 'out') {
      const dx = this.goal.x - this.x;
      const dz = this.goal.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.25) return void (this.state = 'done');
      // Steer toward the rim in a smooth arc at pace (the heading eases round; no stop, no snap).
      const k = Math.min(1, dt * (d < 1.4 ? 9 : 3));
      this.hx += (dx / d - this.hx) * k;
      this.hz += (dz / d - this.hz) * k;
      const hl = Math.hypot(this.hx, this.hz) || 1;
      this.hx /= hl;
      this.hz /= hl;
      const s = Math.min(d, Math.abs(this.speed) * 2.4 * dt + 0.9 * dt);
      this.x += this.hx * s;
      this.z += this.hz * s;
    }
  }
}
