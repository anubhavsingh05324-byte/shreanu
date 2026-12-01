(function (global) {
  "use strict";

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = src;
    });
  }

  function detectAndMaskSky(rgba, w, h) {
    const total = w * h;
    const luma = new Float32Array(total);
    const sat = new Float32Array(total);
    const sky = new Uint8Array(total);

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      luma[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      sat[i] = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    }

    const mask = new Float32Array(total);
    mask.fill(1);
    let hasSkyMask = false;

    const dx = [1, -1, 0, 0];
    const dy = [0, 0, 1, -1];

    // Pass 1: Top-border bright uniform sky flood-fill (e.g., overcast sky behind heads)
    let brightTopCount = 0;
    for (let x = 0; x < w; x++) {
      if (luma[x] > 0.72 && sat[x] < 0.16) {
        brightTopCount++;
      }
    }

    if (brightTopCount >= w * 0.22) {
      hasSkyMask = true;
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;

      const trySeed = (x, y) => {
        const p = y * w + x;
        if (!sky[p] && luma[p] > 0.72 && sat[p] < 0.16) {
          sky[p] = 1;
          queue[tail++] = p;
        }
      };

      for (let x = 0; x < w; x++) {
        trySeed(x, 0);
        if (h > 2) trySeed(x, 1);
      }
      const sideLimit = Math.floor(h * 0.36);
      for (let y = 0; y < sideLimit; y++) {
        trySeed(0, y);
        trySeed(w - 1, y);
      }

      while (head < tail) {
        const curr = queue[head++];
        const cx = curr % w;
        const cy = (curr - cx) / w;
        const cl = luma[curr];

        for (let d = 0; d < 4; d++) {
          const nx = cx + dx[d];
          const ny = cy + dy[d];
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const np = ny * w + nx;
          if (sky[np]) continue;

          const nl = luma[np];
          const ns = sat[np];
          if (nl > 0.66 && ns < 0.19 && Math.abs(nl - cl) < 0.11) {
            sky[np] = 1;
            queue[tail++] = np;
          }
        }
      }
    }

    // Pass 2: Large flat blown-out white background patches (e.g., bright sky gap under tent or white signboards)
    const visited = new Uint8Array(total);
    const compQueue = new Int32Array(total);
    const minBlowoutArea = Math.floor(total * 0.025);

    for (let i = 0; i < total; i++) {
      if (sky[i] || visited[i]) continue;
      if (luma[i] > 0.91 && sat[i] < 0.09) {
        let head = 0;
        let tail = 0;
        visited[i] = 1;
        compQueue[tail++] = i;

        while (head < tail) {
          const curr = compQueue[head++];
          const cx = curr % w;
          const cy = (curr - cx) / w;
          for (let d = 0; d < 4; d++) {
            const nx = cx + dx[d];
            const ny = cy + dy[d];
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const np = ny * w + nx;
            if (sky[np] || visited[np]) continue;
            if (luma[np] > 0.87 && sat[np] < 0.12) {
              visited[np] = 1;
              compQueue[tail++] = np;
            }
          }
        }

        if (tail >= minBlowoutArea) {
          hasSkyMask = true;
          for (let k = 0; k < tail; k++) {
            sky[compQueue[k]] = 1;
          }
        }
      }
    }

    if (hasSkyMask) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = y * w + x;
          if (sky[p]) {
            mask[p] = 0;
          } else {
            let skyNeighbors = 0;
            if (x > 0 && sky[p - 1]) skyNeighbors++;
            if (x < w - 1 && sky[p + 1]) skyNeighbors++;
            if (y > 0 && sky[p - w]) skyNeighbors++;
            if (y < h - 1 && sky[p + w]) skyNeighbors++;
            if (skyNeighbors > 0) {
              mask[p] = 0.5;
            }
          }
        }
      }
    }

    return { luma, mask, hasSkyMask };
  }

  function computeAutoLevels(luma, mask) {
    const hist = new Int32Array(256);
    let count = 0;
    for (let i = 0; i < luma.length; i++) {
      if (mask[i] > 0.2) {
        const bin = clamp(Math.floor(luma[i] * 255), 0, 255);
        hist[bin]++;
        count++;
      }
    }
    if (count < 50) return { low: 0.08, high: 0.92 };

    const pLowTarget = count * 0.14;
    const pHighTarget = count * 0.95;
    let cum = 0;
    let lowBin = 20;
    let highBin = 235;
    let foundLow = false;

    for (let b = 0; b < 256; b++) {
      cum += hist[b];
      if (!foundLow && cum >= pLowTarget) {
        lowBin = b;
        foundLow = true;
      }
      if (cum >= pHighTarget) {
        highBin = b;
        break;
      }
    }

    const low = clamp(lowBin / 255, 0.03, 0.48);
    const high = Math.max(low + 0.28, clamp(highBin / 255, 0.55, 0.98));
    return { low, high };
  }

  function extractPortraitDots(imageData, densityLevel) {
    const w = imageData.width;
    const h = imageData.height;
    const rgba = imageData.data;

    const { luma, mask, hasSkyMask } = detectAndMaskSky(rgba, w, h);
    const { low, high } = computeAutoLevels(luma, mask);
    const span = high - low;

    // Normalize luminance cleanly per photo
    const normLuma = new Float32Array(w * h);
    for (let i = 0; i < normLuma.length; i++) {
      normLuma[i] = clamp((luma[i] - low) / span, 0, 1);
    }

    // 3x3 Gaussian blur to suppress wall/fabric grain before Sobel edge detection
    const smoothLuma = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let weightSum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          const yy = clamp(y + ky, 0, h - 1);
          const wy = ky === 0 ? 2 : 1;
          for (let kx = -1; kx <= 1; kx++) {
            const xx = clamp(x + kx, 0, w - 1);
            const wt = wy * (kx === 0 ? 2 : 1);
            sum += normLuma[yy * w + xx] * wt;
            weightSum += wt;
          }
        }
        smoothLuma[y * w + x] = sum / weightSum;
      }
    }

    // Local average luminance for facial feature contrast
    const localAvg = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let count = 0;
        for (let ky = -4; ky <= 4; ky += 2) {
          const yy = clamp(y + ky, 0, h - 1);
          for (let kx = -4; kx <= 4; kx += 2) {
            const xx = clamp(x + kx, 0, w - 1);
            sum += smoothLuma[yy * w + xx];
            count++;
          }
        }
        localAvg[y * w + x] = sum / count;
      }
    }

    // Sobel gradient magnitude on smoothed luminance (clean facial & hair contours, zero grain)
    const edge = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        const gx =
          -smoothLuma[p - w - 1] + smoothLuma[p - w + 1] -
          2 * smoothLuma[p - 1] + 2 * smoothLuma[p + 1] -
          smoothLuma[p + w - 1] + smoothLuma[p + w + 1];
        const gy =
          -smoothLuma[p - w - 1] - 2 * smoothLuma[p - w] - smoothLuma[p - w + 1] +
          smoothLuma[p + w - 1] + 2 * smoothLuma[p + w] + smoothLuma[p + w + 1];
        const rawEdge = Math.hypot(gx, gy);
        // Gate out tiny micro-texture noise (<0.14) while preserving true contours
        edge[p] = rawEdge > 0.14 ? clamp((rawEdge - 0.14) * 1.1, 0, 1) : 0;
      }
    }

    // Hexagonal lattice grid
    const colsByDensity = { 1: 70, 2: 84, 3: 98 };
    const cols = colsByDensity[densityLevel] || 84;
    const stepX = w / cols;
    const stepY = stepX * 0.866;
    const rows = Math.floor(h / stepY);

    const dots = [];
    const aspect = h / w;

    for (let r = 0; r < rows; r++) {
      const py = (r + 0.5) * stepY;
      const offsetX = r % 2 === 1 ? stepX * 0.5 : 0;

      for (let c = 0; c < cols; c++) {
        const px = (c + 0.5) * stepX + offsetX;
        if (px >= w - 1 || py >= h - 1) continue;

        const ix = Math.round(px);
        const iy = Math.round(py);
        const p = iy * w + ix;

        const m = mask[p];
        if (m <= 0.05) continue;

        const lum = smoothLuma[p];
        const avg = localAvg[p];
        const edg = edge[p];

        const contrasted = clamp(lum + (lum - avg) * 0.78, 0, 1);
        const hairBoost = lum < 0.32 ? edg * 0.95 : edg * 0.35;
        const tone = Math.pow(contrasted, 1.24) * 1.08;
        let intensity = clamp(Math.max(tone, hairBoost) + edg * 0.12, 0, 1);

        const nxNorm = px / w;
        const nyNorm = py / h;
        const bottomFade = nyNorm > 0.85 ? clamp((1.0 - nyNorm) / 0.15, 0, 1) : 1;
        const sideFade =
          nxNorm < 0.04 ? clamp(nxNorm / 0.04, 0, 1) :
          nxNorm > 0.96 ? clamp((1 - nxNorm) / 0.04, 0, 1) : 1;

        // Soft framing vignette on photos without sky mask to isolate faces from indoor walls/edges
        let vignette = 1;
        if (!hasSkyMask) {
          const rx = (nxNorm - 0.5) * 2;
          const ry = (nyNorm - 0.47) * 2;
          const dist = Math.hypot(rx * 0.92, ry * 0.9);
          if (dist > 0.68) {
            vignette = clamp(1 - (dist - 0.68) / 0.34, 0, 1);
          }
        }

        intensity *= m * bottomFade * sideFade * vignette;
        if (intensity < 0.2) continue;

        const nx = nxNorm - 0.5;
        const ny = (nyNorm - 0.5) * aspect;
        const nz = (lum - 0.45) * 0.06;
        const warmth = clamp(0.38 + lum * 0.62, 0, 1);

        dots.push({
          nx,
          ny,
          nz,
          intensity: clamp(intensity, 0.22, 1),
          size: 0.62 + intensity * 0.8,
          warmth
        });
      }
    }

    return {
      dots,
      aspect
    };
  }

  async function buildPortraitData(src, densityLevel, fallbackUri) {
    let img;
    try {
      img = await loadImageElement(src);
    } catch (err) {
      const fb = fallbackUri || global.DEFAULT_PORTRAIT_DATA_URI;
      if (fb && src !== fb) {
        img = await loadImageElement(fb);
      } else {
        throw err;
      }
    }

    const naturalW = img.naturalWidth || img.width || 1600;
    const naturalH = img.naturalHeight || img.height || 900;
    const sampleW = naturalH > naturalW ? 220 : 300;
    const sampleH = Math.max(100, Math.round((sampleW * naturalH) / naturalW));

    const off = document.createElement("canvas");
    off.width = sampleW;
    off.height = sampleH;
    const ctx = off.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, sampleW, sampleH);

    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, sampleW, sampleH);
    } catch (securityErr) {
      const fb = fallbackUri || global.DEFAULT_PORTRAIT_DATA_URI;
      if (fb && src !== fb) {
        return buildPortraitData(fb, densityLevel, fb);
      }
      throw securityErr;
    }

    return extractPortraitDots(imageData, densityLevel);
  }

  global.DroneShow = global.DroneShow || {};
  global.DroneShow.buildPortraitData = buildPortraitData;
})(window);
