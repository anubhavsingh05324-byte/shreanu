(function (global) {
  "use strict";

  const { CitySkyline, FireworksSystem, DroneSwarm, buildPortraitData } = global.DroneShow;

  const DEFAULT_GALLERY = [
    "assets/photos/photo-01.jpg",
    "assets/photos/photo-02.jpg",
    "assets/photos/photo-03.jpg",
    "assets/photos/photo-04.jpg",
    "assets/photos/photo-05.jpg",
    "assets/photos/photo-06.jpg",
    "assets/photos/photo-07.jpg",
    "assets/photos/photo-08.jpg",
    "assets/photos/photo-09.jpg",
    "assets/photos/photo-10.jpg"
  ];

  const canvas = document.getElementById("skyCanvas");
  const ctx = canvas.getContext("2d");

  const nameOverlay = document.getElementById("nameOverlay");
  const nameText = document.getElementById("nameText");
  const hintToast = document.getElementById("hintToast");
  const hudBar = document.getElementById("hudBar");

  const modeButtons = Array.from(document.querySelectorAll(".hud-pill[data-mode]"));
  const btnPrevPhoto = document.getElementById("btnPrevPhoto");
  const btnNextPhoto = document.getElementById("btnNextPhoto");
  const photoCounter = document.getElementById("photoCounter");
  const btnPlayPause = document.getElementById("btnPlayPause");
  const iconPause = document.getElementById("iconPause");
  const iconPlay = document.getElementById("iconPlay");
  const btnReplay = document.getElementById("btnReplay");
  const btnFireworks = document.getElementById("btnFireworks");
  const btnSettings = document.getElementById("btnSettings");

  const settingsPanel = document.getElementById("settingsPanel");
  const btnCloseSettings = document.getElementById("btnCloseSettings");
  const inputName = document.getElementById("inputName");
  const inputPhoto = document.getElementById("inputPhoto");
  const btnResetPhoto = document.getElementById("btnResetPhoto");
  const rangeInterval = document.getElementById("rangeInterval");
  const valInterval = document.getElementById("valInterval");
  const rangeDensity = document.getElementById("rangeDensity");
  const valDensity = document.getElementById("valDensity");
  const rangeGlow = document.getElementById("rangeGlow");
  const valGlow = document.getElementById("valGlow");
  const chkLoop = document.getElementById("chkLoop");
  const btnBurstNow = document.getElementById("btnBurstNow");
  const btnSnapshot = document.getElementById("btnSnapshot");

  const skyline = new CitySkyline();
  const fireworks = new FireworksSystem();
  const swarm = new DroneSwarm();

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let isPaused = false;
  let simTime = 0;
  let lastFrameTime = performance.now();

  let gallery = DEFAULT_GALLERY.slice();
  let currentPhotoIdx = 0;
  let photoTimer = 0;
  let photoIntervalSec = Number(rangeInterval.value) || 5;
  let currentDensity = Number(rangeDensity.value) || 2;
  let portraitCache = new Map();
  let preloadToken = 0;

  const DENSITY_LABELS = { 1: "Standard", 2: "High", 3: "Ultra" };

  function updateCounterUI() {
    photoCounter.textContent = `${currentPhotoIdx + 1}/${gallery.length}`;
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    skyline.resize(width, height, dpr);
    fireworks.resize(width, height, skyline.skylineHeight);
    swarm.resize(width, height, skyline.skylineHeight);
  }

  function getFallbackUri(idx) {
    const arr = global.DEFAULT_PORTRAIT_GALLERY_DATA_URIS;
    if (Array.isArray(arr) && arr[idx]) return arr[idx];
    return global.DEFAULT_PORTRAIT_DATA_URI;
  }

  async function getCachedPortrait(idx, density) {
    const src = gallery[idx];
    const cacheKey = `${src}::${density}`;
    if (portraitCache.has(cacheKey)) {
      return portraitCache.get(cacheKey);
    }
    const data = await buildPortraitData(src, density, getFallbackUri(idx));
    portraitCache.set(cacheKey, data);
    return data;
  }

  async function showPhotoAtIndex(idx, triggerMorph) {
    const safeIdx = ((idx % gallery.length) + gallery.length) % gallery.length;
    currentPhotoIdx = safeIdx;
    photoTimer = 0;
    updateCounterUI();

    try {
      const data = await getCachedPortrait(safeIdx, currentDensity);
      swarm.setPortraitData(data, triggerMorph);
    } catch (err) {
      console.error("Failed to load portrait index", safeIdx, err);
    }
  }

  async function preloadRemainingGallery(density, token) {
    for (let i = 0; i < gallery.length; i++) {
      if (token !== preloadToken) return;
      try {
        await getCachedPortrait(i, density);
      } catch (err) {
        console.warn("Skipping preload for photo", i, err);
      }
      // Yield briefly to keep animations silky-smooth at 60fps
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  }

  function setMode(mode) {
    swarm.setMode(mode);
    photoTimer = 0;
    modeButtons.forEach((btn) => {
      const isActive = btn.dataset.mode === mode;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });
  }

  function setPaused(paused) {
    isPaused = paused;
    iconPause.classList.toggle("hidden", isPaused);
    iconPlay.classList.toggle("hidden", !isPaused);
  }

  function toggleSettings(forceState) {
    const open = typeof forceState === "boolean" ? forceState : settingsPanel.classList.contains("hidden");
    settingsPanel.classList.toggle("hidden", !open);
    btnSettings.classList.toggle("active", open);
    btnSettings.setAttribute("aria-expanded", String(open));
    hudBar.classList.toggle("active-hud", open);
  }

  function drawSkyBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#020308");
    grad.addColorStop(0.58, "#040712");
    grad.addColorStop(1, "#090f22");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  function advanceGalleryPhoto() {
    if (gallery.length <= 1) return;
    const nextIdx = currentPhotoIdx + 1;
    if (nextIdx >= gallery.length) {
      if (swarm.mode === "auto" && swarm.loop) {
        // After cycling through all portraits, return smoothly to the 3D Sphere and loop show
        currentPhotoIdx = 0;
        photoTimer = 0;
        updateCounterUI();
        getCachedPortrait(0, currentDensity).then((data) => {
          swarm.setPortraitData(data, false);
          swarm.showTime = 0.8;
        });
      } else if (swarm.loop || swarm.mode === "portrait") {
        showPhotoAtIndex(0, true);
      }
    } else {
      showPhotoAtIndex(nextIdx, true);
    }
  }

  function renderFrame(now) {
    const rawDt = Math.max(0, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    const fxDt = isPaused ? 0 : Math.min(rawDt, 0.05);
    const swarmDt = isPaused ? 0 : Math.min(rawDt, 0.25);
    const clockDt = isPaused ? 0 : Math.min(rawDt, 1.0);
    simTime += fxDt;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawSkyBackground();
    skyline.drawStars(ctx, simTime);

    if (!isPaused) {
      fireworks.update(fxDt, simTime);
    }
    fireworks.draw(ctx);

    const stageInfo = !isPaused ? swarm.update(swarmDt, simTime) : swarm.getCurrentStageInfo();
    swarm.draw(ctx, simTime);

    // Advance photo every N real seconds (default 5s) while in Portrait phase
    if (!isPaused && stageInfo.phase === "portrait" && gallery.length > 1) {
      photoTimer += clockDt;
      if (photoTimer >= photoIntervalSec) {
        advanceGalleryPhoto();
      }
    }

    // Draw skyline in front of firework stems & lower edge
    skyline.drawSkyline(ctx, simTime);

    const showName = stageInfo.nameVisible && nameText.textContent.trim().length > 0;
    nameOverlay.classList.toggle("visible", showName);

    requestAnimationFrame(renderFrame);
  }

  // Pointer interactions on canvas
  let pointerDown = false;
  let pointerDragged = false;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener("pointerdown", (e) => {
    pointerDown = true;
    pointerDragged = false;
    startX = e.clientX;
    startY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (pointerDown) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        pointerDragged = true;
      }
      swarm.addOrbit(dx * 0.006, dy * 0.004);
      lastX = e.clientX;
      lastY = e.clientY;
    } else {
      const normX = (e.clientX / Math.max(1, width) - 0.5) * 2;
      const normY = (e.clientY / Math.max(1, height) - 0.5) * 2;
      swarm.setHoverParallax(normX, normY);
    }
  });

  canvas.addEventListener("pointerup", (e) => {
    if (pointerDown && !pointerDragged) {
      fireworks.launchAt(e.clientX, e.clientY);
    }
    pointerDown = false;
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener("pointercancel", () => {
    pointerDown = false;
  });

  // Control bindings
  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      setMode(btn.dataset.mode);
    });
  });

  btnPrevPhoto.addEventListener("click", () => {
    if (swarm.mode === "sphere") setMode("portrait");
    showPhotoAtIndex(currentPhotoIdx - 1, true);
  });

  btnNextPhoto.addEventListener("click", () => {
    if (swarm.mode === "sphere") setMode("portrait");
    showPhotoAtIndex(currentPhotoIdx + 1, true);
  });

  btnPlayPause.addEventListener("click", () => {
    setPaused(!isPaused);
  });

  btnReplay.addEventListener("click", () => {
    setPaused(false);
    setMode("auto");
    showPhotoAtIndex(0, false).then(() => {
      swarm.replay();
      fireworks.launchRandomFlank();
    });
  });

  btnFireworks.addEventListener("click", () => {
    const next = !fireworks.enabled;
    fireworks.setEnabled(next);
    btnFireworks.classList.toggle("active", next);
    btnFireworks.setAttribute("aria-pressed", String(next));
    if (next) {
      fireworks.launchRandomFlank();
    }
  });

  btnSettings.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleSettings();
  });

  btnCloseSettings.addEventListener("click", () => {
    toggleSettings(false);
  });

  document.addEventListener("click", (e) => {
    if (!settingsPanel.classList.contains("hidden") && !settingsPanel.contains(e.target) && !btnSettings.contains(e.target)) {
      toggleSettings(false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      toggleSettings(false);
    } else if (e.key === " " && document.activeElement.tagName !== "INPUT") {
      e.preventDefault();
      setPaused(!isPaused);
    } else if (e.key === "ArrowRight" && document.activeElement.tagName !== "INPUT") {
      if (swarm.mode === "sphere") setMode("portrait");
      showPhotoAtIndex(currentPhotoIdx + 1, true);
    } else if (e.key === "ArrowLeft" && document.activeElement.tagName !== "INPUT") {
      if (swarm.mode === "sphere") setMode("portrait");
      showPhotoAtIndex(currentPhotoIdx - 1, true);
    }
  });

  inputName.addEventListener("input", () => {
    nameText.textContent = inputName.value.trim();
  });

  inputPhoto.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const readFileAsUrl = (file) =>
      new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.readAsDataURL(file);
      });

    const newUrls = (await Promise.all(files.map(readFileAsUrl))).filter(Boolean);
    if (newUrls.length === 0) return;

    const insertAt = gallery.length;
    gallery = gallery.concat(newUrls);
    setMode("portrait");
    await showPhotoAtIndex(insertAt, true);
  });

  btnResetPhoto.addEventListener("click", () => {
    gallery = DEFAULT_GALLERY.slice();
    inputPhoto.value = "";
    preloadToken++;
    showPhotoAtIndex(0, true);
    preloadRemainingGallery(currentDensity, preloadToken);
  });

  rangeInterval.addEventListener("input", () => {
    photoIntervalSec = Number(rangeInterval.value) || 5;
    valInterval.textContent = `${photoIntervalSec}s`;
  });

  rangeDensity.addEventListener("input", () => {
    currentDensity = Number(rangeDensity.value);
    valDensity.textContent = DENSITY_LABELS[currentDensity] || "High";
    preloadToken++;
    showPhotoAtIndex(currentPhotoIdx, false);
    preloadRemainingGallery(currentDensity, preloadToken);
  });

  rangeGlow.addEventListener("input", () => {
    const pct = Number(rangeGlow.value);
    valGlow.textContent = `${pct}%`;
    swarm.glowMultiplier = pct / 100;
  });

  chkLoop.addEventListener("change", () => {
    swarm.loop = chkLoop.checked;
  });

  btnBurstNow.addEventListener("click", () => {
    fireworks.launchRandomFlank();
    fireworks.launchRandomFlank();
  });

  btnSnapshot.addEventListener("click", () => {
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const eCtx = exportCanvas.getContext("2d");
    eCtx.drawImage(canvas, 0, 0);

    const caption = nameText.textContent.trim();
    if (nameOverlay.classList.contains("visible") && caption) {
      eCtx.save();
      eCtx.scale(dpr, dpr);
      const fontSize = Math.max(18, Math.min(38, width * 0.027));
      eCtx.font = `300 ${fontSize}px Outfit, sans-serif`;
      eCtx.textAlign = "center";
      eCtx.textBaseline = "middle";
      eCtx.fillStyle = "rgba(255, 238, 220, 0.9)";
      eCtx.shadowColor = "rgba(255, 200, 150, 0.65)";
      eCtx.shadowBlur = 22;

      const chars = caption.toUpperCase().split("");
      const tracking = fontSize * 0.42;
      const totalWidth = chars.reduce((acc, ch) => acc + eCtx.measureText(ch).width, 0) + tracking * Math.max(0, chars.length - 1);
      let cursorX = width * 0.5 - totalWidth * 0.5;
      const yPos = height * 0.84;

      for (let i = 0; i < chars.length; i++) {
        const cw = eCtx.measureText(chars[i]).width;
        eCtx.fillText(chars[i], cursorX + cw * 0.5, yPos);
        cursorX += cw + tracking;
      }
      eCtx.restore();
    }

    const link = document.createElement("a");
    link.download = `${(caption || "drone-show").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${currentPhotoIdx + 1}.png`;
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
  });

  // Boot sequence
  window.addEventListener("resize", resize);
  resize();
  updateCounterUI();

  showPhotoAtIndex(0, false).then(() => {
    swarm.replay();
    requestAnimationFrame(renderFrame);
    preloadToken++;
    preloadRemainingGallery(currentDensity, preloadToken);
  });

  setTimeout(() => {
    hintToast.classList.add("visible");
  }, 700);
  setTimeout(() => {
    hintToast.classList.remove("visible");
  }, 4600);
})(window);
