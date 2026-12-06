import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const DANCER_MODEL = {
  url: null, // A same-origin GLB, for example '/winter-dancer.glb'.
  clip: null, // Exact name of an in-place dance clip, or the first clip.
  height: 1.30
};

// Story acts on the horizontal progress p: bare tree, dressing, children run in,
// garland, garland leaves for the page, round dance from above and the side, hand-off.
export const ACTS = [0, .12, .28, .42, .55, .78, .92, 1];

const TAU = Math.PI * 2;
const clamp = x => Math.max(0, Math.min(1, x));
const lerp = T.MathUtils.lerp;
// power2.inOut
const ease = x => x < .5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
const phase = (p, start, end) => ease(clamp((p - start) / (end - start)));
const linear = (p, start, end) => clamp((p - start) / (end - start));
// Back-out scale-in and a short flash used when an ornament appears.
const popIn = x => x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
const flash = x => x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x) ** 2;
const rand = i => T.MathUtils.euclideanModulo(Math.sin(i * 72.63 + 311.7) * 83162.759, 1);
const timber = y => Math.max(.04, 2.39 * Math.pow(Math.max(0, 1 - y / 6.30), .87));
const painted = (color, options) => new T.MeshStandardMaterial({ color, roughness: .84, ...options });
const place = (parent, geometry, material, x = 0, y = 0, z = 0) => {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
};
const dummy = new T.Object3D();
const axis = new T.Vector3(0, 1, 0);
const direction = new T.Vector3();
// Warm white, red and gold, as on an old-fashioned string of lights.
const lanternColors = ['#fff0d2', '#ff4a36', '#ffbf57'].map(value => new T.Color(value));

// Progress, orbit angle in radians, distance from the tree, camera height, height of the look-at point.
export const CAMERA_KEYS = [
  [0, -.42, 10.6, 3.20, 2.50],   // I: slow orbit around the bare tree
  [.12, .02, 9.90, 3.40, 2.50],
  [.28, .38, 9.20, 3.60, 2.60],  // II: dressed
  [.42, .70, 10.4, 3.90, 2.00],  // III: wide enough to see the children arrive
  [.55, 1.02, 9.30, 4.40, 2.60], // IV: garland lit
  [.70, 1.30, 9.60, 5.20, 2.70], // V: garland peels away
  [.78, 1.50, 8.60, 7.40, 1.60],
  [.85, 1.80, 1.50, 15.2, .40],  // VI: round dance from above
  [.92, 2.45, 4.70, 1.20, 1.00], // VI: eye level, close
  [1, 2.80, 4.30, 1.30, 1.10]    // VII: drift while the poster takes over
];
const focus = new T.Vector3(0, 2.32, 0);

function moveCamera(camera, p, idleAngle = 0) {
  const i = CAMERA_KEYS.findIndex((key, index) => index > 0 && p <= key[0]);
  const [a, b] = i < 0 ? CAMERA_KEYS.slice(-2) : [CAMERA_KEYS[i - 1], CAMERA_KEYS[i]];
  const u = phase(p, a[0], b[0]);
  const angle = lerp(a[1], b[1], u) + idleAngle * (1 - phase(p, 0, ACTS[1]));
  // Pull back and tilt down from the topper before the original dressing cue.
  const reveal = phase(p, 0, ACTS[1]);
  const openingRadius = camera.aspect < .83 ? 4.9 : 4.35;
  const radius = lerp(openingRadius, lerp(a[2], b[2], u), reveal);
  const height = lerp(6.37, lerp(a[3], b[3], u), reveal);
  camera.position.set(Math.sin(angle) * radius, height, Math.cos(angle) * radius);
  focus.y = lerp(6.22, lerp(a[4] ?? 2.32, b[4] ?? 2.32, u), reveal);
  camera.lookAt(focus);
}

// Height of the snow surface built in forest(), in world coordinates.
function groundY(x, z) {
  const r = Math.hypot(x, z);
  return phase(r, 3.7, 11) * (.90 + Math.sin(x * .23 - z * .27) * .48 + Math.cos(-z * .52 - x * .18) * .25) - .045;
}

// Adds a per-instance "pop" glow to an instanced standard/physical material.
function glowing(material, geometry, count, strength = 2.4) {
  const attribute = new T.InstancedBufferAttribute(new Float32Array(count), 1);
  attribute.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('pop', attribute);
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float pop;\nvarying float vPop;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPop = pop;');
    shader.fragmentShader = 'varying float vPop;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vPop * ' + strength.toFixed(2) + ';');
  };
  material.customProgramCacheKey = () => 'pop' + strength;
  return attribute;
}

function disposeGraph(root) {
  const objects = new Set();
  const bitmaps = new Set();
  root.traverse(object => {
    if (object.geometry) objects.add(object.geometry);
    if (object.isInstancedMesh) objects.add(object);
    if (object.skeleton) objects.add(object.skeleton);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (!material) continue;
      objects.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) objects.add(value);
    }
  });
  for (const object of objects) {
    object.dispose();
    const data = object.isTexture && object.source?.data;
    if (data && typeof data.close === 'function') bitmaps.add(data);
  }
  for (const bitmap of bitmaps) bitmap.close();
}

function twigs(scene, clock, lite) {
  const data = [];
  const triangle = (a, b, c) => data.push(...a, ...b, ...c);
  for (let i = 0; i < 34; i++) {
    const x = .04 + i / 35;
    const a = i * 2.39996;
    const r = (.23 * (1 - x) + .045) * (.56 + rand(i * 3) * .52);
    const y = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const tip = [x + .15 + rand(i) * .088, y, z];
    triangle([x, .010, -.012], [x - .036, -.008, .016], tip);
    triangle([x, -.015, 0], [x - .037, .013, .006], tip);
    triangle([x, .012, .010], [x - .041, -.014, -.010], tip);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(data, 3));
  geometry.computeVertexNormals();
  const needles = painted('#ffffff', { side: T.DoubleSide });
  needles.onBeforeCompile = shader => {
    shader.uniforms.wind = clock;
    shader.vertexShader = 'uniform float wind;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntransformed.y += sin(wind * 1.15 + instanceMatrix[3].y * 2.1 + instanceMatrix[3].x * 4.0) * position.x * position.x * 0.035;');
  };
  const layers = lite ? 34 : 52;
  const columns = lite ? 16 : 27;
  const branches = new T.InstancedMesh(geometry, needles, layers * columns);
  const boughGeometry = new T.SphereGeometry(1, 10, 7);
  const points = boughGeometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const along = (points.getX(i) + 1) * .5;
    const bend = .11 * Math.sin(along * Math.PI) - .17 * along ** 2;
    points.setXYZ(i, along, points.getY(i) * (.18 - .08 * along) + bend,
      points.getZ(i) * (.29 - .17 * along));
  }
  boughGeometry.computeVertexNormals();
  const boughs = new T.InstancedMesh(boughGeometry, painted('white'), Math.ceil(layers * columns / 2));
  const frost = new T.InstancedMesh(boughGeometry, painted('white', { roughness: .65 }), Math.ceil(layers * columns / 3));
  const barkColors = ['#17645a', '#258879', '#13726a', '#4a92a7', '#456387'];
  const frostColors = ['#a9e5ea', '#bfc3f9', '#77ccd9', '#e6bbf6'];
  const color = new T.Color();
  for (let i = 0; i < branches.count; i++) {
    const layer = Math.floor(i / columns);
    const y = .82 + layer / (layers - 1) * 5.21;
    const a = TAU * (i % columns) / columns + layer * 1.34 + (rand(i * 5) - .5) * .24;
    const scallop = .91 + Math.sin(layer * .91) * .105;
    const r = timber(y) * scallop * (.84 + rand(i * 20) * .25);
    const root = timber(y) * (rand(i * 7) * .23);
    dummy.position.set(Math.cos(a) * root, y + (rand(i * 12) - .5) * .12, Math.sin(a) * root);
    dummy.rotation.set(0, -a, lerp(-.39, .29, rand(i * 11)), 'YXZ');
    dummy.scale.set(r, .48 + r * .22, .67 + r * .20);
    dummy.updateMatrix();
    branches.setMatrixAt(i, dummy.matrix);
    color.set(barkColors[(layer + i) % barkColors.length]).multiplyScalar(.73 + rand(i * 17) * .48);
    branches.setColorAt(i, color);
    if (i % 2 === 0) {
      boughs.setColorAt(i / 2, color.multiplyScalar(.80));
      boughs.setMatrixAt(i / 2, dummy.matrix);
    }
    if (i % 3 === 0) {
      dummy.position.y += .078 + r * .025;
      dummy.scale.multiply(new T.Vector3(.94, .67, .89));
      dummy.updateMatrix();
      frost.setMatrixAt(i / 3, dummy.matrix);
      frost.setColorAt(i / 3, color.set(frostColors[(i / 3 + layer) % frostColors.length]));
    }
  }
  branches.receiveShadow = !lite;
  boughs.castShadow = !lite;
  frost.receiveShadow = !lite;
  scene.add(boughs, branches, frost);
  place(scene, new T.CylinderGeometry(.027, .20, 5.88, 14), painted('#634155'), 0, 2.91).castShadow = true;
}

function nightSky(scene, clock, lite) {
  const sky = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: { seconds: clock },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform float seconds;
      float curtain(vec3 d, float shift, float speed) {
        float a = atan(d.z, d.x);
        float ridge = .29 + shift + .085 * sin(3.0 * a + shift * 6.5) +
          .028 * sin(8.0 * a + seconds * speed);
        float r = d.y - ridge;
        float ribs = .72 + .19 * sin(a * 57.0 + sin(a * 12.0) * 2.4);
        return exp(-abs(r) * (r < 0.0 ? 39.0 : 13.0)) * ribs *
          (.58 + .42 * sin(a * 2.0 + shift * 15.0));
      }
      void main() {
        vec3 d = normalize(ray);
        vec3 color = mix(vec3(.079,.082,.155),vec3(.015,.027,.109),smoothstep(0.0,.72,d.y));
        color += vec3(.007,.31,.25) * curtain(d,.020,.15) * .74;
        color += vec3(.197,.041,.35) * curtain(d,.132,.12) * .68;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const dome = place(scene, new T.SphereGeometry(77, 28, 17), sky);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  const stars = [];
  for (let i = 0; i < (lite ? 120 : 470); i++) {
    const angle = TAU * rand(i * 18 + 2), y = .14 + .84 * rand(i * 13 + 23);
    const radius = Math.sqrt(1 - y * y) * 66;
    stars.push(Math.cos(angle) * radius, y * 66, Math.sin(angle) * radius);
  }
  const glitter = new T.BufferGeometry();
  glitter.setAttribute('position', new T.Float32BufferAttribute(stars, 3));
  scene.add(new T.Points(glitter, new T.PointsMaterial({
    color: '#d6bfff', size: .119, fog: false, opacity: .85, transparent: true, depthWrite: false
  })));
}

// Bake small rigid details into a single draw per moving part.
function coloredPart(source, scale, position, tint, rotation = [0, 0, 0]) {
  const g = source.clone();
  g.scale(...scale);
  g.rotateX(rotation[0]); g.rotateY(rotation[1]); g.rotateZ(rotation[2]);
  g.translate(...position);
  const rgb = new T.Color(tint);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
  g.setAttribute('color', new T.BufferAttribute(colors, 3));
  return g;
}

function forest(scene, lite) {
  const textureSize = 128;
  const pixels = new Uint8Array(textureSize ** 2);
  for (let i = 0; i < pixels.length; i++) pixels[i] = 105 + 94 * rand(i);
  const powder = new T.DataTexture(pixels, textureSize, textureSize, T.RedFormat);
  powder.wrapS = powder.wrapT = T.RepeatWrapping;
  powder.repeat.set(61, 61);
  powder.magFilter = T.LinearFilter;
  powder.minFilter = T.LinearMipmapLinearFilter;
  powder.generateMipmaps = true;
  powder.needsUpdate = true;
  const terrain = new T.PlaneGeometry(132, 132, 104, 104);
  const points = terrain.attributes.position;
  const tints = [];
  const ice = new T.Color('#7b86c9'), snow = new T.Color('#bfdafa');
  const color = new T.Color();
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), z = points.getY(i), r = Math.hypot(x, z);
    const hills = phase(r, 3.7, 11) * (.90 + Math.sin(x * .23 + z * .27) * .48 + Math.cos(z * .52 - x * .18) * .25);
    points.setZ(i, hills);
    color.copy(ice).lerp(snow, .28 + .42 * rand(i * 17) + .21 * Math.cos(x * .36 + z * .27));
    tints.push(color.r, color.g, color.b);
  }
  terrain.setAttribute('color', new T.Float32BufferAttribute(tints, 3));
  terrain.computeVertexNormals();
  const ground = place(scene, terrain, painted('white', { vertexColors: true, bumpMap: powder, bumpScale: .23 }), 0, -.045);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = !lite;
  // Each crown has open spaces between whorls and snow on the upper boughs.
  const firs = [];
  for (let variant = 0; variant < 4; variant++) {
    const positions = [], colors = [];
    function triangle(a, b, c, tint) {
      positions.push(...a, ...b, ...c);
      const tone = new T.Color(tint);
      for (let n = 0; n < 3; n++) colors.push(tone.r, tone.g, tone.b);
    }
    for (let tier = 0; tier < 10; tier++) {
      const y = .12 + tier * .087;
      const branches = 10 - Math.floor(tier / 2);
      for (let j = 0; j < branches; j++) {
        const seed = variant * 133 + tier * 37 + j;
        const angle = TAU * j / branches + tier * 2.399 + .21 * rand(seed);
        const radius = .31 * (1 - y) * (.79 + .35 * rand(seed + 7));
        const at = (r, h, yaw) => [r * Math.cos(yaw), h, r * Math.sin(yaw)];
        const tip = at(radius, y - .045, angle);
        const ridge = at(radius * .62, y + .045, angle);
        const left = at(radius * .61, y - .018, angle - .40);
        const right = at(radius * .64, y - .020, angle + .40);
        const base = at(0, Math.min(1, y + .13), angle);
        const frost = rand(seed + 2) > .36 ? '#a9c0cc' : '#77969c';
        triangle(base, left, ridge, frost);
        triangle(base, ridge, right, frost);
        triangle(ridge, left, tip, '#436869');
        triangle(ridge, tip, right, '#355659');
        triangle(base, right, tip, '#203e41');
        triangle(base, tip, left, '#29474b');
      }
    }
    const crown = new T.BufferGeometry();
    crown.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    crown.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    crown.computeVertexNormals();
    firs.push(new T.InstancedMesh(crown, painted('white', { vertexColors: true, side: T.DoubleSide }), lite ? 19 : 35));
  }
  const trunks = new T.InstancedMesh(new T.CylinderGeometry(.026, .039, .65, 6), painted('#453b37'), firs.length * firs[0].count);
  const cabins = [[-7.7,-9,1.2],[-12,-13,.9],[9.4,-12,1.05],[-13,3,1.15],[-12,10,.94],[1,17,1.12]];
  firs.forEach((mesh, v) => {
    for (let j = 0; j < mesh.count; j++) {
      const id = j * 4 + v;
      const angle = rand(id * 17) * TAU;
      let radius = 13.3 + rand(id * 31) * 34;
      let x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
      if (cabins.some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 3.4)) {
        radius += 8;
        x = Math.cos(angle) * radius; z = Math.sin(angle) * radius;
      }
      const h = 3.3 + rand(id * 27) * 6;
      const base = groundY(x, z) - .09;
      dummy.rotation.set(0, angle * 3, 0);
      dummy.scale.setScalar(h);
      dummy.position.set(x, base, z);
      dummy.updateMatrix();
      mesh.setMatrixAt(j, dummy.matrix);
      dummy.position.y += .31 * h;
      dummy.updateMatrix();
      trunks.setMatrixAt(id, dummy.matrix);
    }
    scene.add(mesh);
  });
  scene.add(trunks);

  const box = new T.BoxGeometry();
  const finish = painted('white', { vertexColors: true });
  const lit = new T.MeshBasicMaterial({color: new T.Color('#ffd191').multiplyScalar(2.15)});
  cabins.forEach(([x,z,scale], i) => {
    const cabin = new T.Group();
    cabin.position.set(x, groundY(x,z) - .12, z);
    cabin.rotation.y = Math.atan2(-x, -z) + .24;
    cabin.scale.setScalar(scale);
    scene.add(cabin);
    const parts = [];
    const wall = i % 2 ? '#785048' : '#795d48';
    const board = (dims, pos, color, tilt = 0) => parts.push(coloredPart(box, dims, pos, color, [0, 0, tilt]));
    board([2.46,1.52,1.94], [0,.75,0], wall);
    for (let j = 0; j < 11; j++) {
      const width = 2.50 - Math.max(0,j-7)*.48;
      board([width,.166,1.98], [0,.10+j*.196,0], j%2 ? wall : '#684a3e');
    }
    for (const side of [-1,1]) {
      const tilt = -side * .55;
      board([1.81,.16,2.47], [side*.73,1.87,0], '#4b413d', tilt);
      board([1.84,.15,2.51], [side*.73,1.99,0], '#c7d6df', tilt);
      board([.54,.65,.09], [side*.77,.80,1.015], '#423531');
      const pane = place(cabin, box, lit, side*.77,.80,1.073);
      pane.scale.set(.45,.55,.035);
      board([.043,.55,.05],[side*.77,.80,1.10],'#503c32');
      board([.45,.04,.05],[side*.77,.83,1.10],'#503c32');
      board([.64,.055,.16],[side*.77,.48,1.075],'#c0cfd4');
    }
    board([.55,1.05,.09],[0,.52,1.015],'#423d37');
    board([.36,.87,.37],[.72,2.17,-.50],'#80594c');
    board([.44,.09,.45],[.72,2.62,-.50],'#d2dde1');
    cabin.add(new T.Mesh(mergeGeometries(parts), finish));
    parts.forEach(g => g.dispose());
  });

}

function ornaments(scene, lite) {
  // Act II: baubles appear from the bottom up, followed by icicles and gifts.
  const glass = new T.MeshPhysicalMaterial({ color: 'white', metalness: .48, roughness: .22, clearcoat: 1, clearcoatRoughness: .18 });
  const ballGeometry = new T.SphereGeometry(.153, 15, 10);
  const balls = new T.InstancedMesh(ballGeometry, glass, lite ? 31 : 62);
  const ballGlow = glowing(glass, ballGeometry, balls.count);
  // Gold, red, frosted lilac and clear glass.
  const baubles = ['#e2a948', '#a8261f', '#b9a6d9', '#dbe8ee'];
  const ballSeeds = [];
  for (let i = 0; i < balls.count; i++) {
    const a = TAU * rand(i * 19);
    const y = 1.11 + 4.54 * rand(i * 71 + 3);
    const r = timber(y) * (1.03 + .13 * rand(i * 11));
    ballSeeds.push({ position: new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), size: .53 + .69 * rand(i * 23) });
    balls.setColorAt(i, new T.Color(baubles[i % baubles.length]));
  }
  // Order of appearance: lowest first, with a little jitter so rows do not pop in unison.
  const ballOrder = ballSeeds.map((seed, i) => ({ i, key: seed.position.y + rand(i * 41) * .8 }))
    .sort((a, b) => a.key - b.key);
  ballOrder.forEach(({ i }, rank) => { ballSeeds[i].start = .125 + .085 * rank / ballOrder.length; });
  balls.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(balls);
  const shape = new T.Shape();
  const outline = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + Math.PI * i / 5;
    const r = i % 2 ? .18 : .44;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    outline.push([x, y]);
    if (!i) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const starGlow = lite ? 1.05 : 2.75;
  const starMaterial = new T.MeshPhysicalMaterial({
    color: '#d99c55', metalness: .72, roughness: .31, clearcoat: .30,
    emissive: '#dd7433', emissiveIntensity: .12
  });
  const star = place(scene, new T.ExtrudeGeometry(shape, {
    depth: .093, bevelEnabled: true, bevelSize: .019, bevelThickness: .020, bevelSegments: 2
  }), starMaterial, 0, 6.37);
  const face = new T.BufferGeometry();
  const facets = outline.flatMap(([x, y], i) => {
    const [nextX, nextY] = outline[(i + 1) % outline.length];
    return [0, 0, .23, x, y, .115, nextX, nextY, .115];
  });
  face.setAttribute('position', new T.Float32BufferAttribute(facets, 3));
  face.computeVertexNormals();
  place(star, face, starMaterial);
  const icicleMaterial = new T.MeshPhysicalMaterial({
    color: '#b9c6ee', metalness: .32, roughness: .21, clearcoat: 1, emissive: '#3b8a8c', emissiveIntensity: .35
  });
  const icicleGeometry = new T.OctahedronGeometry(.13);
  const crystals = new T.InstancedMesh(icicleGeometry, icicleMaterial, lite ? 10 : 22);
  const crystalGlow = glowing(icicleMaterial, icicleGeometry, crystals.count, 1.8);
  const crystalSeeds = [];
  for (let i = 0; i < crystals.count; i++) {
    const a = TAU * rand(i * 5.7 + 11), y = 1.3 + rand(i * 23 + 7) * 4.46, r = timber(y) * 1.03;
    crystalSeeds.push({
      position: new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r),
      rotation: new T.Euler(.09, a, .15),
      scale: new T.Vector3(.65, 1.55 + rand(i) * .6, .59),
      start: .165 + .06 * rand(i * 13 + 5)
    });
  }
  crystals.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(crystals);
  // Gifts under the lowest boughs: red, teal and lilac paper with a gold ribbon.
  const papers = ['#9a302a', '#2f6f71', '#6d5a92'].map(color => painted(color, { roughness: .67 }));
  const ribbon = painted('#f0c97a', { metalness: .37, roughness: .33, emissive: '#f0c97a', emissiveIntensity: 0 });
  const gifts = [[-.85,.98,.83],[.21,1.61,1.12],[1.27,.86,.71],[-1.13,-.41,.92],[.98,-.92,.78]].map(([x, z, ratio], i) => {
    const box = new T.Group();
    box.position.set(x, .21 * ratio, z);
    box.rotation.y = x;
    place(box, new T.BoxGeometry(.51,.42,.48), papers[i % papers.length]);
    place(box, new T.BoxGeometry(.516,.057,.488), ribbon, 0,.045);
    place(box, new T.BoxGeometry(.068,.43,.488), ribbon);
    box.traverse(node => { if (node.isMesh) node.castShadow = node.receiveShadow = !lite; });
    box.visible = false;
    scene.add(box);
    return { box, ratio, start: .212 + i * .009 };
  });
  let last = -1;

  return {
    star,
    update(p) {
      if (p === last) return;
      last = p;
      ballSeeds.forEach(({ position, size, start }, i) => {
        const u = linear(p, start, start + .03);
        dummy.position.copy(position);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(size * popIn(u));
        dummy.updateMatrix();
        balls.setMatrixAt(i, dummy.matrix);
        ballGlow.array[i] = flash(u) + .08 * u;
      });
      balls.instanceMatrix.needsUpdate = ballGlow.needsUpdate = true;
      crystalSeeds.forEach(({ position, rotation, scale, start }, i) => {
        const u = linear(p, start, start + .03);
        dummy.position.copy(position);
        dummy.rotation.copy(rotation);
        dummy.scale.copy(scale).multiplyScalar(popIn(u));
        dummy.updateMatrix();
        crystals.setMatrixAt(i, dummy.matrix);
        crystalGlow.array[i] = flash(u);
      });
      crystals.instanceMatrix.needsUpdate = crystalGlow.needsUpdate = true;
      let shine = 0;
      for (const { box, ratio, start } of gifts) {
        const u = linear(p, start, start + .03);
        box.visible = u > 0;
        box.scale.setScalar(ratio * Math.max(.001, popIn(u)));
        shine = Math.max(shine, flash(u));
      }
      ribbon.emissiveIntensity = .12 + shine * 1.6;
      const s = linear(p, .25, .278);
      star.scale.setScalar(lerp(.73, 1, phase(p, 0, ACTS[1])) + .09 * flash(s));
      starMaterial.emissiveIntensity = starGlow * lerp(.19, .75, s) + flash(s) * 2;
    }
  };
}

function span(transform, a, b, radialScale = 1) {
  transform.position.copy(a).lerp(b, .5);
  direction.subVectors(b, a);
  const length = direction.length();
  if (length > 1e-6) transform.quaternion.setFromUnitVectors(axis, direction.multiplyScalar(1 / length));
  transform.scale.set(radialScale, Math.max(.0001, length), radialScale);
  transform.updateMatrix();
}

const GARLAND_HEIGHT = .155;
// Act V: node 0 is the top of the spiral, so the peel runs from the top down.
const garlandStart = along => .55 + .17 * along;
const PEEL_LENGTH = .06;
// Act IV: the cable climbs from the bottom (along = 1) and the lamps follow it.
const GROW = [.42, .505];
const lampStart = along => .44 + .10 * (1 - along);

function sampleSpiral(count) {
  const path = Array.from({ length: count * 8 + 1 }, (_, i) => {
    const along = i / (count * 8);
    const angle = TAU * (3.94 - 3.74 * along);
    const y = 5.78 - 4.94 * along;
    const radius = timber(y) * 1.09 + .05;
    return { angle, y, radius, point: new T.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius) };
  });
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + path[i - 1].point.distanceTo(path[i].point));
  const step = lengths.at(-1) / count;
  let j = 1;
  const spiral = Array.from({ length: count + 1 }, (_, i) => {
    while (j < path.length - 1 && lengths[j] < i * step) j++;
    const a = path[j - 1], b = path[j];
    const t = (i * step - lengths[j - 1]) / (lengths[j] - lengths[j - 1]);
    return { angle: lerp(a.angle, b.angle, t), y: lerp(a.y, b.y, t), radius: lerp(a.radius, b.radius, t) };
  });
  return { spiral, step };
}

function follow(out, pivot, step, vector) {
  vector.subVectors(out, pivot);
  if (vector.lengthSq() < 1e-10) vector.set(-1, 0, 0);
  out.copy(pivot).addScaledVector(vector, step / vector.length());
}

function garland(lite) {
  const count = lite ? 82 : 150;
  const { spiral, step } = sampleSpiral(count);
  const points = spiral.map(() => new T.Vector3());
  const pagePoints = spiral.map(() => new T.Vector3());
  const release = new Float32Array(count + 1);
  const tension = new Float32Array(count + 1);
  const shown = new Float32Array(count + 1);
  const lit = new Float32Array(count + 1);
  const pageShown = new Float32Array(count + 2);
  const pageLit = new Float32Array(count + 2);
  const group = new T.Group();
  const cable = new T.InstancedMesh(new T.CylinderGeometry(.017, .017, 1, 7), painted('#786154'), count);
  const bulbs = new T.InstancedMesh(new T.SphereGeometry(.049, 10, 8), new T.MeshBasicMaterial({ toneMapped: false }), count + 1);
  const halo = lite ? null : new T.InstancedMesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      varying vec2 st;
      varying vec3 tint;
      void main() {
        st = uv * 2.0 - 1.0;
        tint = instanceColor;
        vec4 center = modelViewMatrix * instanceMatrix[3];
        center.xy += position.xy * length(instanceMatrix[0].xyz) * 0.19;
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: `
      varying vec2 st;
      varying vec3 tint;
      void main() {
        float radius = length(st);
        float glow = exp(-5.5 * radius * radius) * (1.0 - smoothstep(0.55, 1.0, radius));
        gl_FragColor = vec4(tint, glow * 0.38);
      }
    `
  }), count + 1);
  const spill = new T.InstancedMesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      varying vec2 lampUv;
      varying vec3 lampTint;
      void main() {
        lampUv = uv * 2.0 - 1.0;
        lampTint = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 lampUv;
      varying vec3 lampTint;
      void main() {
        float distanceSquared = dot(lampUv, lampUv);
        float falloff = exp(-4.1 * distanceSquared) * (1.0 - smoothstep(0.35, 1.0, distanceSquared));
        gl_FragColor = vec4(lampTint, 0.115 * falloff);
      }
    `
  }), count + 1);
  spill.frustumCulled = false;
  spill.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const tint = new T.Color(), vector = new T.Vector3(), head = new T.Vector3();
  const right = new T.Vector3(), up = new T.Vector3(), planeHead = new T.Vector3();
  const bow = new T.Vector3(), hook = new T.Vector3(), pull = new T.Vector3();
  cable.instanceMatrix.setUsage(T.DynamicDrawUsage);
  bulbs.instanceMatrix.setUsage(T.DynamicDrawUsage);
  bulbs.frustumCulled = cable.frustumCulled = false;
  group.add(cable, bulbs, spill);
  if (halo) {
    halo.frustumCulled = false;
    halo.instanceMatrix.setUsage(T.DynamicDrawUsage);
    group.add(halo);
  }

  // shownBy scales each lamp (0 hides it), litBy dims or over-brightens it.
  function paint(target, nodes, segments, seconds, tension, size = 1, first = 0, stride = 2, shownBy = null, litBy = null) {
    if (group.parent !== target) target.add(group);
    cable.count = segments;
    const onPage = size > 1;
    spill.visible = onPage;
    let lamps = 0;
    for (let i = 0; i <= segments; i++) {
      if (i < segments) {
        const visible = shownBy ? Math.min(shownBy[i], shownBy[i + 1]) > 0 : true;
        span(dummy, nodes[i], visible ? nodes[i + 1] : nodes[i], size);
        cable.setMatrixAt(i, dummy.matrix);
      }
      const index = first + i;
      if (T.MathUtils.euclideanModulo(index, stride)) continue;
      const scale = shownBy ? shownBy[i] : 1;
      const light = litBy ? litBy[i] : 1;
      dummy.position.copy(nodes[i]);
      dummy.quaternion.identity();
      const seed = rand(index * 2);
      dummy.scale.set(size * (.68 + seed * .35), size * (1.08 + seed * .40), size * (.68 + seed * .35))
        .multiplyScalar(Math.max(.0001, scale));
      dummy.updateMatrix();
      bulbs.setMatrixAt(lamps, dummy.matrix);
      // Every lamp breathes in its own phase and tempo.
      const pulse = .79 + .21 * Math.sin(seconds * (1.7 + rand(index) * 3.1) + rand(index * 17) * TAU);
      const pull = tension?.[i] ?? 1;
      const strength = pulse * lerp(lite ? 1.55 : 4.0, lite ? 2.35 : 6.3, pull) * lerp(.07, 1, light);
      const color = T.MathUtils.euclideanModulo(Math.floor(index / stride), lanternColors.length);
      bulbs.setColorAt(lamps, tint.copy(lanternColors[color]).multiplyScalar(strength));
      if (halo) {
        halo.setMatrixAt(lamps, dummy.matrix);
        halo.setColorAt(lamps, tint.copy(lanternColors[color]).multiplyScalar(pulse * clamp(light) * (light > 1 ? light : 1)));
      }
      if (onPage) {
        // Project each lamp's own color and pulse onto the page beneath it.
        dummy.position.y -= 37;
        dummy.position.z = -6;
        dummy.scale.set(58, 88, 1);
        dummy.updateMatrix();
        spill.setMatrixAt(lamps, dummy.matrix);
        spill.setColorAt(lamps, tint.copy(lanternColors[color]).multiplyScalar(pulse * Math.min(1.6, light) * scale));
      }
      lamps++;
    }
    if (onPage) {
      spill.count = lamps;
      if (lamps) spill.instanceMatrix.needsUpdate = spill.instanceColor.needsUpdate = true;
    }
    if (halo) {
      halo.count = lamps;
      halo.instanceMatrix.needsUpdate = halo.instanceColor.needsUpdate = true;
    }
    bulbs.count = lamps;
    cable.instanceMatrix.needsUpdate = bulbs.instanceMatrix.needsUpdate = bulbs.instanceColor.needsUpdate = true;
  }

  function tree(target, camera, p, seconds) {
    const grow = phase(p, GROW[0], GROW[1]);
    group.visible = grow > 0;
    if (!group.visible) return;
    const slip = phase(p, .50, .58);
    const unwind = phase(p, .55, .78);
    const across = phase(p, .76, .86);
    // Index of the highest node the climbing cable has reached so far.
    const reach = count * (1 - grow);
    let anchor = 0, stretch = 0;
    for (let i = 0; i <= count; i++) {
      const along = i / count;
      const start = garlandStart(along);
      release[i] = phase(p, start, start + PEEL_LENGTH);
      shown[i] = clamp((i - reach) / 4 + 1);
      const on = lampStart(along);
      lit[i] = phase(p, on, on + .016);
      if (p > start) anchor = Math.min(i + 1, count);
      const { angle, radius, y } = spiral[i];
      const easeAtTip = (1 - along) ** 7 * slip;
      const r = radius + easeAtTip * .17;
      const rotation = angle - easeAtTip * .33;
      points[i].set(Math.cos(rotation) * r, y - easeAtTip * .30, Math.sin(rotation) * r);
    }
    // Nodes the cable has not reached yet wait, collapsed, at its climbing end.
    const front = Math.min(count, Math.max(0, Math.ceil(reach)));
    for (let i = 0; i < front; i++) points[i].copy(points[front]);
    camera.updateMatrixWorld();
    const aspect = camera.aspect;
    const depth = lerp(8.8, 6.8, unwind);
    const halfHeight = depth * Math.tan(T.MathUtils.degToRad(camera.fov / 2));
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    pull.set(halfHeight * aspect * lerp(.50, 1.13, unwind), halfHeight * lerp(.29, .65, unwind), -depth)
      .applyMatrix4(camera.matrixWorld);

    if (anchor > 0) {
      hook.copy(points[anchor]);
      head.copy(points[0]).lerp(pull, release[0]);
      vector.subVectors(head, hook).clampLength(0, anchor * step * .97);
      head.copy(hook).add(vector);
      stretch = phase(vector.length() / (anchor * step), .38, .91);
      bow.copy(hook).lerp(head, .53);
      bow.y -= Math.min(1.45, anchor * step * .15);
      const heading = TAU * 4 - Math.atan2(camera.position.x, camera.position.z);
      for (let i = 0; i < anchor; i++) {
        const t = i / anchor;
        const along = i / count;
        const { angle, radius, y } = spiral[i];
        const u = release[i];
        // Keep the point on a polar peel until it has cleared the needles.
        const turn = 2.1 * Math.tanh((heading - angle) / 2.1);
        const rotation = angle - slip * (1 - along) ** 7 * .33 + turn * u;
        const radiusOut = radius + u * (.32 + .43 * (1 - t));
        points[i].set(Math.cos(rotation) * radiusOut, y - slip * (1 - along) ** 7 * .30 - u * .22,
          Math.sin(rotation) * radiusOut);
        vector.copy(head).multiplyScalar((1 - t) ** 2)
          .addScaledVector(bow, 2 * t * (1 - t)).addScaledVector(hook, t * t);
        points[i].lerp(vector, phase(u, .24, 1));
      }
      // Pin the last attached point and keep the released cable inextensible.
      for (let pass = 0; pass < 9; pass++) {
        points[0].copy(head);
        for (let i = 1; i < anchor; i++) follow(points[i], points[i - 1], step, vector);
        for (let i = anchor - 1; i >= 0; i--) follow(points[i], points[i + 1], step, vector);
      }
    }

    if (across > 0) {
      planeHead.set(halfHeight * aspect * 1.16, halfHeight * (1 - 2 * GARLAND_HEIGHT), -depth)
        .applyMatrix4(camera.matrixWorld);
      let distance = 0, dip = 0;
      for (let i = 0; i <= count; i++) {
        const nextDip = halfHeight * .13 * Math.sin(Math.PI * Math.min(1, distance / (2 * halfHeight * aspect))) ** 2;
        if (i) distance += Math.sqrt(Math.max(step ** 2 * .8, step ** 2 - (nextDip - dip) ** 2));
        dip = nextDip;
        vector.copy(planeHead).addScaledVector(right, -distance).addScaledVector(up, -dip);
        points[i].lerp(vector, across);
      }
      for (let i = 1; i <= count; i++) follow(points[i], points[i - 1], step, vector);
    }
    for (let i = 0; i <= count; i++) tension[i] = release[i] * lerp(stretch, 1, across);
    paint(target, points, count, seconds, tension, 1, 0, 2, shown, lit);
  }

  function page(target, layout, seconds) {
    const { width, height, left, sections } = layout;
    const origin = sections[0];
    const spacing = Math.max(9, width / 70);
    const first = Math.max(0, Math.floor((left - origin) / spacing));
    const last = Math.min(Math.floor((sections.at(-1) - origin) / spacing),
      first + count, Math.ceil((left + width + 2 * spacing - origin) / spacing));
    let section = 0;
    const final = sections.length - 2;
    group.visible = true;
    for (let i = first; i <= last; i++) {
      const x = origin + i * spacing;
      while (section < sections.length - 2 && x > sections[section + 1]) section++;
      const start = sections[section], end = sections[section + 1];
      const t = clamp((x - start) / Math.max(1, end - start));
      const sag = (.068 + rand(section + 11) * .040) * Math.sin(Math.PI * t) ** 2;
      pagePoints[i - first].set(x - left, -height * (GARLAND_HEIGHT + sag), 4 * Math.sin(Math.PI * t));
      // Act VII: over the FAQ the string flares up and dissolves into light.
      const fade = section === final ? phase(t, .5, .95) : 0;
      pageShown[i - first] = 1 - fade * fade;
      pageLit[i - first] = 1 + 2.4 * fade;
    }
    paint(target, pagePoints, Math.max(0, last - first), seconds, null, 58, first, 3, pageShown, pageLit);
  }
  return { group, tree, page };
}

function figures(scene, lite) {
  const skins = ['#d39a78', '#af755d', '#e0a984', '#a97254'];
  const wool = ['#84372f', '#425b67', '#65735a', '#916b46', '#555061', '#466059', '#973c39', '#b0875c'];
  const sphere = new T.SphereGeometry(1, 16, 12);
  const sleeve = new T.CylinderGeometry(.053, .068, 1, 10);
  const coat = new T.LatheGeometry([
    [0, -.06], [.228, -.06], [.241, -.035], [.209, .14], [.173, .36], [.132, .45], [0, .46]
  ].map(p => new T.Vector2(...p)), 20);
  const boots = painted('#2a2526');
  const eyes = painted('#32221f');
  const fibers = new Uint8Array(64 * 64);
  for (let i = 0; i < fibers.length; i++) {
    const x = i % 64, y = Math.floor(i / 64);
    fibers[i] = 126 + 19 * Math.sin(x * Math.PI / 2 + Math.sin(y * Math.PI / 2) * .7) + 12 * rand(i);
  }
  const weave = new T.DataTexture(fibers, 64, 64, T.RedFormat);
  weave.wrapS = weave.wrapT = T.RepeatWrapping;
  weave.repeat.set(3, 3);
  weave.magFilter = T.LinearFilter;
  weave.minFilter = T.LinearMipmapLinearFilter;
  weave.generateMipmaps = true;
  weave.needsUpdate = true;
  const detailMaterial = painted(0xffffff, {vertexColors:true});
  const handTarget = new T.Vector3(), shoulder = new T.Vector3(), elbow = new T.Vector3();
  const entries = wool.map((color, i) => {
    const root = new T.Group();
    scene.add(root);
    const rig = new T.Group();
    root.add(rig);
    const cloth = painted(color, { bumpMap: weave, bumpScale: .028 });
    const knit = painted(i % 2 ? '#b68b62' : '#867e66', { bumpMap: weave, bumpScale: .035 });
    const complexion = painted(skins[i % 4]);
    const body = place(rig, coat, cloth, 0, .46);
    const head = place(rig, sphere, complexion, 0, 1.03, .024);
    head.scale.set(.127, .151, .119);
    if (!lite) {
      place(rig, sphere, complexion, 0, 1.019, .144).scale.set(.022, .025, .026);
      for (const side of [-1, 1]) {
        place(rig, sphere, eyes, side * .045, 1.055, .131).scale.set(.012, .008, .006);
        place(rig, sphere, complexion, side * .120, 1.018, .011).scale.set(.021, .032, .018);
      }
    }
    place(rig, sphere, knit, 0, 1.135).scale.set(.149, .096, .137);
    place(rig, sphere, knit, 0, 1.225, -.053).scale.setScalar(.046);
    place(rig, new T.CylinderGeometry(.123, .14, .074, 14), knit, 0, .888, .026);
    // Hair framing the face, a rolled brim and earflaps read from behind as well.
    const hair = ['#48352f','#694330','#382d29','#84583c'][i % 4];
    const trim = ['#eed8ab','#b4ced4','#f2c79d','#d2b7a7'][i % 4];
    const parts = [];
    const detail = (scale, pos, tint, tilt = 0) =>
      parts.push(coloredPart(sphere, scale, pos, tint, [0,0,tilt]));
    detail([.129,.115,.089],[0,1.046,-.031],hair);
    detail([.150,.029,.138],[0,1.112,.002],trim);
    for (const side of [-1,1]) {
      detail([.027,.055,.033],[side*.112,1.065,.057],hair,side*.12);
      if (i % 2) detail([.027,.060,.044],[side*.128,1.064,-.01],trim);
      detail([.020,.008,.006],[side*.047,1.078,.128],hair,side*.13);
      detail([.027,.016,.008],[side*.069,1.015,.124], '#d38e79');
      detail([.016,.005,.007],[side*.012,.986,.137], '#945d51',side*.21);
    }
    if (!lite && i % 3 === 0) {
      for (const side of [-1,1]) for (let k=0;k<4;k++)
        detail([.03-k*.003,.043,.028],[side*(.113+.009*Math.sin(k)),1.015-k*.042,-.045],hair);
    }
    const faceDetails = mergeGeometries(parts);
    parts.forEach(g => g.dispose());
    rig.add(new T.Mesh(faceDetails, detailMaterial));
    const sewing = [];
    for (let k=0;k<3;k++) {
      const front=.156+.016*k;
      sewing.push(coloredPart(sphere,[.035,.009,.013],[0,.315-k*.081,front+.018],trim));
    }
    for (const side of [-1,1])
      sewing.push(coloredPart(sphere,[.054,.015,.018],[side*.130,.064,.177],trim,[0,0,side*.36]));
    body.add(new T.Mesh(mergeGeometries(sewing), detailMaterial));
    sewing.forEach(g => g.dispose());
    const tail = new T.Group();
    tail.position.set(.075, .863, -.075);
    rig.add(tail);
    place(tail, new T.BoxGeometry(.074, .19, .024), knit, .014, -.082).rotation.z = -.12;
    place(tail, new T.BoxGeometry(.061, .24, .022), knit, .060, -.102).rotation.z = .20;
    const limbs = [-1, 1].map(side => {
      const leg = new T.Group();
      leg.position.set(side * .100, .452, 0);
      rig.add(leg);
      place(leg, new T.CylinderGeometry(.066, .055, .330, 9), boots, 0, -.161);
      place(leg, sphere, boots, 0, -.378, .051).scale.set(.067, .067, .127);
      const mitten = place(rig, sphere, knit);
      mitten.scale.set(.048, .045, .053);
      return { side, leg, mitten, upper: place(rig, sleeve, cloth), lower: place(rig, sleeve, cloth) };
    });
    rig.traverse(node => { if (node.isMesh) node.castShadow = node.receiveShadow = !lite; });
    const shade = place(root, sphere, new T.MeshBasicMaterial({ color: '#324653', transparent: true, opacity: .32, depthWrite: false }), 0, .003);
    shade.scale.set(.28, .005, .20);
    return { root, rig, body, tail, limbs, mixer: null };
  });

  // Act III: every child runs in from outside the frame, alternating left and right.
  const RING = 2.83;
  const reference = .55; // camera azimuth around the middle of act III
  const sideways = new T.Vector3(Math.cos(reference), 0, -Math.sin(reference));
  const towards = new T.Vector3(Math.sin(reference), 0, Math.cos(reference));
  const ringAngle = i => .19 + TAU * i / entries.length;
  entries.forEach((entry, i) => {
    const side = i % 2 ? 1 : -1;
    const a = ringAngle(i);
    const target = new T.Vector3(Math.cos(a) * RING, 0, Math.sin(a) * RING);
    const start = sideways.clone().multiplyScalar(side * (8.4 + rand(i * 7 + 3) * 1.6))
      .addScaledVector(towards, rand(i * 5 + 1) * 3 - .4);
    const bend = start.clone().lerp(target, .55).addScaledVector(towards, 1.1 + rand(i * 3) * .9);
    const curve = new T.QuadraticBezierCurve3(start, bend, target);
    const begin = .285 + .007 * i;
    Object.assign(entry, { curve, length: curve.getLength(), begin, end: begin + .085 });
  });

  // Footprints pressed into the snow behind each runner.
  const PRINTS = lite ? 6 : 12;
  const prints = new T.InstancedMesh(new T.CircleGeometry(1, 12), new T.MeshBasicMaterial({
    color: '#4a5384', transparent: true, opacity: .34, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2
  }), entries.length * PRINTS);
  prints.frustumCulled = false;
  prints.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(prints);
  const printSeeds = [];
  const travel = new T.Vector3();
  entries.forEach(({ curve }, i) => {
    for (let k = 0; k < PRINTS; k++) {
      const at = .06 + .86 * k / (PRINTS - 1);
      const point = curve.getPointAt(at);
      curve.getTangentAt(at, travel);
      const foot = k % 2 ? 1 : -1;
      point.x += -travel.z * foot * .07;
      point.z += travel.x * foot * .07;
      point.y = groundY(point.x, point.z) + .014;
      printSeeds.push({ point, yaw: Math.atan2(-travel.x, -travel.z), at, child: i });
    }
  });
  const facing = (from, to, weight) => from + T.MathUtils.euclideanModulo(to - from + Math.PI, TAU) * weight - Math.PI * weight;
  let gltf;
  let active = true;
  if (DANCER_MODEL.url && !lite) new GLTFLoader().load(DANCER_MODEL.url, asset => {
    if (!active) { disposeGraph(asset.scene); return; }
    const clip = DANCER_MODEL.clip ? T.AnimationClip.findByName(asset.animations, DANCER_MODEL.clip) : asset.animations[0];
    const box = new T.Box3().setFromObject(asset.scene);
    const height = box.max.y - box.min.y;
    if (!clip || !(height > 0)) { disposeGraph(asset.scene); return; }
    gltf = asset;
    entries.forEach(entry => {
      const model = clone(asset.scene);
      const scale = DANCER_MODEL.height / height;
      model.scale.multiplyScalar(scale);
      model.position.y -= box.min.y * scale;
      model.traverse(node => { if (node.isMesh) node.castShadow = node.receiveShadow = true; });
      const mixer = new T.AnimationMixer(model);
      mixer.clipAction(clip).play();
      Object.assign(entry, { mixer, model, duration: clip.duration });
      entry.rig.visible = false;
      entry.root.add(model);
    });
  }, undefined, () => {});

  return {
    update(p, seconds = 0) {
      // The circle turns slowly from act IV through VI; in the close-up everyone spins in place.
      const round = phase(p, .42, .92);
      const spin = phase(p, .88, 1);
      const separated = phase(p, .895, .95);
      const hold = phase(p, .405, .43);
      const gait = Math.max(phase(p, .42, .46), 1 - hold);
      entries.forEach(entry => {
        const { root, rig, body, tail, limbs, mixer, duration, curve, length, begin, end } = entry;
        const i = entries.indexOf(entry);
        const runLinear = linear(p, begin, end);
        const run = 1 - (1 - runLinear) ** 2;
        const running = runLinear > 0 && runLinear < 1 ? 1 : 0;
        root.visible = p > begin - .004;
        entry.run = run;
        let step;
        if (runLinear < 1) {
          curve.getPointAt(run, root.position);
          curve.getTangentAt(Math.min(.999, run), travel);
          step = run * length * 3.4 + i;
          const arrive = phase(runLinear, .78, 1);
          root.rotation.y = facing(Math.atan2(travel.x, travel.z), Math.atan2(-root.position.x, -root.position.z), arrive);
        } else {
          const a = ringAngle(i) + TAU * round * .9;
          root.position.set(Math.cos(a) * RING, 0, Math.sin(a) * RING);
          root.rotation.y = Math.atan2(-root.position.x, -root.position.z) + spin * TAU * (1.5 + (i % 3) * .12);
          step = TAU * (round * 9 + spin * 5 + i * .173);
        }
        root.position.y = groundY(root.position.x, root.position.z) + .06;
        const hop = running ? .085 : gait * .046;
        rig.position.y = hop * Math.abs(Math.sin(step)) + .006 * Math.sin(seconds * 2.1 + i);
        rig.rotation.x = running * .2;
        body.rotation.z = gait * Math.sin(step) * .074;
        tail.rotation.x = gait * (.28 + .32 * Math.sin(step + .74)) + running * .5 - .88 * spin;
        tail.rotation.z = gait * Math.cos(step + .6) * .33;
        limbs.forEach(({ leg, side }) => { leg.rotation.x = side * (running ? .8 : gait * .56) * Math.sin(step); });
        entry.step = step;
        if (mixer) mixer.setTime((run * 2.2 + round * 7.8 + spin * 4.1 + i * .23) % duration);
        root.updateMatrixWorld(true);
      });
      printSeeds.forEach(({ point, yaw, at, child }, k) => {
        const pressed = entries[child].run >= at ? 1 : 0;
        dummy.position.copy(point);
        dummy.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
        dummy.scale.set(.045 * pressed + .0001, .075 * pressed + .0001, 1);
        dummy.updateMatrix();
        prints.setMatrixAt(k, dummy.matrix);
      });
      prints.instanceMatrix.needsUpdate = true;
      entries.forEach(({ root, rig, limbs, step }, i) => {
        if (!rig.visible || !root.visible) return;
        for (const { side, upper, lower, mitten } of limbs) {
          const neighbor = entries[(i + side + entries.length) % entries.length].root;
          handTarget.copy(root.position).lerp(neighbor.position, .5);
          handTarget.y = root.position.y + .785 + .023 * gait * Math.sin(round * 34 + i + (side < 0 ? -.5 : .5));
          rig.worldToLocal(handTarget);
          // Free arms: swing while running, open wide while spinning.
          elbow.set(side * (.2 + .02 * Math.sin(step)), .58, .03 + side * .16 * Math.sin(step))
            .lerp(shoulder.set(side * (.34 + .12 * spin), .57 + .09 * spin, .14), separated);
          handTarget.lerp(elbow, Math.max(1 - hold, separated));
          shoulder.set(side * .167, .834, .015);
          elbow.copy(shoulder).lerp(handTarget, .52);
          elbow.y -= .095;
          elbow.z -= .043;
          span(upper, shoulder, elbow);
          span(lower, elbow, handTarget, .88);
          mitten.position.copy(handTarget);
        }
      });
    },
    stop() {
      active = false;
      for (const { mixer, model } of entries) if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
      }
      if (gltf) scene.add(gltf.scene);
    }
  };
}

function flakes(scene, lite) {
  const mesh = new T.InstancedMesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial({
    color: '#d9e6ea', transparent: true, opacity: .63, depthWrite: false
  }), lite ? 75 : 420);
  mesh.frustumCulled = false;
  const seeds = Array.from({ length: mesh.count }, (_, i) =>
    [rand(i * 31) * 21 - 10.5, rand(i * 11) * 15, rand(i * 29) * 21 - 10.5, rand(i * 19)]);
  scene.add(mesh);
  return (p, seconds) => {
    const openingWind = lite ? 0 : 1.8 * (1 - Math.exp(-seconds / 3.4)) + .75 * phase(p, 0, .125);
    seeds.forEach(([x, y, z, seed], i) => {
      // Gusts carry the flakes sideways; they wrap around the 21-unit box.
      const wind = seconds * (.12 + seed * .1) + p * 1.6 + openingWind * (.55 + seed);
      dummy.position.set(T.MathUtils.euclideanModulo(x + wind + 10.5, 21) - 10.5 + Math.sin(seconds * .32 + seed * TAU) * .25,
        T.MathUtils.euclideanModulo(y - seconds * (.13 + seed * .16) - p * 2.2, 15), z);
      dummy.quaternion.identity();
      dummy.scale.setScalar(.009 + seed * .020);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

export function createWinterScene(canvas, ready, { lite = false, thread } = {}) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: !lite, powerPreference: lite ? 'low-power' : 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.3));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .93;
  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  scene.background = new T.Color('#20204e');
  scene.fog = new T.FogExp2('#333850', .032);
  scene.add(new T.HemisphereLight('#a7b9ff', '#535072', 1.34));
  const key = new T.DirectionalLight('#ffd5a6', 2.30);
  key.position.set(-4, 8, 5);
  key.target.position.set(0, 1, 0);
  key.castShadow = !lite;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -5.4, right: 5.4, top: 5.4, bottom: -5.4, near: .1, far: 22 });
  key.shadow.bias = -.00042;
  key.shadow.normalBias = .019;
  const fill = new T.DirectionalLight('#82caff', 1.75);
  fill.position.set(5, 5, -6.5);
  scene.add(key, key.target, fill);
  const magic = new T.PointLight('#aa7be3', 9.5, 11, 2);
  magic.position.set(-2.6, 2.58, -3.7);
  const lantern = new T.PointLight('#ffb774', 10, 7.1, 2);
  lantern.position.set(.18, 1, 1.98);
  scene.add(magic, lantern);
  let hdr;
  if (!lite) {
    const source = new RoomEnvironment();
    const pmrem = new T.PMREMGenerator(renderer);
    hdr = pmrem.fromScene(source, .04, .1, 60, { size: 128 });
    scene.environment = hdr.texture;
    scene.environmentIntensity = .41;
    pmrem.dispose();
    source.dispose();
  }
  const camera = new T.PerspectiveCamera(42, 1, .1, 120);
  const composer = lite ? null : new EffectComposer(renderer);
  const bloom = composer && new UnrealBloomPass(new T.Vector2(1, 1), .68, .48, 1.08);
  const output = composer && new OutputPass();
  if (composer) {
    composer.setPixelRatio(Math.min(renderer.getPixelRatio(), 1));
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(output);
  }
  const wind = { value: 0 };
  nightSky(scene, wind, lite);
  forest(scene, lite);
  twigs(scene, wind, lite);
  const decor = ornaments(scene, lite);
  const star = decor.star;
  const wire = garland(lite);
  const ring = figures(scene, lite);
  const snow = flakes(scene, lite);
  const page = new T.Scene();
  page.add(new T.HemisphereLight('#ffe1cb', '#594694', 2.2));
  const pageCamera = new T.OrthographicCamera(0, 1, 0, -1, .1, 80);
  pageCamera.position.z = 40;
  let pageRenderer, pageWidth = 0, pageHeight = 0, pageUnavailable = false;
  let sizeX = 0, sizeY = 0, announced = false, disposed = false;

  function renderPage(layout, seconds) {
    if (!thread || !layout || pageUnavailable) return false;
    const { width, height } = layout;
    if (!pageRenderer) {
      try {
        pageRenderer = new T.WebGLRenderer({ canvas: thread, alpha: true, antialias: !lite });
        pageRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.4));
      } catch {
        pageUnavailable = true;
        return false;
      }
    }
    if (width !== pageWidth || height !== pageHeight) {
      pageWidth = width; pageHeight = height;
      pageRenderer.setSize(width, height, false);
      pageCamera.right = width;
      pageCamera.bottom = -height;
      pageCamera.updateProjectionMatrix();
    }
    wire.page(page, layout, seconds);
    pageRenderer.render(page, pageCamera);
    return true;
  }

  return {
    captureTopper(target) {
      // Both images use precisely the same camera, bevel, materials and post-processing.
      this.render(0, 0, { orbit: false });
      const background = scene.background;
      const hidden = scene.children.filter(node => node.visible && node !== star && !node.isLight);
      try {
        hidden.forEach(node => { node.visible = false; });
        scene.background = new T.Color(0);
        if (composer) composer.render();
        else renderer.render(scene, camera);
        target.width = canvas.width;
        target.height = canvas.height;
        target.getContext('2d').drawImage(canvas, 0, 0);
        const bounds = canvas.getBoundingClientRect();
        Object.assign(target.style, { left: bounds.left + 'px', top: bounds.top + 'px',
          width: bounds.width + 'px', height: bounds.height + 'px' });
        const bottom = new T.Vector3(0, -.44, .10);
        star.localToWorld(bottom).project(camera);
        target.parentElement.style.setProperty('--caption-top',
          (bounds.top + (1 - bottom.y) * bounds.height / 2) + 'px');
      } finally {
        hidden.forEach(node => { node.visible = true; });
        scene.background = background;
        this.render(0, 0, { orbit: false });
      }
    },
    render(progress, seconds = 0, { inShot = true, layout, orbit = true } = {}) {
      if (disposed) return false;
      if (!inShot) return renderPage(layout, seconds);
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      if (width !== sizeX || height !== sizeY) {
        sizeX = width; sizeY = height;
        renderer.setSize(width, height, false);
        composer?.setSize(width, height);
        camera.aspect = width / height;
        camera.fov = camera.aspect < .83 ? 48 : 42;
        camera.updateProjectionMatrix();
      }
      const p = clamp(progress);
      wind.value = lite ? 0 : seconds;
      // A slight idle sway blends into the scroll-driven camera during the first act.
      moveCamera(camera, p, orbit ? Math.sin(seconds * .48) * .20 : 0);
      star.rotation.y = Math.atan2(camera.position.x, camera.position.z) + .30 * (1 - phase(p, 0, ACTS[1]));
      decor.update(p);
      lantern.intensity = lerp(1.5, 11, Math.max(phase(p, .2, .28) * .55, phase(p, .42, .55)));
      ring.update(p, wind.value);
      snow(p, wind.value);
      wire.tree(scene, camera, p, wind.value);
      if (composer) composer.render();
      else renderer.render(scene, camera);
      if (!announced) { announced = true; ready(); }
      return renderPage(layout, seconds);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ring.stop();
      scene.add(wire.group);
      disposeGraph(scene);
      hdr?.dispose();
      bloom?.dispose();
      output?.dispose();
      composer?.dispose();
      pageRenderer?.dispose();
      renderer.dispose();
    }
  };
}
