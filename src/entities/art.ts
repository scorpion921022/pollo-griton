/**
 * Vector cartoon cast drawn with Canvas2D (gradients, highlights, thick outlines).
 * Every character uses the same rig: body (with eyes; blink variant), two legs, wing/arm,
 * optional tail, a mouth interior that opens with the voice, an optional moving jaw
 * (birds) and an optional static beak on top. Coordinates are character space:
 * x → facing direction, y ↑, feet at y = 0, about 1.25 units tall.
 */

export type G = CanvasRenderingContext2D;

export interface PartSpec {
  rect: [number, number, number, number]; // x0, y0, x1, y1 in character space
  pivot: [number, number];
  z: number;
  draw: (g: G, blink: boolean) => void;
}

export interface CharacterDef {
  id: string;
  name: string;
  color: string; // accent for name tags and UI
  body: PartSpec;
  leg: PartSpec; // drawn around x = 0, instanced at legX
  legX: [number, number];
  wing: PartSpec;
  tail?: PartSpec;
  mouth: PartSpec; // dark interior, scaled by voice
  jaw?: PartSpec; // rotates open with voice
  beak?: PartSpec; // static, drawn above mouth
  bird: boolean;
}

export const OUTLINE = '#1b1b1b';
const LW = 0.034;

/* ----------------------------- helpers ----------------------------- */

function ell(g: G, x: number, y: number, rx: number, ry: number, rot = 0): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
}

function lin(g: G, y0: number, y1: number, stops: [number, string][]): CanvasGradient {
  const gr = g.createLinearGradient(0, y1, 0, y0);
  for (const [t, c] of stops) gr.addColorStop(t, c);
  return gr;
}

/** Fill the current path with a top-lit gradient, a soft highlight and an outline. */
function paint(g: G, path: () => void, base: string, light: string, dark: string, top: number, bottom: number, hl?: [number, number, number, number]): void {
  path();
  g.fillStyle = lin(g, bottom, top, [
    [0, light],
    [0.45, base],
    [1, dark],
  ]);
  g.fill();
  if (hl) {
    g.save();
    path();
    g.clip();
    ell(g, hl[0], hl[1], hl[2], hl[3], -0.5);
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fill();
    g.restore();
  }
  path();
  g.lineWidth = LW;
  g.strokeStyle = OUTLINE;
  g.lineJoin = 'round';
  g.stroke();
}

function solid(g: G, path: () => void, fill: string, stroke = true, lw = LW): void {
  path();
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.lineWidth = lw;
    g.strokeStyle = OUTLINE;
    g.lineJoin = 'round';
    g.stroke();
  }
}

/** Big cartoon eye with sclera, pupil and two glints; closed = happy arc. */
function eye(g: G, x: number, y: number, r: number, blink: boolean, look = 0.25): void {
  if (blink) {
    g.beginPath();
    g.arc(x, y - r * 0.2, r * 0.75, 0.15 * Math.PI, 0.85 * Math.PI);
    g.lineWidth = LW * 1.1;
    g.lineCap = 'round';
    g.strokeStyle = OUTLINE;
    g.stroke();
    return;
  }
  solid(g, () => ell(g, x, y, r * 0.86, r), '#ffffff');
  solid(g, () => ell(g, x + r * look, y - r * 0.05, r * 0.52, r * 0.62), '#1b1b1b', false);
  solid(g, () => ell(g, x + r * look + r * 0.18, y + r * 0.22, r * 0.18, r * 0.2), '#ffffff', false);
  solid(g, () => ell(g, x + r * look - r * 0.12, y - r * 0.28, r * 0.08, r * 0.08), '#ffffff', false);
}

function cheek(g: G, x: number, y: number, r: number, color = 'rgba(255,110,140,0.45)'): void {
  ell(g, x, y, r * 1.2, r * 0.7);
  g.fillStyle = color;
  g.fill();
}

function smile(g: G, x: number, y: number, w: number): void {
  g.beginPath();
  g.arc(x, y + w * 0.6, w * 0.7, -0.75 * Math.PI, -0.25 * Math.PI);
  g.lineWidth = LW * 0.9;
  g.lineCap = 'round';
  g.strokeStyle = OUTLINE;
  g.stroke();
}

/* ----------------------------- shared parts ----------------------------- */

const MOUTH_RECT: [number, number, number, number] = [-0.14, -0.12, 0.14, 0.12];
function mouthInterior(cx: number, cy: number, rx: number, ry: number): PartSpec {
  return {
    rect: [cx - rx - 0.04, cy - ry - 0.04, cx + rx + 0.04, cy + ry + 0.04],
    pivot: [cx, cy + ry * 0.6],
    z: 5,
    draw: (g) => {
      solid(g, () => ell(g, cx, cy, rx, ry), '#5a1222');
      g.save();
      ell(g, cx, cy, rx, ry);
      g.clip();
      solid(g, () => ell(g, cx + rx * 0.1, cy - ry * 0.75, rx * 0.7, ry * 0.5), '#ff6f8e', false);
      g.restore();
    },
  };
}
void MOUTH_RECT;

function birdLeg(color: string, len = 0.24): PartSpec {
  return {
    rect: [-0.12, -0.03, 0.2, len + 0.04],
    pivot: [0, len],
    z: 1,
    draw: (g) => {
      g.lineCap = 'round';
      g.strokeStyle = OUTLINE;
      g.lineWidth = 0.075;
      g.beginPath();
      g.moveTo(0, len);
      g.lineTo(0, 0.02);
      g.moveTo(-0.07, 0.01);
      g.lineTo(0.15, 0.01);
      g.stroke();
      g.strokeStyle = color;
      g.lineWidth = 0.042;
      g.stroke();
    },
  };
}

function pawLeg(fur: string, furDark: string, toe: string, len = 0.22, w = 0.12): PartSpec {
  return {
    rect: [-w - 0.03, -0.03, w + 0.06, len + 0.04],
    pivot: [0, len],
    z: 1,
    draw: (g) => {
      const path = () => {
        g.beginPath();
        g.roundRect(-w / 2, 0, w, len, [0.02, 0.02, w / 2, w / 2]);
      };
      paint(g, path, fur, fur, furDark, len, 0);
      solid(g, () => {
        g.beginPath();
        g.roundRect(-w / 2 - 0.005, 0, w + 0.03, 0.065, [0.03, 0.03, 0.03, 0.03]);
      }, toe);
    },
  };
}

function featherWing(base: string, dark: string, x: number, y: number, s = 1): PartSpec {
  return {
    rect: [x - 0.36 * s, y - 0.24 * s, x + 0.08, y + 0.08],
    pivot: [x, y],
    z: 7,
    draw: (g) => {
      const path = () => {
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x - 0.05 * s, y + 0.02, x - 0.3 * s, y - 0.02 * s, x - 0.33 * s, y - 0.16 * s);
        g.bezierCurveTo(x - 0.24 * s, y - 0.12 * s, x - 0.22 * s, y - 0.22 * s, x - 0.12 * s, y - 0.18 * s);
        g.bezierCurveTo(x - 0.04 * s, y - 0.2 * s, x + 0.04, y - 0.1 * s, x, y);
      };
      paint(g, path, base, base, dark, y, y - 0.22 * s);
    },
  };
}

function pawArm(fur: string, dark: string, x: number, y: number): PartSpec {
  // A short rounded paw that pokes forward from the side of the belly.
  const px = x + 0.16;
  return {
    rect: [px - 0.14, y - 0.2, px + 0.2, y + 0.08],
    pivot: [px, y],
    z: 7,
    draw: (g) => {
      const path = () => ell(g, px + 0.05, y - 0.07, 0.13, 0.075, -0.6);
      paint(g, path, fur, fur, dark, y, y - 0.15);
      g.beginPath();
      g.moveTo(px + 0.1, y - 0.14);
      g.lineTo(px + 0.13, y - 0.1);
      g.lineWidth = 0.014;
      g.strokeStyle = OUTLINE;
      g.stroke();
    },
  };
}

/* ----------------------------- the cast ----------------------------- */

function chicken(): CharacterDef {
  const cx = -0.02;
  const cy = 0.6;
  return {
    id: 'pollo',
    name: 'Pollo',
    color: '#ff4b3a',
    bird: true,
    legX: [-0.1, 0.08],
    leg: birdLeg('#ff9a1e'),
    body: {
      rect: [-0.56, 0.12, 0.5, 1.32],
      pivot: [0, 0.2],
      z: 3,
      draw: (g, blink) => {
        // Tail feathers
        for (let i = 0; i < 3; i += 1) {
          solid(g, () => ell(g, -0.42 - i * 0.02, 0.72 + i * 0.09, 0.11, 0.07, 0.7 - i * 0.25), '#f2ece4');
        }
        // Comb
        for (const [x, y, r] of [
          [0.02, 1.2, 0.08],
          [0.13, 1.17, 0.07],
          [-0.09, 1.16, 0.065],
        ]) solid(g, () => ell(g, x, y, r, r), '#ff3b30');
        paint(g, () => ell(g, cx, cy, 0.42, 0.5), '#ffffff', '#ffffff', '#dcd5cc', 1.1, 0.1, [-0.14, 0.86, 0.12, 0.08]);
        // Belly shade
        g.save();
        ell(g, cx, cy, 0.42, 0.5);
        g.clip();
        ell(g, cx + 0.05, 0.28, 0.36, 0.2);
        g.fillStyle = 'rgba(214,204,190,0.55)';
        g.fill();
        g.restore();
        ell(g, cx, cy, 0.42, 0.5);
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
        // Wattle
        solid(g, () => ell(g, 0.36, 0.72, 0.045, 0.075), '#ff3b30');
        eye(g, 0.2, 0.92, 0.1, blink);
        cheek(g, 0.25, 0.78, 0.06);
      },
    },
    mouth: mouthInterior(0.4, 0.8, 0.06, 0.05),
    beak: {
      rect: [0.26, 0.76, 0.6, 0.98],
      pivot: [0.3, 0.84],
      z: 8,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.3, 0.92);
          g.quadraticCurveTo(0.5, 0.92, 0.56, 0.84);
          g.lineTo(0.3, 0.81);
          g.closePath();
        }, '#ffb21e', '#ffd36b', '#e58a00', 0.92, 0.8);
      },
    },
    jaw: {
      rect: [0.26, 0.66, 0.56, 0.86],
      pivot: [0.31, 0.82],
      z: 6,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.31, 0.82);
          g.lineTo(0.5, 0.8);
          g.quadraticCurveTo(0.44, 0.73, 0.31, 0.74);
          g.closePath();
        }, '#ff9a1e', '#ffc04d', '#d97a00', 0.82, 0.73);
      },
    },
    wing: featherWing('#f6f1ea', '#d8cfc4', 0.02, 0.68),
  };
}

function duck(): CharacterDef {
  return {
    id: 'pato',
    name: 'Pato',
    color: '#ffc83a',
    bird: true,
    legX: [-0.1, 0.08],
    leg: birdLeg('#ff8a1e'),
    body: {
      rect: [-0.56, 0.12, 0.5, 1.3],
      pivot: [0, 0.2],
      z: 3,
      draw: (g, blink) => {
        solid(g, () => ell(g, -0.44, 0.62, 0.13, 0.07, 0.5), '#ffd84d');
        // Hair tuft
        g.beginPath();
        g.moveTo(0.0, 1.06);
        g.quadraticCurveTo(-0.04, 1.24, 0.07, 1.22);
        g.quadraticCurveTo(0.04, 1.14, 0.1, 1.06);
        g.fillStyle = '#ffd84d';
        g.fill();
        g.lineWidth = LW;
        g.stroke();
        paint(g, () => ell(g, -0.02, 0.58, 0.43, 0.49), '#ffd23a', '#ffe98a', '#e8a51a', 1.07, 0.1, [-0.15, 0.85, 0.12, 0.08]);
        eye(g, 0.18, 0.9, 0.1, blink);
        cheek(g, 0.22, 0.76, 0.06);
      },
    },
    mouth: mouthInterior(0.42, 0.79, 0.07, 0.04),
    beak: {
      rect: [0.24, 0.74, 0.7, 0.96],
      pivot: [0.3, 0.82],
      z: 8,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.28, 0.9);
          g.quadraticCurveTo(0.6, 0.94, 0.66, 0.84);
          g.quadraticCurveTo(0.6, 0.8, 0.28, 0.8);
          g.closePath();
        }, '#ff9a2e', '#ffc06a', '#e07400', 0.92, 0.8);
      },
    },
    jaw: {
      rect: [0.24, 0.64, 0.66, 0.84],
      pivot: [0.3, 0.8],
      z: 6,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.3, 0.8);
          g.lineTo(0.6, 0.79);
          g.quadraticCurveTo(0.56, 0.71, 0.3, 0.73);
          g.closePath();
        }, '#ff8a1e', '#ffb04d', '#cc6a00', 0.8, 0.71);
      },
    },
    wing: featherWing('#ffe066', '#e3a817', 0.0, 0.66),
  };
}

function penguin(): CharacterDef {
  return {
    id: 'pingu',
    name: 'Pingüino',
    color: '#2f8cff',
    bird: true,
    legX: [-0.1, 0.1],
    leg: birdLeg('#ff9a1e', 0.2),
    body: {
      rect: [-0.52, 0.1, 0.5, 1.32],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        paint(g, () => ell(g, -0.02, 0.62, 0.42, 0.56), '#26324a', '#3f5175', '#141b2b', 1.18, 0.06, [-0.18, 0.96, 0.1, 0.07]);
        // Belly + face
        g.save();
        ell(g, -0.02, 0.62, 0.42, 0.56);
        g.clip();
        solid(g, () => ell(g, 0.12, 0.52, 0.27, 0.4), '#fdfbf6', false);
        solid(g, () => ell(g, 0.16, 0.92, 0.2, 0.17), '#fdfbf6', false);
        g.restore();
        ell(g, -0.02, 0.62, 0.42, 0.56);
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
        eye(g, 0.2, 0.94, 0.085, blink);
        cheek(g, 0.27, 0.82, 0.05);
      },
    },
    mouth: mouthInterior(0.4, 0.84, 0.05, 0.035),
    beak: {
      rect: [0.3, 0.8, 0.56, 0.96],
      pivot: [0.34, 0.86],
      z: 8,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.33, 0.92);
          g.quadraticCurveTo(0.48, 0.91, 0.52, 0.87);
          g.lineTo(0.33, 0.85);
          g.closePath();
        }, '#ffa21e', '#ffcc66', '#e07a00', 0.92, 0.85);
      },
    },
    jaw: {
      rect: [0.3, 0.74, 0.52, 0.88],
      pivot: [0.34, 0.86],
      z: 6,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.34, 0.86);
          g.lineTo(0.48, 0.85);
          g.quadraticCurveTo(0.44, 0.8, 0.34, 0.8);
          g.closePath();
        }, '#ff8a1e', '#ffb04d', '#cc6a00', 0.86, 0.8);
      },
    },
    wing: {
      rect: [-0.2, 0.3, 0.1, 0.8],
      pivot: [-0.02, 0.74],
      z: 7,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(-0.02, 0.76);
          g.quadraticCurveTo(-0.2, 0.6, -0.12, 0.36);
          g.quadraticCurveTo(0.02, 0.5, 0.06, 0.7);
          g.closePath();
        }, '#26324a', '#3f5175', '#141b2b', 0.76, 0.36);
      },
    },
  };
}

function frog(): CharacterDef {
  return {
    id: 'rana',
    name: 'Rana',
    color: '#4fc232',
    bird: false,
    legX: [-0.16, 0.14],
    leg: pawLeg('#5cc23a', '#3a8f22', '#3a8f22', 0.2, 0.13),
    body: {
      rect: [-0.56, 0.1, 0.58, 1.2],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        // Eye bumps
        paint(g, () => ell(g, -0.06, 0.98, 0.15, 0.15), '#66d143', '#9be87a', '#3f9a26', 1.13, 0.84);
        paint(g, () => ell(g, 0.26, 0.98, 0.15, 0.15), '#66d143', '#9be87a', '#3f9a26', 1.13, 0.84);
        paint(g, () => ell(g, 0.02, 0.54, 0.52, 0.42), '#66d143', '#9be87a', '#3a8f22', 0.96, 0.12, [-0.2, 0.78, 0.13, 0.07]);
        g.save();
        ell(g, 0.02, 0.54, 0.52, 0.42);
        g.clip();
        solid(g, () => ell(g, 0.1, 0.3, 0.38, 0.22), '#d9f5a6', false);
        // Spots
        for (const [x, y, r] of [
          [-0.3, 0.7, 0.05],
          [-0.18, 0.56, 0.035],
          [-0.38, 0.5, 0.03],
        ]) solid(g, () => ell(g, x, y, r, r), '#3f9a26', false);
        g.restore();
        ell(g, 0.02, 0.54, 0.52, 0.42);
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
        eye(g, -0.06, 1.0, 0.095, blink);
        eye(g, 0.26, 1.0, 0.095, blink);
        cheek(g, 0.38, 0.64, 0.06);
        smile(g, 0.3, 0.62, 0.18);
      },
    },
    mouth: mouthInterior(0.3, 0.6, 0.16, 0.09),
    wing: pawArm('#66d143', '#3a8f22', 0.12, 0.5),
  };
}

function pig(): CharacterDef {
  return {
    id: 'cerdo',
    name: 'Cerdito',
    color: '#ff7ab8',
    bird: false,
    legX: [-0.14, 0.12],
    leg: pawLeg('#ffa6c2', '#e97a9c', '#b8526f'),
    body: {
      rect: [-0.62, 0.1, 0.62, 1.24],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        // Curly tail
        g.beginPath();
        g.moveTo(-0.46, 0.6);
        g.bezierCurveTo(-0.62, 0.62, -0.6, 0.78, -0.52, 0.74);
        g.bezierCurveTo(-0.46, 0.7, -0.54, 0.64, -0.58, 0.7);
        g.lineWidth = 0.05;
        g.lineCap = 'round';
        g.strokeStyle = OUTLINE;
        g.stroke();
        g.lineWidth = 0.025;
        g.strokeStyle = '#ffa6c2';
        g.stroke();
        // Ears
        for (const x of [-0.12, 0.12]) {
          paint(g, () => {
            g.beginPath();
            g.moveTo(x - 0.1, 1.0);
            g.lineTo(x + 0.02, 1.2);
            g.lineTo(x + 0.1, 0.98);
            g.closePath();
          }, '#ff9bbb', '#ffc4d6', '#e97a9c', 1.2, 0.98);
        }
        paint(g, () => ell(g, 0, 0.6, 0.5, 0.46), '#ffa6c2', '#ffd0de', '#e97a9c', 1.06, 0.14, [-0.18, 0.86, 0.13, 0.08]);
        eye(g, 0.18, 0.84, 0.085, blink);
        // Snout
        paint(g, () => ell(g, 0.42, 0.7, 0.13, 0.11), '#ff8fb1', '#ffc0d3', '#e0668c', 0.81, 0.59);
        solid(g, () => ell(g, 0.39, 0.7, 0.025, 0.04), '#9b3657', false);
        solid(g, () => ell(g, 0.46, 0.7, 0.025, 0.04), '#9b3657', false);
        cheek(g, 0.22, 0.66, 0.065);
        smile(g, 0.34, 0.52, 0.14);
      },
    },
    mouth: mouthInterior(0.34, 0.5, 0.1, 0.07),
    wing: pawArm('#ffa6c2', '#e97a9c', 0.08, 0.52),
  };
}

function cat(): CharacterDef {
  return {
    id: 'gato',
    name: 'Gato',
    color: '#ff8a1e',
    bird: false,
    legX: [-0.14, 0.12],
    leg: pawLeg('#ffa340', '#e07a14', '#fff1dc'),
    tail: {
      rect: [-0.86, 0.3, -0.3, 1.1],
      pivot: [-0.38, 0.4],
      z: 2,
      draw: (g) => {
        g.beginPath();
        g.moveTo(-0.38, 0.4);
        g.bezierCurveTo(-0.7, 0.4, -0.8, 0.7, -0.66, 1.0);
        g.lineWidth = 0.13;
        g.lineCap = 'round';
        g.strokeStyle = OUTLINE;
        g.stroke();
        g.lineWidth = 0.075;
        g.strokeStyle = '#ffa340';
        g.stroke();
      },
    },
    body: {
      rect: [-0.56, 0.1, 0.56, 1.32],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        for (const x of [-0.18, 0.2]) {
          paint(g, () => {
            g.beginPath();
            g.moveTo(x - 0.13, 1.0);
            g.lineTo(x, 1.27);
            g.lineTo(x + 0.13, 1.0);
            g.closePath();
          }, '#ffa340', '#ffc47a', '#e07a14', 1.27, 1.0);
          solid(g, () => {
            g.beginPath();
            g.moveTo(x - 0.06, 1.03);
            g.lineTo(x, 1.18);
            g.lineTo(x + 0.06, 1.03);
            g.closePath();
          }, '#ffb3c6', false);
        }
        paint(g, () => ell(g, 0, 0.62, 0.46, 0.5), '#ffa340', '#ffc47a', '#dd7410', 1.12, 0.12, [-0.18, 0.92, 0.12, 0.08]);
        g.save();
        ell(g, 0, 0.62, 0.46, 0.5);
        g.clip();
        solid(g, () => ell(g, 0.16, 0.36, 0.26, 0.24), '#fff1dc', false);
        g.strokeStyle = '#d8650a';
        g.lineWidth = 0.035;
        g.lineCap = 'round';
        for (const [x, y] of [
          [-0.3, 0.9],
          [-0.38, 0.72],
          [-0.34, 0.54],
          [0.02, 1.08],
        ]) {
          g.beginPath();
          g.moveTo(x - 0.08, y);
          g.lineTo(x + 0.08, y + 0.02);
          g.stroke();
        }
        g.restore();
        ell(g, 0, 0.62, 0.46, 0.5);
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
        eye(g, 0.18, 0.88, 0.09, blink);
        cheek(g, 0.24, 0.72, 0.06);
        solid(g, () => ell(g, 0.4, 0.76, 0.04, 0.03), '#ff6f8e');
        g.strokeStyle = OUTLINE;
        g.lineWidth = 0.014;
        for (const dy of [0.02, -0.03]) {
          g.beginPath();
          g.moveTo(0.36, 0.72 + dy);
          g.lineTo(0.56, 0.74 + dy * 2);
          g.stroke();
        }
        smile(g, 0.36, 0.62, 0.12);
      },
    },
    mouth: mouthInterior(0.36, 0.6, 0.08, 0.07),
    wing: pawArm('#ffa340', '#dd7410', 0.06, 0.54),
  };
}

function cow(): CharacterDef {
  return {
    id: 'vaca',
    name: 'Vaca',
    color: '#8b5a3c',
    bird: false,
    legX: [-0.14, 0.12],
    leg: pawLeg('#ffffff', '#d6d0c8', '#3b2b22'),
    body: {
      rect: [-0.62, 0.1, 0.62, 1.32],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        // Horns
        for (const x of [-0.14, 0.16]) {
          paint(g, () => {
            g.beginPath();
            g.moveTo(x - 0.05, 1.04);
            g.quadraticCurveTo(x - 0.02, 1.28, x + 0.1, 1.24);
            g.quadraticCurveTo(x + 0.04, 1.16, x + 0.05, 1.04);
            g.closePath();
          }, '#f3e3c3', '#fff6e2', '#cdb68a', 1.26, 1.04);
        }
        // Ears
        solid(g, () => ell(g, -0.42, 0.98, 0.12, 0.06, -0.3), '#ffffff');
        paint(g, () => ell(g, 0, 0.62, 0.48, 0.5), '#ffffff', '#ffffff', '#d8d2ca', 1.12, 0.12, [-0.18, 0.92, 0.12, 0.08]);
        g.save();
        ell(g, 0, 0.62, 0.48, 0.5);
        g.clip();
        for (const [x, y, rx, ry, r] of [
          [-0.3, 0.56, 0.16, 0.12, 0.4],
          [-0.1, 0.98, 0.14, 0.09, -0.2],
          [0.04, 0.3, 0.13, 0.08, 0.1],
        ]) solid(g, () => ell(g, x, y, rx, ry, r), '#2b2b2b', false);
        g.restore();
        ell(g, 0, 0.62, 0.48, 0.5);
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
        eye(g, 0.16, 0.9, 0.085, blink);
        paint(g, () => ell(g, 0.38, 0.66, 0.16, 0.13), '#ffb3c1', '#ffd6de', '#e88a9c', 0.79, 0.53);
        solid(g, () => ell(g, 0.34, 0.68, 0.025, 0.035), '#9b3657', false);
        solid(g, () => ell(g, 0.44, 0.68, 0.025, 0.035), '#9b3657', false);
        smile(g, 0.36, 0.5, 0.13);
      },
    },
    mouth: mouthInterior(0.36, 0.5, 0.1, 0.07),
    wing: pawArm('#ffffff', '#d6d0c8', 0.06, 0.52),
  };
}

function sheep(): CharacterDef {
  return {
    id: 'oveja',
    name: 'Oveja',
    color: '#c9b8ff',
    bird: false,
    legX: [-0.14, 0.12],
    leg: pawLeg('#3b3346', '#241f2b', '#151218', 0.22, 0.1),
    body: {
      rect: [-0.62, 0.1, 0.66, 1.3],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        const puffs: [number, number, number][] = [];
        for (let i = 0; i < 12; i += 1) {
          const a = (i / 12) * Math.PI * 2;
          puffs.push([Math.cos(a) * 0.4 - 0.04, 0.64 + Math.sin(a) * 0.4, 0.16]);
        }
        // Outline pass then fill pass so the cloud reads as one shape.
        for (const [x, y, r] of puffs) {
          ell(g, x, y, r + 0.017, r + 0.017);
          g.fillStyle = OUTLINE;
          g.fill();
        }
        ell(g, -0.04, 0.64, 0.42, 0.42);
        g.fillStyle = OUTLINE;
        g.fill();
        for (const [x, y, r] of puffs) {
          ell(g, x, y, r, r);
          g.fillStyle = lin(g, y - r, y + r, [
            [0, '#ffffff'],
            [1, '#e2dcf0'],
          ]);
          g.fill();
        }
        solid(g, () => ell(g, -0.04, 0.64, 0.4, 0.4), '#f7f4ff', false);
        // Face
        paint(g, () => ell(g, 0.3, 0.8, 0.2, 0.25, -0.2), '#3b3346', '#5a4f6a', '#241f2b', 1.04, 0.56);
        solid(g, () => ell(g, 0.12, 0.94, 0.1, 0.05, 0.4), '#3b3346');
        eye(g, 0.33, 0.88, 0.075, blink);
        cheek(g, 0.38, 0.74, 0.05);
        g.beginPath();
        g.arc(0.38, 0.72, 0.06, 0.2 * Math.PI, 0.8 * Math.PI);
        g.lineWidth = 0.025;
        g.strokeStyle = '#f7f4ff';
        g.stroke();
      },
    },
    mouth: mouthInterior(0.38, 0.66, 0.07, 0.06),
    wing: pawArm('#3b3346', '#241f2b', 0.04, 0.5),
  };
}

function fox(): CharacterDef {
  return {
    id: 'zorro',
    name: 'Zorro',
    color: '#ff6a1e',
    bird: false,
    legX: [-0.14, 0.12],
    leg: pawLeg('#3a2a22', '#241812', '#1a110c', 0.22, 0.1),
    tail: {
      rect: [-0.95, 0.2, -0.25, 0.95],
      pivot: [-0.36, 0.4],
      z: 2,
      draw: (g) => {
        const path = () => {
          g.beginPath();
          g.moveTo(-0.36, 0.48);
          g.bezierCurveTo(-0.6, 0.62, -0.92, 0.6, -0.88, 0.32);
          g.bezierCurveTo(-0.76, 0.42, -0.56, 0.3, -0.36, 0.32);
          g.closePath();
        };
        paint(g, path, '#ff7a26', '#ffa45c', '#d9560c', 0.62, 0.3);
        g.save();
        path();
        g.clip();
        solid(g, () => ell(g, -0.86, 0.42, 0.12, 0.16), '#fff6ea', false);
        g.restore();
        path();
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
      },
    },
    body: {
      rect: [-0.56, 0.1, 0.62, 1.34],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        for (const x of [-0.16, 0.18]) {
          paint(g, () => {
            g.beginPath();
            g.moveTo(x - 0.13, 1.0);
            g.lineTo(x + 0.01, 1.3);
            g.lineTo(x + 0.13, 1.0);
            g.closePath();
          }, '#ff7a26', '#ffa45c', '#d9560c', 1.3, 1.0);
          solid(g, () => {
            g.beginPath();
            g.moveTo(x - 0.035, 1.22);
            g.lineTo(x + 0.01, 1.3);
            g.lineTo(x + 0.055, 1.22);
            g.closePath();
          }, '#2b1d14', false);
        }
        paint(g, () => ell(g, 0, 0.62, 0.45, 0.5), '#ff7a26', '#ffa45c', '#d4520a', 1.12, 0.12, [-0.18, 0.92, 0.12, 0.08]);
        g.save();
        ell(g, 0, 0.62, 0.45, 0.5);
        g.clip();
        solid(g, () => ell(g, 0.2, 0.36, 0.22, 0.26), '#fff6ea', false);
        solid(g, () => ell(g, 0.36, 0.72, 0.2, 0.12), '#fff6ea', false);
        g.restore();
        ell(g, 0, 0.62, 0.45, 0.5);
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
        // Muzzle point
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.32, 0.82);
          g.quadraticCurveTo(0.56, 0.78, 0.6, 0.72);
          g.quadraticCurveTo(0.46, 0.64, 0.32, 0.66);
          g.closePath();
        }, '#fff6ea', '#ffffff', '#e8dccb', 0.82, 0.64);
        solid(g, () => ell(g, 0.6, 0.73, 0.035, 0.03), '#1b1b1b');
        eye(g, 0.18, 0.9, 0.085, blink, 0.35);
        cheek(g, 0.24, 0.76, 0.055);
      },
    },
    mouth: mouthInterior(0.44, 0.62, 0.08, 0.06),
    wing: pawArm('#ff7a26', '#d4520a', 0.06, 0.54),
  };
}

function owl(): CharacterDef {
  return {
    id: 'buho',
    name: 'Búho',
    color: '#8a5cf6',
    bird: true,
    legX: [-0.1, 0.1],
    leg: birdLeg('#f0b13a', 0.2),
    body: {
      rect: [-0.56, 0.1, 0.56, 1.34],
      pivot: [0, 0.18],
      z: 3,
      draw: (g, blink) => {
        // Ear tufts
        for (const x of [-0.24, 0.24]) {
          paint(g, () => {
            g.beginPath();
            g.moveTo(x - 0.12, 1.02);
            g.lineTo(x + Math.sign(x) * 0.06, 1.3);
            g.lineTo(x + 0.12 * Math.sign(x) * -0.2 + 0.06, 1.02);
            g.closePath();
          }, '#8a5a3c', '#b07a52', '#5e3a24', 1.3, 1.02);
        }
        paint(g, () => ell(g, 0, 0.64, 0.46, 0.52), '#8a5a3c', '#b07a52', '#5a3620', 1.16, 0.12, [-0.2, 0.96, 0.1, 0.07]);
        g.save();
        ell(g, 0, 0.64, 0.46, 0.52);
        g.clip();
        solid(g, () => ell(g, 0.04, 0.4, 0.3, 0.26), '#e8cfa6', false);
        g.strokeStyle = '#b58a5c';
        g.lineWidth = 0.022;
        for (const [x, y] of [
          [-0.06, 0.44],
          [0.1, 0.38],
          [0.02, 0.28],
          [0.16, 0.5],
        ]) {
          g.beginPath();
          g.arc(x, y, 0.04, 0.1 * Math.PI, 0.9 * Math.PI);
          g.stroke();
        }
        g.restore();
        ell(g, 0, 0.64, 0.46, 0.52);
        g.lineWidth = LW;
        g.strokeStyle = OUTLINE;
        g.stroke();
        // Face disc
        solid(g, () => ell(g, -0.06, 0.88, 0.17, 0.17), '#f4e2c2');
        solid(g, () => ell(g, 0.24, 0.88, 0.17, 0.17), '#f4e2c2');
        eye(g, -0.04, 0.88, 0.12, blink, 0.2);
        eye(g, 0.26, 0.88, 0.12, blink, 0.2);
      },
    },
    mouth: mouthInterior(0.12, 0.72, 0.05, 0.04),
    beak: {
      rect: [0.04, 0.68, 0.22, 0.86],
      pivot: [0.12, 0.8],
      z: 8,
      draw: (g) => {
        paint(g, () => {
          g.beginPath();
          g.moveTo(0.07, 0.82);
          g.lineTo(0.19, 0.82);
          g.lineTo(0.13, 0.72);
          g.closePath();
        }, '#f0b13a', '#ffd27a', '#c98a10', 0.82, 0.72);
      },
    },
    wing: featherWing('#7a4c30', '#4e2e1a', 0.0, 0.7, 1.1),
  };
}

export const CHARACTERS: CharacterDef[] = [chicken(), duck(), penguin(), frog(), pig(), cat(), cow(), sheep(), fox(), owl()];

export function getCharacter(id: string | undefined): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

/* ----------------------------- rasterising ----------------------------- */

export const PPU = 220;

export function rasterize(spec: PartSpec, blink = false): HTMLCanvasElement {
  const [x0, y0, x1, y1] = spec.rect;
  const c = document.createElement('canvas');
  c.width = Math.ceil((x1 - x0) * PPU);
  c.height = Math.ceil((y1 - y0) * PPU);
  const g = c.getContext('2d')!;
  g.setTransform(PPU, 0, 0, -PPU, -x0 * PPU, y1 * PPU);
  spec.draw(g, blink);
  return c;
}

/** Static portrait for menus: composites all parts at rest. */
export function portrait(def: CharacterDef, size = 160): string {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const s = size / 1.55;
  g.setTransform(s, 0, 0, -s, size * 0.5, size * 0.95);
  const parts: { spec: PartSpec; dx: number }[] = [
    { spec: def.leg, dx: def.legX[0] },
    { spec: def.leg, dx: def.legX[1] },
    { spec: def.body, dx: 0 },
    { spec: def.wing, dx: 0 },
  ];
  if (def.tail) parts.push({ spec: def.tail, dx: 0 });
  if (def.jaw) parts.push({ spec: def.jaw, dx: 0 });
  if (def.beak) parts.push({ spec: def.beak, dx: 0 });
  parts.sort((a, b) => a.spec.z - b.spec.z);
  for (const p of parts) {
    g.save();
    g.translate(p.dx, 0);
    p.spec.draw(g, false);
    g.restore();
  }
  return c.toDataURL();
}
