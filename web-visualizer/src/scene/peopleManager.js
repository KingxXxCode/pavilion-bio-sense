import * as THREE from 'three';
import {
  BOOTH,
  cardiacPulseEnvelope,
  normalizedToBoothWorld,
  respirationEnvelope,
  vitalStateColorHex
} from './boothConstants.js';
import {
  createHumanoidShaderMaterial,
  getSharedHumanoidGeometry,
  getSoftGlowTexture
} from './particleHumanoid.js';

class BoothPersonEntity {
  constructor(id, initialData) {
    this.id = id;
    this.label = initialData.label || `Subject ${id}`;
    this.targetPos = normalizedToBoothWorld(initialData.x, initialData.y);
    this.worldPos = this.targetPos.clone();
    this.normX = initialData.x;
    this.normY = initialData.y;

    this.targetHr = initialData.heartRate ?? 74;
    this.targetRr = initialData.respirationRate ?? 15;
    this.heartRate = this.targetHr;
    this.respirationRate = this.targetRr;
    this.confidence = initialData.confidence ?? 0.96;

    // Independent physiological phase accumulators so rate changes remain completely continuous
    this.heartPhase = Math.random();
    this.breathPhase = Math.random();
    this.cardiacPulse = 0;
    this.breathLevel = 0;

    this.opacity = 0;
    this.removing = false;
    this.accentColor = new THREE.Color(vitalStateColorHex(this.heartRate));
    this.targetAccent = this.accentColor.clone();

    this.group = new THREE.Group();
    this.group.position.copy(this.worldPos);
    // Face naturally toward the row of rear booth tables/screens (-Z)
    this.group.rotation.y = Math.PI;

    // 1. High-density particle humanoid mesh
    this.material = createHumanoidShaderMaterial();
    this.points = new THREE.Points(getSharedHumanoidGeometry(), this.material);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // 2. Internal glowing cardiac core sprite inside chest
    this.heartSpriteMat = new THREE.SpriteMaterial({
      map: getSoftGlowTexture(),
      color: 0xff3b6b,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.heartSprite = new THREE.Sprite(this.heartSpriteMat);
    this.heartSprite.position.set(-0.036, 1.275, 0.038);
    this.heartSprite.scale.set(0.24, 0.24, 1);
    this.group.add(this.heartSprite);

    // 3. Synchronized holographic thoracic respiration wave rings (3 concentric breath rings)
    this.breathRings = [];
    for (let i = 0; i < 3; i++) {
      const ringGeo = new THREE.TorusGeometry(0.23 + i * 0.045, 0.0038, 10, 48);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x34f5c5,
        transparent: true,
        opacity: 0.35 - i * 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 1.26 + (i - 1) * 0.075, 0);
      this.group.add(ring);
      this.breathRings.push({ mesh: ring, mat: ringMat, index: i });
    }

    // 4. Curved contactless sensing beam connecting Center Podium Sensor -> Subject chest
    const beamSegments = 28;
    const beamPositions = new Float32Array((beamSegments + 1) * 3);
    this.beamGeometry = new THREE.BufferGeometry();
    this.beamGeometry.setAttribute('position', new THREE.BufferAttribute(beamPositions, 3));
    this.beamMaterial = new THREE.LineBasicMaterial({
      color: 0x3ce8ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending
    });
    this.beamLine = new THREE.Line(this.beamGeometry, this.beamMaterial);
    this.beamLine.frustumCulled = false;

    // Traveling sensor photon packet gliding along the sensing arc
    this.beamPacket = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 12, 12),
      new THREE.MeshBasicMaterial({
        color: 0x8ef5ff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending
      })
    );
  }

  syncTarget(data) {
    this.removing = false;
    if (data.label) this.label = data.label;
    this.normX = data.x;
    this.normY = data.y;
    normalizedToBoothWorld(data.x, data.y, this.targetPos);
    this.targetHr = THREE.MathUtils.clamp(Number(data.heartRate) || 74, 40, 195);
    this.targetRr = THREE.MathUtils.clamp(Number(data.respirationRate) || 15, 5, 45);
    this.confidence = data.confidence ?? 0.96;
    this.targetAccent.set(vitalStateColorHex(this.targetHr));
  }

  update(dt, elapsed, showBeams) {
    // Smooth entry / exit opacity
    const targetOp = this.removing ? 0.0 : 1.0;
    this.opacity = THREE.MathUtils.damp(this.opacity, targetOp, this.removing ? 5.5 : 4.2, dt);

    // Smooth floor movement & gentle facing toward the back tables/screens
    this.worldPos.x = THREE.MathUtils.damp(this.worldPos.x, this.targetPos.x, 5.2, dt);
    this.worldPos.z = THREE.MathUtils.damp(this.worldPos.z, this.targetPos.z, 5.2, dt);
    this.group.position.copy(this.worldPos);

    // Subtle natural body yaw angling slightly toward the nearest bay display
    const desiredYaw = Math.PI + THREE.MathUtils.clamp(-this.worldPos.x * 0.08, -0.32, 0.32);
    this.group.rotation.y = THREE.MathUtils.damp(this.group.rotation.y, desiredYaw, 3.5, dt);

    // Smooth physiological parameter transitions
    this.heartRate = THREE.MathUtils.damp(this.heartRate, this.targetHr, 4.0, dt);
    this.respirationRate = THREE.MathUtils.damp(this.respirationRate, this.targetRr, 4.0, dt);
    this.accentColor.lerp(this.targetAccent, Math.min(1, dt * 4));

    // Advance phase accumulators accurately in cycles per second
    this.heartPhase = (this.heartPhase + dt * (this.heartRate / 60)) % 1.0;
    this.breathPhase = (this.breathPhase + dt * (this.respirationRate / 60)) % 1.0;

    this.cardiacPulse = cardiacPulseEnvelope(this.heartPhase);
    this.breathLevel = respirationEnvelope(this.breathPhase);

    // Update particle humanoid shader uniforms
    const u = this.material.uniforms;
    u.uTime.value = elapsed;
    u.uOpacity.value = this.opacity;
    u.uBreath.value = this.breathLevel;
    u.uHeartPulse.value = this.cardiacPulse;
    u.uHeartWave.value = this.heartPhase;
    u.uAccentColor.value.copy(this.accentColor);

    // Animate internal cardiac core glow sprite (rich crimson beat, never washed out)
    const heartScale = 0.2 + this.cardiacPulse * 0.24;
    this.heartSprite.scale.set(heartScale, heartScale, 1);
    this.heartSpriteMat.opacity = (0.28 + this.cardiacPulse * 0.54) * this.opacity;

    // Animate holographic respiration chest rings
    this.breathRings.forEach(({ mesh, mat, index }) => {
      const staggeredPhase = (this.breathPhase - index * 0.07 + 1) % 1;
      const b = respirationEnvelope(staggeredPhase);
      const scale = 0.88 + b * 0.34;
      mesh.scale.set(scale, scale * 0.78, 1);
      mesh.position.y = 1.24 + (index - 1) * 0.072 + b * 0.042;
      mat.opacity = (0.12 + b * 0.36) * (1 - index * 0.22) * this.opacity;
    });

    // Update curved sensing arc from Center Podium Sensor Pod -> Subject Chest
    this.beamLine.visible = showBeams && this.opacity > 0.04;
    this.beamPacket.visible = showBeams && this.opacity > 0.04;
    if (this.beamLine.visible) {
      const start = BOOTH.sensorOrigin;
      const end = new THREE.Vector3(this.worldPos.x, 1.28, this.worldPos.z);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += 0.34 + 0.08 * Math.sin(elapsed * 1.6);

      const posAttr = this.beamGeometry.attributes.position;
      const segs = posAttr.count - 1;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const inv = 1 - t;
        const x = inv * inv * start.x + 2 * inv * t * mid.x + t * t * end.x;
        const y = inv * inv * start.y + 2 * inv * t * mid.y + t * t * end.y;
        const z = inv * inv * start.z + 2 * inv * t * mid.z + t * t * end.z;
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;
      this.beamMaterial.color.copy(this.accentColor);
      this.beamMaterial.opacity = (0.18 + this.cardiacPulse * 0.24) * this.opacity;

      // Packet traveling along arc
      const pt = (elapsed * 0.75 + this.heartPhase * 0.2) % 1.0;
      const pinv = 1 - pt;
      this.beamPacket.position.set(
        pinv * pinv * start.x + 2 * pinv * pt * mid.x + pt * pt * end.x,
        pinv * pinv * start.y + 2 * pinv * pt * mid.y + pt * pt * end.y,
        pinv * pinv * start.z + 2 * pinv * pt * mid.z + pt * pt * end.z
      );
      this.beamPacket.material.opacity = 0.8 * this.opacity;
    }

    return !(this.removing && this.opacity < 0.015);
  }

  getTagAnchorWorld(out = new THREE.Vector3()) {
    return out.set(this.worldPos.x, 1.84, this.worldPos.z);
  }

  dispose() {
    this.material.dispose();
    this.heartSpriteMat.dispose();
    this.breathRings.forEach(({ mesh, mat }) => {
      mesh.geometry.dispose();
      mat.dispose();
    });
    this.beamGeometry.dispose();
    this.beamMaterial.dispose();
    this.beamPacket.geometry.dispose();
    this.beamPacket.material.dispose();
  }
}

/**
 * Manages the active set of holographic particle people inside the 3D booth,
 * reconciling incoming MQTT payloads smoothly without abrupt popping.
 */
export class PeopleManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'HolographicPeople';
    scene.add(this.group);

    this.entities = new Map();
    this.showBeams = true;
  }

  reconcile(peopleArray) {
    const incomingIds = new Set();
    const list = Array.isArray(peopleArray) ? peopleArray : [];

    list.forEach((raw, idx) => {
      const id = String(raw.id || `p${idx + 1}`);
      incomingIds.add(id);

      const existing = this.entities.get(id);
      if (existing) {
        existing.syncTarget(raw);
      } else {
        const entity = new BoothPersonEntity(id, raw);
        this.group.add(entity.group);
        this.group.add(entity.beamLine);
        this.group.add(entity.beamPacket);
        this.entities.set(id, entity);
      }
    });

    // Gracefully dissolve any subject no longer present
    for (const [id, entity] of this.entities.entries()) {
      if (!incomingIds.has(id)) {
        entity.removing = true;
      }
    }
  }

  update(dt, elapsed) {
    const activeStates = [];
    for (const [id, entity] of this.entities.entries()) {
      const alive = entity.update(dt, elapsed, this.showBeams);
      if (!alive) {
        this.group.remove(entity.group);
        this.group.remove(entity.beamLine);
        this.group.remove(entity.beamPacket);
        entity.dispose();
        this.entities.delete(id);
      } else if (!entity.removing || entity.opacity > 0.15) {
        activeStates.push(entity);
      }
    }
    return activeStates;
  }

  getEntityById(id) {
    return this.entities.get(id) || null;
  }
}
