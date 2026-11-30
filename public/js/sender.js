(() => {
  const QUALITY_PRESETS = {
    '720p30': { label: '720p 30fps', width: 1280, height: 720, frameRate: 30, maxBitrate: 4_000_000 },
    '1080p30': { label: '1080p 30fps', width: 1920, height: 1080, frameRate: 30, maxBitrate: 8_000_000 },
    '1080p60': { label: '1080p 60fps', width: 1920, height: 1080, frameRate: 60, maxBitrate: 12_000_000 }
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

  // Elementos do Menu & Abas
  const menuTabs = document.querySelectorAll('.menu-tab[data-tab]');
  const tabPanels = document.querySelectorAll('.tab-panel');
  const menuTvCount = document.getElementById('menuTvCount');
  const receiverSummaryChip = document.getElementById('receiverSummaryChip');

  // Avisos e Identificação
  const hostSubtitle = document.getElementById('hostSubtitle');
  const webviewWarning = document.getElementById('webviewWarning');
  const webviewName = document.getElementById('webviewName');
  const btnOpenExternalBrowser = document.getElementById('btnOpenExternalBrowser');
  const secureContextWarning = document.getElementById('secureContextWarning');
  const receiverSuggestionBanner = document.getElementById('receiverSuggestionBanner');
  const suggestedDeviceLabel = document.getElementById('suggestedDeviceLabel');
  const errorBanner = document.getElementById('errorBanner');

  // Resumo dos Dispositivos
  const localDeviceTitle = document.getElementById('localDeviceTitle');
  const localDeviceMeta = document.getElementById('localDeviceMeta');
  const remoteDeviceTitle = document.getElementById('remoteDeviceTitle');
  const remoteDeviceMeta = document.getElementById('remoteDeviceMeta');
  const tvStatusDot = document.getElementById('tvStatusDot');

  // Controles de Transmissão
  const btnStart = document.getElementById('btnStart');
  const btnStop = document.getElementById('btnStop');
  const qualitySelect = document.getElementById('qualitySelect');
  const codecSelect = document.getElementById('codecSelect');
  const audioToggleSelect = document.getElementById('audioToggleSelect');
  const previewVideo = document.getElementById('previewVideo');
  const previewPlaceholder = document.getElementById('previewPlaceholder');
  const previewMeta = document.getElementById('previewMeta');
  const previewResolution = document.getElementById('previewResolution');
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
  const firewallCmd = document.getElementById('firewallCmd');
  const btnCopyFirewall = document.getElementById('btnCopyFirewall');

  previewVideo.muted = true;
  previewVideo.volume = 0;

  let localStream = null;
  let hostName = '';
  let currentNetworkData = null;
  let connectedReceivers = [];
  const peerConnections = new Map();
  const pendingIceCandidates = new Map();

  // Navegação por Abas do Menu Unificado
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

  // Exibição inicial da detecção local
  function renderLocalDeviceIdentity() {
    localDeviceTitle.textContent = `${myDevice.deviceName} • ${myDevice.browser}`;
    const hostLabel = hostName ? `Host: ${hostName} • ` : '';
    localDeviceMeta.textContent = `${hostLabel}Tela ${myDevice.resolution} • ${
      myDevice.canCaptureScreen ? 'Pronto para transmitir' : 'Captura indisponível neste navegador'
    }`;

    if (hostName) {
      hostSubtitle.textContent = `Servidor em ${hostName} • WebRTC Local`;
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
      ['Resolução da Tela', myDevice.resolution],
      ['Captura de Tela', myDevice.canCaptureScreen ? 'Suportada' : 'Bloqueada neste navegador']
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
        label: 'Conexão com Servidor Local (Socket.io)',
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
          ? 'Indisponível em WebView — abra no Chrome/Edge'
          : 'Indisponível',
        level: myDevice.canCaptureScreen ? 'diag-ok' : 'diag-fail'
      },
      {
        label: 'Captura de Áudio do Sistema',
        status: myDevice.canCaptureSystemAudio ? 'Suportada (Chromium)' : 'Parcial / Somente vídeo',
        level: myDevice.canCaptureSystemAudio ? 'diag-ok' : 'diag-warn'
      },
      {
        label: 'WebRTC Peer-to-Peer na LAN',
        status: myDevice.hasWebRTC ? 'Suportado' : 'Indisponível',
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

    if (count === 0) {
      tvStatusDot.classList.remove('connected');
      remoteDeviceTitle.textContent = 'Nenhum receptor conectado';
      remoteDeviceMeta.textContent = 'Abra o endereço ao lado na sua Smart TV';
      receiversList.innerHTML =
        '<p class="empty-state">Nenhum receptor conectado no momento. Abra a URL ou escaneie o QR Code na Smart TV.</p>';
      return;
    }

    tvStatusDot.classList.add('connected');
    const primary = connectedReceivers[0];
    const primaryName =
      primary.device && primary.device.deviceName
        ? `${primary.device.deviceName} • ${primary.device.browser || primary.device.osName}`
        : 'Receptor Conectado';

    remoteDeviceTitle.textContent =
      count === 1 ? primaryName : `${primaryName} (+${count - 1})`;
    remoteDeviceMeta.textContent = `${primary.ip || 'Rede local'} • ${
      primary.audioReady ? 'Áudio e tela prontos' : 'Aguardando confirmação na TV'
    }`;

    receiversList.innerHTML = connectedReceivers
      .map((tv) => {
        const dev = tv.device || {};
        const title = dev.deviceName
          ? `${dev.deviceName} (${dev.osName || 'TV'})`
          : 'Dispositivo Receptor';
        const sub = [
          dev.browser || 'Navegador',
          tv.ip || 'LAN',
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

  function updateStreamingUi(isStreaming) {
    btnStart.classList.toggle('hidden', isStreaming);
    btnStop.classList.toggle('hidden', !isStreaming);
    previewPlaceholder.classList.toggle('hidden', isStreaming);
    previewMeta.classList.toggle('hidden', !isStreaming);
    streamDot.classList.toggle('live', isStreaming);
    streamStateBadge.textContent = isStreaming ? 'Transmitindo' : 'Inativo';
    streamStateBadge.classList.toggle('active', isStreaming);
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
      previewResolution.textContent = `${width}x${height} @ ${fps}fps`;
    }

    if (audioTrack) {
      previewAudioStatus.textContent = 'Áudio do sistema ativo';
      previewAudioStatus.classList.remove('warn');
    } else {
      previewAudioStatus.textContent =
        audioToggleSelect.value === 'off'
          ? 'Modo somente vídeo'
          : 'Sem áudio do sistema (não marcado na captura)';
      previewAudioStatus.classList.toggle('warn', audioToggleSelect.value !== 'off');
    }
  }

  function preferH264Codec(pc) {
    if (codecSelect.value !== 'h264') return true;

    try {
      if (typeof RTCRtpSender === 'undefined' || typeof RTCRtpSender.getCapabilities !== 'function') {
        return false;
      }

      const capabilities = RTCRtpSender.getCapabilities('video');
      if (!capabilities || !Array.isArray(capabilities.codecs)) return false;

      const h264Primary = [];
      const h264Other = [];
      const otherCodecs = [];

      for (const codec of capabilities.codecs) {
        const mime = (codec.mimeType || '').toLowerCase();
        const fmtp = (codec.sdpFmtpLine || '').toLowerCase();

        if (mime === 'video/h264') {
          const isPacketization1 = fmtp.includes('packetization-mode=1');
          const isBaseline = fmtp.includes('42e01f') || fmtp.includes('42001f');
          if (isPacketization1 && isBaseline) {
            h264Primary.push(codec);
          } else {
            h264Other.push(codec);
          }
        } else {
          otherCodecs.push(codec);
        }
      }

      if (h264Primary.length === 0 && h264Other.length === 0) return false;

      const orderedCodecs = [...h264Primary, ...h264Other, ...otherCodecs];
      for (const transceiver of pc.getTransceivers()) {
        const trackKind = transceiver.sender && transceiver.sender.track && transceiver.sender.track.kind;
        if (trackKind === 'video' && typeof transceiver.setCodecPreferences === 'function') {
          transceiver.setCodecPreferences(orderedCodecs);
          return true;
        }
      }
    } catch (_err) {
      // Fallback para SDP se necessário
    }
    return false;
  }

  function preferH264InSdp(sdp) {
    if (!sdp || codecSelect.value !== 'h264') return sdp;
    const lines = sdp.split('\r\n');
    const mVideoIndex = lines.findIndex((line) => line.startsWith('m=video '));
    if (mVideoIndex === -1) return sdp;

    const h264Payloads = new Set();
    const h264Regex = /^a=rtpmap:(\d+)\s+H264\/90000/i;

    for (const line of lines) {
      const match = line.match(h264Regex);
      if (match) h264Payloads.add(match[1]);
    }

    if (h264Payloads.size === 0) return sdp;

    const parts = lines[mVideoIndex].trim().split(/\s+/);
    if (parts.length <= 3) return sdp;

    const header = parts.slice(0, 3);
    const payloads = parts.slice(3);
    const prioritized = [
      ...payloads.filter((pt) => h264Payloads.has(pt)),
      ...payloads.filter((pt) => !h264Payloads.has(pt))
    ];

    lines[mVideoIndex] = [...header, ...prioritized].join(' ');
    return lines.join('\r\n');
  }

  async function tuneSenderBitrate(pc) {
    const preset = QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS['1080p30'];

    for (const sender of pc.getSenders()) {
      if (!sender.track || typeof sender.getParameters !== 'function') continue;

      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }

        if (sender.track.kind === 'video') {
          params.encodings[0].maxBitrate = preset.maxBitrate;
          params.encodings[0].maxFramerate = preset.frameRate;
          params.degradationPreference = 'balanced';
        } else if (sender.track.kind === 'audio') {
          params.encodings[0].maxBitrate = 256_000;
        }

        await sender.setParameters(params);
      } catch (_err) {
        // Ignora parâmetros opcionais não suportados
      }
    }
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

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnections.set(tvId, pc);

    for (const track of localStream.getTracks()) {
      pc.addTrack(track, localStream);
    }

    const appliedViaCapabilities = preferH264Codec(pc);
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
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (peerConnections.get(tvId) === pc) {
          closePeerConnection(tvId);
        }
      }
    };

    try {
      const offer = await pc.createOffer();
      const sdp = appliedViaCapabilities ? offer.sdp : preferH264InSdp(offer.sdp);
      await pc.setLocalDescription({ type: offer.type, sdp });

      socket.emit('webrtc-offer', {
        targetId: tvId,
        sdp: pc.localDescription
      });
    } catch (err) {
      console.error('Erro ao criar oferta WebRTC:', err);
      closePeerConnection(tvId);
    }
  }

  async function requestDisplayStreamWithFallback(preset, wantAudio) {
    const primaryConstraints = {
      video: {
        width: { ideal: preset.width },
        height: { ideal: preset.height },
        frameRate: { ideal: preset.frameRate },
        displaySurface: 'monitor'
      },
      audio: wantAudio
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        : false
    };

    if (wantAudio) {
      primaryConstraints.systemAudio = 'include';
    }

    try {
      return await navigator.mediaDevices.getDisplayMedia(primaryConstraints);
    } catch (err) {
      if (err && err.name === 'NotAllowedError') throw err;
      // Fallback caso o navegador rejeite constraints avançadas ou áudio de sistema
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
        'Você está em um navegador interno (IDE/WebView) que não suporta captura de tela. Clique em "Abrir no Navegador do PC" no topo da página.'
      );
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      showError('API de captura indisponível. Acesse via http://localhost:3000 no Chrome ou Edge.');
      return;
    }

    const preset = QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS['1080p30'];
    const wantAudio = audioToggleSelect.value !== 'off';

    try {
      const stream = await requestDisplayStreamWithFallback(preset, wantAudio);

      stopStreaming(false);
      localStream = stream;

      const videoTrack = localStream.getVideoTracks()[0];
      if (videoTrack) {
        if ('contentHint' in videoTrack) {
          videoTrack.contentHint = 'motion';
        }
        if (typeof videoTrack.applyConstraints === 'function') {
          await videoTrack
            .applyConstraints({
              width: { ideal: preset.width, max: preset.width },
              height: { ideal: preset.height, max: preset.height },
              frameRate: { ideal: preset.frameRate, max: preset.frameRate }
            })
            .catch(() => {});
        }
        videoTrack.addEventListener('ended', () => {
          stopStreaming(true);
        });
      }

      previewVideo.srcObject = localStream;
      previewVideo.muted = true;
      await previewVideo.play().catch(() => {});

      updatePreviewMetadata();
      updateStreamingUi(true);

      socket.emit('sender-start-stream', {
        qualityLabel: preset.label,
        hasAudio: localStream.getAudioTracks().length > 0
      });
    } catch (err) {
      if (err && err.name === 'NotAllowedError') {
        showError('Captura cancelada na janela do navegador.');
      } else if (err && err.name === 'NotSupportedError') {
        myDevice.isEmbeddedWebview = true;
        myDevice.canCaptureScreen = false;
        myDevice.browser = 'Navegador Interno / WebView';
        renderLocalDeviceIdentity();
        socket.emit('register-sender', { device: myDevice });
        showError(
          'Este painel está aberto em um navegador embutido que não possui janela de captura de tela. Clique em "Abrir no Navegador do PC" acima para abrir no seu Chrome/Edge.'
        );
      } else {
        showError(`Não foi possível iniciar a captura de tela: ${err.message || err}`);
      }
    }
  }

  function stopStreaming(notifyServer = true) {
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
    if (!localStream) return;
    const preset = QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS['1080p30'];
    const videoTrack = localStream.getVideoTracks()[0];

    if (videoTrack && typeof videoTrack.applyConstraints === 'function') {
      try {
        await videoTrack.applyConstraints({
          width: { ideal: preset.width, max: preset.width },
          height: { ideal: preset.height, max: preset.height },
          frameRate: { ideal: preset.frameRate, max: preset.frameRate }
        });
        updatePreviewMetadata();
      } catch (_err) {}
    }

    for (const pc of peerConnections.values()) {
      await tuneSenderBitrate(pc);
    }

    socket.emit('sender-update-stream-meta', {
      qualityLabel: preset.label,
      hasAudio: localStream.getAudioTracks().length > 0
    });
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
    btnOpenExternalBrowser.textContent = 'Abrindo navegador...';
    try {
      await fetch('/api/open-external-browser', { method: 'POST' });
      btnOpenExternalBrowser.textContent = 'Aberto no navegador!';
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

  // Socket.io
  socket.on('connect', () => {
    socket.emit('register-sender', { device: myDevice });
    renderDiagnostics();

    if (localStream) {
      const preset = QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS['1080p30'];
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

  socket.on('webrtc-answer', async ({ tvId, tvIp, sdp }) => {
    const pc = peerConnections.get(tvId);
    if (!pc || !sdp) return;

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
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
