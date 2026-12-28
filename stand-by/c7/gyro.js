// Aiming by turning the phone. deviceorientation is turned into a quaternion and each new reading is compared
// with the one before it, so only the movement of the phone counts, however it is held.
import { Quaternion, Euler, Vector3, MathUtils } from '../three.module.min.js';
const q = new Quaternion(), prev = new Quaternion(), d = new Quaternion(), e = new Euler(), up = new Vector3();
let has = false, on = false, angle = 0;
export const turn = { yaw: 0, pitch: 0, seen: false };
export function read(ev) {
  if (ev.alpha == null || ev.beta == null || ev.gamma == null) return;
  const r = MathUtils.degToRad, a = screen.orientation?.angle ?? window.orientation ?? 0;
  q.setFromEuler(e.set(r(ev.beta), r(ev.gamma), r(ev.alpha), 'ZXY'));
  if (has && a === angle) {
    d.copy(prev).invert().multiply(q); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const x = 2 * d.x, y = 2 * d.y, z = 2 * d.z;
    if (Math.hypot(x, y, z) < .5) { // a bigger step is a gap in the readings, not a hand
      up.set(0, 0, 1).applyQuaternion(d.copy(q).invert()); // the sky, as the phone sees it
      turn.yaw += x * up.x + y * up.y + z * up.z;          // left and right: around the vertical
      turn.pitch += x * Math.cos(r(a)) - y * Math.sin(r(a)); // up and down: around the screen's side to side axis
      turn.seen = true;
    }
  }
  prev.copy(q); has = true; angle = a;
}
export const clear = () => { turn.yaw = turn.pitch = 0 };
// iPhones ask the player first, and only from a tap, so call this straight from a click
export async function start() {
  if (!window.DeviceOrientationEvent) return false;
  if (DeviceOrientationEvent.requestPermission) {
    try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') return false } catch (err) { return false }
  }
  if (!on) { on = true; has = false; addEventListener('deviceorientation', read) }
  return true;
}
export function stop() { on = false; has = false; turn.seen = false; clear(); removeEventListener('deviceorientation', read) }
