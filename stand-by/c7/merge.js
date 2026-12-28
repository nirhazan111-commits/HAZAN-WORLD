// Parts of one rigid thing that share a material are drawn together: the same picture with far fewer draw calls.
import { Mesh } from '../three.module.min.js';
import { mergeGeometries } from '../jsm/utils/BufferGeometryUtils.js';
export function merge(group, keep = () => false) {
  const by = new Map();
  for (const m of [...group.children]) {
    if (!m.isMesh || m.isInstancedMesh || m.children.length || keep(m)) continue;
    const k = m.material.uuid + m.castShadow + m.receiveShadow; (by.get(k) || by.set(k, []).get(k)).push(m);
  }
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const geo = mergeGeometries(list.map(m => { m.updateMatrix(); const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); g.clearGroups(); return g.applyMatrix4(m.matrix) }));
    if (!geo) continue;
    const one = new Mesh(geo, list[0].material); one.castShadow = list[0].castShadow; one.receiveShadow = list[0].receiveShadow; one.frustumCulled = list[0].frustumCulled; one.userData.merged = true;
    group.remove(...list); group.add(one);
  }
}
