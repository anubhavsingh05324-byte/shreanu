(function (global) {
  "use strict";

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function createGlowSprite(coreColor, midColor, outerColor) {
    const size = 32;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    const half = size / 2;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, coreColor);
    grad.addColorStop(0.28, midColor);
    grad.addColorStop(0.62, outerColor);
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  class DroneSwarm {
    constructor() {
      this.drones = [];
      this.portraitDots = [];
      this.portraitAspect = 9 / 16;
      this.width = 1280;
      this.height = 720;
      this.skylineHeight = 90;

      this.mode = "auto"; // "auto" | "sphere" | "portrait"
      this.loop = true;
      this.glowMultiplier = 1.0;

      this.showTime = 0;
      this.sphereYaw = 0;
      this.userYaw = 0;
      this.userPitch = 0;
      this.targetYaw = 0;
      this.targetPitch = 0;

      // Smooth swirl wave when morphing from one photo to the next
      this.photoMorphProgress = 1;
      this.photoMorphDuration = 0.85;

      // Timeline durations (seconds)
      this.tSphereEnd = 5.6;
      this.tMorphEnd = 7.8;

      this.poolSize = 4800;
      this._initPool(this.poolSize);

      this.sprites = [
        createGlowSprite("rgba(255,250,242,1)", "rgba(255,222,188,0.65)", "rgba(255,188,142,0.14)"),
        createGlowSprite("rgba(255,244,230,1)", "rgba(255,204,162,0.62)", "rgba(246,162,120,0.14)"),
        createGlowSprite("rgba(255,235,216,1)", "rgba(245,180,145,0.58)", "rgba(225,138,108,0.13)")
      ];
    }

    _initPool(count) {
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      this.drones = new Array(count);

      for (let i = 0; i < count; i++) {
        const y = 1 - (i / (count - 1)) * 2;
        const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * i;

        this.drones[i] = {
          sx: Math.cos(theta) * radiusAtY,
          sy: y,
          sz: Math.sin(theta) * radiusAtY,
          px: 0,
          py: 0,
          pz: 0,
          pIntensity: 0,
          pSize: 0.7,
          warmth: 0.8,
          hasPortrait: false,
          launchX: Math.sin(i * 12.9898) * 0.9,
          launchY: Math.cos(i * 78.233) * 0.6,
          launchZ: Math.sin(i * 39.425) * 0.8,
          x: 0,
          y: 0,
          z: 0,
          alpha: 0,
          size: 1,
          phase: (i * 0.6180339) % (Math.PI * 2),
          swirlAngle: (i * 2.39996) % (Math.PI * 2),
          spriteIdx: i % 3
        };
      }
    }

    resize(width, height, skylineHeight) {
      this.width = width;
      this.height = height;
      this.skylineHeight = skylineHeight;
    }

    setPortraitData(portraitData, triggerMorph) {
      const dots = portraitData.dots || [];
      this.portraitDots = dots;
      this.portraitAspect = portraitData.aspect || 0.5625;

      // Extend pool non-destructively if an ultra-dense portrait exceeds current pool
      if (dots.length > this.drones.length) {
        const extraStart = this.drones.length;
        const goldenAngle = Math.PI * (3 - Math.sqrt(5));
        for (let i = extraStart; i < dots.length; i++) {
          const y = 1 - (i / Math.max(1, dots.length - 1)) * 2;
          const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
          const theta = goldenAngle * i;
          this.drones.push({
            sx: Math.cos(theta) * radiusAtY,
            sy: y,
            sz: Math.sin(theta) * radiusAtY,
            px: 0,
            py: 0,
            pz: 0,
            pIntensity: 0,
            pSize: 0.7,
            warmth: 0.8,
            hasPortrait: false,
            launchX: Math.sin(i * 12.9898) * 0.9,
            launchY: Math.cos(i * 78.233) * 0.6,
            launchZ: Math.sin(i * 39.425) * 0.8,
            x: Math.sin(i * 12.9898) * 120,
            y: Math.cos(i * 78.233) * 80,
            z: 0,
            alpha: 0,
            size: 1,
            phase: (i * 0.6180339) % (Math.PI * 2),
            swirlAngle: (i * 2.39996) % (Math.PI * 2),
            spriteIdx: i % 3
          });
        }
      }

      const count = this.drones.length;
      // Deterministic permutation so morphing between photos flows gracefully
      const order = new Int32Array(count);
      for (let i = 0; i < count; i++) order[i] = i;
      let seed = 13379 + dots.length * 7;
      for (let i = count - 1; i > 0; i--) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const j = seed % (i + 1);
        const tmp = order[i];
        order[i] = order[j];
        order[j] = tmp;
      }

      for (let i = 0; i < count; i++) {
        const d = this.drones[i];
        const slot = order[i];
        if (slot < dots.length) {
          const pDot = dots[slot];
          d.px = pDot.nx;
          d.py = pDot.ny;
          d.pz = pDot.nz;
          d.pIntensity = pDot.intensity;
          d.pSize = pDot.size;
          d.warmth = pDot.warmth;
          d.hasPortrait = true;
          d.spriteIdx = pDot.warmth > 0.7 ? 0 : pDot.warmth > 0.42 ? 1 : 2;
        } else {
          d.px = d.sx * 0.35;
          d.py = d.sy * 0.2;
          d.pz = d.sz * 0.1;
          d.pIntensity = 0;
          d.pSize = 0.6;
          d.hasPortrait = false;
        }
      }

      if (triggerMorph) {
        this.photoMorphProgress = 0;
      }
    }

    setMode(mode) {
      this.mode = mode;
      if (mode === "sphere") {
        this.showTime = 2.0;
      } else if (mode === "portrait") {
        this.showTime = this.tMorphEnd + 0.2;
      }
    }

    replay() {
      this.showTime = 0;
      this.photoMorphProgress = 1;
      this.userYaw = 0;
      this.userPitch = 0;
      this.targetYaw = 0;
      this.targetPitch = 0;
      const horizonY = this.height * 0.42;
      for (let i = 0; i < this.drones.length; i++) {
        const d = this.drones[i];
        d.x = d.launchX * this.width * 0.45;
        d.y = horizonY + d.launchY * 60;
        d.z = d.launchZ * 180;
      }
    }

    addOrbit(deltaYaw, deltaPitch) {
      this.targetYaw += deltaYaw;
      this.targetPitch = clamp(this.targetPitch + deltaPitch, -0.45, 0.45);
    }

    setHoverParallax(normX, normY) {
      if (this.mode === "portrait" || (this.mode === "auto" && this.showTime > this.tMorphEnd)) {
        this.targetYaw = clamp(normX * 0.14, -0.18, 0.18);
        this.targetPitch = clamp(normY * 0.1, -0.14, 0.14);
      }
    }

    getCurrentStageInfo() {
      if (this.mode === "sphere") {
        return { phase: "sphere", nameVisible: false };
      }
      if (this.mode === "portrait") {
        return { phase: "portrait", nameVisible: true };
      }
      if (this.showTime < this.tSphereEnd) {
        return { phase: "sphere", nameVisible: false };
      }
      if (this.showTime < this.tMorphEnd) {
        return { phase: "morph", nameVisible: false };
      }
      return {
        phase: "portrait",
        nameVisible: this.showTime > this.tMorphEnd + 0.75
      };
    }

    update(dt, timeSec) {
      const clampedDt = Math.min(dt, 0.05);
      const clockDt = Math.min(dt, 0.25);

      if (this.mode === "auto") {
        this.showTime += clockDt;
      }

      if (this.photoMorphProgress < 1) {
        this.photoMorphProgress = Math.min(1, this.photoMorphProgress + clockDt / this.photoMorphDuration);
      }

      this.sphereYaw += clockDt * 0.52;
      this.userYaw += (this.targetYaw - this.userYaw) * Math.min(1, clockDt * 5.5);
      this.userPitch += (this.targetPitch - this.userPitch) * Math.min(1, clockDt * 5.5);

      if (this.mode === "sphere" || (this.mode === "auto" && this.showTime < this.tMorphEnd)) {
        this.targetPitch *= Math.pow(0.5, clampedDt);
      }

      const stage = this.getCurrentStageInfo();

      let launchMix = 0;
      let portraitMix = 0;
      let swirlStrength = 0;

      if (this.mode === "sphere") {
        portraitMix = 0;
      } else if (this.mode === "portrait") {
        portraitMix = 1;
      } else {
        if (this.showTime < 1.6) {
          launchMix = 1 - smoothstep(0.0, 1.6, this.showTime);
        }
        if (this.showTime >= this.tSphereEnd && this.showTime < this.tMorphEnd) {
          const m = (this.showTime - this.tSphereEnd) / (this.tMorphEnd - this.tSphereEnd);
          portraitMix = smoothstep(0.08, 0.96, m);
          swirlStrength = Math.sin(m * Math.PI);
        } else if (this.showTime >= this.tMorphEnd) {
          portraitMix = 1;
        }
      }

      // Add gentle ripple pulse during 5-second photo-to-photo transitions
      if (this.photoMorphProgress < 1 && portraitMix > 0.5) {
        swirlStrength = Math.max(swirlStrength, Math.sin(this.photoMorphProgress * Math.PI) * 0.22);
      }

      const safeSkyHeight = this.height - this.skylineHeight;
      const sphereRadius = Math.min(this.width * 0.34, safeSkyHeight * 0.32, 275);
      const widthRatio = this.width < 640 ? 0.72 : 0.78;
      const portraitMaxW = Math.min(this.width * widthRatio, (safeSkyHeight * 0.64) / Math.max(0.35, this.portraitAspect));
      const portraitScale = Math.max(175, portraitMaxW);

      const sphereRotY = this.sphereYaw + this.userYaw;
      const sphereRotX = 0.2 + this.userPitch;
      const cosSY = Math.cos(sphereRotY);
      const sinSY = Math.sin(sphereRotY);
      const cosSX = Math.cos(sphereRotX);
      const sinSX = Math.sin(sphereRotX);

      const pRotY = this.userYaw * 0.65;
      const pRotX = this.userPitch * 0.55;
      const cosPY = Math.cos(pRotY);
      const sinPY = Math.sin(pRotY);
      const cosPX = Math.cos(pRotX);
      const sinPX = Math.sin(pRotX);

      const springRate = stage.phase === "morph" ? 5.8 : 9.2;
      const lerpFactor = 1 - Math.exp(-springRate * clockDt);

      for (let i = 0; i < this.drones.length; i++) {
        const d = this.drones[i];

        // Sphere target
        let sx = d.sx * sphereRadius;
        let sy = d.sy * sphereRadius;
        let sz = d.sz * sphereRadius;
        const rx1 = sx * cosSY - sz * sinSY;
        const rz1 = sx * sinSY + sz * cosSY;
        const ry2 = sy * cosSX - rz1 * sinSX;
        const rz2 = sy * sinSX + rz1 * cosSX;

        // Portrait target
        let px = d.px * portraitScale;
        let py = d.py * portraitScale - safeSkyHeight * 0.045;
        let pz = d.pz * portraitScale;
        const prx1 = px * cosPY - pz * sinPY;
        const prz1 = px * sinPY + pz * cosPY;
        const pry2 = py * cosPX - prz1 * sinPX;
        const prz2 = py * sinPX + prz1 * cosPX;

        let tx = rx1 + (prx1 - rx1) * portraitMix;
        let ty = ry2 + (pry2 - ry2) * portraitMix;
        let tz = rz2 + (prz2 - rz2) * portraitMix;

        if (launchMix > 0.001) {
          const lx = d.launchX * this.width * 0.42;
          const ly = safeSkyHeight * 0.46 + d.launchY * 70;
          const lz = d.launchZ * 210;
          tx = tx + (lx - tx) * launchMix;
          ty = ty + (ly - ty) * launchMix;
          tz = tz + (lz - tz) * launchMix;
        }

        if (swirlStrength > 0.001) {
          const angle = d.swirlAngle + timeSec * 1.9;
          const spread = sphereRadius * 0.62 * swirlStrength;
          tx += Math.cos(angle) * spread;
          ty += Math.sin(angle * 1.3 + d.phase) * spread * 0.55;
          tz += Math.sin(angle) * spread * 0.8;
        }

        const hoverAmp = portraitMix > 0.85 ? 0.65 : 1.1;
        tx += Math.sin(timeSec * 1.6 + d.phase) * hoverAmp;
        ty += Math.cos(timeSec * 1.3 + d.phase * 1.7) * hoverAmp;

        d.x += (tx - d.x) * lerpFactor;
        d.y += (ty - d.y) * lerpFactor;
        d.z += (tz - d.z) * lerpFactor;

        // Sphere uses ~2000 drones evenly; excess pool drones stay hidden until needed by ultra-dense portraits
        const sphereVisibility = i < 2000 ? 0.86 : 0;
        const targetAlpha =
          (sphereVisibility * (1 - portraitMix) + d.pIntensity * portraitMix) *
          (1 - launchMix * 0.35);
        const targetSize = 1.0 * (1 - portraitMix) + d.pSize * portraitMix;

        d.alpha += (targetAlpha - d.alpha) * Math.min(1, clampedDt * 6.5);
        d.size += (targetSize - d.size) * Math.min(1, clampedDt * 6.5);
      }

      return stage;
    }

    draw(ctx, timeSec) {
      const centerX = this.width * 0.5;
      const centerY = (this.height - this.skylineHeight) * 0.47;
      const fov = Math.max(680, Math.min(this.width, this.height) * 1.05);
      const responsiveDotScale = clamp(Math.min(this.width, this.height) / 760, 0.72, 1.25);
      const glow = this.glowMultiplier;

      ctx.save();

      // Pass 1: Soft additive outer halo
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < this.drones.length; i++) {
        const d = this.drones[i];
        if (d.alpha < 0.04) continue;

        const denom = fov + d.z;
        if (denom <= 40) continue;
        const scale = fov / denom;
        const sx = centerX + d.x * scale;
        const sy = centerY + d.y * scale;

        const depthShade = clamp(0.2 + 0.82 * ((scale - 0.68) / 0.52), 0.18, 1.15);
        const twinkle = 0.9 + 0.1 * Math.sin(timeSec * 3.1 + d.phase);
        const alpha = clamp(d.alpha * depthShade * twinkle * 0.32 * glow, 0, 0.85);
        const spriteSize = 9.2 * d.size * scale * responsiveDotScale * (0.85 + 0.25 * glow);

        const sprite = this.sprites[d.spriteIdx];
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, sx - spriteSize * 0.5, sy - spriteSize * 0.5, spriteSize, spriteSize);
      }

      // Pass 2: Crisp luminous drone core dots
      ctx.globalCompositeOperation = "source-over";
      for (let i = 0; i < this.drones.length; i++) {
        const d = this.drones[i];
        if (d.alpha < 0.05) continue;

        const denom = fov + d.z;
        if (denom <= 40) continue;
        const scale = fov / denom;
        const sx = centerX + d.x * scale;
        const sy = centerY + d.y * scale;

        const depthShade = clamp(0.18 + 0.84 * ((scale - 0.68) / 0.52), 0.16, 1.1);
        const twinkle = 0.92 + 0.08 * Math.sin(timeSec * 3.1 + d.phase);
        const coreAlpha = clamp(d.alpha * depthShade * twinkle * (0.88 + 0.15 * glow), 0, 1);
        const radius = Math.max(0.6, 1.32 * d.size * scale * responsiveDotScale);

        ctx.globalAlpha = coreAlpha;
        ctx.fillStyle = d.warmth > 0.72 ? "#fff4e8" : d.warmth > 0.45 ? "#ffdec2" : "#f5bc98";
        ctx.beginPath();
        ctx.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  global.DroneShow = global.DroneShow || {};
  global.DroneShow.DroneSwarm = DroneSwarm;
})(window);
