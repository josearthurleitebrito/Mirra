(() => {
  /**
   * Perfis calibrados para 60 FPS reais e estáveis na LAN sem estouro de pacotes UDP:
   * - Em 60fps usamos degradationPreference: 'maintain-framerate' + scaleResolutionDownBy: 1.0
   *   para o Chrome não cortar os quadros pela metade (60 -> 30fps).
   * - Sem x-google-min-bitrate alto (que gerava rajadas de pacotes/artefatos na imagem).
   */
  const QUALITY_PRESETS = {
    '1080p60_cinema': {
      label: '1080p 60fps',
      width: 1920,
      height: 1080,
      frameRate: 60,
      minKbps: 2_000,
      startKbps: 6_000,
      maxKbps: 12_000,
      maxBitrate: 12_000_000,
      degradation: 'maintain-resolution',
      contentHint: ''
    },
    '1080p60_game': {
      label: '1080p 60fps Ultra',
      width: 1920,
      height: 1080,
      frameRate: 60,
      minKbps: 3_000,
      startKbps: 8_000,
      maxKbps: 15_000,
      maxBitrate: 15_000_000,
      degradation: 'maintain-resolution',
      contentHint: ''
    },
    '1080p30_sharp': {
      label: '1080p 30fps Nítido',
      width: 1920,
      height: 1080,
      frameRate: 30,
      minKbps: 2_000,
      startKbps: 5_000,
      maxKbps: 10_000,
      maxBitrate: 10_000_000,
      degradation: 'maintain-resolution',
      contentHint: 'detail'
    },
    '720p60_light': {
      label: '720p 60fps Leve',
      width: 1280,
      height: 720,
      frameRate: 60,
      minKbps: 1_200,
      startKbps: 3_500,
      maxKbps: 6_500,
      maxBitrate: 6_500_000,
      degradation: 'maintain-resolution',
      contentHint: ''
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
    label: 'Computador • Navegador Web',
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

  // Avisos e Identificação
  const hostSubtitle = document.getElementById('hostSubtitle');
  const webviewWarning = document.getElementById('webviewWarning');
  const webviewName = document.getElementById('webviewName');
  const btnOpenExternalBrowser = document.getElementById('btnOpenExternalBrowser');
  const secureContextWarning = document.getElementById('secureContextWarning');
  const receiverSuggestionBanner = document.getElementById('receiverSuggestionBanner');
  const suggestedDeviceLabel = document.getElementById('suggestedDeviceLabel');
  const sameMachineTvWarning = document.getElementById('sameMachineTvWarning');
  const errorBanner = document.getElementById('errorBanner');

  // Ponte de Dispositivos
  const localDeviceTitle = document.getElementById('localDeviceTitle');
  const localDeviceMeta = document.getElementById('localDeviceMeta');
  const remoteDeviceTitle = document.getElementById('remoteDeviceTitle');
  const remoteDeviceMeta = document.getElementById('remoteDeviceMeta');
  const tvStatusDot = document.getElementById('tvStatusDot');
  const tvBridgeIcon = document.getElementById('tvBridgeIcon');
  const bridgeConnector = document.getElementById('bridgeConnector');
  const connectorLabel = document.getElementById('connectorLabel');

  // Controles de Transmissão
  const btnStart = document.getElementById('btnStart');
  const btnStop = document.getElementById('btnStop');
  const qualitySelect = document.getElementById('qualitySelect');
  const codecSelect = document.getElementById('codecSelect');
  const audioToggleSelect = document.getElementById('audioToggleSelect');
  const previewToggleSelect = document.getElementById('previewToggleSelect');
  const previewWrapper = document.getElementById('previewWrapper');
  const previewVideo = document.getElementById('previewVideo');
  const previewPlaceholder = document.getElementById('previewPlaceholder');
  const previewMeta = document.getElementById('previewMeta');
  const previewResolution = document.getElementById('previewResolution');
  const previewLiveBitrate = document.getElementById('previewLiveBitrate');
  const previewAudioStatus = document.getElementById('previewAudioStatus');
  const streamDot = document.getElementById('streamDot');
  const streamStateBadge = document.getElementById('streamStateBadge');

  // Rede & QR Code
  const tvUrlText = document.getElementById('tvUrlText');
  const shortTvUrlText = document.getElementById('shortTvUrlText');
  const directTvUrlText = document.getElementById('directTvUrlText');
  const btnCopyUrl = document.getElementById('btnCopyUrl');
  const btnCopyShortUrl = document.getElementById('btnCopyShortUrl');
  const btnCopyDirectUrl = document.getElementById('btnCopyDirectUrl');
  const qrCodeImg = document.getElementById('qrCodeImg');
  const qrCodeImgLarge = document.getElementById('qrCodeImgLarge');
  const qrLoading = document.getElementById('qrLoading');
  const interfaceSelect = document.getElementById('interfaceSelect');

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

  previewVideo.muted = true;
  previewVideo.volume = 0;

  let localStream = null;
  let hostName = '';
  let currentNetworkData = null;
  let connectedReceivers = [];
  let statsInterval = null;
  const lastBytesByTv = new Map();
  const peerConnections = new Map();
  const pendingIceCandidates = new Map();

  function getActivePreset() {
    return QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS['1080p60_cinema'];
  }

  function syncPresetCardsUi(selectedKey) {
    presetCards.forEach((card) => {
      const isSelected = card.dataset.preset === selectedKey;
      card.classList.toggle('active', isSelected);
      card.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
    if (qualitySelect.value !== selectedKey && QUALITY_PRESETS[selectedKey]) {
      qualitySelect.value = selectedKey;
    }
  }

  presetCards.forEach((card) => {
    card.addEventListener('click', () => {
      const key = card.dataset.preset;
      syncPresetCardsUi(key);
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
    sameMachineTvWarning.classList.toggle('hidden', !hasLocalTvTab);
  }

  function renderLocalDeviceIdentity() {
    localDeviceTitle.textContent = `${myDevice.deviceName} • ${myDevice.browser}`;
    const hostLabel = hostName ? `${hostName} • ` : '';
    localDeviceMeta.textContent = `${hostLabel}Tela ${myDevice.resolution}`;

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

    const rows = [
      ['Aparelho detectado', myDevice.deviceName],
      ['Sistema Operacional', myDevice.osName],
      ['Navegador', myDevice.browser],
      ['Nome na Rede (Host)', hostName || 'Local'],
      ['Resolução do Monitor', myDevice.resolution],
      ['Captura de Tela', myDevice.canCaptureScreen ? 'Liberada' : 'Abra no Chrome / Edge']
    ];

    senderDetailsBox.innerHTML = rows
      .map(
        ([label, value]) =>
          `<div class="detail-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
      )
      .join('');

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
      renderLocalDeviceIdentity();

      tvUrlText.textContent = data.tvShortUrl || data.tvUrl;
      shortTvUrlText.textContent = data.tvShortUrl || data.tvUrl;
      directTvUrlText.textContent = data.tvUrl;

      if (data.qrCodeDataUrl) {
        qrCodeImg.src = data.qrCodeDataUrl;
        qrCodeImg.classList.remove('hidden');
        qrCodeImgLarge.src = data.qrCodeDataUrl;
        qrCodeImgLarge.classList.remove('hidden');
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

  function renderReceivers(tvs) {
    connectedReceivers = Array.isArray(tvs) ? tvs : [];
    const count = connectedReceivers.length;

    menuTvCount.textContent = String(count);
    menuTvCount.classList.toggle('online', count > 0);
    receiversCountBadge.textContent = count === 1 ? '1 conectado' : `${count} conectados`;
    updateLocalSameMachineWarning();

    if (count === 0) {
      tvStatusDot.classList.remove('connected');
      tvBridgeIcon.classList.remove('connected');
      remoteDeviceTitle.textContent = 'Aguardando sua Smart TV...';
      remoteDeviceMeta.textContent = 'Abra o link ao lado na TV ou escaneie o QR';
      receiversList.innerHTML =
        '<p class="empty-state">Nenhuma TV conectada ainda. Abra o link na sua Smart TV para ela aparecer aqui automaticamente.</p>';
      updateBridgeConnector();
      return;
    }

    tvStatusDot.classList.add('connected');
    tvBridgeIcon.classList.add('connected');
    const primary = connectedReceivers[0];
    const primaryName =
      primary.device && primary.device.deviceName
        ? `${primary.device.deviceName} • ${primary.device.browser || primary.device.osName}`
        : 'Smart TV Conectada';

    remoteDeviceTitle.textContent =
      count === 1 ? primaryName : `${primaryName} (+${count - 1})`;
    remoteDeviceMeta.textContent = `${primary.ip || 'Rede local'} • ${
      primary.audioReady ? 'Som e tela liberados' : 'Toque em OK na TV p/ som'
    }`;
    updateBridgeConnector();

    receiversList.innerHTML = connectedReceivers
      .map((tv) => {
        const dev = tv.device || {};
        const title = dev.deviceName
          ? `${dev.deviceName} (${dev.osName || 'Receptor'})`
          : 'Dispositivo Receptor';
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
            <div class="receiver-info">
              <strong>${escapeHtml(title)}</strong>
              <small>${escapeHtml(sub)}</small>
            </div>
            <div class="receiver-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="refresh" data-tv-id="${escapeHtml(tv.id)}">
                Reconectar Vídeo
              </button>
              <button type="button" class="btn btn-danger btn-sm" data-action="disconnect" data-tv-id="${escapeHtml(tv.id)}">
                Desconectar
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function updateBridgeConnector() {
    const isLive = Boolean(localStream);
    const hasTv = connectedReceivers.length > 0;
    bridgeConnector.classList.toggle('live', isLive && hasTv);

    if (isLive && hasTv) {
      connectorLabel.textContent = 'Ao vivo';
    } else if (isLive) {
      connectorLabel.textContent = 'Capturando';
    } else if (hasTv) {
      connectorLabel.textContent = 'Conectado';
    } else {
      connectorLabel.textContent = 'Pronto';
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
    streamDot.classList.toggle('live', isStreaming);
    streamStateBadge.textContent = isStreaming ? 'Transmitindo ao vivo' : 'Pronto';
    streamStateBadge.classList.toggle('active', isStreaming);

    if (!isStreaming) {
      previewPlaceholder.classList.remove('hidden');
      previewPlaceholder.querySelector('span').textContent = 'Sua tela aparecerá aqui ao iniciar';
      previewPlaceholder.querySelector('small').textContent =
        'O áudio fica mudo neste preview para nunca dar eco no PC';
    } else {
      updatePreviewVisibility();
    }

    updateBridgeConnector();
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
   * Pontua perfis H.264 priorizando perfis SEM B-frames (Constrained High 640c / Main 4d00 / Constrained Baseline 42e0)
   * e evitando High Profile irrestrito (6400) que pode causar artefatos de reordenação no MediaFoundation do Windows.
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

      if (profileHex === '64' && constraintHex !== '00') {
        score += 320; // Constrained High (sem B-frames, ideal p/ tempo real)
      } else if (profileHex === '4d') {
        score += 280; // Main Profile
      } else if (profileHex === '42') {
        score += 220; // Constrained Baseline (super estável e universal)
      } else if (profileHex === '64') {
        score += 120; // High irrestrito por último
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
      if (choice === 'vp9' && vp9Codecs.length > 0) {
        ordered = [...vp9Codecs, ...vp8Codecs, ...h264Codecs, ...otherCodecs, ...auxiliaryCodecs];
      } else if (choice === 'h264' && h264Codecs.length > 0) {
        ordered = [...h264Codecs, ...vp8Codecs, ...vp9Codecs, ...otherCodecs, ...auxiliaryCodecs];
      } else if (vp8Codecs.length > 0) {
        // VP8 possui o controle de quadros 60fps e recuperação de pacotes mais estável do Chromium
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
  function enhanceOfferSdp(sdp, preset) {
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
        if (!lines[i + 1] || !lines[i + 1].startsWith('b=AS:')) {
          out.push(`b=AS:${preset.maxKbps}`);
        }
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

      if (currentMedia === 'video' && line.startsWith('a=fmtp:')) {
        const m = line.match(/^a=fmtp:(\d+)\s+(.*)$/);
        if (m && videoCodecPts.has(m[1]) && !m[2].includes('apt=')) {
          existingFmtpPts.add(m[1]);
          let params = m[2];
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
            params += ';stereo=1;sprop-stereo=1;maxaveragebitrate=256000;useinbandfec=1';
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

  async function tuneSenderBitrate(pc) {
    const preset = getActivePreset();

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
          params.encodings[0].scaleResolutionDownBy = 1.0;
          params.encodings[0].priority = 'high';
          params.encodings[0].networkPriority = 'high';
        } else if (sender.track.kind === 'audio') {
          params.encodings[0].maxBitrate = 256_000;
          params.encodings[0].priority = 'high';
          params.encodings[0].networkPriority = 'high';
        }

        await sender.setParameters(params);
      } catch (_err) {}
    }
  }

  function startTelemetryLoop() {
    stopTelemetryLoop();
    statsInterval = setInterval(async () => {
      if (!localStream || peerConnections.size === 0) {
        previewLiveBitrate.textContent = 'Aguardando TV conectar...';
        previewLiveBitrate.classList.remove('good');
        return;
      }

      const [firstTvId, firstPc] = peerConnections.entries().next().value;
      if (!firstPc || typeof firstPc.getStats !== 'function') return;

      try {
        const stats = await firstPc.getStats();
        let videoReport = null;
        let codecMime = '';

        stats.forEach((report) => {
          if (report.type === 'outbound-rtp' && report.kind === 'video') {
            videoReport = report;
          }
        });

        if (!videoReport) return;

        if (videoReport.codecId && stats.get(videoReport.codecId)) {
          const rawMime = stats.get(videoReport.codecId).mimeType || '';
          codecMime = rawMime.replace(/^video\//i, '').toUpperCase();
        }

        const now = videoReport.timestamp || performance.now();
        const bytes = videoReport.bytesSent || 0;
        const prev = lastBytesByTv.get(firstTvId);
        lastBytesByTv.set(firstTvId, { bytes, timestamp: now });

        let mbpsText = '';
        if (prev && now > prev.timestamp && bytes >= prev.bytes) {
          const mbps = ((bytes - prev.bytes) * 8) / ((now - prev.timestamp) * 1000);
          mbpsText = `${mbps.toFixed(1)} Mbps`;
        }

        const sentW = videoReport.frameWidth || '';
        const sentH = videoReport.frameHeight || '';
        const sentFps = videoReport.framesPerSecond ? Math.round(videoReport.framesPerSecond) : '';
        const resPart = sentW && sentH ? `${sentW}x${sentH}` : '';
        const fpsPart = sentFps ? `${sentFps}fps` : '';

        const summary = [
          resPart && fpsPart ? `Envio: ${resPart} @ ${fpsPart}` : resPart,
          codecMime,
          mbpsText
        ]
          .filter(Boolean)
          .join(' • ');

        if (summary) {
          previewLiveBitrate.textContent = summary;
          previewLiveBitrate.classList.add('good');
          socket.emit('sender-update-stream-meta', {
            qualityLabel: [resPart, fpsPart, codecMime, mbpsText].filter(Boolean).join(' • '),
            hasAudio: localStream.getAudioTracks().length > 0
          });
        }
      } catch (_err) {}
    }, 1800);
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

    // Tenta solicitar 60Hz cravados (min + ideal + max) no capturador DXGI do Windows
    try {
      await videoTrack.applyConstraints({
        width: { ideal: preset.width, max: preset.width },
        height: { ideal: preset.height, max: preset.height },
        frameRate: { min: preset.frameRate, ideal: preset.frameRate, max: preset.frameRate }
      });
      return;
    } catch (_err) {}

    try {
      await videoTrack.applyConstraints({
        width: { ideal: preset.width, max: preset.width },
        height: { ideal: preset.height, max: preset.height },
        frameRate: { ideal: preset.frameRate, max: preset.frameRate }
      });
    } catch (_err2) {}
  }

  async function requestDisplayStreamWithFallback(preset, wantAudio) {
    const primaryConstraints = {
      video: {
        width: { ideal: preset.width, max: preset.width },
        height: { ideal: preset.height, max: preset.height },
        frameRate: { ideal: preset.frameRate, max: preset.frameRate },
        displaySurface: 'monitor'
      },
      audio: wantAudio
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 2,
            sampleRate: 48000
          }
        : false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include'
    };

    if (wantAudio) {
      primaryConstraints.systemAudio = 'include';
    }

    try {
      return await navigator.mediaDevices.getDisplayMedia(primaryConstraints);
    } catch (err) {
      if (err && err.name === 'NotAllowedError') throw err;
      try {
        return await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: wantAudio
        });
      } catch (err2) {
        if (err2 && err2.name === 'NotAllowedError') throw err2;
        if (wantAudio) {
          return await navigator.mediaDevices.getDisplayMedia({ video: true });
        }
        throw err2;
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
      if (videoTrack) {
        applyContentHintToVideoTrack();
        await lockTrackHighFramerate(videoTrack, preset);
        videoTrack.addEventListener('ended', () => {
          stopStreaming(true);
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
      if (err && err.name === 'NotAllowedError') {
        showError('Captura cancelada na janela de seleção.');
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
  qualitySelect.addEventListener('change', applySelectedQualityLive);
  previewToggleSelect.addEventListener('change', updatePreviewVisibility);
  codecSelect.addEventListener('change', () => {
    if (!localStream) return;
    for (const tvId of peerConnections.keys()) {
      createOfferForTv(tvId);
    }
  });

  interfaceSelect.addEventListener('change', () => {
    loadNetworkInfo(interfaceSelect.value);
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

  btnCopyUrl.addEventListener('click', () =>
    copyWithFeedback(btnCopyUrl, currentNetworkData && (currentNetworkData.tvShortUrl || currentNetworkData.tvUrl))
  );
  btnCopyShortUrl.addEventListener('click', () =>
    copyWithFeedback(btnCopyShortUrl, currentNetworkData && currentNetworkData.tvShortUrl)
  );
  btnCopyDirectUrl.addEventListener('click', () =>
    copyWithFeedback(btnCopyDirectUrl, currentNetworkData && currentNetworkData.tvUrl)
  );
  btnCopyFirewall.addEventListener('click', () =>
    copyWithFeedback(btnCopyFirewall, firewallCmd.textContent)
  );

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
        tick = (tick + 14) % 1920;
        ctx.fillStyle = '#0b1318';
        ctx.fillRect(0, 0, 1920, 1080);
        ctx.fillStyle = '#14b8a6';
        ctx.fillRect(tick, 220, 360, 640);
        requestAnimationFrame(drawFrame);
      }
      drawFrame();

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
        const preset = QUALITY_PRESETS['1080p60_cinema'];
        for (const t of synthStream.getTracks()) pcSender.addTrack(t, synthStream);
        preferSelectedCodec(pcSender);
        await tuneSenderBitrate(pcSender);

        const offer = await pcSender.createOffer();
        const enhancedOffer = enhanceOfferSdp(offer.sdp, preset);
        await pcSender.setLocalDescription({ type: offer.type, sdp: enhancedOffer });
        await pcReceiver.setRemoteDescription(pcSender.localDescription);

        const answer = await pcReceiver.createAnswer();
        await pcReceiver.setLocalDescription(answer);
        const upgradedAns = upgradeAnswerSdpToLevel42(answer.sdp);
        try {
          await pcSender.setRemoteDescription({ type: answer.type, sdp: upgradedAns });
        } catch (_e) {
          await pcSender.setRemoteDescription(answer);
        }
        await tuneSenderBitrate(pcSender);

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

  socket.on('sender-registered', ({ hostName: serverHost }) => {
    if (serverHost) {
      hostName = serverHost;
      renderLocalDeviceIdentity();
    }
  });

  socket.on('tv-status', ({ tvs }) => {
    renderReceivers(tvs || []);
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

  function upgradeAnswerSdpToLevel42(sdp) {
    if (!sdp) return sdp;
    return sdp.replace(/profile-level-id=([0-9a-f]{4})1f/gi, 'profile-level-id=$12a');
  }

  socket.on('webrtc-answer', async ({ tvId, tvIp, sdp }) => {
    const pc = peerConnections.get(tvId);
    if (!pc || !sdp) return;

    try {
      const upgradedSdp = upgradeAnswerSdpToLevel42(sdp.sdp);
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

  window.addEventListener('beforeunload', () => {
    if (localStream) {
      socket.emit('sender-stop-stream');
    }
  });

  renderLocalDeviceIdentity();
  loadNetworkInfo();
})();
