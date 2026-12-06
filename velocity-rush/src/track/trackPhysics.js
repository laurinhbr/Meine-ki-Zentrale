/**
 * Überträgt die generierten Streckendaten in die Physikwelt (Rapier-Collider).
 */
const SURFACE_OF = {
  asphalt: 'asphalt',
  kerb: 'kerb',
  gravel: 'gravel',
  grass: 'grass',
  embankment: 'grass',
};

export function addGroundPlane(physics, surface = 'grass', size = 4000) {
  const R = physics.R;
  return physics.addStatic(R.ColliderDesc.cuboid(size, 1, size).setTranslation(0, -1, 0), surface);
}

export function addTrackToPhysics(physics, track) {
  const R = physics.R;
  addGroundPlane(physics, 'grass');
  for (const [id, buf] of Object.entries(track.surfaces)) {
    if (!buf.indices.length) continue;
    physics.addTrimesh(new Float32Array(buf.positions), new Uint32Array(buf.indices), SURFACE_OF[id] || 'asphalt');
  }
  for (const k of track.kickers) {
    physics.addTrimesh(new Float32Array(k.positions), new Uint32Array(k.indices), 'asphalt');
  }
  for (const b of track.barriers) {
    const desc = R.ColliderDesc.cuboid(b.thickness / 2, b.height / 2, b.length / 2)
      .setTranslation(b.pos.x, b.pos.y + b.height / 2 - 0.1, b.pos.z)
      .setRotation(yawQuat(b.yaw));
    physics.addStatic(desc, 'asphalt', { drivable: false, friction: b.type === 'tires' ? 0.9 : 0.35 });
  }
}

export function yawQuat(yaw) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
