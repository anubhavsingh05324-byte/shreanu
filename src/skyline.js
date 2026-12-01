(function (global) {
  "use strict";

  const WINDOW_PALETTE = [
    "rgba(255, 214, 138, 0.85)",
    "rgba(255, 194, 102, 0.78)",
    "rgba(255, 236, 196, 0.75)",
    "rgba(164, 202, 255, 0.55)"
  ];

  function createRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  class CitySkyline {
    constructor() {
      this.width = 0;
      this.height = 0;
      this.dpr = 1;
      this.skylineHeight = 90;
      this.offscreen = document.createElement("canvas");
      this.offCtx = this.offscreen.getContext("2d");
      this.beacons = [];
      this.stars = [];
      this.twinkles = [];
    }

    resize(width, height, dpr) {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.skylineHeight = Math.max(58, Math.min(132, Math.round(height * 0.115)));

      this.offscreen.width = Math.max(1, Math.floor(width * dpr));
      this.offscreen.height = Math.max(1, Math.floor(height * dpr));

      this._generateStars();
      this._renderStaticSkyline();
    }

    _generateStars() {
      const rng = createRng(20261201);
      const count = Math.min(110, Math.max(45, Math.floor((this.width * this.height) / 16000)));
      this.stars = [];
      for (let i = 0; i < count; i++) {
        this.stars.push({
          x: rng() * this.width,
          y: rng() * (this.height - this.skylineHeight * 1.15),
          r: 0.45 + rng() * 0.95,
          baseAlpha: 0.12 + rng() * 0.3,
          speed: 0.7 + rng() * 1.8,
          phase: rng() * Math.PI * 2
        });
      }
    }

    _renderStaticSkyline() {
      const ctx = this.offCtx;
      const w = this.width;
      const h = this.height;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Subtle atmospheric horizon glow behind buildings
      const horizonGrad = ctx.createLinearGradient(0, h - this.skylineHeight * 1.7, 0, h);
      horizonGrad.addColorStop(0, "rgba(18, 28, 56, 0)");
      horizonGrad.addColorStop(0.65, "rgba(22, 32, 62, 0.22)");
      horizonGrad.addColorStop(1, "rgba(10, 14, 28, 0.55)");
      ctx.fillStyle = horizonGrad;
      ctx.fillRect(0, h - this.skylineHeight * 1.7, w, this.skylineHeight * 1.7);

      this.beacons = [];
      this.twinkles = [];

      const rng = createRng(81253);

      // Distant background skyline layer
      let bx = -10;
      while (bx < w + 20) {
        const bw = 20 + rng() * 38;
        const bh = this.skylineHeight * (0.38 + rng() * 0.62);
        const by = h - bh;
        ctx.fillStyle = "#060913";
        ctx.fillRect(bx, by, bw + 1, bh);

        if (rng() > 0.62) {
          const capW = bw * (0.45 + rng() * 0.35);
          const capH = 4 + rng() * 10;
          ctx.fillRect(bx + (bw - capW) * 0.5, by - capH, capW, capH + 1);
        }
        bx += bw - 2 + rng() * 5;
      }

      // Foreground detailed skyline layer
      let fx = -6;
      while (fx < w + 16) {
        const bw = Math.max(16, Math.round(18 + rng() * 44));
        const tallFactor = rng() > 0.84 ? 1.05 : 0.32 + rng() * 0.58;
        const bh = Math.round(this.skylineHeight * tallFactor);
        const by = h - bh;

        ctx.fillStyle = "#03050b";
        ctx.fillRect(fx, by, bw, bh);

        // Architectural crowns, setbacks, or spires
        const roofStyle = rng();
        if (roofStyle > 0.72) {
          const stepW = Math.round(bw * (0.5 + rng() * 0.3));
          const stepH = Math.round(5 + rng() * 11);
          const stepX = fx + Math.round((bw - stepW) * 0.5);
          ctx.fillRect(stepX, by - stepH, stepW, stepH + 1);

          if (rng() > 0.55 && bh > this.skylineHeight * 0.72) {
            const spireX = stepX + Math.round(stepW * 0.5);
            const spireH = Math.round(10 + rng() * 18);
            ctx.fillRect(spireX, by - stepH - spireH, 1.4, spireH);
            if (rng() > 0.45) {
              this.beacons.push({
                x: spireX + 0.7,
                y: by - stepH - spireH,
                phase: rng() * Math.PI * 2
              });
            }
          }
        } else if (roofStyle > 0.55) {
          // Slanted roof
          ctx.beginPath();
          ctx.moveTo(fx, by);
          ctx.lineTo(fx + bw, by - Math.round(6 + rng() * 10));
          ctx.lineTo(fx + bw, by + 1);
          ctx.closePath();
          ctx.fill();
        }

        // Crisp illuminated tiny windows
        if (bw >= 18 && bh >= 26) {
          const padX = 4;
          const padY = 5;
          const colStep = 5;
          const rowStep = 6;
          const winW = 1.8;
          const winH = 2.6;
          const cols = Math.floor((bw - padX * 2) / colStep);
          const rows = Math.floor((bh - padY * 2) / rowStep);
          const litChance = 0.08 + rng() * 0.16;

          for (let r = 0; r < rows; r++) {
            const rowLitBias = rng() > 0.3 ? 1 : 0.25;
            for (let c = 0; c < cols; c++) {
              if (rng() < litChance * rowLitBias) {
                const wx = fx + padX + c * colStep;
                const wy = by + padY + r * rowStep;
                const color = WINDOW_PALETTE[Math.floor(rng() * WINDOW_PALETTE.length)];
                ctx.fillStyle = color;
                ctx.fillRect(wx, wy, winW, winH);

                if (rng() < 0.08) {
                  this.twinkles.push({
                    x: wx,
                    y: wy,
                    w: winW,
                    h: winH,
                    phase: rng() * Math.PI * 2,
                    speed: 0.8 + rng() * 1.5
                  });
                }
              }
            }
          }
        }

        fx += bw + Math.round(rng() * 3 - 1);
      }
    }

    drawStars(ctx, timeSec) {
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        const alpha = s.baseAlpha * (0.65 + 0.35 * Math.sin(timeSec * s.speed + s.phase));
        ctx.fillStyle = `rgba(225, 236, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawSkyline(ctx, timeSec) {
      ctx.drawImage(this.offscreen, 0, 0, this.width, this.height);

      // Subtle window twinkle overlay
      for (let i = 0; i < this.twinkles.length; i++) {
        const t = this.twinkles[i];
        const pulse = 0.5 + 0.5 * Math.sin(timeSec * t.speed + t.phase);
        if (pulse < 0.35) {
          ctx.fillStyle = "rgba(3, 5, 11, 0.7)";
          ctx.fillRect(t.x, t.y, t.w, t.h);
        }
      }

      // Aviation spire beacons
      for (let i = 0; i < this.beacons.length; i++) {
        const b = this.beacons[i];
        const glow = Math.pow(0.5 + 0.5 * Math.sin(timeSec * 2.4 + b.phase), 4);
        if (glow > 0.08) {
          ctx.fillStyle = `rgba(255, 86, 86, ${(glow * 0.9).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(b.x, b.y, 1.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(255, 86, 86, ${(glow * 0.25).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  global.DroneShow = global.DroneShow || {};
  global.DroneShow.CitySkyline = CitySkyline;
})(window);
