import * as THREE from 'three';

let cachedHumanoidGeometry = null;

function randomNormalPair() {
  const u1 = Math.max(1e-6, Math.random());
  const u2 = Math.random();
  const mag = Math.sqrt(-2.0 * Math.log(u1));
  return [mag * Math.cos(2 * Math.PI * u2), mag * Math.sin(2 * Math.PI * u2)];
}

function sampleEllipsoidShell(cx, cy, cz, rx, ry, rz, shellBias = 0.86) {
  const theta = Math.random() * Math.PI * 2;
  const u = Math.random() * 2 - 1;
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  const r = THREE.MathUtils.lerp(Math.pow(Math.random(), 0.35), 1.0, shellBias);
  return [
    cx + rx * r * s * Math.cos(theta),
    cy + ry * r * u,
    cz + rz * r * s * Math.sin(theta)
  ];
}

function sampleTaperedLimb(x0, y0, z0, x1, y1, z1, r0, r1, shellBias = 0.85) {
  const t = Math.random();
  const bx = THREE.MathUtils.lerp(x0, x1, t);
  const by = THREE.MathUtils.lerp(y0, y1, t);
  const bz = THREE.MathUtils.lerp(z0, z1, t);
  const radius = THREE.MathUtils.lerp(r0, r1, t);
  const angle = Math.random() * Math.PI * 2;
  const radial = THREE.MathUtils.lerp(Math.sqrt(Math.random()), 1.0, shellBias) * radius;
  return [bx + Math.cos(angle) * radial, by, bz + Math.sin(angle) * radial];
}

export function getSharedHumanoidGeometry() {
  if (cachedHumanoidGeometry) return cachedHumanoidGeometry;

  const positions = [];
  const regions = [];
  const normals = [];
  const seeds = [];
  const sizes = [];

  const pushPoint = (x, y, z, region, nx, ny, nz, size = 1.0) => {
    positions.push(x, y, z);
    regions.push(region);
    normals.push(nx, ny, nz);
    seeds.push(Math.random() * 100.0);
    sizes.push(size);
  };

  // 1. Head & Neck
  for (let i = 0; i < 340; i++) {
    const [x, y, z] = sampleEllipsoidShell(0, 1.62, 0.01, 0.088, 0.112, 0.096, 0.92);
    const len = Math.hypot(x, y - 1.62, z - 0.01) || 1;
    pushPoint(x, y, z, 0.0, x / len, (y - 1.62) / len, (z - 0.01) / len, 0.95);
  }
  for (let i = 0; i < 80; i++) {
    const [x, y, z] = sampleTaperedLimb(0, 1.44, 0, 0, 1.53, 0.005, 0.056, 0.052, 0.9);
    const len = Math.hypot(x, 0, z) || 1;
    pushPoint(x, y, z, 0.0, x / len, 0.0, z / len, 0.85);
  }

  // 2. Ribcage & Dual Lungs
  for (let i = 0; i < 660; i++) {
    const t = Math.random();
    const y = THREE.MathUtils.lerp(1.13, 1.43, t);
    const widthProfile = 0.155 + 0.048 * Math.sin(t * Math.PI * 0.92);
    const depthProfile = 0.102 + 0.025 * Math.sin(t * Math.PI);
    const angle = Math.random() * Math.PI * 2;
    const r = 0.84 + 0.16 * Math.random();
    pushPoint(Math.cos(angle) * widthProfile * r, y, Math.sin(angle) * depthProfile * r, 1.0, Math.cos(angle), 0.18, Math.sin(angle), 1.05);
  }
  [-0.068, 0.068].forEach((lx) => {
    for (let i = 0; i < 230; i++) {
      const [x, y, z] = sampleEllipsoidShell(lx, 1.29, 0.005, 0.064, 0.118, 0.068, 0.45);
      const dx = x - lx, dy = y - 1.29, dz = z - 0.005;
      const len = Math.hypot(dx, dy, dz) || 1;
      pushPoint(x, y, z, 1.0, dx / len, dy / len + 0.15, dz / len, 1.25);
    }
  });

  // 3. Cardiac Core Cluster
  const hx = -0.036, hy = 1.275, hz = 0.038;
  for (let i = 0; i < 340; i++) {
    const [x, y, z] = sampleEllipsoidShell(hx, hy, hz, 0.048, 0.058, 0.046, 0.35);
    const dx = x - hx, dy = y - hy, dz = z - hz;
    const len = Math.hypot(dx, dy, dz) || 1;
    pushPoint(x, y, z, 2.0, dx / len, dy / len, dz / len, 1.48);
  }

  // 4. Shoulders, Waist & Pelvis
  for (let i = 0; i < 220; i++) {
    const [x, y, z] = sampleEllipsoidShell(0, 1.41, 0, 0.228, 0.055, 0.095, 0.9);
    const len = Math.hypot(x, y - 1.41, z) || 1;
    pushPoint(x, y, z, 3.0, x / len, (y - 1.41) / len, z / len, 0.96);
  }
  for (let i = 0; i < 440; i++) {
    const t = Math.random();
    const y = THREE.MathUtils.lerp(0.86, 1.15, t);
    const w = THREE.MathUtils.lerp(0.162, 0.145, t) + 0.015 * Math.sin(t * Math.PI);
    const d = THREE.MathUtils.lerp(0.105, 0.094, t);
    const angle = Math.random() * Math.PI * 2;
    const r = 0.85 + 0.15 * Math.random();
    pushPoint(Math.cos(angle) * w * r, y, Math.sin(angle) * d * r, 3.0, Math.cos(angle), 0, Math.sin(angle), 0.92);
  }

  // 5. Arms
  [-1, 1].forEach((side) => {
    for (let i = 0; i < 130; i++) {
      const [x, y, z] = sampleTaperedLimb(side * 0.215, 1.39, 0.0, side * 0.245, 1.11, -0.01, 0.048, 0.039, 0.88);
      pushPoint(x, y, z, 4.0, side * 0.8, 0, 0.2, 0.88);
    }
    for (let i = 0; i < 130; i++) {
      const [x, y, z] = sampleTaperedLimb(side * 0.245, 1.11, -0.01, side * 0.258, 0.80, 0.04, 0.038, 0.026, 0.88);
      pushPoint(x, y, z, 4.0, side * 0.8, 0, 0.3, 0.84);
    }
  });

  // 6. Legs
  [-1, 1].forEach((side) => {
    for (let i = 0; i < 200; i++) {
      const [x, y, z] = sampleTaperedLimb(side * 0.095, 0.88, 0.0, side * 0.105, 0.46, 0.01, 0.074, 0.054, 0.9);
      pushPoint(x, y, z, 4.0, side * 0.5, 0, 0.5, 0.9);
    }
    for (let i = 0; i < 180; i++) {
      const [x, y, z] = sampleTaperedLimb(side * 0.105, 0.46, 0.01, side * 0.112, 0.03, -0.005, 0.052, 0.038, 0.9);
      pushPoint(x, y, z, 4.0, side * 0.4, 0, 0.5, 0.88);
    }
  });

  // 7. Bio-Aura Rising Halo Particles
  for (let i = 0; i < 340; i++) {
    const [gx, gz] = randomNormalPair();
    const angle = Math.atan2(gz, gx);
    const radius = 0.24 + Math.random() * 0.24;
    pushPoint(Math.cos(angle) * radius, Math.random() * 1.82, Math.sin(angle) * radius, 5.0, Math.cos(angle), 1.0, Math.sin(angle), 0.78);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aRegion', new THREE.Float32BufferAttribute(regions, 1));
  geo.setAttribute('aDir', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));

  cachedHumanoidGeometry = geo;
  return geo;
}

/**
 * Custom GLSL shader supporting:
 *  - Visitors (`uIsPresenter = 0.0`): emerald-mint breathing ribcage + vivid crimson cardiac beat
 *  - Presenters (`uIsPresenter = 1.0`): champagne-gold holographic host silhouette standing behind tables
 *  - Dramatic vortex materialization (`uSpawnProgress` 0 -> 1) with rising holographic scan flash
 *  - Quantum upward ember dispersion (`uDissolveProgress` 0 -> 1) when removed
 */
export function createHumanoidShaderMaterial({ isPresenter = false } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uOpacity: { value: 1.0 },
      uSpawnProgress: { value: 0.0 },
      uDissolveProgress: { value: 0.0 },
      uIsPresenter: { value: isPresenter ? 1.0 : 0.0 },
      uBreath: { value: 0.0 },
      uHeartPulse: { value: 0.0 },
      uHeartWave: { value: 0.0 },
      uAccentColor: { value: new THREE.Color(isPresenter ? '#f6be58' : '#28d4f5') },
      uBreathColor: { value: new THREE.Color(isPresenter ? '#ffe39c' : '#19e8b5') },
      uHeartColor: { value: new THREE.Color('#ff174e') }
    },
    vertexShader: /* glsl */ `
      attribute float aRegion;
      attribute vec3 aDir;
      attribute float aSeed;
      attribute float aSize;

      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uOpacity;
      uniform float uSpawnProgress;
      uniform float uDissolveProgress;
      uniform float uIsPresenter;
      uniform float uBreath;
      uniform float uHeartPulse;
      uniform float uHeartWave;
      uniform vec3 uAccentColor;
      uniform vec3 uBreathColor;
      uniform vec3 uHeartColor;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        float sizeScale = aSize;
        vec3 col = uAccentColor;
        float alpha = 0.34;

        float sway = sin(uTime * 0.9 + aSeed * 0.03) * 0.008 * smoothstep(0.0, 1.5, p.y);
        p.x += sway;

        float scanLine = exp(-pow(fract(p.y * 0.55 - uTime * 0.24) - 0.5, 2.0) * 55.0);

        if (uIsPresenter > 0.5) {
          // Regal champagne-gold holographic host standing behind tables
          float subtleBreath = sin(uTime * 1.45) * 0.5 + 0.5;
          if (aRegion > 0.5 && aRegion < 2.5) {
            p += aDir * (subtleBreath * 0.012);
          }
          col = mix(uAccentColor, uBreathColor, 0.25 + scanLine * 0.55);
          if (aRegion >= 4.5) {
            float cycle = fract(aSeed * 0.13 + uTime * 0.16);
            p.y = cycle * 1.85;
            alpha = sin(cycle * 3.14159) * 0.24;
          } else {
            alpha = (aRegion < 0.5 ? 0.44 : 0.32) + scanLine * 0.22;
          }
        } else {
          // Visitor biometric shader (crimson cardiac beat + mint-emerald respiration)
          vec3 heartCenter = vec3(-0.036, 1.275, 0.038);
          float distHeart = length(p - heartCenter);
          float rippleFront = uHeartWave * 0.85;
          float arterialRipple = exp(-pow((distHeart - rippleFront) * 9.0, 2.0)) * (1.0 - uHeartWave) * smoothstep(0.95, 0.1, distHeart);

          if (aRegion > 0.5 && aRegion < 1.5) {
            float breathExpansion = uBreath * 0.046;
            p += aDir * breathExpansion;
            p.y += uBreath * 0.022;
            col = mix(uAccentColor * 0.72, uBreathColor, 0.42 + 0.58 * uBreath);
            col = mix(col, uHeartColor, arterialRipple * 0.52);
            sizeScale *= (0.92 + uBreath * 0.34 + arterialRipple * 0.24);
            alpha = 0.22 + 0.22 * uBreath;
          } else if (aRegion >= 1.5 && aRegion < 2.5) {
            float beatExpand = uHeartPulse * 0.028;
            p += aDir * beatExpand;
            p.y += uBreath * 0.014;
            col = mix(vec3(0.95, 0.06, 0.28), vec3(1.0, 0.32, 0.48), uHeartPulse * 0.65);
            sizeScale *= (1.1 + uHeartPulse * 0.72);
            alpha = 0.36 + 0.34 * uHeartPulse;
          } else if (aRegion >= 2.5 && aRegion < 3.5) {
            p.y += smoothstep(1.2, 1.44, p.y) * uBreath * 0.018;
            col = mix(uAccentColor * 0.78, uHeartColor, arterialRipple * 0.72);
            col += vec3(0.22, 0.68, 0.92) * scanLine * 0.28;
            sizeScale *= (0.92 + arterialRipple * 0.22);
            alpha = 0.28 + arterialRipple * 0.32;
          } else if (aRegion < 0.5) {
            p.y += uBreath * 0.01;
            col = mix(uAccentColor * 0.82, vec3(0.62, 0.92, 1.0), 0.22 + scanLine * 0.35);
            col = mix(col, uHeartColor, arterialRipple * 0.32);
            alpha = 0.38;
          } else if (aRegion >= 3.5 && aRegion < 4.5) {
            float footFade = smoothstep(0.0, 0.22, p.y);
            col = mix(uAccentColor * 0.75, vec3(0.55, 0.88, 1.0), scanLine * 0.35);
            alpha = 0.26 + 0.22 * footFade;
          } else {
            float cycle = fract(aSeed * 0.13 + uTime * (0.14 + uBreath * 0.08));
            p.y = cycle * 1.85;
            float angle = uTime * 0.45 + aSeed;
            p.x += cos(angle) * 0.05;
            p.z += sin(angle) * 0.05;
            col = mix(uBreathColor, uHeartColor, step(0.68, fract(aSeed * 3.17)) * (0.45 + 0.55 * uHeartPulse));
            alpha = sin(cycle * 3.14159) * (0.24 + 0.2 * uBreath);
            sizeScale *= 0.8;
          }
        }

        // --- COOL SPAWN EFFECT: Spiral Vortex Materialization + Rising Laser Scan Sweep ---
        float spawnRem = 1.0 - clamp(uSpawnProgress, 0.0, 1.0);
        if (spawnRem > 0.001) {
          float ease = spawnRem * spawnRem;
          float swirlAngle = ease * (5.2 + fract(aSeed * 0.37) * 2.5);
          float c = cos(swirlAngle);
          float s = sin(swirlAngle);
          vec2 rotXZ = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
          float radialBurst = ease * (0.65 + fract(aSeed * 0.83) * 0.55);
          p.xz = rotXZ + normalize(rotXZ + vec2(0.001, 0.001)) * radialBurst;
          p.y += ease * (0.45 + fract(aSeed * 0.51) * 0.9);

          // Horizontal scan beam sweeping bottom -> top as figure locks in
          float scanFront = uSpawnProgress * 2.05;
          float band = exp(-pow((position.y - scanFront) * 6.5, 2.0));
          col = mix(col, vec3(0.85, 0.98, 1.0), band * 0.85 + ease * 0.35);
          sizeScale *= (1.0 + band * 1.35 + ease * 0.65);
          alpha *= smoothstep(0.0, 0.28, uSpawnProgress);
        }

        // --- COOL REMOVE EFFECT: Quantum Helix Upward Ember Dispersion ---
        float diss = clamp(uDissolveProgress, 0.0, 1.0);
        if (diss > 0.001) {
          float dEase = diss * diss;
          float revAngle = -dEase * (6.2 + fract(aSeed * 0.43) * 3.0);
          float c = cos(revAngle);
          float s = sin(revAngle);
          vec2 rotXZ = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
          float scatter = dEase * (0.8 + fract(aSeed * 0.91) * 0.9);
          p.xz = rotXZ + normalize(rotXZ + vec2(0.001, 0.001)) * scatter;
          p.y += dEase * (1.25 + fract(aSeed * 0.67) * 1.15);

          col = mix(col, vec3(1.0, 0.45, 0.72), dEase * 0.7);
          sizeScale *= (1.0 + sin(diss * 3.14159) * 1.1);
          alpha *= (1.0 - smoothstep(0.25, 1.0, diss));
        }

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = (16.5 * sizeScale * uPixelRatio) / max(1.15, -mvPosition.z);

        vColor = col;
        vAlpha = alpha * uOpacity;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = exp(-d * d * 28.0);
        float halo = smoothstep(0.5, 0.0, d) * 0.42;
        float strength = clamp(core + halo, 0.0, 1.0);
        vec3 finalCol = mix(vColor, vec3(1.0), core * 0.18);
        gl_FragColor = vec4(finalCol, strength * vAlpha);
      }
    `
  });
}

let cachedGlowTex = null;
export function getSoftGlowTexture() {
  if (cachedGlowTex) return cachedGlowTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 110, 150, 0.95)');
  grad.addColorStop(0.26, 'rgba(255, 24, 84, 0.78)');
  grad.addColorStop(0.58, 'rgba(230, 16, 72, 0.20)');
  grad.addColorStop(1.0, 'rgba(210, 12, 64, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  cachedGlowTex = new THREE.CanvasTexture(canvas);
  return cachedGlowTex;
}

/**
 * Vertical holographic teleport beam cylinder flashed on person add / remove.
 */
export function createBeamPillarMaterial(colorHex) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uProgress: { value: 0.0 },
      uIntensity: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uProgress;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float fresnel = pow(1.0 - abs(dot(vN, vV)), 2.2);
        float scan = exp(-pow((vUv.y - uProgress) * 18.0, 2.0));
        float verticalFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float a = (fresnel * 0.16 + scan * 0.44) * verticalFade * uIntensity;
        vec3 c = mix(uColor, vec3(0.85, 0.96, 1.0), scan * 0.25);
        gl_FragColor = vec4(c, clamp(a, 0.0, 0.42));
      }
    `
  });
}
