// The on-screen meter, and the rule that trades sharpness for a steady frame rate.

// Feed it frame times. It changes the resolution only after several slow (or fast) spells in a row, never goes
// back up past a level that already proved too heavy, and gives up resolution changes that do not help
// (a phone held at 30 fps by its battery saver, for one).
export class Governor {
  constructor(full, min = .75, step = .25) { Object.assign(this, { full, dpr: full, cap: full, min: Math.min(min, full), step, n: 0, sum: 0, slow: 0, fast: 0, was: 0, miss: 0, stuck: false, gaveUp: false, forgave: false }) }
  // returns 'dpr' when the resolution changed, 'effects' when resolution is spent and the frames are still slow
  frame(dt) {
    if (dt > .4 || this.stuck) return null; this.sum += dt; if (++this.n < 8 || this.n < 60 && this.sum < 2) return null;
    const a = this.sum / this.n; this.n = this.sum = 0;
    const slow = a > .0215, fast = a < .0175;
    this.slow = slow ? this.slow + 1 : 0; this.fast = fast ? this.fast + 1 : 0;
    if (this.was) { // judge the last step down
      const helped = a < this.was * .93; this.was = 0; this.miss = helped || a >= .037 ? 0 : this.miss + 1;
      if (this.miss >= 2) { this.stuck = true; this.dpr = this.full; return 'dpr' } // two steps and no gain: it is not the pixels
    }
    if (this.slow >= 2 || this.miss === 1 && slow) {
      this.slow = 0;
      if (this.dpr > this.min) { this.was = a; this.dpr = Math.max(this.min, this.dpr - this.step); this.cap = this.dpr; return 'dpr' }
      if (!this.gaveUp) { this.gaveUp = true; return 'effects' }
    }
    // half a minute without trouble forgives an old failure, once
    if (this.fast >= 24 && !this.forgave && this.cap < this.full) { this.forgave = true; this.cap = this.full }
    // a long quiet spell: try one step back up, but not past what failed before
    if (this.fast >= 6 && this.dpr < this.cap) { this.fast = 0; this.dpr = Math.min(this.cap, this.dpr + this.step); return 'dpr' }
    return null;
  }
}

// FPS, the slowest 1% of frames, time spent in our code and on the graphics chip (where the browser tells), draw calls, triangles
export class Meter {
  constructor(R) {
    this.R = R; this.on = false; this.el = document.createElement('pre'); this.el.id = 'meter'; this.el.hidden = true; document.body.appendChild(this.el);
    const gl = this.gl = R.getContext(); this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.q = []; this.gpu = 0; this.reset();
  }
  reset() { this.times = []; this.cpu = 0; this.n = 0; this.t = 0 }
  show(v) { this.on = v; this.el.hidden = !v; this.R.info.autoReset = !v; this.reset() }
  begin() {
    if (!this.on) return; this.R.info.reset(); this.t0 = performance.now();
    if (this.ext && this.q.length < 4) { this.cur = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.cur) }
  }
  end(dt) {
    if (!this.on) return; const gl = this.gl;
    if (this.cur) { gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.q.push(this.cur); this.cur = null }
    while (this.q.length && gl.getQueryParameter(this.q[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.q.shift(); if (!gl.getParameter(this.ext.GPU_DISJOINT_EXT)) this.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q) }
    this.cpu += performance.now() - this.t0; this.n++; if (dt < .5) this.times.push(dt); if (this.times.length > 600) this.times.shift(); this.t += dt;
    if (this.t < .5 || !this.times.length) return; this.t = 0;
    const s = [...this.times].sort((a, b) => b - a), low = s.slice(0, Math.max(1, s.length / 100 | 0)), avg = a => a.reduce((x, y) => x + y, 0) / a.length;
    const i = this.R.info.render, c = this.R.domElement;
    this.el.textContent = `${(1 / avg(s)).toFixed(0)} fps  1% low ${(1 / avg(low)).toFixed(0)}\ncpu ${(this.cpu / this.n).toFixed(1)} ms  gpu ${this.ext ? this.gpu.toFixed(1) + ' ms' : 'n/a'}\n${i.calls} calls  ${(i.triangles / 1000).toFixed(0)}k tris\n${c.width}×${c.height}`;
    this.cpu = 0; this.n = 0;
  }
}
