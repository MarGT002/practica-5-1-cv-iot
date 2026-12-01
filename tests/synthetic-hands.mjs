/**
 * Generador de manos SINTÉTICAS (21 landmarks) para probar el motor de gestos sin cámara.
 * Coordenadas "world" en metros (x a la derecha de la CÁMARA, y hacia abajo, z negativo = hacia la cámara),
 * con la palma de frente a la cámara. Luego se aplica la inclinación (roll/pitch desde el punto de vista de la persona)
 * y se proyecta a coordenadas normalizadas de imagen.
 */
const rad = (d) => (d * Math.PI) / 180;

// Bases de los dedos (MCP) relativas a la muñeca, mano con dedos hacia arriba
const MCP = { index: [0.022, -0.08], middle: [0, -0.085], ring: [-0.02, -0.08], pinky: [-0.038, -0.07] };
const SEG = { index: [0.04, 0.025, 0.02], middle: [0.044, 0.028, 0.021], ring: [0.041, 0.026, 0.02], pinky: [0.032, 0.02, 0.018] };

/**
 * Dedo como cadena en el plano y-z: cada articulación dobla `curl` grados hacia la palma (hacia la cámara, -z).
 */
function finger(base, segs, curl) {
  const pts = [{ x: base[0], y: base[1], z: 0 }];
  let ang = 0;            // 0 = apuntando hacia arriba (-y)
  for (const len of segs) {
    ang += curl;
    const p = pts[pts.length - 1];
    pts.push({ x: p.x, y: p.y - len * Math.cos(rad(ang)), z: p.z - len * Math.sin(rad(ang)) });
  }
  return pts;          // [MCP, PIP, DIP, TIP]
}

/**
 * @param {object} o
 * @param {{index?:number,middle?:number,ring?:number,pinky?:number}} [o.curl] grados por articulación (0 extendido, ~80 puño)
 * @param {'out'|'in'|'up'|'pinch'} [o.thumb]
 * @param {number} [o.roll]  inclinación lateral (+ = hacia la derecha de la persona)
 * @param {number} [o.pitch] inclinación hacia la cámara (+ = dedos hacia la cámara)
 */
export function makeHand({ curl = {}, thumb = 'out', roll = 0, pitch = 0, side = 'left', noise = 0, seed = 1 } = {}) {
  const c = { index: 0, middle: 0, ring: 0, pinky: 0, ...curl };
  const P = new Array(21);
  P[0] = { x: 0, y: 0, z: 0 };
  const put = (name, i0) => finger(MCP[name], SEG[name], c[name]).forEach((p, k) => { P[i0 + k] = p; });
  put('index', 5); put('middle', 9); put('ring', 13); put('pinky', 17);

  // Pulgar: CMC, MCP, IP, TIP
  P[1] = { x: 0.025, y: -0.02, z: -0.005 };
  P[2] = { x: 0.045, y: -0.038, z: -0.01 };
  if (thumb === 'out') {                    // separado hacia el lado (L)
    P[3] = { x: 0.07, y: -0.05, z: -0.012 };
    P[4] = { x: 0.095, y: -0.062, z: -0.014 };
  } else if (thumb === 'up') {              // apuntando hacia arriba (pulgar arriba)
    P[2] = { x: 0.035, y: -0.05, z: -0.015 };
    P[3] = { x: 0.036, y: -0.085, z: -0.016 };
    P[4] = { x: 0.037, y: -0.115, z: -0.017 };
  } else if (thumb === 'pinch') {           // punta del pulgar junto a la punta del índice
    const tip = P[8];
    P[3] = { x: (P[2].x + tip.x) / 2 + 0.012, y: (P[2].y + tip.y) / 2, z: (P[2].z + tip.z) / 2 };
    P[4] = { x: tip.x + 0.006, y: tip.y + 0.004, z: tip.z };
  } else {                                  // 'in': doblado sobre la palma
    P[3] = { x: 0.03, y: -0.055, z: -0.03 };
    P[4] = { x: 0.012, y: -0.06, z: -0.04 };
  }

  // Ruido determinista opcional
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 2; };
  const W = P.map((p) => ({ x: p.x + noise * rnd(), y: p.y + noise * rnd(), z: p.z + noise * rnd() }));

  // Inclinación desde el punto de vista de la persona. La imagen NO está espejada:
  // inclinar hacia la derecha de la persona mueve los dedos hacia -x de la cámara.
  const r = rad(-roll);
  const q = rad(pitch);
  const world = W.map((p) => {
    // pitch: rotación sobre x (dedos hacia -z)
    const y1 = p.y * Math.cos(q) - p.z * Math.sin(q);
    const z1 = p.y * Math.sin(q) + p.z * Math.cos(q);
    // roll: rotación en el plano de la imagen
    const x2 = p.x * Math.cos(r) - y1 * Math.sin(r);
    const y2 = p.x * Math.sin(r) + y1 * Math.cos(r);
    return { x: x2, y: y2, z: z1 };
  });
  // Proyección simple a imagen normalizada (aspecto 1)
  const k = 2.5;
  const landmarks = world.map((p) => ({ x: 0.5 + p.x * k, y: 0.7 + p.y * k, z: p.z * k }));
  return { side, landmarks, world, aspect: 1 };
}

export const FIST = { index: 95, middle: 95, ring: 95, pinky: 95 };
