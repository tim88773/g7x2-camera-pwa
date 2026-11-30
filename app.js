/**
 * G7x2 PWA 相機主控邏輯
 * 支援：前後鏡頭切換、畫幅比例切換、即時 WebGL 濾鏡、前鏡頭螢幕補光、
 *       高畫質拍完即產圖、iPhone Web Share 儲存相簿、相簿選圖套濾鏡
 */

(() => {
  const STORAGE_KEY = 'g7x2_camera_settings_v1';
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

  const btnStartCamera = document.getElementById('btn-start-camera');
  const btnImportFallback = document.getElementById('btn-import-fallback');
  const btnExportPhotoTop = document.getElementById('btn-export-photo-top');
  const btnBackCamera = document.getElementById('btn-back-camera');
  const btnFlash = document.getElementById('btn-flash');
  const flashLabel = document.getElementById('flash-label');
  const btnRatio = document.getElementById('btn-ratio');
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
  const resultImage = document.getElementById('result-image');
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
  };

  const sliderVals = {
    intensity: document.getElementById('val-intensity'),
    pink: document.getElementById('val-pink'),
    glow: document.getElementById('val-glow'),
    exposure: document.getElementById('val-exposure'),
  };

  // 應用狀態
  let renderer = null;
  let stream = null;
  let rafId = null;
  let facingMode = 'user'; // 預設前鏡頭，方便自拍體驗
  let ratioIndex = 0;
  let flashOn = false;
  let mode = 'camera'; // 'camera' | 'photo'
  let importedImage = null;
  let currentPresetKey = 'classic';
  let currentParams = { ...window.G7X2_PRESETS.classic };
  let lastCaptureBlob = null;
  let lastCaptureUrl = null;
  let toastTimer = null;

  // 讀取上次儲存的濾鏡設定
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
    } catch {
      // 忽略讀取錯誤
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ preset: currentPresetKey, params: currentParams })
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
    }, 2200);
  }

  // 同步滑桿與預設按鈕 UI
  function syncControlsUI() {
    sliders.intensity.value = Math.round(currentParams.intensity * 100);
    sliders.pink.value = Math.round(currentParams.pink * 100);
    sliders.glow.value = Math.round(currentParams.glow * 100);
    sliders.exposure.value = Math.round(currentParams.exposure * 100);

    sliderVals.intensity.textContent = `${sliders.intensity.value}%`;
    sliderVals.pink.textContent = `${sliders.pink.value}%`;
    sliderVals.glow.textContent = `${sliders.glow.value}%`;
    const exp = Number(sliders.exposure.value);
    sliderVals.exposure.textContent = exp > 0 ? `+${exp}` : `${exp}`;

    presetStrip.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === currentPresetKey);
    });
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

  // 初始化單一 WebGL 渲染器（避免 iOS 雙 Context 記憶體問題）
  function initRenderers() {
    if (!renderer) {
      renderer = new window.G7x2Renderer(canvas);
    }
  }

  // 計算預覽 Canvas 尺寸（平衡清晰度與 60fps 流暢度）
  function getPreviewSize() {
    const rect = viewportFrame.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(360, Math.round(rect.width * dpr));
    const h = Math.max(360, Math.round(rect.height * dpr));
    return { w, h };
  }

  // 持續渲染相機即時畫面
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
          facingMode === 'user'
        );
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  // 繪製匯入的靜態照片
  function renderSinglePhoto() {
    if (!importedImage || !renderer) return;
    const { w, h } = getPreviewSize();
    const srcW = importedImage.width || importedImage.naturalWidth;
    const srcH = importedImage.height || importedImage.naturalHeight;
    renderer.render(
      importedImage,
      srcW,
      srcH,
      w,
      h,
      currentParams,
      false
    );
  }

  // 停止現有相機串流
  function stopCameraStream() {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
  }

  // 啟動相機
  async function startCamera() {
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

      await updateRearTorch();
      startRenderLoop();
    } catch (err) {
      console.error('開啟相機失敗:', err);
      overlayMessage.textContent =
        '無法取得相機權限，請確認已允許 Safari 使用相機，或先從相簿選擇照片套用濾鏡。';
      cameraOverlay.classList.remove('hidden');
    }
  }

  // 後鏡頭手電筒補光控制（部分瀏覽器支援）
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

  // 取得目前裝置 WebGL 支援的最大安全邊長（最高保留 4096px 原圖畫質）
  function getMaxSafeEdge() {
    if (renderer && renderer.gl) {
      const maxTex = renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE) || 4096;
      return Math.min(maxTex, 4096);
    }
    return 4096;
  }

  // 計算高畫質輸出解析度（相簿模式保留原圖完整比例與解析度）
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

  // 快門動畫
  function triggerShutterAnimation() {
    shutterFlash.classList.remove('flash-anim');
    void shutterFlash.offsetWidth;
    shutterFlash.classList.add('flash-anim');
  }

  // 將 DataURL 轉成 Blob（跨瀏覽器最穩定）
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

  // 拍照或輸出相簿套濾鏡成品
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
      if (!isCamera && !importedImage) {
        showToast('請先選擇一張照片');
        return;
      }

      // 前鏡頭補光模擬：全螢幕亮起柔白光 260ms
      if (isCamera && flashOn && facingMode === 'user') {
        screenFlash.classList.add('active');
        await new Promise((resolve) => setTimeout(resolve, 260));
      }

      triggerShutterAnimation();

      const source = isCamera ? video : importedImage;
      const srcW = isCamera ? video.videoWidth : (importedImage.width || importedImage.naturalWidth);
      const srcH = isCamera ? video.videoHeight : (importedImage.height || importedImage.naturalHeight);
      const { outW, outH } = getExportDimensions(srcW, srcH, !isCamera);

      // 直接用同一個 WebGL 畫布以最高解析度渲染一幀並立即匯出
      renderer.render(
        source,
        srcW,
        srcH,
        outW,
        outH,
        currentParams,
        isCamera && facingMode === 'user'
      );

      const dataUrl = canvas.toDataURL('image/jpeg', 0.98);

      if (screenFlash.classList.contains('active')) {
        screenFlash.classList.remove('active');
      }

      // 恢復預覽尺寸
      if (!isCamera) {
        renderSinglePhoto();
      }

      const blob = dataURLToBlob(dataUrl);

      if (lastCaptureUrl) {
        URL.revokeObjectURL(lastCaptureUrl);
      }
      lastCaptureBlob = blob;
      lastCaptureUrl = URL.createObjectURL(blob);

      // 更新左下角最近拍攝縮圖
      lastThumb.src = lastCaptureUrl;
      lastThumb.classList.remove('hidden');
      galleryIcon.classList.add('hidden');

      // 顯示成品預覽視窗，讓使用者一鍵存入相簿或下載
      resultImage.src = lastCaptureUrl;
      resultModal.classList.remove('hidden');
    } catch (err) {
      console.error('產生圖片失敗:', err);
      showToast('產生圖片發生錯誤：' + (err && err.message ? err.message : '請重試'));
    }
  }

  function getFilename() {
    const timestamp = new Date()
      .toISOString()
      .replace(/[-:T.]/g, '')
      .slice(0, 14);
    return `G7x2_${timestamp}.jpg`;
  }

  // 直接下載 JPG 檔案
  function downloadCapturedFile() {
    if (!lastCaptureUrl) return;
    const link = document.createElement('a');
    link.href = lastCaptureUrl;
    link.download = getFilename();
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('圖片已開始下載');
  }

  // 儲存成品到 iPhone 相簿（優先使用 Web Share API，降級為直接下載）
  async function saveCapturedPhoto() {
    if (!lastCaptureBlob || !lastCaptureUrl) return;

    const filename = getFilename();
    const file = new File([lastCaptureBlob], filename, { type: 'image/jpeg' });

    // iOS Safari 支援分享檔案 -> 點「儲存影像」直接進入系統相簿
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'G7x2 濾鏡照片',
        });
        showToast('已完成分享 / 儲存');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    // 桌面或其他瀏覽器：直接下載檔案
    downloadCapturedFile();
  }

  // 僅在超過 WebGL 上限（4096px）時才安全縮放，保留 1200 萬畫素原圖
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

  // 從相簿匯入照片套用 G7x2 濾鏡
  function handleFileSelected(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        initRenderers();
        importedImage = normalizeImageForWebGL(img);
        mode = 'photo';
        cancelAnimationFrame(rafId);
        cameraOverlay.classList.add('hidden');
        resultModal.classList.add('hidden');
        photoModeBar.classList.remove('hidden');
        shutterLabel.classList.remove('hidden');
        renderSinglePhoto();
        showToast('已套用濾鏡！按「儲存／下載」或下方「存圖」即可下載');
      } catch (err) {
        console.error('載入照片失敗:', err);
        showToast('載入照片失敗：' + (err && err.message ? err.message : '請重試'));
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      showToast('無法讀取這張圖片');
      URL.revokeObjectURL(url);
    };
    img.src = url;
    fileInput.value = '';
  }

  // 事件綁定
  btnStartCamera.addEventListener('click', startCamera);
  btnImportFallback.addEventListener('click', () => fileInput.click());
  btnImportAnother.addEventListener('click', () => fileInput.click());
  btnExportPhotoTop.addEventListener('click', capturePhoto);
  btnDownloadFile.addEventListener('click', downloadCapturedFile);
  fileInput.addEventListener('change', handleFileSelected);

  btnBackCamera.addEventListener('click', () => {
    importedImage = null;
    startCamera();
  });

  btnFlash.addEventListener('click', async () => {
    flashOn = !flashOn;
    btnFlash.classList.toggle('active', flashOn);
    flashLabel.textContent = flashOn ? '開' : '關';
    await updateRearTorch();
    showToast(flashOn ? '補光已開啟' : '補光已關閉');
  });

  btnRatio.addEventListener('click', () => {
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

  // 滑桿即時微調
  Object.entries(sliders).forEach(([key, input]) => {
    input.addEventListener('input', () => {
      currentParams[key] = Number(input.value) / 100;
      syncControlsUI();
      saveSettings();
      if (mode === 'photo') renderSinglePhoto();
    });
  });

  btnShutter.addEventListener('click', capturePhoto);

  btnSwitchCamera.addEventListener('click', () => {
    facingMode = facingMode === 'user' ? 'environment' : 'user';
    startCamera();
  });

  btnGallery.addEventListener('click', () => {
    if (lastCaptureUrl) {
      resultImage.src = lastCaptureUrl;
      resultModal.classList.remove('hidden');
    } else {
      fileInput.click();
    }
  });

  btnCloseResult.addEventListener('click', () => {
    resultModal.classList.add('hidden');
  });

  btnSavePhoto.addEventListener('click', saveCapturedPhoto);

  // 視窗尺寸改變時重新渲染靜態相片模式
  window.addEventListener('resize', () => {
    if (mode === 'photo') renderSinglePhoto();
  });

  // 註冊 Service Worker 以支援離線與 PWA 主畫面體驗
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker 註冊略過:', err);
      });
    });
  }

  // 初始化
  loadSavedSettings();
  syncControlsUI();
})();
