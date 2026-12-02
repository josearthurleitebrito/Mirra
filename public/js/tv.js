(() => {
  const RTC_CONFIG = {
    iceServers: []
  };

  const SILENT_WAV_DATA_URI =
    'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  const FIT_MODES = [
    { key: 'contain', cls: '', label: 'Ajuste: Conter (16:9)' },
    { key: 'cover', cls: 'fit-cover', label: 'Ajuste: Preencher (21:9)' },
    { key: 'fill', cls: 'fit-fill', label: 'Ajuste: Esticar' }
  ];

  const VOLUME_STEPS = [100, 75, 50, 25];

  const myDevice = window.MirraDevice
    ? window.MirraDevice.detect()
    : {
        kind: 'tv',
        deviceName: 'Smart TV / Receptor',
        osName: 'TV',
        browser: 'Navegador',
        isLocalhost: location.hostname === 'localhost' || location.hostname === '127.0.0.1',
        resolution: `${window.innerWidth}x${window.innerHeight}`
      };

  const socket = io({
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 3000
  });

  const stage = document.getElementById('stage');
  const tvVideo = document.getElementById('tvVideo');
  const blackoutLayer = document.getElementById('blackoutLayer');
  const waitingOverlay = document.getElementById('waitingOverlay');
  const waitingText = document.getElementById('waitingText');
  const btnActivate = document.getElementById('btnActivate');
  const subStatus = document.getElementById('subStatus');
  const tvSelfBadge = document.getElementById('tvSelfBadge');
  const tvSenderBadge = document.getElementById('tvSenderBadge');
  const localMirrorToast = document.getElementById('localMirrorToast');
  const btnDismissMirrorToast = document.getElementById('btnDismissMirrorToast');
  const tvMuteFeedback = document.getElementById('tvMuteFeedback');
  const tvMuteFeedbackIcon = document.getElementById('tvMuteFeedbackIcon');
  const tvMuteFeedbackText = document.getElementById('tvMuteFeedbackText');

  // PIN Overlay
  const pinOverlay = document.getElementById('pinOverlay');
  const pinStatusText = document.getElementById('pinStatusText');
  const pinDigitsDisplay = document.getElementById('pinDigitsDisplay');
  const pinPad = document.getElementById('pinPad');

  // Menu da TV
  const btnToggleMenu = document.getElementById('btnToggleMenu');
  const tvMenuPanel = document.getElementById('tvMenuPanel');
  const btnCloseMenu = document.getElementById('btnCloseMenu');
  const menuSelfDevice = document.getElementById('menuSelfDevice');
  const menuSenderDevice = document.getElementById('menuSenderDevice');
  const menuStreamInfo = document.getElementById('menuStreamInfo');
  const btnMenuMute = document.getElementById('btnMenuMute');
  const btnMenuFullscreen = document.getElementById('btnMenuFullscreen');
  const btnMenuFit = document.getElementById('btnMenuFit');
  const btnMenuVolume = document.getElementById('btnMenuVolume');
  const btnMenuReconnect = document.getElementById('btnMenuReconnect');

  const ICON_SPEAKER_MUTED =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
  const ICON_SPEAKER_ACTIVE =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  const ICON_SCREEN =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/></svg>';

  let pc = null;
  let remoteStream = null;
  let pendingCandidates = [];
  let currentSenderIp = null;
  let senderSummary = null;
  let isStreamActive = false;
  let audioUnlockedByUser = false;
  let explicitlyMutedByUser = false;
  let autoGestureRequested = false;
  let mirrorToastDismissed = false;
  let wakeLockSentinel = null;
  let reconnectTimer = null;
  let latencyMonitorTimer = null;
  let idleTimer = null;
  let muteToastTimer = null;
  let fitIndex = 0;
  let volumePercent = 100;
  let isPaused = false;
  let isBlackout = false;
  let enteredPin = sessionStorage.getItem('mirra_pin') || '';

  // Wake Lock p/ impedir a TV/celular de desligar a tela no meio de filmes longos
  async function acquireWakeLock() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return;
    try {
      if (wakeLockSentinel) return;
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } catch (_err) {}
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isStreamActive) {
      acquireWakeLock();
    }
  });

  function showHudToast(iconHtml, message, isWarning = false) {
    if (!tvMuteFeedback) return;
    if (muteToastTimer) {
      clearTimeout(muteToastTimer);
      muteToastTimer = null;
    }

    tvMuteFeedback.classList.remove('hidden', 'muted-state', 'unmuted-state');
    tvMuteFeedback.classList.add(isWarning ? 'muted-state' : 'unmuted-state');
    tvMuteFeedbackIcon.innerHTML = iconHtml;
    tvMuteFeedbackText.textContent = message;

    muteToastTimer = setTimeout(() => {
      tvMuteFeedback.classList.add('hidden');
    }, 2000);
  }

  function showTemporaryMuteFeedback(isMuted) {
    showHudToast(
      isMuted ? ICON_SPEAKER_MUTED : ICON_SPEAKER_ACTIVE,
      isMuted ? 'Áudio silenciado' : 'Áudio ativado',
      isMuted
    );
  }

  function emitTvState() {
    socket.emit('tv-update-state', {
      audioReady: audioUnlockedByUser,
      tvMuted: Boolean(tvVideo.muted),
      volume: volumePercent,
      fitMode: FIT_MODES[fitIndex].key,
      paused: isPaused,
      blackout: isBlackout,
      device: myDevice
    });
  }

  const TV_PREFS_KEY = 'mirra_tv_prefs_v1';

  function saveTvPrefs() {
    try {
      localStorage.setItem(
        TV_PREFS_KEY,
        JSON.stringify({
          volumePercent,
          fitKey: FIT_MODES[fitIndex].key
        })
      );
    } catch (_err) {}
  }

  function loadTvPrefs() {
    try {
      const raw = localStorage.getItem(TV_PREFS_KEY);
      if (!raw) return;
      const prefs = JSON.parse(raw);
      if (typeof prefs.volumePercent === 'number') {
        applyVolumePercent(prefs.volumePercent, false);
      }
      if (prefs.fitKey) {
        applyFitModeByKey(prefs.fitKey, false);
      }
    } catch (_err) {}
  }

  function applyFitModeByKey(fitKey, announce = true) {
    const idx = FIT_MODES.findIndex((m) => m.key === fitKey);
    if (idx === -1) return;
    fitIndex = idx;
    tvVideo.classList.remove('fit-cover', 'fit-fill');
    if (FIT_MODES[fitIndex].cls) {
      tvVideo.classList.add(FIT_MODES[fitIndex].cls);
    }
    btnMenuFit.textContent = FIT_MODES[fitIndex].label;
    saveTvPrefs();
    if (announce) {
      showHudToast(ICON_SCREEN, FIT_MODES[fitIndex].label, false);
    }
  }

  function applyVolumePercent(nextPercent, announce = true) {
    volumePercent = Math.max(0, Math.min(100, Math.round(nextPercent)));
    tvVideo.volume = volumePercent / 100;
    btnMenuVolume.textContent = `Volume: ${volumePercent}%`;
    saveTvPrefs();
    if (announce) {
      showHudToast(
        volumePercent === 0 ? ICON_SPEAKER_MUTED : ICON_SPEAKER_ACTIVE,
        `Volume: ${volumePercent}%`,
        volumePercent === 0
      );
    }
  }

  function enhanceAnswerSdp(answerSdp) {
    if (!answerSdp) return answerSdp;

    const lines = answerSdp.split('\r\n');
    const opusPts = new Set();

    for (const line of lines) {
      const m = line.match(/^a=rtpmap:(\d+)\s+([a-zA-Z0-9-]+)\//);
      if (m && m[2].toUpperCase() === 'OPUS') {
        opusPts.add(m[1]);
      }
    }

    let currentMedia = null;
    const out = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (line.startsWith('m=video ')) {
        currentMedia = 'video';
        out.push(line);
        if (lines[i + 1] && lines[i + 1].startsWith('c=')) {
          out.push(lines[++i]);
        }
        out.push('b=AS:16000');
        continue;
      }

      if (line.startsWith('m=audio ')) {
        currentMedia = 'audio';
        out.push(line);
        continue;
      }

      if (line.startsWith('m=')) {
        currentMedia = 'other';
        out.push(line);
        continue;
      }

      if (currentMedia === 'video' && (line.startsWith('b=AS:') || line.startsWith('b=TIAS:'))) {
        continue;
      }

      if (currentMedia === 'video' && line.startsWith('a=fmtp:')) {
        const updatedVideoFmtp = line.replace(
          /profile-level-id=([0-9a-f]{4})([0-9a-f]{2})/gi,
          (_full, prefix, lvl) =>
            `profile-level-id=${prefix}${parseInt(lvl, 16) < 0x2a ? '2a' : lvl}`
        );
        out.push(updatedVideoFmtp);
        continue;
      }

      if (currentMedia === 'audio' && line.startsWith('a=fmtp:')) {
        const m = line.match(/^a=fmtp:(\d+)\s+(.*)$/);
        if (m && opusPts.has(m[1])) {
          let params = m[2];
          if (!params.includes('stereo=')) {
            params += ';stereo=1;sprop-stereo=1;maxaveragebitrate=160000;ptime=10;minptime=10;usedtx=0';
          }
          out.push(`a=fmtp:${m[1]} ${params}`);
          continue;
        }
      }

      out.push(line);
    }

    return out.join('\r\n');
  }

  function updateLocalMirrorNotice() {
    const isSamePc =
      Boolean(myDevice.isLocalhost) ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';

    if (isSamePc && isStreamActive && !mirrorToastDismissed) {
      localMirrorToast.classList.remove('hidden');
    } else {
      localMirrorToast.classList.add('hidden');
    }
  }

  btnDismissMirrorToast.addEventListener('click', () => {
    mirrorToastDismissed = true;
    localMirrorToast.classList.add('hidden');
  });

  blackoutLayer.addEventListener('click', () => {
    isBlackout = false;
    blackoutLayer.classList.add('hidden');
    emitTvState();
    showHudToast(ICON_SCREEN, 'Imagem restaurada', false);
  });

  // Controle do PIN Pad
  function renderPinMask() {
    const padded = enteredPin.padEnd(4, '_').split('').join(' ');
    pinDigitsDisplay.textContent = padded;
  }

  if (pinPad) {
    pinPad.addEventListener('click', (event) => {
      const btn = event.target.closest('button.pin-key');
      if (!btn) return;

      if (btn.dataset.digit !== undefined) {
        if (enteredPin.length < 4) {
          enteredPin += btn.dataset.digit;
          renderPinMask();
        }
        if (enteredPin.length === 4) {
          socket.emit('verify-pin', { pin: enteredPin, role: 'tv' });
        }
      } else if (btn.dataset.action === 'clear') {
        enteredPin = '';
        renderPinMask();
      } else if (btn.dataset.action === 'submit' && enteredPin.length === 4) {
        socket.emit('verify-pin', { pin: enteredPin, role: 'tv' });
      }
    });
  }

  function renderDeviceIdentities() {
    const selfLabel = `${myDevice.deviceName} • ${myDevice.browser}`;
    tvSelfBadge.textContent = `Tela: ${selfLabel}`;
    menuSelfDevice.textContent = `${selfLabel} (${myDevice.resolution})`;

    if (senderSummary && senderSummary.connected) {
      const sDev = senderSummary.device;
      const pcLabel = sDev
        ? `${sDev.deviceName} • ${sDev.browser}`
        : senderSummary.hostName || 'PC Conectado';
      tvSenderBadge.textContent = `PC: ${pcLabel}`;
      tvSenderBadge.classList.add('online');
      tvSenderBadge.classList.remove('muted');
      menuSenderDevice.textContent = `${pcLabel} (${senderSummary.ip || 'LAN'})`;

      if (senderSummary.isStreaming && senderSummary.streamMeta) {
        const meta = senderSummary.streamMeta;
        menuStreamInfo.textContent = `${meta.qualityLabel || 'Ativo'} • ${
          meta.hasAudio ? 'Som Estéreo' : 'Somente imagem'
        }`;
      } else {
        menuStreamInfo.textContent = isStreamActive ? 'Recebendo ao vivo' : 'Conectado (pronto)';
      }
    } else {
      const hostHint = senderSummary && senderSummary.hostName ? ` (${senderSummary.hostName})` : '';
      tvSenderBadge.textContent = `PC${hostHint}: aguardando início`;
      tvSenderBadge.classList.remove('online');
      tvSenderBadge.classList.add('muted');
      menuSenderDevice.textContent = `Aguardando abertura do painel no PC${hostHint}`;
      menuStreamInfo.textContent = 'Em espera';
    }

    btnMenuMute.textContent = tvVideo.muted ? 'Ativar Som' : 'Silenciar Som';
    btnMenuVolume.textContent = `Volume: ${volumePercent}%`;
  }

  function focusActivateButton() {
    if (
      pinOverlay.classList.contains('hidden') &&
      tvMenuPanel.classList.contains('hidden') &&
      !btnActivate.classList.contains('hidden') &&
      !waitingOverlay.classList.contains('hidden')
    ) {
      try {
        btnActivate.focus();
      } catch (_err) {}
    }
  }

  function toggleFullscreen() {
    const isFullscreen =
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement;

    if (isFullscreen) {
      const exit =
        document.exitFullscreen ||
        document.webkitExitFullscreen ||
        document.msExitFullscreen;
      if (typeof exit === 'function') {
        exit.call(document).catch?.(() => {});
      }
      return;
    }

    requestTvFullscreen();
  }

  function requestTvFullscreen() {
    const docEl = document.documentElement;
    const isFullscreen =
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement;

    if (isFullscreen) return;

    const req =
      docEl.requestFullscreen ||
      docEl.webkitRequestFullscreen ||
      docEl.msRequestFullscreen;

    if (typeof req === 'function') {
      try {
        const result = req.call(docEl);
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
        return;
      } catch (_err) {}
    }

    if (typeof tvVideo.webkitEnterFullscreen === 'function') {
      try {
        tvVideo.webkitEnterFullscreen();
      } catch (_err) {}
    }
  }

  function updateOverlayUi() {
    renderDeviceIdentities();
    updateLocalMirrorNotice();

    if (isStreamActive) {
      waitingOverlay.classList.remove('waiting-bg');

      if (audioUnlockedByUser) {
        waitingOverlay.classList.add('hidden');
      } else {
        waitingOverlay.classList.remove('hidden');
        waitingText.textContent = 'Transmissão ao vivo pronta!';
        btnActivate.classList.remove('hidden');
        subStatus.textContent = 'Aperte OK no controle remoto para ouvir o som em tela cheia';
        focusActivateButton();
      }
    } else {
      waitingOverlay.classList.remove('hidden');
      waitingOverlay.classList.add('waiting-bg');
      waitingText.textContent = 'Aguardando transmissão do PC...';

      if (audioUnlockedByUser) {
        btnActivate.classList.add('hidden');
        subStatus.textContent =
          'Tudo pronto nesta TV! Assim que você clicar em Iniciar no PC, a imagem abrirá sozinha.';
      } else {
        btnActivate.classList.remove('hidden');
        subStatus.textContent = socket.connected
          ? 'Conectado na rede Wi-Fi — aguardando início no computador'
          : 'Reconectando ao computador...';
        focusActivateButton();
      }
    }

    resetIdleAutoHide();
  }

  function requestAutoGestureIfNeeded() {
    if (
      audioUnlockedByUser ||
      explicitlyMutedByUser ||
      autoGestureRequested ||
      myDevice.isLocalhost ||
      !pinOverlay.classList.contains('hidden') ||
      !tvMenuPanel.classList.contains('hidden') ||
      waitingOverlay.classList.contains('hidden')
    ) {
      return;
    }

    autoGestureRequested = true;
    setTimeout(() => {
      if (
        !audioUnlockedByUser &&
        !explicitlyMutedByUser &&
        pinOverlay.classList.contains('hidden') &&
        tvMenuPanel.classList.contains('hidden') &&
        !waitingOverlay.classList.contains('hidden')
      ) {
        focusActivateButton();
        socket.emit('tv-request-auto-gesture');
      }
    }, 380);
  }

  async function probeAutoplayAudioPermission() {
    if (audioUnlockedByUser || explicitlyMutedByUser) return;
    try {
      const testAudio = new Audio(SILENT_WAV_DATA_URI);
      testAudio.volume = 0.01;
      await testAudio.play();
      audioUnlockedByUser = true;
      tvVideo.muted = false;
      tvVideo.volume = volumePercent / 100;
      updateOverlayUi();
      emitTvState();
    } catch (_err) {
      // Navegador exige 1 clique/OK — aciona o clique automático via Samsung Remote se pareada
      requestAutoGestureIfNeeded();
    }
  }

  async function tryPlayVideo() {
    if (!tvVideo.srcObject) return;
    acquireWakeLock();

    if (!explicitlyMutedByUser) {
      tvVideo.muted = false;
      tvVideo.volume = volumePercent / 100;
      try {
        await tvVideo.play();
        audioUnlockedByUser = true;
        updateOverlayUi();
        emitTvState();
        return;
      } catch (_err) {
        audioUnlockedByUser = false;
      }
    }

    tvVideo.muted = true;
    try {
      await tvVideo.play();
    } catch (_err) {}
    updateOverlayUi();
    emitTvState();
    requestAutoGestureIfNeeded();
  }

  async function unlockAudioAndFullscreen() {
    explicitlyMutedByUser = false;
    audioUnlockedByUser = true;
    requestTvFullscreen();
    acquireWakeLock();

    try {
      const unlockAudio = new Audio(SILENT_WAV_DATA_URI);
      unlockAudio.volume = 0.01;
      await unlockAudio.play().catch(() => {});
    } catch (_err) {}

    tvVideo.muted = false;
    tvVideo.volume = volumePercent / 100;

    if (tvVideo.srcObject) {
      await tvVideo.play().catch(() => {});
    } else {
      socket.emit('tv-request-stream');
    }

    emitTvState();
    updateOverlayUi();
  }

  function openMenu() {
    tvMenuPanel.classList.remove('hidden');
    stage.classList.remove('idle-playback');
    renderDeviceIdentities();
    try {
      btnCloseMenu.focus();
    } catch (_err) {}
  }

  function closeMenu() {
    tvMenuPanel.classList.add('hidden');
    resetIdleAutoHide();
    focusActivateButton();
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function applyZeroPlayoutDelay(targetPc) {
    if (!targetPc || typeof targetPc.getReceivers !== 'function') return;
    for (const receiver of targetPc.getReceivers()) {
      try {
        if ('playoutDelayHint' in receiver) {
          receiver.playoutDelayHint = 0;
        }
        if ('jitterBufferTarget' in receiver) {
          receiver.jitterBufferTarget = 0;
        }
      } catch (_err) {}
    }
  }

  function stopLowLatencyMonitor() {
    if (latencyMonitorTimer) {
      clearInterval(latencyMonitorTimer);
      latencyMonitorTimer = null;
    }
  }

  /**
   * Mantém jitterBuffer em 0ms nativamente no motor WebRTC (sem alterar playbackRate, que causava
   * oscilação de FPS na TV) e só ressincroniza se o atraso real acumular > 900ms contínuos.
   */
  function startLowLatencyMonitor(targetPc) {
    stopLowLatencyMonitor();

    let prevJbDelay = 0;
    let prevJbEmitted = 0;
    let highLagStreak = 0;
    let lastHardFlushAt = 0;

    latencyMonitorTimer = setInterval(async () => {
      if (pc !== targetPc || isPaused || !tvVideo.srcObject || tvVideo.paused) return;

      applyZeroPlayoutDelay(targetPc);

      try {
        if (tvVideo.buffered && tvVideo.buffered.length > 0) {
          const end = tvVideo.buffered.end(tvVideo.buffered.length - 1);
          if (end - tvVideo.currentTime > 0.65) {
            tvVideo.currentTime = Math.max(0, end - 0.04);
          }
        }
      } catch (_err) {}

      if (typeof targetPc.getStats !== 'function') return;

      try {
        const stats = await targetPc.getStats();
        let jbMs = 0;

        stats.forEach((rep) => {
          if (rep.type === 'inbound-rtp' && rep.kind === 'video') {
            const totalDelay = rep.jitterBufferDelay || 0;
            const totalEmitted = rep.jitterBufferEmittedCount || 0;
            const dDelay = totalDelay - prevJbDelay;
            const dEmitted = totalEmitted - prevJbEmitted;
            prevJbDelay = totalDelay;
            prevJbEmitted = totalEmitted;

            if (dEmitted > 0 && dDelay >= 0) {
              jbMs = (dDelay / dEmitted) * 1000;
            }
          }
        });

        if (jbMs > 900) {
          highLagStreak += 1;
        } else {
          highLagStreak = 0;
        }

        const now = Date.now();
        if (highLagStreak >= 3 && now - lastHardFlushAt > 12000) {
          highLagStreak = 0;
          lastHardFlushAt = now;
          const liveStream = tvVideo.srcObject;
          tvVideo.srcObject = null;
          tvVideo.srcObject = liveStream;
          await tvVideo.play().catch(() => {});
        }
      } catch (_err) {}
    }, 2000);
  }

  function cleanupPeerConnection(resetUi = true) {
    clearReconnectTimer();
    stopLowLatencyMonitor();

    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.close();
      pc = null;
    }

    pendingCandidates = [];
    remoteStream = null;
    tvVideo.srcObject = null;
    isPaused = false;
    isBlackout = false;
    blackoutLayer.classList.add('hidden');

    if (resetUi) {
      isStreamActive = false;
      updateOverlayUi();
    }
  }

  async function addCandidateWithLanFallback(targetPc, candidateInit, peerIp) {
    if (!candidateInit) return;

    try {
      await targetPc.addIceCandidate(new RTCIceCandidate(candidateInit));
    } catch (_err) {}

    if (peerIp && candidateInit.candidate && /[a-z0-9-]+\.local/i.test(candidateInit.candidate)) {
      const ipCandidateStr = candidateInit.candidate.replace(/[a-z0-9-]+\.local/gi, peerIp);
      try {
        await targetPc.addIceCandidate(
          new RTCIceCandidate({
            ...candidateInit,
            candidate: ipCandidateStr
          })
        );
      } catch (_err) {}
    }
  }

  function scheduleStreamRecovery() {
    clearReconnectTimer();
    reconnectTimer = setTimeout(() => {
      if (socket.connected) {
        socket.emit('tv-request-stream');
      }
    }, 2500);
  }

  // Eventos Socket.io
  socket.on('connect', () => {
    socket.emit('register-tv', {
      device: myDevice,
      audioReady: audioUnlockedByUser,
      tvMuted: Boolean(tvVideo.muted),
      volume: volumePercent,
      fitMode: FIT_MODES[fitIndex].key,
      pin: enteredPin
    });
    updateOverlayUi();
  });

  socket.on('pin-required', () => {
    enteredPin = '';
    renderPinMask();
    pinStatusText.textContent = 'Informe o código de 4 dígitos exibido na aba Sistema do PC';
    pinOverlay.classList.remove('hidden');
  });

  socket.on('pin-invalid', () => {
    enteredPin = '';
    renderPinMask();
    pinStatusText.textContent = 'PIN incorreto — tente novamente';
  });

  socket.on('pin-verified', () => {
    if (enteredPin) {
      sessionStorage.setItem('mirra_pin', enteredPin);
    }
    pinOverlay.classList.add('hidden');
    updateOverlayUi();
  });

  socket.on('disconnect', () => {
    cleanupPeerConnection(true);
  });

  socket.on('force-disconnected', () => {
    cleanupPeerConnection(true);
    waitingText.textContent = 'Desconectado pelo painel do PC';
    subStatus.textContent = 'Abra o Menu acima e clique em Reconectar quando quiser voltar';
  });

  socket.on('tv-registered', ({ serverIp, isSenderStreaming, sender }) => {
    pinOverlay.classList.add('hidden');
    if (serverIp) currentSenderIp = serverIp;
    if (sender) senderSummary = sender;
    if (!isSenderStreaming) isStreamActive = false;
    updateOverlayUi();
    probeAutoplayAudioPermission();
  });

  socket.on('sender-info', (sender) => {
    senderSummary = sender;
    renderDeviceIdentities();
  });

  socket.on('remote-set-mute', async ({ muted }) => {
    const targetMuted = Boolean(muted);
    explicitlyMutedByUser = targetMuted;
    if (targetMuted) {
      tvVideo.muted = true;
      showTemporaryMuteFeedback(true);
    } else {
      tvVideo.muted = false;
      tvVideo.volume = volumePercent / 100;
      if (tvVideo.srcObject) {
        try {
          await tvVideo.play();
          audioUnlockedByUser = true;
          showTemporaryMuteFeedback(false);
        } catch (_err) {
          tvVideo.muted = true;
          audioUnlockedByUser = false;
          requestAutoGestureIfNeeded();
        }
      } else {
        showTemporaryMuteFeedback(false);
      }
    }
    updateOverlayUi();
    emitTvState();
  });

  socket.on('remote-control-tv', async (payload = {}) => {
    const { action } = payload;

    if (action === 'volume' && typeof payload.volume === 'number') {
      applyVolumePercent(payload.volume, true);
      if (payload.unmute && tvVideo.muted && audioUnlockedByUser) {
        tvVideo.muted = false;
      }
      renderDeviceIdentities();
      emitTvState();
    } else if (action === 'fit' && payload.fitMode) {
      applyFitModeByKey(payload.fitMode, true);
      emitTvState();
    } else if (action === 'pause') {
      isPaused = Boolean(payload.paused);
      if (tvVideo.srcObject) {
        if (isPaused) {
          tvVideo.pause();
          showHudToast(ICON_SCREEN, 'Imagem pausada', true);
        } else {
          await tvVideo.play().catch(() => {});
          showHudToast(ICON_SCREEN, 'Reprodução retomada', false);
        }
      }
      emitTvState();
    } else if (action === 'blackout') {
      isBlackout = Boolean(payload.blackout);
      blackoutLayer.classList.toggle('hidden', !isBlackout);
      if (!isBlackout) {
        showHudToast(ICON_SCREEN, 'Imagem ativa', false);
      }
      emitTvState();
    }
  });

  socket.on('stream-available', () => {
    subStatus.textContent = 'Sincronizando vídeo na rede local...';
  });

  socket.on('stream-stopped', () => {
    cleanupPeerConnection(true);
  });

  socket.on('webrtc-offer', async ({ senderId, senderIp, sdp }) => {
    if (!senderId || !sdp) return;
    if (senderIp) currentSenderIp = senderIp;

    cleanupPeerConnection(false);

    const currentPc = new RTCPeerConnection(RTC_CONFIG);
    pc = currentPc;
    remoteStream = new MediaStream();

    currentPc.ontrack = (event) => {
      if (pc !== currentPc) return;

      const incomingStream = event.streams && event.streams[0];
      if (incomingStream) {
        if (tvVideo.srcObject !== incomingStream) {
          tvVideo.srcObject = incomingStream;
        }
      } else {
        remoteStream.addTrack(event.track);
        if (tvVideo.srcObject !== remoteStream) {
          tvVideo.srcObject = remoteStream;
        }
      }

      isStreamActive = true;
      applyZeroPlayoutDelay(currentPc);
      startLowLatencyMonitor(currentPc);
      tryPlayVideo();
    };

    currentPc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('webrtc-ice-candidate', {
          targetId: senderId,
          candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate
        });
      }
    };

    const handleStateChange = () => {
      if (pc !== currentPc) return;
      const state = currentPc.connectionState || currentPc.iceConnectionState;

      if (state === 'connected' || state === 'completed') {
        clearReconnectTimer();
      } else if (state === 'failed') {
        cleanupPeerConnection(true);
        scheduleStreamRecovery();
      } else if (state === 'disconnected') {
        scheduleStreamRecovery();
      }
    };

    currentPc.onconnectionstatechange = handleStateChange;
    currentPc.oniceconnectionstatechange = handleStateChange;

    try {
      await currentPc.setRemoteDescription(new RTCSessionDescription(sdp));

      const queued = pendingCandidates;
      pendingCandidates = [];
      for (const item of queued) {
        await addCandidateWithLanFallback(currentPc, item.candidate, item.peerIp || currentSenderIp);
      }

      const answer = await currentPc.createAnswer();
      const enhancedSdp = enhanceAnswerSdp(answer.sdp);

      try {
        await currentPc.setLocalDescription({ type: answer.type, sdp: enhancedSdp });
      } catch (_sdpErr) {
        await currentPc.setLocalDescription(answer);
      }

      socket.emit('webrtc-answer', {
        targetId: senderId,
        sdp: currentPc.localDescription
      });
    } catch (err) {
      console.error('Erro ao negociar WebRTC na TV:', err);
      cleanupPeerConnection(true);
      scheduleStreamRecovery();
    }
  });

  socket.on('webrtc-ice-candidate', async ({ peerIp, candidate }) => {
    if (!pc || !candidate) return;

    if (!pc.remoteDescription || !pc.remoteDescription.type) {
      pendingCandidates.push({ candidate, peerIp });
      return;
    }

    await addCandidateWithLanFallback(pc, candidate, peerIp || currentSenderIp);
  });

  // Controles Locais
  btnActivate.addEventListener('click', unlockAudioAndFullscreen);

  btnToggleMenu.addEventListener('click', () => {
    if (tvMenuPanel.classList.contains('hidden')) {
      openMenu();
    } else {
      closeMenu();
    }
  });

  btnCloseMenu.addEventListener('click', closeMenu);

  waitingOverlay.addEventListener('click', (e) => {
    if (e.target === btnActivate || btnActivate.contains(e.target)) return;
    if (!audioUnlockedByUser && !explicitlyMutedByUser && pinOverlay.classList.contains('hidden')) {
      unlockAudioAndFullscreen();
    }
  });

  btnMenuMute.addEventListener('click', async () => {
    if (tvVideo.muted) {
      await unlockAudioAndFullscreen();
      showTemporaryMuteFeedback(false);
    } else {
      explicitlyMutedByUser = true;
      tvVideo.muted = true;
      renderDeviceIdentities();
      emitTvState();
      showTemporaryMuteFeedback(true);
    }
  });

  btnMenuFullscreen.addEventListener('click', () => {
    toggleFullscreen();
  });

  btnMenuFit.addEventListener('click', () => {
    fitIndex = (fitIndex + 1) % FIT_MODES.length;
    applyFitModeByKey(FIT_MODES[fitIndex].key, true);
    emitTvState();
  });

  btnMenuVolume.addEventListener('click', () => {
    const idx = VOLUME_STEPS.indexOf(volumePercent);
    const next = VOLUME_STEPS[(idx + 1) % VOLUME_STEPS.length];
    applyVolumePercent(next, true);
    emitTvState();
  });

  btnMenuReconnect.addEventListener('click', () => {
    if (!socket.connected) {
      socket.connect();
    }
    socket.emit('register-tv', {
      device: myDevice,
      audioReady: audioUnlockedByUser,
      tvMuted: Boolean(tvVideo.muted),
      volume: volumePercent,
      fitMode: FIT_MODES[fitIndex].key,
      pin: enteredPin
    });
    socket.emit('tv-request-stream');
    closeMenu();
  });

  window.addEventListener('keydown', (event) => {
    if (!pinOverlay.classList.contains('hidden') && /^[0-9]$/.test(event.key)) {
      if (enteredPin.length < 4) {
        enteredPin += event.key;
        renderPinMask();
        if (enteredPin.length === 4) {
          socket.emit('verify-pin', { pin: enteredPin, role: 'tv' });
        }
      }
      return;
    }

    if (isBlackout && (event.key === 'Enter' || event.key === 'Escape')) {
      isBlackout = false;
      blackoutLayer.classList.add('hidden');
      emitTvState();
      return;
    }

    if (event.key === 'Escape' && !tvMenuPanel.classList.contains('hidden')) {
      event.preventDefault();
      closeMenu();
      return;
    }

    if (
      event.key === 'Enter' &&
      pinOverlay.classList.contains('hidden') &&
      tvMenuPanel.classList.contains('hidden') &&
      !waitingOverlay.classList.contains('hidden') &&
      !btnActivate.classList.contains('hidden') &&
      document.activeElement !== btnToggleMenu
    ) {
      event.preventDefault();
      unlockAudioAndFullscreen();
    }
  });

  function resetIdleAutoHide() {
    stage.classList.remove('idle-playback');
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (
        isStreamActive &&
        waitingOverlay.classList.contains('hidden') &&
        tvMenuPanel.classList.contains('hidden') &&
        pinOverlay.classList.contains('hidden')
      ) {
        stage.classList.add('idle-playback');
      }
    }, 3000);
  }

  window.addEventListener('mousemove', resetIdleAutoHide);
  window.addEventListener('touchstart', resetIdleAutoHide, { passive: true });
  window.addEventListener('load', () => {
    loadTvPrefs();
    renderDeviceIdentities();
    focusActivateButton();
  });
})();
