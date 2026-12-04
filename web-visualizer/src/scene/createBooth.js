import * as THREE from 'three';
import { BOOTH } from './boothConstants.js';

function createFloorTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0c1017';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(92, 170, 210, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = Math.random() * 0.035;
    ctx.fillStyle = `rgba(200, 230, 255, ${a})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 6);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Custom GLSL floor overlay shader:
 *  - Illuminated champagne-gold Presenter Corridor lane between screens & demo tables
 *  - Cyan Visitor Bio-Sensing grid zone in front of the demo tables
 *  - Concentric RF/mmWave sensing waves sweeping from the center podium sensor
 *  - Pulsing presence rings under both Visitors and Presenters
 */
function createFloorRadarShader() {
  const maxPeople = 14;
  const peopleData = Array.from({ length: maxPeople }, () => new THREE.Vector4(0, 0, 0, 0));
  const peopleColors = Array.from({ length: maxPeople }, () => new THREE.Color('#3ce8ff'));

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSensorPos: { value: new THREE.Vector2(BOOTH.sensorOrigin.x, BOOTH.sensorOrigin.z) },
      uPeopleCount: { value: 0 },
      uPeople: { value: peopleData },
      uColors: { value: peopleColors }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uSensorPos;
      uniform int uPeopleCount;
      uniform vec4 uPeople[14];
      uniform vec3 uColors[14];
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        vec3 col = vec3(0.0);
        float alpha = 0.0;

        float roomMask = smoothstep(4.45, 3.7, abs(p.x)) * smoothstep(3.2, 2.35, p.y) * smoothstep(-2.65, -2.15, p.y);

        // Fine precision coordinate grid
        vec2 g = abs(fract(p * 1.25 - 0.5) - 0.5) / fwidth(p * 1.25);
        float gridLine = 1.0 - min(min(g.x, g.y), 1.0);
        col += vec3(0.14, 0.72, 0.92) * gridLine * 0.13 * roomMask;
        alpha += gridLine * 0.13 * roomMask;

        // Dedicated Presenter Corridor illumination strip between screens (Z=-2.50) & tables (Z=-1.48)
        vec2 presCenter = vec2(0.0, -1.98);
        vec2 presHalf = vec2(3.32, 0.44);
        vec2 dPres = abs(p - presCenter) - presHalf;
        float insidePres = 1.0 - step(0.0, max(dPres.x, dPres.y));
        float presBorder = smoothstep(0.04, 0.0, abs(max(dPres.x, dPres.y))) * step(max(dPres.x, dPres.y), 0.05);
        col += vec3(0.95, 0.74, 0.34) * (insidePres * 0.065 + presBorder * 0.46);
        alpha += (insidePres * 0.065 + presBorder * 0.46);

        // Concentric RF / mmWave sensing sweep waves radiating forward from the center podium sensor
        float distS = length(p - uSensorPos);
        float waveA = fract(distS * 0.28 - uTime * 0.34);
        float ringA = smoothstep(0.045, 0.0, abs(waveA - 0.5)) * exp(-distS * 0.26);
        float forwardCone = smoothstep(-0.1, 0.35, normalize(p - uSensorPos + vec2(0.0001)).y);
        col += vec3(0.24, 0.91, 1.0) * ringA * forwardCone * 0.52 * roomMask;
        alpha += ringA * forwardCone * 0.52 * roomMask;

        // Visitor sensing zone perimeter frame
        vec2 zoneCenter = vec2(0.0, 1.12);
        vec2 zoneHalf = vec2(3.38, 1.54);
        vec2 dBox = abs(p - zoneCenter) - zoneHalf;
        float boxDist = abs(max(dBox.x, dBox.y));
        float borderGlow = smoothstep(0.045, 0.0, boxDist) * step(max(dBox.x, dBox.y), 0.05);
        col += vec3(0.24, 0.88, 1.0) * borderGlow * 0.42;
        alpha += borderGlow * 0.42;

        // Dynamic presence sonar rings beneath each visitor & presenter
        for (int i = 0; i < 14; i++) {
          if (i >= uPeopleCount) break;
          vec2 pp = uPeople[i].xy;
          float pulse = uPeople[i].z;
          float breath = uPeople[i].w;
          float d = length(p - pp);

          float disc = exp(-d * d * 6.0) * (0.36 + 0.22 * breath);
          float stanceRing = smoothstep(0.032, 0.0, abs(d - (0.36 + breath * 0.04))) * 0.85;
          float heartRadius = 0.20 + (1.0 - pulse) * 0.52;
          float heartRing = smoothstep(0.045, 0.0, abs(d - heartRadius)) * pulse * 0.88;

          vec3 pCol = uColors[i];
          vec3 pulseCol = mix(vec3(1.0, 0.24, 0.44), pCol, step(0.82, pCol.r) * step(0.60, pCol.g));

          col += pCol * (disc + stanceRing) + pulseCol * heartRing;
          alpha += (disc + stanceRing + heartRing);
        }

        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `
  });
}

function createSpotlightConeMaterial(colorHex = 0x88d4ff, opacity = 0.035) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float verticalFade = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float edgeSoft = pow(abs(dot(vNormalView, vViewDir)), 1.45);
        float a = verticalFade * edgeSoft * uOpacity;
        gl_FragColor = vec4(uColor, a);
      }
    `
  });
}

export function createBoothScene(screenDisplays) {
  const root = new THREE.Group();
  root.name = 'BoothArchitecture';

  const matteWallMat = new THREE.MeshStandardMaterial({
    color: 0x151820,
    roughness: 0.78,
    metalness: 0.14
  });

  const deepWallMat = new THREE.MeshStandardMaterial({
    color: 0x0d1016,
    roughness: 0.84,
    metalness: 0.12
  });

  const monolithPanelMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f29,
    roughness: 0.62,
    metalness: 0.24
  });

  const tableBodyMat = new THREE.MeshStandardMaterial({
    color: 0x10131a,
    roughness: 0.56,
    metalness: 0.28
  });

  const tableTopMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    roughness: 0.28,
    metalness: 0.45
  });

  const darkGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1524,
    roughness: 0.12,
    metalness: 0.18,
    transmission: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08
  });

  const cyanTrimMat = new THREE.MeshBasicMaterial({
    color: 0x3ce8ff,
    transparent: true,
    opacity: 0.88
  });

  const softTrimMat = new THREE.MeshBasicMaterial({
    color: 0x2ec7e6,
    transparent: true,
    opacity: 0.42
  });

  const goldTrimMat = new THREE.MeshBasicMaterial({
    color: 0xf5be5b,
    transparent: true,
    opacity: 0.55
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.16,
    metalness: 0.92
  });

  const whiteLeatherMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    roughness: 0.48,
    metalness: 0.06
  });

  // 1. Floor & Radar Shader Overlay
  const floorTex = createFloorTexture();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 12),
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.32,
      metalness: 0.42,
      color: 0xcad8ea
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  const floorRadarMat = createFloorRadarShader();
  const floorRadar = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 7.6), floorRadarMat);
  floorRadar.rotation.x = -Math.PI / 2;
  floorRadar.position.set(0, 0.004, 0.2);
  root.add(floorRadar);

  // 2. Enclosing Architectural Walls & Ceiling
  const backBackdrop = new THREE.Mesh(new THREE.BoxGeometry(BOOTH.width + 0.6, BOOTH.height, 0.16), deepWallMat);
  backBackdrop.position.set(0, BOOTH.height / 2, BOOTH.backWallZ - 0.18);
  root.add(backBackdrop);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, BOOTH.height, BOOTH.depth), matteWallMat);
  leftWall.position.set(BOOTH.leftWallX, BOOTH.height / 2, 0.35);
  root.add(leftWall);

  const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.16, BOOTH.height, 2.5), deepWallMat);
  rightWing.position.set(BOOTH.rightWallX, BOOTH.height / 2, -1.65);
  root.add(rightWing);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(BOOTH.width + 0.8, BOOTH.depth + 0.8), deepWallMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, BOOTH.height, 0.35);
  root.add(ceiling);

  // Subtle illuminated presenter walkway baseboard along the rear bays
  const corridorTrim = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.012, 0.02), goldTrimMat);
  corridorTrim.position.set(0, 0.014, BOOTH.backWallZ + 0.27);
  root.add(corridorTrim);

  // Back-left architectural doorway slit
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.24, 0.86), deepWallMat);
  doorFrame.position.set(BOOTH.leftWallX + 0.11, 1.12, -2.02);
  root.add(doorFrame);

  const doorLightSlit = new THREE.Mesh(
    new THREE.PlaneGeometry(0.11, 2.16),
    new THREE.MeshBasicMaterial({ color: 0x8cc3de, transparent: true, opacity: 0.78 })
  );
  doorLightSlit.rotation.y = Math.PI / 2;
  doorLightSlit.position.set(BOOTH.leftWallX + 0.155, 1.12, -1.66);
  root.add(doorLightSlit);

  const doorSpill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.9),
    new THREE.MeshBasicMaterial({
      color: 0x8ad8ff,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  doorSpill.rotation.x = -Math.PI / 2;
  doorSpill.position.set(BOOTH.leftWallX + 0.72, 0.006, -1.78);
  root.add(doorSpill);

  // 3. Three Modular Wall Bays + Recessed Video/Telemetry Screens + Forward-Offset Demo Tables
  const bayTextures = [
    screenDisplays.screens.bay1.texture,
    screenDisplays.screens.bay2.texture,
    screenDisplays.screens.bay3.texture
  ];
  const bayScreenMaterials = [];
  const animatedRings = [];

  BOOTH.bayPositionsX.forEach((bx, index) => {
    const bayGroup = new THREE.Group();
    bayGroup.position.set(bx, 0, BOOTH.backWallZ);

    const bayW = 2.28;
    const bayH = 3.04;
    const bayD = 0.24;
    const screenW = 1.62;
    const screenH = 0.91;
    const screenCenterY = 2.04;
    const nicheTop = screenCenterY + screenH / 2 + 0.04;
    const nicheBot = screenCenterY - screenH / 2 - 0.04;
    const nicheSideW = (bayW - (screenW + 0.08)) / 2;

    const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(bayW, nicheBot, bayD), monolithPanelMat);
    lowerPanel.position.set(0, nicheBot / 2, bayD / 2);
    lowerPanel.receiveShadow = true;
    bayGroup.add(lowerPanel);

    const upperH = bayH - nicheTop;
    const upperPanel = new THREE.Mesh(new THREE.BoxGeometry(bayW, upperH, bayD), monolithPanelMat);
    upperPanel.position.set(0, nicheTop + upperH / 2, bayD / 2);
    bayGroup.add(upperPanel);

    const midH = nicheTop - nicheBot;
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(nicheSideW, midH, bayD), monolithPanelMat);
    leftPillar.position.set(-bayW / 2 + nicheSideW / 2, screenCenterY, bayD / 2);
    bayGroup.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(nicheSideW, midH, bayD), monolithPanelMat);
    rightPillar.position.set(bayW / 2 - nicheSideW / 2, screenCenterY, bayD / 2);
    bayGroup.add(rightPillar);

    const nicheBack = new THREE.Mesh(new THREE.BoxGeometry(screenW + 0.1, screenH + 0.1, 0.04), deepWallMat);
    nicheBack.position.set(0, screenCenterY, 0.04);
    bayGroup.add(nicheBack);

    // Subtle luminous trim around recessed screens
    const rimH = new THREE.Mesh(new THREE.BoxGeometry(screenW + 0.05, 0.012, 0.012), cyanTrimMat);
    rimH.position.set(0, screenCenterY + screenH / 2 + 0.028, 0.12);
    bayGroup.add(rimH);
    const rimHBot = rimH.clone();
    rimHBot.position.y = screenCenterY - screenH / 2 - 0.028;
    bayGroup.add(rimHBot);

    const tvBezel = new THREE.Mesh(new THREE.BoxGeometry(screenW + 0.04, screenH + 0.04, 0.04), tableBodyMat);
    tvBezel.position.set(0, screenCenterY, 0.14);
    bayGroup.add(tvBezel);

    const screenMat = new THREE.MeshBasicMaterial({
      map: bayTextures[index],
      toneMapped: false
    });
    bayScreenMaterials.push(screenMat);

    const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(screenW, screenH), screenMat);
    screenPlane.position.set(0, screenCenterY, 0.165);
    bayGroup.add(screenPlane);

    // Vertical architectural light seams between bays
    const seamBar = new THREE.Mesh(new THREE.BoxGeometry(0.014, bayH - 0.14, 0.016), softTrimMat);
    seamBar.position.set(-bayW / 2 - 0.04, bayH / 2, bayD + 0.005);
    bayGroup.add(seamBar);
    if (index === 2) {
      const rightSeam = seamBar.clone();
      rightSeam.position.x = bayW / 2 + 0.04;
      bayGroup.add(rightSeam);
    }

    const bounceLight = new THREE.PointLight(0x38d8ff, 0.9, 3.8, 1.8);
    bounceLight.position.set(0, screenCenterY - 0.15, 0.72);
    bayGroup.add(bounceLight);

    // MONOLITHIC DEMO PODIUM TABLE — positioned forward of the screen wall so presenters
    // have an authentic ~1.1m standing corridor between the wall display and the table!
    const tableGroup = new THREE.Group();
    tableGroup.position.set(0, 0, BOOTH.tableZ - BOOTH.backWallZ);

    const tw = BOOTH.tableWidth;
    const th = BOOTH.tableHeight;
    const td = BOOTH.tableDepth;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.08, 0.07, td - 0.08), deepWallMat);
    plinth.position.set(0, 0.035, 0);
    tableGroup.add(plinth);

    const cabinetH = th - 0.13;
    const halfW = tw / 2 - 0.008;
    const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(halfW, cabinetH, td - 0.03), tableBodyMat);
    leftDoor.position.set(-halfW / 2 - 0.005, 0.07 + cabinetH / 2, 0);
    leftDoor.castShadow = true;
    leftDoor.receiveShadow = true;
    tableGroup.add(leftDoor);

    const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(halfW, cabinetH, td - 0.03), tableBodyMat);
    rightDoor.position.set(halfW / 2 + 0.005, 0.07 + cabinetH / 2, 0);
    rightDoor.castShadow = true;
    rightDoor.receiveShadow = true;
    tableGroup.add(rightDoor);

    const centerSeamGlow = new THREE.Mesh(new THREE.BoxGeometry(0.008, cabinetH * 0.72, 0.01), softTrimMat);
    centerSeamGlow.position.set(0, 0.07 + cabinetH / 2, td / 2 - 0.011);
    tableGroup.add(centerSeamGlow);

    const slab = new THREE.Mesh(new THREE.BoxGeometry(tw + 0.04, 0.046, td + 0.04), tableTopMat);
    slab.position.set(0, th - 0.023, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    tableGroup.add(slab);

    const frontLed = new THREE.Mesh(new THREE.BoxGeometry(tw + 0.01, 0.01, 0.01), cyanTrimMat);
    frontLed.position.set(0, th - 0.052, td / 2 + 0.002);
    tableGroup.add(frontLed);

    // Subtle warm gold presenter-side rear lip LED on the back edge of the table
    const backLed = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.06, 0.008, 0.01), goldTrimMat);
    backLed.position.set(0, th - 0.052, -td / 2 - 0.002);
    tableGroup.add(backLed);

    const underGlowLeft = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, td), softTrimMat);
    underGlowLeft.position.set(-tw / 2 - 0.003, th - 0.052, 0);
    tableGroup.add(underGlowLeft);
    const underGlowRight = underGlowLeft.clone();
    underGlowRight.position.x = tw / 2 + 0.003;
    tableGroup.add(underGlowRight);

    const floorLed = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.14, 0.008, 0.012), softTrimMat);
    floorLed.position.set(0, 0.012, td / 2 - 0.03);
    tableGroup.add(floorLed);

    // Sleek dual dark-glass riser panels (slightly lower so presenters standing behind remain clearly visible!)
    const riserPanelW = tw * 0.48;
    const riserPanelH = 0.22;
    [-1, 1].forEach((side) => {
      const riser = new THREE.Mesh(new THREE.BoxGeometry(riserPanelW, riserPanelH, 0.022), darkGlassMat);
      riser.position.set(side * (riserPanelW / 2 + 0.008), th + riserPanelH / 2, -td / 2 + 0.055);
      tableGroup.add(riser);

      const riserEdge = new THREE.Mesh(new THREE.BoxGeometry(riserPanelW, 0.006, 0.008), softTrimMat);
      riserEdge.position.set(side * (riserPanelW / 2 + 0.008), th + riserPanelH + 0.003, -td / 2 + 0.062);
      tableGroup.add(riserEdge);
    });

    if (index === 1) {
      // Center Bay 2 Table: Contactless Bio-Radar Sensor Pod on front edge
      const podBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.065, 32), tableTopMat);
      podBase.position.set(0, th + 0.033, 0.12);
      tableGroup.add(podBase);

      const podDome = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshBasicMaterial({ color: 0x3ce8ff, transparent: true, opacity: 0.72 })
      );
      podDome.position.set(0, th + 0.062, 0.12);
      tableGroup.add(podDome);

      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.006, 12, 48), cyanTrimMat);
      ring1.rotation.x = Math.PI / 2;
      ring1.position.set(0, th + 0.15, 0.12);
      tableGroup.add(ring1);
      animatedRings.push({ mesh: ring1, speed: 0.85, tilt: 0.22 });

      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.004, 12, 48), softTrimMat);
      ring2.rotation.x = Math.PI / 2;
      ring2.position.set(0, th + 0.21, 0.12);
      tableGroup.add(ring2);
      animatedRings.push({ mesh: ring2, speed: -0.55, tilt: -0.18 });
    } else {
      const consoleBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.26), tableTopMat);
      consoleBase.position.set(index === 0 ? -0.15 : 0.15, th + 0.015, 0.08);
      consoleBase.rotation.x = 0.08;
      tableGroup.add(consoleBase);

      const consoleScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.36, 0.2),
        new THREE.MeshBasicMaterial({
          color: index === 0 ? 0x2ec7ff : 0x34f5c5,
          transparent: true,
          opacity: 0.34
        })
      );
      consoleScreen.rotation.x = -Math.PI / 2 + 0.08;
      consoleScreen.position.set(index === 0 ? -0.15 : 0.15, th + 0.03, 0.08);
      tableGroup.add(consoleScreen);
    }

    bayGroup.add(tableGroup);
    root.add(bayGroup);
  });

  // 4. Left Side Station + Swivel Bar Stools
  const sideBay = new THREE.Group();
  sideBay.position.set(BOOTH.leftWallX + 0.09, 0, 0.85);
  sideBay.rotation.y = Math.PI / 2;

  const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.95, 0.18), monolithPanelMat);
  sidePanel.position.set(0, 1.475, 0.09);
  sideBay.add(sidePanel);

  const sideBezel = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.82, 0.05), tableBodyMat);
  sideBezel.position.set(0, 1.94, 0.19);
  sideBay.add(sideBezel);

  const sideScreenMat = new THREE.MeshBasicMaterial({
    map: screenDisplays.screens.side.texture,
    toneMapped: false
  });
  const sideScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.76), sideScreenMat);
  sideScreen.position.set(0, 1.94, 0.22);
  sideBay.add(sideScreen);

  screenDisplays.registerBayMaterials(bayScreenMaterials, sideScreenMat);

  const sideTop = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.05, 0.6), tableTopMat);
  sideTop.position.set(0, 0.82, 0.52);
  sideBay.add(sideTop);

  const sideLed = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.008, 0.01), softTrimMat);
  sideLed.position.set(0, 0.79, 0.815);
  sideBay.add(sideLed);

  [-0.7, 0.7].forEach((lx) => {
    [-0.24, 0.24].forEach((lz) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.8, 0.055), tableBodyMat);
      leg.position.set(lx, 0.4, 0.52 + lz);
      sideBay.add(leg);
    });
  });

  function createBarStool(x, z, rotY) {
    const stool = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.025, 24), chromeMat);
    base.position.y = 0.0125;
    stool.add(base);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.62, 16), chromeMat);
    stem.position.y = 0.32;
    stool.add(stem);
    const footrest = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.01, 10, 24), chromeMat);
    footrest.rotation.x = Math.PI / 2;
    footrest.position.y = 0.28;
    stool.add(footrest);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.36), whiteLeatherMat);
    seat.position.y = 0.64;
    stool.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.3, 0.055), whiteLeatherMat);
    back.position.set(0, 0.8, -0.16);
    back.rotation.x = -0.1;
    stool.add(back);
    stool.position.set(x, 0, z);
    stool.rotation.y = rotY;
    return stool;
  }

  sideBay.add(createBarStool(-0.42, 1.05, 0.22));
  sideBay.add(createBarStool(0.36, 1.08, -0.15));
  root.add(sideBay);

  // 5. Ceiling Track Spotlights & Volumetric Light Cones
  const rail = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.04, 0.06), tableBodyMat);
  rail.position.set(0, BOOTH.height - 0.06, -0.85);
  root.add(rail);

  const coneMat = createSpotlightConeMaterial(0x88d4ff, 0.034);
  [-2.42, -1.21, 0.0, 1.21, 2.42].forEach((fx) => {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.16, 16), tableBodyMat);
    can.position.set(fx, BOOTH.height - 0.15, -0.85);
    can.rotation.x = 0.14;
    root.add(can);

    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.038, 16),
      new THREE.MeshBasicMaterial({ color: 0xcdefff })
    );
    lens.position.set(fx, BOOTH.height - 0.23, -0.86);
    lens.rotation.x = Math.PI / 2 + 0.14;
    root.add(lens);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.7, 24, 1, true), coneMat);
    cone.position.set(fx, BOOTH.height - 1.56, -1.06);
    cone.rotation.x = 0.14;
    root.add(cone);
  });

  // 6. Atmospheric Suspended Particles
  const dustCount = 750;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3 + 0] = (Math.random() - 0.5) * 8.4;
    dustPos[i * 3 + 1] = 0.18 + Math.random() * 3.05;
    dustPos[i * 3 + 2] = -2.4 + Math.random() * 5.4;
    dustSeed[i] = Math.random() * 100.0;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.22 + aSeed) * 0.14;
        p.y += mod(uTime * 0.045 + aSeed * 0.13, 3.0) * 0.08 - 0.12;
        p.z += cos(uTime * 0.19 + aSeed * 1.3) * 0.14;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (11.0 + 7.0 * sin(aSeed + uTime * 0.8)) * uPixelRatio / max(1.0, -mv.z);
        vAlpha = 0.14 + 0.14 * sin(uTime * 1.1 + aSeed * 2.1);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(0.45, 0.88, 1.0, glow * glow * vAlpha);
      }
    `
  });
  root.add(new THREE.Points(dustGeo, dustMat));

  // 7. Studio Lighting Rig
  root.add(new THREE.HemisphereLight(0x8ec8ef, 0x0b0f18, 0.68));

  const keySpot = new THREE.SpotLight(0xdcf3ff, 18, 13, Math.PI * 0.36, 0.65, 1.4);
  keySpot.position.set(0, 3.32, 0.8);
  keySpot.target.position.set(0, 0.9, -1.4);
  keySpot.castShadow = true;
  keySpot.shadow.mapSize.set(1024, 1024);
  keySpot.shadow.bias = -0.0005;
  root.add(keySpot);
  root.add(keySpot.target);

  const leftRim = new THREE.SpotLight(0x55d8ff, 10, 11, Math.PI * 0.38, 0.72, 1.4);
  leftRim.position.set(-3.2, 3.2, 1.1);
  leftRim.target.position.set(-2.4, 1.0, -1.3);
  root.add(leftRim);
  root.add(leftRim.target);

  const rightRim = new THREE.SpotLight(0x55d8ff, 10, 11, Math.PI * 0.38, 0.72, 1.4);
  rightRim.position.set(3.2, 3.2, 1.1);
  rightRim.target.position.set(2.4, 1.0, -1.3);
  root.add(rightRim);
  root.add(rightRim.target);

  return {
    root,
    floorRadarMat,
    dustMat,
    update(elapsed, allPeopleRenderStates) {
      floorRadarMat.uniforms.uTime.value = elapsed;
      dustMat.uniforms.uTime.value = elapsed;

      const count = Math.min(allPeopleRenderStates.length, 14);
      floorRadarMat.uniforms.uPeopleCount.value = count;

      for (let i = 0; i < count; i++) {
        const s = allPeopleRenderStates[i];
        floorRadarMat.uniforms.uPeople.value[i].set(
          s.worldPos.x,
          s.worldPos.z,
          s.cardiacPulse,
          s.breathLevel
        );
        floorRadarMat.uniforms.uColors.value[i].copy(s.accentColor);
      }

      animatedRings.forEach((r, idx) => {
        r.mesh.rotation.z = elapsed * r.speed;
        r.mesh.rotation.y = Math.sin(elapsed * 0.7 + idx) * r.tilt;
      });
    }
  };
}
