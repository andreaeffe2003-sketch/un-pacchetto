// Il pacchetto: carta, nastro, cartellino e scatola, disegnati in 3D e visti dall'alto.
// Unità: il pacco è largo 3 e alto 3.9; z = 0 è il tavolo.
import * as T from './risorse/three.module.min.js';

export const W = 3, H = 3.9, D = .5;          // larghezza, altezza, spessore del pacco
const CAM = 13;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;

// ---------- superfici che si deformano ----------
function sheet(nu, nv, mat) {
  const g = new T.PlaneGeometry(1, 1, nu, nv), m = new T.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
  m.nu = nu; m.nv = nv;
  return m;
}
// f(u, v, out) con u lungo la striscia e v di traverso, entrambi 0..1
function shape(m, f) {
  const p = m.geometry.attributes.position, o = [0, 0, 0];
  let k = 0;
  for (let j = 0; j <= m.nv; j++) for (let i = 0; i <= m.nu; i++) { f(i / m.nu, j / m.nv, o); p.setXYZ(k++, o[0], o[1], o[2]); }
  p.needsUpdate = true; m.geometry.computeVertexNormals();
}

// un secondo tentativo, se la rete del telefono perde un colpo
const load = (url, srgb) => new T.TextureLoader().loadAsync(url).catch(() => new T.TextureLoader().loadAsync(url + '?2')).then(t => {
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8; return t;
});

export async function creaScena(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.setClearColor(0, 0);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(30, 1, 1, 40);

  const [grain, creases, photo] = await Promise.all([
    load('risorse/carta.webp', true), load('risorse/pieghe.webp'), load('risorse/foto.jpg', true).catch(() => null)]);

  // ---------- luce calda dalla finestra, in alto a sinistra ----------
  scene.add(new T.HemisphereLight(0xfff4e6, 0x9a7a62, 1.02));
  // quattro luci vicine fanno un'ombra dal bordo morbido
  for (const [dx, dy] of [[0, 0], [1.1, .2], [.3, -1.2], [-.7, .9]]) {
    const l = new T.DirectionalLight(0xffeedb, .49);
    l.position.set(-6.4 + dx, 4.6 + dy, 7.2); l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024); l.shadow.radius = 5; l.shadow.bias = -.004;
    Object.assign(l.shadow.camera, { left: -5, right: 5, top: 5.6, bottom: -5.6, near: 1, far: 20 });
    scene.add(l);
  }
  // riflessi per il raso del nastro
  {
    const env = new T.Scene(), add = (c, i, w, h, p) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide }));
      m.position.set(...p); m.lookAt(0, 0, 0); env.add(m);
    };
    env.background = new T.Color(0x2a1a12);
    add(0xffdfb8, 9, 3, 6, [-6, 3, 5]); add(0xffc890, 2, 8, 2, [2, -6, 5]); add(0xfff0e0, 1.4, 5, 5, [3, 4, 8]);
    const pm = new T.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, .03).texture; pm.dispose();
  }

  const table = new T.Mesh(new T.PlaneGeometry(40, 40), new T.ShadowMaterial({ color: 0x1c0a02, opacity: .62 }));
  table.receiveShadow = true; scene.add(table);

  const pack = new T.Group(); pack.rotation.z = -.022; scene.add(pack);

  // ---------- carta ----------
  const paperMat = (map, n = .8) => new T.MeshStandardMaterial({
    map, normalMap: creases, normalScale: new T.Vector2(n, n), roughness: .93, envMapIntensity: .25, side: T.DoubleSide });

  // la battuta è scritta davvero sulla carta: il nastro la copre finché resta annodato
  const TL = 2.5 + D;                         // lunghezza del lembo superiore, fianco compreso
  function written() {
    const c = document.createElement('canvas'); c.width = 1536; c.height = Math.round(1536 * TL / W);
    const x = c.getContext('2d'), u = c.width / W;
    x.drawImage(grain.image, 0, 0, c.width, c.height);
    const yc = (D + H / 2) * u;               // centro del pacco
    x.fillStyle = '#4a2622'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `${0.24 * u}px Mano`;
    x.translate(c.width / 2, yc); x.rotate(-.012);
    x.fillText('Questo, per una volta,', 0, -.155 * u);
    x.fillText('non devi rubarmelo.', .02 * u, .185 * u);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16; return t;
  }
  const inside = new T.Mesh(new T.PlaneGeometry(W, H), paperMat(grain, .4));
  inside.position.z = .012; inside.receiveShadow = true; pack.add(inside);

  // Un lembo parte dal bordo del pacco, sale lungo il fianco e si piega sopra.
  // Per aprirlo ogni tratto ruota dalla posizione chiusa a quella distesa sul tavolo.
  const flaps = [
    { dir: 'top', len: TL, half: W / 2, top: D, map: written(), t0: 0 },
    { dir: 'bottom', len: 1.75 + D, half: W / 2, top: D - .014, map: grain, t0: .07 },
    { dir: 'left', len: 1.4 + D, half: H / 2 - .05, top: D - .03, map: grain, t0: .40 },
    { dir: 'right', len: 1.4 + D, half: H / 2 - .05, top: D - .042, map: grain, t0: .46 }
  ].map(f => { f.mesh = sheet(56, 30, paperMat(f.map)); pack.add(f.mesh); return f; });
  // il rovescio del lembo scritto è carta bianca
  {
    const m = flaps[0].mesh, back = new T.Mesh(m.geometry, paperMat(grain));
    m.material.side = T.BackSide; back.material.side = T.FrontSide;
    m.material.shadowSide = T.DoubleSide; back.receiveShadow = true; back.frustumCulled = false; pack.add(back);
  }
  // l'asse u della PlaneGeometry corre lungo il lembo: riallinea la texture al testo
  for (const f of flaps) {
    const uv = f.mesh.geometry.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, 1 - uv.getY(k), 1 - uv.getX(k));
  }

  const NS = 140, px = new Float32Array(NS + 1), pz = new Float32Array(NS + 1);
  function poseFlap(f, open, lift) {
    const o = clamp((open - f.t0) / (1 - f.t0)), ds = f.len / NS;
    let x = 0, z = .006;
    for (let i = 0; i <= NS; i++) {
      px[i] = x; pz[i] = z;
      const s = i * ds, q = s / f.len;
      const closed = (Math.PI / 2) * (1 - smooth(f.top - .10, f.top + .05, s));
      // la punta si alza per prima, la base segue
      const e = smooth(0, 1, clamp(o * 1.55 - (1 - q) * .55));
      const wide = Math.PI - .16 * Math.sin(q * Math.PI * 1.15 + .15) - .16 * smooth(.72, 1, q);
      const a = mix(closed, wide, e);
      x += Math.cos(a) * ds; z = Math.max(.006, z + Math.sin(a) * ds);
    }
    const flip = f.dir === 'bottom' || f.dir === 'right' ? -1 : 1;
    shape(f.mesh, (u, v, out) => {
      const t = u * NS, i = Math.min(NS - 1, t | 0), k = t - i;
      let a = mix(px[i], px[i + 1], k), b = mix(pz[i], pz[i + 1], k), c = (v * 2 - 1) * f.half;
      // bordo tagliato a mano: appena irregolare
      if (u === 1) a += Math.sin(v * 23) * .006 + Math.sin(v * 9 + 1) * .008;
      // l'angolo in basso a destra che si solleva
      if (f.dir === 'top') {
        const d = clamp((u - .62) / .38 * .9 + (.5 + c / W - .52) / .48 * .75 - .72, 0, 1);
        const l = lift * (1 - smooth(0, .5, o));
        if (d > 0 && l > 0) { const r = d * d * l; b += r * .52; a -= r * .26; c -= r * .30; }
      }
      const h = f.dir === 'top' || f.dir === 'bottom';
      if (h) { out[0] = c; out[1] = flip * (H / 2 - a); }
      else { out[0] = -flip * (W / 2 - a); out[1] = c; }
      out[2] = b;
    });
  }

  // ---------- nastro ----------
  const satin = new T.MeshPhysicalMaterial({ color: 0x74101f, roughness: .5, side: T.DoubleSide, envMapIntensity: .85,
    sheen: .6, sheenRoughness: .45, sheenColor: new T.Color(0xc2485a) });
  const ribbon = [-1, 1].map(s => ({ s, band: sheet(60, 10, satin), loop: sheet(72, 10, satin), tail: sheet(90, 10, satin) }));
  for (const r of ribbon) pack.add(r.band, r.loop, r.tail);
  const knot = sheet(20, 16, satin); pack.add(knot);
  // la carta sotto, il bordo del pacco, il tavolo: il nastro ci si appoggia
  const ground = (x, y) => {
    const e = Math.max(Math.abs(x) - W / 2, Math.abs(y) - H / 2);
    return D * (1 - smooth(-.01, .16, e));
  };

  function poseRibbon(p) {
    const pull = smooth(0, .62, p), part = smooth(.46, 1, p);
    const a = 1 - pull;                       // ampiezza delle asole
    const shift = part * 2.05;                // quanto ogni metà è scivolata verso il suo lato
    const seen = p < 1;
    for (const r of ribbon) {
      const s = r.s, cx = s * shift, cy = -part * .12;
      r.band.visible = r.loop.visible = r.tail.visible = seen;
      if (!seen) continue;
      // fascia attorno al pacco
      shape(r.band, (u, v, o) => {
        const x = cx + s * u * 1.68, w = (v * 2 - 1);
        const gather = mix(1, .74, (1 - smooth(0, .3, u)) * a * .5);
        const y = cy + w * .37 * gather + part * Math.sin(u * 5 + s) * .05;
        o[0] = x; o[1] = y;
        o[2] = ground(x, y) + .04 + (1 - smooth(0, .3, u)) * .03 * (1 + Math.cos(w * 7)) * a
          + part * (1 - part) * .5 * (.5 + .5 * Math.sin(u * 8)) + part * .03 * (1 + Math.sin(u * 9 + 2));
      });
      // asola: una goccia estrusa e inclinata, così se ne vede l'apertura
      const A = 1.13 * a + .001, beta = .82, cb = Math.cos(beta), sb = Math.sin(beta);
      shape(r.loop, (u, v, o) => {
        const w = v * 2 - 1, sn = Math.sin(Math.PI * u);
        const lx = A * Math.pow(sn, .92), q = -.36 * Math.sin(2 * Math.PI * u) * Math.pow(sn, .35) * Math.min(1, a * 1.5);
        const wid = mix(.09, .34, Math.pow(sn, .75)) * smooth(0, .4, a);
        const pleat = Math.cos(w * 9 + s) * .022 * Math.pow(1 - sn, 1.4) * a;
        const t = w * wid, qq = q + pleat;
        const lift = .12 * sn * a;
        o[0] = cx + s * (lx + .05);
        o[1] = cy + t * cb - qq * sb + lx * .20 + .02;
        o[2] = ground(o[0], o[1]) + .30 * mix(.25, 1, a) + t * sb * .8 + qq * cb + lift + .02;
        o[2] = Math.max(o[2], ground(o[0], o[1]) + .03);
      });
      // capo: scende in diagonale, poi viene tirato di lato
      const len = 1.42 + pull * 1.5, th = mix(-1.02 - (s > 0 ? .1 : 0), -.16, smooth(0, .8, p));
      const dx = Math.cos(th), dy = Math.sin(th);
      shape(r.tail, (u, v, o) => {
        const w = v * 2 - 1, l = u * (len - .17 * (1 - Math.abs(w))), n = l / len;
        const wid = mix(.10, .25, smooth(0, .45, l));
        const wave = Math.sin(l * 3.4 + s * .9) * .085 * smooth(.1, .7, l);
        const bend = (1 - pull) * .24 * n * n;
        const px = dx * l - dy * (wave + w * wid) + bend * -.2, py = dy * l + dx * (wave + w * wid) + bend;
        o[0] = cx + s * px; o[1] = cy + py - .03;
        const drop = .22 * Math.exp(-l * 4.5);
        o[2] = ground(o[0], o[1]) + .035 + drop + .055 * (1 + Math.sin(l * 5.4 + s + w * .5)) * smooth(.15, .5, l)
          + pull * (1 - part) * .16 * n;
      });
    }
    // nodo
    const k = 1 - smooth(.34, .54, p); knot.visible = k > .01;
    if (knot.visible) shape(knot, (u, v, o) => {
      const x = u * 2 - 1, y = v * 2 - 1, kx = .185 * mix(1.7, 1, k), ky = .235 * mix(1.15, 1, k);
      o[0] = x * kx * (1 + .10 * y * y) + y * .02; o[1] = y * ky * (1 - .10 * x * x) + .01;
      const dome = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x), 2.6)), .5) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(y), 3.4)), .5);
      o[2] = D + .10 + dome * .40 * mix(.2, 1, k) + dome * .014 * Math.cos(x * 10 + y * 1.6);
    });
  }

  // ---------- cartellino ----------
  const tag = new T.Group(); pack.add(tag);
  {
    const TW = .98, TH = .56, s = new T.Shape(), c = .15;
    s.moveTo(-TW / 2, -TH / 2); s.lineTo(TW / 2 - c, -TH / 2); s.lineTo(TW / 2, -TH / 2 + c); s.lineTo(TW / 2, TH / 2 - c);
    s.lineTo(TW / 2 - c, TH / 2); s.lineTo(-TW / 2, TH / 2); s.closePath();
    const hole = new T.Path(); hole.absarc(TW / 2 - .11, 0, .032, 0, 7, true); s.holes.push(hole);
    const g = new T.ShapeGeometry(s, 16), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / TW + .5, p.getY(i) / TH + .5);
    const cv = document.createElement('canvas'); cv.width = 784; cv.height = 448; const x = cv.getContext('2d');
    x.fillStyle = '#fffaf0'; x.fillRect(0, 0, 784, 448);
    x.fillStyle = '#4a2622'; x.font = '186px Mano'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.translate(335, 232); x.rotate(-.05); x.fillText('Per te', 0, 0);
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16;
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: t, color: 0xffffff, roughness: .9, envMapIntensity: .7, side: T.DoubleSide }));
    m.castShadow = m.receiveShadow = true; m.position.set(-.86, 1.12, D + .11); m.rotation.set(.05, .07, -.34);
    const from = new T.Vector3(TW / 2 - .11, 0, .01).applyEuler(m.rotation).add(m.position);
    const curve = new T.CatmullRomCurve3([from, new T.Vector3(-.26, .72, D + .10), new T.Vector3(-.16, .36, D + .13), new T.Vector3(-.03, .12, D + .3)]);
    const cord = new T.Mesh(new T.TubeGeometry(curve, 40, .014, 6), new T.MeshStandardMaterial({ color: 0xc9ad7f, roughness: .9 }));
    cord.castShadow = true; tag.add(m, cord);
  }
  function poseTag(p) {
    const q = smooth(.18, .95, p);
    tag.visible = q < 1; tag.position.set(-2.6 * q, .5 * q, .25 * Math.sin(Math.PI * q)); tag.rotation.z = .5 * q;
  }

  // ---------- la scatola: la foto ritagliata sul contorno della confezione ----------
  {
    const pts = [[32, 62], [37, 56], [657, 56], [662, 62], [659, 497], [654, 501], [39, 501], [34, 496]], k = 2.5 / 632;
    const s = new T.Shape(pts.map(([x, y]) => new T.Vector2((x - 347) * k, (271 - y) * k)));
    const g = new T.ShapeGeometry(s), uv = g.attributes.uv;
    const p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) / k + 347) / 720, 1 - (271 - p.getY(i) / k) / 540);
    const box = new T.Group(); box.position.set(0, .82, 0); pack.add(box);
    const face = new T.Mesh(g, new T.MeshBasicMaterial({ map: photo, color: 0xfff3e6 })); face.position.z = .37;
    const body = new T.Mesh(new T.BoxGeometry(2.44, 1.72, .35), new T.MeshStandardMaterial({ color: 0x7c1526, roughness: .8 }));
    body.position.set(0, -.02, .18); body.castShadow = true; box.add(face, body);
    scene.box = box;
  }

  const api = {
    // S = pixel per unità sul piano superiore del pacco; (cx, cy) = centro del pacco nel canvas
    layout(w, h, S, cx, cy, dpr) {
      renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
      const dist = CAM - D;
      camera.fov = 2 * Math.atan(h / S / 2 / dist) * 180 / Math.PI; camera.aspect = w / h;
      camera.position.set(0, 0, CAM);
      camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
      camera.updateProjectionMatrix();
    },
    // ribbon, lift, open: 0..1
    pose({ ribbon: r, lift, open }) {
      scene.box.visible = !!photo && open > .02;  // senza foto resta il nome scritto nella pagina
      for (const f of flaps) poseFlap(f, open, lift);
      poseRibbon(r); poseTag(r);
      renderer.render(scene, camera);
    }
  };
  return api;
}
