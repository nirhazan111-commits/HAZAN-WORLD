// Aiming by turning the phone. The gyroscope's turning speed (devicemotion) is added up, so only movement counts,
// however the phone is held.
const DEG = Math.PI / 180;
const BASE = 2;          // the view turns twice as far as the phone, at sensitivity 1
const NOISE = 1.2 * DEG; // speeds below this fade out, so a still hand does not drift
// iOS reports gravity with the opposite sign to Android
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
let on = false, last = 0;
export const turn = { yaw: 0, pitch: 0, seen: false };
function read(ev) {
  const r = ev.rotationRate; if (!r || r.alpha == null || r.beta == null || r.gamma == null) return;
  const dt = last ? Math.min(.05, (ev.timeStamp - last) / 1000) : 0; last = ev.timeStamp; if (dt <= 0) return;
  // alpha, beta, gamma are the speeds about the phone's x, y, z axes. Turn them to the screen's axes.
  const a = (screen.orientation?.angle ?? window.orientation ?? 0) * DEG, c = Math.cos(a), s = Math.sin(a);
  const x = r.alpha * DEG, y = r.beta * DEG, z = r.gamma * DEG, aboutRight = x * c - y * s, aboutUp = x * s + y * c;
  let yaw = aboutUp;
  const g = ev.accelerationIncludingGravity;
  if (g && g.x != null && g.y != null && g.z != null) {
    const k = IOS ? -1 : 1, len = Math.hypot(g.x, g.y, g.z);
    // turn around the real vertical, so it feels the same however far back the phone is tilted
    if (len > 1) { const w = k * (aboutUp * (g.x * s + g.y * c) + z * g.z) / len; yaw = Math.sign(w) * Math.min(Math.abs(w) * 1.41, Math.hypot(aboutUp, z)) }
  }
  const f = BASE * Math.min(1, Math.hypot(yaw, aboutRight) / NOISE) * dt;
  turn.yaw += yaw * f; turn.pitch += aboutRight * f; turn.seen = true;
}
export const clear = () => { turn.yaw = turn.pitch = 0 };
// iPhones ask the player first, and only from a tap, so call this straight from a click
export async function start() {
  const M = window.DeviceMotionEvent; if (!M) return false;
  if (M.requestPermission) { try { if (await M.requestPermission() !== 'granted') return false } catch (err) { return false } }
  if (!on) { on = true; last = 0; addEventListener('devicemotion', read) }
  return true;
}
export function stop() { on = false; last = 0; turn.seen = false; clear(); removeEventListener('devicemotion', read) }
