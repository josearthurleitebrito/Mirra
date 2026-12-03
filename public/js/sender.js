(() => {
  /**
   * Perfis calibrados para 60 FPS reais e estáveis na LAN sem estouro de pacotes UDP:
   * - Em 60fps usamos degradationPreference: 'maintain-framerate' + scaleResolutionDownBy: 1.0
   *   para o Chrome não cortar os quadros pela metade (60 -> 30fps).
   * - Sem x-google-min-bitrate alto (que gerava rajadas de pacotes/artefatos na imagem).
   */
  const QUALITY_PRESETS = {
    '1080p30_cinema': {
      label: '1080p 30fps Filmes',
      width: 1920,
      height: 1080,
      frameRate: 30,
      minKbps: 600,
      startKbps: 2_500,
      maxKbps: 4_000,
      maxBitrate: 4_000_000,
      degradation: 'maintain-framerate',
      contentHint: 'motion'
    },
    '1080p60_game': {
      label: '1080p 60fps Baixa Latência',
      width: 1920,
      height: 1080,
      frameRate: 60,
      minKbps: 800,
      startKbps: 3_000,
      maxKbps: 5_000,
      maxBitrate: 5_000_000,
      degradation: 'maintain-framerate',
      contentHint: 'motion'
    },
    '1080p30_sharp': {
      label: '1080p 30fps Nítido',
      width: 1920,
      height: 1080,
      frameRate: 30,
      minKbps: 600,
      startKbps: 2_800,
      maxKbps: 4_500,
      maxBitrate: 4_500_000,
      degradation: 'balanced',
      contentHint: 'detail'
    },
    '720p60_light': {
      label: '720p 60fps Leve',
      width: 1280,
      height: 720,
      frameRate: 60,
      minKbps: 400,
      startKbps: 1_800,
      maxKbps: 2_800,
      maxBitrate: 2_800_000,
      degradation: 'maintain-framerate',
      contentHint: 'motion'
    }
  };

  const RTC_CONFIG = {
    iceServers: []
  };

  const myDevice = window.MirraDevice ? window.MirraDevice.detect() : {
    kind: 'pc',
    deviceName: 'Computador',
    osName: 'Desktop',
    browser: 'Navegador Web',
    resolution: `${window.innerWidth}x${window.innerHeight}`,
    isLocalhost: location.hostname === 'localhost',
    isSecureContext: Boolean(window.isSecureContext),
    isEmbeddedWebview: false,
    canCaptureScreen: Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia),
    canCaptureSystemAudio: true,
    hasWebRTC: typeof RTCPeerConnection !== 'undefined'
  };

  const socket = io();

  // Menu & Abas
  const menuTabs = document.querySelectorAll('.menu-tab[data-tab]');
  const tabPanels = document.querySelectorAll('.tab-panel');
  const menuTvCount = document.getElementById('menuTvCount');
  const receiverSummaryChip = document.getElementById('receiverSummaryChip');
  const presetCards = document.querySelectorAll('.preset-card[data-preset]');
  const headerPresetPill = document.getElementById('headerPresetPill');
  const headerLanIp = document.getElementById('headerLanIp');
  const headerPresetText = document.getElementById('headerPresetText');
  const btnToggleParams = document.getElementById('btnToggleParams');
  const btnCloseParams = document.getElementById('btnCloseParams');
  const cinemaParamsDrawer = document.getElementById('cinemaParamsDrawer');
  const dockIdleStatus = document.getElementById('dockIdleStatus');

  // Avisos e Identificação
  const hostSubtitle = document.getElementById('hostSubtitle');
  const webviewWarning = document.getElementById('webviewWarning');
  const webviewName = document.getElementById('webviewName');
  const btnOpenExternalBrowser = document.getElementById('btnOpenExternalBrowser');
  const secureContextWarning = document.getElementById('secureContextWarning');
  const receiverSuggestionBanner = document.getElementById('receiverSuggestionBanner');
  const suggestedDeviceLabel = document.getElementById('suggestedDeviceLabel');
  const sameMachineTvWarning = document.getElementById('sameMachineTvWarning');
  const btnCloseSameMachineWarning = document.getElementById('btnCloseSameMachineWarning');
  const errorBanner = document.getElementById('errorBanner');

  // Rodapé de Status da TV Conectada
  const remoteDeviceTitle = document.getElementById('remoteDeviceTitle');
  const tvStatusDot = document.getElementById('tvStatusDot');
  const connectorLabel = document.getElementById('connectorLabel');

  // Controles de Transmissão e TV
  const btnStart = document.getElementById('btnStart');
  const btnStop = document.getElementById('btnStop');
  const btnSwitchSource = document.getElementById('btnSwitchSource');
  const btnRemoteMuteTv = document.getElementById('btnRemoteMuteTv');
  const remoteMuteIcon = document.getElementById('remoteMuteIcon');
  const remoteMuteLabel = document.getElementById('remoteMuteLabel');
  const tvQuickRemoteBar = document.getElementById('tvQuickRemoteBar');
  const btnTvVolDown = document.getElementById('btnTvVolDown');
  const btnTvVolUp = document.getElementById('btnTvVolUp');
  const tvVolumeSlider = document.getElementById('tvVolumeSlider');
  const tvVolumeLabel = document.getElementById('tvVolumeLabel');
  const btnTvFitMode = document.getElementById('btnTvFitMode');
  const btnTvPause = document.getElementById('btnTvPause');
  const qualitySelect = document.getElementById('qualitySelect');
  const codecSelect = document.getElementById('codecSelect');
  const audioToggleSelect = document.getElementById('audioToggleSelect');
  const previewToggleSelect = document.getElementById('previewToggleSelect');
  const previewWrapper = document.getElementById('previewWrapper');
  const previewVideo = document.getElementById('previewVideo');
  const previewPlaceholder = document.getElementById('previewPlaceholder');
  const previewMeta = document.getElementById('previewMeta');
  const previewResolution = document.getElementById('previewResolution');
  const previewAudioStatus = document.getElementById('previewAudioStatus');
  const liveTelemetryBar = document.getElementById('liveTelemetryBar');
  const telFps = document.getElementById('telFps');
  const telBitrate = document.getElementById('telBitrate');
  const telRtt = document.getElementById('telRtt');
  const telCodec = document.getElementById('telCodec');
  const streamDot = document.getElementById('streamDot');

  // Rede, QR Code & Segurança PIN
  const qrCardTitle = document.getElementById('qrCardTitle');
  const qrCardSub = document.getElementById('qrCardSub');
  const qrModeBtns = document.querySelectorAll('.qr-mode-btn[data-qr-mode]');
  const btnAutoLaunchTv = document.getElementById('btnAutoLaunchTv');
  const autoLaunchTvLabel = document.getElementById('autoLaunchTvLabel');
  const btnDiscoverTvsPanel = document.getElementById('btnDiscoverTvsPanel');
  const tvLauncherModal = document.getElementById('tvLauncherModal');
  const btnRescanTvs = document.getElementById('btnRescanTvs');
  const btnCloseTvLauncher = document.getElementById('btnCloseTvLauncher');
  const tvLaunchStatusBanner = document.getElementById('tvLaunchStatusBanner');
  const discoveredTvsList = document.getElementById('discoveredTvsList');
  const manualTvIpInput = document.getElementById('manualTvIpInput');
  const btnLaunchManualIp = document.getElementById('btnLaunchManualIp');
  const tvUrlText = document.getElementById('tvUrlText');
  const btnCopyUrl = document.getElementById('btnCopyUrl');
  const qrCodeImg = document.getElementById('qrCodeImg');
  const qrLoading = document.getElementById('qrLoading');
  const interfaceSelect = document.getElementById('interfaceSelect');
  const pinToggleSelect = document.getElementById('pinToggleSelect');
  const pinActiveBox = document.getElementById('pinActiveBox');
  const pinCodeValue = document.getElementById('pinCodeValue');
  const btnRegeneratePin = document.getElementById('btnRegeneratePin');

  // Dispositivos & Diagnóstico
  const senderDetailsBox = document.getElementById('senderDetailsBox');
  const receiversCountBadge = document.getElementById('receiversCountBadge');
  const receiversList = document.getElementById('receiversList');
  const diagChecklist = document.getElementById('diagChecklist');
  const btnRunLoopbackTest = document.getElementById('btnRunLoopbackTest');
  const loopbackTestResult = document.getElementById('loopbackTestResult');
  const loopbackTestValue = document.getElementById('loopbackTestValue');
  const firewallCmd = document.getElementById('firewallCmd');
  const btnCopyFirewall = document.getElementById('btnCopyFirewall');
  const btnShutdownServer = document.getElementById('btnShutdownServer');

  previewVideo.muted = true;
  previewVideo.volume = 0;

  let localStream = null;
  let hostName = '';
  let currentNetworkData = null;
  let connectedReceivers = [];
  let sameMachineWarningDismissed = false;
  let isRemoteTvMuted = false;
  let remoteTvVolume = 100;
  let remoteTvFit = 'contain';
  let remoteTvPaused = false;
  let activeQrMode = 'tv';
  let statsInterval = null;
  const lastBytesByTv = new Map();
  const peerConnections = new Map();
  const pendingIceCandidates = new Map();

  const SVG_MUTE_TV =
    '<svg class="m-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
  const SVG_UNMUTE_TV =
    '<svg class="m-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';

  function getActivePreset() {
    return QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS['1080p30_cinema'];
  }

  const FIT_LABELS = {
    contain: 'Tela: 16:9',
    cover: 'Tela: 21:9 (Sem barras)',
    fill: 'Tela: Esticar'
  };

  function updateRemoteMuteButtonUi() {
    if (!btnRemoteMuteTv) return;
    btnRemoteMuteTv.classList.toggle('tv-is-muted', isRemoteTvMuted);
    remoteMuteIcon.innerHTML = isRemoteTvMuted ? SVG_UNMUTE_TV : SVG_MUTE_TV;
    remoteMuteLabel.textContent = isRemoteTvMuted ? 'Ativar Som na TV' : 'Mutar na TV';

    if (tvVolumeSlider) tvVolumeSlider.value = String(remoteTvVolume);
    if (tvVolumeLabel) tvVolumeLabel.textContent = `${remoteTvVolume}%`;
    if (btnTvFitMode) btnTvFitMode.textContent = FIT_LABELS[remoteTvFit] || 'Tela: 16:9';
    if (btnTvPause) {
      btnTvPause.textContent = remoteTvPaused ? 'Retomar TV' : 'Pausar TV';
      btnTvPause.classList.toggle('tv-is-muted', remoteTvPaused);
    }
  }

  function updateTvQuickBarVisibility() {
    if (!tvQuickRemoteBar) return;
    const shouldShow = Boolean(localStream) || connectedReceivers.length > 0;
    tvQuickRemoteBar.classList.toggle('hidden', !shouldShow);
  }

  function renderQrCardByMode() {
    qrModeBtns.forEach((btn) => {
      const active = btn.dataset.qrMode === activeQrMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (!currentNetworkData) return;

    if (activeQrMode === 'remote') {
      qrCardTitle.textContent = 'Controle no Celular';
      qrCardSub.textContent = 'Controle volume, pausa e zoom direto do sofá';
      tvUrlText.textContent = currentNetworkData.remoteUrl;
      if (btnAutoLaunchTv) btnAutoLaunchTv.classList.add('hidden');
      if (currentNetworkData.remoteQrCodeDataUrl) {
        qrCodeImg.src = currentNetworkData.remoteQrCodeDataUrl;
      }
    } else {
      qrCardTitle.textContent = 'Conectar Smart TV';
      qrCardSub.textContent = 'Acesso direto pelo navegador da TV';
      tvUrlText.textContent = currentNetworkData.tvUrl;
      if (btnAutoLaunchTv) btnAutoLaunchTv.classList.remove('hidden');
      if (currentNetworkData.qrCodeDataUrl) {
        qrCodeImg.src = currentNetworkData.qrCodeDataUrl;
      }
    }
  }

  qrModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeQrMode = btn.dataset.qrMode || 'tv';
      saveSenderPrefs();
      renderQrCardByMode();
    });
  });

  const HEADER_PRESET_LABELS = {
    '1080p30_cinema': '1080p · 30 Hz',
    '1080p60_game': '1080p · 60 Hz',
    '1080p30_sharp': '1080p · Texto',
    '720p60_light': '720p · 60 Hz'
  };

  function syncPresetCardsUi(selectedKey) {
    presetCards.forEach((card) => {
      const isSelected = card.dataset.preset === selectedKey;
      card.classList.toggle('active', isSelected);
      card.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
    if (qualitySelect.value !== selectedKey && QUALITY_PRESETS[selectedKey]) {
      qualitySelect.value = selectedKey;
    }
    if (headerPresetText) {
      headerPresetText.textContent = HEADER_PRESET_LABELS[selectedKey] || '1080p · 30 Hz';
    }
  }

  function setParamsDrawerOpen(shouldOpen) {
    if (!cinemaParamsDrawer) return;
    cinemaParamsDrawer.classList.toggle('hidden', !shouldOpen);
    if (btnToggleParams) {
      btnToggleParams.classList.toggle('drawer-open', shouldOpen);
      btnToggleParams.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
    }
  }

  function toggleParamsDrawer() {
    if (!cinemaParamsDrawer) return;
    const willOpen = cinemaParamsDrawer.classList.contains('hidden');
    setParamsDrawerOpen(willOpen);
  }

  if (btnToggleParams) {
    btnToggleParams.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleParamsDrawer();
    });
  }

  if (btnCloseParams) {
    btnCloseParams.addEventListener('click', () => setParamsDrawerOpen(false));
  }

  document.addEventListener('click', (e) => {
    if (
      cinemaParamsDrawer &&
      !cinemaParamsDrawer.classList.contains('hidden') &&
      !cinemaParamsDrawer.contains(e.target) &&
      (!btnToggleParams || !btnToggleParams.contains(e.target)) &&
      (!headerPresetPill || !headerPresetPill.contains(e.target))
    ) {
      setParamsDrawerOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && cinemaParamsDrawer && !cinemaParamsDrawer.classList.contains('hidden')) {
      setParamsDrawerOpen(false);
    }
  });

  if (headerPresetPill) {
    headerPresetPill.addEventListener('click', (e) => {
      e.stopPropagation();
      switchTab('transmitir');
      setParamsDrawerOpen(true);
    });
  }

  const SENDER_PREFS_KEY = 'mirra_sender_prefs_v4';

  function saveSenderPrefs() {
    try {
      const prefs = {
        preset: qualitySelect.value,
        codec: codecSelect.value,
        audio: audioToggleSelect.value,
        preview: previewToggleSelect.value,
        qrMode: activeQrMode
      };
      localStorage.setItem(SENDER_PREFS_KEY, JSON.stringify(prefs));
    } catch (_err) {}
  }

  function loadSenderPrefs() {
    try {
      const raw = localStorage.getItem(SENDER_PREFS_KEY);
      if (!raw) return;
      const prefs = JSON.parse(raw);
      if (prefs.preset && QUALITY_PRESETS[prefs.preset]) {
        syncPresetCardsUi(prefs.preset);
      }
      if (prefs.codec && ['h264', 'vp8', 'vp9'].includes(prefs.codec)) {
        codecSelect.value = prefs.codec;
      }
      if (prefs.audio && ['on', 'off'].includes(prefs.audio)) {
        audioToggleSelect.value = prefs.audio;
      }
      if (prefs.preview && ['on', 'off'].includes(prefs.preview)) {
        previewToggleSelect.value = prefs.preview;
        updatePreviewVisibility();
      }
      if (prefs.qrMode && ['tv', 'remote'].includes(prefs.qrMode)) {
        activeQrMode = prefs.qrMode;
      }
    } catch (_err) {}
  }

  presetCards.forEach((card) => {
    card.addEventListener('click', () => {
      const key = card.dataset.preset;
      syncPresetCardsUi(key);
      saveSenderPrefs();
      applySelectedQualityLive();
    });
  });

  // Navegação por Abas
  function switchTab(tabName) {
    menuTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    tabPanels.forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
  }

  menuTabs.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  receiverSummaryChip.addEventListener('click', () => switchTab('dispositivos'));

  function updateLocalSameMachineWarning() {
    const hasLocalTvTab = connectedReceivers.some((tv) => tv.isLocal);
    if (!hasLocalTvTab) {
      sameMachineWarningDismissed = false;
      sameMachineTvWarning.classList.add('hidden');
      return;
    }
    sameMachineTvWarning.classList.toggle('hidden', sameMachineWarningDismissed);
  }

  if (btnCloseSameMachineWarning) {
    btnCloseSameMachineWarning.addEventListener('click', () => {
      sameMachineWarningDismissed = true;
      sameMachineTvWarning.classList.add('hidden');
    });
  }

  function renderLocalDeviceIdentity() {
    if (hostName) {
      hostSubtitle.textContent = `Tela e som de ${hostName} na sua TV, sem cabos`;
    }

    if (myDevice.isEmbeddedWebview) {
      webviewName.textContent = myDevice.browser;
      webviewWarning.classList.remove('hidden');
    } else if (!myDevice.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      secureContextWarning.classList.remove('hidden');
    }

    if (myDevice.kind !== 'pc') {
      suggestedDeviceLabel.textContent = myDevice.deviceName;
      receiverSuggestionBanner.classList.remove('hidden');
    }

    const pcName = hostName
      ? `${hostName} (${myDevice.deviceName})`
      : myDevice.deviceName;
    const pcSub = [
      myDevice.osName,
      myDevice.browser,
      `Monitor ${myDevice.resolution}`,
      currentNetworkData && currentNetworkData.ip ? `IP ${currentNetworkData.ip}` : null
    ]
      .filter(Boolean)
      .join(' · ');

    const capBadge = myDevice.canCaptureScreen
      ? '<span class="m-badge m-badge-live">Captura Liberada</span>'
      : '<span class="m-badge">Abra no Chrome / Edge</span>';

    senderDetailsBox.innerHTML = `
      <div class="device-row-card">
        <div class="dev-left">
          <div class="dev-avatar" aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
          </div>
          <div class="receiver-info">
            <strong>${escapeHtml(pcName)}</strong>
            <small>${escapeHtml(pcSub)}</small>
          </div>
        </div>
        <div class="dev-pills-group">
          ${capBadge}
        </div>
      </div>
    `;

    renderDiagnostics();
  }

  function renderDiagnostics() {
    const items = [
      {
        label: 'Servidor Local (Socket.io)',
        status: socket.connected ? 'Conectado' : 'Reconectando...',
        level: socket.connected ? 'diag-ok' : 'diag-warn'
      },
      {
        label: 'Contexto Seguro (localhost)',
        status: myDevice.isSecureContext ? 'Ativo' : 'Use http://localhost:3000',
        level: myDevice.isSecureContext ? 'diag-ok' : 'diag-fail'
      },
      {
        label: 'Captura de Tela (getDisplayMedia)',
        status: myDevice.canCaptureScreen
          ? 'Disponível'
          : myDevice.isEmbeddedWebview
          ? 'Abra no Chrome/Edge externo'
          : 'Indisponível',
        level: myDevice.canCaptureScreen ? 'diag-ok' : 'diag-fail'
      },
      {
        label: 'Áudio Estéreo HQ (Opus 256 kbps)',
        status: myDevice.canCaptureSystemAudio ? 'Suportado' : 'Parcial / Somente vídeo',
        level: myDevice.canCaptureSystemAudio ? 'diag-ok' : 'diag-warn'
      },
      {
        label: 'Streaming Direto na Rede Local (WebRTC)',
        status: myDevice.hasWebRTC ? 'Ativo' : 'Indisponível',
        level: myDevice.hasWebRTC ? 'diag-ok' : 'diag-fail'
      }
    ];

    diagChecklist.innerHTML = items
      .map(
        (item) =>
          `<li class="diag-item"><span>${escapeHtml(item.label)}</span><span class="${item.level}">${escapeHtml(item.status)}</span></li>`
      )
      .join('');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showError(msg) {
    if (!msg) {
      errorBanner.textContent = '';
      errorBanner.classList.add('hidden');
      return;
    }
    errorBanner.textContent = msg;
    errorBanner.classList.remove('hidden');
  }

  async function loadNetworkInfo(selectedIp) {
    try {
      const query = selectedIp ? `?ip=${encodeURIComponent(selectedIp)}` : '';
      const response = await fetch(`/api/info${query}`);
      if (!response.ok) throw new Error('Falha ao obter IP');
      const data = await response.json();

      currentNetworkData = data;
      hostName = data.hostName || hostName;
      if (headerLanIp && data.ip) {
        headerLanIp.textContent = data.ip;
      }
      renderLocalDeviceIdentity();

      renderQrCardByMode();
      if (data.qrCodeDataUrl) {
        qrCodeImg.classList.remove('hidden');
        qrLoading.classList.add('hidden');
      }

      if (Array.isArray(data.interfaces)) {
        interfaceSelect.innerHTML = data.interfaces
          .map((iface) => {
            const tag = iface.isVirtual ? ' (Virtual / VPN)' : ' (Rede Local)';
            const isSelected = iface.ip === data.ip ? 'selected' : '';
            return `<option value="${escapeHtml(iface.ip)}" ${isSelected}>${escapeHtml(iface.name)} — ${escapeHtml(iface.ip)}${tag}</option>`;
          })
          .join('');
      }
    } catch (_err) {
      tvUrlText.textContent = 'Erro ao detectar IP local';
      qrLoading.textContent = 'QR Code indisponível';
    }
  }

  let lastLaunchedTvIp = '';

  function renderReceivers(tvs) {
    connectedReceivers = Array.isArray(tvs) ? tvs : [];
    const count = connectedReceivers.length;

    menuTvCount.textContent = String(count);
    menuTvCount.classList.toggle('online', count > 0);
    receiversCountBadge.textContent = count === 1 ? '1 conectado' : `${count} conectados`;
    updateLocalSameMachineWarning();

    if (count === 0) {
      tvStatusDot.classList.remove('connected');
      remoteDeviceTitle.textContent = 'Smart TV';
      receiversList.innerHTML =
        '<p class="empty-state">Nenhuma TV conectada ainda. Abra o link na sua Smart TV para ela aparecer aqui automaticamente.</p>';
      updateConnectionStateLabel();
      updateTvQuickBarVisibility();
      return;
    }

    // Se a TV recém-acionada pelo lançador Samsung acabou de conectar ao /tv, fecha o modal automaticamente!
    if (
      lastLaunchedTvIp &&
      tvLauncherModal &&
      !tvLauncherModal.classList.contains('hidden') &&
      connectedReceivers.some((tv) => tv.ip === lastLaunchedTvIp)
    ) {
      lastLaunchedTvIp = '';
      setTvLaunchStatus('<strong>Conectada ao Mirra!</strong> Sua Smart TV já está pronta na tela.', false);
      setTimeout(() => {
        if (tvLauncherModal && !tvLauncherModal.classList.contains('hidden')) {
          tvLauncherModal.classList.add('hidden');
          setTvLaunchStatus('');
        }
      }, 900);
    }

    tvStatusDot.classList.add('connected');
    const primary = connectedReceivers[0];
    if (typeof primary.tvMuted === 'boolean') isRemoteTvMuted = primary.tvMuted;
    if (typeof primary.volume === 'number') remoteTvVolume = primary.volume;
    if (typeof primary.fitMode === 'string') remoteTvFit = primary.fitMode;
    if (typeof primary.paused === 'boolean') remoteTvPaused = primary.paused;
    updateRemoteMuteButtonUi();
    updateTvQuickBarVisibility();
    const primaryName = primary.nickname
      ? primary.nickname
      : primary.device && primary.device.deviceName
      ? primary.device.deviceName
      : 'Smart TV';

    remoteDeviceTitle.textContent =
      count === 1 ? primaryName : `${primaryName} (+${count - 1})`;
    updateConnectionStateLabel();

    receiversList.innerHTML = connectedReceivers
      .map((tv) => {
        const dev = tv.device || {};
        const baseTitle = dev.deviceName
          ? `${dev.deviceName} (${dev.osName || 'Receptor'})`
          : 'Dispositivo Receptor';
        const title = tv.nickname ? `${tv.nickname} — ${baseTitle}` : baseTitle;
        const sub = [
          dev.browser || 'Navegador',
          tv.isLocal ? 'Aba neste mesmo PC' : tv.ip || 'LAN',
          dev.resolution ? `Tela ${dev.resolution}` : null,
          tv.audioReady ? 'Áudio liberado' : 'Áudio pendente'
        ]
          .filter(Boolean)
          .join(' • ');

        return `
          <div class="receiver-item">
            <div class="dev-left">
              <div class="dev-avatar" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="7" y1="22" x2="17" y2="22"/></svg>
              </div>
              <div class="receiver-info">
                <strong>${escapeHtml(title)}</strong>
                <small>${escapeHtml(sub)}</small>
              </div>
            </div>
            <div class="receiver-actions">
              <button type="button" class="btn btn-secondary" data-action="refresh" data-tv-id="${escapeHtml(tv.id)}">
                Reconectar Vídeo
              </button>
              <button type="button" class="btn btn-danger" data-action="disconnect" data-tv-id="${escapeHtml(tv.id)}">
                Desconectar
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function updateConnectionStateLabel() {
    if (!connectorLabel) return;
    const isLive = Boolean(localStream);
    const hasTv = connectedReceivers.length > 0;

    connectorLabel.classList.toggle('is-online', hasTv);
    if (isLive && hasTv) {
      connectorLabel.textContent = 'Transmitindo';
    } else if (hasTv) {
      connectorLabel.textContent = 'Conectada';
    } else if (isLive) {
      connectorLabel.textContent = 'Capturando';
    } else {
      connectorLabel.textContent = 'Aguardando';
    }
  }

  receiversList.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const tvId = btn.dataset.tvId;
    const action = btn.dataset.action;

    if (action === 'disconnect' && tvId) {
      socket.emit('sender-disconnect-tv', { tvId });
    } else if (action === 'refresh' && tvId) {
      if (localStream) {
        createOfferForTv(tvId);
      } else {
        socket.emit('sender-refresh-tv', { tvId });
      }
    }
  });

  function updatePreviewVisibility() {
    const showPreview = previewToggleSelect.value !== 'off';
    previewWrapper.classList.toggle('preview-hidden', !showPreview);

    if (!localStream) return;

    if (showPreview) {
      previewVideo.srcObject = localStream;
      previewVideo.play().catch(() => {});
      previewPlaceholder.classList.add('hidden');
    } else {
      previewVideo.pause();
      previewVideo.srcObject = null;
      previewPlaceholder.classList.remove('hidden');
      previewPlaceholder.querySelector('span').textContent = 'Preview local pausado (Economia de GPU ativa)';
      previewPlaceholder.querySelector('small').textContent =
        'Sua tela continua sendo transmitida em 60 fps para a Smart TV';
    }
  }

  function updateStreamingUi(isStreaming) {
    btnStart.classList.toggle('hidden', isStreaming);
    btnStop.classList.toggle('hidden', !isStreaming);
    previewMeta.classList.toggle('hidden', !isStreaming);
    if (liveTelemetryBar) {
      liveTelemetryBar.classList.toggle('hidden', !isStreaming);
    }
    if (dockIdleStatus) {
      dockIdleStatus.classList.toggle('hidden', isStreaming);
    }
    streamDot.classList.toggle('live', isStreaming);

    if (!isStreaming) {
      if (telFps) telFps.textContent = '--';
      if (telBitrate) telBitrate.textContent = '-- Mbps';
      if (telRtt) telRtt.textContent = '-- ms';
      if (telCodec) telCodec.textContent = '--';
      previewPlaceholder.classList.remove('hidden');
      previewPlaceholder.querySelector('span').textContent = 'Palco pronto para espelhamento';
      previewPlaceholder.querySelector('small').innerHTML =
        'Clique em <strong>Transmitir para TV</strong>, escolha <em>Monitor 1</em> e marque o áudio do sistema';
    } else {
      updateRemoteMuteButtonUi();
      updatePreviewVisibility();
    }

    updateConnectionStateLabel();
    updateTvQuickBarVisibility();
  }

  function applyContentHintToVideoTrack() {
    if (!localStream) return;
    const videoTrack = localStream.getVideoTracks()[0];
    if (!videoTrack || !('contentHint' in videoTrack)) return;

    const preset = getActivePreset();
    videoTrack.contentHint = preset.contentHint || '';
  }

  function updatePreviewMetadata() {
    if (!localStream) return;
    const videoTrack = localStream.getVideoTracks()[0];
    const audioTrack = localStream.getAudioTracks()[0];

    if (videoTrack) {
      const settings = videoTrack.getSettings ? videoTrack.getSettings() : {};
      const width = settings.width || '--';
      const height = settings.height || '--';
      const fps = settings.frameRate ? Math.round(settings.frameRate) : '--';
      previewResolution.textContent = `Captura: ${width}x${height} @ ${fps}fps`;
    }

    if (audioTrack) {
      previewAudioStatus.textContent = 'Som Estéreo Ativo';
      previewAudioStatus.classList.remove('warn');
      previewAudioStatus.classList.add('good');
    } else {
      previewAudioStatus.textContent =
        audioToggleSelect.value === 'off'
          ? 'Somente imagem'
          : 'Sem áudio (não marcado)';
      previewAudioStatus.classList.remove('good');
      previewAudioStatus.classList.toggle('warn', audioToggleSelect.value !== 'off');
    }
  }

  /**
   * Pontua perfis H.264 priorizando Baseline / Constrained Baseline (4200 / 42e0 — zero B-frames e zero
   * fila de reordenação DPB no decodificador de hardware da Smart TV) e Main (4d00), deixando High por último.
   */
  function scoreH264Codec(codec) {
    const fmtp = (codec.sdpFmtpLine || '').toLowerCase();
    let score = 0;

    if (fmtp.includes('packetization-mode=1')) {
      score += 500;
    }

    const match = fmtp.match(/profile-level-id=([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
    if (match) {
      const profileHex = match[1].toLowerCase();
      const constraintHex = match[2].toLowerCase();
      const levelIdc = parseInt(match[3], 16);

      if (profileHex === '42') {
        score += 400; // Baseline / Constrained Baseline: 100% hardware na TV + zero atraso de DPB
      } else if (profileHex === '4d') {
        score += 320; // Main Profile
      } else if (profileHex === '64' && constraintHex !== '00') {
        score += 240; // Constrained High
      } else if (profileHex === '64') {
        score += 100; // High irrestrito por último (aloca DPB grande na TV)
      }

      score += levelIdc;
    }

    return score;
  }

  function preferSelectedCodec(pc) {
    const choice = codecSelect.value;

    try {
      if (typeof RTCRtpSender === 'undefined' || typeof RTCRtpSender.getCapabilities !== 'function') {
        return false;
      }

      const capabilities = RTCRtpSender.getCapabilities('video');
      if (!capabilities || !Array.isArray(capabilities.codecs)) return false;

      const h264Codecs = [];
      const vp9Codecs = [];
      const vp8Codecs = [];
      const auxiliaryCodecs = [];
      const otherCodecs = [];

      for (const codec of capabilities.codecs) {
        const mime = (codec.mimeType || '').toLowerCase();
        if (mime === 'video/h264') {
          h264Codecs.push(codec);
        } else if (mime === 'video/vp9') {
          vp9Codecs.push(codec);
        } else if (mime === 'video/vp8') {
          vp8Codecs.push(codec);
        } else if (mime === 'video/rtx' || mime === 'video/red' || mime === 'video/ulpfec') {
          auxiliaryCodecs.push(codec);
        } else {
          otherCodecs.push(codec);
        }
      }

      h264Codecs.sort((a, b) => scoreH264Codec(b) - scoreH264Codec(a));

      let ordered = [];
      if (choice === 'h264' && h264Codecs.length > 0) {
        // Exclui VP8/VP9/AV1 quando H.264 é escolhido para impedir queda em decodificação por software na Smart TV
        ordered = [...h264Codecs, ...auxiliaryCodecs];
      } else if (choice === 'vp9' && vp9Codecs.length > 0) {
        ordered = [...vp9Codecs, ...h264Codecs, ...vp8Codecs, ...otherCodecs, ...auxiliaryCodecs];
      } else if (vp8Codecs.length > 0) {
        ordered = [...vp8Codecs, ...h264Codecs, ...vp9Codecs, ...otherCodecs, ...auxiliaryCodecs];
      } else {
        return false;
      }

      for (const transceiver of pc.getTransceivers()) {
        const trackKind = transceiver.sender && transceiver.sender.track && transceiver.sender.track.kind;
        if (trackKind === 'video' && typeof transceiver.setCodecPreferences === 'function') {
          transceiver.setCodecPreferences(ordered);
          return true;
        }
      }
    } catch (_err) {}
    return false;
  }

  /**
   * Ajusta b=AS e x-google-start/max-bitrate de forma limpa (sem x-google-min-bitrate alto
   * que causava enchimento artificial de pacotes UDP e artefatos na imagem).
   */
  function enhanceOfferSdp(sdp, preset, { promoteLevel42 = false } = {}) {
    if (!sdp) return sdp;

    const lines = sdp.split('\r\n');
    let currentMedia = null;
    const videoCodecPts = new Set();
    const opusPts = new Set();

    for (const line of lines) {
      const rtpmap = line.match(/^a=rtpmap:(\d+)\s+([a-zA-Z0-9-]+)\//);
      if (rtpmap) {
        const pt = rtpmap[1];
        const codecName = rtpmap[2].toUpperCase();
        if (codecName === 'H264' || codecName === 'VP8' || codecName === 'VP9' || codecName === 'AV1') {
          videoCodecPts.add(pt);
        } else if (codecName === 'OPUS') {
          opusPts.add(pt);
        }
      }
    }

    const existingFmtpPts = new Set();
    const out = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (line.startsWith('m=video ')) {
        currentMedia = 'video';
        out.push(line);
        if (lines[i + 1] && lines[i + 1].startsWith('c=')) {
          out.push(lines[++i]);
        }
        out.push(`b=AS:${preset.maxKbps}`);
        out.push(`b=TIAS:${preset.maxBitrate}`);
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
        const m = line.match(/^a=fmtp:(\d+)\s+(.*)$/);
        if (m && videoCodecPts.has(m[1]) && !m[2].includes('apt=')) {
          existingFmtpPts.add(m[1]);
          let params = m[2];
          if (promoteLevel42) {
            params = params.replace(
              /profile-level-id=([0-9a-f]{4})([0-9a-f]{2})/gi,
              (_full, prefix, lvl) =>
                `profile-level-id=${prefix}${parseInt(lvl, 16) < 0x2a ? '2a' : lvl}`
            );
          }
          if (!params.includes('level-asymmetry-allowed')) {
            params += ';level-asymmetry-allowed=1';
          }
          if (!params.includes('x-google-max-bitrate')) {
            params += `;x-google-min-bitrate=${preset.minKbps};x-google-start-bitrate=${preset.startKbps};x-google-max-bitrate=${preset.maxKbps}`;
          }
          out.push(`a=fmtp:${m[1]} ${params}`);
          continue;
        }
      }

      if (currentMedia === 'audio' && line.startsWith('a=fmtp:')) {
        const m = line.match(/^a=fmtp:(\d+)\s+(.*)$/);
        if (m && opusPts.has(m[1])) {
          let params = m[2];
          if (!params.includes('stereo=')) {
            params += ';stereo=1;sprop-stereo=1;maxaveragebitrate=160000;usedtx=0';
          }
          out.push(`a=fmtp:${m[1]} ${params}`);
          continue;
        }
      }

      out.push(line);

      if (currentMedia === 'video' && line.startsWith('a=rtpmap:')) {
        const m = line.match(/^a=rtpmap:(\d+)\s+([a-zA-Z0-9-]+)\//);
        if (m && videoCodecPts.has(m[1])) {
          const pt = m[1];
          const hasFmtpLater = lines.some((l) => l.startsWith(`a=fmtp:${pt} `));
          if (!hasFmtpLater && !existingFmtpPts.has(pt)) {
            existingFmtpPts.add(pt);
            out.push(
              `a=fmtp:${pt} x-google-min-bitrate=${preset.minKbps};x-google-start-bitrate=${preset.startKbps};x-google-max-bitrate=${preset.maxKbps}`
            );
          }
        }
      }
    }

    return out.join('\r\n');
  }

  async function tuneSenderBitrate(pc, presetOverride = null) {
    const preset = presetOverride || getActivePreset();

    for (const sender of pc.getSenders()) {
      if (!sender.track || typeof sender.getParameters !== 'function') continue;

      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }

        if (sender.track.kind === 'video') {
          params.degradationPreference = preset.degradation || 'maintain-framerate';
          params.encodings[0].maxBitrate = preset.maxBitrate;
          params.encodings[0].maxFramerate = preset.frameRate;
          if (preset.degradation === 'maintain-resolution') {
            params.encodings[0].scaleResolutionDownBy = 1.0;
          } else {
            delete params.encodings[0].scaleResolutionDownBy;
          }
          params.encodings[0].priority = 'high';
          params.encodings[0].networkPriority = 'high';
        } else if (sender.track.kind === 'audio') {
          params.encodings[0].maxBitrate = 160_000;
          params.encodings[0].priority = 'high';
          params.encodings[0].networkPriority = 'high';
        }

        await sender.setParameters(params);
      } catch (_err) {}
    }
  }

  function formatCodecLabel(rawMime) {
    const clean = String(rawMime || '').replace(/^video\//i, '').toUpperCase();
    if (clean === 'H264') return 'H.264';
    return clean || '--';
  }

  function startTelemetryLoop() {
    stopTelemetryLoop();
    statsInterval = setInterval(async () => {
      if (!localStream || peerConnections.size === 0) {
        if (telFps) telFps.textContent = '--';
        if (telBitrate) telBitrate.textContent = '0.0 Mbps';
        if (telRtt) telRtt.textContent = '--';
        if (telCodec) telCodec.textContent = 'Aguardando TV';
        return;
      }

      const [firstTvId, firstPc] = peerConnections.entries().next().value;
      if (!firstPc || typeof firstPc.getStats !== 'function') return;

      try {
        const stats = await firstPc.getStats();
        let videoReport = null;
        let codecLabel = '--';
        let rttSeconds = null;
        let selectedPairId = null;

        stats.forEach((report) => {
          if (report.type === 'outbound-rtp' && report.kind === 'video') {
            videoReport = report;
          } else if (report.type === 'transport' && report.selectedCandidatePairId) {
            selectedPairId = report.selectedCandidatePairId;
          } else if (
            rttSeconds === null &&
            report.type === 'remote-inbound-rtp' &&
            report.kind === 'video' &&
            typeof report.roundTripTime === 'number'
          ) {
            rttSeconds = report.roundTripTime;
          }
        });

        if (selectedPairId && stats.get(selectedPairId)) {
          const pair = stats.get(selectedPairId);
          if (typeof pair.currentRoundTripTime === 'number') {
            rttSeconds = pair.currentRoundTripTime;
          }
        }

        if (rttSeconds === null) {
          stats.forEach((report) => {
            if (
              report.type === 'candidate-pair' &&
              report.state === 'succeeded' &&
              (report.nominated || report.selected) &&
              typeof report.currentRoundTripTime === 'number'
            ) {
              rttSeconds = report.currentRoundTripTime;
            }
          });
        }

        if (!videoReport) return;

        if (videoReport.codecId && stats.get(videoReport.codecId)) {
          codecLabel = formatCodecLabel(stats.get(videoReport.codecId).mimeType);
        }

        const now = videoReport.timestamp || performance.now();
        const bytes = videoReport.bytesSent || 0;
        const framesSent = videoReport.framesSent || 0;
        const prev = lastBytesByTv.get(firstTvId);
        lastBytesByTv.set(firstTvId, { bytes, framesSent, timestamp: now });

        let mbpsValue = '0.0 Mbps';
        let computedFps = videoReport.framesPerSecond ? Math.round(videoReport.framesPerSecond) : null;

        if (prev && now > prev.timestamp) {
          const dtSec = (now - prev.timestamp) / 1000;
          if (bytes >= prev.bytes) {
            const mbps = ((bytes - prev.bytes) * 8) / (dtSec * 1_000_000);
            mbpsValue = `${mbps.toFixed(1)} Mbps`;
          }
          if (!computedFps && framesSent >= prev.framesSent) {
            computedFps = Math.round((framesSent - prev.framesSent) / dtSec);
          }
        }

        const fpsText = computedFps !== null ? `${computedFps}` : '--';
        let rttText = '-- ms';
        if (typeof rttSeconds === 'number') {
          const ms = Math.round(rttSeconds * 1000);
          rttText = ms < 1 ? '<1 ms' : `${ms} ms`;
        }

        if (telFps) telFps.textContent = fpsText;
        if (telBitrate) telBitrate.textContent = mbpsValue;
        if (telRtt) telRtt.textContent = rttText;
        if (telCodec) telCodec.textContent = codecLabel;

        const sentW = videoReport.frameWidth || '';
        const sentH = videoReport.frameHeight || '';
        const resPart = sentW && sentH ? `${sentW}x${sentH}` : '';

        socket.emit('sender-update-stream-meta', {
          presetKey: qualitySelect.value,
          qualityLabel: [resPart, computedFps ? `${computedFps}fps` : '', codecLabel, mbpsValue]
            .filter(Boolean)
            .join(' · '),
          fps: fpsText,
          bitrate: mbpsValue,
          rtt: rttText,
          codec: codecLabel,
          hasAudio: localStream.getAudioTracks().length > 0
        });
      } catch (_err) {}
    }, 1000);
  }

  function stopTelemetryLoop() {
    if (statsInterval) {
      clearInterval(statsInterval);
      statsInterval = null;
    }
    lastBytesByTv.clear();
  }

  function closePeerConnection(tvId) {
    const pc = peerConnections.get(tvId);
    if (pc) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
      peerConnections.delete(tvId);
    }
    pendingIceCandidates.delete(tvId);
    lastBytesByTv.delete(tvId);
  }

  function closeAllPeerConnections() {
    for (const tvId of peerConnections.keys()) {
      closePeerConnection(tvId);
    }
  }

  async function addCandidateWithLanFallback(pc, candidateInit, peerIp) {
    if (!candidateInit) return;
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
    } catch (_err) {}

    if (peerIp && candidateInit.candidate && /[a-z0-9-]+\.local/i.test(candidateInit.candidate)) {
      const ipCandidateStr = candidateInit.candidate.replace(/[a-z0-9-]+\.local/gi, peerIp);
      try {
        await pc.addIceCandidate(
          new RTCIceCandidate({
            ...candidateInit,
            candidate: ipCandidateStr
          })
        );
      } catch (_err) {}
    }
  }

  async function createOfferForTv(tvId) {
    if (!localStream || !tvId) return;

    closePeerConnection(tvId);
    pendingIceCandidates.set(tvId, []);

    const preset = getActivePreset();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnections.set(tvId, pc);

    for (const track of localStream.getTracks()) {
      pc.addTrack(track, localStream);
    }

    preferSelectedCodec(pc);
    await tuneSenderBitrate(pc);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('webrtc-ice-candidate', {
          targetId: tvId,
          candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        tuneSenderBitrate(pc);
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (peerConnections.get(tvId) === pc) {
          closePeerConnection(tvId);
        }
      }
    };

    try {
      const offer = await pc.createOffer();
      const enhancedSdp = enhanceOfferSdp(offer.sdp, preset);

      try {
        await pc.setLocalDescription({ type: offer.type, sdp: enhancedSdp });
      } catch (_sdpErr) {
        await pc.setLocalDescription(offer);
      }

      socket.emit('webrtc-offer', {
        targetId: tvId,
        sdp: pc.localDescription
      });
    } catch (err) {
      console.error('Erro ao criar oferta WebRTC:', err);
      closePeerConnection(tvId);
    }
  }

  async function lockTrackHighFramerate(videoTrack, preset) {
    if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') return;

    try {
      await videoTrack.applyConstraints({
        width: { ideal: preset.width, max: preset.width },
        height: { ideal: preset.height, max: preset.height },
        frameRate: { ideal: preset.frameRate, max: preset.frameRate }
      });
    } catch (_err) {}
  }

  async function tuneCapturedAudioTrack(audioTrack) {
    if (!audioTrack || typeof audioTrack.applyConstraints !== 'function') return;
    try {
      await audioTrack.applyConstraints({
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      });
    } catch (_err) {}
  }

  // Modal Próprio de Seleção de Compartilhamento (Mirra Share Picker)
  const isMirraDesktop = Boolean(window.mirraDesktop && window.mirraDesktop.isDesktopApp);
  const sharePickerModal = document.getElementById('sharePickerModal');
  const btnRefreshSources = document.getElementById('btnRefreshSources');
  const btnCloseShareModal = document.getElementById('btnCloseShareModal');
  const shareBrowserCallout = document.getElementById('shareBrowserCallout');
  const btnLaunchDesktopFromPicker = document.getElementById('btnLaunchDesktopFromPicker');
  const shareTabBtns = document.querySelectorAll('.share-tab[data-picker-tab]');
  const badgeCountScreen = document.getElementById('badgeCountScreen');
  const badgeCountWindow = document.getElementById('badgeCountWindow');
  const badgeCountBrowser = document.getElementById('badgeCountBrowser');
  const shareSearchInput = document.getElementById('shareSearchInput');
  const shareSourcesGrid = document.getElementById('shareSourcesGrid');
  const pickerAudioCheckbox = document.getElementById('pickerAudioCheckbox');
  const btnCancelSharePicker = document.getElementById('btnCancelSharePicker');
  const btnConfirmSharePicker = document.getElementById('btnConfirmSharePicker');

  let activePickerTab = 'screen';
  let pickerSourcesCache = { screens: [], windows: [], browsers: [] };
  let selectedSourceId = null;
  let pickerResolveFn = null;
  let pickerRejectFn = null;
  let pickerRefreshTimer = null;

  const BROWSER_FALLBACK_MODES = {
    screen: [
      {
        id: 'browser-mode:monitor',
        title: 'Tela Inteira (Monitor)',
        meta: 'Compartilha toda a área de trabalho com áudio estéreo',
        surface: 'monitor'
      }
    ],
    window: [
      {
        id: 'browser-mode:window',
        title: 'Janela de Aplicativo',
        meta: 'Compartilha apenas um programa ou jogo aberto',
        surface: 'window'
      }
    ],
    browser: [
      {
        id: 'browser-mode:browser',
        title: 'Guia do Navegador',
        meta: 'Compartilha uma aba específica com som isolado',
        surface: 'browser'
      }
    ]
  };

  function getActiveTabItems() {
    if (!isMirraDesktop) {
      return BROWSER_FALLBACK_MODES[activePickerTab] || BROWSER_FALLBACK_MODES.screen;
    }
    const rawList =
      activePickerTab === 'window'
        ? pickerSourcesCache.windows
        : activePickerTab === 'browser'
        ? pickerSourcesCache.browsers
        : pickerSourcesCache.screens;

    const query = shareSearchInput ? shareSearchInput.value.trim().toLowerCase() : '';
    if (!query || activePickerTab === 'screen') return rawList || [];
    return (rawList || []).filter(
      (item) =>
        (item.title && item.title.toLowerCase().includes(query)) ||
        (item.meta && item.meta.toLowerCase().includes(query))
    );
  }

  function renderSharePickerGrid(inPlaceThumbUpdateOnly = false) {
    if (!shareSourcesGrid) return;

    if (isMirraDesktop) {
      if (badgeCountScreen) badgeCountScreen.textContent = String(pickerSourcesCache.screens.length);
      if (badgeCountWindow) badgeCountWindow.textContent = String(pickerSourcesCache.windows.length);
      if (badgeCountBrowser) badgeCountBrowser.textContent = String(pickerSourcesCache.browsers.length);
    } else {
      if (badgeCountScreen) badgeCountScreen.textContent = '1';
      if (badgeCountWindow) badgeCountWindow.textContent = '1';
      if (badgeCountBrowser) badgeCountBrowser.textContent = '1';
    }

    if (shareSearchInput) {
      shareSearchInput.classList.toggle('hidden', !isMirraDesktop || activePickerTab === 'screen');
    }

    const items = getActiveTabItems();

    if (!items.some((it) => it.id === selectedSourceId)) {
      selectedSourceId = items.length > 0 ? items[0].id : null;
    }

    if (btnConfirmSharePicker) {
      btnConfirmSharePicker.disabled = !selectedSourceId;
    }

    if (items.length === 0) {
      const emptyMsg =
        activePickerTab === 'browser'
          ? 'Nenhuma janela de navegador detectada no momento. Abra o Chrome/Edge ou escolha "Tela inteira".'
          : activePickerTab === 'window'
          ? 'Nenhuma janela encontrada com esse filtro.'
          : 'Nenhuma tela detectada.';
      shareSourcesGrid.innerHTML = `<div class="share-empty-box">${escapeHtml(emptyMsg)}</div>`;
      return;
    }

    if (inPlaceThumbUpdateOnly && isMirraDesktop) {
      const existingCards = shareSourcesGrid.querySelectorAll('.share-source-card[data-source-id]');
      if (existingCards.length === items.length) {
        let sameOrder = true;
        existingCards.forEach((card, idx) => {
          if (card.dataset.sourceId !== items[idx].id) sameOrder = false;
        });
        if (sameOrder) {
          existingCards.forEach((card, idx) => {
            const img = card.querySelector('.share-thumb-img');
            if (img && items[idx].thumbnail) img.src = items[idx].thumbnail;
          });
          return;
        }
      }
    }

    shareSourcesGrid.innerHTML = items
      .map((item) => {
        const isSelected = item.id === selectedSourceId;
        const thumbHtml = item.thumbnail
          ? `<img class="share-thumb-img" src="${item.thumbnail}" alt="" />`
          : `<div class="share-thumb-icon-fallback">
               <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
             </div>`;
        const iconHtml = item.appIcon
          ? `<img class="share-app-icon" src="${item.appIcon}" alt="" />`
          : '';

        return `
          <button
            type="button"
            class="share-source-card${isSelected ? ' selected' : ''}"
            data-source-id="${escapeHtml(item.id)}"
            data-surface="${escapeHtml(item.surface || '')}"
            role="option"
            aria-selected="${isSelected ? 'true' : 'false'}"
          >
            <div class="share-thumb-box">
              ${thumbHtml}
              <span class="share-selected-pill">Selecionado</span>
            </div>
            <div class="share-source-meta">
              ${iconHtml}
              <div class="share-source-texts">
                <strong>${escapeHtml(item.title)}</strong>
                <small>${escapeHtml(item.meta || '')}</small>
              </div>
            </div>
          </button>
        `;
      })
      .join('');
  }

  async function refreshSharePickerSources(inPlace = false) {
    if (!isMirraDesktop || !window.mirraDesktop.getCaptureSources) {
      renderSharePickerGrid(false);
      return;
    }
    try {
      const data = await window.mirraDesktop.getCaptureSources();
      pickerSourcesCache = {
        screens: Array.isArray(data.screens) ? data.screens : [],
        windows: Array.isArray(data.windows) ? data.windows : [],
        browsers: Array.isArray(data.browsers) ? data.browsers : []
      };
      renderSharePickerGrid(inPlace);
    } catch (_err) {
      renderSharePickerGrid(false);
    }
  }

  function closeSharePickerModal() {
    if (pickerRefreshTimer) {
      clearInterval(pickerRefreshTimer);
      pickerRefreshTimer = null;
    }
    if (sharePickerModal) {
      sharePickerModal.classList.add('hidden');
    }
  }

  function cancelSharePicker() {
    const reject = pickerRejectFn;
    pickerResolveFn = null;
    pickerRejectFn = null;
    closeSharePickerModal();
    if (reject) {
      const cancelErr = new Error('Seleção cancelada pelo usuário');
      cancelErr.name = 'PickerCancelledError';
      reject(cancelErr);
    }
  }

  function confirmSharePickerSelection() {
    if (!selectedSourceId) return;
    const resolve = pickerResolveFn;
    pickerResolveFn = null;
    pickerRejectFn = null;

    const includeAudio = pickerAudioCheckbox ? Boolean(pickerAudioCheckbox.checked) : true;
    audioToggleSelect.value = includeAudio ? 'on' : 'off';
    saveSenderPrefs();

    const items = getActiveTabItems();
    const chosenItem = items.find((it) => it.id === selectedSourceId) || items[0];

    closeSharePickerModal();

    if (resolve) {
      resolve({
        mode: isMirraDesktop ? 'electron' : 'browser',
        sourceId: selectedSourceId,
        displaySurface: (chosenItem && chosenItem.surface) || 'monitor',
        includeAudio
      });
    }
  }

  function openCustomSharePicker(defaultWantAudio) {
    if (!sharePickerModal) {
      return Promise.resolve({
        mode: 'browser',
        displaySurface: 'monitor',
        includeAudio: defaultWantAudio
      });
    }

    return new Promise((resolve, reject) => {
      pickerResolveFn = resolve;
      pickerRejectFn = reject;

      if (pickerAudioCheckbox) {
        pickerAudioCheckbox.checked = Boolean(defaultWantAudio);
      }

      if (shareBrowserCallout) {
        shareBrowserCallout.classList.toggle('hidden', isMirraDesktop);
      }
      if (btnRefreshSources) {
        btnRefreshSources.classList.toggle('hidden', !isMirraDesktop);
      }

      activePickerTab = 'screen';
      shareTabBtns.forEach((btn) => {
        const active = btn.dataset.pickerTab === 'screen';
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      if (shareSearchInput) shareSearchInput.value = '';

      sharePickerModal.classList.remove('hidden');
      if (isMirraDesktop && shareSourcesGrid && pickerSourcesCache.screens.length === 0) {
        shareSourcesGrid.innerHTML =
          '<div class="share-empty-box">Carregando miniaturas ao vivo das suas telas e janelas...</div>';
        if (btnConfirmSharePicker) btnConfirmSharePicker.disabled = true;
      }
      refreshSharePickerSources(false);

      if (isMirraDesktop) {
        pickerRefreshTimer = setInterval(() => {
          refreshSharePickerSources(true);
        }, 2500);
      }
    });
  }

  shareTabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activePickerTab = btn.dataset.pickerTab || 'screen';
      shareTabBtns.forEach((b) => {
        const isAct = b === btn;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
      renderSharePickerGrid(false);
    });
  });

  if (shareSearchInput) {
    shareSearchInput.addEventListener('input', () => renderSharePickerGrid(false));
  }

  if (shareSourcesGrid) {
    shareSourcesGrid.addEventListener('click', (e) => {
      const card = e.target.closest('.share-source-card[data-source-id]');
      if (!card) return;
      selectedSourceId = card.dataset.sourceId;
      shareSourcesGrid.querySelectorAll('.share-source-card').forEach((c) => {
        const isSel = c === card;
        c.classList.toggle('selected', isSel);
        c.setAttribute('aria-selected', isSel ? 'true' : 'false');
      });
      if (btnConfirmSharePicker) btnConfirmSharePicker.disabled = false;
    });

    shareSourcesGrid.addEventListener('dblclick', (e) => {
      const card = e.target.closest('.share-source-card[data-source-id]');
      if (!card) return;
      selectedSourceId = card.dataset.sourceId;
      confirmSharePickerSelection();
    });
  }

  if (btnRefreshSources) {
    btnRefreshSources.addEventListener('click', () => refreshSharePickerSources(false));
  }
  if (btnCloseShareModal) {
    btnCloseShareModal.addEventListener('click', cancelSharePicker);
  }
  if (btnCancelSharePicker) {
    btnCancelSharePicker.addEventListener('click', cancelSharePicker);
  }
  if (btnConfirmSharePicker) {
    btnConfirmSharePicker.addEventListener('click', confirmSharePickerSelection);
  }
  if (sharePickerModal) {
    sharePickerModal.addEventListener('click', (e) => {
      if (e.target === sharePickerModal) cancelSharePicker();
    });
  }

  if (btnLaunchDesktopFromPicker) {
    btnLaunchDesktopFromPicker.addEventListener('click', async () => {
      btnLaunchDesktopFromPicker.disabled = true;
      const prev = btnLaunchDesktopFromPicker.textContent;
      btnLaunchDesktopFromPicker.textContent = 'Abrindo App Mirra...';
      try {
        await fetch('/api/open-desktop-app', { method: 'POST' });
        cancelSharePicker();
      } catch (_err) {
        btnLaunchDesktopFromPicker.disabled = false;
        btnLaunchDesktopFromPicker.textContent = prev;
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (!sharePickerModal || sharePickerModal.classList.contains('hidden')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelSharePicker();
    } else if (e.key === 'Enter' && document.activeElement !== shareSearchInput) {
      e.preventDefault();
      confirmSharePickerSelection();
    }
  });

  async function requestDisplayStreamWithFallback(preset, wantAudio) {
    const choice = await openCustomSharePicker(wantAudio);
    const finalAudio = Boolean(choice.includeAudio);

    // Fluxo Nativo App Mirra Desktop (Electron): WASAPI loopback sem sampleRate/channelCount rígidos
    if (choice.mode === 'electron' && window.mirraDesktop && window.mirraDesktop.selectCaptureSource) {
      await window.mirraDesktop.selectCaptureSource({
        sourceId: choice.sourceId,
        includeAudio: finalAudio
      });

      const electronVideoConstraints = {
        width: { ideal: preset.width, max: preset.width },
        height: { ideal: preset.height, max: preset.height },
        frameRate: { ideal: preset.frameRate, max: preset.frameRate }
      };

      try {
        return await navigator.mediaDevices.getDisplayMedia({
          video: electronVideoConstraints,
          audio: finalAudio
        });
      } catch (_err1) {
        try {
          return await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: finalAudio
          });
        } catch (err2) {
          if (finalAudio) {
            return await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
          }
          throw err2;
        }
      }
    }

    // Fallback caso o usuário decida continuar em uma aba comum do navegador (Chrome / Edge)
    const surfaceHint = choice.displaySurface || 'monitor';
    const primaryConstraints = {
      video: {
        width: { ideal: preset.width, max: preset.width },
        height: { ideal: preset.height, max: preset.height },
        frameRate: { ideal: preset.frameRate, max: preset.frameRate },
        displaySurface: surfaceHint
      },
      audio: finalAudio
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            suppressLocalAudioPlayback: false
          }
        : false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include'
    };

    if (finalAudio) {
      primaryConstraints.systemAudio = 'include';
    }

    try {
      return await navigator.mediaDevices.getDisplayMedia(primaryConstraints);
    } catch (err) {
      if (err && err.name === 'NotAllowedError') throw err;
      try {
        return await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: finalAudio
        });
      } catch (err2) {
        if (err2 && err2.name === 'NotAllowedError') throw err2;
        if (finalAudio) {
          return await navigator.mediaDevices.getDisplayMedia({ video: true });
        }
        throw err2;
      }
    }
  }

  function warnIfMissingExpectedAudio(wantAudio, stream) {
    if (!wantAudio) {
      showError('');
      return;
    }
    if (stream && stream.getAudioTracks().length === 0) {
      if (isMirraDesktop) {
        showError(
          'A captura iniciou sem áudio de loopback do Windows. Verifique o dispositivo de saída de som padrão ou clique em "Trocar Tela".'
        );
      } else {
        showError(
          'A captura iniciou sem som! No Chrome/Edge, clique em "Trocar Tela", escolha "Tela Cheia" (ou "Guia") e marque "Compartilhar também o áudio do sistema" no rodapé da janela.'
        );
      }
    }
  }

  async function startStreaming() {
    showError('');

    if (myDevice.isEmbeddedWebview) {
      showError(
        'Você está no navegador interno da IDE. Clique no botão "Abrir no Chrome / Edge" no topo para iniciar a captura.'
      );
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      showError('API de captura indisponível. Acesse via http://localhost:3000 no Chrome ou Edge.');
      return;
    }

    const preset = getActivePreset();
    const wantAudio = audioToggleSelect.value !== 'off';

    try {
      const stream = await requestDisplayStreamWithFallback(preset, wantAudio);

      stopStreaming(false);
      localStream = stream;

      const videoTrack = localStream.getVideoTracks()[0];
      const audioTrack = localStream.getAudioTracks()[0];
      if (audioTrack) {
        await tuneCapturedAudioTrack(audioTrack);
      }
      warnIfMissingExpectedAudio(wantAudio, localStream);

      if (videoTrack) {
        applyContentHintToVideoTrack();
        await lockTrackHighFramerate(videoTrack, preset);
        videoTrack.addEventListener('ended', () => {
          if (localStream === stream) {
            stopStreaming(true);
          }
        });
      }

      previewVideo.muted = true;
      updatePreviewMetadata();
      updateStreamingUi(true);
      startTelemetryLoop();

      socket.emit('sender-start-stream', {
        qualityLabel: preset.label,
        hasAudio: localStream.getAudioTracks().length > 0
      });
    } catch (err) {
      if (err && (err.name === 'PickerCancelledError' || err.name === 'NotAllowedError')) {
        return;
      } else if (err && err.name === 'NotSupportedError') {
        myDevice.isEmbeddedWebview = true;
        myDevice.canCaptureScreen = false;
        myDevice.browser = 'Navegador Interno / WebView';
        renderLocalDeviceIdentity();
        socket.emit('register-sender', { device: myDevice });
        showError(
          'Este navegador embutido não possui janela de captura de tela. Clique em "Abrir no Chrome / Edge" acima.'
        );
      } else {
        showError(`Não foi possível iniciar a captura de tela: ${err.message || err}`);
      }
    }
  }

  /**
   * Troca a tela/janela/aba capturada em tempo real usando RTCRtpSender.replaceTrack()
   * sem desconectar a Smart TV nem derrubar o modo tela cheia.
   */
  async function switchCaptureSource() {
    if (!localStream) {
      return startStreaming();
    }

    showError('');
    const preset = getActivePreset();
    const wantAudio = audioToggleSelect.value !== 'off';

    try {
      const newStream = await requestDisplayStreamWithFallback(preset, wantAudio);
      const previousStream = localStream;
      localStream = newStream;

      const newVideoTrack = newStream.getVideoTracks()[0];
      const newAudioTrack = newStream.getAudioTracks()[0] || null;
      if (newAudioTrack) {
        await tuneCapturedAudioTrack(newAudioTrack);
      }
      warnIfMissingExpectedAudio(wantAudio, newStream);

      if (newVideoTrack) {
        applyContentHintToVideoTrack();
        await lockTrackHighFramerate(newVideoTrack, preset);
        newVideoTrack.addEventListener('ended', () => {
          if (localStream === newStream) {
            stopStreaming(true);
          }
        });
      }

      for (const [tvId, pc] of peerConnections.entries()) {
        const senders = pc.getSenders();
        const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
        const audioSender = senders.find((s) => s.track && s.track.kind === 'audio');

        if (videoSender && newVideoTrack && typeof videoSender.replaceTrack === 'function') {
          await videoSender.replaceTrack(newVideoTrack);
        }

        if (audioSender && typeof audioSender.replaceTrack === 'function') {
          await audioSender.replaceTrack(newAudioTrack);
        } else if (!audioSender && newAudioTrack) {
          pc.addTrack(newAudioTrack, newStream);
          await createOfferForTv(tvId);
          continue;
        }

        await tuneSenderBitrate(pc);
      }

      if (previousStream) {
        for (const oldTrack of previousStream.getTracks()) {
          oldTrack.stop();
        }
      }

      updatePreviewMetadata();
      updatePreviewVisibility();
    } catch (err) {
      // Se o usuário apenas cancelou a escolha de nova janela, mantém a transmissão atual intacta
      if (err && (err.name === 'PickerCancelledError' || err.name === 'NotAllowedError')) {
        return;
      }
      showError(`Não foi possível trocar a fonte de captura: ${err.message || err}`);
    }
  }

  function stopStreaming(notifyServer = true) {
    stopTelemetryLoop();
    closeAllPeerConnections();

    if (localStream) {
      for (const track of localStream.getTracks()) {
        track.stop();
      }
      localStream = null;
    }

    previewVideo.srcObject = null;
    updateStreamingUi(false);

    if (notifyServer) {
      socket.emit('sender-stop-stream');
    }
  }

  async function applySelectedQualityLive() {
    syncPresetCardsUi(qualitySelect.value);
    if (!localStream) return;

    const preset = getActivePreset();
    const videoTrack = localStream.getVideoTracks()[0];

    applyContentHintToVideoTrack();
    await lockTrackHighFramerate(videoTrack, preset);
    updatePreviewMetadata();

    for (const tvId of peerConnections.keys()) {
      await createOfferForTv(tvId);
    }
  }

  async function copyWithFeedback(buttonEl, textToCopy) {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      const original = buttonEl.textContent;
      buttonEl.textContent = 'Copiado!';
      setTimeout(() => {
        buttonEl.textContent = original;
      }, 1400);
    } catch (_err) {}
  }

  btnStart.addEventListener('click', startStreaming);
  btnStop.addEventListener('click', () => stopStreaming(true));
  if (btnSwitchSource) {
    btnSwitchSource.addEventListener('click', switchCaptureSource);
  }
  if (btnRemoteMuteTv) {
    btnRemoteMuteTv.addEventListener('click', () => {
      isRemoteTvMuted = !isRemoteTvMuted;
      updateRemoteMuteButtonUi();
      socket.emit('sender-toggle-tv-mute', { muted: isRemoteTvMuted });
    });
  }

  if (btnTvVolDown) {
    btnTvVolDown.addEventListener('click', () => {
      remoteTvVolume = Math.max(0, remoteTvVolume - 10);
      updateRemoteMuteButtonUi();
      socket.emit('sender-control-tv', { command: 'set-volume', volume: remoteTvVolume });
    });
  }

  if (btnTvVolUp) {
    btnTvVolUp.addEventListener('click', () => {
      remoteTvVolume = Math.min(100, remoteTvVolume + 10);
      updateRemoteMuteButtonUi();
      socket.emit('sender-control-tv', {
        command: 'set-volume',
        volume: remoteTvVolume,
        unmuteOnVolumeUp: true
      });
    });
  }

  if (tvVolumeSlider) {
    tvVolumeSlider.addEventListener('input', () => {
      remoteTvVolume = Number(tvVolumeSlider.value);
      if (tvVolumeLabel) tvVolumeLabel.textContent = `${remoteTvVolume}%`;
      socket.emit('sender-control-tv', { command: 'set-volume', volume: remoteTvVolume });
    });
  }

  if (btnTvFitMode) {
    btnTvFitMode.addEventListener('click', () => {
      socket.emit('sender-control-tv', { command: 'set-fit' });
    });
  }

  if (btnTvPause) {
    btnTvPause.addEventListener('click', () => {
      remoteTvPaused = !remoteTvPaused;
      updateRemoteMuteButtonUi();
      socket.emit('sender-control-tv', { command: 'set-pause', paused: remoteTvPaused });
    });
  }

  if (pinToggleSelect) {
    pinToggleSelect.addEventListener('change', () => {
      const enabled = pinToggleSelect.value === 'on';
      socket.emit('sender-set-pin-config', { enabled });
    });
  }

  if (btnRegeneratePin) {
    btnRegeneratePin.addEventListener('click', () => {
      socket.emit('sender-set-pin-config', { enabled: true, regenerate: true });
    });
  }
  qualitySelect.addEventListener('change', () => {
    saveSenderPrefs();
    applySelectedQualityLive();
  });
  audioToggleSelect.addEventListener('change', saveSenderPrefs);
  previewToggleSelect.addEventListener('change', () => {
    saveSenderPrefs();
    updatePreviewVisibility();
  });
  codecSelect.addEventListener('change', () => {
    saveSenderPrefs();
    if (!localStream) return;
    for (const tvId of peerConnections.keys()) {
      createOfferForTv(tvId);
    }
  });

  interfaceSelect.addEventListener('change', () => {
    loadNetworkInfo(interfaceSelect.value).then(() => {
      scanSamsungTvs({ silent: true });
    });
  });

  btnOpenExternalBrowser.addEventListener('click', async () => {
    btnOpenExternalBrowser.disabled = true;
    const prev = btnOpenExternalBrowser.textContent;
    btnOpenExternalBrowser.textContent = 'Abrindo...';
    try {
      await fetch('/api/open-external-browser', { method: 'POST' });
      btnOpenExternalBrowser.textContent = 'Aberto no PC!';
    } catch (_err) {
      btnOpenExternalBrowser.textContent = prev;
    } finally {
      setTimeout(() => {
        btnOpenExternalBrowser.disabled = false;
        btnOpenExternalBrowser.textContent = prev;
      }, 2200);
    }
  });

  btnCopyUrl.addEventListener('click', () => {
    const urlToCopy =
      activeQrMode === 'remote'
        ? currentNetworkData && currentNetworkData.remoteUrl
        : currentNetworkData && currentNetworkData.tvUrl;
    copyWithFeedback(btnCopyUrl, urlToCopy);
  });
  btnCopyFirewall.addEventListener('click', () =>
    copyWithFeedback(btnCopyFirewall, firewallCmd.textContent)
  );

  let shutdownConfirmPending = false;
  let shutdownConfirmTimer = null;

  if (btnShutdownServer) {
    btnShutdownServer.addEventListener('click', async () => {
      if (!shutdownConfirmPending) {
        shutdownConfirmPending = true;
        btnShutdownServer.textContent = 'Confirmar desligamento';
        if (shutdownConfirmTimer) clearTimeout(shutdownConfirmTimer);
        shutdownConfirmTimer = setTimeout(() => {
          shutdownConfirmPending = false;
          btnShutdownServer.textContent = 'Desligar Servidor';
        }, 3000);
        return;
      }

      shutdownConfirmPending = false;
      btnShutdownServer.disabled = true;
      btnShutdownServer.textContent = 'Encerrando...';
      stopStreaming(true);

      try {
        await fetch('/api/shutdown', { method: 'POST' });
        btnShutdownServer.textContent = 'Servidor desligado';
        showError('O servidor local do Mirra foi encerrado com segurança. Para usar novamente, abra Iniciar-Mirra.bat.');
      } catch (_err) {
        btnShutdownServer.disabled = false;
        btnShutdownServer.textContent = 'Desligar Servidor';
      }
    });
  }

  if (btnRunLoopbackTest) {
    btnRunLoopbackTest.addEventListener('click', async () => {
      btnRunLoopbackTest.disabled = true;
      loopbackTestResult.classList.remove('hidden');
      loopbackTestValue.className = 'diag-warn';
      loopbackTestValue.textContent = 'Medindo codificador por 2.5s...';

      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      let animActive = true;
      let tick = 0;

      function drawFrame() {
        if (!animActive) return;
        tick = (tick + 37) % 1920;
        ctx.fillStyle = '#09090d';
        ctx.fillRect(0, 0, 1920, 1080);
        for (let i = 0; i < 90; i++) {
          ctx.fillStyle = `hsl(${(tick + i * 19) % 360}, 65%, ${30 + (i % 40)}%)`;
          const x = (tick * ((i % 5) + 1) + i * 97) % 1920;
          const y = (tick * 2 + i * 53) % 1080;
          ctx.fillRect(x, y, 74, 48);
        }
      }
      drawFrame();
      const drawTimer = setInterval(drawFrame, 15);

      const synthStream = canvas.captureStream(60);
      const pcSender = new RTCPeerConnection(RTC_CONFIG);
      const pcReceiver = new RTCPeerConnection(RTC_CONFIG);
      const sinkVideo = document.createElement('video');
      sinkVideo.muted = true;
      sinkVideo.playsInline = true;

      pcSender.onicecandidate = (e) => e.candidate && pcReceiver.addIceCandidate(e.candidate).catch(() => {});
      pcReceiver.onicecandidate = (e) => e.candidate && pcSender.addIceCandidate(e.candidate).catch(() => {});
      pcReceiver.ontrack = (e) => {
        sinkVideo.srcObject = e.streams[0];
        sinkVideo.play().catch(() => {});
      };

      try {
        const preset = QUALITY_PRESETS['1080p60_game'];
        for (const t of synthStream.getTracks()) {
          if ('contentHint' in t) t.contentHint = preset.contentHint || 'motion';
          pcSender.addTrack(t, synthStream);
        }
        preferSelectedCodec(pcSender);
        await tuneSenderBitrate(pcSender, preset);

        const offer = await pcSender.createOffer();
        const enhancedOffer = enhanceOfferSdp(offer.sdp, preset);
        await pcSender.setLocalDescription({ type: offer.type, sdp: enhancedOffer });
        await pcReceiver.setRemoteDescription(pcSender.localDescription);

        const answer = await pcReceiver.createAnswer();
        await pcReceiver.setLocalDescription(answer);
        const upgradedAns = enhanceRemoteAnswerSdp(answer.sdp, preset);
        try {
          await pcSender.setRemoteDescription({ type: answer.type, sdp: upgradedAns });
        } catch (_e) {
          await pcSender.setRemoteDescription(answer);
        }
        await tuneSenderBitrate(pcSender, preset);

        await new Promise((r) => setTimeout(r, 1200));
        const s1 = await pcSender.getStats();
        let b1 = 0, t1 = 0;
        s1.forEach((rep) => {
          if (rep.type === 'outbound-rtp' && rep.kind === 'video') {
            b1 = rep.bytesSent || 0;
            t1 = rep.timestamp || 0;
          }
        });

        await new Promise((r) => setTimeout(r, 1400));
        const s2 = await pcSender.getStats();
        let w = 0, h = 0, fps = 0, codec = '', limit = '', mbps = 0;
        s2.forEach((rep) => {
          if (rep.type === 'outbound-rtp' && rep.kind === 'video') {
            w = rep.frameWidth || 0;
            h = rep.frameHeight || 0;
            fps = rep.framesPerSecond ? Math.round(rep.framesPerSecond) : 0;
            limit = rep.qualityLimitationReason || 'none';
            if (rep.codecId && s2.get(rep.codecId)) {
              codec = (s2.get(rep.codecId).mimeType || '').replace('video/', '').toUpperCase();
            }
            if (rep.timestamp > t1) {
              mbps = (((rep.bytesSent || 0) - b1) * 8) / ((rep.timestamp - t1) * 1000);
            }
          }
        });

        loopbackTestValue.className = w >= 1920 ? 'diag-ok' : 'diag-warn';
        loopbackTestValue.textContent = `${w}x${h} @ ${fps}fps · ${codec} · ${mbps.toFixed(1)} Mbps (limit: ${limit})`;
      } catch (err) {
        loopbackTestValue.className = 'diag-fail';
        loopbackTestValue.textContent = `Erro: ${err.message || err}`;
      } finally {
        animActive = false;
        clearInterval(drawTimer);
        synthStream.getTracks().forEach((t) => t.stop());
        pcSender.close();
        pcReceiver.close();
        sinkVideo.srcObject = null;
        btnRunLoopbackTest.disabled = false;
      }
    });
  }

  // Socket.io
  socket.on('connect', () => {
    socket.emit('register-sender', { device: myDevice });
    renderDiagnostics();

    if (localStream) {
      const preset = getActivePreset();
      socket.emit('sender-start-stream', {
        qualityLabel: preset.label,
        hasAudio: localStream.getAudioTracks().length > 0
      });
    }
  });

  socket.on('disconnect', () => {
    renderDiagnostics();
  });

  function syncPinUi(pinEnabled, pinCode) {
    if (pinToggleSelect) pinToggleSelect.value = pinEnabled ? 'on' : 'off';
    if (pinActiveBox) pinActiveBox.classList.toggle('hidden', !pinEnabled);
    if (pinCodeValue && pinCode) pinCodeValue.textContent = pinCode;
  }

  socket.on('sender-registered', ({ hostName: serverHost, pinEnabled, pinCode }) => {
    if (serverHost) {
      hostName = serverHost;
      renderLocalDeviceIdentity();
    }
    if (typeof pinEnabled === 'boolean') {
      syncPinUi(pinEnabled, pinCode);
    }
  });

  socket.on('tv-status', ({ tvs, pinEnabled, pinCode }) => {
    renderReceivers(tvs || []);
    if (typeof pinEnabled === 'boolean') {
      syncPinUi(pinEnabled, pinCode);
    }
  });

  socket.on('remote-change-preset', ({ presetKey }) => {
    if (presetKey && QUALITY_PRESETS[presetKey]) {
      qualitySelect.value = presetKey;
      applySelectedQualityLive();
    }
  });

  socket.on('remote-stop-stream', () => {
    if (localStream) {
      stopStreaming(true);
    }
  });

  socket.on('tv-list', ({ tvs }) => {
    if (!localStream || !Array.isArray(tvs)) return;
    for (const tv of tvs) {
      createOfferForTv(tv.id);
    }
  });

  socket.on('tv-joined', ({ id }) => {
    if (localStream && id) {
      createOfferForTv(id);
    }
  });

  socket.on('tv-left', ({ tvId }) => {
    if (tvId) {
      closePeerConnection(tvId);
    }
  });

  /**
   * Injeta Level 4.2 (2a), b=AS/b=TIAS e x-google-min/start/max-bitrate diretamente no SDP Answer
   * remoto antes de pc.setRemoteDescription(), que é onde o RtpBitrateConfigurator do Chromium lê o bitrate inicial!
   */
  function enhanceRemoteAnswerSdp(sdp, preset) {
    if (!sdp) return sdp;
    return enhanceOfferSdp(sdp, preset || getActivePreset(), { promoteLevel42: true });
  }

  socket.on('webrtc-answer', async ({ tvId, tvIp, sdp }) => {
    const pc = peerConnections.get(tvId);
    if (!pc || !sdp) return;

    try {
      const upgradedSdp = enhanceRemoteAnswerSdp(sdp.sdp, getActivePreset());
      try {
        await pc.setRemoteDescription(new RTCSessionDescription({ type: sdp.type, sdp: upgradedSdp }));
      } catch (_levelErr) {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      }
      await tuneSenderBitrate(pc);

      const queued = pendingIceCandidates.get(tvId) || [];
      pendingIceCandidates.set(tvId, []);
      for (const item of queued) {
        await addCandidateWithLanFallback(pc, item.candidate, item.peerIp || tvIp);
      }
    } catch (err) {
      console.error('Erro ao aplicar Answer da TV:', err);
    }
  });

  socket.on('webrtc-ice-candidate', async ({ fromId, peerIp, candidate }) => {
    const pc = peerConnections.get(fromId);
    if (!pc || !candidate) return;

    if (!pc.remoteDescription || !pc.remoteDescription.type) {
      const queue = pendingIceCandidates.get(fromId) || [];
      queue.push({ candidate, peerIp });
      pendingIceCandidates.set(fromId, queue);
      return;
    }

    await addCandidateWithLanFallback(pc, candidate, peerIp);
  });

  // =========================================================
  // DESCOBERTA AUTOMÁTICA, APELIDOS & ABERTURA NA SAMSUNG TV
  // =========================================================
  let discoveredTvsCache = [];
  let isScanningTvs = false;
  let isLaunchingOnTv = false;
  let editingNicknameIp = '';

  function setTvLaunchStatus(htmlMessage, isError = false) {
    if (!tvLaunchStatusBanner) return;
    if (!htmlMessage) {
      tvLaunchStatusBanner.innerHTML = '';
      tvLaunchStatusBanner.classList.add('hidden');
      tvLaunchStatusBanner.classList.remove('is-error');
      return;
    }
    tvLaunchStatusBanner.innerHTML = htmlMessage;
    tvLaunchStatusBanner.classList.toggle('is-error', Boolean(isError));
    tvLaunchStatusBanner.classList.remove('hidden');
  }

  function getTvDisplayLabel(tv) {
    if (!tv) return 'Smart TV';
    return (tv.nickname && tv.nickname.trim()) || tv.displayName || tv.name || 'Samsung TV';
  }

  function updateAutoLaunchButtonCaption() {
    if (!autoLaunchTvLabel || isLaunchingOnTv) return;
    if (discoveredTvsCache.length === 1) {
      autoLaunchTvLabel.textContent = `Abrir na ${getTvDisplayLabel(discoveredTvsCache[0])}`;
    } else if (discoveredTvsCache.length > 1) {
      autoLaunchTvLabel.textContent = `Abrir na TV (${discoveredTvsCache.length} encontradas)`;
    } else {
      autoLaunchTvLabel.textContent = 'Detectar e Abrir na TV';
    }
  }

  function renderDiscoveredTvsModalList() {
    if (!discoveredTvsList) return;

    if (isScanningTvs) {
      discoveredTvsList.innerHTML =
        '<div class="share-empty-box">Procurando Smart TVs Samsung na sua rede Wi-Fi...</div>';
      return;
    }

    if (discoveredTvsCache.length === 0) {
      discoveredTvsList.innerHTML =
        '<div class="share-empty-box">Nenhuma TV Samsung respondeu automaticamente agora. Verifique se a TV está ligada no mesmo Wi-Fi ou informe o IP dela abaixo uma única vez.</div>';
      return;
    }

    discoveredTvsList.innerHTML = discoveredTvsCache
      .map((tv) => {
        const displayLabel = getTvDisplayLabel(tv);
        const hasNick = Boolean(tv.nickname && tv.nickname.trim());
        const isEditing = editingNicknameIp === tv.ip;
        const stateTag = tv.paired
          ? 'Pareada · 1 clique'
          : tv.online !== false
          ? 'Online na rede'
          : 'Salva (Standby / Wake-on-LAN)';
        const details = [tv.modelName, tv.ip, tv.resolution, stateTag]
          .filter(Boolean)
          .join(' · ');

        return `
          <div class="receiver-item tv-disc-card">
            <div class="tv-disc-top">
              <div class="dev-left">
                <div class="dev-avatar" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="7" y1="22" x2="17" y2="22"/></svg>
                </div>
                <div class="receiver-info">
                  <div class="tv-title-row">
                    <strong>${escapeHtml(displayLabel)}</strong>
                    ${hasNick ? `<span class="tv-orig-badge">${escapeHtml(tv.name)}</span>` : ''}
                  </div>
                  <small>${escapeHtml(details)}</small>
                </div>
              </div>
              <div class="receiver-actions">
                <button
                  type="button"
                  class="m-btn m-btn-secondary m-btn-sm"
                  data-edit-nick-ip="${escapeHtml(tv.ip)}"
                  title="Dar ou editar apelido desta TV"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  ${hasNick ? 'Editar' : 'Apelidar'}
                </button>
                <button
                  type="button"
                  class="m-btn m-btn-primary m-btn-sm"
                  data-launch-tv-ip="${escapeHtml(tv.ip)}"
                  data-launch-tv-name="${escapeHtml(displayLabel)}"
                  data-launch-tv-paired="${tv.paired ? '1' : '0'}"
                >
                  Abrir nesta TV
                </button>
              </div>
            </div>
            ${
              isEditing
                ? `
              <div class="tv-nick-editor">
                <input
                  type="text"
                  class="share-search-input tv-nick-input"
                  data-nick-input-for="${escapeHtml(tv.ip)}"
                  value="${escapeHtml(tv.nickname || '')}"
                  maxlength="40"
                  placeholder="Ex: TV do Quarto, TV da Sala..."
                  aria-label="Apelido para ${escapeHtml(tv.name)}"
                />
                <div class="tv-nick-btns">
                  <button
                    type="button"
                    class="m-btn m-btn-primary m-btn-sm"
                    data-save-nick-ip="${escapeHtml(tv.ip)}"
                    data-save-nick-mac="${escapeHtml(tv.wifiMac || '')}"
                  >
                    Salvar apelido
                  </button>
                  ${
                    hasNick
                      ? `<button
                          type="button"
                          class="m-btn m-btn-secondary m-btn-sm"
                          data-clear-nick-ip="${escapeHtml(tv.ip)}"
                          data-clear-nick-mac="${escapeHtml(tv.wifiMac || '')}"
                        >
                          Limpar
                        </button>`
                      : ''
                  }
                  <button type="button" class="m-btn m-btn-secondary m-btn-sm" data-cancel-nick="1">
                    Cancelar
                  </button>
                </div>
              </div>
            `
                : ''
            }
          </div>
        `;
      })
      .join('');

    if (editingNicknameIp) {
      const inputEl = discoveredTvsList.querySelector(
        `input[data-nick-input-for="${CSS.escape(editingNicknameIp)}"]`
      );
      if (inputEl) {
        inputEl.focus();
        inputEl.select();
      }
    }
  }

  async function saveTvNicknameRequest(ip, wifiMac, nicknameValue) {
    if (!ip) return;
    try {
      const res = await fetch('/api/tv-nickname', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tvIp: ip, wifiMac: wifiMac || '', nickname: nicknameValue })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível salvar o apelido.');
      }

      const cleanNick = String(data.nickname || '').trim();
      const target = discoveredTvsCache.find((t) => t.ip === ip);
      if (target) {
        target.nickname = cleanNick;
        target.displayName = cleanNick || target.name;
      }

      editingNicknameIp = '';
      updateAutoLaunchButtonCaption();
      renderDiscoveredTvsModalList();
      await scanSamsungTvs({ silent: true });
      renderDiscoveredTvsModalList();
    } catch (err) {
      setTvLaunchStatus(escapeHtml(err.message || String(err)), true);
    }
  }

  async function sendImeUrlToTv(ip, displayLabel) {
    if (!ip) return;
    setTvLaunchStatus(
      `Preenchendo automaticamente o link do Mirra no teclado da <strong>${escapeHtml(displayLabel)}</strong>...`,
      false
    );
    try {
      const localIp = currentNetworkData && currentNetworkData.ip ? currentNetworkData.ip : '';
      const res = await fetch('/api/send-tv-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tvIp: ip, localIp })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao enviar o link para o teclado da TV.');
      }
      setTvLaunchStatus(
        `Link <strong>${escapeHtml(data.targetUrl || '')}</strong> enviado para a <strong>${escapeHtml(displayLabel)}</strong>! Aguardando conexão...`,
        false
      );
    } catch (err) {
      setTvLaunchStatus(escapeHtml(err.message || String(err)), true);
    }
  }

  async function scanSamsungTvs({ silent = false } = {}) {
    if (isScanningTvs) return discoveredTvsCache;
    isScanningTvs = true;
    if (!silent) {
      if (btnRescanTvs) btnRescanTvs.disabled = true;
      renderDiscoveredTvsModalList();
    }

    try {
      const localIp = currentNetworkData && currentNetworkData.ip ? currentNetworkData.ip : '';
      const query = localIp ? `?ip=${encodeURIComponent(localIp)}` : '';
      const res = await fetch(`/api/discover-tvs${query}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.tvs)) {
          discoveredTvsCache = data.tvs;
        }
      }
    } catch (_err) {
      // Silencioso em background
    } finally {
      isScanningTvs = false;
      if (btnRescanTvs) btnRescanTvs.disabled = false;
      updateAutoLaunchButtonCaption();
      if (!silent) {
        renderDiscoveredTvsModalList();
      }
    }

    return discoveredTvsCache;
  }

  async function launchMirraOnSamsungTv({ ip, name, paired, fromCardButton = false }) {
    if (!ip || isLaunchingOnTv) return;
    isLaunchingOnTv = true;
    lastLaunchedTvIp = ip;

    if (btnAutoLaunchTv) btnAutoLaunchTv.disabled = true;
    if (autoLaunchTvLabel && fromCardButton) {
      autoLaunchTvLabel.textContent = paired ? `Abrindo na ${name}...` : 'Confirme na TV...';
    }

    if (tvLauncherModal && tvLauncherModal.classList.contains('hidden')) {
      tvLauncherModal.classList.remove('hidden');
      renderDiscoveredTvsModalList();
    }

    setTvLaunchStatus(
      paired
        ? `Abrindo o navegador da Samsung em <strong>${escapeHtml(name)}</strong> (${escapeHtml(ip)})...`
        : `Olhe para o topo da tela da sua <strong>${escapeHtml(name)}</strong> e aperte <strong>OK em "Permitir"</strong> usando o controle remoto da Samsung...`,
      false
    );

    try {
      const localIp = currentNetworkData && currentNetworkData.ip ? currentNetworkData.ip : '';
      const res = await fetch('/api/launch-tv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tvIp: ip, localIp })
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || 'Falha ao enviar comando para a Smart TV.');
      }

      const resolvedLabel = payload.displayName || name;
      const hit = discoveredTvsCache.find((t) => t.ip === ip);
      if (hit) hit.paired = true;

      setTvLaunchStatus(
        `<div class="tv-status-row">
          <span>
            Navegador aberto na <strong>${escapeHtml(resolvedLabel)}</strong>!
            Se for o 1º acesso e abrir na página inicial da Samsung, basta clicar na barra de endereço da TV que o Mirra preenche o link sozinho — ou clique ao lado com o teclado aberto:
          </span>
          <button
            type="button"
            class="m-btn m-btn-secondary m-btn-sm"
            data-send-ime-ip="${escapeHtml(ip)}"
            data-send-ime-name="${escapeHtml(resolvedLabel)}"
          >
            Preencher Link na TV
          </button>
        </div>`,
        false
      );

      if (autoLaunchTvLabel) {
        autoLaunchTvLabel.textContent = 'Navegador aberto na TV!';
      }

      renderDiscoveredTvsModalList();
      await scanSamsungTvs({ silent: true });
      renderDiscoveredTvsModalList();
    } catch (err) {
      if (tvLauncherModal && tvLauncherModal.classList.contains('hidden')) {
        tvLauncherModal.classList.remove('hidden');
        renderDiscoveredTvsModalList();
      }
      setTvLaunchStatus(escapeHtml(err.message || String(err)), true);
    } finally {
      isLaunchingOnTv = false;
      if (btnAutoLaunchTv) btnAutoLaunchTv.disabled = false;
      setTimeout(updateAutoLaunchButtonCaption, 2600);
    }
  }

  async function openTvLauncherFlow() {
    if (!tvLauncherModal) return;

    // Se há apenas 1 TV pareada na casa, abre direto com 1 clique
    if (discoveredTvsCache.length === 1 && discoveredTvsCache[0].paired) {
      const single = discoveredTvsCache[0];
      await launchMirraOnSamsungTv({
        ip: single.ip,
        name: getTvDisplayLabel(single),
        paired: true,
        fromCardButton: true
      });
      return;
    }

    editingNicknameIp = '';
    setTvLaunchStatus('');
    tvLauncherModal.classList.remove('hidden');
    const found = await scanSamsungTvs({ silent: false });

    if (found.length === 1) {
      await launchMirraOnSamsungTv({
        ip: found[0].ip,
        name: getTvDisplayLabel(found[0]),
        paired: Boolean(found[0].paired),
        fromCardButton: false
      });
    }
  }

  function closeTvLauncherModal() {
    if (!tvLauncherModal) return;
    editingNicknameIp = '';
    tvLauncherModal.classList.add('hidden');
    setTvLaunchStatus('');
  }

  if (btnAutoLaunchTv) {
    btnAutoLaunchTv.addEventListener('click', openTvLauncherFlow);
  }

  if (btnDiscoverTvsPanel) {
    btnDiscoverTvsPanel.addEventListener('click', () => {
      editingNicknameIp = '';
      setTvLaunchStatus('');
      tvLauncherModal.classList.remove('hidden');
      scanSamsungTvs({ silent: false });
    });
  }

  if (btnRescanTvs) {
    btnRescanTvs.addEventListener('click', () => {
      editingNicknameIp = '';
      setTvLaunchStatus('');
      scanSamsungTvs({ silent: false });
    });
  }

  if (btnCloseTvLauncher) {
    btnCloseTvLauncher.addEventListener('click', closeTvLauncherModal);
  }

  if (tvLauncherModal) {
    tvLauncherModal.addEventListener('click', (e) => {
      if (e.target === tvLauncherModal) closeTvLauncherModal();
    });
  }

  if (tvLaunchStatusBanner) {
    tvLaunchStatusBanner.addEventListener('click', (e) => {
      const imeBtn = e.target.closest('button[data-send-ime-ip]');
      if (!imeBtn) return;
      sendImeUrlToTv(imeBtn.dataset.sendImeIp, imeBtn.dataset.sendImeName || 'Smart TV');
    });
  }

  if (discoveredTvsList) {
    discoveredTvsList.addEventListener('click', (e) => {
      const editBtn = e.target.closest('button[data-edit-nick-ip]');
      if (editBtn) {
        const ip = editBtn.dataset.editNickIp;
        editingNicknameIp = editingNicknameIp === ip ? '' : ip;
        renderDiscoveredTvsModalList();
        return;
      }

      const cancelBtn = e.target.closest('button[data-cancel-nick]');
      if (cancelBtn) {
        editingNicknameIp = '';
        renderDiscoveredTvsModalList();
        return;
      }

      const saveBtn = e.target.closest('button[data-save-nick-ip]');
      if (saveBtn) {
        const ip = saveBtn.dataset.saveNickIp;
        const mac = saveBtn.dataset.saveNickMac || '';
        const inputEl = discoveredTvsList.querySelector(
          `input[data-nick-input-for="${CSS.escape(ip)}"]`
        );
        const val = inputEl ? inputEl.value : '';
        saveTvNicknameRequest(ip, mac, val);
        return;
      }

      const clearBtn = e.target.closest('button[data-clear-nick-ip]');
      if (clearBtn) {
        saveTvNicknameRequest(clearBtn.dataset.clearNickIp, clearBtn.dataset.clearNickMac || '', '');
        return;
      }

      const launchBtn = e.target.closest('button[data-launch-tv-ip]');
      if (launchBtn) {
        launchMirraOnSamsungTv({
          ip: launchBtn.dataset.launchTvIp,
          name: launchBtn.dataset.launchTvName || 'Samsung TV',
          paired: launchBtn.dataset.launchTvPaired === '1',
          fromCardButton: false
        });
      }
    });

    discoveredTvsList.addEventListener('keydown', (e) => {
      const inputEl = e.target.closest('input[data-nick-input-for]');
      if (!inputEl) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        const ip = inputEl.dataset.nickInputFor;
        const tv = discoveredTvsCache.find((t) => t.ip === ip);
        saveTvNicknameRequest(ip, (tv && tv.wifiMac) || '', inputEl.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        editingNicknameIp = '';
        renderDiscoveredTvsModalList();
      }
    });
  }

  if (btnLaunchManualIp) {
    btnLaunchManualIp.addEventListener('click', () => {
      const manualIp = manualTvIpInput ? manualTvIpInput.value.trim() : '';
      if (!manualIp) {
        setTvLaunchStatus('Digite o endereço IP local da sua TV Samsung (ex: 192.168.1.50).', true);
        return;
      }
      launchMirraOnSamsungTv({
        ip: manualIp,
        name: `Samsung TV (${manualIp})`,
        paired: false,
        fromCardButton: false
      });
    });
  }

  if (manualTvIpInput) {
    manualTvIpInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        btnLaunchManualIp.click();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tvLauncherModal && !tvLauncherModal.classList.contains('hidden')) {
      closeTvLauncherModal();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (localStream) {
      socket.emit('sender-stop-stream');
    }
  });

  loadSenderPrefs();
  renderLocalDeviceIdentity();
  loadNetworkInfo().then(() => {
    scanSamsungTvs({ silent: true });
  });
})();
