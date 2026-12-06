import {
  ACESFilmicToneMapping, AmbientLight, CanvasTexture, Color,
  CylinderGeometry, DirectionalLight, DoubleSide,
  Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, Scene, Shape, ShapeGeometry, SphereGeometry, SpotLight,
  SRGBColorSpace, WebGLRenderer, PCFSoftShadowMap
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function texture(width, height, paint, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const map = new CanvasTexture(canvas);
  if (srgb) map.colorSpace = SRGBColorSpace;
  return map;
}

const noise = value => {
  const wave = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return wave - Math.floor(wave);
};

function makeGrain() {
  const map = texture(128, 128, (ctx, w, h) => {
    const data = ctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const value = Math.round(128 + 45 * (noise(i) - .5));
      data.data.set([value, value, value, 255], i * 4);
    }
    ctx.putImageData(data, 0, 0);
  }, false);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(4, 4);
  return map;
}

const material = (color, roughness, extras = {}) => new MeshStandardMaterial({ color, roughness, ...extras });

function object(parent, geometry, surface, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, surface);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function finishBox(parent, width, height, depth, skin, x, y, z, radius = .045) {
  return object(parent, new RoundedBoxGeometry(width, height, depth, 2, radius), skin, x, y, z);
}

function printCard(parent, size, content, x = 0, y = 0, z = 0) {
  const [width, height] = size;
  const group = new Group();
  group.position.set(x, y, z);
  parent.add(group);
  finishBox(group, width, height, .054, material('#e0cfac', .84), 0, 0, 0, .017);
  const map = texture(480, 320, (ctx, w, h) => {
    const tone = ctx.createLinearGradient(0, 0, w, h);
    tone.addColorStop(0, content.paper || '#f7ecd3');
    tone.addColorStop(1, content.edge || '#ded0a9');
    ctx.fillStyle = tone;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1300; i++) {
      ctx.fillStyle = i % 2 ? '#fff7da22' : '#624b3722';
      ctx.fillRect(noise(i * 3) * w, noise(i * 3 + 1) * h, 1 + noise(i * 3 + 2) * 3, 1);
    }
    ctx.strokeStyle = content.accent || '#836040';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 19, w - 40, h - 38);
    ctx.strokeRect(25, 24, w - 50, h - 48);
    ctx.textAlign = 'center';
    ctx.fillStyle = content.ink || '#244238';
    ctx.font = 'bold ' + (content.title.length > 11 ? 38 : 47) + 'px Georgia';
    ctx.fillText(content.title, w / 2, content.lines ? 120 : 149);
    ctx.font = '23px Georgia';
    ctx.fillText(content.sub, w / 2, content.lines ? 165 : 200);
    if (content.lines) {
      ctx.strokeStyle = '#4463547b';
      const lengths = [240, 194, 219];
      lengths.forEach((length, index) => {
        ctx.beginPath();
        ctx.moveTo(110, 200 + index * 25);
        ctx.quadraticCurveTo(180, 196 + index * 25, 110 + length, 200 + index * 25);
        ctx.stroke();
      });
    }
  });
  const plane = object(group, new PlaneGeometry(width * .96, height * .96), material('white', .91, { map }), 0, 0, .028);
  plane.castShadow = false;
  return group;
}

function panel(parent, vertices, surface, z) {
  const shape = new Shape();
  vertices.forEach(([x, y], i) => i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y));
  shape.closePath();
  return object(parent, new ShapeGeometry(shape), surface, 0, 0, z);
}

function inviteModel(parent, grain) {
  const centerpiece = printCard(parent, [2.65, 1.7], { title: 'Вы приглашены', sub: 'К7М4R2YX' }, 0, 1.34, -.45);
  centerpiece.rotation.set(-.17, -.23, .04);
  const brass = material('#bd8b41', .31, { metalness: .57, bumpMap: grain, bumpScale: .018 });
  const characters = [
    ['#a5493f', '#ddaa68', '#efd4ab'],
    ['#427063', '#c3c5a4', '#d4a16f'],
    ['#bd8d50', '#a9473b', '#dcb68b']
  ].map(([coat, hat, skin], i) => {
    const figure = new Group();
    parent.add(figure);
    object(figure, new CylinderGeometry(.4, .42, .09, 36), brass, 0, .055, 0);
    object(figure, new CylinderGeometry(.19, .3, .56, 22), material(coat, .67), 0, .375, 0);
    object(figure, new SphereGeometry(.183, 24, 16), material(skin, .62), 0, .8, 0);
    object(figure, new SphereGeometry(.191, 24, 12, 0, Math.PI * 2, 0, Math.PI * .53), material(hat, .88), 0, .84, 0);
    object(figure, new SphereGeometry(.053, 14, 12), material('#ece1c6', .83), 0, 1.026, 0);
    figure.rotation.y = (1-i) * .20;
    return figure;
  });
  return progress => {
    centerpiece.rotation.z = .04 + (1 - progress) * .17;
    centerpiece.position.y = 1.25 + .16 * progress;
    characters.forEach((figure, i) => {
      const arrival = ease(Math.min(1, Math.max(0, (progress - i * .12) / .73)));
      figure.position.set((i - 1) * .93, .20 + .38 * (1 - arrival), .64 + .26 * i);
      figure.scale.setScalar(.35 + .65 * arrival);
    });
  };
}

function letterModel(parent, grain) {
  const envelope = new Group();
  envelope.position.set(0, 1.03, .15);
  envelope.rotation.set(-.11, -.28, .05);
  parent.add(envelope);
  const paper = material('#e8d1a4', .86, { bumpMap: grain, bumpScale: .026, side: DoubleSide });
  const fold = material('#f5e3bd', .89, { bumpMap: grain, bumpScale: .026, side: DoubleSide });
  const shade = material('#d1aa78', .88, { side: DoubleSide });
  finishBox(envelope, 3.1, 1.62, .076, shade, 0, 0, -.13);
  const note = printCard(envelope, [2.45, 1.62], { title: 'Моему Санте', sub: 'Мои пожелания', lines: true }, 0, -.03, -.027);
  panel(envelope, [[-1.55, .79],[-1.55,-.8],[0,-.3]], shade, .10);
  panel(envelope, [[1.55,.79],[1.55,-.8],[0,-.3]], paper, .105);
  panel(envelope, [[-1.55,-.81],[1.55,-.81],[0,.28]], fold, .111);
  const flap = new Group();
  envelope.add(flap);
  flap.position.set(0, .80, .119);
  panel(flap, [[-1.55,0],[1.55,0],[0,-.96]], paper, 0);
  const seal = object(flap, new CylinderGeometry(.157, .167, .04, 32), material('#9e392e', .46, { bumpMap: grain, bumpScale: .025 }), 0, -.78, .022);
  seal.rotation.x = Math.PI / 2;
  return progress => {
    flap.rotation.x = -Math.min(1, progress * 1.65) * 2.95;
    note.position.y = -.27 + 1.25 * ease(Math.max(0, (progress - .16) / .84));
    note.rotation.z = -.045 + progress * .10;
  };
}

function boxModel(parent, grain) {
  const box = new Group();
  box.position.set(0, .23, .1);
  box.rotation.y = -.22;
  parent.add(box);
  const red = material('#ab3f32', .80, { bumpMap: grain, bumpScale: .075 });
  const inside = material('#603528', .9);
  const gold = material('#c89956', .27, { metalness: .39, bumpMap: grain, bumpScale: .026 });
  const w = 1.96;
  finishBox(box, w, .13, w, inside, 0, .075, 0);
  for (const side of [-1, 1]) {
    finishBox(box, w, .94, .09, red, 0, .50, side * .94);
    finishBox(box, .09, .94, w - .12, red, side * .94, .50, 0);
    finishBox(box, .23, .95, .021, gold, 0, .51, side * .989, .007);
    finishBox(box, .021, .95, .25, gold, side * .989, .51, 0, .006);
  }
  const recipient = printCard(box, [1.65, 1.19], { title: 'Амина', sub: 'Ваш получатель' }, 0, .44, .11);
  recipient.rotation.x = -.14;
  const hinge = new Group();
  hinge.position.set(0, 1.02, -.94);
  box.add(hinge);
  finishBox(hinge, 2.08, .20, 2.08, red, 0, .06, .94);
  finishBox(hinge, 2.1, .020, .245, gold, 0, .168, .94, .008);
  finishBox(hinge, .23, .022, 2.1, gold, 0, .17, .94, .008);
  const bow = new Group();
  bow.position.set(0, .205, .94);
  hinge.add(bow);
  object(bow, new SphereGeometry(.124, 16, 10), gold, 0, .071, 0).scale.set(1.26, .57, .84);
  for (const side of [-1, 1]) {
    const loop = object(bow, new SphereGeometry(.25, 18, 12), gold, side * .23, .092, 0);
    loop.scale.set(1.11, .38, .53);
    loop.rotation.z = side * .22;
    const tail = finishBox(bow, .38, .027, .15, gold, side * .237, .027, .14, .011);
    tail.rotation.y = side * -.36;
  }
  return progress => {
    hinge.rotation.x = -1.88 * ease(Math.min(1, progress / .64));
    recipient.position.y = .43 + 1.37 * ease(Math.max(0, (progress - .28) / .72));
    recipient.rotation.z = -.15 + progress * .21;
  };
}

const ease = value => 1 - Math.pow(1 - value, 3);

export function createGuideScene(canvas, ready) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene();
  scene.background = new Color('#141a2e');
  const camera = new PerspectiveCamera(34, 1, .1, 45);
  camera.position.set(3.84, 3.55, 7.8);
  camera.lookAt(0, 1.12, 0);
  scene.add(new AmbientLight('#c9cdf0', 1.05));
  const key = new SpotLight('#ffe4bc', 132, 29, .53, .63, 1.67);
  key.position.set(-3.9, 6.9, 4.3);
  key.target.position.set(0, .6, .02);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.bias = -.0008;
  key.shadow.normalBias = .024;
  scene.add(key, key.target);
  const edge = new DirectionalLight('#f0c97a', 1.45);
  edge.position.set(4, 5, -4);
  scene.add(edge);
  const fill = new DirectionalLight('#b9a6d9', .45);
  fill.position.set(-5, 3, -2);
  scene.add(fill);
  const grain = makeGrain();
  const floor = object(scene, new PlaneGeometry(200, 200), material('#1a2038', .91), 0, -.061, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const plinth = object(scene, new CylinderGeometry(2.93, 3.05, .25, 76), material('#262b4a', .83, { bumpMap: grain, bumpScale: .08 }), 0, .072, 0);
  plinth.receiveShadow = true;
  // A string of warm lamps on the plinth edge: it re-lights around the stage with every step,
  // picking up the garland that runs through the page.
  const lampGeometry = new SphereGeometry(.045, 10, 8);
  const lampColors = ['#fff0d2', '#ff4a36', '#ffbf57'].map(color => {
    const tint = new Color(color).multiplyScalar(2.4);
    return new MeshBasicMaterial({ color: tint, toneMapped: false });
  });
  const lamps = Array.from({ length: 42 }, (_, i) => {
    const angle = Math.PI * 2 * i / 42 + .4;
    const lamp = new Mesh(lampGeometry, lampColors[i % 3]);
    lamp.position.set(Math.cos(angle) * 3.0, .215, Math.sin(angle) * 3.0);
    scene.add(lamp);
    return lamp;
  });
  const models = [inviteModel, letterModel, boxModel].map(build => {
    const group = new Group();
    scene.add(group);
    group.visible = false;
    return { group, update: build(group, grain) };
  });
  let selected = 0;
  let frame = 0;
  let start;
  let visible = false;
  let reduced = false;
  let finished = false;
  let initialized = false;

  function draw(timestamp) {
    frame = 0;
    if (!visible) return;
    start ??= timestamp;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    const progress = reduced || finished ? 1 : Math.min(1, (timestamp - start) / 1040);
    const state = models[selected];
    models.forEach((model, index) => { model.group.visible = index === selected; });
    state.update(progress);
    state.group.position.y = .18 * (ease(progress) - 1);
    state.group.rotation.y = -.28 * (1 - ease(progress));
    lamps.forEach((lamp, i) => {
      const lit = Math.min(1, Math.max(0, progress * 1.25 - i / lamps.length * .9) * 6);
      lamp.scale.setScalar(.45 + .55 * lit);
      lamp.visible = lit > 0;
    });
    renderer.render(scene, camera);
    if (!initialized) {
      initialized = true;
      ready();
    }
    finished = progress === 1;
    if (!finished) schedule();
  }

  function schedule() {
    if (visible && !frame) frame = requestAnimationFrame(draw);
  }

  const resize = new ResizeObserver(schedule);
  resize.observe(canvas);
  canvas.addEventListener('webglcontextlost', () => {
    visible = false;
    cancelAnimationFrame(frame);
    frame = 0;
  });
  return {
    setStep(index) {
      selected = index;
      begin();
    },
    setVisible(next) {
      if (next === visible) return;
      visible = next;
      if (next) {
        if (!finished) start = undefined;
        schedule();
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    },
    setReduced(next) {
      reduced = next;
      begin();
    }
  };

  function begin() {
    start = undefined;
    finished = false;
    schedule();
  }
}
