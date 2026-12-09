// A small 3D view for the mesh studios.
//
// Canvas 2D, no dependencies: textured Bloxd blocks, colour boxes and people
// drawn in painter order, a ground grid, soft shadows, a selection outline and
// the transforms handles (move / turn / resize) that write straight back into
// the model. Picking is a real ray test against each part's box.
import {getTexture} from './textures.js';
import {resolve, quatRotate, quatMul} from './mesh-core.js';

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const FACE = {
  top: {n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 0},
  north: {n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.26},
  south: {n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.12},
  east: {n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.2},
  west: {n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.32},
  bottom: {n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.42},
};
const FACE_LIST = Object.entries(FACE);

// The person model: a head, a body, two arms and two legs, in a 0.5 wide rig.
const SKINS = {
  default: {head: '#b58157', hair: '#3b2a1d', shirt: '#3f8fd1', pants: '#2c3b56', shoe: '#23262c'},
  cyan: {head: '#e7c39b', hair: '#19d6c6', shirt: '#12333d', pants: '#0f6b74', shoe: '#0a2a2e'},
  builder: {head: '#d8a878', hair: '#7a5230', shirt: '#e2b33c', pants: '#4a3b2a', shoe: '#2a1f16'},
};
const LIMBS = {
  standing: {armL: [0, 0, 0], armR: [0, 0, 0], legL: [0, 0, 0], legR: [0, 0, 0], body: 0},
  sitting: {armL: [-58, 0, 0], armR: [-58, 0, 0], legL: [-90, 0, 0], legR: [-90, 0, 0], body: -0.22},
  waving: {armL: [0, 0, 0], armR: [0, 0, 150], legL: [0, 0, 0], legR: [0, 0, 0], body: 0},
  walking: {armL: [32, 0, 0], armR: [-32, 0, 0], legL: [-28, 0, 0], legR: [28, 0, 0], body: 0},
  crouching: {armL: [18, 0, 0], armR: [-18, 0, 0], legL: [-72, 0, 0], legR: [-72, 0, 0], body: -0.34},
  pointing: {armL: [0, 0, 0], armR: [96, 0, 0], legL: [0, 0, 0], legR: [0, 0, 0], body: 0},
};

function convexHull(points) {
  const pts = points.map((p) => [p[0], p[1]]).sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function quatAxisAngle(axis, deg) {
  const h = (deg * Math.PI) / 360;
  const s = Math.sin(h);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}

function shadeColour(hex, shade) {
  const h = (hex || '#8be8da').replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  return `rgb(${v.map((n) => Math.round(clamp(n * (1 - shade), 0, 255))).join(',')})`;
}

export class MeshView {
  constructor(canvas, handlers = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scene = null;
    this.time = 0;
    this.selected = null;
    this.mode = 'translate';
    this.snap = false;
    this.grid = true;
    this.handlers = handlers;
    this.yaw = 0.7;
    this.pitch = 0.52;
    this.dist = 9;
    this.home = {yaw: 0.7, pitch: 0.52, dist: 9, target: [0, 1, 0]};
    this.target = [0, 1, 0];
    this.drag = null;
    this.hover = null;
    this.hoverHandle = null;
    this.needs = true;
    this.raf = 0;
    this.bounds = null;
    this.resize();
    this.bind();
    this.loop();
  }

  /* -- lifecycle -------------------------------------------------------- */

  setScene(scene) { this.scene = scene; this.draw(); }
  setTime(t) { this.time = t; this.draw(); }
  setSelected(id) { this.selected = id; this.draw(); }
  setMode(mode) { this.mode = mode; this.draw(); }
  setSnap(on) { this.snap = !!on; }
  setGrid(on) { this.grid = !!on; this.draw(); }
  invalidate() { this.draw(); }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(rect.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * this.dpr));
    this.width = rect.width;
    this.height = rect.height;
    this.draw();
  }
  observeSize() {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas.parentElement || this.canvas);
    this._ro = ro;
  }

  loop() {
    const tick = () => {
      if (this.needs) { this.needs = false; this.draw(); }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    if (this._ro) this._ro.disconnect();
  }

  /* -- camera ----------------------------------------------------------- */

  camera() {
    const cp = Math.cos(this.pitch);
    const eye = add(this.target, [Math.sin(this.yaw) * cp * this.dist, Math.sin(this.pitch) * this.dist, Math.cos(this.yaw) * cp * this.dist]);
    const forward = norm(sub(this.target, eye));
    const right = norm(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const focal = (this.height * 0.5) / Math.tan(0.36);
    return {eye, forward, right, up, focal};
  }

  project(p, cam = this.camera()) {
    const v = sub(p, cam.eye);
    const z = dot(v, cam.forward);
    if (z < 0.05) return null;
    return [
      (this.width * 0.5 + (dot(v, cam.right) * cam.focal) / z) * this.dpr,
      (this.height * 0.5 - (dot(v, cam.up) * cam.focal) / z) * this.dpr,
      z,
    ];
  }

  rayAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const cam = this.camera();
    const nx = ((x - this.width * 0.5) / cam.focal) * -1;
    const ny = (y - this.height * 0.5) / cam.focal;
    const dir = norm(add(add(mul(cam.right, -nx), mul(cam.up, -ny)), mul(cam.forward, -1)));
    return {origin: cam.eye, dir};
  }

  frame(id) {
    let only = null;
    if (id && this.scene) {
      // A group frames everything hanging off it.
      only = new Set([id]);
      for (let pass = 0; pass < 12; pass++) {
        for (const n of this.scene.nodes) if (n.parent && only.has(n.parent)) only.add(n.id);
      }
    }
    const b = this.modelBounds(this.time, only);
    const size = Math.max(1, Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]));
    this.target = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    this.dist = clamp(size * 2.15 + 1.4, 2.8, 80);
    this.draw();
  }

  modelBounds(t = this.time, only = null) {
    if (!this.scene || !this.scene.nodes.length) return {min: [-1, 0, -1], max: [1, 1, 1]};
    const world = resolve(this.scene, t);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const [id, w] of world) {
      const node = this.scene.nodes.find((n) => n.id === id);
      if (!node || node.kind !== 'part') continue;
      if (only && !only.has(id)) continue;
      const half = mul(w.size, 0.5);
      for (let i = 0; i < 8; i++) {
        const corner = [half[0] * (i & 1 ? 1 : -1), half[1] * (i & 2 ? 1 : -1), half[2] * (i & 4 ? 1 : -1)];
        const p = add(w.pos, quatRotate(w.quat, corner));
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
      }
    }
    if (!isFinite(min[0])) return {min: [-1, 0, -1], max: [1, 1, 1]};
    min[1] = Math.max(0, min[1]);
    return {min, max};
  }

  /* -- input ------------------------------------------------------------ */

  bind() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e));
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist = clamp(this.dist * (1 + Math.sign(e.deltaY) * 0.09), 1.6, 80);
      this.draw();
    }, {passive: false});
    c.addEventListener('dblclick', () => this.frame());
  }

  down(e) {
    this.canvas.setPointerCapture?.(e.pointerId);
    const pan = event => 0;
    if (e.button === 2 || e.button === 1 || e.shiftKey && e.button === 0 && !this.pickAt(e.clientX, e.clientY)) {
      this.drag = {kind: e.button === 1 ? 'pan' : 'orbit', x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, target: [...this.target], button: e.button};
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;

    // Handles first: they sit on top of the model.
    const handle = this.handleAt(e.clientX, e.clientY);
    if (handle && this.selected) {
      const node = this.nodeById(this.selected);
      const start = this.snapshotPose(node);
      this.drag = {
        kind: handle.mode, axis: handle.axis, x: e.clientX, y: e.clientY,
        id: this.selected, start, angle0: this.screenAngle(e.clientX, e.clientY, node),
        moved: false,
      };
      this.handlers.onDragStart?.();
      return;
    }

    const hit = this.pickAt(e.clientX, e.clientY);
    if (hit) {
      if (hit !== this.selected) { this.selected = hit; this.handlers.onSelect?.(hit); }
      const node = this.nodeById(hit);
      this.drag = {kind: 'part', x: e.clientX, y: e.clientY, id: hit, start: this.snapshotPose(node), moved: false, target: [...this.target]};
      this.handlers.onDragStart?.();
      this.draw();
      return;
    }
    this.drag = {kind: 'orbit', x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, target: [...this.target]};
    this.canvas.style.cursor = 'grabbing';
  }

  move(e) {
    if (!this.drag) {
      const handle = this.selected ? this.handleAt(e.clientX, e.clientY) : null;
      this.hoverHandle = handle;
      const part = handle ? null : this.pickAt(e.clientX, e.clientY);
      const cursor = handle ? 'pointer' : part ? 'move' : 'grab';
      if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
      if (part !== this.hover) { this.hover = part; this.draw(); }
      return;
    }
    const d = this.drag;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;

    if (d.kind === 'orbit') {
      this.yaw = d.yaw - dx * 0.008;
      this.pitch = clamp(d.pitch + dy * 0.006, -0.2, 1.42);
      this.draw();
      return;
    }
    if (d.kind === 'pan') {
      const cam = this.camera();
      const scale = this.dist * 0.0016;
      this.target = add(d.target, add(mul(cam.right, -dx * scale), mul(cam.up, dy * scale)));
      this.draw();
      return;
    }

    const node = this.nodeById(d.id);
    if (!node) return;
    if (d.kind === 'part') {
      this.dragPart(node, d, dx, dy, e);
      return;
    }
    if (d.kind === 'translate') this.dragTranslate(node, d, e);
    else if (d.kind === 'rotate') this.dragRotate(node, d, e);
    else if (d.kind === 'scale') this.dragScale(node, d, e);
  }

  up() {
    const d = this.drag;
    this.drag = null;
    this.canvas.style.cursor = 'grab';
    if (!d) return;
    if (d.kind !== 'orbit' && d.kind !== 'pan' && d.moved) this.handlers.onCommit?.(d.kind === 'part' ? 'move' : d.kind);
    this.draw();
  }

  /* -- picking ---------------------------------------------------------- */

  nodeById(id) {
    return this.scene ? this.scene.nodes.find((n) => n.id === id) : null;
  }

  pickAt(clientX, clientY) {
    if (!this.scene) return null;
    const ray = this.rayAt(clientX, clientY);
    const world = resolve(this.scene, this.time);
    let best = null;
    let bestT = Infinity;
    for (const node of this.scene.nodes) {
      if (node.kind !== 'part' || node.hidden) continue;
      const w = world.get(node.id);
      if (!w) continue;
      const hit = rayBox(ray, w.pos, w.size, w.quat);
      if (hit !== null && hit < bestT) { bestT = hit; best = node.id; }
    }
    return best;
  }

  handles() {
    const node = this.nodeById(this.selected);
    if (!node) return [];
    const world = resolve(this.scene, this.time).get(node.id);
    if (!world) return [];
    const cam = this.camera();
    const centre = this.project(world.pos, cam);
    if (!centre) return [];
    const spread = Math.max(0.9, Math.min(world.size[0], world.size[1], world.size[2]) * 0.5 + 0.7) * (this.dist * 0.11);
    const out = [];
    const axes = [
      {axis: 0, dir: [1, 0, 0], colour: '#ff6b6b', label: 'X'},
      {axis: 1, dir: [0, 1, 0], colour: '#7ee787', label: 'Y'},
      {axis: 2, dir: [0, 0, 1], colour: '#79b8ff', label: 'Z'},
    ];
    for (const a of axes) {
      const tip = add(world.pos, mul(a.dir, spread));
      const tipP = this.project(tip, cam);
      if (!tipP) continue;
      const ring = [];
      if (this.mode === 'rotate') {
        for (let i = 0; i < 48; i++) {
          const ang = (i / 48) * TAU;
          const r = spread;
          let p;
          if (a.axis === 0) p = add(world.pos, [0, Math.cos(ang) * r, Math.sin(ang) * r]);
          else if (a.axis === 1) p = add(world.pos, [Math.cos(ang) * r, 0, Math.sin(ang) * r]);
          else p = add(world.pos, [Math.cos(ang) * r, Math.sin(ang) * r, 0]);
          const sp = this.project(p, cam);
          if (sp) ring.push(sp);
        }
      }
      out.push({...a, tip: tipP, centre, ring});
    }
    return out;
  }

  handleAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * this.dpr;
    const y = (clientY - rect.top) * this.dpr;
    const reach = 13 * this.dpr;
    const list = this.handles();
    if (!list.length) return null;
    // Closest ring wins, then the closest axis line.
    let best = null;
    let bestD = reach;
    for (const h of list) {
      if (this.mode !== 'rotate' || !h.ring.length) continue;
      for (const p of h.ring) {
        const d = Math.hypot(p[0] - x, p[1] - y);
        if (d < bestD) { bestD = d; best = {mode: 'rotate', axis: h.axis}; }
      }
    }
    if (best) return best;
    bestD = reach;
    for (const h of list) {
      if (this.mode === 'rotate') continue;
      const d = segDistance(x, y, h.centre[0], h.centre[1], h.tip[0], h.tip[1]);
      if (d < bestD) { bestD = d; best = {mode: this.mode, axis: h.axis}; }
    }
    return best;
  }

  /* -- dragging --------------------------------------------------------- */

  snapshotPose(node) {
    return {pos: [...node.pos], rot: [...node.rot], size: [...node.size]};
  }

  /** The pose a drag should start from: the key at this time, or the base pose. */
  livePose(node) {
    const key = (node.keys || []).find((k) => Math.abs(k.t - this.time) < 0.004);
    if (key) return {pos: [...key.pos], rot: [...key.rot], size: [...key.size]};
    if (!node.keys.length) return {pos: [...node.pos], rot: [...node.rot], size: [...node.size]};
    const {poseAt} = this._core || {};
    void poseAt;
    return {pos: [...node.pos], rot: [...node.rot], size: [...node.size]};
  }

  writePose(node, pose) {
    const key = (node.keys || []).find((k) => Math.abs(k.t - this.time) < 0.004);
    if (key) {
      key.pos = [...pose.pos]; key.rot = [...pose.rot]; key.size = [...pose.size];
    } else if (node.keys && node.keys.length) {
      node.keys.push({t: Math.round(this.time * 1000) / 1000, pos: [...pose.pos], rot: [...pose.rot], size: [...pose.size], ease: 'smooth'});
      node.keys.sort((a, b) => a.t - b.t);
    } else {
      node.pos = [...pose.pos]; node.rot = [...pose.rot]; node.size = [...pose.size];
    }
  }

  parentTransform(node) {
    if (!node.parent) return {quat: [0, 0, 0, 1], size: [1, 1, 1], pos: [0, 0, 0]};
    const w = resolve(this.scene, this.time).get(node.parent);
    return w || {quat: [0, 0, 0, 1], size: [1, 1, 1], pos: [0, 0, 0]};
  }

  screenAngle(x, y, node) {
    const world = resolve(this.scene, this.time).get(node.id);
    const c = world ? this.project(world.pos) : null;
    if (!c) return 0;
    const rect = this.canvas.getBoundingClientRect();
    return Math.atan2((y - rect.top) * this.dpr - c[1], (x - rect.left) * this.dpr - c[0]);
  }

  dragPart(node, d, dx, dy, e) {
    const pose = this.livePose(node);
    const cam = this.camera();
    const parent = this.parentTransform(node);
    // Screen movement into a ground-plane move, Shift for height.
    const scale = (this.dist * 0.0016) * (e.altKey ? 4 : 1);
    let world = add(mul(cam.right, dx * scale), mul(cam.up, -dy * scale));
    if (e.shiftKey || e.ctrlKey) world = [0, -dy * scale, 0];
    else world[1] = 0;
    const local = quatRotate(invQuat(parent.quat), world);
    pose.pos = [
      pose.pos[0] + local[0] / parent.size[0],
      pose.pos[1] + local[1] / parent.size[1],
      pose.pos[2] + local[2] / parent.size[2],
    ];
    if (this.snap) pose.pos = pose.pos.map((v) => Math.round(v / 0.25) * 0.25);
    this.writePose(node, pose);
    this.handlers.onChange?.(node);
    this.draw();
  }

  axisPoint(clientX, clientY, origin, dir) {
    const ray = this.rayAt(clientX, clientY);
    // Closest point between the pointer ray and the axis line.
    const w0 = sub(origin, ray.origin);
    const a = dot(dir, dir);
    const b = dot(dir, ray.dir);
    const c = dot(ray.dir, ray.dir);
    const d = dot(dir, w0);
    const ee = dot(ray.dir, w0);
    const denom = a * c - b * b;
    if (Math.abs(denom) < 1e-6) return dot(w0, dir);
    return (b * ee - c * d) / denom;
  }

  dragTranslate(node, d, e) {
    const world = resolve(this.scene, this.time).get(node.id);
    const dir = [[1, 0, 0], [0, 1, 0], [0, 0, 1]][d.axis];
    const now = this.axisPoint(e.clientX, e.clientY, world.pos, dir);
    if (d.t0 === undefined) { d.t0 = this.axisPoint(d.x, d.y, world.pos, dir); }
    let delta = now - d.t0;
    if (this.snap) delta = Math.round(delta / 0.25) * 0.25;
    const pose = {pos: [...d.start.pos], rot: [...d.start.rot], size: [...d.start.size]};
    const parent = this.parentTransform(node);
    const worldDelta = mul(dir, delta);
    const local = quatRotate(invQuat(parent.quat), worldDelta);
    pose.pos[d.axis] = d.start.pos[d.axis] + local[d.axis] / parent.size[d.axis];
    this.writePose(node, pose);
    this.handlers.onChange?.(node);
    this.draw();
  }

  dragRotate(node, d, e) {
    const a1 = this.screenAngle(e.clientX, e.clientY, node);
    if (d.a0 === undefined) d.a0 = this.screenAngle(d.x, d.y, node);
    let deg = ((a1 - d.a0) / RAD) * (d.axis === 1 ? 1 : -1);
    if (this.snap) deg = Math.round(deg / 15) * 15;
    const pose = {pos: [...d.start.pos], rot: [...d.start.rot], size: [...d.start.size]};
    pose.rot[d.axis] = Math.round((d.start.rot[d.axis] + deg) * 10) / 10;
    this.writePose(node, pose);
    this.handlers.onChange?.(node);
    this.draw();
  }

  dragScale(node, d, e) {
    const world = resolve(this.scene, this.time).get(node.id);
    const dir = [[1, 0, 0], [0, 1, 0], [0, 0, 1]][d.axis];
    if (d.t0 === undefined) d.t0 = this.axisPoint(d.x, d.y, world.pos, dir);
    const now = this.axisPoint(e.clientX, e.clientY, world.pos, dir);
    const base = Math.max(0.2, world.size[d.axis]);
    let factor = 1 + (now - d.t0) / base;
    factor = clamp(factor, 0.08, 8);
    if (this.snap) factor = Math.max(0.1, Math.round(factor / 0.1) * 0.1);
    const pose = {pos: [...d.start.pos], rot: [...d.start.rot], size: [...d.start.size]};
    pose.size[d.axis] = Math.max(0.02, Math.round(d.start.size[d.axis] * factor * 1000) / 1000);
    this.writePose(node, pose);
    this.handlers.onChange?.(node);
    this.draw();
  }

  /* -- drawing ---------------------------------------------------------- */

  draw() {
    this.needs = false;
    const {ctx, canvas} = this;
    if (!canvas.width || !canvas.height) return;
    const W = canvas.width;
    const H = canvas.height;
    // Backdrop.
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0c1520');
    sky.addColorStop(0.55, '#101d2b');
    sky.addColorStop(1, '#16232f');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const cam = this.camera();
    this.drawGround(ctx, cam);
    // A soft vignette settles the floor into the backdrop.
    const vign = ctx.createRadialGradient(W * 0.5, H * 0.44, Math.min(W, H) * 0.18, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    vign.addColorStop(0, 'rgba(8,13,19,0)');
    vign.addColorStop(1, 'rgba(8,13,19,.55)');
    ctx.fillStyle = vign;
    ctx.fillRect(0, 0, W, H);

    if (!this.scene) return;
    const world = resolve(this.scene, this.time);
    const solids = [];
    for (const node of this.scene.nodes) {
      if (node.kind !== 'part' || node.hidden) continue;
      const w = world.get(node.id);
      if (!w) continue;
      this.collectPart(node, w, cam, solids);
    }
    solids.sort((a, b) => b.z - a.z);
    for (const solid of solids) this.paintSolid(ctx, solid);

    this.drawGroundShadow(ctx, cam, world);

    const sel = this.selected ? world.get(this.selected) : null;
    if (sel) this.drawSelection(ctx, cam, sel);
    this.drawGizmo(ctx, cam);
    this.drawHud(ctx);
  }

  drawGround(ctx, cam) {
    const extent = 12;
    const step = 1;
    ctx.save();
    ctx.lineWidth = 1 * this.dpr;
    if (this.grid) {
      for (let i = -extent; i <= extent; i += step) {
        const major = i % 5 === 0;
        // Lines fade out towards the horizon so the floor has no hard edge.
        const fade = 1 - Math.abs(i) / (extent + 3);
        ctx.strokeStyle = major
          ? `rgba(122,168,214,${(0.3 * fade).toFixed(3)})`
          : `rgba(96,130,170,${(0.17 * fade).toFixed(3)})`;
        const a = this.project([i, 0, -extent], cam);
        const b = this.project([i, 0, extent], cam);
        const c = this.project([-extent, 0, i], cam);
        const d = this.project([extent, 0, i], cam);
        if (a && b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
        if (c && d) { ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke(); }
      }
    }
    // The two world axes through the origin.
    const o = this.project([0, 0, 0], cam);
    const x = this.project([3, 0, 0], cam);
    const z = this.project([0, 0, 3], cam);
    ctx.lineWidth = 2 * this.dpr;
    if (o && x) { ctx.strokeStyle = 'rgba(255,107,107,.55)'; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(x[0], x[1]); ctx.stroke(); }
    if (o && z) { ctx.strokeStyle = 'rgba(121,184,255,.55)'; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(z[0], z[1]); ctx.stroke(); }
    ctx.restore();
  }

  drawGroundShadow(ctx, cam, world) {
    let cx = 0, cz = 0, spread = 1, n = 0;
    for (const [id, w] of world) {
      const node = this.scene.nodes.find((x) => x.id === id);
      if (!node || node.kind !== 'part') continue;
      cx += w.pos[0]; cz += w.pos[2]; spread = Math.max(spread, Math.max(w.size[0], w.size[2])); n++;
    }
    if (!n) return;
    cx /= n; cz /= n;
    const p = this.project([cx, 0.01, cz], cam);
    if (!p) return;
    const edge = this.project([cx + spread * 1.4 + 0.4, 0.01, cz], cam);
    if (!edge) return;
    const r = Math.max(18 * this.dpr, Math.abs(edge[0] - p[0]));
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
    g.addColorStop(0, 'rgba(4,8,14,.5)');
    g.addColorStop(0.7, 'rgba(4,8,14,.18)');
    g.addColorStop(1, 'rgba(4,8,14,0)');
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.scale(1, 0.34);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /** The boxes a node draws as: one box, or the pieces of a person. */
  partBoxes(node, w) {
    if (node.type !== 'Person') {
      return [{pos: w.pos, quat: w.quat, size: w.size, colour: node.colour, block: node.type === 'BloxdBlock' ? node.blockName : node.texture, emissive: node.emissive}];
    }
    const lim = LIMBS[node.pose] || LIMBS.standing;
    const skin = SKINS[node.skin] || SKINS.default;
    // The rig is laid out for a 1 × 2 × 0.5 person, then scaled to the part.
    const k = [w.size[0], w.size[1] / 2, w.size[2] / 0.5];
    const local = (cx, cy, cz) => quatRotate(w.quat, [cx * k[0], (cy + lim.body) * k[1], cz * k[2]]);
    const chunk = (cx, cy, cz, sx, sy, sz, colour) => ({
      pos: add(w.pos, local(cx, cy, cz)),
      quat: w.quat,
      size: [sx * k[0], sy * k[1], sz * k[2]],
      colour,
    });
    // A limb hangs from its joint, so a swing turns it about the shoulder or hip.
    const limb = (cx, cy, cz, sx, sy, sz, colour, swing = [0, 0, 0]) => {
      const q = quatMul(quatAxisAngle([1, 0, 0], swing[0] || 0), quatAxisAngle([0, 0, 1], swing[2] || 0));
      const drop = quatRotate(q, [0, -(sy * k[1]) / 2, 0]);
      return {
        pos: add(w.pos, add(local(cx, cy, cz), quatRotate(w.quat, drop))),
        quat: quatMul(w.quat, q),
        size: [sx * k[0], sy * k[1], sz * k[2]],
        colour,
      };
    };
    return [
      chunk(0, 0.75, 0, 0.46, 0.5, 0.46, skin.head),
      chunk(0, 1.0, 0, 0.5, 0.12, 0.5, skin.hair),
      chunk(0, 0.18, 0, 0.46, 0.62, 0.28, skin.shirt),
      limb(-0.3, 0.49, 0, 0.14, 0.6, 0.2, skin.shirt, lim.armL),
      limb(0.3, 0.49, 0, 0.14, 0.6, 0.2, skin.shirt, lim.armR),
      limb(-0.12, -0.2, 0, 0.18, 0.78, 0.22, skin.pants, lim.legL),
      limb(0.12, -0.2, 0, 0.18, 0.78, 0.22, skin.pants, lim.legR),
    ];
  }

  collectPart(node, w, cam, out) {
    for (const box of this.partBoxes(node, w)) {
      const half = mul(box.size, 0.5);
      const corners = [];
      for (let i = 0; i < 8; i++) {
        const c = [half[0] * (i & 1 ? 1 : -1), half[1] * (i & 2 ? 1 : -1), half[2] * (i & 4 ? 1 : -1)];
        corners.push(add(box.pos, quatRotate(box.quat, c)));
      }
      const proj = corners.map((c) => this.project(c, cam));
      if (proj.some((p) => !p)) continue;
      const front = [];
      let nearest = null;
      for (const [name, f] of FACE_LIST) {
        const nrm = quatRotate(box.quat, f.n);
        const centre = add(box.pos, quatRotate(box.quat, [f.n[0] * half[0], f.n[1] * half[1], f.n[2] * half[2]]));
        const quad = f.c.map((c) => add(box.pos, quatRotate(box.quat, [half[0] * (c[0] * 2 - 1), half[1] * (c[1] * 2 - 1), half[2] * (c[2] * 2 - 1)])));
        const pts = quad.map((p) => this.project(p, cam));
        if (pts.some((p) => !p)) continue;
        const z = (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4;
        const face = {
          pts, z, node, box,
          colour: box.colour,
          block: box.block,
          side: name === 'top' || name === 'bottom' ? 'top' : 'side',
          shade: f.shade,
          emissive: box.emissive,
        };
        if (!nearest || z < nearest.z) nearest = face;
        // A face is drawn when it looks at the camera; a camera inside the box
        // would cull every face and punch a hole through the model.
        if (dot(nrm, sub(cam.eye, centre)) > 0.001) front.push(face);
      }
      if (!front.length && nearest) front.push(nearest);
      if (!front.length) continue;
      front.sort((a, b) => b.z - a.z);
      out.push({
        z: Math.min(...front.map((f) => f.z)),
        hull: convexHull(proj),
        faces: front,
        box,
        node,
      });
    }
  }

  /**
   * The solid behind the faces. Filling the silhouette first means the seam
   * between two neighbouring boxes shows a block colour instead of the void,
   * which is what made a wall of blocks look torn.
   */
  paintSolid(ctx, solid) {
    const hull = solid.hull;
    if (hull.length > 2) {
      const cx = hull.reduce((a, p) => a + p[0], 0) / hull.length;
      const cy = hull.reduce((a, p) => a + p[1], 0) / hull.length;
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < hull.length; i++) {
        const x = hull[i][0] + (hull[i][0] - cx) * 0.004;
        const y = hull[i][1] + (hull[i][1] - cy) * 0.004;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      const base = solid.box.block ? averageColour(solid.box.block) : shadeOf(solid.box.colour, 0.78);
      ctx.fillStyle = base;
      ctx.fill();
      ctx.restore();
    }
    for (const f of solid.faces) this.paintFace(ctx, f);
  }

  paintFace(ctx, f) {
    const pts = f.pts;
    const image = f.block ? getTexture(blockId(f.block), f.side) : null;
    ctx.save();
    // Clip to the real projected quad: an affine fill only matches a
    // parallelogram, so a large face in perspective needs the clip.
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (image) {
      ctx.clip();
      const a = pts[0], b = pts[1], c = pts[3];
      const sx = (b[0] - a[0]) / 64, sy = (b[1] - a[1]) / 64;
      const ux = (c[0] - a[0]) / 64, uy = (c[1] - a[1]) / 64;
      ctx.setTransform(sx, sy, ux, uy, a[0], a[1]);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, -6, -6, 76, 76);
      ctx.fillStyle = `rgba(6,10,16,${f.shade})`;
      ctx.fillRect(-6, -6, 76, 76);
    } else {
      ctx.fillStyle = shadeOf(f.colour, f.shade);
      ctx.fill();
      // A soft top light sells the volume on flat colour parts.
      if (f.side === 'top') {
        ctx.fillStyle = 'rgba(255,255,255,.05)';
        ctx.fill();
      }
    }
    ctx.restore();
    if (f.node.id === this.hover && f.node.id !== this.selected) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = 'rgba(139,232,218,.16)';
      ctx.fill();
      ctx.restore();
    }
  }

  drawSelection(ctx, cam, w) {
    const half = mul(w.size, 0.5);
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const c = [half[0] * (i & 1 ? 1 : -1), half[1] * (i & 2 ? 1 : -1), half[2] * (i & 4 ? 1 : -1)];
      pts.push(this.project(add(w.pos, quatRotate(w.quat, c)), cam));
    }
    if (pts.some((p) => !p)) return;
    const edges = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    ctx.save();
    ctx.strokeStyle = 'rgba(139,232,218,.95)';
    ctx.lineWidth = 1.6 * this.dpr;
    ctx.setLineDash([5 * this.dpr, 4 * this.dpr]);
    ctx.beginPath();
    for (const [i, j] of edges) {
      ctx.moveTo(pts[i][0], pts[i][1]);
      ctx.lineTo(pts[j][0], pts[j][1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawGizmo(ctx, cam) {
    const list = this.handles();
    if (!list.length) return;
    const active = this.drag && this.drag.axis !== undefined ? {mode: this.drag.kind, axis: this.drag.axis} : this.hoverHandle;
    ctx.save();
    ctx.lineCap = 'round';
    for (const h of list) {
      const isActive = active && active.axis === h.axis;
      const colour = isActive ? '#ffffff' : h.colour;
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      ctx.lineWidth = (isActive ? 4 : 2.4) * this.dpr;
      if (this.mode === 'rotate' && h.ring.length) {
        ctx.beginPath();
        h.ring.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.stroke();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(h.centre[0], h.centre[1]);
      ctx.lineTo(h.tip[0], h.tip[1]);
      ctx.stroke();
      if (this.mode === 'scale') {
        const s = 4.5 * this.dpr;
        ctx.fillRect(h.tip[0] - s, h.tip[1] - s, s * 2, s * 2);
      } else {
        // Arrow head.
        const ang = Math.atan2(h.tip[1] - h.centre[1], h.tip[0] - h.centre[0]);
        const len = 11 * this.dpr;
        ctx.beginPath();
        ctx.moveTo(h.tip[0], h.tip[1]);
        ctx.lineTo(h.tip[0] - Math.cos(ang - 0.42) * len, h.tip[1] - Math.sin(ang - 0.42) * len);
        ctx.lineTo(h.tip[0] - Math.cos(ang + 0.42) * len, h.tip[1] - Math.sin(ang + 0.42) * len);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.beginPath();
    ctx.arc(list[0].centre[0], list[0].centre[1], 4 * this.dpr, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fill();
    ctx.restore();
  }

  drawHud(ctx) {
    if (!this.scene) return;
    const parts = this.scene.nodes.filter((n) => n.kind === 'part').length;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${11 * this.dpr}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(190,214,240,.6)';
    ctx.textAlign = 'right';
    ctx.fillText(`${parts} part${parts === 1 ? '' : 's'} · t ${this.time.toFixed(2)}s`, this.width * this.dpr - 12 * this.dpr, 18 * this.dpr);
    ctx.restore();
  }
}

/* -- helpers ------------------------------------------------------------ */

function invQuat(q) {
  return [-q[0], -q[1], -q[2], q[3]];
}

const averageCache = new Map();

/** The mean colour of a block texture, used for the thin seam behind faces. */
function averageColour(blockName) {
  if (averageCache.has(blockName)) return averageCache.get(blockName);
  const image = getTexture(blockId(blockName), 'side') || getTexture(blockId(blockName), 'top');
  // Only remember a colour once the texture has actually decoded.
  if (!image || !image.naturalWidth) return '#5a6b7a';
  let colour = '#5a6b7a';
  {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext('2d', {willReadFrequently: true});
    try {
      ctx.drawImage(image, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      colour = `rgb(${r},${g},${b})`;
    } catch { /* a tainted texture just keeps the fallback */ }
  }
  averageCache.set(blockName, colour);
  return colour;
}

function shadeOf(hex, shade) {
  if (!hex) return shadeColour('#8be8da', shade);
  return shadeColour(hex, shade);
}

function segDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((px - x1) * dx + (py - y1) * dy) / len, 0, 1) : 0;
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

/** Slab test of a ray against an oriented box. Returns the entry distance. */
function rayBox(ray, centre, size, quat) {
  const inv = invQuat(quat);
  const o = quatRotate(inv, sub(ray.origin, centre));
  const d = quatRotate(inv, ray.dir);
  const half = mul(size, 0.5);
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-8) {
      if (o[i] < -half[i] || o[i] > half[i]) return null;
      continue;
    }
    const inv2 = 1 / d[i];
    let t1 = (-half[i] - o[i]) * inv2;
    let t2 = (half[i] - o[i]) * inv2;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmax < 0 ? null : Math.max(tmin, 0);
}

// Block names are what the studio stores; the texture manifest is keyed by id.
let nameMap = null;
function blockId(name) {
  if (!nameMap) {
    nameMap = new Map();
    const list = BLOCK_IDS || {};
    for (const [id, n] of Object.entries(list)) {
      if (!nameMap.has(String(n).toLowerCase())) nameMap.set(String(n).toLowerCase(), Number(id));
    }
  }
  const direct = nameMap.get(String(name).toLowerCase());
  if (direct !== undefined) return direct;
  const fallback = BUILTIN_BLOCK_IDS[String(name).toLowerCase()];
  return fallback === undefined ? 1 : fallback;
}

const BUILTIN_BLOCK_IDS = {
  stone: 28, 'grass block': 4, dirt: 2, sand: 5, sandstone: 38, gravel: 7, snow: 8,
  clay: 6, 'maple log': 9, 'pine log': 10, 'maple leaves': 102, glass: 106,
  'coal ore': 40, 'iron ore': 41, 'gold ore': 42, 'diamond ore': 45, magma: 471,
  water: 126, 'white wool': 51, 'red wool': 65, 'blue wool': 62, 'black wool': 66,
  'orange wool': 52, 'lime wool': 56,
};

let BLOCK_IDS = null;
export function useBlockNames(names) {
  BLOCK_IDS = names;
  nameMap = null;
}
