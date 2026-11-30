(() => {
  const QUALITY_PRESETS = {
    '720p30': { width: 1280, height: 720, frameRate: 30, maxBitrate: 4_000_000 },
    '1080p30': { width: 1920, height: 1080, frameRate: 30, maxBitrate: 8_000_000 },
    '1080p60': { width: 1920, height: 1080, frameRate: 60, maxBitrate: 12_000_000 }
  };

  // Configuração WebRTC 100% LAN (sem servidores STUN/TURN externos)
  const RTC_CONFIG = {
    iceServers: []
  };

  const socket = io();

  const btnStart = document.getElementById('btnStart');
  const btnStop = document.getElementById('btnStop');
  const qualitySelect = document.getElementById('qualitySelect');
  const previewVideo = document.getElementById('previewVideo');
  const previewPlaceholder = document.getElementById('previewPlaceholder');
  const previewMeta = document.getElementById('previewMeta');
  const previewResolution = document.getElementById('previewResolution');
  const previewAudioStatus = document.getElementById('previewAudioStatus');
  const streamDot = document.getElementById('streamDot');
  const streamStateBadge = document.getElementById('streamStateBadge');
  const tvStatusDot = document.getElementById('tvStatusDot');
  const tvStatusText = document.getElementById('tvStatusText');
  const tvUrlText = document.getElementById('tvUrlText');
  const btnCopyUrl = document.getElementById('btnCopyUrl');
  const qrCodeImg = document.getElementById('qrCodeImg');
  const qrLoading = document.getElementById('qrLoading');
  const secureContextWarning = document.getElementById('secureContextWarning');
  const errorBanner = document.getElementById('errorBanner');

  // Garante que o preview local jamais reproduza som no PC
  previewVideo.muted = true;
  previewVideo.volume = 0;

  let localStream = null;
  let currentTvUrl = '';
  const peerConnections = new Map(); // tvId -> RTCPeerConnection
  const pendingIceCandidates = new Map(); // tvId -> RTCIceCandidateInit[]

  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    secureContextWarning.classList.remove('hidden');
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

  async function loadNetworkInfo() {
    try {
      const response = await fetch('/api/info');
      if (!response.ok) throw new Error('Erro ao carregar informações da rede');
      const data = await response.json();

      currentTvUrl = data.tvUrl;
      tvUrlText.textContent = data.tvUrl;

      if (data.qrCodeDataUrl) {
        qrCodeImg.src = data.qrCodeDataUrl;
        qrCodeImg.classList.remove('hidden');
        qrLoading.classList.add('hidden');
      }
    } catch (_err) {
      tvUrlText.textContent = 'Erro ao detectar IP local';
      qrLoading.textContent = 'QR Code indisponível';
    }
  }

  function updateTvStatus(count) {
    if (count > 0) {
      tvStatusDot.classList.add('connected');
      tvStatusText.textContent =
        count === 1 ? '1 Smart TV conectada' : `${count} Smart TVs conectadas`;
    } else {
      tvStatusDot.classList.remove('connected');
      tvStatusText.textContent = 'Nenhuma TV conectada';
    }
  }

  function updateStreamingUi(isStreaming) {
    if (isStreaming) {
      btnStart.classList.add('hidden');
      btnStop.classList.remove('hidden');
      previewPlaceholder.classList.add('hidden');
      previewMeta.classList.remove('hidden');
      streamDot.classList.add('live');
      streamStateBadge.textContent = 'Transmitindo';
      streamStateBadge.classList.add('active');
    } else {
      btnStart.classList.remove('hidden');
      btnStop.classList.add('hidden');
      previewPlaceholder.classList.remove('hidden');
      previewMeta.classList.add('hidden');
      streamDot.classList.remove('live');
      streamStateBadge.textContent = 'Inativo';
      streamStateBadge.classList.remove('active');
    }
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
      previewAudioStatus.textContent = 'Sem áudio do sistema (não marcado na captura)';
      previewAudioStatus.classList.add('warn');
    }
  }

  /**
   * Prioriza o codec H.264 (especialmente perfis Baseline/Constrained Baseline com packetization-mode=1)
   * para máxima compatibilidade de decodificação via hardware em navegadores de Smart TVs.
   */
  function preferH264Codec(pc) {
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

      if (h264Primary.length === 0 && h264Other.length === 0) {
        return false;
      }

      const orderedCodecs = [...h264Primary, ...h264Other, ...otherCodecs];

      for (const transceiver of pc.getTransceivers()) {
        const trackKind = transceiver.sender && transceiver.sender.track && transceiver.sender.track.kind;
        if (trackKind === 'video' && typeof transceiver.setCodecPreferences === 'function') {
          transceiver.setCodecPreferences(orderedCodecs);
          return true;
        }
      }
    } catch (_err) {
      // Ignora caso o navegador não suporte setCodecPreferences
    }
    return false;
  }

  /**
   * Fallback SDP para priorizar H.264 na linha m=video quando setCodecPreferences não estiver disponível.
   */
  function preferH264InSdp(sdp) {
    if (!sdp) return sdp;
    const lines = sdp.split('\r\n');
    const mVideoIndex = lines.findIndex((line) => line.startsWith('m=video '));
    if (mVideoIndex === -1) return sdp;

    const h264Payloads = new Set();
    const h264Regex = /^a=rtpmap:(\d+)\s+H264\/90000/i;

    for (const line of lines) {
      const match = line.match(h264Regex);
      if (match) {
        h264Payloads.add(match[1]);
      }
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
        // Ignora parâmetros opcionais não suportados pelo navegador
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
    } catch (_err) {
      // Ignora candidatos inválidos ou obsoletos
    }

    // Fallback para navegadores de Smart TV que usam/não resolvem mDNS (.local) na LAN
    if (
      peerIp &&
      candidateInit.candidate &&
      /[a-z0-9-]+\.local/i.test(candidateInit.candidate)
    ) {
      const ipCandidateStr = candidateInit.candidate.replace(/[a-z0-9-]+\.local/gi, peerIp);
      try {
        await pc.addIceCandidate(
          new RTCIceCandidate({
            ...candidateInit,
            candidate: ipCandidateStr
          })
        );
      } catch (_err) {
        // Candidato suplementar opcional
      }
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
      const finalOffer = { type: offer.type, sdp };

      await pc.setLocalDescription(finalOffer);

      socket.emit('webrtc-offer', {
        targetId: tvId,
        sdp: pc.localDescription
      });
    } catch (err) {
      console.error('Erro ao criar oferta WebRTC:', err);
      closePeerConnection(tvId);
    }
  }

  async function startStreaming() {
    showError('');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      showError(
        'API getDisplayMedia indisponível. Abra http://localhost:3000 diretamente no navegador do PC.'
      );
      return;
    }

    const preset = QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS['1080p30'];

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: preset.width, max: preset.width },
          height: { ideal: preset.height, max: preset.height },
          frameRate: { ideal: preset.frameRate, max: preset.frameRate },
          displaySurface: 'monitor'
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        systemAudio: 'include'
      });

      stopStreaming(false);
      localStream = stream;

      const videoTrack = localStream.getVideoTracks()[0];
      if (videoTrack) {
        if ('contentHint' in videoTrack) {
          videoTrack.contentHint = 'motion';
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

      socket.emit('sender-start-stream');
    } catch (err) {
      if (err && err.name === 'NotAllowedError') {
        showError('Captura cancelada ou permissão negada pelo navegador.');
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
      } catch (_err) {
        // Mantém configuração atual se o SO não aceitar redimensionamento dinâmico
      }
    }

    for (const pc of peerConnections.values()) {
      await tuneSenderBitrate(pc);
    }
  }

  btnStart.addEventListener('click', startStreaming);
  btnStop.addEventListener('click', () => stopStreaming(true));
  qualitySelect.addEventListener('change', applySelectedQualityLive);

  btnCopyUrl.addEventListener('click', async () => {
    if (!currentTvUrl) return;
    try {
      await navigator.clipboard.writeText(currentTvUrl);
      const original = btnCopyUrl.textContent;
      btnCopyUrl.textContent = 'Copiado!';
      setTimeout(() => {
        btnCopyUrl.textContent = original;
      }, 1500);
    } catch (_err) {
      // Sem permissão de área de transferência
    }
  });

  // Eventos Socket.io
  socket.on('connect', () => {
    socket.emit('register-sender');
    if (localStream) {
      socket.emit('sender-start-stream');
    }
  });

  socket.on('tv-status', ({ count }) => {
    updateTvStatus(count || 0);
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

  loadNetworkInfo();
})();
