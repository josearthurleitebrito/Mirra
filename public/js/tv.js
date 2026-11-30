(() => {
  const RTC_CONFIG = {
    iceServers: []
  };

  // Pequeno WAV silencioso para destravar política de áudio do navegador no clique do controle remoto
  const SILENT_WAV_DATA_URI =
    'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  const socket = io({
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 3000
  });

  const stage = document.getElementById('stage');
  const tvVideo = document.getElementById('tvVideo');
  const waitingOverlay = document.getElementById('waitingOverlay');
  const waitingText = document.getElementById('waitingText');
  const btnActivate = document.getElementById('btnActivate');
  const subStatus = document.getElementById('subStatus');

  let pc = null;
  let remoteStream = null;
  let pendingCandidates = [];
  let currentSenderIp = null;
  let isStreamActive = false;
  let audioUnlockedByUser = false;
  let reconnectTimer = null;
  let cursorTimer = null;

  waitingOverlay.classList.add('waiting-bg');

  function focusActivateButton() {
    if (!btnActivate.classList.contains('hidden') && !waitingOverlay.classList.contains('hidden')) {
      try {
        btnActivate.focus();
      } catch (_err) {
        // Ignora caso o navegador da TV não aceite foco programático imediato
      }
    }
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
      } catch (_err) {
        // Tenta fallback no elemento de vídeo
      }
    }

    if (typeof tvVideo.webkitEnterFullscreen === 'function') {
      try {
        tvVideo.webkitEnterFullscreen();
      } catch (_err) {
        // Sem suporte a fullscreen programático
      }
    }
  }

  function updateOverlayUi() {
    if (isStreamActive) {
      waitingOverlay.classList.remove('waiting-bg');

      if (audioUnlockedByUser && !tvVideo.muted) {
        waitingOverlay.classList.add('hidden');
      } else {
        waitingOverlay.classList.remove('hidden');
        waitingText.textContent = 'Transmissão recebida!';
        btnActivate.classList.remove('hidden');
        subStatus.textContent = 'Pressione OK no controle remoto para ativar o som e a tela cheia';
        focusActivateButton();
      }
    } else {
      waitingOverlay.classList.remove('hidden');
      waitingOverlay.classList.add('waiting-bg');
      waitingText.textContent = 'Aguardando transmissão do PC...';

      if (audioUnlockedByUser) {
        btnActivate.classList.add('hidden');
        subStatus.textContent = 'Áudio liberado — a imagem abrirá automaticamente quando o PC transmitir';
      } else {
        btnActivate.classList.remove('hidden');
        subStatus.textContent = socket.connected
          ? 'Conectado na rede local — aguardando início no PC'
          : 'Reconectando ao servidor local...';
        focusActivateButton();
      }
    }
  }

  async function tryPlayVideo() {
    if (!tvVideo.srcObject) return;

    if (audioUnlockedByUser) {
      tvVideo.muted = false;
      tvVideo.volume = 1.0;
      try {
        await tvVideo.play();
        updateOverlayUi();
        return;
      } catch (_err) {
        // Alguns navegadores de TV exigem novo clique após anexar MediaStream com áudio
        audioUnlockedByUser = false;
      }
    }

    tvVideo.muted = true;
    try {
      await tvVideo.play();
    } catch (_err) {
      // Aguardará clique no botão central
    }
    updateOverlayUi();
  }

  async function handleActivateClick() {
    audioUnlockedByUser = true;
    requestTvFullscreen();

    // Destrava contexto de áudio na sessão do navegador caso o stream ainda não tenha chegado
    try {
      const unlockAudio = new Audio(SILENT_WAV_DATA_URI);
      unlockAudio.volume = 0.01;
      await unlockAudio.play().catch(() => {});
    } catch (_err) {
      // Ignora em navegadores sem suporte a data URI WAV
    }

    tvVideo.muted = false;
    tvVideo.volume = 1.0;

    if (tvVideo.srcObject) {
      try {
        await tvVideo.play();
      } catch (_err) {
        // Mantém tentativa quando o stream estabilizar
      }
    } else {
      socket.emit('tv-request-stream');
    }

    updateOverlayUi();
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function cleanupPeerConnection(resetUi = true) {
    clearReconnectTimer();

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

    if (resetUi) {
      isStreamActive = false;
      updateOverlayUi();
    }
  }

  async function addCandidateWithLanFallback(targetPc, candidateInit, peerIp) {
    if (!candidateInit) return;

    try {
      await targetPc.addIceCandidate(new RTCIceCandidate(candidateInit));
    } catch (_err) {
      // Ignora candidato obsoleto
    }

    if (
      peerIp &&
      candidateInit.candidate &&
      /[a-z0-9-]+\.local/i.test(candidateInit.candidate)
    ) {
      const ipCandidateStr = candidateInit.candidate.replace(/[a-z0-9-]+\.local/gi, peerIp);
      try {
        await targetPc.addIceCandidate(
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

  function scheduleStreamRecovery() {
    clearReconnectTimer();
    reconnectTimer = setTimeout(() => {
      if (socket.connected) {
        socket.emit('tv-request-stream');
      }
    }, 2500);
  }

  socket.on('connect', () => {
    socket.emit('register-tv');
    updateOverlayUi();
  });

  socket.on('disconnect', () => {
    cleanupPeerConnection(true);
  });

  socket.on('tv-registered', ({ serverIp, isSenderStreaming }) => {
    if (serverIp) {
      currentSenderIp = serverIp;
    }
    if (!isSenderStreaming) {
      isStreamActive = false;
    }
    updateOverlayUi();
  });

  socket.on('stream-available', () => {
    subStatus.textContent = 'Negociando vídeo em baixa latência...';
  });

  socket.on('stream-stopped', () => {
    cleanupPeerConnection(true);
  });

  socket.on('webrtc-offer', async ({ senderId, senderIp, sdp }) => {
    if (!senderId || !sdp) return;

    if (senderIp) {
      currentSenderIp = senderIp;
    }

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
      await currentPc.setLocalDescription(answer);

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

  btnActivate.addEventListener('click', handleActivateClick);

  // Permite ativar pelo botão OK / Enter do controle remoto mesmo se o foco sair do botão
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !waitingOverlay.classList.contains('hidden') && !btnActivate.classList.contains('hidden')) {
      event.preventDefault();
      handleActivateClick();
    }
  });

  // Oculta o ponteiro do controle após inatividade durante a reprodução
  function resetCursorAutoHide() {
    stage.classList.remove('hide-cursor');
    if (cursorTimer) clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => {
      if (isStreamActive && waitingOverlay.classList.contains('hidden')) {
        stage.classList.add('hide-cursor');
      }
    }, 3000);
  }

  window.addEventListener('mousemove', resetCursorAutoHide);
  window.addEventListener('load', focusActivateButton);
})();
