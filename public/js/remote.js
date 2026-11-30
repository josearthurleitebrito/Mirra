(() => {
  const myDevice = window.MirraDevice
    ? window.MirraDevice.detect()
    : {
        kind: 'mobile',
        deviceName: 'Controle Remoto',
        osName: 'Mobile',
        browser: 'Navegador',
        resolution: `${window.innerWidth}x${window.innerHeight}`
      };

  const socket = io({
    reconnection: true,
    reconnectionDelay: 1000
  });

  const remoteHostLabel = document.getElementById('remoteHostLabel');
  const remSenderName = document.getElementById('remSenderName');
  const remStreamBadge = document.getElementById('remStreamBadge');
  const remTvName = document.getElementById('remTvName');
  const remTvDot = document.getElementById('remTvDot');
  const remTelemetryBar = document.getElementById('remTelemetryBar');
  const remTelFps = document.getElementById('remTelFps');
  const remTelBitrate = document.getElementById('remTelBitrate');
  const remTelRtt = document.getElementById('remTelRtt');
  const remTelCodec = document.getElementById('remTelCodec');

  const remVolValue = document.getElementById('remVolValue');
  const remVolSlider = document.getElementById('remVolSlider');
  const btnRemVolDown = document.getElementById('btnRemVolDown');
  const btnRemVolUp = document.getElementById('btnRemVolUp');
  const btnRemMute = document.getElementById('btnRemMute');
  const remMuteText = document.getElementById('remMuteText');
  const btnRemPause = document.getElementById('btnRemPause');
  const remPauseText = document.getElementById('remPauseText');
  const btnRemFit = document.getElementById('btnRemFit');
  const remFitText = document.getElementById('remFitText');
  const btnRemBlackout = document.getElementById('btnRemBlackout');
  const remBlackoutText = document.getElementById('remBlackoutText');
  const btnRemReconnect = document.getElementById('btnRemReconnect');

  const presetChips = document.querySelectorAll('.rem-preset-chip[data-preset]');
  const pcKeyBtns = document.querySelectorAll('[data-pc-key]');
  const btnRemStopStream = document.getElementById('btnRemStopStream');

  const remPinOverlay = document.getElementById('remPinOverlay');
  const remPinStatus = document.getElementById('remPinStatus');
  const remPinDigits = document.getElementById('remPinDigits');
  const remPinPad = document.getElementById('remPinPad');

  const FIT_TEXT = {
    contain: '16:9 Padrão',
    cover: '21:9 Sem Barras',
    fill: 'Esticar Tela'
  };

  let state = {
    tvMuted: false,
    volume: 100,
    fitMode: 'contain',
    paused: false,
    blackout: false,
    isStreaming: false,
    activePresetKey: '1080p30_cinema'
  };

  let stopConfirmPending = false;
  let stopConfirmTimer = null;
  let enteredPin = sessionStorage.getItem('mirra_pin') || '';

  // Mantém a tela do controle acesa enquanto aberta
  if ('wakeLock' in navigator && navigator.wakeLock) {
    navigator.wakeLock.request('screen').catch(() => {});
  }

  function renderState(sender, tvs = []) {
    if (!sender) return;

    remoteHostLabel.textContent = sender.hostName
      ? `Conectado a ${sender.hostName}`
      : 'Conectado na LAN';

    remSenderName.textContent =
      sender.connected && sender.device
        ? `${sender.device.deviceName} · ${sender.device.browser}`
        : sender.hostName || 'Aguardando painel do PC';

    state.isStreaming = Boolean(sender.isStreaming);
    remStreamBadge.textContent = state.isStreaming ? 'Ao vivo' : 'Standby';
    remStreamBadge.classList.toggle('m-badge-live', state.isStreaming);
    btnRemStopStream.classList.toggle('hidden', !state.isStreaming);

    if (sender.activePresetKey) {
      state.activePresetKey = sender.activePresetKey;
      presetChips.forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.preset === state.activePresetKey);
      });
    }

    if (state.isStreaming && sender.streamMeta) {
      remTelemetryBar.classList.remove('hidden');
      remTelFps.textContent = sender.streamMeta.fps || '--';
      remTelBitrate.textContent = sender.streamMeta.bitrate || '--';
      remTelRtt.textContent = sender.streamMeta.rtt || '--';
      remTelCodec.textContent = sender.streamMeta.codec || '--';
    } else {
      remTelemetryBar.classList.add('hidden');
    }

    if (Array.isArray(tvs) && tvs.length > 0) {
      const primary = tvs[0];
      const dev = primary.device;
      remTvName.textContent = dev
        ? `${dev.deviceName}${tvs.length > 1 ? ` (+${tvs.length - 1})` : ''}`
        : 'Smart TV Conectada';
      remTvDot.classList.add('online');

      state.tvMuted = Boolean(primary.tvMuted);
      state.volume = typeof primary.volume === 'number' ? primary.volume : 100;
      state.fitMode = primary.fitMode || 'contain';
      state.paused = Boolean(primary.paused);
      state.blackout = Boolean(primary.blackout);
    } else if (sender.tvPlayback) {
      remTvName.textContent = 'Nenhuma TV conectada';
      remTvDot.classList.remove('online');
    }

    remVolValue.textContent = `${state.volume}%`;
    remVolSlider.value = String(state.volume);

    btnRemMute.classList.toggle('warn-state', state.tvMuted);
    remMuteText.textContent = state.tvMuted ? 'Ativar Som' : 'Mutar TV';

    btnRemPause.classList.toggle('warn-state', state.paused);
    remPauseText.textContent = state.paused ? 'Retomar TV' : 'Pausar TV';

    btnRemFit.classList.toggle('active-state', state.fitMode !== 'contain');
    remFitText.textContent = FIT_TEXT[state.fitMode] || '16:9 Padrão';

    btnRemBlackout.classList.toggle('active-state', state.blackout);
    remBlackoutText.textContent = state.blackout ? 'Ligar Imagem' : 'Modo Áudio';
  }

  function sendRemoteCommand(command, extra = {}) {
    socket.emit('remote-command', { command, ...extra });
  }

  btnRemVolDown.addEventListener('click', () => {
    state.volume = Math.max(0, state.volume - 10);
    remVolValue.textContent = `${state.volume}%`;
    remVolSlider.value = String(state.volume);
    sendRemoteCommand('set-volume', { volume: state.volume });
  });

  btnRemVolUp.addEventListener('click', () => {
    state.volume = Math.min(100, state.volume + 10);
    remVolValue.textContent = `${state.volume}%`;
    remVolSlider.value = String(state.volume);
    sendRemoteCommand('set-volume', { volume: state.volume, unmuteOnVolumeUp: true });
  });

  remVolSlider.addEventListener('input', () => {
    state.volume = Number(remVolSlider.value);
    remVolValue.textContent = `${state.volume}%`;
    sendRemoteCommand('set-volume', { volume: state.volume });
  });

  btnRemMute.addEventListener('click', () => {
    state.tvMuted = !state.tvMuted;
    sendRemoteCommand('set-mute', { muted: state.tvMuted });
  });

  btnRemPause.addEventListener('click', () => {
    state.paused = !state.paused;
    sendRemoteCommand('set-pause', { paused: state.paused });
  });

  btnRemFit.addEventListener('click', () => {
    sendRemoteCommand('set-fit');
  });

  btnRemBlackout.addEventListener('click', () => {
    state.blackout = !state.blackout;
    sendRemoteCommand('set-blackout', { blackout: state.blackout });
  });

  btnRemReconnect.addEventListener('click', () => {
    sendRemoteCommand('reconnect');
  });

  pcKeyBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.pcKey;
      if (!key) return;
      if (navigator.vibrate) {
        try {
          navigator.vibrate(15);
        } catch (_err) {}
      }
      sendRemoteCommand('pc-media-key', { key });
    });
  });

  presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const presetKey = chip.dataset.preset;
      presetChips.forEach((c) => c.classList.toggle('active', c === chip));
      sendRemoteCommand('set-preset', { presetKey });
    });
  });

  // Confirmação em 2 toques p/ evitar encerrar o filme por esbarrão no sofá
  btnRemStopStream.addEventListener('click', () => {
    if (!stopConfirmPending) {
      stopConfirmPending = true;
      btnRemStopStream.textContent = 'Toque novamente para encerrar';
      if (stopConfirmTimer) clearTimeout(stopConfirmTimer);
      stopConfirmTimer = setTimeout(() => {
        stopConfirmPending = false;
        btnRemStopStream.textContent = 'Encerrar Transmissão no PC';
      }, 3000);
      return;
    }

    stopConfirmPending = false;
    btnRemStopStream.textContent = 'Encerrar Transmissão no PC';
    sendRemoteCommand('stop-stream');
  });

  // PIN Pad
  function renderPinMask() {
    remPinDigits.textContent = enteredPin.padEnd(4, '_').split('').join(' ');
  }

  remPinPad.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;

    if (btn.dataset.digit !== undefined) {
      if (enteredPin.length < 4) {
        enteredPin += btn.dataset.digit;
        renderPinMask();
      }
      if (enteredPin.length === 4) {
        socket.emit('verify-pin', { pin: enteredPin, role: 'remote' });
      }
    } else if (btn.dataset.action === 'clear') {
      enteredPin = '';
      renderPinMask();
    } else if (btn.dataset.action === 'submit' && enteredPin.length === 4) {
      socket.emit('verify-pin', { pin: enteredPin, role: 'remote' });
    }
  });

  socket.on('connect', () => {
    socket.emit('register-remote', {
      device: myDevice,
      pin: enteredPin
    });
  });

  socket.on('remote-registered', ({ sender }) => {
    remPinOverlay.classList.add('hidden');
    renderState(sender, []);
  });

  socket.on('remote-state', ({ sender, tvs }) => {
    renderState(sender, tvs);
  });

  socket.on('pin-required', () => {
    enteredPin = '';
    renderPinMask();
    remPinStatus.textContent = 'Código de 4 dígitos exibido na aba Sistema do PC';
    remPinOverlay.classList.remove('hidden');
  });

  socket.on('pin-invalid', () => {
    enteredPin = '';
    renderPinMask();
    remPinStatus.textContent = 'PIN incorreto — tente novamente';
  });

  socket.on('pin-verified', () => {
    if (enteredPin) {
      sessionStorage.setItem('mirra_pin', enteredPin);
    }
    remPinOverlay.classList.add('hidden');
  });
})();
