/* Orthographic orbit camera for the voxel studio — pure math, no DOM. */

const DEG = Math.PI / 180;

/**
 * Create a camera.
 * @param {{ yaw?: number, pitch?: number, zoom?: number,
 *           target?: [number,number,number] }} opts
 *   yaw   — degrees around Y (0 = looking along -Z)
 *   pitch — degrees downward (0 = horizon, 60 = typical isometric)
 *   zoom  — pixels per world unit
 */
export function makeCamera(opts = {}) {
  return {
    yaw: opts.yaw ?? 35,
    pitch: opts.pitch ?? 32,
    zoom: opts.zoom ?? 22,
    target: opts.target ?? [0, 0, 0],
  };
}

/** World → screen. Returns { sx, sy, depth } (depth: bigger = closer). */
export function project(cam, p, view) {
  const yaw = cam.yaw * DEG;
  const pitch = cam.pitch * DEG;
  const dx = p[0] - cam.target[0];
  const dy = p[1] - cam.target[1];
  const dz = p[2] - cam.target[2];

  // yaw around Y
  const x1 = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const z1 = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  // pitch around X
  const y2 = dy * Math.cos(pitch) - z1 * Math.sin(pitch);
  const z2 = dy * Math.sin(pitch) + z1 * Math.cos(pitch);

  return {
    sx: view.cx + x1 * cam.zoom,
    sy: view.cy - y2 * cam.zoom,
    depth: z2,
  };
}

/** Screen → world position on the horizontal plane y = planeY (orthographic). */
export function unproject(cam, sx, sy, planeY, view) {
  const yaw = cam.yaw * DEG;
  const pitch = cam.pitch * DEG;

  // camera-space coordinates of the click (z2 chosen so the point sits on
  // the plane after inverse rotation)
  const x1 = (sx - view.cx) / cam.zoom;
  const y2 = -(sy - view.cy) / cam.zoom;

  // inverse pitch (rotate by -pitch around X): y = y2*cos + z2*... , solve
  // for z1 first using the plane constraint after inverse yaw.
  //
  // forward:  y2 = dy*cos(p) - z1*sin(p)
  //           z2 = dy*sin(p) + z1*cos(p)
  // inverse:  dy = y2*cos(p) + z2*sin(p)
  //           z1 = -y2*sin(p) + z2*cos(p)
  //
  // dy = planeY - target.y is known → z2 from the first inverse equation.
  const dy = planeY - cam.target[1];
  const z2 = (dy - y2 * Math.cos(pitch)) / Math.sin(pitch);
  const z1 = -y2 * Math.sin(pitch) + z2 * Math.cos(pitch);

  // inverse yaw: dx = x1*cos + z1*sin ; dz = -x1*sin + z1*cos
  const dx = x1 * Math.cos(yaw) + z1 * Math.sin(yaw);
  const dz = -x1 * Math.sin(yaw) + z1 * Math.cos(yaw);

  return [cam.target[0] + dx, planeY, cam.target[2] + dz];
}

/** Rotate a direction (used for face visibility) — no translation. */
export function rotateDir(cam, d) {
  const yaw = cam.yaw * DEG;
  const pitch = cam.pitch * DEG;
  const x1 = d[0] * Math.cos(yaw) - d[2] * Math.sin(yaw);
  const z1 = d[0] * Math.sin(yaw) + d[2] * Math.cos(yaw);
  const y2 = d[1] * Math.cos(pitch) - z1 * Math.sin(pitch);
  const z2 = d[1] * Math.sin(pitch) + z1 * Math.cos(pitch);
  return [x1, y2, z2];
}
