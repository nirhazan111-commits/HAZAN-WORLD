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
