/**
 * G7x2 PWA 相機主控邏輯（v6 林襄閃光 G7x2 / G12 + 長按對比 + 多張批次修圖）
 */

(() => {
  const STORAGE_KEY = 'g7x2_camera_settings_v3';
  const RATIOS = [
    { id: '3-4', label: '3:4', value: 3 / 4 },
    { id: '9-16', label: '9:16', value: 9 / 16 },
    { id: '1-1', label: '1:1', value: 1 },
  ];

  // DOM 參照
  const video = document.getElementById('camera-video');
  const canvas = document.getElementById('gl-canvas');
  const viewportFrame = document.getElementById('viewport-frame');
  const cameraOverlay = document.getElementById('camera-overlay');
  const overlayMessage = document.getElementById('overlay-message');
  const photoModeBar = document.getElementById('photo-mode-bar');
  const photoModeLabel = document.getElementById('photo-mode-label');
  const btnBatchPrev = document.getElementById('btn-batch-prev');
  const btnBatchNext = document.getElementById('btn-batch-next');
  const gridOverlay = document.getElementById('grid-overlay');
  const focusReticle = document.getElementById('focus-reticle');
  const focusExpVal = document.getElementById('focus-exp-val');
  const recIndicator = document.getElementById('rec-indicator');
  const recTimerEl = document.getElementById('rec-timer');
  const zoomBar = document.getElementById('zoom-bar');
  const btnCompare = document.getElementById('btn-compare');
  const compareBadge = document.getElementById('compare-badge');
  const captureModeStrip = document.getElementById('capture-mode-strip');

  const btnStartCamera = document.getElementById('btn-start-camera');
  const btnImportFallback = document.getElementById('btn-import-fallback');
  const btnExportPhotoTop = document.getElementById('btn-export-photo-top');
  const btnBackCamera = document.getElementById('btn-back-camera');
  const btnFlash = document.getElementById('btn-flash');
  const flashLabel = document.getElementById('flash-label');
  const btnRatio = document.getElementById('btn-ratio');
  const btnGrid = document.getElementById('btn-grid');
  const btnTune = document.getElementById('btn-tune');
  const btnResetTune = document.getElementById('btn-reset-tune');
  const btnShutter = document.getElementById('btn-shutter');
  const shutterLabel = document.getElementById('shutter-label');
  const btnSwitchCamera = document.getElementById('btn-switch-camera');
  const btnGallery = document.getElementById('btn-gallery');
  const fileInput = document.getElementById('file-input');

  const tunePanel = document.getElementById('tune-panel');
  const presetStrip = document.getElementById('preset-strip');
  const screenFlash = document.getElementById('screen-flash');
  const shutterFlash = document.getElementById('shutter-flash');
  const lastThumb = document.getElementById('last-thumb');
  const galleryIcon = document.getElementById('gallery-icon');

  const resultModal = document.getElementById('result-modal');
  const resultTitle = document.getElementById('result-title');
  const resultImage = document.getElementById('result-image');
  const resultVideo = document.getElementById('result-video');
  const batchStrip = document.getElementById('batch-strip');
  const resultTip = document.getElementById('result-tip');
  const btnCloseResult = document.getElementById('btn-close-result');
  const btnSavePhoto = document.getElementById('btn-save-photo');
  const btnDownloadFile = document.getElementById('btn-download-file');
  const btnImportAnother = document.getElementById('btn-import-another');
  const toastEl = document.getElementById('toast');

  const sliders = {
    intensity: document.getElementById('slider-intensity'),
    pink: document.getElementById('slider-pink'),
    glow: document.getElementById('slider-glow'),
    exposure: document.getElementById('slider-exposure'),
    sharpen: document.getElementById('slider-sharpen'),
  };

  const sliderVals = {
    intensity: document.getElementById('val-intensity'),
    pink: document.getElementById('val-pink'),
    glow: document.getElementById('val-glow'),
    exposure: document.getElementById('val-exposure'),
    sharpen: document.getElementById('val-sharpen'),
  };

  // 應用狀態
  let renderer = null;
  let stream = null;
  let rafId = null;
  let facingMode = 'user';
  let ratioIndex = 0;
  let flashOn = false;
  let gridOn = false;
  let comparingOriginal = false;
  let mode = 'camera'; // 'camera' | 'photo'
  let captureType = 'photo'; // 'photo' | 'video'
  let currentZoom = 1.0;

  // 相簿單張／多張批次狀態
  let importedImages = [];
  let importedIndex = 0;

  // 預設直接套用「林襄完整版（閃光 G7x2 30% + 透亮肌 12% + 質感 10% + 銳化 +30）」
  let currentPresetKey = 'linxiang_full';
  let currentParams = { ...window.G7X2_PRESETS.linxiang_full };

  // 最近輸出成品（支援單張圖片、多張批次圖片或影片）
  let outputItems = []; // [{ blob, url, mime, ext, kind }]
  let activeOutputIndex = 0;

  // 錄影狀態
  let mediaRecorder = null;
  let recordedChunks = [];
  let audioStream = null;
  let isRecording = false;
  let recStartTime = 0;
  let recTimerInterval = null;

  // 觸控手勢狀態
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;
  let isPinching = false;
  let focusHideTimer = null;
  let dragExpActive = false;
  let dragStartY = 0;
  let dragStartExp = 0;
  let toastTimer = null;

  function loadSavedSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.preset && window.G7X2_PRESETS[saved.preset]) {
        currentPresetKey = saved.preset;
      }
      if (saved.params) {
        currentParams = { ...window.G7X2_PRESETS[currentPresetKey], ...saved.params };
      }
      if (typeof saved.gridOn === 'boolean') {
        gridOn = saved.gridOn;
      }
    } catch {
      // 忽略讀取錯誤
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ preset: currentPresetKey, params: currentParams, gridOn })
      );
    } catch {
      // 忽略寫入錯誤
    }
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 2400);
  }

  function formatExposureLabel(expFloat) {
    const val = Math.round(expFloat * 100);
    return val > 0 ? `+${val}` : `${val}`;
  }

  function getActiveImportedImage() {
    if (!importedImages.length) return null;
    return importedImages[Math.max(0, Math.min(importedIndex, importedImages.length - 1))];
  }

  function syncBatchBarUI() {
    const total = importedImages.length;
    if (mode !== 'photo' || total === 0) return;

    if (total > 1) {
      photoModeLabel.textContent = `批次 ${importedIndex + 1} / ${total}`;
      btnBatchPrev.classList.remove('hidden');
      btnBatchNext.classList.remove('hidden');
      btnExportPhotoTop.textContent = `批次存 ${total} 張`;
      shutterLabel.textContent = `存${total}張`;
    } else {
      photoModeLabel.textContent = '相簿套濾鏡';
      btnBatchPrev.classList.add('hidden');
      btnBatchNext.classList.add('hidden');
      btnExportPhotoTop.textContent = '儲存／下載';
      shutterLabel.textContent = '存圖';
    }
  }

  function syncControlsUI() {
    sliders.intensity.value = Math.round((currentParams.intensity || 0) * 100);
    sliders.pink.value = Math.round((currentParams.pink || 0) * 100);
    sliders.glow.value = Math.round((currentParams.glow || 0) * 100);
    sliders.exposure.value = Math.round((currentParams.exposure || 0) * 100);
    sliders.sharpen.value = Math.round((currentParams.sharpen || 0) * 100);

    sliderVals.intensity.textContent = `${sliders.intensity.value}%`;
    sliderVals.pink.textContent = `${sliders.pink.value}%`;
    sliderVals.glow.textContent = `${sliders.glow.value}%`;
    const expStr = formatExposureLabel(currentParams.exposure || 0);
    sliderVals.exposure.textContent = expStr;
    const sharpVal = Number(sliders.sharpen.value);
    sliderVals.sharpen.textContent = sharpVal > 0 ? `+${sharpVal}` : '0';
    focusExpVal.textContent = expStr;

    presetStrip.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === currentPresetKey);
    });

    btnGrid.classList.toggle('active', gridOn);
    gridOverlay.classList.toggle('hidden', !gridOn);

    syncZoomUI();
    syncCaptureModeUI();
    syncBatchBarUI();
  }

  function syncZoomUI() {
    zoomBar.querySelectorAll('.zoom-chip').forEach((btn) => {
      const z = Number(btn.dataset.zoom);
      btn.classList.toggle('active', Math.abs(currentZoom - z) < 0.08);
    });
  }

  function setZoom(nextZoom, showNotice = false) {
    currentZoom = Math.max(1.0, Math.min(3.0, Number(nextZoom.toFixed(2))));
    syncZoomUI();
    if (mode === 'photo') renderSinglePhoto();
    if (showNotice) {
      showToast(`焦段 ${currentZoom.toFixed(1)}x`);
    }
  }

  function syncCaptureModeUI() {
    captureModeStrip.querySelectorAll('.mode-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === captureType);
    });
    const isVideoMode = mode === 'camera' && captureType === 'video';
    btnShutter.classList.toggle('video-mode', isVideoMode);
    btnShutter.classList.toggle('recording', isRecording);
    zoomBar.classList.toggle('hidden', mode !== 'camera');
    captureModeStrip.classList.toggle('hidden', mode !== 'camera');
  }

  function applyPreset(presetKey) {
    const preset = window.G7X2_PRESETS[presetKey];
    if (!preset) return;
    currentPresetKey = presetKey;
    currentParams = { ...preset };
    syncControlsUI();
    saveSettings();
    if (mode === 'photo') renderSinglePhoto();
  }

  function initRenderers() {
    if (!renderer) {
      renderer = new window.G7x2Renderer(canvas);
    }
  }

  function getMaxSafeEdge() {
    if (renderer && renderer.gl) {
      const maxTex = renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE) || 4096;
      return Math.min(maxTex, 4096);
    }
    return 4096;
  }

  function getPreviewSize() {
    const rect = viewportFrame.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(360, Math.round(rect.width * dpr));
    const h = Math.max(360, Math.round(rect.height * dpr));
    return { w, h };
  }

  function startRenderLoop() {
    cancelAnimationFrame(rafId);
    const loop = () => {
      if (mode === 'camera' && video.readyState >= 2 && video.videoWidth > 0) {
        const { w, h } = getPreviewSize();
        renderer.render(
          video,
          video.videoWidth,
          video.videoHeight,
          w,
          h,
          currentParams,
          facingMode === 'user',
          currentZoom,
          comparingOriginal
        );
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  function renderSinglePhoto() {
    const img = getActiveImportedImage();
    if (!img || !renderer) return;
    const { w, h } = getPreviewSize();
    const srcW = img.width || img.naturalWidth;
    const srcH = img.height || img.naturalHeight;
    renderer.render(img, srcW, srcH, w, h, currentParams, false, 1.0, comparingOriginal);
  }

  function stopCameraStream() {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
  }

  async function startCamera() {
    if (isRecording) stopVideoRecording();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      overlayMessage.textContent =
        '目前環境無法存取相機（iPhone 需透過 HTTPS 網址開啟）。你仍可先點下方按鈕從相簿選圖套用濾鏡！';
      cameraOverlay.classList.remove('hidden');
      return;
    }

    stopCameraStream();

    try {
      initRenderers();
      const constraints = {
        audio: false,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1440 },
        },
      };

      stream = await navigator.mediaDevices.getUserMedia(constraints);
      video.srcObject = stream;
      await video.play();

      mode = 'camera';
      shutterLabel.classList.add('hidden');
      photoModeBar.classList.add('hidden');
      cameraOverlay.classList.add('hidden');
      syncCaptureModeUI();

      await updateRearTorch();
      startRenderLoop();
    } catch (err) {
      console.error('開啟相機失敗:', err);
      overlayMessage.textContent =
        '無法取得相機權限，請確認已允許 Safari 使用相機，或先從相簿選擇照片套用濾鏡。';
      cameraOverlay.classList.remove('hidden');
    }
  }

  async function updateRearTorch() {
    if (!stream || facingMode !== 'environment') return;
    const track = stream.getVideoTracks()[0];
    if (!track || !track.getCapabilities) return;
    const caps = track.getCapabilities();
    if (caps.torch) {
      try {
        await track.applyConstraints({ advanced: [{ torch: flashOn }] });
      } catch {
        // 裝置不支援時略過
      }
    }
  }

  function getExportDimensions(srcW, srcH, keepOriginalAspect = false) {
    const maxEdge = getMaxSafeEdge();

    if (keepOriginalAspect) {
      if (srcW <= maxEdge && srcH <= maxEdge) {
        return { outW: srcW, outH: srcH };
      }
      const scale = maxEdge / Math.max(srcW, srcH);
      return {
        outW: Math.round(srcW * scale),
        outH: Math.round(srcH * scale),
      };
    }

    const targetAspect = RATIOS[ratioIndex].value;
    let outW;
    let outH;
    const srcAspect = srcW / srcH;

    if (srcAspect > targetAspect) {
      outH = Math.min(srcH, maxEdge);
      outW = Math.round(outH * targetAspect);
    } else {
      outW = Math.min(srcW, maxEdge);
      outH = Math.round(outW / targetAspect);
    }

    return { outW: Math.max(outW, 720), outH: Math.max(outH, 720) };
  }

  function triggerShutterAnimation() {
    shutterFlash.classList.remove('flash-anim');
    void shutterFlash.offsetWidth;
    shutterFlash.classList.add('flash-anim');
  }

  function dataURLToBlob(dataUrl) {
    const parts = dataUrl.split(',');
    const mime = parts[0].match(/:(.*?);/)[1];
    const binary = atob(parts[1]);
    const len = binary.length;
    const u8 = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      u8[i] = binary.charCodeAt(i);
    }
    return new Blob([u8], { type: mime });
  }

  function clearOutputUrls() {
    outputItems.forEach((item) => {
      if (item.url) URL.revokeObjectURL(item.url);
    });
    outputItems = [];
    activeOutputIndex = 0;
  }

  function showOutputItemAt(index) {
    if (!outputItems.length) return;
    activeOutputIndex = Math.max(0, Math.min(index, outputItems.length - 1));
    const item = outputItems[activeOutputIndex];

    if (item.kind === 'image') {
      resultImage.src = item.url;
      resultImage.classList.remove('hidden');
      resultVideo.pause();
      resultVideo.removeAttribute('src');
      resultVideo.classList.add('hidden');
    } else {
      resultImage.classList.add('hidden');
      resultVideo.src = item.url;
      resultVideo.classList.remove('hidden');
      resultVideo.play().catch(() => {});
    }

    batchStrip.querySelectorAll('.batch-thumb').forEach((el, idx) => {
      el.classList.toggle('active', idx === activeOutputIndex);
    });
  }

  function openResultModal(items) {
    clearOutputUrls();
    outputItems = items.map((it) => ({
      ...it,
      url: URL.createObjectURL(it.blob),
    }));

    const first = outputItems[0];
    const count = outputItems.length;

    if (first.kind === 'image') {
      lastThumb.src = first.url;
      lastThumb.classList.remove('hidden');
      galleryIcon.classList.add('hidden');
    }

    if (count > 1) {
      resultTitle.textContent = `已完成批次套用（共 ${count} 張）`;
      resultTip.textContent = `iPhone 點「儲存全部 ${count} 張」→「儲存 ${count} 張影像」可一次存入相簿！`;
      btnSavePhoto.textContent = `儲存全部 ${count} 張到相簿（iPhone 分享）`;
      btnDownloadFile.textContent = `全部下載（${count} 個 JPG 檔）`;

      batchStrip.innerHTML = '';
      outputItems.forEach((item, idx) => {
        const thumb = document.createElement('img');
        thumb.src = item.url;
        thumb.alt = `成品 ${idx + 1}`;
        thumb.className = 'batch-thumb' + (idx === 0 ? ' active' : '');
        thumb.addEventListener('click', () => showOutputItemAt(idx));
        batchStrip.appendChild(thumb);
      });
      batchStrip.classList.remove('hidden');
    } else if (first.kind === 'video') {
      resultTitle.textContent = '已套用 G7x2 濾鏡（影片）';
      resultTip.textContent = 'iPhone 可按「儲存到相簿」→「儲存影片」，或直接下載檔案。';
      btnSavePhoto.textContent = '儲存到相簿（iPhone 分享）';
      btnDownloadFile.textContent = '直接下載影片檔';
      batchStrip.classList.add('hidden');
    } else {
      resultTitle.textContent = '已套用濾鏡（照片）';
      resultTip.textContent = 'iPhone 可按「儲存到相簿」直接存入，或長按圖片選擇「加入照片」。';
      btnSavePhoto.textContent = '儲存到相簿（iPhone 分享）';
      btnDownloadFile.textContent = '直接下載圖片檔（JPG）';
      batchStrip.classList.add('hidden');
    }

    showOutputItemAt(0);
    resultModal.classList.remove('hidden');
  }

  // 拍照或輸出相簿單張／多張批次成品
  async function capturePhoto() {
    try {
      if (!renderer) {
        showToast('請先開啟相機或從相簿選擇照片');
        return;
      }

      const isCamera = mode === 'camera';
      if (isCamera && (video.readyState < 2 || !video.videoWidth)) {
        showToast('相機準備中，請稍候再拍');
        return;
      }
      if (!isCamera && importedImages.length === 0) {
        showToast('請先選擇照片');
        return;
      }

      if (isCamera) {
        if (flashOn && facingMode === 'user') {
          screenFlash.classList.add('active');
          await new Promise((resolve) => setTimeout(resolve, 260));
        }

        triggerShutterAnimation();

        const srcW = video.videoWidth;
        const srcH = video.videoHeight;
        const { outW, outH } = getExportDimensions(srcW, srcH, false);

        renderer.render(
          video,
          srcW,
          srcH,
          outW,
          outH,
          currentParams,
          facingMode === 'user',
          currentZoom,
          false
        );

        const dataUrl = canvas.toDataURL('image/jpeg', 0.98);
        if (screenFlash.classList.contains('active')) {
          screenFlash.classList.remove('active');
        }

        const blob = dataURLToBlob(dataUrl);
        openResultModal([{ blob, kind: 'image', mime: 'image/jpeg', ext: 'jpg' }]);
        return;
      }

      // 相簿模式：支援單張或多張批次一次輸出
      const total = importedImages.length;
      if (total > 1) {
        showToast(`正在批次套用濾鏡（共 ${total} 張）...`);
        await new Promise((resolve) => setTimeout(resolve, 40));
      }

      triggerShutterAnimation();
      const results = [];

      for (let i = 0; i < total; i++) {
        const img = importedImages[i];
        const srcW = img.width || img.naturalWidth;
        const srcH = img.height || img.naturalHeight;
        const { outW, outH } = getExportDimensions(srcW, srcH, true);

        renderer.render(img, srcW, srcH, outW, outH, currentParams, false, 1.0, false);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.98);
        const blob = dataURLToBlob(dataUrl);
        results.push({ blob, kind: 'image', mime: 'image/jpeg', ext: 'jpg' });
      }

      // 恢復預覽尺寸
      renderSinglePhoto();
      openResultModal(results);
    } catch (err) {
      console.error('產生圖片失敗:', err);
      showToast('產生圖片發生錯誤：' + (err && err.message ? err.message : '請重試'));
    }
  }

  function pickSupportedVideoMime() {
    const candidates = [
      { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
      { mime: 'video/mp4', ext: 'mp4' },
      { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
      { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' },
    ];
    if (typeof MediaRecorder === 'undefined') return null;
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c.mime)) {
        return c;
      }
    }
    return { mime: '', ext: 'mp4' };
  }

  function updateRecTimer() {
    const sec = Math.floor((Date.now() - recStartTime) / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    recTimerEl.textContent = `${mm}:${ss}`;
  }

  async function startVideoRecording() {
    if (!renderer || video.readyState < 2) {
      showToast('請先開啟相機再開始錄影');
      return;
    }

    const picked = pickSupportedVideoMime();
    if (!picked || !canvas.captureStream) {
      showToast('目前瀏覽器不支援網頁錄影功能');
      return;
    }

    try {
      const canvasStream = canvas.captureStream(30);
      const tracks = [...canvasStream.getVideoTracks()];

      try {
        audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioStream.getAudioTracks().forEach((t) => tracks.push(t));
      } catch {
        audioStream = null;
      }

      const combinedStream = new MediaStream(tracks);
      recordedChunks = [];

      const options = picked.mime
        ? { mimeType: picked.mime, videoBitsPerSecond: 6000000 }
        : { videoBitsPerSecond: 6000000 };

      mediaRecorder = new MediaRecorder(combinedStream, options);

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunks.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        const finalMime = (mediaRecorder && mediaRecorder.mimeType) || picked.mime || 'video/mp4';
        const finalExt = finalMime.includes('webm') ? 'webm' : 'mp4';
        const blob = new Blob(recordedChunks, { type: finalMime });

        if (audioStream) {
          audioStream.getTracks().forEach((t) => t.stop());
          audioStream = null;
        }

        if (blob.size > 0) {
          openResultModal([{ blob, kind: 'video', mime: finalMime, ext: finalExt }]);
        } else {
          showToast('錄影時間過短，未產生影片');
        }
      };

      mediaRecorder.start(250);
      isRecording = true;
      recStartTime = Date.now();
      updateRecTimer();
      recIndicator.classList.remove('hidden');
      recTimerInterval = setInterval(updateRecTimer, 500);
      syncCaptureModeUI();
      showToast('開始錄影（已即時套用濾鏡）');
    } catch (err) {
      console.error('啟動錄影失敗:', err);
      showToast('啟動錄影失敗：' + (err && err.message ? err.message : '請重試'));
    }
  }

  function stopVideoRecording() {
    if (!isRecording) return;
    isRecording = false;
    clearInterval(recTimerInterval);
    recIndicator.classList.add('hidden');
    syncCaptureModeUI();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
  }

  function makeFilename(ext, idx, total) {
    const timestamp = new Date()
      .toISOString()
      .replace(/[-:T.]/g, '')
      .slice(0, 14);
    const suffix = total > 1 ? `_${String(idx + 1).padStart(2, '0')}` : '';
    return `G7x2_${timestamp}${suffix}.${ext}`;
  }

  async function downloadCapturedFiles() {
    if (!outputItems.length) return;
    const total = outputItems.length;
    for (let i = 0; i < total; i++) {
      const item = outputItems[i];
      const link = document.createElement('a');
      link.href = item.url;
      link.download = makeFilename(item.ext, i, total);
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (total > 1 && i < total - 1) {
        await new Promise((resolve) => setTimeout(resolve, 240));
      }
    }
    showToast(total > 1 ? `已開始下載全部 ${total} 個檔案` : '檔案已開始下載');
  }

  async function saveCapturedPhotos() {
    if (!outputItems.length) return;
    const total = outputItems.length;
    const files = outputItems.map(
      (item, idx) => new File([item.blob], makeFilename(item.ext, idx, total), { type: item.mime })
    );

    if (navigator.canShare && navigator.canShare({ files })) {
      try {
        await navigator.share({
          files,
          title: total > 1 ? `G7x2 批次濾鏡照片（${total}張）` : 'G7x2 濾鏡成品',
        });
        showToast('已完成分享 / 儲存');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    await downloadCapturedFiles();
  }

  function normalizeImageForWebGL(img) {
    const maxEdge = getMaxSafeEdge();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (w <= maxEdge && h <= maxEdge) return img;
    const scale = maxEdge / Math.max(w, h);
    const tmp = document.createElement('canvas');
    tmp.width = Math.round(w * scale);
    tmp.height = Math.round(h * scale);
    const ctx = tmp.getContext('2d');
    ctx.drawImage(img, 0, 0, tmp.width, tmp.height);
    return tmp;
  }

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const normalized = normalizeImageForWebGL(img);
          resolve(normalized);
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('無法讀取圖片'));
      };
      img.src = url;
    });
  }

  // 從相簿匯入單張或多張照片
  async function handleFileSelected(event) {
    const fileList = event.target.files ? Array.from(event.target.files) : [];
    if (!fileList.length) return;

    if (isRecording) stopVideoRecording();

    try {
      initRenderers();
      if (fileList.length > 1) {
        showToast(`正在載入 ${fileList.length} 張照片...`);
      }

      const loaded = [];
      for (const file of fileList) {
        try {
          const normalized = await loadImageFile(file);
          loaded.push(normalized);
        } catch {
          // 跳過無法讀取的檔案
        }
      }

      if (!loaded.length) {
        showToast('無法讀取選擇的圖片');
        return;
      }

      importedImages = loaded;
      importedIndex = 0;
      mode = 'photo';
      cancelAnimationFrame(rafId);
      cameraOverlay.classList.add('hidden');
      resultModal.classList.add('hidden');
      photoModeBar.classList.remove('hidden');
      shutterLabel.classList.remove('hidden');
      syncControlsUI();
      renderSinglePhoto();

      if (loaded.length > 1) {
        showToast(`已載入 ${loaded.length} 張照片！可左右預覽，按「批次存 ${loaded.length} 張」一次輸出`);
      } else {
        showToast('已套用濾鏡！長按右下「對比」可看原圖，按「儲存／下載」存圖');
      }
    } catch (err) {
      console.error('載入照片失敗:', err);
      showToast('載入照片失敗：' + (err && err.message ? err.message : '請重試'));
    } finally {
      fileInput.value = '';
    }
  }

  // 長按對比原圖控制
  function setComparing(active) {
    if (comparingOriginal === active) return;
    comparingOriginal = active;
    btnCompare.classList.toggle('active', active);
    compareBadge.classList.toggle('hidden', !active);
    if (mode === 'photo') renderSinglePhoto();
  }

  btnCompare.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      setComparing(true);
    },
    { passive: false }
  );
  ['touchend', 'touchcancel'].forEach((evt) => {
    btnCompare.addEventListener(evt, (e) => {
      e.preventDefault();
      setComparing(false);
    });
  });
  btnCompare.addEventListener('mousedown', (e) => {
    e.preventDefault();
    setComparing(true);
  });
  ['mouseup', 'mouseleave'].forEach((evt) => {
    btnCompare.addEventListener(evt, () => setComparing(false));
  });
  btnCompare.addEventListener('contextmenu', (e) => e.preventDefault());

  // 點擊對焦框與上下滑動調整曝光亮度
  function showFocusAt(clientX, clientY) {
    const rect = viewportFrame.getBoundingClientRect();
    const x = Math.max(36, Math.min(rect.width - 36, clientX - rect.left));
    const y = Math.max(36, Math.min(rect.height - 36, clientY - rect.top));

    focusReticle.style.left = `${x}px`;
    focusReticle.style.top = `${y}px`;
    focusExpVal.textContent = formatExposureLabel(currentParams.exposure);
    focusReticle.classList.remove('hidden');

    focusReticle.style.animation = 'none';
    void focusReticle.offsetWidth;
    focusReticle.style.animation = '';

    scheduleFocusHide();
  }

  function scheduleFocusHide() {
    clearTimeout(focusHideTimer);
    focusHideTimer = setTimeout(() => {
      focusReticle.classList.add('hidden');
    }, 1800);
  }

  function getTouchDistance(t1, t2) {
    return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
  }

  canvas.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2 && mode === 'camera') {
        isPinching = true;
        dragExpActive = false;
        pinchStartDist = getTouchDistance(e.touches[0], e.touches[1]);
        pinchStartZoom = currentZoom;
        e.preventDefault();
      } else if (e.touches.length === 1) {
        isPinching = false;
        dragExpActive = true;
        dragStartY = e.touches[0].clientY;
        dragStartExp = currentParams.exposure;
        showFocusAt(e.touches[0].clientX, e.touches[0].clientY);
      }
    },
    { passive: false }
  );

  canvas.addEventListener(
    'touchmove',
    (e) => {
      if (isPinching && e.touches.length === 2 && mode === 'camera') {
        e.preventDefault();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (pinchStartDist > 0) {
          setZoom(pinchStartZoom * (dist / pinchStartDist), false);
        }
      } else if (dragExpActive && e.touches.length === 1) {
        const dy = dragStartY - e.touches[0].clientY;
        if (Math.abs(dy) > 8) {
          e.preventDefault();
          const nextExp = Math.max(-0.3, Math.min(0.4, dragStartExp + dy * 0.0022));
          currentParams.exposure = nextExp;
          syncControlsUI();
          saveSettings();
          scheduleFocusHide();
          if (mode === 'photo') renderSinglePhoto();
        }
      }
    },
    { passive: false }
  );

  canvas.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) isPinching = false;
    if (e.touches.length === 0) dragExpActive = false;
  });

  canvas.addEventListener('click', (e) => {
    showFocusAt(e.clientX, e.clientY);
  });

  // 事件綁定
  btnStartCamera.addEventListener('click', startCamera);
  btnImportFallback.addEventListener('click', () => fileInput.click());
  btnImportAnother.addEventListener('click', () => fileInput.click());
  btnExportPhotoTop.addEventListener('click', capturePhoto);
  btnDownloadFile.addEventListener('click', downloadCapturedFiles);
  fileInput.addEventListener('change', handleFileSelected);

  btnBatchPrev.addEventListener('click', () => {
    if (importedImages.length <= 1) return;
    importedIndex = (importedIndex - 1 + importedImages.length) % importedImages.length;
    syncBatchBarUI();
    renderSinglePhoto();
  });

  btnBatchNext.addEventListener('click', () => {
    if (importedImages.length <= 1) return;
    importedIndex = (importedIndex + 1) % importedImages.length;
    syncBatchBarUI();
    renderSinglePhoto();
  });

  btnBackCamera.addEventListener('click', () => {
    importedImages = [];
    importedIndex = 0;
    startCamera();
  });

  btnFlash.addEventListener('click', async () => {
    flashOn = !flashOn;
    btnFlash.classList.toggle('active', flashOn);
    flashLabel.textContent = flashOn ? '開' : '關';
    await updateRearTorch();
    showToast(flashOn ? '補光已開啟' : '補光已關閉');
  });

  btnGrid.addEventListener('click', () => {
    gridOn = !gridOn;
    syncControlsUI();
    saveSettings();
    showToast(gridOn ? '九宮格構圖線：開' : '九宮格構圖線：關');
  });

  btnRatio.addEventListener('click', () => {
    if (isRecording) {
      showToast('錄影中無法切換畫幅比例');
      return;
    }
    viewportFrame.classList.remove(`ratio-${RATIOS[ratioIndex].id}`);
    ratioIndex = (ratioIndex + 1) % RATIOS.length;
    viewportFrame.classList.add(`ratio-${RATIOS[ratioIndex].id}`);
    btnRatio.textContent = RATIOS[ratioIndex].label;
    if (mode === 'photo') {
      requestAnimationFrame(renderSinglePhoto);
    }
  });

  btnTune.addEventListener('click', () => {
    const isHidden = tunePanel.classList.toggle('hidden');
    btnTune.classList.toggle('active', !isHidden);
  });

  btnResetTune.addEventListener('click', () => {
    applyPreset(currentPresetKey);
    showToast('已恢復此風格預設值');
  });

  presetStrip.addEventListener('click', (e) => {
    const chip = e.target.closest('.preset-chip');
    if (!chip) return;
    applyPreset(chip.dataset.preset);
  });

  zoomBar.addEventListener('click', (e) => {
    const chip = e.target.closest('.zoom-chip');
    if (!chip) return;
    setZoom(Number(chip.dataset.zoom), true);
  });

  captureModeStrip.addEventListener('click', (e) => {
    const tab = e.target.closest('.mode-tab');
    if (!tab) return;
    if (isRecording) {
      showToast('請先停止錄影再切換模式');
      return;
    }
    captureType = tab.dataset.mode;
    syncCaptureModeUI();
  });

  Object.entries(sliders).forEach(([key, input]) => {
    input.addEventListener('input', () => {
      currentParams[key] = Number(input.value) / 100;
      syncControlsUI();
      saveSettings();
      if (mode === 'photo') renderSinglePhoto();
    });
  });

  btnShutter.addEventListener('click', () => {
    if (mode === 'camera' && captureType === 'video') {
      if (isRecording) {
        stopVideoRecording();
      } else {
        startVideoRecording();
      }
    } else {
      capturePhoto();
    }
  });

  btnSwitchCamera.addEventListener('click', () => {
    if (isRecording) {
      showToast('錄影中無法切換鏡頭');
      return;
    }
    facingMode = facingMode === 'user' ? 'environment' : 'user';
    currentZoom = 1.0;
    syncZoomUI();
    startCamera();
  });

  btnGallery.addEventListener('click', () => {
    if (outputItems.length > 0) {
      resultModal.classList.remove('hidden');
      const cur = outputItems[activeOutputIndex];
      if (cur && cur.kind === 'video') {
        resultVideo.play().catch(() => {});
      }
    } else {
      fileInput.click();
    }
  });

  btnCloseResult.addEventListener('click', () => {
    resultVideo.pause();
    resultModal.classList.add('hidden');
  });

  btnSavePhoto.addEventListener('click', saveCapturedPhotos);

  window.addEventListener('resize', () => {
    if (mode === 'photo') renderSinglePhoto();
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker 註冊略過:', err);
      });
    });
  }

  loadSavedSettings();
  syncControlsUI();
})();
