/* ==========================================================================
   LankaDrive AI — Smart Dashcam & Co-Pilot (v2)
   Pure Vanilla JS PWA — Zero Build Step — GitHub Pages Ready
   Modules:
     1. Screen Wake Lock Manager & Web Audio Chime Synthesizer
     2. IndexedDB Loop & Impact-Locked Clip Store
     3. Watermarked Canvas Compositor & 3-Minute Loop Dashcam (MediaRecorder)
     4. Auto-Impact / Hard-Braking Lock Detector (DeviceMotionEvent + iOS Permission)
     5. 3-Tier Strict Priority Bilingual Voice Engine (P1 Critical / P2 Warning / P3 Info)
     6. Lightweight 4 FPS Canvas Vision Safety Engine + Driver Monitor
     7. HUD Overlay Canvas Renderer
     8. Live Side Mini-Map (Leaflet.js + CARTO Dark Matter + Heading-Up Navigation)
     9. Sri Lanka Road Hazards (Railway, School Zone, Sharp Curve Geometry & Speed Limit)
    10. Wikipedia REST Audio Facts, Custom "My Pins" & Trip Logger + GPX Exporter
    11. Real-Time GPS & OpenStreetMap Overpass Tour Guide
    12. Upgraded Curved-Route Demo Drive Simulator & Camera Controller
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     Constants & Configuration
     ------------------------------------------------------------------------ */
  const LOOP_DURATION_MS = 180000;          // 3 minutes per loop chunk
  const MAX_LOOP_CLIPS = 3;                 // Auto-keep latest 3 unlocked loop clips
  const MAX_LOCKED_CLIPS = 6;               // Protect up to 6 impact-locked clips
  const VISION_INTERVAL_MS = 250;           // Strictly 4 FPS to avoid overheating
  const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
  const OVERPASS_RADIUS_M = 400;            // 400m search radius for POIs, rails, schools & ways
  const OVERPASS_MIN_MOVE_M = 220;          // Re-query after 220m movement
  const OVERPASS_MIN_INTERVAL_MS = 30000;   // Minimum 30s between Overpass fetches
  const POI_ALERT_DISTANCE_M = 150;         // Trigger POI alert within 150m
  const HAZARD_ALERT_DISTANCE_M = 200;      // Trigger Railway / School / Curve / Pin alert within 200m
  const SHARP_CURVE_ANGLE_DEG = 45;         // Minimum bend angle for Sharp Curve warning
  const SPEED_ALERT_COOLDOWN_MS = 15000;    // 15-second cooldown for speed limit alert
  const POI_COOLDOWN_MS = 600000;           // 10-minute cooldown per place
  const HAZARD_COOLDOWN_MS = 180000;        // 3-minute cooldown per railway/school/curve
  const PIN_COOLDOWN_MS = 300000;           // 5-minute cooldown per saved pin
  const LANE_DRIFT_MIN_SPEED_KMH = 30;      // Active when speed > 30 km/h

  const CALIB_STORAGE_KEY = 'lankadrive_lane_calib_v1';
  const SETTINGS_STORAGE_KEY = 'lankadrive_settings_v2';
  const PINS_STORAGE_KEY = 'lankadrive_my_pins_v1';

  const DEFAULT_CALIB = {
    horizonPct: 56,
    widthPct: 68,
    offsetPct: 0,
    sensitivity: 2, // 1 = Low, 2 = Med, 3 = High
  };

  const DEFAULT_SETTINGS = {
    speedLimitKmh: 60,
    speedAlertEnabled: true,
    wikiFactsEnabled: true,
    impactLockEnabled: true,
    fuelEconomyKmL: 12,
    fuelPriceLkr: 340,
    mapHeadingUp: true,
  };

  /* ------------------------------------------------------------------------
     Application State
     ------------------------------------------------------------------------ */
  const state = {
    cameraStream: null,
    cameraActive: false,
    facingMode: 'environment', // 'environment' (Road) | 'user' (Driver Monitor)
    isRecording: false,
    safetyEnabled: true,
    tourGuideEnabled: true,
    muted: false,
    darkHudMode: false,
    mirrorHudMode: false,
    demoMode: false,
    langMode: 'both', // 'both' | 'si' | 'en'

    // Telemetry
    lat: null,
    lon: null,
    speedKmh: 0,
    headingDeg: 0,
    gpsAccuracy: null,
    gpsStatus: 'searching', // 'searching' | 'live' | 'demo' | 'error'
    isOverspeed: false,

    // Persisted Config
    calib: loadJsonStorage(CALIB_STORAGE_KEY, DEFAULT_CALIB),
    settings: loadJsonStorage(SETTINGS_STORAGE_KEY, DEFAULT_SETTINGS),

    // Active Visual Alert States (for HUD Canvas rendering)
    activeHazardUntil: 0,
    activeLaneDriftSide: null, // 'left' | 'right' | null
    activeLaneDriftUntil: 0,
    activeDrowsyUntil: 0,
    activeCurveSide: null, // 'left' | 'right' | null
    activeCurveUntil: 0,
    visionDebug: {
      centerMotion: 0,
      leftEdgeDelta: 0,
      rightEdgeDelta: 0,
      driverScore: 0,
    },
  };

  /* ------------------------------------------------------------------------
     DOM References
     ------------------------------------------------------------------------ */
  const dom = {
    app: document.getElementById('app'),
    cameraVideo: document.getElementById('cameraVideo'),
    demoCanvas: document.getElementById('demoCanvas'),
    hudCanvas: document.getElementById('hudCanvas'),
    driverAlertBorder: document.getElementById('driverAlertBorder'),
    driverStatusBadge: document.getElementById('driverStatusBadge'),
    driverStatusLabel: document.getElementById('driverStatusLabel'),
    driverStatusMeta: document.getElementById('driverStatusMeta'),
    darkHudVeil: document.getElementById('darkHudVeil'),
    cameraPlaceholder: document.getElementById('cameraPlaceholder'),
    initStatusMsg: document.getElementById('initStatusMsg'),

    // Top bar
    speedCluster: document.getElementById('speedCluster'),
    speedValue: document.getElementById('speedValue'),
    headingBadge: document.getElementById('headingBadge'),
    speedLimitBadge: document.getElementById('speedLimitBadge'),
    speedLimitVal: document.getElementById('speedLimitVal'),
    btnClipsDrawer: document.getElementById('btnClipsDrawer'),
    recTimer: document.getElementById('recTimer'),
    clipCountBadge: document.getElementById('clipCountBadge'),
    gpsPill: document.getElementById('gpsPill'),
    gpsStatusText: document.getElementById('gpsStatusText'),
    btnTripPanel: document.getElementById('btnTripPanel'),
    tripMiniDist: document.getElementById('tripMiniDist'),
    wakeLockBadge: document.getElementById('wakeLockBadge'),
    btnCameraMode: document.getElementById('btnCameraMode'),
    cameraModeIcon: document.getElementById('cameraModeIcon'),
    cameraModeLabel: document.getElementById('cameraModeLabel'),
    btnCalibrate: document.getElementById('btnCalibrate'),
    btnMirrorHud: document.getElementById('btnMirrorHud'),
    btnLanguage: document.getElementById('btnLanguage'),
    langLabel: document.getElementById('langLabel'),
    btnDarkHud: document.getElementById('btnDarkHud'),
    darkHudIcon: document.getElementById('darkHudIcon'),
    btnSettings: document.getElementById('btnSettings'),

    // Mini-Map
    miniMapDock: document.getElementById('miniMapDock'),
    mapModeTag: document.getElementById('mapModeTag'),
    btnMapOrientation: document.getElementById('btnMapOrientation'),
    btnMapExpand: document.getElementById('btnMapExpand'),
    btnMapToggle: document.getElementById('btnMapToggle'),
    miniMapViewport: document.getElementById('miniMapViewport'),
    miniMap: document.getElementById('miniMap'),
    mapOfflineNotice: document.getElementById('mapOfflineNotice'),
    btnMapRestore: document.getElementById('btnMapRestore'),

    // Banners & POI Cards
    safetyBanner: document.getElementById('safetyBanner'),
    safetyIcon: document.getElementById('safetyIcon'),
    safetyTitle: document.getElementById('safetyTitle'),
    safetySubtitle: document.getElementById('safetySubtitle'),

    poiLeftCard: document.getElementById('poiLeftCard'),
    poiLeftIcon: document.getElementById('poiLeftIcon'),
    poiLeftName: document.getElementById('poiLeftName'),
    poiLeftMeta: document.getElementById('poiLeftMeta'),
    poiLeftSi: document.getElementById('poiLeftSi'),
    poiLeftWiki: document.getElementById('poiLeftWiki'),
    poiLeftProgress: document.getElementById('poiLeftProgress'),

    poiRightCard: document.getElementById('poiRightCard'),
    poiRightIcon: document.getElementById('poiRightIcon'),
    poiRightName: document.getElementById('poiRightName'),
    poiRightMeta: document.getElementById('poiRightMeta'),
    poiRightSi: document.getElementById('poiRightSi'),
    poiRightWiki: document.getElementById('poiRightWiki'),
    poiRightProgress: document.getElementById('poiRightProgress'),

    poiAheadCard: document.getElementById('poiAheadCard'),
    poiAheadIcon: document.getElementById('poiAheadIcon'),
    poiAheadName: document.getElementById('poiAheadName'),
    poiAheadMeta: document.getElementById('poiAheadMeta'),
    poiAheadWiki: document.getElementById('poiAheadWiki'),
    poiAheadProgress: document.getElementById('poiAheadProgress'),

    // Pin Spot HUD
    btnPinSpot: document.getElementById('btnPinSpot'),
    pinPopover: document.getElementById('pinPopover'),
    btnClosePinPop: document.getElementById('btnClosePinPop'),
    pinNoteInput: document.getElementById('pinNoteInput'),

    voiceToast: document.getElementById('voiceToast'),
    voicePriorityDot: document.getElementById('voicePriorityDot'),
    voiceToastText: document.getElementById('voiceToastText'),

    // Demo Toolbar
    demoToolbar: document.getElementById('demoToolbar'),
    demoCoords: document.getElementById('demoCoords'),
    btnDemoHazard: document.getElementById('btnDemoHazard'),
    btnDemoRail: document.getElementById('btnDemoRail'),
    btnDemoCurve: document.getElementById('btnDemoCurve'),
    btnDemoDrift: document.getElementById('btnDemoDrift'),
    btnDemoSpeed: document.getElementById('btnDemoSpeed'),
    btnDemoPoi: document.getElementById('btnDemoPoi'),
    demoSpeedSlider: document.getElementById('demoSpeedSlider'),
    demoSpeedReadout: document.getElementById('demoSpeedReadout'),

    // Calibration Panel
    calibrationPanel: document.getElementById('calibrationPanel'),
    btnCloseCalib: document.getElementById('btnCloseCalib'),
    calibHorizon: document.getElementById('calibHorizon'),
    calibHorizonVal: document.getElementById('calibHorizonVal'),
    calibWidth: document.getElementById('calibWidth'),
    calibWidthVal: document.getElementById('calibWidthVal'),
    calibOffset: document.getElementById('calibOffset'),
    calibOffsetVal: document.getElementById('calibOffsetVal'),
    calibSensitivity: document.getElementById('calibSensitivity'),
    calibSensitivityVal: document.getElementById('calibSensitivityVal'),
    btnResetCalib: document.getElementById('btnResetCalib'),

    // Clips Modal
    clipsModal: document.getElementById('clipsModal'),
    btnCloseClips: document.getElementById('btnCloseClips'),
    clipsList: document.getElementById('clipsList'),

    // Trip Modal
    tripModal: document.getElementById('tripModal'),
    btnCloseTrip: document.getElementById('btnCloseTrip'),
    tripDistanceVal: document.getElementById('tripDistanceVal'),
    tripElapsedVal: document.getElementById('tripElapsedVal'),
    tripAvgSpeedVal: document.getElementById('tripAvgSpeedVal'),
    tripFuelVal: document.getElementById('tripFuelVal'),
    tripCostVal: document.getElementById('tripCostVal'),
    tripPointsVal: document.getElementById('tripPointsVal'),
    tripFuelMeta: document.getElementById('tripFuelMeta'),
    btnDownloadGpx: document.getElementById('btnDownloadGpx'),
    btnResetTrip: document.getElementById('btnResetTrip'),

    // Settings Modal
    settingsModal: document.getElementById('settingsModal'),
    btnCloseSettings: document.getElementById('btnCloseSettings'),
    settingSpeedAlertEnabled: document.getElementById('settingSpeedAlertEnabled'),
    speedPresetChips: document.getElementById('speedPresetChips'),
    settingSpeedLimit: document.getElementById('settingSpeedLimit'),
    settingWikiEnabled: document.getElementById('settingWikiEnabled'),
    settingImpactEnabled: document.getElementById('settingImpactEnabled'),
    motionStatusText: document.getElementById('motionStatusText'),
    btnEnableMotion: document.getElementById('btnEnableMotion'),
    btnTestImpact: document.getElementById('btnTestImpact'),
    settingFuelEconomy: document.getElementById('settingFuelEconomy'),
    settingFuelPrice: document.getElementById('settingFuelPrice'),
    savedPinsCount: document.getElementById('savedPinsCount'),
    myPinsList: document.getElementById('myPinsList'),
    btnOpenTripFromSettings: document.getElementById('btnOpenTripFromSettings'),

    // Placeholder & Bottom Dock
    btnInitCamera: document.getElementById('btnInitCamera'),
    btnQuickDemo: document.getElementById('btnQuickDemo'),
    btnRec: document.getElementById('btnRec'),
    btnSaveClip: document.getElementById('btnSaveClip'),
    btnSafety: document.getElementById('btnSafety'),
    btnTourGuide: document.getElementById('btnTourGuide'),
    btnMute: document.getElementById('btnMute'),
    muteIcon: document.getElementById('muteIcon'),
    muteLabel: document.getElementById('muteLabel'),
    btnDemoMode: document.getElementById('btnDemoMode'),
  };

  /* ------------------------------------------------------------------------
     Utility Helpers
     ------------------------------------------------------------------------ */
  function loadJsonStorage(key, defaults) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        return { ...defaults, ...JSON.parse(raw) };
      }
    } catch (_) { /* ignore */ }
    return { ...defaults };
  }

  function saveCalibration() {
    try {
      localStorage.setItem(CALIB_STORAGE_KEY, JSON.stringify(state.calib));
    } catch (_) { /* ignore */ }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(state.settings));
    } catch (_) { /* ignore */ }
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function escapeXml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function formatElapsedHMS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function formatWatermarkDate(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
      `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    );
  }

  function formatTimestampFilename(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_` +
      `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
    );
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function headingToCardinal(deg) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    return dirs[idx];
  }

  function normalizeDeg(deg) {
    return ((deg % 360) + 360) % 360;
  }

  /**
   * Signed relative bearing in [-180, +180):
   *   Positive (+15° to +135°) = RIGHT
   *   Negative (-135° to -15°) = LEFT
   */
  function angleDiff(targetBearing, carHeading) {
    const t = normalizeDeg(targetBearing);
    const h = normalizeDeg(carHeading);
    return ((t - h + 540) % 360) - 180;
  }

  /**
   * Haversine distance between two WGS84 coordinates in meters.
   */
  function distanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad;
    const dLon = (lon2 - lon1) * toRad;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /**
   * Forward azimuth bearing from point 1 to point 2 in degrees [0, 360).
   */
  function computeBearing(lat1, lon1, lat2, lon2) {
    const toRad = Math.PI / 180;
    const toDeg = 180 / Math.PI;
    const phi1 = lat1 * toRad;
    const phi2 = lat2 * toRad;
    const dLon = (lon2 - lon1) * toRad;
    const y = Math.sin(dLon) * Math.cos(phi2);
    const x =
      Math.cos(phi1) * Math.sin(phi2) -
      Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
    return (Math.atan2(y, x) * toDeg + 360) % 360;
  }

  /**
   * Relative bearing in [-180, +180):
   *   LEFT  : -135° to -15°
   *   AHEAD : -15° to +15°
   *   RIGHT : +15° to +135°
   */
  function classifyRelativeDirection(targetBearing, carHeading) {
    const diff = angleDiff(targetBearing, carHeading);
    if (diff >= 15 && diff <= 135) return { side: 'right', diff };
    if (diff <= -15 && diff >= -135) return { side: 'left', diff };
    if (diff > -15 && diff < 15) return { side: 'ahead', diff };
    return { side: 'behind', diff };
  }

  /* ------------------------------------------------------------------------
     UI Toast, Banner & Modal Helpers
     ------------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(text, priority = 3, durationMs = 4200) {
    dom.voiceToastText.textContent = text;
    dom.voicePriorityDot.classList.remove('priority-1', 'priority-2', 'priority-3');
    dom.voicePriorityDot.classList.add(`priority-${clamp(priority, 1, 3)}`);
    dom.voiceToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.voiceToast.classList.add('hidden');
    }, durationMs);
  }

  let safetyBannerTimer = null;
  function showSafetyBanner({ icon, title, subtitle, level = 'danger', durationMs = 3800 }) {
    dom.safetyIcon.textContent = icon;
    dom.safetyTitle.textContent = title;
    dom.safetySubtitle.textContent = subtitle;
    dom.safetyBanner.classList.toggle('level-warn', level === 'warn');
    dom.safetyBanner.classList.remove('hidden');
    clearTimeout(safetyBannerTimer);
    safetyBannerTimer = setTimeout(() => {
      dom.safetyBanner.classList.add('hidden');
    }, durationMs);
  }

  function closeAllModals(exceptEl = null) {
    const modals = [dom.calibrationPanel, dom.clipsModal, dom.tripModal, dom.settingsModal, dom.pinPopover];
    modals.forEach((m) => {
      if (m && m !== exceptEl) m.classList.add('hidden');
    });
    if (exceptEl !== dom.calibrationPanel) dom.btnCalibrate.classList.remove('active');
    if (exceptEl !== dom.settingsModal) dom.btnSettings.classList.remove('active');
  }

  /* ------------------------------------------------------------------------
     Module 1: Screen Wake Lock Manager & Web Audio Chime Synthesizer
     ------------------------------------------------------------------------ */
  const WakeLockManager = (() => {
    let sentinel = null;

    async function request() {
      if (!('wakeLock' in navigator)) return;
      try {
        if (sentinel) return;
        sentinel = await navigator.wakeLock.request('screen');
        dom.wakeLockBadge.classList.remove('hidden');
        sentinel.addEventListener('release', () => {
          sentinel = null;
          dom.wakeLockBadge.classList.add('hidden');
        });
      } catch (_) { /* ignore */ }
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (state.cameraActive || state.demoMode || state.isRecording)) {
        request();
      }
    });

    return { request };
  })();

  const AudioAlert = (() => {
    let ctx = null;

    function getContext() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctx) {
        try {
          ctx = new AudioCtx();
        } catch (_) {
          return null;
        }
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }

    function playTone(freq, startOffsetSec, durationSec, type = 'sine', gainVal = 0.16) {
      if (state.muted) return;
      const audio = getContext();
      if (!audio) return;
      try {
        const now = audio.currentTime + startOffsetSec;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(now);
        osc.stop(now + durationSec + 0.02);
      } catch (_) { /* ignore */ }
    }

    function playSpeedChime() {
      playTone(880, 0, 0.14, 'triangle', 0.18);
      playTone(660, 0.16, 0.18, 'triangle', 0.18);
    }

    function playCriticalChime() {
      playTone(960, 0, 0.12, 'sawtooth', 0.12);
      playTone(960, 0.16, 0.12, 'sawtooth', 0.12);
    }

    function playImpactChime() {
      playTone(520, 0, 0.12, 'square', 0.14);
      playTone(780, 0.14, 0.12, 'square', 0.14);
      playTone(1040, 0.28, 0.22, 'square', 0.16);
    }

    return { playSpeedChime, playCriticalChime, playImpactChime };
  })();

  /* ------------------------------------------------------------------------
     Module 2: IndexedDB 3-Clip Loop + Impact-Locked Clip Store
     ------------------------------------------------------------------------ */
  const ClipStore = (() => {
    const DB_NAME = 'LankaDriveDB';
    const STORE_NAME = 'clips';
    let dbPromise = null;
    let memoryFallback = [];

    function openDB() {
      if (!('indexedDB' in window)) return Promise.resolve(null);
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
            store.createIndex('createdAt', 'createdAt', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      });
      return dbPromise;
    }

    async function saveClip(clipRecord) {
      const record = { locked: false, lockReason: '', ...clipRecord };
      const db = await openDB();
      if (!db) {
        memoryFallback.unshift({ ...record, id: Date.now() });
        const unlocked = memoryFallback.filter((c) => !c.locked).slice(0, MAX_LOOP_CLIPS);
        const locked = memoryFallback.filter((c) => c.locked).slice(0, MAX_LOCKED_CLIPS);
        memoryFallback = [...locked, ...unlocked].sort((a, b) => b.createdAt - a.createdAt);
        await refreshClipsUI();
        return;
      }

      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).add(record);
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });

      // Prune unlocked loop clips to MAX_LOOP_CLIPS (3), while protecting locked clips
      const all = await getClips();
      const unlocked = all.filter((c) => !c.locked);
      const locked = all.filter((c) => c.locked);
      const toDelete = [
        ...unlocked.slice(MAX_LOOP_CLIPS),
        ...locked.slice(MAX_LOCKED_CLIPS),
      ];

      if (toDelete.length > 0) {
        await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          toDelete.forEach((item) => store.delete(item.id));
          tx.oncomplete = resolve;
          tx.onerror = resolve;
        });
      }

      await refreshClipsUI();
    }

    async function markClipLocked(clipId, reason = 'Impact Lock') {
      const db = await openDB();
      if (!db) {
        const item = memoryFallback.find((c) => c.id === clipId);
        if (item) {
          item.locked = true;
          item.lockReason = reason;
        }
        await refreshClipsUI();
        return;
      }
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(clipId);
        getReq.onsuccess = () => {
          const rec = getReq.result;
          if (rec) {
            rec.locked = true;
            rec.lockReason = reason;
            store.put(rec);
          }
        };
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
      await refreshClipsUI();
    }

    async function deleteClip(clipId) {
      const db = await openDB();
      if (!db) {
        memoryFallback = memoryFallback.filter((c) => c.id !== clipId);
        await refreshClipsUI();
        return;
      }
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(clipId);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
      await refreshClipsUI();
    }

    async function getClips() {
      const db = await openDB();
      if (!db) return [...memoryFallback];
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const rows = req.result || [];
          rows.sort((a, b) => b.createdAt - a.createdAt);
          resolve(rows);
        };
        req.onerror = () => resolve([]);
      });
    }

    function triggerDownload(blob, mimeType, createdAt = Date.now(), locked = false) {
      const ext = mimeType && mimeType.includes('mp4') ? 'mp4' : 'webm';
      const prefix = locked ? 'LankaDrive_LOCKED_' : 'LankaDrive_';
      const filename = `${prefix}${formatTimestampFilename(new Date(createdAt))}.${ext}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      showToast(`Saved ${filename} (${formatBytes(blob.size)})`, 3, 4000);
    }

    async function refreshClipsUI() {
      const clips = await getClips();
      const loopCount = clips.filter((c) => !c.locked).length;
      const lockedCount = clips.filter((c) => c.locked).length;
      dom.clipCountBadge.textContent = lockedCount > 0
        ? `${loopCount}/${MAX_LOOP_CLIPS} 🔒${lockedCount}`
        : `${loopCount}/${MAX_LOOP_CLIPS}`;

      if (!clips.length) {
        dom.clipsList.innerHTML =
          '<div class="empty-clips">No clips recorded yet. Press REC to start 3-minute watermarked loop recording.</div>';
        return;
      }

      dom.clipsList.innerHTML = '';
      clips.forEach((clip, index) => {
        const row = document.createElement('div');
        row.className = 'clip-item';
        const dt = new Date(clip.createdAt);
        const timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const lockHtml = clip.locked
          ? `<span class="clip-badge-lock">🔒 ${clip.lockReason || 'LOCKED'}</span>`
          : '';
        row.innerHTML = `
          <div class="clip-meta">
            <div class="clip-title">Clip #${clips.length - index} • ${timeStr}${lockHtml}</div>
            <div class="clip-sub">${formatDuration(clip.durationSec || 0)} • ${formatBytes(clip.blob?.size || 0)}</div>
          </div>
          <div style="display:flex;gap:5px;flex-shrink:0;">
            <button class="clip-dl-btn">Save</button>
            ${clip.locked ? '<button class="pin-row-del" title="Delete locked clip">🗑</button>' : ''}
          </div>
        `;
        row.querySelector('.clip-dl-btn').addEventListener('click', () => {
          triggerDownload(clip.blob, clip.mimeType, clip.createdAt, clip.locked);
        });
        const delBtn = row.querySelector('.pin-row-del');
        if (delBtn) {
          delBtn.addEventListener('click', () => deleteClip(clip.id));
        }
        dom.clipsList.appendChild(row);
      });
    }

    return { saveClip, markClipLocked, deleteClip, getClips, triggerDownload, refreshClipsUI };
  })();

  /* ------------------------------------------------------------------------
     Module 3: Watermarked Canvas Compositor & Loop Dashcam (MediaRecorder)
     ------------------------------------------------------------------------ */
  const DashcamRecorder = (() => {
    const recCanvas = document.createElement('canvas');
    recCanvas.width = 1280;
    recCanvas.height = 720;
    const recCtx = recCanvas.getContext('2d');

    let compositorTimer = null;
    let compositorStream = null;
    let mediaRecorder = null;
    let currentChunks = [];
    let segmentStartTime = 0;
    let loopRotateTimer = null;
    let uiTimerInterval = null;
    let activeMimeType = 'video/webm';
    let pendingSaveDownload = false;
    let pendingLockCurrent = false;
    let pendingLockReason = '';
    let restartAfterStop = false;

    function pickMimeType() {
      if (typeof MediaRecorder === 'undefined') return '';
      const candidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
        'video/mp4',
      ];
      for (const mime of candidates) {
        if (MediaRecorder.isTypeSupported(mime)) return mime;
      }
      return '';
    }

    function hasActiveVideoSource() {
      if (state.cameraStream && state.cameraActive) return true;
      if (state.demoMode) return true;
      return false;
    }

    /**
     * Composites live camera or Demo video + crisp telemetry watermark bar at 30 FPS.
     */
    function drawCompositorFrame() {
      const w = recCanvas.width;
      const h = recCanvas.height;

      recCtx.fillStyle = '#050811';
      recCtx.fillRect(0, 0, w, h);

      if (state.cameraActive && dom.cameraVideo.readyState >= 2) {
        recCtx.save();
        if (state.facingMode === 'user') {
          recCtx.translate(w, 0);
          recCtx.scale(-1, 1);
        }
        recCtx.drawImage(dom.cameraVideo, 0, 0, w, h);
        recCtx.restore();
      } else if (state.demoMode) {
        recCtx.drawImage(dom.demoCanvas, 0, 0, w, h);
      }

      // Burn-in Telemetry Bar at bottom corner
      const timestamp = formatWatermarkDate(new Date());
      const speedStr = `${Math.round(state.speedKmh)} km/h`;
      const gpsStr =
        state.lat != null && state.lon != null
          ? `${state.lat.toFixed(5)}, ${state.lon.toFixed(5)}`
          : 'GPS WAIT';
      const telemetryText = `LankaDrive AI | ${timestamp} | ${speedStr} | ${gpsStr}`;

      const barH = 38;
      const barY = h - barH - 14;
      const barX = 14;

      recCtx.save();
      recCtx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const textW = recCtx.measureText(telemetryText).width;
      const padX = 16;
      const pillW = Math.min(w - 28, textW + padX * 2 + 22);

      // Semi-transparent backdrop bar
      recCtx.fillStyle = 'rgba(5, 8, 17, 0.78)';
      recCtx.strokeStyle = pendingLockCurrent ? 'rgba(255, 179, 0, 0.9)' : 'rgba(0, 229, 255, 0.55)';
      recCtx.lineWidth = 1.5;
      recCtx.beginPath();
      if (typeof recCtx.roundRect === 'function') {
        recCtx.roundRect(barX, barY, pillW, barH, 8);
      } else {
        recCtx.rect(barX, barY, pillW, barH);
      }
      recCtx.fill();
      recCtx.stroke();

      // Blinking REC dot inside watermark
      const blinkOn = Math.floor(Date.now() / 500) % 2 === 0;
      recCtx.fillStyle = blinkOn ? '#ff1744' : 'rgba(255, 23, 68, 0.35)';
      recCtx.beginPath();
      recCtx.arc(barX + 14, barY + barH / 2, 5, 0, Math.PI * 2);
      recCtx.fill();

      // Telemetry text
      recCtx.fillStyle = '#f4f8ff';
      recCtx.textBaseline = 'middle';
      recCtx.textAlign = 'left';
      recCtx.fillText(telemetryText, barX + 26, barY + barH / 2 + 0.5);

      // Impact Lock stamp if protected
      if (pendingLockCurrent) {
        const lockLabel = 'LOCKED';
        const lockW = 92;
        recCtx.fillStyle = 'rgba(255, 179, 0, 0.92)';
        recCtx.beginPath();
        if (typeof recCtx.roundRect === 'function') {
          recCtx.roundRect(w - lockW - 14, barY, lockW, barH, 8);
        } else {
          recCtx.rect(w - lockW - 14, barY, lockW, barH);
        }
        recCtx.fill();
        recCtx.fillStyle = '#070b14';
        recCtx.textAlign = 'center';
        recCtx.fillText(lockLabel, w - lockW / 2 - 14, barY + barH / 2 + 0.5);
      }
      recCtx.restore();
    }

    function ensureCompositorStream() {
      if (!hasActiveVideoSource()) return null;
      if (typeof recCanvas.captureStream !== 'function') {
        return state.cameraStream || null;
      }

      // Match source resolution cleanly (max 1280x720 for smooth 30 FPS mobile encoding)
      if (state.cameraActive && dom.cameraVideo.videoWidth > 0) {
        recCanvas.width = Math.min(1280, dom.cameraVideo.videoWidth);
        recCanvas.height = Math.min(720, dom.cameraVideo.videoHeight);
      } else {
        recCanvas.width = 1280;
        recCanvas.height = 720;
      }

      drawCompositorFrame();
      if (!compositorTimer) {
        compositorTimer = setInterval(drawCompositorFrame, 33); // ~30 FPS
      }
      if (!compositorStream) {
        compositorStream = recCanvas.captureStream(30);
      }
      return compositorStream;
    }

    function stopCompositor() {
      if (compositorTimer) {
        clearInterval(compositorTimer);
        compositorTimer = null;
      }
      if (compositorStream) {
        compositorStream.getTracks().forEach((t) => t.stop());
        compositorStream = null;
      }
    }

    function startSegment() {
      const stream = ensureCompositorStream();
      if (!stream) {
        showToast('Enable Camera or Demo Drive before starting REC', 1, 3500);
        stop();
        return;
      }

      if (typeof MediaRecorder === 'undefined') {
        showToast('MediaRecorder is not supported on this browser', 1, 4000);
        stop();
        return;
      }

      currentChunks = [];
      pendingLockCurrent = false;
      pendingLockReason = '';
      activeMimeType = pickMimeType();
      const options = activeMimeType
        ? { mimeType: activeMimeType, videoBitsPerSecond: 2400000 }
        : { videoBitsPerSecond: 2400000 };

      try {
        mediaRecorder = new MediaRecorder(stream, options);
      } catch (_) {
        mediaRecorder = new MediaRecorder(stream);
        activeMimeType = mediaRecorder.mimeType || 'video/webm';
      }

      segmentStartTime = Date.now();

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          currentChunks.push(ev.data);
        }
      };

      const recorderRef = mediaRecorder;
      recorderRef.onstop = async () => {
        clearTimeout(loopRotateTimer);
        const durationSec = Math.max(1, (Date.now() - segmentStartTime) / 1000);
        const shouldDownload = pendingSaveDownload;
        const shouldLock = pendingLockCurrent;
        const lockReason = pendingLockReason;
        const shouldRestart = restartAfterStop && state.isRecording;
        const chunksSnapshot = currentChunks;

        pendingSaveDownload = false;
        pendingLockCurrent = false;
        pendingLockReason = '';
        restartAfterStop = false;
        currentChunks = [];
        if (mediaRecorder === recorderRef) {
          mediaRecorder = null;
        }

        if (chunksSnapshot.length > 0) {
          const mime = activeMimeType || recorderRef.mimeType || 'video/webm';
          const blob = new Blob(chunksSnapshot, { type: mime });
          const createdAt = Date.now();
          await ClipStore.saveClip({
            blob,
            mimeType: mime,
            durationSec,
            createdAt,
            locked: shouldLock,
            lockReason,
          });
          if (shouldDownload) {
            ClipStore.triggerDownload(blob, mime, createdAt, shouldLock);
          }
        }

        if (shouldRestart && state.isRecording) {
          startSegment();
        } else if (!state.isRecording) {
          stopCompositor();
        }
      };

      mediaRecorder.start(2000);

      // Rotate every 3 minutes
      clearTimeout(loopRotateTimer);
      loopRotateTimer = setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          restartAfterStop = true;
          mediaRecorder.stop();
        }
      }, LOOP_DURATION_MS);
    }

    function start() {
      if (!hasActiveVideoSource()) {
        showToast('Start Camera or Demo Drive first to record', 1, 3500);
        return false;
      }
      state.isRecording = true;
      dom.btnRec.classList.add('recording');
      dom.btnRec.setAttribute('aria-pressed', 'true');
      dom.btnClipsDrawer.classList.add('recording');
      WakeLockManager.request();

      startSegment();

      clearInterval(uiTimerInterval);
      uiTimerInterval = setInterval(() => {
        if (!state.isRecording) return;
        const elapsed = (Date.now() - segmentStartTime) / 1000;
        dom.recTimer.textContent = formatDuration(elapsed);
      }, 500);

      showToast('Watermark Loop REC started (30 FPS telemetry burn-in)', 3, 3200);
      return true;
    }

    function stop() {
      state.isRecording = false;
      restartAfterStop = false;
      clearTimeout(loopRotateTimer);
      clearInterval(uiTimerInterval);
      dom.btnRec.classList.remove('recording');
      dom.btnRec.setAttribute('aria-pressed', 'false');
      dom.btnClipsDrawer.classList.remove('recording');
      dom.recTimer.textContent = '00:00';

      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      } else {
        stopCompositor();
      }
    }

    async function lockAndSaveClip() {
      if (state.isRecording && mediaRecorder && mediaRecorder.state === 'recording') {
        pendingSaveDownload = true;
        pendingLockCurrent = true;
        pendingLockReason = 'Manual Lock';
        restartAfterStop = true;
        mediaRecorder.stop();
        return;
      }

      const clips = await ClipStore.getClips();
      if (clips.length > 0) {
        await ClipStore.markClipLocked(clips[0].id, 'Manual Lock');
        ClipStore.triggerDownload(clips[0].blob, clips[0].mimeType, clips[0].createdAt, true);
      } else {
        showToast('No clip in buffer yet — tap REC to start recording', 3, 3500);
      }
    }

    async function protectImpactSegment(reason = 'Impact / Hard Brake') {
      if (state.isRecording && mediaRecorder && mediaRecorder.state === 'recording') {
        pendingLockCurrent = true;
        pendingLockReason = reason;
        restartAfterStop = true;
        // Brief 1.2s post-impact capture before sealing locked segment
        setTimeout(() => {
          if (mediaRecorder && mediaRecorder.state === 'recording' && pendingLockCurrent) {
            mediaRecorder.stop();
          }
        }, 1200);
        return true;
      }

      const clips = await ClipStore.getClips();
      if (clips.length > 0) {
        await ClipStore.markClipLocked(clips[0].id, reason);
        return true;
      }
      return false;
    }

    return { start, stop, lockAndSaveClip, protectImpactSegment };
  })();

  /* ------------------------------------------------------------------------
     Module 4: Auto-Impact / Hard-Braking Lock Detector (DeviceMotionEvent)
     ------------------------------------------------------------------------ */
  const ImpactDetector = (() => {
    const IMPACT_THRESHOLD_MS2 = 17.5; // ~1.78G sudden jolt / hard brake
    const IMPACT_COOLDOWN_MS = 10000;
    let listenerActive = false;
    let lastImpactAt = 0;
    let gravX = 0;
    let gravY = 0;
    let gravZ = 9.81;

    function updateStatusUI(text) {
      if (dom.motionStatusText) {
        dom.motionStatusText.textContent = text;
      }
    }

    async function triggerImpactLock(gForce = 2.1, isTest = false) {
      const now = Date.now();
      if (!isTest && now - lastImpactAt < IMPACT_COOLDOWN_MS) return;
      lastImpactAt = now;

      AudioAlert.playImpactChime();
      const locked = await DashcamRecorder.protectImpactSegment(
        isTest ? 'Test Lock' : `Impact ${gForce.toFixed(1)}G`
      );

      showSafetyBanner({
        icon: '🔒',
        title: isTest ? 'IMPACT LOCK TEST TRIGGERED' : `IMPACT / HARD BRAKE (${gForce.toFixed(1)}G)`,
        subtitle: locked
          ? 'Video clip locked & protected from overwrite. • වීඩියෝව ආරක්ෂිතව සුරකින ලදී.'
          : 'Impact detected (start REC to auto-lock clips).',
        level: 'danger',
        durationMs: 4200,
      });

      VoiceEngine.speakCritical(
        'Sudden impact detected. Video clip locked.',
        'හදිසි කම්පනයක් හඳුනා ගන්නා ලදී. වීඩියෝව ආරක්ෂිතව සුරකින ලදී.'
      );
    }

    function handleMotion(e) {
      if (!state.settings.impactLockEnabled) return;

      let ax = e.acceleration?.x;
      let ay = e.acceleration?.y;
      let az = e.acceleration?.z;

      if (ax == null || ay == null || az == null) {
        const ag = e.accelerationIncludingGravity;
        if (!ag || ag.x == null) return;
        // High-pass filter gravity vector
        const alpha = 0.85;
        gravX = alpha * gravX + (1 - alpha) * ag.x;
        gravY = alpha * gravY + (1 - alpha) * ag.y;
        gravZ = alpha * gravZ + (1 - alpha) * ag.z;
        ax = ag.x - gravX;
        ay = ag.y - gravY;
        az = ag.z - gravZ;
      }

      const mag = Math.sqrt(ax * ax + ay * ay + az * az);
      if (mag > IMPACT_THRESHOLD_MS2) {
        const gForce = mag / 9.81;
        triggerImpactLock(gForce, false);
      }
    }

    function attachListener() {
      if (listenerActive) return;
      window.addEventListener('devicemotion', handleMotion, true);
      listenerActive = true;
      updateStatusUI('Accelerometer: Active (Auto-Lock Armed)');
    }

    async function requestPermission() {
      if (typeof DeviceMotionEvent === 'undefined') {
        updateStatusUI('Accelerometer: Unavailable on this device');
        showToast('Motion sensor is not available on this browser', 2, 3200);
        return false;
      }

      if (typeof DeviceMotionEvent.requestPermission === 'function') {
        try {
          const res = await DeviceMotionEvent.requestPermission();
          if (res === 'granted') {
            attachListener();
            showToast('iOS Motion Sensor enabled — Impact Lock armed!', 3, 3000);
            return true;
          }
          updateStatusUI('Accelerometer: Permission denied');
          showToast('Motion permission denied by iOS Safari', 2, 3200);
          return false;
        } catch (_) {
          updateStatusUI('Accelerometer: Tap button again on HTTPS');
          return false;
        }
      } else {
        attachListener();
        showToast('Accelerometer Impact Lock active!', 3, 2800);
        return true;
      }
    }

    function init() {
      if (typeof DeviceMotionEvent === 'undefined') {
        updateStatusUI('Accelerometer: Not supported on desktop');
        return;
      }
      if (typeof DeviceMotionEvent.requestPermission === 'function') {
        updateStatusUI('iOS Safari: Tap button below to allow motion sensor');
      } else {
        attachListener();
      }
    }

    return { init, requestPermission, triggerImpactLock };
  })();

  /* ------------------------------------------------------------------------
     Module 5: 3-Tier Strict Priority Bilingual Voice Engine
       Priority 1 (Critical): Crossing Hazard, Railway Crossing, Drowsiness
       Priority 2 (Warning) : Lane Departure, Sharp Curve, Speed Limit, School Zone
       Priority 3 (Info)    : Left/Right POIs, Saved Pins, Wikipedia Facts
     ------------------------------------------------------------------------ */
  const VoiceEngine = (() => {
    const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
    let voices = [];
    let activePriority = 0; // 0 = idle, 1 = Critical, 2 = Warning, 3 = Info
    let activeToken = 0;
    let p2Queue = [];
    let p3Queue = [];

    function loadVoices() {
      if (!synth) return;
      voices = synth.getVoices() || [];
    }

    if (synth) {
      loadVoices();
      synth.onvoiceschanged = loadVoices;
    }

    function findVoice(langPrefix) {
      if (!voices.length) loadVoices();
      const exact = voices.find((v) => v.lang && v.lang.toLowerCase() === langPrefix.toLowerCase());
      if (exact) return exact;
      const base = langPrefix.split('-')[0].toLowerCase();
      return voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(base)) || null;
    }

    function buildUtterances(enText, siText, extraEnText = '') {
      const list = [];
      if ((state.langMode === 'en' || state.langMode === 'both') && enText) {
        list.push({ text: enText, lang: 'en-US' });
      }
      if ((state.langMode === 'si' || state.langMode === 'both') && siText) {
        list.push({ text: siText, lang: 'si-LK' });
      }
      if (extraEnText) {
        list.push({ text: extraEnText, lang: 'en-US' });
      }
      return list;
    }

    function formatDisplayLine(enText, siText) {
      if (state.langMode === 'si' && siText) return siText;
      if (state.langMode === 'en' && enText) return enText;
      if (enText && siText) return `${enText}  •  ${siText}`;
      return enText || siText || '';
    }

    function speakBatch(batch, priority) {
      if (!synth || state.muted || !batch.length) {
        drainNext();
        return;
      }

      const myToken = ++activeToken;
      activePriority = priority;
      let idx = 0;

      function next() {
        if (myToken !== activeToken || state.muted) return;
        if (idx >= batch.length) {
          activePriority = 0;
          drainNext();
          return;
        }

        const entry = batch[idx++];
        const utter = new SpeechSynthesisUtterance(entry.text);
        utter.lang = entry.lang;
        utter.rate = priority === 1 ? 1.08 : priority === 2 ? 1.04 : 0.99;
        utter.pitch = priority === 1 ? 1.05 : 1.0;

        const matchedVoice = findVoice(entry.lang);
        if (matchedVoice) utter.voice = matchedVoice;

        utter.onend = next;
        utter.onerror = next;
        try {
          synth.speak(utter);
        } catch (_) {
          next();
        }
      }

      next();
    }

    function drainNext() {
      if (activePriority !== 0 || state.muted || !synth) return;
      if (p2Queue.length > 0) {
        speakBatch(p2Queue.shift(), 2);
        return;
      }
      if (p3Queue.length > 0) {
        speakBatch(p3Queue.shift(), 3);
      }
    }

    /**
     * Priority 1 (Critical): Immediately interrupts P2 & P3 and clears lower queues.
     */
    function speakCritical(enText, siText) {
      showToast(formatDisplayLine(enText, siText), 1, 4600);
      if (state.muted || !synth) return;

      p2Queue = [];
      p3Queue = [];
      activeToken++;
      try { synth.cancel(); } catch (_) { /* ignore */ }

      const items = buildUtterances(enText, siText);
      speakBatch(items, 1);
    }

    /**
     * Priority 2 (Warning): Interrupts P3 Info; never interrupts P1 Critical.
     */
    function speakWarning(enText, siText) {
      showToast(formatDisplayLine(enText, siText), 2, 4400);
      if (state.muted || !synth) return;

      const items = buildUtterances(enText, siText);
      if (!items.length) return;

      p3Queue = []; // Warnings supersede queued tour narration

      if (activePriority === 1) {
        // Never interrupt Critical — queue at most 1 warning right after it
        p2Queue = [items];
        return;
      }

      if (activePriority === 2) {
        if (p2Queue.length < 1) p2Queue.push(items);
        return;
      }

      // Preempt idle or P3
      if (activePriority === 3) {
        activeToken++;
        try { synth.cancel(); } catch (_) { /* ignore */ }
      }
      speakBatch(items, 2);
    }

    /**
     * Priority 3 (Info): Tour POIs, Saved Pins & Wikipedia Facts. Never interrupts P1 or P2.
     */
    function speakInfo(enText, siText, extraEnFact = '') {
      const baseLine = formatDisplayLine(enText, siText);
      const display = extraEnFact ? `${baseLine} — ${extraEnFact}` : baseLine;
      showToast(display, 3, extraEnFact ? 6500 : 5200);

      if (state.muted || !synth) return;
      if (activePriority === 1 || activePriority === 2) return; // Safety always takes precedence

      const items = buildUtterances(enText, siText, extraEnFact);
      if (!items.length) return;

      if (activePriority === 3) {
        if (p3Queue.length < 2) p3Queue.push(items);
        return;
      }

      speakBatch(items, 3);
    }

    function cancelAll() {
      p2Queue = [];
      p3Queue = [];
      activeToken++;
      activePriority = 0;
      if (synth) {
        try { synth.cancel(); } catch (_) { /* ignore */ }
      }
    }

    return {
      speakCritical,
      speakWarning,
      speakInfo,
      speakSafety: speakCritical,
      speakTourGuide: speakInfo,
      cancelAll,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 6: Lightweight AI / Vision Safety Engine (4 FPS Canvas Analysis)
     ------------------------------------------------------------------------ */
  const VisionEngine = (() => {
    const ANALYSIS_W = 160;
    const ANALYSIS_H = 90;
    const offscreen = document.createElement('canvas');
    offscreen.width = ANALYSIS_W;
    offscreen.height = ANALYSIS_H;
    const offCtx = offscreen.getContext('2d', { willReadFrequently: true });

    let prevLuma = null;
    let intervalId = null;

    let lastHazardAlert = 0;
    let lastLaneAlert = 0;
    let lastDrowsyAlert = 0;

    let leftEdgeBaseline = 18;
    let rightEdgeBaseline = 18;
    let leftDriftFrames = 0;
    let rightDriftFrames = 0;

    let baseEyeCentroidY = null;
    let drowsyHoldFrames = 0;

    function resetBaselines() {
      prevLuma = null;
      leftEdgeBaseline = 18;
      rightEdgeBaseline = 18;
      leftDriftFrames = 0;
      rightDriftFrames = 0;
      baseEyeCentroidY = null;
      drowsyHoldFrames = 0;
    }

    function getLaneGeometry(width, height) {
      const horizonY = (state.calib.horizonPct / 100) * height;
      const bottomY = height * 0.94;
      const centerX = width * (0.5 + state.calib.offsetPct / 100);
      const bottomHalfW = width * (state.calib.widthPct / 200);
      const topHalfW = bottomHalfW * 0.24;

      return {
        horizonY,
        bottomY,
        centerX,
        topLeftX: centerX - topHalfW,
        topRightX: centerX + topHalfW,
        botLeftX: centerX - bottomHalfW,
        botRightX: centerX + bottomHalfW,
      };
    }

    function triggerCrossingHazard(sourceTag = '') {
      const now = Date.now();
      if (now - lastHazardAlert < 5500) return;
      lastHazardAlert = now;
      state.activeHazardUntil = now + 3500;

      AudioAlert.playCriticalChime();
      showSafetyBanner({
        icon: '⚠️',
        title: sourceTag ? `HAZARD AHEAD (${sourceTag})` : 'HAZARD AHEAD',
        subtitle: 'Caution! Object or person ahead. • අවධානයෙන්! ඉදිරියෙන් බාධකයක් තිබෙනවා.',
        level: 'danger',
        durationMs: 3600,
      });

      VoiceEngine.speakCritical(
        'Caution! Object or person ahead.',
        'අවධානයෙන්! ඉදිරියෙන් බාධකයක් තිබෙනවා.'
      );
    }

    function triggerLaneDrift(side = 'left') {
      const now = Date.now();
      if (now - lastLaneAlert < 6000) return;
      lastLaneAlert = now;
      state.activeLaneDriftSide = side;
      state.activeLaneDriftUntil = now + 3200;

      const sideLabel = side === 'left' ? 'LEFT LANE DRIFT' : 'RIGHT LANE DRIFT';
      showSafetyBanner({
        icon: '⇄',
        title: sideLabel,
        subtitle: 'Lane departure warning. • වාහනය මංතීරුවෙන් පිටතට යනවා.',
        level: 'warn',
        durationMs: 3300,
      });

      VoiceEngine.speakWarning(
        'Lane departure warning.',
        'වාහනය මංතීරුවෙන් පිටතට යනවා.'
      );
    }

    function triggerDrowsinessAlert() {
      const now = Date.now();
      if (now - lastDrowsyAlert < 7000) return;
      lastDrowsyAlert = now;
      state.activeDrowsyUntil = now + 4000;

      AudioAlert.playCriticalChime();
      showSafetyBanner({
        icon: '😴',
        title: 'DRIVER DROWSINESS ALERT',
        subtitle: 'Stay alert! Head nod / fatigue detected. • රියදුරුට නිදිමත ඇති වී තිබේ!',
        level: 'danger',
        durationMs: 4000,
      });

      VoiceEngine.speakCritical(
        'Driver drowsiness warning! Please stay alert.',
        'රියදුරුට නිදිමත ඇති වී තිබේ! කරුණාකර අවධානයෙන් රිය පදවන්න.'
      );
    }

    function captureFrameLuma() {
      let source = null;
      if (state.cameraActive && dom.cameraVideo.readyState >= 2) {
        source = dom.cameraVideo;
      } else if (state.demoMode) {
        source = dom.demoCanvas;
      }
      if (!source) return null;

      try {
        offCtx.drawImage(source, 0, 0, ANALYSIS_W, ANALYSIS_H);
        const { data } = offCtx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H);
        const luma = new Uint8Array(ANALYSIS_W * ANALYSIS_H);
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          luma[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
        }
        return luma;
      } catch (_) {
        return null;
      }
    }

    function analyzeRoadFrame(luma) {
      if (!prevLuma) {
        prevLuma = luma;
        return;
      }

      const sens = state.calib.sensitivity;
      const geom = getLaneGeometry(ANALYSIS_W, ANALYSIS_H);

      const roiX0 = Math.max(2, Math.floor(geom.centerX - ANALYSIS_W * 0.2));
      const roiX1 = Math.min(ANALYSIS_W - 2, Math.floor(geom.centerX + ANALYSIS_W * 0.2));
      const roiY0 = Math.max(2, Math.floor(geom.horizonY - ANALYSIS_H * 0.14));
      const roiY1 = Math.min(ANALYSIS_H - 2, Math.floor(ANALYSIS_H * 0.8));

      let centerSum = 0;
      let centerHotPixels = 0;
      let centerCount = 0;
      let outerSum = 0;
      let outerCount = 0;

      const hotPixelThresh = sens === 3 ? 26 : sens === 2 ? 32 : 40;

      for (let y = 2; y < ANALYSIS_H - 2; y += 2) {
        const rowOff = y * ANALYSIS_W;
        for (let x = 2; x < ANALYSIS_W - 2; x += 2) {
          const idx = rowOff + x;
          const diff = Math.abs(luma[idx] - prevLuma[idx]);
          if (x >= roiX0 && x <= roiX1 && y >= roiY0 && y <= roiY1) {
            centerSum += diff;
            if (diff > hotPixelThresh) centerHotPixels++;
            centerCount++;
          } else {
            outerSum += diff;
            outerCount++;
          }
        }
      }

      const centerAvg = centerCount ? centerSum / centerCount : 0;
      const outerAvg = outerCount ? outerSum / outerCount : 0;
      const netCenterMotion = Math.max(0, centerAvg - outerAvg * 0.72);
      const hotRatio = centerCount ? centerHotPixels / centerCount : 0;
      state.visionDebug.centerMotion = netCenterMotion;

      const motionThresh = sens === 3 ? 11.5 : sens === 2 ? 15.5 : 21;
      const ratioThresh = sens === 3 ? 0.13 : sens === 2 ? 0.18 : 0.25;

      if (netCenterMotion > motionThresh && hotRatio > ratioThresh) {
        triggerCrossingHazard();
      }

      // Lane Drift Detection when Speed > 30 km/h
      if (state.speedKmh > LANE_DRIFT_MIN_SPEED_KMH) {
        const yStart = Math.floor(ANALYSIS_H * 0.68);
        const yEnd = Math.floor(ANALYSIS_H * 0.92);
        let leftContrast = 0;
        let rightContrast = 0;
        let samples = 0;

        for (let y = yStart; y < yEnd; y += 2) {
          const t = clamp((y - geom.horizonY) / Math.max(1, geom.bottomY - geom.horizonY), 0, 1);
          const lx = Math.round(geom.topLeftX + (geom.botLeftX - geom.topLeftX) * t);
          const rx = Math.round(geom.topRightX + (geom.botRightX - geom.topRightX) * t);
          const rowOff = y * ANALYSIS_W;

          for (let dx = -4; dx <= 4; dx += 2) {
            const xL = clamp(lx + dx, 2, ANALYSIS_W - 3);
            const xR = clamp(rx + dx, 2, ANALYSIS_W - 3);
            leftContrast += Math.abs(luma[rowOff + xL + 2] - luma[rowOff + xL - 2]);
            rightContrast += Math.abs(luma[rowOff + xR + 2] - luma[rowOff + xR - 2]);
            samples++;
          }
        }

        const avgLeft = samples ? leftContrast / samples : 0;
        const avgRight = samples ? rightContrast / samples : 0;
        const leftDelta = avgLeft - leftEdgeBaseline;
        const rightDelta = avgRight - rightEdgeBaseline;

        state.visionDebug.leftEdgeDelta = leftDelta;
        state.visionDebug.rightEdgeDelta = rightDelta;

        const driftJump = sens === 3 ? 11 : sens === 2 ? 15 : 20;

        if (leftDelta > driftJump && leftDelta > rightDelta + 3) {
          leftDriftFrames++;
          rightDriftFrames = 0;
        } else if (rightDelta > driftJump && rightDelta > leftDelta + 3) {
          rightDriftFrames++;
          leftDriftFrames = 0;
        } else {
          leftDriftFrames = Math.max(0, leftDriftFrames - 1);
          rightDriftFrames = Math.max(0, rightDriftFrames - 1);
          leftEdgeBaseline = leftEdgeBaseline * 0.9 + avgLeft * 0.1;
          rightEdgeBaseline = rightEdgeBaseline * 0.9 + avgRight * 0.1;
        }

        if (leftDriftFrames >= 2) {
          leftDriftFrames = 0;
          triggerLaneDrift('left');
        } else if (rightDriftFrames >= 2) {
          rightDriftFrames = 0;
          triggerLaneDrift('right');
        }
      }

      prevLuma = luma;
    }

    function analyzeDriverFrame(luma) {
      if (!prevLuma) {
        prevLuma = luma;
        return;
      }

      const x0 = Math.floor(ANALYSIS_W * 0.30);
      const x1 = Math.floor(ANALYSIS_W * 0.70);
      const y0 = Math.floor(ANALYSIS_H * 0.18);
      const y1 = Math.floor(ANALYSIS_H * 0.74);

      let darkWeightSum = 0;
      let darkWeightedY = 0;
      let faceMotionSum = 0;
      let count = 0;

      for (let y = y0; y < y1; y += 2) {
        const rowOff = y * ANALYSIS_W;
        for (let x = x0; x < x1; x += 2) {
          const idx = rowOff + x;
          const lum = luma[idx];
          faceMotionSum += Math.abs(lum - prevLuma[idx]);
          count++;

          const darkness = Math.max(0, 140 - lum);
          if (darkness > 20) {
            darkWeightSum += darkness;
            darkWeightedY += darkness * y;
          }
        }
      }

      const avgMotion = count ? faceMotionSum / count : 0;
      const centroidY = darkWeightSum > 0 ? darkWeightedY / darkWeightSum : (y0 + y1) / 2;

      if (baseEyeCentroidY === null) {
        baseEyeCentroidY = centroidY;
      } else if (Math.abs(centroidY - baseEyeCentroidY) < 4) {
        baseEyeCentroidY = baseEyeCentroidY * 0.92 + centroidY * 0.08;
      }

      const headDrop = centroidY - baseEyeCentroidY;
      const sens = state.calib.sensitivity;
      const dropThresh = sens === 3 ? 4.2 : sens === 2 ? 5.8 : 7.5;

      if (headDrop > dropThresh || (avgMotion < 2.2 && headDrop > dropThresh * 0.55)) {
        drowsyHoldFrames++;
      } else {
        drowsyHoldFrames = Math.max(0, drowsyHoldFrames - 1);
      }

      state.visionDebug.driverScore = drowsyHoldFrames;

      if (drowsyHoldFrames >= 5) {
        drowsyHoldFrames = 0;
        triggerDrowsinessAlert();
      }

      prevLuma = luma;
    }

    function tick4FPS() {
      if (!state.safetyEnabled) return;
      // Front-camera Driver Monitor is handled by MediaPipe Face Landmarker (DriverMonitorAI)
      if (state.facingMode === 'user') return;
      const luma = captureFrameLuma();
      if (!luma) return;
      analyzeRoadFrame(luma);
    }

    function start() {
      if (intervalId) return;
      intervalId = setInterval(tick4FPS, VISION_INTERVAL_MS);
    }

    return {
      start,
      resetBaselines,
      getLaneGeometry,
      triggerCrossingHazard,
      triggerLaneDrift,
      triggerDrowsinessAlert,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 7: HUD Overlay Canvas Renderer (Lane Guides, Curve Arrows, Driver UI)
     ------------------------------------------------------------------------ */
  const HudRenderer = (() => {
    const ctx = dom.hudCanvas.getContext('2d');

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = dom.hudCanvas.clientWidth || window.innerWidth;
      const h = dom.hudCanvas.clientHeight || window.innerHeight;
      if (dom.hudCanvas.width !== Math.floor(w * dpr) || dom.hudCanvas.height !== Math.floor(h * dpr)) {
        dom.hudCanvas.width = Math.floor(w * dpr);
        dom.hudCanvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    }

    function drawCornerBrackets(x, y, w, h, len, color, lineWidth = 2.5) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(x, y + len);
      ctx.lineTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.moveTo(x + w - len, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + len);
      ctx.moveTo(x, y + h - len);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x + len, y + h);
      ctx.moveTo(x + w - len, y + h);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w, y + h - len);
      ctx.stroke();
    }

    function renderRoadHud(w, h, now) {
      const geom = VisionEngine.getLaneGeometry(w, h);
      const hazardActive = now < state.activeHazardUntil;
      const driftActive = now < state.activeLaneDriftUntil;
      const curveActive = now < state.activeCurveUntil;
      const driftSide = driftActive ? state.activeLaneDriftSide : null;

      // Translucent lane corridor fill
      const grad = ctx.createLinearGradient(0, geom.horizonY, 0, geom.bottomY);
      if (hazardActive) {
        grad.addColorStop(0, 'rgba(255, 23, 68, 0.04)');
        grad.addColorStop(1, 'rgba(255, 23, 68, 0.24)');
      } else if (driftActive || curveActive) {
        grad.addColorStop(0, 'rgba(255, 179, 0, 0.04)');
        grad.addColorStop(1, 'rgba(255, 179, 0, 0.2)');
      } else {
        grad.addColorStop(0, 'rgba(0, 229, 255, 0.02)');
        grad.addColorStop(1, 'rgba(0, 229, 255, 0.12)');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(geom.topLeftX, geom.horizonY);
      ctx.lineTo(geom.topRightX, geom.horizonY);
      ctx.lineTo(geom.botRightX, geom.bottomY);
      ctx.lineTo(geom.botLeftX, geom.bottomY);
      ctx.closePath();
      ctx.fill();

      // Left Lane Rail
      ctx.save();
      ctx.lineWidth = driftSide === 'left' ? 5 : 3;
      ctx.lineCap = 'round';
      ctx.strokeStyle =
        driftSide === 'left'
          ? '#ff9100'
          : state.speedKmh > LANE_DRIFT_MIN_SPEED_KMH
            ? 'rgba(0, 230, 118, 0.88)'
            : 'rgba(0, 229, 255, 0.65)';
      ctx.shadowColor = driftSide === 'left' ? '#ff6d00' : '#00e5ff';
      ctx.shadowBlur = driftSide === 'left' ? 16 : 8;
      ctx.beginPath();
      ctx.moveTo(geom.topLeftX, geom.horizonY);
      ctx.lineTo(geom.botLeftX, geom.bottomY);
      ctx.stroke();

      // Right Lane Rail
      ctx.lineWidth = driftSide === 'right' ? 5 : 3;
      ctx.strokeStyle =
        driftSide === 'right'
          ? '#ff9100'
          : state.speedKmh > LANE_DRIFT_MIN_SPEED_KMH
            ? 'rgba(0, 230, 118, 0.88)'
            : 'rgba(0, 229, 255, 0.65)';
      ctx.shadowColor = driftSide === 'right' ? '#ff6d00' : '#00e5ff';
      ctx.shadowBlur = driftSide === 'right' ? 16 : 8;
      ctx.beginPath();
      ctx.moveTo(geom.topRightX, geom.horizonY);
      ctx.lineTo(geom.botRightX, geom.bottomY);
      ctx.stroke();

      // Center guide ticks
      ctx.shadowBlur = 0;
      ctx.setLineDash([8, 12]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      ctx.moveTo(geom.centerX, geom.horizonY);
      ctx.lineTo(geom.centerX, geom.bottomY);
      ctx.stroke();
      ctx.restore();

      // Dynamic Sharp Curve Chevron Indicator on HUD Canvas
      if (curveActive && state.activeCurveSide) {
        const dir = state.activeCurveSide === 'right' ? 1 : -1;
        const pulse = 0.55 + 0.45 * Math.sin(now / 140);
        ctx.save();
        ctx.strokeStyle = `rgba(255, 179, 0, ${pulse})`;
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.shadowColor = '#ff9100';
        ctx.shadowBlur = 14;
        const cy = geom.horizonY + 34;
        for (let i = -1; i <= 1; i++) {
          const cx = geom.centerX + i * 26 * dir;
          ctx.beginPath();
          ctx.moveTo(cx - 10 * dir, cy - 14);
          ctx.lineTo(cx + 8 * dir, cy);
          ctx.lineTo(cx - 10 * dir, cy + 14);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Central Danger Zone ROI Box
      const boxW = w * 0.36;
      const boxH = h * 0.32;
      const boxX = geom.centerX - boxW / 2;
      const boxY = geom.horizonY - boxH * 0.36;

      if (hazardActive) {
        ctx.fillStyle = 'rgba(255, 23, 68, 0.16)';
        ctx.fillRect(boxX, boxY, boxW, boxH);
      }

      drawCornerBrackets(
        boxX,
        boxY,
        boxW,
        boxH,
        18,
        hazardActive ? '#ff1744' : 'rgba(0, 229, 255, 0.45)',
        hazardActive ? 3.5 : 2
      );

      // Subtle Vision telemetry tag inside HUD
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = state.safetyEnabled ? 'rgba(180, 240, 255, 0.72)' : 'rgba(255, 179, 0, 0.7)';
      const laneStatus = state.speedKmh > LANE_DRIFT_MIN_SPEED_KMH ? 'LDW ARMED' : 'LDW >30 km/h';
      const label = state.safetyEnabled
        ? `AI VISION 4 FPS • ${laneStatus}`
        : 'AI SAFETY PAUSED';
      ctx.textAlign = 'center';
      ctx.fillText(label, geom.centerX, geom.horizonY - boxH * 0.42);
    }

    function renderDriverHud() {
      // Dummy center ellipse removed: real-time MediaPipe Face Landmarker drives
      // the un-mirrored Driver Status Badge & red critical edge border flash.
    }

    function loop() {
      const { w, h } = resize();
      ctx.clearRect(0, 0, w, h);

      if (state.cameraActive || state.demoMode || state.darkHudMode) {
        const now = Date.now();
        if (state.facingMode === 'user') {
          renderDriverHud(w, h, now);
        } else {
          renderRoadHud(w, h, now);
        }
      }
      requestAnimationFrame(loop);
    }

    function start() {
      requestAnimationFrame(loop);
    }

    return { start };
  })();

  /* ------------------------------------------------------------------------
     Module 7B: Real-Time Driver Monitor AI (MediaPipe Face Landmarker ~9 FPS)
     Detects:
       1. Microsleep / Eyes Closed (> 1.5s, eyeBlinkLeft/Right > 0.55) -> Priority 1
       2. Fatigue: Frequent Blinking (> 12/30s) or Yawning (jawOpen > 0.65 > 1.2s) -> Priority 2
       3. Distraction: Looking Away / Head Nodding (> 2.5s) or Erratic Head Motion -> Priority 2
     ------------------------------------------------------------------------ */
  const DriverMonitorAI = (() => {
    const TASKS_VISION_ESM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm';
    const TASKS_VISION_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
    const FACE_MODEL_URL =
      'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

    const DETECT_INTERVAL_MS = 110;      // ~9 FPS (smooth, low heat)
    const EYES_CLOSED_THRESH = 0.55;
    const EYES_CLOSED_HOLD_MS = 1500;    // > 1.5s continuous eyes closed
    const YAWN_THRESH = 0.65;
    const YAWN_HOLD_MS = 1200;           // > 1.2s continuous yawning
    const BLINK_WINDOW_MS = 30000;       // rolling 30-second blink window
    const BLINK_LIMIT_30S = 12;          // > 12 blinks/30s = fatigue
    const DISTRACT_HOLD_MS = 2500;       // > 2.5s looking away / head nodding

    let faceLandmarker = null;
    let isLoading = false;
    let loadFailed = false;
    let detectTimer = null;
    let lastVideoTimeMs = -1;

    // Detection state & rolling windows
    let eyesClosedSince = null;
    let wasBlinking = false;
    let blinkStartAt = 0;
    let blinkTimestamps = [];
    let yawnSince = null;
    let distractedSince = null;
    let neutralPitch = null;
    let headMotionHistory = []; // { t, yaw, pitch }
    let noFaceSince = null;

    // Alert cooldowns
    let lastMicrosleepAlert = 0;
    let lastFatigueAlert = 0;
    let lastDistractionAlert = 0;
    let criticalFlashUntil = 0;

    function resetTrackers() {
      eyesClosedSince = null;
      wasBlinking = false;
      blinkStartAt = 0;
      blinkTimestamps = [];
      yawnSince = null;
      distractedSince = null;
      neutralPitch = null;
      headMotionHistory = [];
      noFaceSince = null;
      criticalFlashUntil = 0;
      dom.driverAlertBorder.classList.add('hidden');
    }

    function setBadge(stateClass, label, metaText = '') {
      dom.driverStatusBadge.classList.remove(
        'state-alert',
        'state-fatigue',
        'state-distracted',
        'state-critical',
        'state-loading'
      );
      dom.driverStatusBadge.classList.add(stateClass);
      dom.driverStatusLabel.textContent = label;
      if (metaText) dom.driverStatusMeta.textContent = metaText;
    }

    async function ensureModelLoaded() {
      if (faceLandmarker) return true;
      if (isLoading) return false;
      isLoading = true;
      loadFailed = false;
      setBadge('state-loading', '⏳ Loading Driver AI...', 'MediaPipe Face Landmarker • Initializing');

      try {
        const vision = await import(TASKS_VISION_ESM);
        const { FilesetResolver, FaceLandmarker } = vision;
        const filesetResolver = await FilesetResolver.forVisionTasks(TASKS_VISION_WASM);

        try {
          faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
            baseOptions: {
              modelAssetPath: FACE_MODEL_URL,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          });
        } catch (_) {
          // Fallback to CPU delegate on devices without WebGL2 GPU acceleration
          faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
            baseOptions: {
              modelAssetPath: FACE_MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          });
        }

        isLoading = false;
        setBadge('state-alert', '🟢 Driver Alert', 'MediaPipe Face AI Active • 9 FPS');
        return true;
      } catch (err) {
        isLoading = false;
        loadFailed = true;
        setBadge('state-loading', '⚠️ Driver AI Offline', 'Requires internet once to load MediaPipe model');
        return false;
      }
    }

    function triggerMicrosleep(now) {
      criticalFlashUntil = now + 2600;
      dom.driverAlertBorder.classList.remove('hidden');
      setBadge('state-critical', '🔴 WAKE UP! Eyes Closed', 'Microsleep detected (> 1.5s)');

      if (now - lastMicrosleepAlert < 5000) return;
      lastMicrosleepAlert = now;
      state.activeDrowsyUntil = now + 3500;

      AudioAlert.playCriticalChime();
      showSafetyBanner({
        icon: '🔴',
        title: 'WAKE UP! EYES CLOSED',
        subtitle: 'Wake up! Please stay alert. • නිදිමතයි! කරුණාකර අවදියෙන් සිටින්න.',
        level: 'danger',
        durationMs: 3600,
      });

      VoiceEngine.speakCritical(
        'Wake up! Please stay alert.',
        'නිදිමතයි! කරුණාකර අවදියෙන් සිටින්න.'
      );
    }

    function triggerFatigue(now, reasonLabel, blinksCount) {
      setBadge('state-fatigue', `🟡 ${reasonLabel}`, `Blinks: ${blinksCount}/30s • Take a break`);

      if (now - lastFatigueAlert < 15000) return;
      lastFatigueAlert = now;

      showSafetyBanner({
        icon: '🟡',
        title: 'FATIGUE DETECTED',
        subtitle: 'Fatigue detected. Please take a break. • ඔබට වෙහෙසකර බවක් පෙනේ. කරුණාකර මඳක් විවේක ගන්න.',
        level: 'warn',
        durationMs: 3800,
      });

      VoiceEngine.speakWarning(
        'Fatigue detected. Please take a break.',
        'ඔබට වෙහෙසකර බවක් පෙනේ. කරුණාකර මඳක් විවේක ගන්න.'
      );
    }

    function triggerDistraction(now, reasonMeta) {
      setBadge('state-distracted', '🟠 Eyes on Road', reasonMeta);

      if (now - lastDistractionAlert < 10000) return;
      lastDistractionAlert = now;

      showSafetyBanner({
        icon: '🟠',
        title: 'KEEP EYES ON THE ROAD',
        subtitle: 'Caution! Keep your eyes on the road. • අවධානයෙන්! කරුණාකර මාර්ගය දෙස බලන්න.',
        level: 'warn',
        durationMs: 3600,
      });

      VoiceEngine.speakWarning(
        'Caution! Keep your eyes on the road.',
        'අවධානයෙන්! කරුණාකර මාර්ගය දෙස බලන්න.'
      );
    }

    function extractHeadPose(landmarks, matrixData) {
      // 1. Landmark geometry ratios (coordinate-system invariant)
      const nose = landmarks[1];
      const leftEdge = landmarks[234];
      const rightEdge = landmarks[454];
      const forehead = landmarks[10];
      const chin = landmarks[152];
      const leftEyeOuter = landmarks[33];
      const rightEyeOuter = landmarks[263];

      let yawRatio = 0;
      let pitchRatio = 0.3;

      if (nose && leftEdge && rightEdge) {
        const dL = Math.abs(nose.x - leftEdge.x);
        const dR = Math.abs(rightEdge.x - nose.x);
        yawRatio = (dL - dR) / Math.max(0.001, dL + dR);
      }

      if (nose && forehead && chin && leftEyeOuter && rightEyeOuter) {
        const eyeMidY = (leftEyeOuter.y + rightEyeOuter.y) * 0.5;
        const faceH = Math.max(0.01, Math.abs(chin.y - forehead.y));
        pitchRatio = (nose.y - eyeMidY) / faceH;
      }

      // 2. Optional 4x4 facial transformation matrix Euler angles (degrees)
      let matrixYawDeg = 0;
      let matrixPitchDeg = 0;
      if (matrixData && matrixData.length >= 16) {
        // Column-major 4x4 rotation matrix
        const r02 = matrixData[8];
        const r22 = matrixData[10];
        const r12 = matrixData[9];
        matrixYawDeg = Math.atan2(r02, r22) * (180 / Math.PI);
        matrixPitchDeg = Math.asin(clamp(-r12, -1, 1)) * (180 / Math.PI);
      }

      return { yawRatio, pitchRatio, matrixYawDeg, matrixPitchDeg };
    }

    function tickDriverAI() {
      if (state.facingMode !== 'user' || !state.cameraActive || !state.safetyEnabled) return;
      if (!faceLandmarker || dom.cameraVideo.readyState < 2 || dom.cameraVideo.videoWidth === 0) return;

      const now = Date.now();
      const tsMs = performance.now();
      // MediaPipe detectForVideo requires strictly increasing timestamps
      if (tsMs <= lastVideoTimeMs) return;
      lastVideoTimeMs = tsMs;

      let result;
      try {
        result = faceLandmarker.detectForVideo(dom.cameraVideo, tsMs);
      } catch (_) {
        return;
      }

      // Manage critical red border flash expiry
      if (now >= criticalFlashUntil) {
        dom.driverAlertBorder.classList.add('hidden');
      }

      const landmarks = result?.faceLandmarks?.[0];
      const blendshapes = result?.faceBlendshapes?.[0]?.categories;
      const matrixData = result?.facialTransformationMatrixes?.[0]?.data;

      if (!landmarks || !blendshapes) {
        if (!noFaceSince) noFaceSince = now;
        if (now - noFaceSince > 2200) {
          setBadge('state-loading', '⚪ Face Not Detected', 'Center face in front camera view');
        }
        eyesClosedSince = null;
        yawnSince = null;
        return;
      }
      noFaceSince = null;

      // Map blendshapes by name
      const bs = Object.create(null);
      for (let i = 0; i < blendshapes.length; i++) {
        bs[blendshapes[i].categoryName] = blendshapes[i].score;
      }

      const eyeBlinkLeft = bs.eyeBlinkLeft || 0;
      const eyeBlinkRight = bs.eyeBlinkRight || 0;
      const jawOpen = bs.jawOpen || 0;

      // --- 1. Eyes Closed (Microsleep > 1.5s) ---
      const bothEyesClosed = eyeBlinkLeft > EYES_CLOSED_THRESH && eyeBlinkRight > EYES_CLOSED_THRESH;
      let microsleepActive = false;

      if (bothEyesClosed) {
        if (!eyesClosedSince) eyesClosedSince = now;
        if (now - eyesClosedSince > EYES_CLOSED_HOLD_MS) {
          microsleepActive = true;
          triggerMicrosleep(now);
        }
      } else {
        eyesClosedSince = null;
      }

      // --- 2. Rolling 30s Blink Counter & Prolonged Yawning (Fatigue) ---
      const avgBlink = (eyeBlinkLeft + eyeBlinkRight) * 0.5;
      if (avgBlink > 0.52 && !wasBlinking) {
        wasBlinking = true;
        blinkStartAt = now;
      } else if (avgBlink < 0.34 && wasBlinking) {
        wasBlinking = false;
        const blinkDur = now - blinkStartAt;
        if (blinkDur >= 50 && blinkDur <= 1200) {
          blinkTimestamps.push(now);
        }
      }
      while (blinkTimestamps.length && now - blinkTimestamps[0] > BLINK_WINDOW_MS) {
        blinkTimestamps.shift();
      }
      const blinks30s = blinkTimestamps.length;

      let yawnActive = false;
      if (jawOpen > YAWN_THRESH) {
        if (!yawnSince) yawnSince = now;
        if (now - yawnSince > YAWN_HOLD_MS) {
          yawnActive = true;
        }
      } else {
        yawnSince = null;
      }

      const frequentBlinking = blinks30s > BLINK_LIMIT_30S;

      // --- 3. Head Pose Distraction (Looking Away / Head Nodding > 2.5s) & Erratic Movement ---
      const pose = extractHeadPose(landmarks, matrixData);
      if (neutralPitch === null) {
        neutralPitch = pose.pitchRatio;
      } else if (Math.abs(pose.yawRatio) < 0.16 && Math.abs(pose.pitchRatio - neutralPitch) < 0.08) {
        // Gently adapt neutral posture when driver is looking forward
        neutralPitch = neutralPitch * 0.96 + pose.pitchRatio * 0.04;
      }

      const pitchDrop = pose.pitchRatio - neutralPitch;
      const lookingAway = Math.abs(pose.yawRatio) > 0.35 || Math.abs(pose.matrixYawDeg) > 28;
      const noddingDown = pitchDrop > 0.11 || pose.matrixPitchDeg < -22;

      let distractedSustained = false;
      if (lookingAway || noddingDown) {
        if (!distractedSince) distractedSince = now;
        if (now - distractedSince > DISTRACT_HOLD_MS) {
          distractedSustained = true;
        }
      } else {
        distractedSince = null;
      }

      // Track erratic rapid head movements over rolling 3s window
      headMotionHistory.push({ t: now, yaw: pose.yawRatio, pitch: pose.pitchRatio });
      while (headMotionHistory.length && now - headMotionHistory[0].t > 3000) {
        headMotionHistory.shift();
      }

      let erraticHead = false;
      if (headMotionHistory.length >= 10) {
        let totalSwing = 0;
        let reversals = 0;
        let prevDeltaSign = 0;
        for (let i = 1; i < headMotionHistory.length; i++) {
          const dy = headMotionHistory[i].yaw - headMotionHistory[i - 1].yaw;
          const dp = headMotionHistory[i].pitch - headMotionHistory[i - 1].pitch;
          const stepMag = Math.abs(dy) + Math.abs(dp);
          totalSwing += stepMag;
          if (Math.abs(dy) > 0.065) {
            const sign = dy > 0 ? 1 : -1;
            if (prevDeltaSign !== 0 && sign !== prevDeltaSign) reversals++;
            prevDeltaSign = sign;
          }
        }
        if (totalSwing > 1.75 && reversals >= 4) {
          erraticHead = true;
          headMotionHistory = [];
        }
      }

      // --- Priority Badge & Voice Dispatch ---
      if (microsleepActive) {
        return; // Already handled with Priority 1 critical state
      }

      if (distractedSustained || erraticHead) {
        const reason = erraticHead
          ? 'Erratic head movement detected'
          : noddingDown
            ? 'Head nodding detected (> 2.5s)'
            : 'Looking away from road (> 2.5s)';
        triggerDistraction(now, reason);
        return;
      }

      if (yawnActive || frequentBlinking) {
        const label = yawnActive ? 'Fatigue / Yawning' : 'Fatigue / Frequent Blinking';
        triggerFatigue(now, label, blinks30s);
        return;
      }

      setBadge('state-alert', '🟢 Driver Alert', `Blinks: ${blinks30s}/30s • AI Active`);
    }

    function stopLoop() {
      if (detectTimer) {
        clearInterval(detectTimer);
        detectTimer = null;
      }
      dom.driverAlertBorder.classList.add('hidden');
    }

    async function syncMode() {
      const isDriverMode = state.facingMode === 'user';
      dom.driverStatusBadge.classList.toggle('hidden', !isDriverMode);

      if (!isDriverMode) {
        stopLoop();
        resetTrackers();
        return;
      }

      if (!state.safetyEnabled) {
        stopLoop();
        setBadge('state-loading', '⏸️ Driver AI Paused', 'Enable Safety On to monitor driver');
        return;
      }

      if (!state.cameraActive) {
        stopLoop();
        setBadge('state-loading', '📷 Enable Front Camera', 'Tap Enable Camera to start Driver AI');
        return;
      }

      resetTrackers();
      const loaded = await ensureModelLoaded();
      if (!loaded || state.facingMode !== 'user' || !state.cameraActive) return;

      if (!detectTimer) {
        detectTimer = setInterval(tickDriverAI, DETECT_INTERVAL_MS);
      }
    }

    return { syncMode, resetTrackers };
  })();

  /* ------------------------------------------------------------------------
     Module 8: Live Side Mini-Map (Leaflet.js + Keyless Dark OSM + Heading-Up)
     ------------------------------------------------------------------------ */
  const MiniMapEngine = (() => {
    let map = null;
    let vehicleMarker = null;
    let breadcrumbLine = null;
    let poiLayer = null;
    let hazardLayer = null;
    let curveLayer = null;
    let pinLayer = null;
    let trailCoords = [];
    let activeTileLayer = null;
    let continuousHeading = 0;
    let lastRawHeading = null;
    let collapsed = false;
    let expanded = false;
    let lastCenterUpdate = 0;

    function createVehicleIcon() {
      return L.divIcon({
        className: 'veh-arrow-icon',
        iconSize: [30, 30],
        iconAnchor: [15, 15],
        html: `
          <div class="veh-arrow-wrap" id="vehArrowWrap">
            <svg viewBox="0 0 32 32" width="28" height="28">
              <polygon points="16,2 27,28 16,22 5,28" fill="#00e5ff" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
            </svg>
          </div>
        `,
      });
    }

    function createBadgeIcon(typeClass, emoji) {
      return L.divIcon({
        className: 'ld-map-marker',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: `<div class="ld-marker-badge ${typeClass}">${emoji}</div>`,
      });
    }

    /**
     * 100% keyless OpenStreetMap Standard Tiles styled in Dark Mode via
     * CSS filter strictly on .leaflet-tile-pane (never needs an API key).
     */
    function attachKeylessOsmTiles() {
      if (!map) return;
      if (activeTileLayer) map.removeLayer(activeTileLayer);

      let osmErrors = 0;
      const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      });
      osm.on('tileerror', () => {
        osmErrors++;
        if (osmErrors >= 6) {
          dom.mapOfflineNotice.classList.remove('hidden');
        }
      });
      osm.on('tileload', () => {
        osmErrors = 0;
        dom.mapOfflineNotice.classList.add('hidden');
      });
      osm.addTo(map);
      activeTileLayer = osm;
    }

    function init() {
      if (typeof L === 'undefined' || !dom.miniMap) {
        dom.mapOfflineNotice.textContent = 'Leaflet CDN offline';
        dom.mapOfflineNotice.classList.remove('hidden');
        return;
      }

      map = L.map(dom.miniMap, {
        center: [6.9271, 79.8445], // Colombo Galle Face default
        zoom: 16,
        zoomControl: false,
        dragging: true,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false,
      });

      attachKeylessOsmTiles();

      breadcrumbLine = L.polyline([], {
        color: '#00e5ff',
        weight: 4,
        opacity: 0.92,
        smoothFactor: 1.2,
        className: 'breadcrumb-trail',
      }).addTo(map);

      poiLayer = L.layerGroup().addTo(map);
      hazardLayer = L.layerGroup().addTo(map);
      curveLayer = L.layerGroup().addTo(map);
      pinLayer = L.layerGroup().addTo(map);

      vehicleMarker = L.marker([6.9271, 79.8445], {
        icon: createVehicleIcon(),
        zIndexOffset: 1000,
      }).addTo(map);

      updateOrientationUI();
      setTimeout(() => map && map.invalidateSize(), 350);
    }

    function updateOrientationUI() {
      const headingUp = state.settings.mapHeadingUp;
      dom.mapModeTag.textContent = headingUp ? '▲ HDG-UP' : 'N NORTH-UP';
      dom.btnMapOrientation.classList.toggle('active', headingUp);
      applyRotation(state.headingDeg);
    }

    /**
     * Heading-Up rotation:
     *   Rotates the map viewport by -carHeading degrees (counter-clockwise as
     *   carHeading increases clockwise on a Right turn), so upcoming right bends
     *   always bend Right on screen and left bends always bend Left.
     *   Counter-rotates markers by +carHeading so all icons & turn arrows stay upright.
     */
    function applyRotation(headingDeg) {
      const normH = normalizeDeg(headingDeg);
      if (lastRawHeading === null) {
        continuousHeading = normH;
      } else {
        const delta = angleDiff(normH, lastRawHeading);
        continuousHeading += delta;
      }
      lastRawHeading = normH;

      const headingUp = state.settings.mapHeadingUp;
      if (headingUp) {
        dom.miniMapViewport.style.transform = `rotate(${-continuousHeading.toFixed(1)}deg)`;
        dom.miniMapDock.style.setProperty('--map-counter-rot', `${continuousHeading.toFixed(1)}deg`);
      } else {
        dom.miniMapViewport.style.transform = 'rotate(0deg)';
        dom.miniMapDock.style.setProperty('--map-counter-rot', '0deg');
      }

      const arrowEl = document.getElementById('vehArrowWrap');
      if (arrowEl) {
        // In Heading-Up: (-continuousHeading) + (+continuousHeading) = 0° (straight UP)
        // In North-Up  : 0° + (+continuousHeading) = true compass bearing
        arrowEl.style.transform = `rotate(${continuousHeading.toFixed(1)}deg)`;
      }
    }

    function updatePosition(lat, lon, headingDeg, appendTrail = true) {
      if (!map || lat == null || lon == null) return;
      const ll = [lat, lon];

      if (vehicleMarker) {
        vehicleMarker.setLatLng(ll);
      }

      if (appendTrail) {
        const last = trailCoords[trailCoords.length - 1];
        if (!last || distanceMeters(last[0], last[1], lat, lon) >= 6) {
          trailCoords.push(ll);
          if (trailCoords.length > 600) {
            trailCoords = trailCoords.slice(-600);
          }
          if (breadcrumbLine) breadcrumbLine.setLatLngs(trailCoords);
        }
      }

      const now = Date.now();
      if (!collapsed && now - lastCenterUpdate > 120) {
        lastCenterUpdate = now;
        map.setView(ll, map.getZoom(), { animate: false });
      }

      applyRotation(headingDeg);
    }

    function clearTrail() {
      trailCoords = [];
      if (breadcrumbLine) breadcrumbLine.setLatLngs([]);
    }

    function renderPois(pois) {
      if (!poiLayer || typeof L === 'undefined') return;
      poiLayer.clearLayers();
      const catEmoji = {
        police: '🚔',
        hospital: '🏥',
        hotel: '🏨',
        restaurant: '🍽️',
        temple: '🛕',
        historic: '🏛️',
        fuel: '⛽',
      };
      (pois || []).slice(0, 35).forEach((p) => {
        const icon = createBadgeIcon('ld-marker-poi', catEmoji[p.category] || '📍');
        L.marker([p.lat, p.lon], { icon })
          .bindTooltip(p.name || p.category, { direction: 'top', offset: [0, -8] })
          .addTo(poiLayer);
      });
    }

    function renderHazards(railways, schools) {
      if (!hazardLayer || typeof L === 'undefined') return;
      hazardLayer.clearLayers();
      (railways || []).forEach((r) => {
        L.marker([r.lat, r.lon], { icon: createBadgeIcon('ld-marker-rail', '🚂'), zIndexOffset: 400 })
          .bindTooltip(r.name || 'Railway Crossing', { direction: 'top', offset: [0, -8] })
          .addTo(hazardLayer);
      });
      (schools || []).forEach((s) => {
        L.marker([s.lat, s.lon], { icon: createBadgeIcon('ld-marker-school', '🏫'), zIndexOffset: 300 })
          .bindTooltip(s.name || 'School Zone', { direction: 'top', offset: [0, -8] })
          .addTo(hazardLayer);
      });
    }

    function renderCurves(curves) {
      if (!curveLayer || typeof L === 'undefined') return;
      curveLayer.clearLayers();
      (curves || []).slice(0, 20).forEach((c) => {
        const arrow = c.direction === 'left' ? '↰' : '↱';
        L.marker([c.lat, c.lon], { icon: createBadgeIcon('ld-marker-curve', arrow), zIndexOffset: 350 })
          .bindTooltip(`Sharp ${c.direction || ''} Curve (${Math.round(c.angleDeg)}°)`, { direction: 'top', offset: [0, -8] })
          .addTo(curveLayer);
      });
    }

    function renderPins(pins) {
      if (!pinLayer || typeof L === 'undefined') return;
      pinLayer.clearLayers();
      const tagIcons = { food: '🍜', shortcut: '🔀', caution: '⚠️' };
      (pins || []).forEach((pin) => {
        const emoji = tagIcons[pin.tag] || '📌';
        L.marker([pin.lat, pin.lon], { icon: createBadgeIcon('ld-marker-pin', emoji), zIndexOffset: 500 })
          .bindTooltip(pin.note || pin.tagLabel || 'Saved Pin', { direction: 'top', offset: [0, -8] })
          .addTo(pinLayer);
      });
    }

    function toggleOrientation() {
      state.settings.mapHeadingUp = !state.settings.mapHeadingUp;
      saveSettings();
      updateOrientationUI();
      showToast(
        state.settings.mapHeadingUp ? 'Mini-Map: Heading-Up Mode' : 'Mini-Map: North-Up Mode',
        3,
        2200
      );
    }

    function toggleExpand() {
      expanded = !expanded;
      dom.miniMapDock.classList.toggle('expanded', expanded);
      dom.btnMapExpand.textContent = expanded ? '⤡' : '⤢';
      dom.btnMapExpand.classList.toggle('active', expanded);
      setTimeout(() => map && map.invalidateSize(), 280);
    }

    function setCollapsed(isCollapsed) {
      collapsed = isCollapsed;
      dom.miniMapDock.classList.toggle('hidden', collapsed);
      dom.btnMapRestore.classList.toggle('hidden', !collapsed);
      dom.app.classList.toggle('map-collapsed', collapsed);
      if (!collapsed && map) {
        setTimeout(() => {
          map.invalidateSize();
          if (state.lat != null && state.lon != null) {
            map.setView([state.lat, state.lon], map.getZoom(), { animate: false });
          }
        }, 120);
      }
    }

    return {
      init,
      updatePosition,
      clearTrail,
      renderPois,
      renderHazards,
      renderCurves,
      renderPins,
      toggleOrientation,
      toggleExpand,
      setCollapsed,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 9: Speed Limit Alert Monitor
     ------------------------------------------------------------------------ */
  const SpeedMonitor = (() => {
    let lastAlertTime = 0;

    function syncUI() {
      const limit = state.settings.speedLimitKmh;
      const enabled = state.settings.speedAlertEnabled;
      dom.speedLimitVal.textContent = limit;
      dom.speedLimitBadge.classList.toggle('disabled', !enabled);
      dom.settingSpeedLimit.value = limit;
      dom.settingSpeedAlertEnabled.checked = enabled;

      dom.speedPresetChips.querySelectorAll('.preset-chip').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.speed) === limit);
      });
    }

    function evaluate(speedKmh) {
      if (!state.settings.speedAlertEnabled) {
        state.isOverspeed = false;
        dom.speedCluster.classList.remove('overspeed');
        return;
      }

      const limit = Number(state.settings.speedLimitKmh) || 60;
      const exceeding = speedKmh > limit;
      state.isOverspeed = exceeding;
      dom.speedCluster.classList.toggle('overspeed', exceeding);

      if (exceeding) {
        const now = Date.now();
        if (now - lastAlertTime >= SPEED_ALERT_COOLDOWN_MS) {
          lastAlertTime = now;
          AudioAlert.playSpeedChime();
          showSafetyBanner({
            icon: '🚨',
            title: `SPEED LIMIT EXCEEDED (${Math.round(speedKmh)} / ${limit} km/h)`,
            subtitle: 'Speed limit exceeded. • නියමිත වේග සීමාව ඉක්මවා ඇත.',
            level: 'warn',
            durationMs: 3600,
          });
          VoiceEngine.speakWarning(
            'Speed limit exceeded.',
            'නියමිත වේග සීමාව ඉක්මවා ඇත.'
          );
        }
      }
    }

    function resetCooldown() {
      lastAlertTime = 0;
    }

    return { syncUI, evaluate, resetCooldown };
  })();

  /* ------------------------------------------------------------------------
     Module 10: Sri Lanka Road Hazards & Geometry Engine
     (Railway Crossings, School Zones, Sharp Curves > 45°)
     ------------------------------------------------------------------------ */
  const RoadHazardEngine = (() => {
    let cachedRailways = [];
    let cachedSchools = [];
    let cachedRoadWays = [];
    let cachedCurves = [];

    const hazardCooldowns = new Map(); // id -> timestamp
    let lastCurveGlobalAlert = 0;

    /**
     * Extracts sharp bends (> 45°) from Overpass way geometry arrays using
     * smoothed ~15-25m chord vectors to prevent false triggers on micro-nodes.
     */
    function extractSharpCurvesFromWays(ways) {
      const detected = [];

      for (const way of ways) {
        const geom = way.geometry;
        if (!Array.isArray(geom) || geom.length < 3) continue;

        for (let i = 1; i < geom.length - 1; i++) {
          const mid = geom[i];

          // Walk backward at least 15m (up to 4 nodes) for clean incoming vector
          let prevIdx = i - 1;
          while (prevIdx > 0 && distanceMeters(geom[prevIdx].lat, geom[prevIdx].lon, mid.lat, mid.lon) < 15) {
            prevIdx--;
          }
          // Walk forward at least 15m (up to 4 nodes) for clean outgoing vector
          let nextIdx = i + 1;
          while (nextIdx < geom.length - 1 && distanceMeters(mid.lat, mid.lon, geom[nextIdx].lat, geom[nextIdx].lon) < 15) {
            nextIdx++;
          }

          const prevPt = geom[prevIdx];
          const nextPt = geom[nextIdx];
          if (
            distanceMeters(prevPt.lat, prevPt.lon, mid.lat, mid.lon) < 10 ||
            distanceMeters(mid.lat, mid.lon, nextPt.lat, nextPt.lon) < 10
          ) {
            continue;
          }

          const bIn = computeBearing(prevPt.lat, prevPt.lon, mid.lat, mid.lon);
          const bOut = computeBearing(mid.lat, mid.lon, nextPt.lat, nextPt.lon);
          const turnSigned = angleDiff(bOut, bIn);
          const absTurn = Math.abs(turnSigned);

          if (absTurn >= SHARP_CURVE_ANGLE_DEG && absTurn <= 165) {
            // Avoid duplicate markers within 35m of another detected bend
            const nearDup = detected.some((d) => distanceMeters(d.lat, d.lon, mid.lat, mid.lon) < 35);
            if (!nearDup) {
              detected.push({
                id: `curve_${way.id}_${i}`,
                lat: mid.lat,
                lon: mid.lon,
                bIn,
                bOut,
                turnSigned,
                angleDeg: absTurn,
                direction: turnSigned > 0 ? 'right' : 'left',
              });
            }
          }
        }
      }

      return detected;
    }

    function setHazardData({ railways = [], schools = [], ways = [], explicitCurves = null }) {
      cachedRailways = railways;
      cachedSchools = schools;
      cachedRoadWays = ways;
      cachedCurves = explicitCurves || extractSharpCurvesFromWays(ways);

      MiniMapEngine.renderHazards(cachedRailways, cachedSchools);
      MiniMapEngine.renderCurves(cachedCurves);
    }

    function triggerRailwayAlert(rail, distM = 180) {
      const now = Date.now();
      if (rail?.id) hazardCooldowns.set(rail.id, now);

      AudioAlert.playCriticalChime();
      showSafetyBanner({
        icon: '🚂',
        title: `RAILWAY CROSSING AHEAD (${Math.round(distM)}m)`,
        subtitle: 'Caution! Railway crossing ahead. • අවවාදයයි! ඉදිරියෙන් දුම්රිය හරස් මාර්ගයක් ඇත.',
        level: 'danger',
        durationMs: 4200,
      });

      VoiceEngine.speakCritical(
        'Caution! Railway crossing ahead.',
        'අවවාදයයි! ඉදිරියෙන් දුම්රිය හරස් මාර්ගයක් ඇත.'
      );
    }

    function triggerSchoolAlert(school, distM = 180) {
      const now = Date.now();
      if (school?.id) hazardCooldowns.set(school.id, now);

      const label = school?.name ? `SCHOOL ZONE • ${school.name}` : 'SCHOOL ZONE AHEAD';
      showSafetyBanner({
        icon: '🏫',
        title: `${label} (${Math.round(distM)}m)`,
        subtitle: 'School zone ahead. • ඉදිරියෙන් පාසල් කලාපයක් ඇත.',
        level: 'warn',
        durationMs: 3800,
      });

      VoiceEngine.speakWarning(
        'School zone ahead.',
        'ඉදිරියෙන් පාසල් කලාපයක් ඇත.'
      );
    }

    function triggerSharpCurveAlert(curve, side = 'right', distM = 165) {
      const now = Date.now();
      if (curve?.id) hazardCooldowns.set(curve.id, now);
      lastCurveGlobalAlert = now;

      state.activeCurveSide = side;
      state.activeCurveUntil = now + 4200;

      const dirUpper = side === 'left' ? 'LEFT' : 'RIGHT';
      const icon = side === 'left' ? '↰' : '↱';
      const angleTag = curve?.angleDeg ? ` ${Math.round(curve.angleDeg)}°` : '';

      AudioAlert.playCriticalChime();
      showSafetyBanner({
        icon,
        title: `SHARP ${dirUpper} CURVE AHEAD${angleTag} (${Math.round(distM)}m)`,
        subtitle: 'Caution! Sharp curve ahead. • අවවාදයයි! ඉදිරියෙන් තියුණු වංගුවක් ඇත.',
        level: 'warn',
        durationMs: 4000,
      });

      const enVoice = side === 'left'
        ? 'Caution! Sharp left curve ahead.'
        : side === 'right'
          ? 'Caution! Sharp right curve ahead.'
          : 'Caution! Sharp curve ahead.';

      VoiceEngine.speakWarning(
        enVoice,
        'අවවාදයයි! ඉදිරියෙන් තියුණු වංගුවක් ඇත.'
      );
    }

    function evaluate(lat, lon, headingDeg) {
      if (!state.safetyEnabled || lat == null || lon == null) return;
      const now = Date.now();

      // 1. Railway Crossings within 200m ahead (Priority 1)
      for (const rail of cachedRailways) {
        const last = hazardCooldowns.get(rail.id) || 0;
        if (now - last < HAZARD_COOLDOWN_MS) continue;
        const dist = distanceMeters(lat, lon, rail.lat, rail.lon);
        if (dist > HAZARD_ALERT_DISTANCE_M) continue;
        const brg = computeBearing(lat, lon, rail.lat, rail.lon);
        const rel = Math.abs(angleDiff(brg, headingDeg));
        if (rel <= 75 || dist <= 45) {
          triggerRailwayAlert(rail, dist);
          return; // Priority 1 triggered; return immediately
        }
      }

      // 2. Sharp Curves (> 45°) within 150m-200m ahead (Priority 2)
      if (now - lastCurveGlobalAlert > 14000) {
        for (const curve of cachedCurves) {
          const last = hazardCooldowns.get(curve.id) || 0;
          if (now - last < HAZARD_COOLDOWN_MS) continue;

          const dist = distanceMeters(lat, lon, curve.lat, curve.lon);
          if (dist < 18 || dist > HAZARD_ALERT_DISTANCE_M) continue;

          const brgToCurve = computeBearing(lat, lon, curve.lat, curve.lon);
          if (Math.abs(angleDiff(brgToCurve, headingDeg)) > 60) continue;

          // Match road traversal direction and compute relative outgoing turn strictly via
          // diff = ((targetBearing - carHeading + 540) % 360) - 180 (+ = RIGHT, - = LEFT)
          let curveSide = curve.direction;
          if (curve.bIn != null && curve.bOut != null) {
            const alignForward = Math.abs(angleDiff(curve.bIn, headingDeg));
            const reverseIncoming = normalizeDeg(curve.bOut + 180);
            const alignReverse = Math.abs(angleDiff(reverseIncoming, headingDeg));

            if (alignForward <= 65 && alignForward <= alignReverse) {
              const relTurn = angleDiff(curve.bOut, headingDeg);
              curveSide = relTurn >= 0 ? 'right' : 'left';
            } else if (alignReverse <= 65) {
              const reverseOutgoing = normalizeDeg(curve.bIn + 180);
              const relTurn = angleDiff(reverseOutgoing, headingDeg);
              curveSide = relTurn >= 0 ? 'right' : 'left';
            } else {
              continue; // Curve belongs to a cross street, not our path
            }
          }

          triggerSharpCurveAlert(curve, curveSide, dist);
          return;
        }
      }

      // 3. School Zones within 200m ahead (Priority 2)
      for (const school of cachedSchools) {
        const last = hazardCooldowns.get(school.id) || 0;
        if (now - last < HAZARD_COOLDOWN_MS) continue;
        const dist = distanceMeters(lat, lon, school.lat, school.lon);
        if (dist > HAZARD_ALERT_DISTANCE_M) continue;
        const brg = computeBearing(lat, lon, school.lat, school.lon);
        if (Math.abs(angleDiff(brg, headingDeg)) <= 70) {
          triggerSchoolAlert(school, dist);
          return;
        }
      }
    }

    function clearCooldowns() {
      hazardCooldowns.clear();
      lastCurveGlobalAlert = 0;
    }

    return {
      setHazardData,
      extractSharpCurvesFromWays,
      evaluate,
      triggerRailwayAlert,
      triggerSchoolAlert,
      triggerSharpCurveAlert,
      clearCooldowns,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 11: Wikipedia REST Audio Facts Engine (Free Public API)
     ------------------------------------------------------------------------ */
  const WikiFacts = (() => {
    const cache = new Map();

    function extractOneSentence(extract) {
      if (!extract) return '';
      // Remove long parentheticals and grab the first clean sentence
      const cleaned = extract.replace(/\s*\([^)]{12,}\)/g, '').replace(/\s+/g, ' ').trim();
      const match = cleaned.match(/^[^.!?]+[.!?]/);
      let sentence = match ? match[0].trim() : cleaned;
      if (sentence.length > 185) {
        sentence = `${sentence.slice(0, 180).trim()}...`;
      }
      return sentence;
    }

    async function fetchFactForPoi(poi) {
      if (!state.settings.wikiFactsEnabled) return '';
      if (!poi || !poi.name) return '';

      const eligible =
        poi.category === 'temple' ||
        poi.category === 'historic' ||
        poi.isTourismOrHistoric ||
        Boolean(poi.wikiTitle);
      if (!eligible) return '';

      const rawTitle = (poi.wikiTitle || poi.name).replace(/^en:/i, '').trim();
      const cacheKey = rawTitle.toLowerCase();
      if (cache.has(cacheKey)) return cache.get(cacheKey);

      const candidates = [rawTitle.replace(/\s+/g, '_')];
      if (!rawTitle.toLowerCase().includes('sri lanka') && !poi.wikiTitle) {
        candidates.push(`${rawTitle}, Sri Lanka`.replace(/\s+/g, '_'));
      }

      for (const slug of candidates) {
        try {
          const ctrl = new AbortController();
          const timeoutId = setTimeout(() => ctrl.abort(), 3200);
          const res = await fetch(
            `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`,
            { signal: ctrl.signal }
          );
          clearTimeout(timeoutId);
          if (!res.ok) continue;
          const data = await res.json();
          if (data.type === 'disambiguation' || !data.extract) continue;
          const fact = extractOneSentence(data.extract);
          if (fact) {
            cache.set(cacheKey, fact);
            return fact;
          }
        } catch (_) {
          // Offline or timeout — try next candidate or fallback
        }
      }

      const fallback = poi.wikiFallback || '';
      cache.set(cacheKey, fallback);
      return fallback;
    }

    return { fetchFactForPoi };
  })();

  /* ------------------------------------------------------------------------
     Module 12: Custom "My Pins" Manager (localStorage + 200m Proximity Alert)
     ------------------------------------------------------------------------ */
  const MyPinsEngine = (() => {
    const TAG_INFO = {
      food: { icon: '🍜', label: 'Good Food', si: 'හොඳ ආහාර ස්ථානයක්' },
      shortcut: { icon: '🔀', label: 'Shortcut', si: 'කෙටි මාර්ගයක්' },
      caution: { icon: '⚠️', label: 'Caution / Checkpoint', si: 'අවධානය යොමු කළ යුතු ස්ථානයක්' },
    };

    let pins = loadPins();
    const pinCooldowns = new Map();

    function loadPins() {
      try {
        const raw = localStorage.getItem(PINS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }

    function persist() {
      try {
        localStorage.setItem(PINS_STORAGE_KEY, JSON.stringify(pins));
      } catch (_) { /* ignore */ }
      renderPinsUI();
      MiniMapEngine.renderPins(pins);
    }

    function addPin(tag, note = '') {
      if (state.lat == null || state.lon == null) {
        showToast('Waiting for GPS fix (or start Demo Drive) to drop a pin', 2, 3400);
        return null;
      }

      const info = TAG_INFO[tag] || TAG_INFO.caution;
      const pin = {
        id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        lat: state.lat,
        lon: state.lon,
        tag,
        tagLabel: info.label,
        note: note.trim(),
        createdAt: Date.now(),
      };

      pins.unshift(pin);
      // Avoid triggering immediately while still at the exact spot we just pinned
      pinCooldowns.set(pin.id, Date.now() - PIN_COOLDOWN_MS + 25000);
      persist();

      showToast(`${info.icon} Pinned "${pin.note || info.label}" at ${pin.lat.toFixed(4)}, ${pin.lon.toFixed(4)}`, 3, 3500);
      return pin;
    }

    function deletePin(id) {
      pins = pins.filter((p) => p.id !== id);
      pinCooldowns.delete(id);
      persist();
    }

    function getPins() {
      return pins;
    }

    function renderPinsUI() {
      dom.savedPinsCount.textContent = pins.length;
      if (!pins.length) {
        dom.myPinsList.innerHTML =
          '<div class="empty-clips">No saved pins yet. Tap 📌 Pin Spot on the HUD while driving.</div>';
        return;
      }

      dom.myPinsList.innerHTML = '';
      pins.forEach((pin) => {
        const info = TAG_INFO[pin.tag] || TAG_INFO.caution;
        const row = document.createElement('div');
        row.className = 'pin-row';
        row.innerHTML = `
          <div class="clip-meta">
            <div class="clip-title">${info.icon} ${pin.note || info.label}</div>
            <div class="clip-sub">${info.label} • ${pin.lat.toFixed(4)}, ${pin.lon.toFixed(4)}</div>
          </div>
          <button class="pin-row-del">Delete</button>
        `;
        row.querySelector('.pin-row-del').addEventListener('click', () => deletePin(pin.id));
        dom.myPinsList.appendChild(row);
      });
    }

    function evaluateProximity(lat, lon, headingDeg) {
      if (!pins.length || lat == null || lon == null) return;
      const now = Date.now();

      for (const pin of pins) {
        const last = pinCooldowns.get(pin.id) || 0;
        if (now - last < PIN_COOLDOWN_MS) continue;

        const dist = distanceMeters(lat, lon, pin.lat, pin.lon);
        if (dist > HAZARD_ALERT_DISTANCE_M) continue;

        const brg = computeBearing(lat, lon, pin.lat, pin.lon);
        const { side } = classifyRelativeDirection(brg, headingDeg);
        if (side === 'behind' && dist > 35) continue;

        pinCooldowns.set(pin.id, now);
        const info = TAG_INFO[pin.tag] || TAG_INFO.caution;
        const title = pin.note ? `${info.label}: ${pin.note}` : info.label;
        const enPhrase = `Approaching your saved pin: ${title}.`;
        const siPhrase = `ඔබ සුරකින ලද ${info.si} ඉදිරියෙන් ඇත.`;

        TourGuideEngine.showPoiCard(
          side === 'behind' ? 'ahead' : side,
          { name: title },
          dist,
          siPhrase,
          { icon: info.icon, en: 'My Pin' }
        );
        VoiceEngine.speakInfo(enPhrase, siPhrase);
        break;
      }
    }

    function init() {
      renderPinsUI();
      MiniMapEngine.renderPins(pins);
    }

    return { init, addPin, deletePin, getPins, evaluateProximity, renderPinsUI };
  })();

  /* ------------------------------------------------------------------------
     Module 13: Trip Summary, Fuel Estimator & .GPX Exporter
     ------------------------------------------------------------------------ */
  const TripLogger = (() => {
    let tripStartTime = null;
    let totalDistanceM = 0;
    let trackPoints = [];
    let lastPt = null;

    function recordPoint(lat, lon, speedKmh) {
      if (lat == null || lon == null) return;
      const now = Date.now();
      if (!tripStartTime) tripStartTime = now;

      if (!lastPt) {
        lastPt = { lat, lon, time: now };
        trackPoints.push({ lat, lon, time: now, speedKmh });
        updateUI();
        return;
      }

      const dist = distanceMeters(lastPt.lat, lastPt.lon, lat, lon);
      const dtSec = Math.max(0.1, (now - lastPt.time) / 1000);
      // Filter stationary jitter (< 4m) and impossible GPS jumps (> 90 m/s)
      if (dist >= 4 && dist / dtSec < 95) {
        totalDistanceM += dist;
        lastPt = { lat, lon, time: now };
        trackPoints.push({ lat, lon, time: now, speedKmh });
        if (trackPoints.length > 5000) {
          trackPoints = trackPoints.slice(-5000);
        }
        updateUI();
      }
    }

    function updateUI() {
      const distKm = totalDistanceM / 1000;
      const elapsedSec = tripStartTime ? (Date.now() - tripStartTime) / 1000 : 0;
      const avgSpeedKmh = elapsedSec > 5 ? distKm / (elapsedSec / 3600) : 0;

      const kmPerL = Math.max(1, Number(state.settings.fuelEconomyKmL) || 12);
      const priceLkr = Math.max(0, Number(state.settings.fuelPriceLkr) || 340);
      const fuelL = distKm / kmPerL;
      const costLkr = fuelL * priceLkr;

      dom.tripMiniDist.textContent = `${distKm.toFixed(1)} km`;
      dom.tripDistanceVal.textContent = `${distKm.toFixed(2)} km`;
      dom.tripElapsedVal.textContent = formatElapsedHMS(elapsedSec);
      dom.tripAvgSpeedVal.textContent = `${Math.round(avgSpeedKmh)} km/h`;
      dom.tripFuelVal.textContent = `${fuelL.toFixed(2)} L`;
      dom.tripCostVal.textContent = `LKR ${Math.round(costLkr).toLocaleString()}`;
      dom.tripPointsVal.textContent = String(trackPoints.length);
      dom.tripFuelMeta.textContent = `Rate: ${kmPerL} km/L • LKR ${priceLkr}/L (adjust in Settings ⚙️)`;
    }

    function reset() {
      tripStartTime = null;
      totalDistanceM = 0;
      trackPoints = [];
      lastPt = null;
      MiniMapEngine.clearTrail();
      updateUI();
      showToast('Trip logger & map breadcrumb reset', 3, 2400);
    }

    function exportGPX() {
      if (trackPoints.length === 0) {
        showToast('No GPS trackpoints recorded yet — drive or start Demo Drive first', 2, 3400);
        return;
      }

      const nowIso = new Date().toISOString();
      const wptXml = MyPinsEngine.getPins()
        .map((p) => {
          const name = escapeXml(p.note || p.tagLabel || 'Saved Pin');
          const desc = escapeXml(p.tagLabel || 'My Pin');
          return `  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><name>${name}</name><desc>${desc}</desc></wpt>`;
        })
        .join('\n');

      const trkXml = trackPoints
        .map((pt) => {
          const tIso = new Date(pt.time).toISOString();
          return `      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}"><time>${tIso}</time></trkpt>`;
        })
        .join('\n');

      const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="LankaDrive AI" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>LankaDrive AI Trip ${nowIso.slice(0, 10)}</name>
    <time>${nowIso}</time>
  </metadata>
${wptXml}
  <trk>
    <name>LankaDrive Route (${(totalDistanceM / 1000).toFixed(2)} km)</name>
    <trkseg>
${trkXml}
    </trkseg>
  </trk>
</gpx>`;

      const blob = new Blob([gpx], { type: 'application/gpx+xml' });
      const filename = `LankaDrive_Trip_${formatTimestampFilename()}.gpx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(`Exported ${filename} (${trackPoints.length} trackpoints)`, 3, 3800);
    }

    // Keep elapsed timer ticking smoothly while Trip modal is open
    setInterval(() => {
      if (tripStartTime && !dom.tripModal.classList.contains('hidden')) {
        updateUI();
      }
    }, 1000);

    return { recordPoint, updateUI, reset, exportGPX };
  })();

  /* ------------------------------------------------------------------------
     Module 14: Real-Time GPS & OpenStreetMap Overpass Tour Guide
     ------------------------------------------------------------------------ */
  const TourGuideEngine = (() => {
    let watchId = null;
    let prevGpsPoint = null;
    let lastFetchPos = null;
    let lastFetchTime = 0;
    let isFetching = false;
    let cachedPois = [];
    const announcedCooldowns = new Map();

    const poiCardTimers = { left: null, right: null, ahead: null };

    const CATEGORY_MAP = {
      police: { icon: '🚔', en: 'Police station', siIndef: 'පොලිස් ස්ථානයක්' },
      hospital: { icon: '🏥', en: 'Hospital', siIndef: 'රෝහලක්' },
      hotel: { icon: '🏨', en: 'Hotel', siIndef: 'හෝටලයක්' },
      restaurant: { icon: '🍽️', en: 'Restaurant', siIndef: 'ආපනශාලාවක්' },
      temple: { icon: '🛕', en: 'Temple', siIndef: 'විහාරස්ථානයක්' },
      historic: { icon: '🏛️', en: 'Historical site', siIndef: 'ඓතිහාසික ස්ථානයක්' },
      fuel: { icon: '⛽', en: 'Fuel station', siIndef: 'ඉන්ධන පිරවුම්හලක්' },
    };

    function mapOsmElementToPoi(el) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (lat == null || lon == null) return null;

      const tags = el.tags || {};
      let category = null;
      if (tags.amenity === 'police') category = 'police';
      else if (tags.amenity === 'hospital' || tags.amenity === 'clinic') category = 'hospital';
      else if (tags.amenity === 'fuel') category = 'fuel';
      else if (tags.tourism === 'hotel' || tags.tourism === 'guest_house' || tags.tourism === 'resort') category = 'hotel';
      else if (tags.amenity === 'restaurant' || tags.amenity === 'cafe' || tags.amenity === 'fast_food') category = 'restaurant';
      else if (tags.amenity === 'place_of_worship') category = 'temple';
      else if (tags.historic || tags.tourism) category = 'historic';

      if (!category) return null;

      return {
        id: `${el.type}_${el.id}`,
        name: tags['name:en'] || tags.name || '',
        nameSi: tags['name:si'] || '',
        category,
        isTourismOrHistoric: Boolean(tags.tourism || tags.historic),
        wikiTitle: tags.wikipedia || '',
        lat,
        lon,
      };
    }

    /**
     * Single combined Overpass query for POIs, Railway Crossings, School Zones & Road Geometry.
     */
    async function fetchOverpassData(lat, lon) {
      if (isFetching) return;
      isFetching = true;
      lastFetchTime = Date.now();
      lastFetchPos = { lat, lon };

      const r = OVERPASS_RADIUS_M;
      const query = `
[out:json][timeout:12];
(
  nwr["amenity"~"^(police|hospital|clinic|restaurant|cafe|fast_food|place_of_worship|fuel|school)$"](around:${r},${lat},${lon});
  nwr["tourism"~"^(hotel|guest_house|resort|attraction|museum|monument|viewpoint)$"](around:${r},${lat},${lon});
  nwr["historic"](around:${r},${lat},${lon});
  node["railway"="level_crossing"](around:${r},${lat},${lon});
);
out center 55;
way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](around:320,${lat},${lon});
out geom 35;
      `.trim();

      try {
        const res = await fetch(OVERPASS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: `data=${encodeURIComponent(query)}`,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const elements = json.elements || [];

        const pois = [];
        const railways = [];
        const schools = [];
        const ways = [];

        for (const el of elements) {
          const tags = el.tags || {};
          if (el.type === 'way' && tags.highway && Array.isArray(el.geometry)) {
            ways.push(el);
            continue;
          }
          const eLat = el.lat ?? el.center?.lat;
          const eLon = el.lon ?? el.center?.lon;
          if (eLat == null || eLon == null) continue;

          if (tags.railway === 'level_crossing') {
            railways.push({
              id: `rail_${el.id}`,
              name: tags.name || 'Railway Crossing',
              lat: eLat,
              lon: eLon,
            });
          } else if (tags.amenity === 'school') {
            schools.push({
              id: `school_${el.type}_${el.id}`,
              name: tags['name:en'] || tags.name || 'School Zone',
              lat: eLat,
              lon: eLon,
            });
          } else {
            const poi = mapOsmElementToPoi(el);
            if (poi) pois.push(poi);
          }
        }

        cachedPois = pois;
        MiniMapEngine.renderPois(cachedPois);
        RoadHazardEngine.setHazardData({ railways, schools, ways });
      } catch (_) {
        // Keep previous cached data if offline or Overpass rate-limited
      } finally {
        isFetching = false;
      }
    }

    function maybeQueryOverpass(lat, lon) {
      if (state.demoMode) return;
      const now = Date.now();
      if (!lastFetchPos) {
        fetchOverpassData(lat, lon);
        return;
      }
      const moved = distanceMeters(lastFetchPos.lat, lastFetchPos.lon, lat, lon);
      if (moved >= OVERPASS_MIN_MOVE_M && now - lastFetchTime >= OVERPASS_MIN_INTERVAL_MS) {
        fetchOverpassData(lat, lon);
      }
    }

    function buildBilingualPoiPhrases(poi, side) {
      const cat = CATEGORY_MAP[poi.category] || CATEGORY_MAP.historic;
      const displayName = poi.name || cat.en;
      const displayNameSi = poi.nameSi || poi.name || '';

      const sideSiPrefix =
        side === 'left' ? 'වම් පසින්' : side === 'right' ? 'දකුණු පසින්' : 'ඉදිරියෙන්';

      let enPhrase;
      let siPhrase;

      if (poi.category === 'police' && (!poi.name || poi.useGenericPhrase)) {
        enPhrase =
          side === 'ahead'
            ? 'Police station ahead.'
            : `Police station on your ${side}.`;
        siPhrase = `${sideSiPrefix} පොලිස් ස්ථානයක් ඇත.`;
      } else if (!poi.name) {
        enPhrase =
          side === 'ahead'
            ? `${cat.en} ahead.`
            : `${cat.en} on your ${side}.`;
        siPhrase = `${sideSiPrefix} ${cat.siIndef} ඇත.`;
      } else {
        enPhrase =
          side === 'ahead'
            ? `Approaching ${displayName} ahead.`
            : `Passing ${displayName} on your ${side}.`;
        siPhrase =
          side === 'ahead'
            ? `ඉදිරියෙන් ${displayNameSi} ඇත.`
            : `${sideSiPrefix} ${displayNameSi} පසු කරමින් සිටී.`;
      }

      return { enPhrase, siPhrase, cat, displayName };
    }

    function showPoiCard(side, poi, distMeters, siPhrase, cat, wikiFact = '') {
      const durationMs = wikiFact ? 7600 : 6200;
      const distStr = `${Math.max(5, Math.round(distMeters))}m`;
      const title = poi.name || cat.en;

      const animateProgress = (barEl) => {
        barEl.style.transition = 'none';
        barEl.style.transform = 'scaleX(1)';
        void barEl.offsetWidth;
        barEl.style.transition = `transform ${durationMs}ms linear`;
        barEl.style.transform = 'scaleX(0)';
      };

      const applyWiki = (wikiEl) => {
        if (!wikiEl) return;
        if (wikiFact) {
          wikiEl.textContent = `📖 ${wikiFact}`;
          wikiEl.classList.remove('hidden');
        } else {
          wikiEl.textContent = '';
          wikiEl.classList.add('hidden');
        }
      };

      if (side === 'left') {
        dom.poiLeftIcon.textContent = cat.icon;
        dom.poiLeftName.textContent = title;
        dom.poiLeftMeta.textContent = `${cat.en} • ${distStr}`;
        dom.poiLeftSi.textContent = siPhrase;
        applyWiki(dom.poiLeftWiki);
        dom.poiLeftCard.classList.remove('hidden');
        animateProgress(dom.poiLeftProgress);
        clearTimeout(poiCardTimers.left);
        poiCardTimers.left = setTimeout(() => dom.poiLeftCard.classList.add('hidden'), durationMs);
      } else if (side === 'right') {
        dom.poiRightIcon.textContent = cat.icon;
        dom.poiRightName.textContent = title;
        dom.poiRightMeta.textContent = `${cat.en} • ${distStr}`;
        dom.poiRightSi.textContent = siPhrase;
        applyWiki(dom.poiRightWiki);
        dom.poiRightCard.classList.remove('hidden');
        animateProgress(dom.poiRightProgress);
        clearTimeout(poiCardTimers.right);
        poiCardTimers.right = setTimeout(() => dom.poiRightCard.classList.add('hidden'), durationMs);
      } else if (side === 'ahead') {
        dom.poiAheadIcon.textContent = cat.icon;
        dom.poiAheadName.textContent = title;
        dom.poiAheadMeta.textContent = `${cat.en} • ${distStr}`;
        applyWiki(dom.poiAheadWiki);
        dom.poiAheadCard.classList.remove('hidden');
        animateProgress(dom.poiAheadProgress);
        clearTimeout(poiCardTimers.ahead);
        poiCardTimers.ahead = setTimeout(() => dom.poiAheadCard.classList.add('hidden'), durationMs);
      }
    }

    async function announcePoi(poi, side, distMeters) {
      const now = Date.now();
      announcedCooldowns.set(poi.id, now);
      const { enPhrase, siPhrase, cat } = buildBilingualPoiPhrases(poi, side);

      // Show card right away, then enrich with Wikipedia 1-sentence fact if enabled & eligible
      showPoiCard(side, poi, distMeters, siPhrase, cat, '');

      let wikiFact = '';
      if (state.settings.wikiFactsEnabled) {
        wikiFact = await WikiFacts.fetchFactForPoi(poi);
        if (wikiFact) {
          showPoiCard(side, poi, distMeters, siPhrase, cat, wikiFact);
        }
      }

      VoiceEngine.speakInfo(enPhrase, siPhrase, wikiFact);
    }

    function evaluateNearbyPois(lat, lon, heading, poiList = cachedPois) {
      if (!state.tourGuideEnabled || !poiList.length) return;
      const now = Date.now();

      let bestCandidate = null;
      let bestDist = Infinity;

      for (const poi of poiList) {
        const lastTime = announcedCooldowns.get(poi.id) || 0;
        if (now - lastTime < POI_COOLDOWN_MS) continue;

        const dist = distanceMeters(lat, lon, poi.lat, poi.lon);
        if (dist > POI_ALERT_DISTANCE_M) continue;

        const poiBearing = computeBearing(lat, lon, poi.lat, poi.lon);
        const { side } = classifyRelativeDirection(poiBearing, heading);
        if (side === 'behind') continue;

        if (dist < bestDist) {
          bestDist = dist;
          bestCandidate = { poi, side, dist };
        }
      }

      if (bestCandidate) {
        announcePoi(bestCandidate.poi, bestCandidate.side, bestCandidate.dist);
      }
    }

    function updateTelemetryUI() {
      dom.speedValue.textContent = Math.round(state.speedKmh);
      dom.headingBadge.textContent = `${headingToCardinal(state.headingDeg)} ${Math.round(state.headingDeg)}°`;

      dom.gpsPill.classList.remove('status-searching', 'status-live', 'status-demo', 'status-error');
      if (state.gpsStatus === 'live') {
        dom.gpsPill.classList.add('status-live');
        dom.gpsStatusText.textContent = state.gpsAccuracy
          ? `GPS ±${Math.round(state.gpsAccuracy)}m`
          : 'GPS Live';
      } else if (state.gpsStatus === 'demo') {
        dom.gpsPill.classList.add('status-demo');
        dom.gpsStatusText.textContent = 'Demo GPS';
      } else if (state.gpsStatus === 'error') {
        dom.gpsPill.classList.add('status-error');
        dom.gpsStatusText.textContent = 'GPS Off';
      } else {
        dom.gpsPill.classList.add('status-searching');
        dom.gpsStatusText.textContent = 'GPS Wait';
      }

      SpeedMonitor.evaluate(state.speedKmh);
    }

    function handleGpsSuccess(position) {
      if (state.demoMode) return;

      const { latitude, longitude, speed, heading, accuracy } = position.coords;
      const now = Date.now();

      let computedSpeedKmh = speed != null && !Number.isNaN(speed) ? speed * 3.6 : null;
      let computedHeading = heading != null && !Number.isNaN(heading) ? heading : null;

      if (prevGpsPoint) {
        const moved = distanceMeters(prevGpsPoint.lat, prevGpsPoint.lon, latitude, longitude);
        const dtSec = Math.max(0.5, (now - prevGpsPoint.time) / 1000);
        if (computedSpeedKmh === null && moved > 1.5) {
          computedSpeedKmh = (moved / dtSec) * 3.6;
        }
        if (computedHeading === null && moved > 5) {
          computedHeading = computeBearing(prevGpsPoint.lat, prevGpsPoint.lon, latitude, longitude);
        }
      }

      if (!prevGpsPoint || distanceMeters(prevGpsPoint.lat, prevGpsPoint.lon, latitude, longitude) > 3) {
        prevGpsPoint = { lat: latitude, lon: longitude, time: now };
      }

      state.lat = latitude;
      state.lon = longitude;
      state.speedKmh = clamp(computedSpeedKmh ?? 0, 0, 220);
      if (computedHeading !== null) state.headingDeg = (computedHeading + 360) % 360;
      state.gpsAccuracy = accuracy;
      state.gpsStatus = 'live';

      updateTelemetryUI();
      TripLogger.recordPoint(latitude, longitude, state.speedKmh);
      MiniMapEngine.updatePosition(latitude, longitude, state.headingDeg, true);
      maybeQueryOverpass(latitude, longitude);
      RoadHazardEngine.evaluate(latitude, longitude, state.headingDeg);
      MyPinsEngine.evaluateProximity(latitude, longitude, state.headingDeg);
      evaluateNearbyPois(latitude, longitude, state.headingDeg);
    }

    function handleGpsError() {
      if (state.demoMode) return;
      state.gpsStatus = 'error';
      updateTelemetryUI();
    }

    function startGPS() {
      if (!('geolocation' in navigator)) {
        state.gpsStatus = 'error';
        updateTelemetryUI();
        return;
      }
      if (watchId !== null) return;
      state.gpsStatus = 'searching';
      updateTelemetryUI();
      watchId = navigator.geolocation.watchPosition(handleGpsSuccess, handleGpsError, {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 12000,
      });
    }

    function clearCooldowns() {
      announcedCooldowns.clear();
    }

    return {
      startGPS,
      evaluateNearbyPois,
      announcePoi,
      showPoiCard,
      updateTelemetryUI,
      clearCooldowns,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 15: Upgraded Curved-Route Demo Drive Mode Simulator
     (Colombo Coastal & City Route w/ Railway, Sharp Curve, Speed & Wiki POIs)
     ------------------------------------------------------------------------ */
  const DemoEngine = (() => {
    const ctx = dom.demoCanvas.getContext('2d');
    let rafId = null;
    let lastFrameTime = 0;
    let roadScroll = 0;
    let progressDistM = 0;
    let swayOffset = 0;
    let hazardAnim = null;
    let driftAnim = null;
    let manualPoiCursor = 0;

    // Realistic curved Sri Lankan Colombo route with a genuine ~68° sharp curve
    const DEMO_WAYPOINTS = [
      { lat: 6.9322, lon: 79.8440 }, // Colombo Fort
      { lat: 6.9292, lon: 79.8445 }, // Galle Face Green North
      { lat: 6.9262, lon: 79.8450 }, // Galle Face Hotel stretch
      { lat: 6.9234, lon: 79.8456 }, // Approaching Kollupitiya bend
      { lat: 6.9222, lon: 79.8482 }, // Sharp Left Turn (~68°) inland toward Slave Island / Beira
      { lat: 6.9206, lon: 79.8505 }, // Coastal/Slave Island Railway Crossing stretch
      { lat: 6.9178, lon: 79.8496 }, // Sharp Right Turn (~58°) South
      { lat: 6.9148, lon: 79.8488 }, // School zone & Bambalapitiya stretch
    ];

    // Precompute cumulative segment distances
    const routeSegments = [];
    let totalRouteLenM = 0;
    for (let i = 0; i < DEMO_WAYPOINTS.length - 1; i++) {
      const a = DEMO_WAYPOINTS[i];
      const b = DEMO_WAYPOINTS[i + 1];
      const len = distanceMeters(a.lat, a.lon, b.lat, b.lon);
      const brg = computeBearing(a.lat, a.lon, b.lat, b.lon);
      routeSegments.push({ a, b, startDist: totalRouteLenM, len, brg });
      totalRouteLenM += len;
    }

    const MOCK_RAILWAYS = [
      {
        id: 'demo_rail_1',
        name: 'Slave Island Coastal Railway Crossing',
        lat: 6.9212,
        lon: 79.8497,
      },
    ];

    const MOCK_SCHOOLS = [
      {
        id: 'demo_school_1',
        name: 'St. Thomas Prep School Zone',
        lat: 6.9162,
        lon: 79.8492,
      },
    ];

    const MOCK_CURVES = [
      {
        id: 'demo_curve_1',
        lat: 6.9234,
        lon: 79.8456,
        bIn: routeSegments[2].brg,
        bOut: routeSegments[3].brg,
        turnSigned: angleDiff(routeSegments[3].brg, routeSegments[2].brg),
        angleDeg: Math.abs(angleDiff(routeSegments[3].brg, routeSegments[2].brg)),
        direction: angleDiff(routeSegments[3].brg, routeSegments[2].brg) > 0 ? 'right' : 'left',
      },
      {
        id: 'demo_curve_2',
        lat: 6.9206,
        lon: 79.8505,
        bIn: routeSegments[4].brg,
        bOut: routeSegments[5].brg,
        turnSigned: angleDiff(routeSegments[5].brg, routeSegments[4].brg),
        angleDeg: Math.abs(angleDiff(routeSegments[5].brg, routeSegments[4].brg)),
        direction: angleDiff(routeSegments[5].brg, routeSegments[4].brg) > 0 ? 'right' : 'left',
      },
    ];

    const MOCK_POIS = [
      {
        id: 'demo_galle_face',
        name: 'Galle Face Hotel',
        nameSi: 'ගෝල් ෆේස් හෝටලය',
        category: 'hotel',
        isTourismOrHistoric: true,
        wikiTitle: 'Galle Face Hotel',
        wikiFallback: 'Founded in 1864, Galle Face Hotel is one of the oldest and most iconic heritage hotels east of the Suez.',
        lat: 6.9281,
        lon: 79.8455, // Left when heading South
      },
      {
        id: 'demo_police',
        name: 'Colombo Fort Police Station',
        nameSi: 'පොලිස් ස්ථානය',
        category: 'police',
        useGenericPhrase: true,
        lat: 6.9268,
        lon: 79.8441, // Right when heading South
      },
      {
        id: 'demo_temple',
        name: 'Gangaramaya Temple',
        nameSi: 'ගංගාරාම විහාරස්ථානය',
        category: 'temple',
        isTourismOrHistoric: true,
        wikiTitle: 'Gangaramaya Temple',
        wikiFallback: 'Gangaramaya Temple is one of the most important Buddhist temples in Colombo, blending Sri Lankan, Thai, Indian, and Chinese architecture.',
        lat: 6.9228,
        lon: 79.8473, // Left near Beira turn
      },
      {
        id: 'demo_fuel',
        name: 'Ceypetco Fuel Station',
        nameSi: 'සිපෙට්කෝ ඉන්ධන පිරවුම්හල',
        category: 'fuel',
        lat: 6.9195,
        lon: 79.8492,
      },
      {
        id: 'demo_hospital',
        name: 'Kollupitiya Medical Center',
        nameSi: 'කොල්ලුපිටිය වෛද්‍ය මධ්‍යස්ථානය',
        category: 'hospital',
        lat: 6.9171,
        lon: 79.8502,
      },
      {
        id: 'demo_restaurant',
        name: 'Ministry of Crab',
        nameSi: 'මිනිස්ට්‍රි ඔෆ් ක්‍රැබ් අවන්හල',
        category: 'restaurant',
        lat: 6.9154,
        lon: 79.8481,
      },
    ];

    function sampleRouteAt(distM) {
      let seg = routeSegments[routeSegments.length - 1];
      for (const s of routeSegments) {
        if (distM <= s.startDist + s.len) {
          seg = s;
          break;
        }
      }
      const frac = clamp((distM - seg.startDist) / Math.max(1, seg.len), 0, 1);
      const lat = seg.a.lat + (seg.b.lat - seg.a.lat) * frac;
      const lon = seg.a.lon + (seg.b.lon - seg.a.lon) * frac;
      return { lat, lon, heading: seg.brg };
    }

    function triggerSimulatedHazard() {
      hazardAnim = { progress: 0 };
      if (state.safetyEnabled) {
        setTimeout(() => {
          if (state.demoMode && state.safetyEnabled) {
            VisionEngine.triggerCrossingHazard('SIM');
          }
        }, 350);
      }
    }

    function triggerSimulatedRailway() {
      RoadHazardEngine.triggerRailwayAlert(MOCK_RAILWAYS[0], 185);
    }

    let manualCurveCursor = 0;
    function triggerSimulatedCurve() {
      const c = MOCK_CURVES[manualCurveCursor % MOCK_CURVES.length];
      manualCurveCursor++;
      const dir = c.turnSigned >= 0 ? 'right' : 'left';
      RoadHazardEngine.triggerSharpCurveAlert(c, dir, 165);
    }

    function triggerSimulatedDrift() {
      const side = Math.random() > 0.5 ? 'left' : 'right';
      driftAnim = { side, progress: 0 };
      if (state.speedKmh <= LANE_DRIFT_MIN_SPEED_KMH) {
        state.speedKmh = 48;
        dom.demoSpeedSlider.value = '48';
        dom.demoSpeedReadout.textContent = '48';
      }
      if (state.safetyEnabled) {
        setTimeout(() => {
          if (state.demoMode && state.safetyEnabled) {
            VisionEngine.triggerLaneDrift(side);
          }
        }, 320);
      }
    }

    function triggerSimulatedSpeedBreach() {
      const limit = Number(state.settings.speedLimitKmh) || 60;
      const targetSpeed = clamp(limit + 18, 45, 120);
      state.speedKmh = targetSpeed;
      dom.demoSpeedSlider.value = String(targetSpeed);
      dom.demoSpeedReadout.textContent = String(targetSpeed);
      SpeedMonitor.resetCooldown();
      TourGuideEngine.updateTelemetryUI();
    }

    function triggerNextPoiNow() {
      const poi = MOCK_POIS[manualPoiCursor % MOCK_POIS.length];
      manualPoiCursor++;
      const poiBearing = computeBearing(
        state.lat ?? DEMO_WAYPOINTS[0].lat,
        state.lon ?? DEMO_WAYPOINTS[0].lon,
        poi.lat,
        poi.lon
      );
      let { side } = classifyRelativeDirection(poiBearing, state.headingDeg);
      if (side === 'behind') {
        side = manualPoiCursor % 2 === 0 ? 'right' : 'left';
      }
      TourGuideEngine.announcePoi(poi, side, 80 + Math.round(Math.random() * 45));
    }

    function resizeDemoCanvas() {
      const w = dom.demoCanvas.clientWidth || window.innerWidth;
      const h = dom.demoCanvas.clientHeight || window.innerHeight;
      if (dom.demoCanvas.width !== w || dom.demoCanvas.height !== h) {
        dom.demoCanvas.width = w;
        dom.demoCanvas.height = h;
      }
      return { w, h };
    }

    function drawRoadScene(dtSec) {
      const { w, h } = resizeDemoCanvas();
      const horizonY = h * (state.calib.horizonPct / 100);
      const speedMs = state.speedKmh / 3.6;

      roadScroll = (roadScroll + speedMs * dtSec * 0.12) % 1;

      if (driftAnim) {
        driftAnim.progress += dtSec * 0.45;
        const dir = driftAnim.side === 'left' ? 1 : -1;
        swayOffset = Math.sin(Math.min(1, driftAnim.progress) * Math.PI) * w * 0.11 * dir;
        if (driftAnim.progress >= 1) {
          driftAnim = null;
          swayOffset = 0;
        }
      } else {
        swayOffset *= 0.9;
      }

      const vanishX = w * 0.5 + swayOffset * 0.35;

      // Sky gradient (Sri Lankan coastal twilight)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, '#040916');
      skyGrad.addColorStop(0.65, '#0c1b36');
      skyGrad.addColorStop(1, '#1c2f4f');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, horizonY + 2);

      // Coastal sunset glow
      const glow = ctx.createRadialGradient(w * 0.78, horizonY, 10, w * 0.78, horizonY, w * 0.42);
      glow.addColorStop(0, 'rgba(255, 160, 72, 0.28)');
      glow.addColorStop(1, 'rgba(255, 160, 72, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, horizonY + 10);

      // Ground
      const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      groundGrad.addColorStop(0, '#0b1220');
      groundGrad.addColorStop(1, '#070b14');
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Asphalt highway trapezoid
      const roadHalfTop = w * 0.055;
      const roadHalfBot = w * 0.46;
      const roadGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      roadGrad.addColorStop(0, '#182130');
      roadGrad.addColorStop(1, '#101622');

      ctx.fillStyle = roadGrad;
      ctx.beginPath();
      ctx.moveTo(vanishX - roadHalfTop, horizonY);
      ctx.lineTo(vanishX + roadHalfTop, horizonY);
      ctx.lineTo(w * 0.5 + roadHalfBot + swayOffset, h);
      ctx.lineTo(w * 0.5 - roadHalfBot + swayOffset, h);
      ctx.closePath();
      ctx.fill();

      // White roadside lines
      ctx.strokeStyle = 'rgba(235, 245, 255, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(vanishX - roadHalfTop * 0.9, horizonY);
      ctx.lineTo(w * 0.5 - roadHalfBot * 0.86 + swayOffset, h);
      ctx.moveTo(vanishX + roadHalfTop * 0.9, horizonY);
      ctx.lineTo(w * 0.5 + roadHalfBot * 0.86 + swayOffset, h);
      ctx.stroke();

      // Moving center dashes & streetlamps
      const segCount = 10;
      for (let i = 0; i < segCount; i++) {
        const z0 = ((i + roadScroll) % segCount) / segCount;
        const z1 = Math.min(1, z0 + 0.045);
        const p0 = z0 * z0;
        const p1 = z1 * z1;

        const y0 = horizonY + (h - horizonY) * p0;
        const y1 = horizonY + (h - horizonY) * p1;
        const x0 = vanishX + swayOffset * p0;
        const x1 = vanishX + swayOffset * p1;

        ctx.strokeStyle = `rgba(255, 196, 60, ${0.25 + p0 * 0.7})`;
        ctx.lineWidth = 1.5 + p0 * 6;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        const sideOffset = (roadHalfTop + (roadHalfBot - roadHalfTop) * p0) * 1.15;
        const poleH = 12 + p0 * 110;
        ctx.strokeStyle = `rgba(140, 175, 220, ${0.15 + p0 * 0.4})`;
        ctx.lineWidth = 1 + p0 * 2.5;
        ctx.beginPath();
        ctx.moveTo(x0 - sideOffset, y0);
        ctx.lineTo(x0 - sideOffset, y0 - poleH);
        ctx.moveTo(x0 + sideOffset, y0);
        ctx.lineTo(x0 + sideOffset, y0 - poleH);
        ctx.stroke();

        const lampR = 2 + p0 * 8;
        ctx.fillStyle = `rgba(255, 220, 140, ${0.25 + p0 * 0.65})`;
        ctx.beginPath();
        ctx.arc(x0 - sideOffset, y0 - poleH, lampR, 0, Math.PI * 2);
        ctx.arc(x0 + sideOffset, y0 - poleH, lampR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Animated Crossing Hazard Silhouette
      if (hazardAnim) {
        hazardAnim.progress += dtSec * 0.42;
        const p = hazardAnim.progress;
        const hx = w * (0.24 + p * 0.52);
        const hy = horizonY + (h - horizonY) * 0.34;
        const scale = 0.65 + Math.sin(Math.min(1, p) * Math.PI) * 0.55;

        ctx.save();
        ctx.translate(hx, hy);
        ctx.scale(scale, scale);

        ctx.fillStyle = '#ff3d5a';
        ctx.shadowColor = '#ff1744';
        ctx.shadowBlur = 18;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(-34, -46, 68, 44, 10);
        } else {
          ctx.rect(-34, -46, 68, 44);
        }
        ctx.fill();
        ctx.fillStyle = '#ff8a9f';
        ctx.fillRect(-26, -54, 52, 10);
        ctx.fillStyle = '#fff59d';
        ctx.beginPath();
        ctx.arc(28, -22, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (hazardAnim.progress >= 1) {
          hazardAnim = null;
        }
      }
    }

    function step(timestamp) {
      if (!state.demoMode) return;
      if (!lastFrameTime) lastFrameTime = timestamp;
      const dtSec = Math.min(0.1, (timestamp - lastFrameTime) / 1000);
      lastFrameTime = timestamp;

      const speedMs = state.speedKmh / 3.6;
      progressDistM += speedMs * dtSec;
      if (progressDistM > totalRouteLenM) {
        progressDistM = 0;
        TourGuideEngine.clearCooldowns();
        RoadHazardEngine.clearCooldowns();
        MiniMapEngine.clearTrail();
      }

      const sample = sampleRouteAt(progressDistM);
      // Smoothly interpolate vehicle heading for natural Heading-Up map rotation
      const hDiff = angleDiff(sample.heading, state.headingDeg);
      state.headingDeg = (state.headingDeg + hDiff * Math.min(1, dtSec * 3.5) + 360) % 360;
      state.lat = sample.lat;
      state.lon = sample.lon;
      state.gpsStatus = 'demo';

      dom.demoCoords.textContent = `${sample.lat.toFixed(4)}, ${sample.lon.toFixed(4)}`;
      TourGuideEngine.updateTelemetryUI();
      TripLogger.recordPoint(sample.lat, sample.lon, state.speedKmh);
      MiniMapEngine.updatePosition(sample.lat, sample.lon, state.headingDeg, true);
      RoadHazardEngine.evaluate(sample.lat, sample.lon, state.headingDeg);
      MyPinsEngine.evaluateProximity(sample.lat, sample.lon, state.headingDeg);
      TourGuideEngine.evaluateNearbyPois(sample.lat, sample.lon, state.headingDeg, MOCK_POIS);

      drawRoadScene(dtSec);
      rafId = requestAnimationFrame(step);
    }

    function start() {
      state.demoMode = true;
      progressDistM = 0;
      lastFrameTime = 0;
      state.speedKmh = Number(dom.demoSpeedSlider.value) || 48;
      dom.demoSpeedReadout.textContent = String(state.speedKmh);
      state.headingDeg = routeSegments[0].brg;
      state.lat = DEMO_WAYPOINTS[0].lat;
      state.lon = DEMO_WAYPOINTS[0].lon;
      state.gpsStatus = 'demo';

      TourGuideEngine.clearCooldowns();
      RoadHazardEngine.clearCooldowns();
      MiniMapEngine.clearTrail();

      // Populate Mini-Map & Hazard Engine with Demo Sri Lankan POIs, Railway, School & Sharp Curves
      MiniMapEngine.renderPois(MOCK_POIS);
      RoadHazardEngine.setHazardData({
        railways: MOCK_RAILWAYS,
        schools: MOCK_SCHOOLS,
        explicitCurves: MOCK_CURVES,
      });
      MiniMapEngine.updatePosition(state.lat, state.lon, state.headingDeg, true);

      dom.cameraPlaceholder.classList.add('hidden');
      dom.demoCanvas.classList.remove('hidden');
      dom.demoToolbar.classList.remove('hidden');
      dom.app.classList.add('demo-active');
      dom.btnDemoMode.classList.add('demo-on');
      dom.btnDemoMode.setAttribute('aria-pressed', 'true');

      VisionEngine.resetBaselines();
      WakeLockManager.request();

      showToast('Demo Drive Active • Colombo Coastal Route (Auto + Manual Triggers Ready)', 3, 4200);
      rafId = requestAnimationFrame(step);
    }

    function stop() {
      state.demoMode = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      hazardAnim = null;
      driftAnim = null;

      dom.demoCanvas.classList.add('hidden');
      dom.demoToolbar.classList.add('hidden');
      dom.app.classList.remove('demo-active');
      dom.btnDemoMode.classList.remove('demo-on');
      dom.btnDemoMode.setAttribute('aria-pressed', 'false');

      if (!state.cameraActive) {
        dom.cameraPlaceholder.classList.remove('hidden');
        state.speedKmh = 0;
        state.gpsStatus = 'searching';
      }
      TourGuideEngine.updateTelemetryUI();
    }

    return {
      start,
      stop,
      triggerSimulatedHazard,
      triggerSimulatedRailway,
      triggerSimulatedCurve,
      triggerSimulatedDrift,
      triggerSimulatedSpeedBreach,
      triggerNextPoiNow,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 16: Camera Stream Controller (Rear Road / Front Driver Monitor)
     ------------------------------------------------------------------------ */
  const CameraController = (() => {
    async function startCamera(facing = state.facingMode) {
      stopCamera();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        dom.initStatusMsg.textContent = 'Camera API unavailable (HTTPS required). Try Demo Drive Mode!';
        showToast('Camera requires HTTPS — use Demo Drive Mode indoors', 1, 4500);
        return false;
      }

      const primaryConstraints = {
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      };

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
        } catch (_) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        state.cameraStream = stream;
        state.cameraActive = true;
        state.facingMode = facing;

        dom.cameraVideo.srcObject = stream;
        dom.cameraVideo.classList.toggle('mirrored', facing === 'user');
        await dom.cameraVideo.play().catch(() => {});

        dom.cameraPlaceholder.classList.add('hidden');
        if (state.demoMode) {
          DemoEngine.stop();
        }

        VisionEngine.resetBaselines();
        updateCameraModeUI();
        DriverMonitorAI.syncMode();
        WakeLockManager.request();
        TourGuideEngine.startGPS();
        return true;
      } catch (err) {
        dom.initStatusMsg.textContent = `Camera permission denied (${err.name}). Launch Demo Drive Mode instead.`;
        showToast('Camera access denied — try Demo Drive Mode', 1, 4000);
        return false;
      }
    }

    function stopCamera() {
      if (state.cameraStream) {
        state.cameraStream.getTracks().forEach((t) => t.stop());
        state.cameraStream = null;
      }
      state.cameraActive = false;
      dom.cameraVideo.srcObject = null;
      DriverMonitorAI.syncMode();
    }

    function updateCameraModeUI() {
      const isDriver = state.facingMode === 'user';
      dom.cameraModeIcon.textContent = isDriver ? '🧑' : '🚗';
      dom.cameraModeLabel.textContent = isDriver ? 'Driver' : 'Road';
      dom.btnCameraMode.classList.toggle('driver-active', isDriver);
    }

    async function toggleCameraMode() {
      const nextFacing = state.facingMode === 'environment' ? 'user' : 'environment';
      state.facingMode = nextFacing;
      updateCameraModeUI();
      VisionEngine.resetBaselines();

      if (state.cameraActive) {
        const wasRecording = state.isRecording;
        if (wasRecording) DashcamRecorder.stop();
        await startCamera(nextFacing);
        if (wasRecording) DashcamRecorder.start();
      } else {
        DriverMonitorAI.syncMode();
        showToast(
          nextFacing === 'user'
            ? 'Switched to Driver Monitor Mode (Front Camera)'
            : 'Switched to Road View Mode (Rear Camera)',
          3,
          3000
        );
      }
    }

    return { startCamera, stopCamera, toggleCameraMode, updateCameraModeUI };
  })();

  /* ------------------------------------------------------------------------
     Settings, Calibration & UI Event Bindings
     ------------------------------------------------------------------------ */
  function syncCalibrationInputs() {
    dom.calibHorizon.value = state.calib.horizonPct;
    dom.calibHorizonVal.textContent = `${state.calib.horizonPct}%`;

    dom.calibWidth.value = state.calib.widthPct;
    dom.calibWidthVal.textContent = `${state.calib.widthPct}%`;

    dom.calibOffset.value = state.calib.offsetPct;
    dom.calibOffsetVal.textContent = `${state.calib.offsetPct}%`;

    dom.calibSensitivity.value = state.calib.sensitivity;
    dom.calibSensitivityVal.textContent = ['', 'Low', 'Med', 'High'][state.calib.sensitivity] || 'Med';
  }

  function syncSettingsInputs() {
    SpeedMonitor.syncUI();
    dom.settingWikiEnabled.checked = state.settings.wikiFactsEnabled;
    dom.settingImpactEnabled.checked = state.settings.impactLockEnabled;
    dom.settingFuelEconomy.value = state.settings.fuelEconomyKmL;
    dom.settingFuelPrice.value = state.settings.fuelPriceLkr;
    TripLogger.updateUI();
  }

  function openSettingsModal() {
    const isHidden = dom.settingsModal.classList.contains('hidden');
    closeAllModals(isHidden ? dom.settingsModal : null);
    dom.settingsModal.classList.toggle('hidden', !isHidden);
    dom.btnSettings.classList.toggle('active', isHidden);
    if (isHidden) {
      MyPinsEngine.renderPinsUI();
    }
  }

  function bindEvents() {
    // Initial overlay buttons
    dom.btnInitCamera.addEventListener('click', () => {
      CameraController.startCamera(state.facingMode);
    });

    dom.btnQuickDemo.addEventListener('click', () => {
      DemoEngine.start();
    });

    // Top bar controls
    dom.speedLimitBadge.addEventListener('click', () => {
      closeAllModals(dom.settingsModal);
      dom.settingsModal.classList.remove('hidden');
      dom.btnSettings.classList.add('active');
      dom.settingSpeedLimit.focus();
    });

    dom.btnTripPanel.addEventListener('click', () => {
      const isHidden = dom.tripModal.classList.contains('hidden');
      closeAllModals(isHidden ? dom.tripModal : null);
      dom.tripModal.classList.toggle('hidden', !isHidden);
      if (isHidden) TripLogger.updateUI();
    });

    dom.btnCloseTrip.addEventListener('click', () => {
      dom.tripModal.classList.add('hidden');
    });

    dom.btnCameraMode.addEventListener('click', () => {
      CameraController.toggleCameraMode();
    });

    dom.btnCalibrate.addEventListener('click', () => {
      const isHidden = dom.calibrationPanel.classList.contains('hidden');
      closeAllModals(isHidden ? dom.calibrationPanel : null);
      dom.calibrationPanel.classList.toggle('hidden', !isHidden);
      dom.btnCalibrate.classList.toggle('active', isHidden);
    });

    dom.btnCloseCalib.addEventListener('click', () => {
      dom.calibrationPanel.classList.add('hidden');
      dom.btnCalibrate.classList.remove('active');
    });

    dom.btnMirrorHud.addEventListener('click', () => {
      state.mirrorHudMode = !state.mirrorHudMode;
      dom.app.classList.toggle('mirror-hud', state.mirrorHudMode);
      dom.btnMirrorHud.classList.toggle('active', state.mirrorHudMode);
      showToast(
        state.mirrorHudMode
          ? 'Windshield Reflection HUD On (Mirrored for Night Projection)'
          : 'Standard HUD Orientation Restored',
        3,
        2600
      );
    });

    dom.btnSettings.addEventListener('click', openSettingsModal);

    dom.btnCloseSettings.addEventListener('click', () => {
      dom.settingsModal.classList.add('hidden');
      dom.btnSettings.classList.remove('active');
    });

    dom.btnOpenTripFromSettings.addEventListener('click', () => {
      closeAllModals(dom.tripModal);
      dom.tripModal.classList.remove('hidden');
      TripLogger.updateUI();
    });

    dom.btnClipsDrawer.addEventListener('click', async () => {
      const isHidden = dom.clipsModal.classList.contains('hidden');
      closeAllModals(isHidden ? dom.clipsModal : null);
      if (isHidden) await ClipStore.refreshClipsUI();
      dom.clipsModal.classList.toggle('hidden', !isHidden);
    });

    dom.btnCloseClips.addEventListener('click', () => {
      dom.clipsModal.classList.add('hidden');
    });

    // Language Switcher: SI+EN -> SI -> EN
    dom.btnLanguage.addEventListener('click', () => {
      const order = ['both', 'si', 'en'];
      const labels = { both: 'SI+EN', si: 'සිංහල', en: 'EN' };
      const idx = (order.indexOf(state.langMode) + 1) % order.length;
      state.langMode = order[idx];
      dom.langLabel.textContent = labels[state.langMode];
      showToast(`Voice Language: ${labels[state.langMode]}`, 3, 2200);
    });

    // Dark HUD Battery-Saver Toggle
    dom.btnDarkHud.addEventListener('click', () => {
      state.darkHudMode = !state.darkHudMode;
      dom.darkHudVeil.classList.toggle('hidden', !state.darkHudMode);
      dom.app.classList.toggle('dark-hud-mode', state.darkHudMode);
      dom.btnDarkHud.classList.toggle('active', state.darkHudMode);
      dom.darkHudIcon.textContent = state.darkHudMode ? '🖤' : '🌙';
      showToast(
        state.darkHudMode ? 'Dark HUD Battery-Saver On (Vision & REC active)' : 'Live Video HUD Restored',
        3,
        2400
      );
    });

    // Mini-Map Controls
    dom.btnMapOrientation.addEventListener('click', () => MiniMapEngine.toggleOrientation());
    dom.btnMapExpand.addEventListener('click', () => MiniMapEngine.toggleExpand());
    dom.btnMapToggle.addEventListener('click', () => MiniMapEngine.setCollapsed(true));
    dom.btnMapRestore.addEventListener('click', () => MiniMapEngine.setCollapsed(false));

    // Thumb-Friendly "Pin Spot" HUD Button & Quick Tag Popover
    dom.btnPinSpot.addEventListener('click', () => {
      const isHidden = dom.pinPopover.classList.contains('hidden');
      closeAllModals(isHidden ? dom.pinPopover : null);
      dom.pinPopover.classList.toggle('hidden', !isHidden);
    });

    dom.btnClosePinPop.addEventListener('click', () => {
      dom.pinPopover.classList.add('hidden');
    });

    dom.pinPopover.querySelectorAll('.pin-tag-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tag = btn.dataset.pinTag;
        const note = dom.pinNoteInput.value || '';
        const saved = MyPinsEngine.addPin(tag, note);
        if (saved) {
          dom.pinNoteInput.value = '';
          dom.pinPopover.classList.add('hidden');
        }
      });
    });

    // Settings Controls
    dom.settingSpeedAlertEnabled.addEventListener('change', (e) => {
      state.settings.speedAlertEnabled = e.target.checked;
      saveSettings();
      SpeedMonitor.syncUI();
      SpeedMonitor.evaluate(state.speedKmh);
    });

    dom.speedPresetChips.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.speedLimitKmh = Number(btn.dataset.speed);
        saveSettings();
        SpeedMonitor.syncUI();
        SpeedMonitor.resetCooldown();
        SpeedMonitor.evaluate(state.speedKmh);
        showToast(`Speed Limit set to ${state.settings.speedLimitKmh} km/h`, 3, 2200);
      });
    });

    dom.settingSpeedLimit.addEventListener('change', (e) => {
      const val = clamp(Number(e.target.value) || 60, 20, 160);
      state.settings.speedLimitKmh = val;
      saveSettings();
      SpeedMonitor.syncUI();
      SpeedMonitor.resetCooldown();
      SpeedMonitor.evaluate(state.speedKmh);
    });

    dom.settingWikiEnabled.addEventListener('change', (e) => {
      state.settings.wikiFactsEnabled = e.target.checked;
      saveSettings();
      showToast(
        state.settings.wikiFactsEnabled ? 'Wikipedia Audio Facts Enabled' : 'Wikipedia Audio Facts Disabled',
        3,
        2200
      );
    });

    dom.settingImpactEnabled.addEventListener('change', (e) => {
      state.settings.impactLockEnabled = e.target.checked;
      saveSettings();
    });

    dom.btnEnableMotion.addEventListener('click', () => {
      ImpactDetector.requestPermission();
    });

    dom.btnTestImpact.addEventListener('click', () => {
      ImpactDetector.triggerImpactLock(2.4, true);
    });

    dom.settingFuelEconomy.addEventListener('change', (e) => {
      state.settings.fuelEconomyKmL = clamp(Number(e.target.value) || 12, 3, 45);
      saveSettings();
      TripLogger.updateUI();
    });

    dom.settingFuelPrice.addEventListener('change', (e) => {
      state.settings.fuelPriceLkr = clamp(Number(e.target.value) || 340, 50, 2000);
      saveSettings();
      TripLogger.updateUI();
    });

    // Trip Actions
    dom.btnDownloadGpx.addEventListener('click', () => TripLogger.exportGPX());
    dom.btnResetTrip.addEventListener('click', () => TripLogger.reset());

    // Lane Calibration Sliders
    dom.calibHorizon.addEventListener('input', (e) => {
      state.calib.horizonPct = Number(e.target.value);
      syncCalibrationInputs();
      saveCalibration();
    });
    dom.calibWidth.addEventListener('input', (e) => {
      state.calib.widthPct = Number(e.target.value);
      syncCalibrationInputs();
      saveCalibration();
    });
    dom.calibOffset.addEventListener('input', (e) => {
      state.calib.offsetPct = Number(e.target.value);
      syncCalibrationInputs();
      saveCalibration();
    });
    dom.calibSensitivity.addEventListener('input', (e) => {
      state.calib.sensitivity = Number(e.target.value);
      syncCalibrationInputs();
      saveCalibration();
    });
    dom.btnResetCalib.addEventListener('click', () => {
      state.calib = { ...DEFAULT_CALIB };
      syncCalibrationInputs();
      saveCalibration();
      showToast('Lane guides reset to default', 3, 2000);
    });

    // Bottom Control Dock
    dom.btnRec.addEventListener('click', () => {
      if (state.isRecording) {
        DashcamRecorder.stop();
        showToast('Loop recording stopped & clip buffered', 3, 2600);
      } else {
        DashcamRecorder.start();
      }
    });

    dom.btnSaveClip.addEventListener('click', () => {
      DashcamRecorder.lockAndSaveClip();
    });

    dom.btnSafety.addEventListener('click', () => {
      state.safetyEnabled = !state.safetyEnabled;
      dom.btnSafety.classList.toggle('active', state.safetyEnabled);
      dom.btnSafety.setAttribute('aria-pressed', String(state.safetyEnabled));
      dom.btnSafety.querySelector('.dock-label').textContent = state.safetyEnabled ? 'Safety On' : 'Safety Off';
      VisionEngine.resetBaselines();
      DriverMonitorAI.syncMode();
      showToast(state.safetyEnabled ? 'AI Vision & Road Hazards Enabled' : 'Safety Alerts Paused', 3, 2400);
    });

    dom.btnTourGuide.addEventListener('click', () => {
      state.tourGuideEnabled = !state.tourGuideEnabled;
      dom.btnTourGuide.classList.toggle('active', state.tourGuideEnabled);
      dom.btnTourGuide.setAttribute('aria-pressed', String(state.tourGuideEnabled));
      dom.btnTourGuide.querySelector('.dock-label').textContent = state.tourGuideEnabled ? 'Tour On' : 'Tour Off';
      showToast(state.tourGuideEnabled ? 'GPS Tour Guide Enabled' : 'GPS Tour Guide Paused', 3, 2400);
    });

    dom.btnMute.addEventListener('click', () => {
      state.muted = !state.muted;
      dom.btnMute.classList.toggle('muted', state.muted);
      dom.btnMute.setAttribute('aria-pressed', String(state.muted));
      dom.muteIcon.textContent = state.muted ? '🔇' : '🔊';
      dom.muteLabel.textContent = state.muted ? 'Muted' : 'Voice On';
      if (state.muted) VoiceEngine.cancelAll();
      showToast(state.muted ? 'Voice Alerts Muted' : 'Bilingual Voice Alerts Active', 3, 2200);
    });

    dom.btnDemoMode.addEventListener('click', () => {
      if (state.demoMode) {
        DemoEngine.stop();
      } else {
        DemoEngine.start();
      }
    });

    // Demo Toolbar Manual Trigger Controls
    dom.btnDemoHazard.addEventListener('click', () => DemoEngine.triggerSimulatedHazard());
    dom.btnDemoRail.addEventListener('click', () => DemoEngine.triggerSimulatedRailway());
    dom.btnDemoCurve.addEventListener('click', () => DemoEngine.triggerSimulatedCurve());
    dom.btnDemoDrift.addEventListener('click', () => DemoEngine.triggerSimulatedDrift());
    dom.btnDemoSpeed.addEventListener('click', () => DemoEngine.triggerSimulatedSpeedBreach());
    dom.btnDemoPoi.addEventListener('click', () => DemoEngine.triggerNextPoiNow());

    dom.demoSpeedSlider.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      state.speedKmh = v;
      dom.demoSpeedReadout.textContent = String(v);
      TourGuideEngine.updateTelemetryUI();
    });
  }

  /* ------------------------------------------------------------------------
     PWA Service Worker Registration & Bootstrapping
     ------------------------------------------------------------------------ */
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
          // Service worker requires HTTPS or localhost
        });
      });
    }
  }

  function init() {
    syncCalibrationInputs();
    syncSettingsInputs();
    bindEvents();
    MiniMapEngine.init();
    MyPinsEngine.init();
    ImpactDetector.init();
    ClipStore.refreshClipsUI();
    HudRenderer.start();
    VisionEngine.start();
    TourGuideEngine.updateTelemetryUI();
    registerServiceWorker();
  }

  init();
})();
