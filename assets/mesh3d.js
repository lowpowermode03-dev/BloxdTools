// A small 3D view for the mesh studios.
//
// Draws Bloxd mesh parts on a Canvas 2D painter: colour boxes, real block
// textures and people, a ground grid, a soft shadow under everything, a
// selection outline, and the orbit / zoom / drag-to-move controls the studios
// need. No WebGL and no dependencies, so it works on phones too.
import {getTexture} from './textures.js';
import {blockByName, resolve, quatRotate} from './mesh-core.js';

const FACES = [
  {n: [0, 1, 0], c: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], shade: 1, t: 'top'},
  {n: [0, 0, -1], c: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], shade: 0.72, t: 'side'},
  {n: [0, 0, 1], c: [[1, 0, 1], [0, 0, 1], [0, 1, 1], [1, 1, 1]], shade: 0.86, t: 'side'},
  {n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.78, t: 'side'},
  {n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.66, t: 'side'},
  {n: [0, -1, 0], c: [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]], shade: 0.5, t: 'top'},
];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;

function shadeHex(hex, amount) {
  const h = (hex || '#8be8da').replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgb(${v.map((n) => Math.round(clamp(n * amount, 0, 255))).join(',')})`;
}

export class MeshView {
  constructor(canvas, handlers = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scene = null;
    this.time = 0;
    this.selected = null;
    this.handlers = handlers;
    this.yaw = 0.72;
    this.pitch = 0.42;
    this.dist = 9;
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.targetDist = 9;
    this.target = [0, 1, 0];
    this.running = false;
    this.drag = null;
    this.hover = null;
    this.resize();
    this.bind();
  }

  setScene(scene) { this.scene = scene; this.draw(); }
  setTime(t) { this.time = t; this.draw(); }
  setSelected(id) { this.selected = id; this.draw(); }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.dpr = dpr;
    this.w = this.canvas.width;
    this.h = this.canvas.height;
    this.draw();
  }

  /** Point the camera at the model and pull back until it fills the view. */
  frameAll() {
    if (!this.scene) return;
    const world = resolve(this.scene, this.time);
    let min = [Infinity, Infinity, Infinity];
    let max = [-Infinity, -Infinity, -Infinity];
    for (const w of world.values()) {
      if (w.node.kind !== 'part') continue;
      const half = Math.max(w.size[0], w.size[1], w.size[2]) * 0.5;
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], w.pos[i] - half);
        max[i] = Math.max(max[i], w.pos[i] + half);
      }
    }
    if (!Number.isFinite(min[0])) { min = [-1, 0, -1]; max = [1, 2, 1]; }
    const centre = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    const radius = Math.max(0.6, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
    this.target = [centre[0], centre[1], centre[2]];
    this.targetDist = Math.min(26, Math.max(2.6, (radius * 1.55) / Math.tan(0.33)));
    this.targetYaw = 0.72;
    this.targetPitch = 0.4;
    this.yaw = this.targetYaw;
    this.pitch = this.targetPitch;
    this.dist = this.targetDist;
    this.draw();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      const ease = 0.24;
      this.yaw = mix(this.yaw, this.targetYaw, ease);
      this.pitch = mix(this.pitch, this.targetPitch, ease);
      this.dist = mix(this.dist, this.targetDist, ease);
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  camera() {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const eye = [
      this.target[0] + Math.sin(this.yaw) * cp * this.dist,
      this.target[1] + sp * this.dist,
      this.target[2] + Math.cos(this.yaw) * cp * this.dist,
    ];
    const forward = norm(sub(this.target, eye));
    const right = norm(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    return {eye, forward, right, up, focal: (this.h * 0.5) / Math.tan(0.33)};
  }

  project(p, cam) {
    const v = sub(p, cam.eye);
    const z = dot(v, cam.forward);
    if (z < 0.05) return null;
    return [
      this.w * 0.5 + (dot(v, cam.right) * cam.focal) / z,
      this.h * 0.5 - (dot(v, cam.up) * cam.focal) / z,
      z,
    ];
  }

  /** A flat point on the ground, for the shadow and the grid. */
  groundShade(x, z, radius) {
    const cam = this.camera();
    const p = this.project([x, 0.01, z], cam);
    if (!p) return;
    const ctx = this.ctx;
    const rx = (radius * cam.focal) / p[2];
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], Math.max(4, rx));
    g.addColorStop(0, 'rgba(0,0,0,.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.scale(1, 0.4);
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(4, rx), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  draw() {
    if (!this.scene) return;
    const ctx = this.ctx;
    const cam = this.camera();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    // Backdrop.
    const bg = ctx.createRadialGradient(this.w * 0.5, this.h * 0.3, 0, this.w * 0.5, this.h * 0.5, Math.max(this.w, this.h) * 0.8);
    bg.addColorStop(0, '#16202c');
    bg.addColorStop(1, '#0b1017');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.w, this.h);
    // A dark floor disc under the grid, so the model sits on something.
    const disc = this.project([this.target[0], 0, this.target[2]], cam);
    if (disc) {
      const rr = (3.4 * cam.focal) / disc[2];
      const fg = ctx.createRadialGradient(disc[0], disc[1], 0, disc[0], disc[1], Math.max(40, rr));
      fg.addColorStop(0, 'rgba(30,44,60,.55)');
      fg.addColorStop(1, 'rgba(11,16,23,0)');
      ctx.fillStyle = fg;
      ctx.save();
      ctx.translate(disc[0], disc[1]);
      ctx.scale(1, 0.36);
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(40, rr), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // The floor: a grid in block units.
    ctx.strokeStyle = 'rgba(120,150,180,.13)';
    ctx.lineWidth = Math.max(1, this.dpr * 0.7);
    for (let i = -8; i <= 8; i++) {
      const a = this.project([i, 0, -8], cam);
      const b = this.project([i, 0, 8], cam);
      const c = this.project([-8, 0, i], cam);
      const d = this.project([8, 0, i], cam);
      if (a && b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
      if (c && d) { ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke(); }
    }

    const world = resolve(this.scene, this.time);
    const parts = [...world.values()].filter((w) => w.node.kind === 'part');
    for (const w of parts) this.groundShade(w.pos[0], w.pos[2], Math.max(w.size[0], w.size[2]) * 0.75);

    const faces = [];
    for (const w of parts) this.pushFaces(faces, w, cam);
    faces.sort((a, b) => b.depth - a.depth);
    for (const f of faces) this.paintFace(f);

    // Selection outline around the part's screen box.
    if (this.selected) {
      const w = world.get(this.selected);
      if (w && w.node.kind === 'part') this.outline(w, cam);
    }
    if (this.hover && this.hover !== this.selected) {
      const w = world.get(this.hover);
      if (w && w.node.kind === 'part') this.outline(w, cam, 'rgba(139,232,218,.4)');
    }
  }

  pushFaces(out, w, cam) {
    const {node, pos, quat, size} = w;
    const type = node.kind === 'part' ? node.type : 'Group';
    if (type === 'Person') {
      // A person is a handful of boxes: head, body, two arms, two legs.
      const s = size[0];
      const pieces = [
        [[0, 0.72, 0], [0.5, 0.5, 0.5], '#d8b08c'],
        [[0, 0.2, 0], [0.5, 0.72, 0.28], '#3c7fbf'],
        [[-0.38, 0.24, 0], [0.18, 0.66, 0.22], '#3c7fbf'],
        [[0.38, 0.24, 0], [0.18, 0.66, 0.22], '#3c7fbf'],
        [[-0.14, -0.5, 0], [0.2, 0.72, 0.22], '#2f3f52'],
        [[0.14, -0.5, 0], [0.2, 0.72, 0.22], '#2f3f52'],
      ];
      for (const [o, sz, colour] of pieces) {
        const centre = [pos[0] + o[0] * s, pos[1] + o[1] * s, pos[2] + o[2] * s];
        this.pushBox(out, {centre, quat, size: [sz[0] * s, sz[1] * s, sz[2] * s], colour, image: null, part: node, key: node.id});
      }
      return;
    }
    const isBlock = type === 'BloxdBlock';
    const entry = isBlock ? blockByName(node.blockName) : null;
    const image = isBlock
      ? {top: getTexture(entry.id, 'top'), side: getTexture(entry.id, 'side')}
      : null;
    const centre = [pos[0], pos[1], pos[2]];
    this.pushBox(out, {centre, quat, size, colour: node.colour, image, part: node, key: node.id, emissive: node.emissive});
  }

  pushBox(out, {centre, quat, size, colour, image, part, key, emissive}) {
    const cam = this.camera();
    for (const f of FACES) {
      const corners = f.c.map((c) => {
        const local = [(c[0] - 0.5) * size[0], (c[1] - 0.5) * size[1], (c[2] - 0.5) * size[2]];
        const turned = quatRotate(quat, local);
        return [centre[0] + turned[0], centre[1] + turned[1], centre[2] + turned[2]];
      });
      const nrm = quatRotate(quat, f.n);
      const faceCentre = corners.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4], [0, 0, 0]);
      if (dot(nrm, sub(cam.eye, faceCentre)) <= 0) continue;
      const pts = corners.map((p) => this.project(p, cam));
      if (pts.some((p) => !p)) continue;
      const depth = pts.reduce((a, p) => a + p[2], 0) / 4;
      out.push({
        pts, depth, shade: f.shade + Math.max(0, dot(nrm, norm([0.4, 0.86, 0.3]))) * 0.22,
        colour, image: image ? (f.t === 'top' ? image.top : image.side) : null,
        part, key, emissive,
      });
    }
  }

  paintFace(f) {
    const ctx = this.ctx;
    const [p0, p1, p2, p3] = f.pts;
    const cx = (p0[0] + p1[0] + p2[0] + p3[0]) / 4;
    const cy = (p0[1] + p1[1] + p2[1] + p3[1]) / 4;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    if (f.image) {
      ctx.save();
      ctx.clip();
      const a = p0, b = p1, c = p3;
      const sx = (b[0] - a[0]) / 64, sy = (b[1] - a[1]) / 64;
      const ux = (c[0] - a[0]) / 64, uy = (c[1] - a[1]) / 64;
      ctx.setTransform(sx, sy, ux, uy, a[0], a[1]);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(f.image, 0, 0, 64, 64);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(0,0,0,${(1 - f.shade).toFixed(2)})`;
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = shadeHex(f.colour, f.shade);
      ctx.fill();
    }
    if (f.emissive) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(8, Math.abs(p1[0] - p0[0])));
      g.addColorStop(0, 'rgba(255,190,110,.30)');
      g.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = `rgba(6,10,16,${f.image ? 0.35 : 0.5})`;
    ctx.lineWidth = Math.max(0.6, this.dpr * 0.6);
    ctx.stroke();
    ctx.restore();
  }

  outline(w, cam, colour = '#8be8da') {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const local = [
        (i & 1 ? 0.5 : -0.5) * w.size[0],
        (i & 2 ? 0.5 : -0.5) * w.size[1],
        (i & 4 ? 0.5 : -0.5) * w.size[2],
      ];
      const t = quatRotate(w.quat, local);
      const p = this.project([w.pos[0] + t[0], w.pos[1] + t[1], w.pos[2] + t[2]], cam);
      if (p) pts.push(p);
    }
    if (pts.length < 8) return;
    const edges = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1, this.dpr);
    ctx.beginPath();
    for (const [a, b] of edges) {
      ctx.moveTo(pts[a][0], pts[a][1]);
      ctx.lineTo(pts[b][0], pts[b][1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Which part is under this screen point, if any. */
  pick(clientX, clientY) {
    if (!this.scene) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * this.dpr;
    const y = (clientY - rect.top) * this.dpr;
    const cam = this.camera();
    const world = resolve(this.scene, this.time);
    let best = null;
    for (const w of world.values()) {
      if (w.node.kind !== 'part') continue;
      const centre = this.project(w.pos, cam);
      if (!centre) continue;
      const edge = this.project([w.pos[0] + w.size[0] * 0.6, w.pos[1], w.pos[2]], cam);
      const radius = edge ? Math.max(10 * this.dpr, Math.hypot(edge[0] - centre[0], edge[1] - centre[1])) : 20 * this.dpr;
      const d = Math.hypot(x - centre[0], y - centre[1]);
      if (d < radius && (!best || centre[2] < best.z)) best = {node: w.node, z: centre[2]};
    }
    return best ? best.node : null;
  }

  bind() {
    const c = this.canvas;
    let last = null;
    c.addEventListener('pointerdown', (e) => {
      const node = this.pick(e.clientX, e.clientY);
      c.setPointerCapture?.(e.pointerId);
      last = {x: e.clientX, y: e.clientY};
      if (node) {
        this.handlers.onSelect?.(node.id);
        this.drag = {node, x: e.clientX, y: e.clientY, shift: e.shiftKey};
      } else {
        this.drag = {orbit: true, x: e.clientX, y: e.clientY};
        this.handlers.onBackground?.();
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!last) {
        const node = this.pick(e.clientX, e.clientY);
        if (node?.id !== this.hover) { this.hover = node?.id || null; this.draw(); }
        return;
      }
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = {x: e.clientX, y: e.clientY};
      if (this.drag?.orbit) {
        this.targetYaw -= dx * 0.01;
        this.targetPitch = clamp(this.targetPitch + dy * 0.008, -0.2, 1.32);
      } else if (this.drag?.node) {
        this.handlers.onDrag?.(this.drag.node.id, dx, dy, e.shiftKey || this.drag.shift);
      }
    });
    const end = () => { last = null; this.drag = null; };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => { end(); if (this.hover) { this.hover = null; this.draw(); } });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.targetDist = clamp(this.targetDist * (1 + Math.sign(e.deltaY) * 0.08), 2.4, 26);
    }, {passive: false});
  }
}
