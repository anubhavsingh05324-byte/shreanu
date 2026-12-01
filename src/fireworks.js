(function (global) {
  "use strict";

  const PALETTES = [
    ["#ff5c8a", "#ffd166", "#38e8ff"],
    ["#ff7b3b", "#ffb84d", "#ffe89e"],
    ["#3de8ff", "#6b8cff", "#ff6bd6"],
    ["#ff4f6d", "#ff9e44", "#fff0a8"],
    ["#57ff9a", "#3de8ff", "#ffd166"],
    ["#d97bff", "#ff5ca8", "#ffe28a"]
  ];

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  class FireworksSystem {
    constructor() {
      this.rockets = [];
      this.sparks = [];
      this.enabled = true;
      this.nextSpawnAt = 0.35;
      this.width = 1280;
      this.height = 720;
      this.skylineHeight = 90;
    }

    resize(width, height, skylineHeight) {
      this.width = width;
      this.height = height;
      this.skylineHeight = skylineHeight;
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
    }

    launchRandomFlank() {
      // Frame the left & right flanks around the drone portrait just like the video
      const isLeft = Math.random() < 0.5;
      const minX = isLeft ? this.width * 0.05 : this.width * 0.74;
      const maxX = isLeft ? this.width * 0.26 : this.width * 0.95;
      const targetX = rand(minX, maxX);
      const targetY = rand(this.height * 0.14, this.height * 0.76);
      this.launchAt(targetX, targetY);
    }

    launchAt(targetX, targetY) {
      const startX = targetX + rand(-36, 36);
      const startY = this.height - Math.max(24, this.skylineHeight * 0.45);
      const clampedTargetY = Math.min(targetY, startY - 70);
      const palette = PALETTES[Math.floor(Math.random() * PALETTES.length)];
      const flightTime = rand(0.55, 0.9);

      this.rockets.push({
        x: startX,
        y: startY,
        prevX: startX,
        prevY: startY,
        startX,
        startY,
        targetX,
        targetY: clampedTargetY,
        elapsed: 0,
        duration: flightTime,
        color: palette[0],
        palette
      });
    }

    _explode(x, y, palette) {
      const roll = Math.random();
      if (roll < 0.42) {
        // Multi-ring rainbow / dual-tone chrysanthemum
        const rings = [
          { count: 42, speed: rand(120, 175), color: palette[0] },
          { count: 32, speed: rand(78, 112), color: palette[1] },
          { count: 22, speed: rand(42, 68), color: palette[2] }
        ];
        for (let r = 0; r < rings.length; r++) {
          const ring = rings[r];
          for (let i = 0; i < ring.count; i++) {
            const angle = (i / ring.count) * Math.PI * 2 + rand(-0.05, 0.05);
            const speed = ring.speed * rand(0.9, 1.1);
            this._addSpark(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, ring.color, rand(0.95, 1.55), 1.65);
          }
        }
      } else if (roll < 0.78) {
        // Classic radial starburst peony
        const count = 68;
        for (let i = 0; i < count; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = rand(40, 195);
          const color = palette[i % palette.length];
          this._addSpark(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, color, rand(1.0, 1.65), 1.55);
        }
      } else {
        // Crisp spoked starburst ring
        const spokes = 26;
        for (let i = 0; i < spokes; i++) {
          const angle = (i / spokes) * Math.PI * 2;
          const baseSpeed = rand(125, 165);
          const color = palette[i % palette.length];
          for (let k = 0; k < 3; k++) {
            const s = baseSpeed * (0.55 + k * 0.24);
            this._addSpark(x, y, Math.cos(angle) * s, Math.sin(angle) * s, color, rand(0.95, 1.4), 1.5);
          }
        }
      }
    }

    _addSpark(x, y, vx, vy, color, life, size) {
      if (this.sparks.length > 1600) {
        this.sparks.shift();
      }
      this.sparks.push({
        x,
        y,
        prevX: x,
        prevY: y,
        vx,
        vy,
        color,
        life,
        maxLife: life,
        size,
        twinkleOffset: Math.random() * Math.PI * 2
      });
    }

    update(dt, timeSec) {
      if (this.enabled) {
        this.nextSpawnAt -= dt;
        if (this.nextSpawnAt <= 0) {
          this.launchRandomFlank();
          if (Math.random() < 0.35) {
            this.launchRandomFlank();
          }
          this.nextSpawnAt = rand(0.85, 2.05);
        }
      }

      // Update rockets
      for (let i = this.rockets.length - 1; i >= 0; i--) {
        const r = this.rockets[i];
        r.prevX = r.x;
        r.prevY = r.y;
        r.elapsed += dt;
        const t = Math.min(1, r.elapsed / r.duration);
        const eased = 1 - Math.pow(1 - t, 2.2);
        r.x = r.startX + (r.targetX - r.startX) * t;
        r.y = r.startY + (r.targetY - r.startY) * eased;

        if (t >= 1) {
          this._explode(r.x, r.y, r.palette);
          this.rockets.splice(i, 1);
        }
      }

      // Update sparks
      const drag = Math.pow(0.24, dt);
      const gravity = 82;
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const s = this.sparks[i];
        s.prevX = s.x;
        s.prevY = s.y;
        s.vx *= drag;
        s.vy = s.vy * drag + gravity * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= dt;
        if (s.life <= 0) {
          this.sparks.splice(i, 1);
        }
      }
      this._lastTimeSec = timeSec;
    }

    draw(ctx) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      // Draw rising rockets
      for (let i = 0; i < this.rockets.length; i++) {
        const r = this.rockets[i];
        ctx.strokeStyle = "rgba(255, 224, 175, 0.72)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(r.prevX, r.prevY);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();

        ctx.fillStyle = "#fff4dc";
        ctx.beginPath();
        ctx.arc(r.x, r.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw burst sparks
      const timeSec = this._lastTimeSec || 0;
      for (let i = 0; i < this.sparks.length; i++) {
        const s = this.sparks[i];
        const ratio = Math.max(0, s.life / s.maxLife);
        const shimmer = ratio < 0.45 ? 0.55 + 0.45 * Math.sin(timeSec * 26 + s.twinkleOffset) : 1;
        const alpha = Math.pow(ratio, 0.85) * shimmer;

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size * (0.45 + 0.55 * ratio);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(s.prevX, s.prevY);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = alpha * 0.65;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  global.DroneShow = global.DroneShow || {};
  global.DroneShow.FireworksSystem = FireworksSystem;
})(window);
