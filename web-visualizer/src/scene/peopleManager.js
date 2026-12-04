import * as THREE from 'three';
import {
  BOOTH,
  cardiacPulseEnvelope,
  normalizedToBoothWorld,
  normalizedToPresenterWorld,
  respirationEnvelope,
  vitalStateColorHex
} from './boothConstants.js';
import {
  createBeamPillarMaterial,
  createHumanoidShaderMaterial,
  getSharedHumanoidGeometry,
  getSoftGlowTexture
} from './particleHumanoid.js';

/**
 * Ephemeral floor shockwave + vertical laser ring fired whenever a visitor or presenter
 * spawns into or vanishes from the booth.
 */
class SpawnShockwaveVfx {
  constructor(position, colorHex, reverse = false) {
    this.reverse = reverse;
    this.age = 0;
    this.duration = reverse ? 0.72 : 0.92;
    this.group = new THREE.Group();
    this.group.position.set(position.x, 0.02, position.z);

    // Expanding/contracting floor shockwave ring
    this.ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 48), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.group.add(this.ring);

    // Vertical holographic teleport beam cylinder
    this.pillarMat = createBeamPillarMaterial(colorHex);
    this.pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 2.15, 32, 1, true), this.pillarMat);
    this.pillar.position.y = 1.075;
    this.group.add(this.pillar);

    // Rising energy hoop
    this.hoopMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.hoop = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.012, 10, 48), this.hoopMat);
    this.hoop.rotation.x = Math.PI / 2;
    this.group.add(this.hoop);
  }

  update(dt) {
    this.age += dt;
    const t = Math.min(1, this.age / this.duration);
    const inv = 1 - t;

    if (!this.reverse) {
      // Spawn: outward shockwave + bottom-to-top scan hoop
      const ringScale = 0.5 + t * 2.85;
      this.ring.scale.set(ringScale, ringScale, 1);
      this.ringMat.opacity = inv * inv * 0.9;

      this.pillarMat.uniforms.uProgress.value = t;
      this.pillarMat.uniforms.uIntensity.value = Math.sin(t * Math.PI) * 0.85;

      this.hoop.position.y = t * 2.05;
      const hs = 1.0 + Math.sin(t * Math.PI) * 0.16;
      this.hoop.scale.set(hs, hs, 1);
      this.hoopMat.opacity = Math.sin(t * Math.PI) * 0.85;
    } else {
      // Remove: contracting snap ring + top-to-bottom dissolve flash
      const ringScale = 2.1 * inv + 0.12;
      this.ring.scale.set(ringScale, ringScale, 1);
      this.ringMat.opacity = inv * 0.92;

      this.pillarMat.uniforms.uProgress.value = 1.0 - t;
      this.pillarMat.uniforms.uIntensity.value = inv * 0.72;

      this.hoop.position.y = (1.0 - t) * 1.9;
      this.hoop.scale.set(inv + 0.15, inv + 0.15, 1);
      this.hoopMat.opacity = inv * 0.78;
    }

    return t < 1;
  }

  dispose() {
    this.ring.geometry.dispose();
    this.ringMat.dispose();
    this.pillar.geometry.dispose();
    this.pillarMat.dispose();
    this.hoop.geometry.dispose();
    this.hoopMat.dispose();
  }
}

class BoothPersonEntity {
  constructor(id, initialData, role = 'visitor') {
    this.id = id;
    this.role = role; // 'visitor' | 'presenter'
    this.isPresenter = role === 'presenter';
    this.label = initialData.label || (this.isPresenter ? `Presenter ${id}` : `Subject ${id}`);

    this.normX = initialData.x ?? 0.5;
    this.normY = initialData.y ?? 0.5;
    this.targetPos = this.isPresenter
      ? normalizedToPresenterWorld(this.normX, this.normY)
      : normalizedToBoothWorld(this.normX, this.normY);
    this.worldPos = this.targetPos.clone();

    this.targetHr = initialData.heartRate ?? 74;
    this.targetRr = initialData.respirationRate ?? 15;
    this.heartRate = this.targetHr;
    this.respirationRate = this.targetRr;
    this.confidence = initialData.confidence ?? 0.96;

    this.heartPhase = Math.random();
    this.breathPhase = Math.random();
    this.cardiacPulse = 0;
    this.breathLevel = 0;

    // Animated spawn & dissolve progress (0 -> 1)
    this.spawnProgress = 0;
    this.dissolveProgress = 0;
    this.opacity = 1;
    this.removing = false;

    this.accentColor = new THREE.Color(
      this.isPresenter ? '#f6be58' : vitalStateColorHex(this.heartRate)
    );
    this.targetAccent = this.accentColor.clone();

    this.group = new THREE.Group();
    this.group.position.copy(this.worldPos);
    // Presenters face FORWARD (+Z) toward visitors; Visitors face BACK (-Z) toward tables/screens
    this.group.rotation.y = this.isPresenter ? 0 : Math.PI;

    this.material = createHumanoidShaderMaterial({ isPresenter: this.isPresenter });
    this.points = new THREE.Points(getSharedHumanoidGeometry(), this.material);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    if (!this.isPresenter) {
      // Visitor cardiac core glow sprite
      this.heartSpriteMat = new THREE.SpriteMaterial({
        map: getSoftGlowTexture(),
        color: 0xff3b6b,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.heartSprite = new THREE.Sprite(this.heartSpriteMat);
      this.heartSprite.position.set(-0.036, 1.275, 0.038);
      this.heartSprite.scale.set(0.24, 0.24, 1);
      this.group.add(this.heartSprite);

      // Visitor thoracic respiration rings
      this.breathRings = [];
      for (let i = 0; i < 3; i++) {
        const ringGeo = new THREE.TorusGeometry(0.23 + i * 0.045, 0.0038, 10, 48);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x34f5c5,
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, 1.26 + (i - 1) * 0.075, 0);
        this.group.add(ring);
        this.breathRings.push({ mesh: ring, mat: ringMat, index: i });
      }

      // Curved contactless sensing beam from Center Podium Sensor -> Visitor Chest
      const beamPositions = new Float32Array(29 * 3);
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

      this.beamPacket = new THREE.Mesh(
        new THREE.SphereGeometry(0.024, 12, 12),
        new THREE.MeshBasicMaterial({
          color: 0x8ef5ff,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending
        })
      );
    } else {
      // Presenter subtle golden halo ring at shoulder height
      this.presenterRingMat = new THREE.MeshBasicMaterial({
        color: 0xf6be58,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.presenterRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.0045, 10, 48),
        this.presenterRingMat
      );
      this.presenterRing.rotation.x = Math.PI / 2;
      this.presenterRing.position.set(0, 1.38, 0);
      this.group.add(this.presenterRing);
    }
  }

  syncTarget(data) {
    this.removing = false;
    this.dissolveProgress = 0;
    if (data.label) this.label = data.label;
    this.normX = data.x ?? this.normX;
    this.normY = data.y ?? this.normY;
    if (this.isPresenter) {
      normalizedToPresenterWorld(this.normX, this.normY, this.targetPos);
    } else {
      normalizedToBoothWorld(this.normX, this.normY, this.targetPos);
      this.targetHr = THREE.MathUtils.clamp(Number(data.heartRate) || 74, 40, 195);
      this.targetRr = THREE.MathUtils.clamp(Number(data.respirationRate) || 15, 5, 45);
      this.confidence = data.confidence ?? 0.96;
      this.targetAccent.set(vitalStateColorHex(this.targetHr));
    }
  }

  update(dt, elapsed, showBeams) {
    if (!this.removing) {
      this.spawnProgress = Math.min(1.0, this.spawnProgress + dt / 0.85);
      this.dissolveProgress = Math.max(0.0, this.dissolveProgress - dt * 3.0);
    } else {
      this.dissolveProgress = Math.min(1.0, this.dissolveProgress + dt / 0.72);
    }

    this.opacity = this.removing
      ? 1.0 - this.dissolveProgress
      : Math.min(1.0, this.spawnProgress * 1.4);

    // Responsive high-speed gliding when dragged from controller
    this.worldPos.x = THREE.MathUtils.damp(this.worldPos.x, this.targetPos.x, 9.5, dt);
    this.worldPos.z = THREE.MathUtils.damp(this.worldPos.z, this.targetPos.z, 9.5, dt);
    this.group.position.copy(this.worldPos);

    const desiredYaw = this.isPresenter
      ? THREE.MathUtils.clamp(-this.worldPos.x * 0.08, -0.26, 0.26)
      : Math.PI + THREE.MathUtils.clamp(-this.worldPos.x * 0.08, -0.32, 0.32);
    this.group.rotation.y = THREE.MathUtils.damp(this.group.rotation.y, desiredYaw, 5.0, dt);

    if (!this.isPresenter) {
      this.heartRate = THREE.MathUtils.damp(this.heartRate, this.targetHr, 5.5, dt);
      this.respirationRate = THREE.MathUtils.damp(this.respirationRate, this.targetRr, 5.5, dt);
      this.accentColor.lerp(this.targetAccent, Math.min(1, dt * 5));

      this.heartPhase = (this.heartPhase + dt * (this.heartRate / 60)) % 1.0;
      this.breathPhase = (this.breathPhase + dt * (this.respirationRate / 60)) % 1.0;
      this.cardiacPulse = cardiacPulseEnvelope(this.heartPhase);
      this.breathLevel = respirationEnvelope(this.breathPhase);
    } else {
      this.breathLevel = 0.5 + 0.5 * Math.sin(elapsed * 1.4);
      this.cardiacPulse = 0.25 + 0.2 * Math.sin(elapsed * 2.2);
    }

    const u = this.material.uniforms;
    u.uTime.value = elapsed;
    u.uOpacity.value = 1.0;
    u.uSpawnProgress.value = this.spawnProgress;
    u.uDissolveProgress.value = this.dissolveProgress;
    u.uBreath.value = this.breathLevel;
    u.uHeartPulse.value = this.cardiacPulse;
    u.uHeartWave.value = this.heartPhase;
    u.uAccentColor.value.copy(this.accentColor);

    const visAlpha = Math.max(0, Math.min(1, this.spawnProgress * (1 - this.dissolveProgress)));

    if (!this.isPresenter) {
      const heartScale = 0.2 + this.cardiacPulse * 0.24;
      this.heartSprite.scale.set(heartScale, heartScale, 1);
      this.heartSpriteMat.opacity = (0.28 + this.cardiacPulse * 0.54) * visAlpha;

      this.breathRings.forEach(({ mesh, mat, index }) => {
        const staggeredPhase = (this.breathPhase - index * 0.07 + 1) % 1;
        const b = respirationEnvelope(staggeredPhase);
        const scale = 0.88 + b * 0.34;
        mesh.scale.set(scale, scale * 0.78, 1);
        mesh.position.y = 1.24 + (index - 1) * 0.072 + b * 0.042;
        mat.opacity = (0.12 + b * 0.36) * (1 - index * 0.22) * visAlpha;
      });

      this.beamLine.visible = showBeams && visAlpha > 0.08;
      this.beamPacket.visible = showBeams && visAlpha > 0.08;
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
          posAttr.setXYZ(
            i,
            inv * inv * start.x + 2 * inv * t * mid.x + t * t * end.x,
            inv * inv * start.y + 2 * inv * t * mid.y + t * t * end.y,
            inv * inv * start.z + 2 * inv * t * mid.z + t * t * end.z
          );
        }
        posAttr.needsUpdate = true;
        this.beamMaterial.color.copy(this.accentColor);
        this.beamMaterial.opacity = (0.18 + this.cardiacPulse * 0.24) * visAlpha;

        const pt = (elapsed * 0.8 + this.heartPhase * 0.2) % 1.0;
        const pinv = 1 - pt;
        this.beamPacket.position.set(
          pinv * pinv * start.x + 2 * pinv * pt * mid.x + pt * pt * end.x,
          pinv * pinv * start.y + 2 * pinv * pt * mid.y + pt * pt * end.y,
          pinv * pinv * start.z + 2 * pinv * pt * mid.z + pt * pt * end.z
        );
        this.beamPacket.material.opacity = 0.8 * visAlpha;
      }
    } else if (this.presenterRing) {
      this.presenterRing.rotation.z = elapsed * 0.6;
      const rs = 0.96 + 0.06 * Math.sin(elapsed * 1.8);
      this.presenterRing.scale.set(rs, rs, 1);
      this.presenterRingMat.opacity = 0.32 * visAlpha;
    }

    return !(this.removing && this.dissolveProgress >= 0.99);
  }

  getTagAnchorWorld(out = new THREE.Vector3()) {
    return out.set(this.worldPos.x, this.isPresenter ? 1.82 : 1.84, this.worldPos.z);
  }

  dispose() {
    this.material.dispose();
    if (this.heartSpriteMat) this.heartSpriteMat.dispose();
    if (this.breathRings) {
      this.breathRings.forEach(({ mesh, mat }) => {
        mesh.geometry.dispose();
        mat.dispose();
      });
    }
    if (this.beamGeometry) this.beamGeometry.dispose();
    if (this.beamMaterial) this.beamMaterial.dispose();
    if (this.beamPacket) {
      this.beamPacket.geometry.dispose();
      this.beamPacket.material.dispose();
    }
    if (this.presenterRing) {
      this.presenterRing.geometry.dispose();
      this.presenterRingMat.dispose();
    }
  }
}

/**
 * Manages BOTH holographic Visitors (in front of tables) AND Presenters (standing
 * between the rear screens and the demo tables), triggering teleport beam + floor
 * shockwave burst VFX whenever someone is added or removed.
 */
export class PeopleManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'HolographicPeople';
    scene.add(this.group);

    this.visitors = new Map();
    this.presenters = new Map();
    this.vfxEffects = [];
    this.showBeams = true;
    this._initialized = false;
  }

  _spawnVfx(pos, colorHex, reverse = false) {
    const vfx = new SpawnShockwaveVfx(pos, colorHex, reverse);
    this.group.add(vfx.group);
    this.vfxEffects.push(vfx);
  }

  reconcileVisitors(peopleArray) {
    this._reconcileMap(this.visitors, peopleArray, 'visitor');
    this._initialized = true;
  }

  reconcilePresenters(presentersArray) {
    if (!Array.isArray(presentersArray)) return;
    this._reconcileMap(this.presenters, presentersArray, 'presenter');
  }

  _reconcileMap(map, incomingList, role) {
    const incomingIds = new Set();
    const list = Array.isArray(incomingList) ? incomingList : [];

    list.forEach((raw, idx) => {
      const id = String(raw.id || `${role === 'presenter' ? 'pres' : 'p'}${idx + 1}`);
      incomingIds.add(id);

      const existing = map.get(id);
      if (existing) {
        const wasRemoving = existing.removing;
        existing.syncTarget(raw);
        if (wasRemoving) {
          this._spawnVfx(existing.worldPos, role === 'presenter' ? 0xf6be58 : 0x3ce8ff, false);
        }
      } else {
        const entity = new BoothPersonEntity(id, raw, role);
        this.group.add(entity.group);
        if (entity.beamLine) this.group.add(entity.beamLine);
        if (entity.beamPacket) this.group.add(entity.beamPacket);
        map.set(id, entity);

        // Fire dramatic teleport pillar + shockwave on add
        this._spawnVfx(
          entity.worldPos,
          role === 'presenter' ? 0xf6be58 : vitalStateColorHex(entity.heartRate),
          false
        );
      }
    });

    for (const [id, entity] of map.entries()) {
      if (!incomingIds.has(id) && !entity.removing) {
        entity.removing = true;
        // Fire reverse quantum snap VFX on remove
        this._spawnVfx(
          entity.worldPos,
          role === 'presenter' ? 0xf6be58 : 0xff3b6b,
          true
        );
      }
    }
  }

  update(dt, elapsed) {
    const activeVisitors = [];
    const activePresenters = [];

    for (const [id, entity] of this.visitors.entries()) {
      const alive = entity.update(dt, elapsed, this.showBeams);
      if (!alive) {
        this._removeEntity(entity);
        this.visitors.delete(id);
      } else if (!entity.removing || entity.opacity > 0.15) {
        activeVisitors.push(entity);
      }
    }

    for (const [id, entity] of this.presenters.entries()) {
      const alive = entity.update(dt, elapsed, false);
      if (!alive) {
        this._removeEntity(entity);
        this.presenters.delete(id);
      } else if (!entity.removing || entity.opacity > 0.15) {
        activePresenters.push(entity);
      }
    }

    // Update shockwave & teleport pillar VFX
    for (let i = this.vfxEffects.length - 1; i >= 0; i--) {
      const keep = this.vfxEffects[i].update(dt);
      if (!keep) {
        this.group.remove(this.vfxEffects[i].group);
        this.vfxEffects[i].dispose();
        this.vfxEffects.splice(i, 1);
      }
    }

    return {
      visitors: activeVisitors,
      presenters: activePresenters,
      all: [...activeVisitors, ...activePresenters]
    };
  }

  _removeEntity(entity) {
    this.group.remove(entity.group);
    if (entity.beamLine) this.group.remove(entity.beamLine);
    if (entity.beamPacket) this.group.remove(entity.beamPacket);
    entity.dispose();
  }

  getEntityById(id) {
    return this.visitors.get(id) || this.presenters.get(id) || null;
  }
}
