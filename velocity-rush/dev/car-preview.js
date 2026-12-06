// Entwicklungs-Vorschau: drei Autos im Studio (für Screenshots)
import { PerspectiveCamera, Vector3 } from 'three';
import { createRenderer, makeStudio } from '../src/render/environment.js';
import { createCarModel } from '../src/render/carModel.js';
import { VEHICLES } from '../src/vehicles/presets.js';

const canvas = document.getElementById('c');
const renderer = createRenderer(canvas, 'high');
renderer.setSize(1600, 900, false);
const { scene } = makeStudio(renderer);
const params = new URLSearchParams(location.search);
const view = params.get('view') || 'front';
VEHICLES.forEach((def, i) => {
  const car = createCarModel(def);
  car.group.position.set((i - 1) * 3.0, -def.geometry.groundY, 0);
  car.group.rotation.y = view === 'side' ? Math.PI / 2 : view === 'rear' ? Math.PI * 0.8 : Math.PI * 0.18;
  for (const w of car.wheels) w.steer.rotation.y = w.def.axle === 0 ? 0.25 : 0;
  scene.add(car.group);
});
const cam = new PerspectiveCamera(32, 16 / 9, 0.1, 200);
cam.position.set(view === 'top' ? 0 : 0, view === 'top' ? 16 : 3.2, view === 'top' ? 0.01 : 13);
cam.lookAt(new Vector3(0, 0.5, 0));
renderer.render(scene, cam);
window.done = true;
