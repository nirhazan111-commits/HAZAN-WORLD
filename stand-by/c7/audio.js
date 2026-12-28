let ctx, buf = {}, master, windNode, on = true;
const N = ['shot0','shot1','shot2','beep','steel','magout','magin','rack','click','holster','casing','step0','step1','step2','step3','paper','dirt','wind','v_makeready','v_ready','v_standby','v_finished','v_clear','v_rangeclear'];
const raw = {};
export const preload = () => Promise.all(N.map(async n => { try { raw[n] = await (await fetch('a/' + n + '.mp3')).arrayBuffer() } catch (e) { console.warn('sound', n, e) } }));
export const wake = () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}) };
export async function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = on ? 1 : 0;
    const c = ctx.createDynamicsCompressor(); c.threshold.value = -8; c.ratio.value = 6; master.connect(c); c.connect(ctx.destination);
    await Promise.race([Promise.all(N.map(async n => { if (raw[n]) try { buf[n] = await ctx.decodeAudioData(raw[n]) } catch (e) { console.warn(n, e) } })), new Promise(r => setTimeout(r, 5000))]);
    if (buf.wind) { windNode = ctx.createBufferSource(); windNode.buffer = buf.wind; windNode.loop = true; const g = ctx.createGain(); g.gain.value = .16; windNode.connect(g); g.connect(master); windNode.start() }
  }
  if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 700))]); // sound must never hold up the game
}
export function play(n, { v = 1, rate = 1, pan = 0, delay = 0 } = {}) {
  if (!ctx || !buf[n]) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf[n]; s.playbackRate.value = rate; g.gain.value = v; s.connect(g);
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(master) } else g.connect(master);
  s.start(ctx.currentTime + delay); return s;
}
export const setOn = v => { on = v; if (master) master.gain.value = v ? 1 : 0 };
export const dur = n => buf[n]?.duration || 1.2;

// sounds made on the spot, on top of the recorded ones
let noise;
const at = d => ctx.currentTime + d;
function burst(t, dur, type, f0, f1, v, q = .7) {
  if (!noise) { noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * .4, dur + .02);
}
function tone(t, dur, f0, f1, v, type = 'sine', wobble = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  if (wobble) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 27; lg.gain.value = f1 * wobble; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur) }
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur);
}
// a shot: the recording, a low thump under it and the echo off the berms; every one a little different
export function shot(v = 1) {
  const k = v * (.94 + Math.random() * .12), r = .97 + Math.random() * .06; play('shot' + (Math.random() * 3 | 0), { v: k, rate: r });
  if (!ctx) return; const t = at(0); tone(t, .12, 150 * r, 48, .45 * k); burst(t + .09, .5, 'lowpass', 1400 * r, 260, .12 * k); burst(t + .23, .7, 'lowpass', 700 * r, 150, .07 * k);
}
export function hit(mat, delay = 0) {
  if (mat === 'soil' || mat === 'grass') return play('dirt', { v: .3, delay: delay + .03, rate: .9 + Math.random() * .2 });
  if (mat === 'soft') return play('paper', { v: .5, delay });
  if (!ctx) return; const t = at(delay);
  if (mat === 'stone') { burst(t, .09, 'highpass', 2600, 1800, .3); tone(t, .05, 1900, 900, .08, 'triangle') }
  else if (mat === 'wood') { burst(t, .08, 'bandpass', 900, 420, .5, 2); tone(t, .09, 230, 120, .22, 'triangle') }
  else if (mat === 'water') { burst(t, .25, 'bandpass', 2200, 600, .25, .9); burst(t + .05, .3, 'highpass', 3000, 1500, .08) }
}
export function ricochet(delay = 0) { if (!ctx) return; const t = at(delay), f = 2300 + Math.random() * 1500; burst(t, .02, 'highpass', 5000, 4000, .2); tone(t + .01, .48, f, f * .45, .09, 'sine', .035) }
