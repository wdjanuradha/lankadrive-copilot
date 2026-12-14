/* ==========================================================================
   LankaDrive AI — Smart Dashcam & Co-Pilot
   Pure Vanilla JS PWA — Zero Build Step
   Modules:
     1. IndexedDB 3-Minute Loop Dashcam (MediaRecorder API)
     2. Lightweight 4 FPS Canvas Vision Safety Engine + Driver Monitor
     3. Real-Time GPS & OpenStreetMap Overpass Left/Right Tour Guide
     4. Bilingual Priority Voice Engine (Sinhala si-LK & English en-US)
     5. Screen Wake Lock, Lane Calibration & Indoor Demo Drive Simulator
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     Constants & Configuration
     ------------------------------------------------------------------------ */
  const LOOP_DURATION_MS = 180000;        // 3 minutes per loop chunk
  const MAX_LOOP_CLIPS = 3;               // Auto-keep latest 3 clips
  const VISION_INTERVAL_MS = 250;         // Strictly 4 FPS to avoid overheating
  const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
  const OVERPASS_RADIUS_M = 400;          // 400m POI search radius
  const OVERPASS_MIN_MOVE_M = 250;        // Re-query after 250m movement
  const OVERPASS_MIN_INTERVAL_MS = 30000; // Minimum 30s between Overpass fetches
  const POI_ALERT_DISTANCE_M = 150;       // Trigger alert within 150m
  const POI_COOLDOWN_MS = 600000;         // 10-minute cooldown per place
  const LANE_DRIFT_MIN_SPEED_KMH = 30;    // Active when speed > 30 km/h
  const CALIB_STORAGE_KEY = 'lankadrive_lane_calib_v1';

  const DEFAULT_CALIB = {
    horizonPct: 56,
    widthPct: 68,
    offsetPct: 0,
    sensitivity: 2, // 1 = Low, 2 = Med, 3 = High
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
    demoMode: false,
    langMode: 'both', // 'both' | 'si' | 'en'

    // Telemetry
    lat: null,
    lon: null,
    speedKmh: 0,
    headingDeg: 0,
    gpsAccuracy: null,
    gpsStatus: 'searching', // 'searching' | 'live' | 'demo' | 'error'

    // Lane Calibration
    calib: loadCalibration(),

    // Active Visual Alert States (for HUD Canvas rendering)
    activeHazardUntil: 0,
    activeLaneDriftSide: null, // 'left' | 'right' | null
    activeLaneDriftUntil: 0,
    activeDrowsyUntil: 0,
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
    darkHudVeil: document.getElementById('darkHudVeil'),
    cameraPlaceholder: document.getElementById('cameraPlaceholder'),
    initStatusMsg: document.getElementById('initStatusMsg'),

    // Top bar
    speedValue: document.getElementById('speedValue'),
    headingBadge: document.getElementById('headingBadge'),
    btnClipsDrawer: document.getElementById('btnClipsDrawer'),
    recTimer: document.getElementById('recTimer'),
    clipCountBadge: document.getElementById('clipCountBadge'),
    gpsPill: document.getElementById('gpsPill'),
    gpsStatusText: document.getElementById('gpsStatusText'),
    wakeLockBadge: document.getElementById('wakeLockBadge'),
    btnCameraMode: document.getElementById('btnCameraMode'),
    cameraModeIcon: document.getElementById('cameraModeIcon'),
    cameraModeLabel: document.getElementById('cameraModeLabel'),
    btnCalibrate: document.getElementById('btnCalibrate'),
    btnLanguage: document.getElementById('btnLanguage'),
    langLabel: document.getElementById('langLabel'),
    btnDarkHud: document.getElementById('btnDarkHud'),
    darkHudIcon: document.getElementById('darkHudIcon'),

    // Banners & Cards
    safetyBanner: document.getElementById('safetyBanner'),
    safetyIcon: document.getElementById('safetyIcon'),
    safetyTitle: document.getElementById('safetyTitle'),
    safetySubtitle: document.getElementById('safetySubtitle'),

    poiLeftCard: document.getElementById('poiLeftCard'),
    poiLeftIcon: document.getElementById('poiLeftIcon'),
    poiLeftName: document.getElementById('poiLeftName'),
    poiLeftMeta: document.getElementById('poiLeftMeta'),
    poiLeftSi: document.getElementById('poiLeftSi'),
    poiLeftProgress: document.getElementById('poiLeftProgress'),

    poiRightCard: document.getElementById('poiRightCard'),
    poiRightIcon: document.getElementById('poiRightIcon'),
    poiRightName: document.getElementById('poiRightName'),
    poiRightMeta: document.getElementById('poiRightMeta'),
    poiRightSi: document.getElementById('poiRightSi'),
    poiRightProgress: document.getElementById('poiRightProgress'),

    poiAheadCard: document.getElementById('poiAheadCard'),
    poiAheadIcon: document.getElementById('poiAheadIcon'),
    poiAheadName: document.getElementById('poiAheadName'),
    poiAheadMeta: document.getElementById('poiAheadMeta'),
    poiAheadProgress: document.getElementById('poiAheadProgress'),

    voiceToast: document.getElementById('voiceToast'),
    voicePriorityDot: document.getElementById('voicePriorityDot'),
    voiceToastText: document.getElementById('voiceToastText'),

    // Demo Toolbar
    demoToolbar: document.getElementById('demoToolbar'),
    demoCoords: document.getElementById('demoCoords'),
    btnDemoHazard: document.getElementById('btnDemoHazard'),
    btnDemoDrift: document.getElementById('btnDemoDrift'),
    btnDemoPoi: document.getElementById('btnDemoPoi'),
    demoSpeedSlider: document.getElementById('demoSpeedSlider'),

    // Panels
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

    clipsModal: document.getElementById('clipsModal'),
    btnCloseClips: document.getElementById('btnCloseClips'),
    clipsList: document.getElementById('clipsList'),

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
  function loadCalibration() {
    try {
      const raw = localStorage.getItem(CALIB_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_CALIB, ...JSON.parse(raw) };
      }
    } catch (_) { /* ignore */ }
    return { ...DEFAULT_CALIB };
  }

  function saveCalibration() {
    try {
      localStorage.setItem(CALIB_STORAGE_KEY, JSON.stringify(state.calib));
    } catch (_) { /* ignore */ }
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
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
   *   AHEAD : -15° to 15°
   *   RIGHT : 15° to 135°
   */
  function classifyRelativeDirection(poiBearing, carHeading) {
    const diff = (poiBearing - carHeading + 540) % 360 - 180;
    if (diff >= -135 && diff < -15) return { side: 'left', diff };
    if (diff > 15 && diff <= 135) return { side: 'right', diff };
    if (diff >= -15 && diff <= 15) return { side: 'ahead', diff };
    return { side: 'behind', diff };
  }

  /* ------------------------------------------------------------------------
     UI Toast & Banner Helpers
     ------------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(text, priority = 2, durationMs = 4200) {
    dom.voiceToastText.textContent = text;
    dom.voicePriorityDot.classList.toggle('priority-1', priority === 1);
    dom.voiceToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.voiceToast.classList.add('hidden');
    }, durationMs);
  }

  let safetyBannerTimer = null;
  function showSafetyBanner({ icon, title, subtitle, level = 'danger', durationMs = 3600 }) {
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

  /* ------------------------------------------------------------------------
     Module 1: Screen Wake Lock Manager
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
      } catch (_) {
        // Wake lock can fail if page not visible or unsupported
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (state.cameraActive || state.demoMode || state.isRecording)) {
        request();
      }
    });

    return { request };
  })();

  /* ------------------------------------------------------------------------
     Module 2: IndexedDB 3-Clip Loop Store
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
      const db = await openDB();
      if (!db) {
        memoryFallback.unshift({ ...clipRecord, id: Date.now() });
        memoryFallback = memoryFallback.slice(0, MAX_LOOP_CLIPS);
        await refreshClipsUI();
        return;
      }

      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).add(clipRecord);
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });

      // Prune to latest MAX_LOOP_CLIPS (3)
      const all = await getClips();
      if (all.length > MAX_LOOP_CLIPS) {
        const toDelete = all.slice(MAX_LOOP_CLIPS);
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

    function triggerDownload(blob, mimeType, createdAt = Date.now()) {
      const ext = mimeType && mimeType.includes('mp4') ? 'mp4' : 'webm';
      const filename = `LankaDrive_${formatTimestampFilename(new Date(createdAt))}.${ext}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      showToast(`Saved ${filename} (${formatBytes(blob.size)})`, 2, 4000);
    }

    async function refreshClipsUI() {
      const clips = await getClips();
      dom.clipCountBadge.textContent = `${clips.length}/${MAX_LOOP_CLIPS}`;

      if (!clips.length) {
        dom.clipsList.innerHTML =
          '<div class="empty-clips">No clips recorded yet. Press REC to start 3-minute loop recording.</div>';
        return;
      }

      dom.clipsList.innerHTML = '';
      clips.forEach((clip, index) => {
        const row = document.createElement('div');
        row.className = 'clip-item';
        const dt = new Date(clip.createdAt);
        const timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        row.innerHTML = `
          <div class="clip-meta">
            <div class="clip-title">Clip #${clips.length - index} • ${timeStr}</div>
            <div class="clip-sub">${formatDuration(clip.durationSec || 0)} • ${formatBytes(clip.blob?.size || 0)}</div>
          </div>
          <button class="clip-dl-btn">Download</button>
        `;
        row.querySelector('.clip-dl-btn').addEventListener('click', () => {
          triggerDownload(clip.blob, clip.mimeType, clip.createdAt);
        });
        dom.clipsList.appendChild(row);
      });
    }

    return { saveClip, getClips, triggerDownload, refreshClipsUI };
  })();

  /* ------------------------------------------------------------------------
     Module 3: Loop-Recording Dashcam (MediaRecorder API)
     ------------------------------------------------------------------------ */
  const DashcamRecorder = (() => {
    let mediaRecorder = null;
    let currentChunks = [];
    let segmentStartTime = 0;
    let loopRotateTimer = null;
    let uiTimerInterval = null;
    let activeMimeType = 'video/webm';
    let pendingSaveDownload = false;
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

    function getActiveStream() {
      if (state.cameraStream && state.cameraActive) {
        return state.cameraStream;
      }
      if (state.demoMode && typeof dom.demoCanvas.captureStream === 'function') {
        return dom.demoCanvas.captureStream(24);
      }
      return null;
    }

    function startSegment() {
      const stream = getActiveStream();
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
      activeMimeType = pickMimeType();
      const options = activeMimeType
        ? { mimeType: activeMimeType, videoBitsPerSecond: 2200000 }
        : { videoBitsPerSecond: 2200000 };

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
        const shouldRestart = restartAfterStop && state.isRecording;
        const chunksSnapshot = currentChunks;
        pendingSaveDownload = false;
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
          });
          if (shouldDownload) {
            ClipStore.triggerDownload(blob, mime, createdAt);
          }
        }

        if (shouldRestart && state.isRecording) {
          startSegment();
        }
      };

      mediaRecorder.start(2000); // 2s timeslice ensures immediate chunk availability

      // Rotate every 3 minutes (180,000 ms)
      clearTimeout(loopRotateTimer);
      loopRotateTimer = setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          restartAfterStop = true;
          mediaRecorder.stop();
        }
      }, LOOP_DURATION_MS);
    }

    function start() {
      const stream = getActiveStream();
      if (!stream) {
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

      showToast('Loop REC started (3-min segments, auto-keep 3 clips)', 2, 3000);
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
      }
    }

    async function lockAndSaveClip() {
      if (state.isRecording && mediaRecorder && mediaRecorder.state === 'recording') {
        // Flush current clip for a clean downloadable file & immediately begin next loop chunk
        pendingSaveDownload = true;
        restartAfterStop = true;
        mediaRecorder.stop();
        return;
      }

      // Otherwise download the latest buffered clip in IndexedDB
      const clips = await ClipStore.getClips();
      if (clips.length > 0) {
        ClipStore.triggerDownload(clips[0].blob, clips[0].mimeType, clips[0].createdAt);
      } else {
        showToast('No clip in buffer yet — tap REC to start recording', 2, 3500);
      }
    }

    return { start, stop, lockAndSaveClip };
  })();

  /* ------------------------------------------------------------------------
     Module 4: Bilingual Priority Voice Engine (Sinhala si-LK & English en-US)
     ------------------------------------------------------------------------ */
  const VoiceEngine = (() => {
    const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
    let voices = [];
    let activePriority = 0; // 0 = idle, 1 = Safety, 2 = Tour Guide
    let p2Queue = [];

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

    function buildUtterances(enText, siText) {
      const list = [];
      if ((state.langMode === 'en' || state.langMode === 'both') && enText) {
        list.push({ text: enText, lang: 'en-US' });
      }
      if ((state.langMode === 'si' || state.langMode === 'both') && siText) {
        list.push({ text: siText, lang: 'si-LK' });
      }
      return list;
    }

    function speakSequence(items, priority, onDone) {
      if (!synth || state.muted || !items.length) {
        if (onDone) onDone();
        return;
      }

      let index = 0;
      function next() {
        if (state.muted || index >= items.length) {
          if (onDone) onDone();
          return;
        }
        // If this is Priority 2 and a Priority 1 alert preempted us, abort
        if (priority === 2 && activePriority === 1) {
          return;
        }

        const entry = items[index++];
        const utter = new SpeechSynthesisUtterance(entry.text);
        utter.lang = entry.lang;
        utter.rate = priority === 1 ? 1.08 : 1.0;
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

    /**
     * Priority 1 (Safety): Immediately interrupts Tour Guide & clears queue.
     */
    function speakSafety(enText, siText) {
      const displayLine =
        state.langMode === 'si'
          ? siText
          : state.langMode === 'en'
            ? enText
            : `${enText}  •  ${siText}`;
      showToast(displayLine, 1, 4500);

      if (state.muted || !synth) return;

      p2Queue = [];
      activePriority = 1;
      try {
        synth.cancel();
      } catch (_) { /* ignore */ }

      const items = buildUtterances(enText, siText);
      speakSequence(items, 1, () => {
        activePriority = 0;
      });
    }

    /**
     * Priority 2 (Tour Guide POI): Queued; never interrupts Priority 1.
     */
    function speakTourGuide(enText, siText) {
      const displayLine =
        state.langMode === 'si'
          ? siText
          : state.langMode === 'en'
            ? enText
            : `${enText}  •  ${siText}`;
      showToast(displayLine, 2, 5200);

      if (state.muted || !synth) return;
      if (activePriority === 1) return; // Safety takes precedence

      const items = buildUtterances(enText, siText);
      if (activePriority === 2) {
        if (p2Queue.length < 2) p2Queue.push(items);
        return;
      }

      const runNextP2 = (batch) => {
        activePriority = 2;
        speakSequence(batch, 2, () => {
          if (activePriority !== 2) return;
          if (p2Queue.length > 0) {
            runNextP2(p2Queue.shift());
          } else {
            activePriority = 0;
          }
        });
      };

      runNextP2(items);
    }

    function cancelAll() {
      p2Queue = [];
      activePriority = 0;
      if (synth) {
        try { synth.cancel(); } catch (_) { /* ignore */ }
      }
    }

    return { speakSafety, speakTourGuide, cancelAll };
  })();

  /* ------------------------------------------------------------------------
     Module 5: Lightweight AI / Vision Safety Engine (4 FPS Canvas Analysis)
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

    // Cooldowns & rolling baselines
    let lastHazardAlert = 0;
    let lastLaneAlert = 0;
    let lastDrowsyAlert = 0;

    let leftEdgeBaseline = 18;
    let rightEdgeBaseline = 18;
    let leftDriftFrames = 0;
    let rightDriftFrames = 0;

    // Driver Monitor tracking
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

      showSafetyBanner({
        icon: '⚠️',
        title: sourceTag ? `HAZARD AHEAD (${sourceTag})` : 'HAZARD AHEAD',
        subtitle: 'Caution! Object or person ahead. • අවධානයෙන්! ඉදිරියෙන් බාධකයක් තිබෙනවා.',
        level: 'danger',
        durationMs: 3600,
      });

      VoiceEngine.speakSafety(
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

      VoiceEngine.speakSafety(
        'Lane departure warning.',
        'වාහනය මංතීරුවෙන් පිටතට යනවා.'
      );
    }

    function triggerDrowsinessAlert() {
      const now = Date.now();
      if (now - lastDrowsyAlert < 7000) return;
      lastDrowsyAlert = now;
      state.activeDrowsyUntil = now + 4000;

      showSafetyBanner({
        icon: '😴',
        title: 'DRIVER DROWSINESS ALERT',
        subtitle: 'Stay alert! Head nod / fatigue detected. • රියදුරුට නිදිමත ඇති වී තිබේ!',
        level: 'danger',
        durationMs: 4000,
      });

      VoiceEngine.speakSafety(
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
          // Fast perceptual Rec.601 luma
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

      const sens = state.calib.sensitivity; // 1=Low, 2=Med, 3=High
      const geom = getLaneGeometry(ANALYSIS_W, ANALYSIS_H);

      // 1. Central Danger Zone Motion Analysis (shake-compensated)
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

      // 2. Lane Drift Lateral Contrast Shift Detection (when Speed > 30 km/h)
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
          // Smooth EMA baseline update only when centered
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

      // Upper-center Face & Eye Region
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
          const diff = Math.abs(lum - prevLuma[idx]);
          faceMotionSum += diff;
          count++;

          // Dark features (eyes / brows / head top) carry weight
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

      // Head nod downward OR prolonged microsleep stillness + droop
      if (headDrop > dropThresh || (avgMotion < 2.2 && headDrop > dropThresh * 0.55)) {
        drowsyHoldFrames++;
      } else {
        drowsyHoldFrames = Math.max(0, drowsyHoldFrames - 1);
      }

      state.visionDebug.driverScore = drowsyHoldFrames;

      if (drowsyHoldFrames >= 5) { // ~1.25s sustained head-nod/droop at 4 FPS
        drowsyHoldFrames = 0;
        triggerDrowsinessAlert();
      }

      prevLuma = luma;
    }

    function tick4FPS() {
      if (!state.safetyEnabled) return;
      const luma = captureFrameLuma();
      if (!luma) return;

      if (state.facingMode === 'user') {
        analyzeDriverFrame(luma);
      } else {
        analyzeRoadFrame(luma);
      }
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
     Module 6: HUD Overlay Canvas Renderer (Lane Guides, Danger Box, Driver UI)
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
      // Top-left
      ctx.moveTo(x, y + len);
      ctx.lineTo(x, y);
      ctx.lineTo(x + len, y);
      // Top-right
      ctx.moveTo(x + w - len, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + len);
      // Bottom-left
      ctx.moveTo(x, y + h - len);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x + len, y + h);
      // Bottom-right
      ctx.moveTo(x + w - len, y + h);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w, y + h - len);
      ctx.stroke();
    }

    function renderRoadHud(w, h, now) {
      const geom = VisionEngine.getLaneGeometry(w, h);
      const hazardActive = now < state.activeHazardUntil;
      const driftActive = now < state.activeLaneDriftUntil;
      const driftSide = driftActive ? state.activeLaneDriftSide : null;

      // Translucent lane corridor fill
      const grad = ctx.createLinearGradient(0, geom.horizonY, 0, geom.bottomY);
      if (hazardActive) {
        grad.addColorStop(0, 'rgba(255, 23, 68, 0.04)');
        grad.addColorStop(1, 'rgba(255, 23, 68, 0.24)');
      } else if (driftActive) {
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

    function renderDriverHud(w, h, now) {
      const drowsyActive = now < state.activeDrowsyUntil;
      const cx = w / 2;
      const cy = h * 0.46;
      const rx = Math.min(w, h) * 0.22;
      const ry = Math.min(w, h) * 0.3;

      ctx.save();
      ctx.strokeStyle = drowsyActive ? '#ff1744' : 'rgba(255, 213, 79, 0.8)';
      ctx.lineWidth = drowsyActive ? 4 : 2.5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Eye-line reticle
      ctx.setLineDash([]);
      ctx.strokeStyle = drowsyActive ? '#ff5252' : 'rgba(0, 229, 255, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - rx * 0.75, cy - ry * 0.12);
      ctx.lineTo(cx + rx * 0.75, cy - ry * 0.12);
      ctx.stroke();

      ctx.font = '700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = drowsyActive ? '#ff8a9f' : '#ffe082';
      ctx.textAlign = 'center';
      ctx.fillText(
        drowsyActive ? 'DROWSINESS / HEAD-NOD DETECTED' : 'DRIVER MONITOR • ALIGN FACE IN FRAME',
        cx,
        cy + ry + 26
      );
      ctx.restore();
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
     Module 7: Real-Time GPS & OpenStreetMap Overpass Tour Guide
     ------------------------------------------------------------------------ */
  const TourGuideEngine = (() => {
    let watchId = null;
    let prevGpsPoint = null;
    let lastFetchPos = null;
    let lastFetchTime = 0;
    let isFetching = false;
    let cachedPois = [];
    const announcedCooldowns = new Map(); // poiId -> timestamp

    const poiCardTimers = { left: null, right: null, ahead: null };

    const CATEGORY_MAP = {
      police: {
        icon: '🚔',
        en: 'Police station',
        siIndef: 'පොලිස් ස්ථානයක්',
      },
      hospital: {
        icon: '🏥',
        en: 'Hospital',
        siIndef: 'රෝහලක්',
      },
      hotel: {
        icon: '🏨',
        en: 'Hotel',
        siIndef: 'හෝටලයක්',
      },
      restaurant: {
        icon: '🍽️',
        en: 'Restaurant',
        siIndef: 'ආපනශාලාවක්',
      },
      temple: {
        icon: '🛕',
        en: 'Temple',
        siIndef: 'විහාරස්ථානයක්',
      },
      historic: {
        icon: '🏛️',
        en: 'Historical site',
        siIndef: 'ඓතිහාසික ස්ථානයක්',
      },
      fuel: {
        icon: '⛽',
        en: 'Fuel station',
        siIndef: 'ඉන්ධන පිරවුම්හලක්',
      },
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
      else if (tags.historic || tags.tourism === 'attraction') category = 'historic';

      if (!category) return null;

      return {
        id: `${el.type}_${el.id}`,
        name: tags['name:en'] || tags.name || '',
        nameSi: tags['name:si'] || '',
        category,
        lat,
        lon,
      };
    }

    async function fetchOverpassPois(lat, lon) {
      if (isFetching) return;
      isFetching = true;
      lastFetchTime = Date.now();
      lastFetchPos = { lat, lon };

      const r = OVERPASS_RADIUS_M;
      const query = `
[out:json][timeout:10];
(
  nwr["amenity"~"^(police|hospital|clinic|restaurant|cafe|fast_food|place_of_worship|fuel)$"](around:${r},${lat},${lon});
  nwr["tourism"~"^(hotel|guest_house|resort|attraction)$"](around:${r},${lat},${lon});
  nwr["historic"](around:${r},${lat},${lon});
);
out center 40;
      `.trim();

      try {
        const res = await fetch(OVERPASS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: `data=${encodeURIComponent(query)}`,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const parsed = (json.elements || []).map(mapOsmElementToPoi).filter(Boolean);
        cachedPois = parsed;
      } catch (_) {
        // Silently keep previous cached POIs if offline or Overpass rate-limited
      } finally {
        isFetching = false;
      }
    }

    function maybeQueryOverpass(lat, lon) {
      if (state.demoMode) return; // Demo mode injects mock Sri Lankan POIs directly
      const now = Date.now();
      if (!lastFetchPos) {
        fetchOverpassPois(lat, lon);
        return;
      }
      const moved = distanceMeters(lastFetchPos.lat, lastFetchPos.lon, lat, lon);
      if (moved >= OVERPASS_MIN_MOVE_M && now - lastFetchTime >= OVERPASS_MIN_INTERVAL_MS) {
        fetchOverpassPois(lat, lon);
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

    function showPoiCard(side, poi, distMeters, siPhrase, cat) {
      const durationMs = 6200;
      const distStr = `${Math.max(5, Math.round(distMeters))}m`;
      const title = poi.name || cat.en;

      const animateProgress = (barEl) => {
        barEl.style.transition = 'none';
        barEl.style.transform = 'scaleX(1)';
        void barEl.offsetWidth;
        barEl.style.transition = `transform ${durationMs}ms linear`;
        barEl.style.transform = 'scaleX(0)';
      };

      if (side === 'left') {
        dom.poiLeftIcon.textContent = cat.icon;
        dom.poiLeftName.textContent = title;
        dom.poiLeftMeta.textContent = `${cat.en} • ${distStr}`;
        dom.poiLeftSi.textContent = siPhrase;
        dom.poiLeftCard.classList.remove('hidden');
        animateProgress(dom.poiLeftProgress);
        clearTimeout(poiCardTimers.left);
        poiCardTimers.left = setTimeout(() => dom.poiLeftCard.classList.add('hidden'), durationMs);
      } else if (side === 'right') {
        dom.poiRightIcon.textContent = cat.icon;
        dom.poiRightName.textContent = title;
        dom.poiRightMeta.textContent = `${cat.en} • ${distStr}`;
        dom.poiRightSi.textContent = siPhrase;
        dom.poiRightCard.classList.remove('hidden');
        animateProgress(dom.poiRightProgress);
        clearTimeout(poiCardTimers.right);
        poiCardTimers.right = setTimeout(() => dom.poiRightCard.classList.add('hidden'), durationMs);
      } else if (side === 'ahead') {
        dom.poiAheadIcon.textContent = cat.icon;
        dom.poiAheadName.textContent = title;
        dom.poiAheadMeta.textContent = `${cat.en} • ${distStr}`;
        dom.poiAheadCard.classList.remove('hidden');
        animateProgress(dom.poiAheadProgress);
        clearTimeout(poiCardTimers.ahead);
        poiCardTimers.ahead = setTimeout(() => dom.poiAheadCard.classList.add('hidden'), durationMs);
      }
    }

    function announcePoi(poi, side, distMeters) {
      const now = Date.now();
      announcedCooldowns.set(poi.id, now);
      const { enPhrase, siPhrase, cat } = buildBilingualPoiPhrases(poi, side);
      showPoiCard(side, poi, distMeters, siPhrase, cat);
      VoiceEngine.speakTourGuide(enPhrase, siPhrase);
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
    }

    function handleGpsSuccess(position) {
      if (state.demoMode) return; // Demo simulator drives telemetry while active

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
      maybeQueryOverpass(latitude, longitude);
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
      updateTelemetryUI,
      clearCooldowns,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 8: Demo Drive Mode Simulator (Sri Lankan Coastal Galle Rd Route)
     ------------------------------------------------------------------------ */
  const DemoEngine = (() => {
    const ctx = dom.demoCanvas.getContext('2d');
    let rafId = null;
    let lastFrameTime = 0;
    let roadScroll = 0;
    let progressDistM = 0;
    let swayOffset = 0;
    let hazardAnim = null; // { progress: 0..1 }
    let driftAnim = null;  // { side: 'left'|'right', progress: 0..1 }
    let nextAutoEventAt = 0;
    let manualPoiCursor = 0;

    // Route starts near Colombo Fort heading South (~172°) down Galle Road
    const START_LAT = 6.9318;
    const START_LON = 79.8442;
    const ROUTE_HEADING = 172; // South-Southeast along Galle Road
    const ROUTE_LENGTH_M = 1700;

    // Authentic Sri Lankan POIs placed naturally Left / Right along the route
    const MOCK_POIS = [
      {
        id: 'demo_galle_face',
        name: 'Galle Face Hotel',
        nameSi: 'ගෝල් ෆේස් හෝටලය',
        category: 'hotel',
        lat: 6.9296,
        lon: 79.8453, // Left (East) when heading South
      },
      {
        id: 'demo_police',
        name: 'Colombo Fort Police Station',
        nameSi: 'පොලිස් ස්ථානය',
        category: 'police',
        useGenericPhrase: true,
        lat: 6.9278,
        lon: 79.8440, // Right (West) when heading South
      },
      {
        id: 'demo_temple',
        name: 'Gangaramaya Seema Malaka',
        nameSi: 'සීමා මාලකය විහාරස්ථානය',
        category: 'temple',
        lat: 6.9255,
        lon: 79.8461, // Left (East)
      },
      {
        id: 'demo_fuel',
        name: 'Ceypetco Fuel Station',
        nameSi: 'සිපෙට්කෝ ඉන්ධන පිරවුම්හල',
        category: 'fuel',
        lat: 6.9234,
        lon: 79.8447, // Right (West)
      },
      {
        id: 'demo_hospital',
        name: 'Kollupitiya Medical Center',
        nameSi: 'කොල්ලුපිටිය වෛද්‍ය මධ්‍යස්ථානය',
        category: 'hospital',
        lat: 6.9212,
        lon: 79.8468, // Left (East)
      },
      {
        id: 'demo_restaurant',
        name: 'Ministry of Crab',
        nameSi: 'මිනිස්ට්‍රි ඔෆ් ක්‍රැබ් අවන්හල',
        category: 'restaurant',
        lat: 6.9188,
        lon: 79.8453, // Right (West)
      },
    ];

    function offsetLatLon(lat, lon, headingDeg, distM) {
      const R = 6371000;
      const rad = (headingDeg * Math.PI) / 180;
      const dLat = (distM * Math.cos(rad)) / R;
      const dLon = (distM * Math.sin(rad)) / (R * Math.cos((lat * Math.PI) / 180));
      return {
        lat: lat + (dLat * 180) / Math.PI,
        lon: lon + (dLon * 180) / Math.PI,
      };
    }

    function triggerSimulatedHazard() {
      hazardAnim = { progress: 0 };
      if (state.safetyEnabled) {
        setTimeout(() => {
          if (state.demoMode && state.safetyEnabled) {
            VisionEngine.triggerCrossingHazard('SIM');
          }
        }, 380);
      }
    }

    function triggerSimulatedDrift() {
      const side = Math.random() > 0.5 ? 'left' : 'right';
      driftAnim = { side, progress: 0 };
      if (state.speedKmh <= LANE_DRIFT_MIN_SPEED_KMH) {
        state.speedKmh = 48;
        dom.demoSpeedSlider.value = '48';
      }
      if (state.safetyEnabled) {
        setTimeout(() => {
          if (state.demoMode && state.safetyEnabled) {
            VisionEngine.triggerLaneDrift(side);
          }
        }, 350);
      }
    }

    function triggerNextPoiNow() {
      const poi = MOCK_POIS[manualPoiCursor % MOCK_POIS.length];
      manualPoiCursor++;
      const poiBearing = computeBearing(state.lat ?? START_LAT, state.lon ?? START_LON, poi.lat, poi.lon);
      let { side } = classifyRelativeDirection(poiBearing, ROUTE_HEADING);
      if (side === 'behind') {
        side = manualPoiCursor % 2 === 0 ? 'right' : 'left';
      }
      TourGuideEngine.announcePoi(poi, side, 85 + Math.round(Math.random() * 45));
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

      // Lateral sway during lane drift animation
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

      // Subtle coastal horizon glow (Indian Ocean to the West/Right)
      const glow = ctx.createRadialGradient(w * 0.78, horizonY, 10, w * 0.78, horizonY, w * 0.42);
      glow.addColorStop(0, 'rgba(255, 160, 72, 0.28)');
      glow.addColorStop(1, 'rgba(255, 160, 72, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, horizonY + 10);

      // Ground / Roadside shoulders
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

      // Solid white roadside lane markings
      ctx.strokeStyle = 'rgba(235, 245, 255, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(vanishX - roadHalfTop * 0.9, horizonY);
      ctx.lineTo(w * 0.5 - roadHalfBot * 0.86 + swayOffset, h);
      ctx.moveTo(vanishX + roadHalfTop * 0.9, horizonY);
      ctx.lineTo(w * 0.5 + roadHalfBot * 0.86 + swayOffset, h);
      ctx.stroke();

      // Moving center dashed road lines + streetlamp posts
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

        // Center amber dash
        ctx.strokeStyle = `rgba(255, 196, 60, ${0.25 + p0 * 0.7})`;
        ctx.lineWidth = 1.5 + p0 * 6;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // Roadside streetlamp & palm silhouettes
        const sideOffset = (roadHalfTop + (roadHalfBot - roadHalfTop) * p0) * 1.15;
        const poleH = 12 + p0 * 110;
        ctx.strokeStyle = `rgba(140, 175, 220, ${0.15 + p0 * 0.4})`;
        ctx.lineWidth = 1 + p0 * 2.5;
        // Left lamp
        ctx.beginPath();
        ctx.moveTo(x0 - sideOffset, y0);
        ctx.lineTo(x0 - sideOffset, y0 - poleH);
        ctx.stroke();
        // Right lamp
        ctx.beginPath();
        ctx.moveTo(x0 + sideOffset, y0);
        ctx.lineTo(x0 + sideOffset, y0 - poleH);
        ctx.stroke();

        // Lamp glow
        const lampR = 2 + p0 * 8;
        ctx.fillStyle = `rgba(255, 220, 140, ${0.25 + p0 * 0.65})`;
        ctx.beginPath();
        ctx.arc(x0 - sideOffset, y0 - poleH, lampR, 0, Math.PI * 2);
        ctx.arc(x0 + sideOffset, y0 - poleH, lampR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Animated Crossing Hazard Silhouette (Pedestrian / Vehicle entering center danger zone)
      if (hazardAnim) {
        hazardAnim.progress += dtSec * 0.42;
        const p = hazardAnim.progress;
        const hx = w * (0.24 + p * 0.52);
        const hy = horizonY + (h - horizonY) * 0.34;
        const scale = 0.65 + Math.sin(Math.min(1, p) * Math.PI) * 0.55;

        ctx.save();
        ctx.translate(hx, hy);
        ctx.scale(scale, scale);

        // Glowing warning silhouette (Tuk-tuk / crossing obstacle)
        ctx.fillStyle = '#ff3d5a';
        ctx.shadowColor = '#ff1744';
        ctx.shadowBlur = 18;
        // Body
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(-34, -46, 68, 44, 10);
        } else {
          ctx.rect(-34, -46, 68, 44);
        }
        ctx.fill();
        // Roof
        ctx.fillStyle = '#ff8a9f';
        ctx.fillRect(-26, -54, 52, 10);
        // Headlight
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
      if (progressDistM > ROUTE_LENGTH_M) {
        progressDistM = 0;
        TourGuideEngine.clearCooldowns();
      }

      const pos = offsetLatLon(START_LAT, START_LON, ROUTE_HEADING, progressDistM);
      state.lat = pos.lat;
      state.lon = pos.lon;
      state.headingDeg = ROUTE_HEADING;
      state.gpsStatus = 'demo';

      dom.demoCoords.textContent = `${pos.lat.toFixed(4)}, ${pos.lon.toFixed(4)}`;
      TourGuideEngine.updateTelemetryUI();
      TourGuideEngine.evaluateNearbyPois(pos.lat, pos.lon, ROUTE_HEADING, MOCK_POIS);

      // Periodic automatic safety demo event every ~18s
      if (timestamp > nextAutoEventAt) {
        nextAutoEventAt = timestamp + 18000;
        if (state.safetyEnabled) {
          if (Math.random() > 0.45) {
            triggerSimulatedHazard();
          } else {
            triggerSimulatedDrift();
          }
        }
      }

      drawRoadScene(dtSec);
      rafId = requestAnimationFrame(step);
    }

    function start() {
      state.demoMode = true;
      progressDistM = 0;
      lastFrameTime = 0;
      state.speedKmh = Number(dom.demoSpeedSlider.value) || 48;
      state.gpsStatus = 'demo';
      TourGuideEngine.clearCooldowns();

      dom.cameraPlaceholder.classList.add('hidden');
      dom.demoCanvas.classList.remove('hidden');
      dom.demoToolbar.classList.remove('hidden');
      dom.app.classList.add('demo-active');
      dom.btnDemoMode.classList.add('demo-on');
      dom.btnDemoMode.setAttribute('aria-pressed', 'true');

      VisionEngine.resetBaselines();
      WakeLockManager.request();

      nextAutoEventAt = performance.now() + 9500;
      showToast('Demo Drive Active • Galle Rd, Colombo (Tap Hazard/Drift/POI anytime)', 2, 4200);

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
      triggerSimulatedDrift,
      triggerNextPoiNow,
    };
  })();

  /* ------------------------------------------------------------------------
     Module 9: Camera Stream Controller (Rear Road / Front Driver Monitor)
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
        showToast(
          nextFacing === 'user'
            ? 'Switched to Driver Monitor Mode (Front Camera)'
            : 'Switched to Road View Mode (Rear Camera)',
          2,
          3000
        );
      }
    }

    return { startCamera, stopCamera, toggleCameraMode, updateCameraModeUI };
  })();

  /* ------------------------------------------------------------------------
     Calibration & UI Event Bindings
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

  function bindEvents() {
    // Initial overlay buttons
    dom.btnInitCamera.addEventListener('click', () => {
      CameraController.startCamera('environment');
    });

    dom.btnQuickDemo.addEventListener('click', () => {
      DemoEngine.start();
    });

    // Top bar controls
    dom.btnCameraMode.addEventListener('click', () => {
      CameraController.toggleCameraMode();
    });

    dom.btnCalibrate.addEventListener('click', () => {
      dom.clipsModal.classList.add('hidden');
      const open = dom.calibrationPanel.classList.toggle('hidden');
      dom.btnCalibrate.classList.toggle('active', !open);
    });

    dom.btnCloseCalib.addEventListener('click', () => {
      dom.calibrationPanel.classList.add('hidden');
      dom.btnCalibrate.classList.remove('active');
    });

    dom.btnClipsDrawer.addEventListener('click', async () => {
      dom.calibrationPanel.classList.add('hidden');
      dom.btnCalibrate.classList.remove('active');
      await ClipStore.refreshClipsUI();
      dom.clipsModal.classList.toggle('hidden');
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
      showToast(`Voice Language: ${labels[state.langMode]}`, 2, 2200);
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
        2,
        2400
      );
    });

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
      showToast('Lane guides reset to default', 2, 2000);
    });

    // Bottom Control Dock
    dom.btnRec.addEventListener('click', () => {
      if (state.isRecording) {
        DashcamRecorder.stop();
        showToast('Loop recording stopped & clip buffered', 2, 2600);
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
      showToast(state.safetyEnabled ? 'AI Vision Safety Enabled (4 FPS)' : 'AI Vision Safety Paused', 2, 2400);
    });

    dom.btnTourGuide.addEventListener('click', () => {
      state.tourGuideEnabled = !state.tourGuideEnabled;
      dom.btnTourGuide.classList.toggle('active', state.tourGuideEnabled);
      dom.btnTourGuide.setAttribute('aria-pressed', String(state.tourGuideEnabled));
      dom.btnTourGuide.querySelector('.dock-label').textContent = state.tourGuideEnabled ? 'Tour On' : 'Tour Off';
      showToast(state.tourGuideEnabled ? 'GPS Tour Guide Enabled' : 'GPS Tour Guide Paused', 2, 2400);
    });

    dom.btnMute.addEventListener('click', () => {
      state.muted = !state.muted;
      dom.btnMute.classList.toggle('muted', state.muted);
      dom.btnMute.setAttribute('aria-pressed', String(state.muted));
      dom.muteIcon.textContent = state.muted ? '🔇' : '🔊';
      dom.muteLabel.textContent = state.muted ? 'Muted' : 'Voice On';
      if (state.muted) VoiceEngine.cancelAll();
      showToast(state.muted ? 'Voice Alerts Muted' : 'Bilingual Voice Alerts Active', 2, 2200);
    });

    dom.btnDemoMode.addEventListener('click', () => {
      if (state.demoMode) {
        DemoEngine.stop();
      } else {
        DemoEngine.start();
      }
    });

    // Demo Toolbar Manual Trigger Controls
    dom.btnDemoHazard.addEventListener('click', () => {
      DemoEngine.triggerSimulatedHazard();
    });
    dom.btnDemoDrift.addEventListener('click', () => {
      DemoEngine.triggerSimulatedDrift();
    });
    dom.btnDemoPoi.addEventListener('click', () => {
      DemoEngine.triggerNextPoiNow();
    });
    dom.demoSpeedSlider.addEventListener('input', (e) => {
      state.speedKmh = Number(e.target.value);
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
    bindEvents();
    ClipStore.refreshClipsUI();
    HudRenderer.start();
    VisionEngine.start();
    TourGuideEngine.updateTelemetryUI();
    registerServiceWorker();
  }

  init();
})();
