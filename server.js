const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const HOST_NAME = os.hostname();

const app = express();
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*'
  }
});

const PUBLIC_DIR = path.join(__dirname, 'public');

/**
 * Lista todas as interfaces IPv4 externas válidas ordenadas por prioridade
 * (interfaces físicas Wi-Fi / Ethernet e faixas 192.168.x.x primeiro,
 * deixando adaptadores virtuais como Radmin VPN / WSL / Hyper-V por último).
 */
function listNetworkInterfaces() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  const virtualPattern =
    /radmin|vpn|vethernet|wsl|hyper-v|virtual|vbox|virtualbox|vmware|docker|tailscale|zerotier|hamachi|loopback|teredo|isatap|tun|tap/i;
  const preferredWifiPattern = /wi-?fi|wireless|wlan|rede sem fio/i;
  const preferredLanPattern = /ethernet|eth|en\d|lan|conexão local/i;

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue;

    for (const addr of addrs) {
      const isIPv4 = addr.family === 'IPv4' || addr.family === 4;
      if (!isIPv4 || addr.internal) continue;

      const ip = addr.address;
      if (!ip || ip.startsWith('127.') || ip.startsWith('169.254.')) continue;

      let score = 0;
      const isVirtual = virtualPattern.test(name);

      if (isVirtual) {
        score -= 100;
      } else {
        score += 30;
      }

      if (preferredWifiPattern.test(name)) {
        score += 50;
      } else if (preferredLanPattern.test(name)) {
        score += 40;
      }

      if (ip.startsWith('192.168.')) {
        score += 60;
      } else if (ip.startsWith('10.')) {
        score += 40;
      } else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) {
        score += 25;
      }

      candidates.push({ name, ip, isVirtual, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

function getLocalIPv4() {
  const list = listNetworkInterfaces();
  return list.length > 0 ? list[0].ip : '127.0.0.1';
}

function isRequestFromThisMachine(rawAddress) {
  if (!rawAddress) return false;
  const cleaned = rawAddress.replace(/^::ffff:/, '');
  if (cleaned === '127.0.0.1' || cleaned === '::1') return true;
  const localIps = listNetworkInterfaces().map((item) => item.ip);
  return localIps.includes(cleaned);
}

function extractClientIPv4(rawAddress) {
  if (!rawAddress || typeof rawAddress !== 'string') return null;
  const cleaned = rawAddress.replace(/^::ffff:/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned) && !cleaned.startsWith('127.')) {
    return cleaned;
  }
  return null;
}

function isTvOrMobileUserAgent(ua = '') {
  return /Tizen|SMART-TV|SmartTV|Web0S|webOS|NetCast|BRAVIA|VIDAA|Hisense|Roku|HbbTV|AFT|Android TV|GoogleTV|CrKey|iPhone|iPad|Android/i.test(
    ua
  );
}

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

app.get('/api/info', async (req, res) => {
  try {
    const interfaces = listNetworkInterfaces();
    const defaultIp = interfaces.length > 0 ? interfaces[0].ip : '127.0.0.1';
    const requestedIp =
      req.query.ip && interfaces.some((item) => item.ip === req.query.ip)
        ? req.query.ip
        : defaultIp;

    const senderUrl = `http://localhost:${PORT}/sender`;
    const tvShortUrl = `http://${requestedIp}:${PORT}`;
    const tvUrl = `http://${requestedIp}:${PORT}/tv`;

    const qrCodeDataUrl = await QRCode.toDataURL(tvUrl, {
      width: 232,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#090D10',
        light: '#E4E4E7'
      }
    });

    res.json({
      hostName: HOST_NAME,
      ip: requestedIp,
      port: PORT,
      senderUrl,
      tvShortUrl,
      tvUrl,
      interfaces: interfaces.map(({ name, ip, isVirtual }) => ({ name, ip, isVirtual })),
      qrCodeDataUrl
    });
  } catch (_error) {
    res.status(500).json({ error: 'Falha ao gerar informações de rede e QR Code.' });
  }
});

/**
 * Abre http://localhost:PORT/sender no navegador padrão do sistema operacional.
 * Permitido exclusivamente para chamadas originadas na própria máquina local (PC Host),
 * útil quando o usuário abre o painel por engano em um WebView interno de IDE.
 */
app.post('/api/open-external-browser', (req, res) => {
  if (!isRequestFromThisMachine(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Permitido apenas no próprio PC local.' });
  }

  const targetUrl = `http://localhost:${PORT}/sender`;

  try {
    if (process.platform === 'win32') {
      execFile('cmd.exe', ['/c', 'start', '', targetUrl]);
    } else if (process.platform === 'darwin') {
      execFile('open', [targetUrl]);
    } else {
      execFile('xdg-open', [targetUrl]);
    }
    return res.json({ ok: true, url: targetUrl });
  } catch (_err) {
    return res.status(500).json({ error: 'Não foi possível abrir o navegador automaticamente.' });
  }
});

function sendPageOrFallback(res, filename, title) {
  const filePath = path.join(PUBLIC_DIR, filename);
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  return res
    .status(200)
    .send(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>${title}</title></head><body><p>${title}</p></body></html>`);
}

/**
 * Rota raiz inteligente:
 * - Se acessada de outro dispositivo na Wi-Fi (Smart TV, celular, tablet) -> abre automaticamente o Modo TV.
 * - Se acessada do próprio PC usando o IP da rede (ex: 192.168.x.x) -> redireciona para localhost para liberar getDisplayMedia.
 * - Se acessada do próprio PC em localhost -> abre o Painel Emissor Completo.
 */
app.get('/', (req, res) => {
  const mode = String(req.query.mode || '').toLowerCase();
  if (mode === 'tv') {
    return sendPageOrFallback(res, 'tv.html', 'Mirra — Receptor (Smart TV)');
  }
  if (mode === 'sender') {
    return sendPageOrFallback(res, 'sender.html', 'Mirra — Emissor (PC)');
  }

  const fromHostPc = isRequestFromThisMachine(req.socket.remoteAddress);
  const ua = req.headers['user-agent'] || '';

  if (!fromHostPc || isTvOrMobileUserAgent(ua)) {
    return res.redirect('/tv');
  }

  const hostHeader = (req.headers.host || '').split(':')[0];
  if (hostHeader && hostHeader !== 'localhost' && hostHeader !== '127.0.0.1') {
    return res.redirect(`http://localhost:${PORT}/sender`);
  }

  return sendPageOrFallback(res, 'sender.html', 'Mirra — Emissor (PC)');
});

app.get('/sender', (req, res) => {
  const fromHostPc = isRequestFromThisMachine(req.socket.remoteAddress);
  const hostHeader = (req.headers.host || '').split(':')[0];
  if (
    fromHostPc &&
    !req.query.stay &&
    hostHeader &&
    hostHeader !== 'localhost' &&
    hostHeader !== '127.0.0.1'
  ) {
    return res.redirect(`http://localhost:${PORT}/sender`);
  }
  sendPageOrFallback(res, 'sender.html', 'Mirra — Emissor (PC)');
});

app.get('/tv', (_req, res) => {
  sendPageOrFallback(res, 'tv.html', 'Mirra — Receptor (Smart TV)');
});

app.get('/kit', (_req, res) => {
  sendPageOrFallback(res, 'kit.html', 'Mirra — UI Kit & Identidade Visual');
});

app.use(express.static(PUBLIC_DIR));

// Estado de dispositivos e sinalização WebRTC em memória
let senderSocketId = null;
let senderDeviceInfo = null;
let isSenderStreaming = false;
let streamMeta = null; // { qualityLabel, hasAudio }
const tvClients = new Map(); // socketId -> { id, ip, isLocal, device, audioReady, connectedAt }

function getPublicSenderSummary() {
  if (!senderSocketId) {
    return {
      connected: false,
      hostName: HOST_NAME,
      ip: getLocalIPv4(),
      isStreaming: false,
      streamMeta: null,
      device: null
    };
  }

  return {
    connected: true,
    hostName: HOST_NAME,
    ip: getLocalIPv4(),
    isStreaming: isSenderStreaming,
    streamMeta,
    device: senderDeviceInfo
  };
}

function broadcastDevicesState() {
  const tvsArray = Array.from(tvClients.values());
  const senderSummary = getPublicSenderSummary();

  if (senderSocketId) {
    io.to(senderSocketId).emit('tv-status', {
      count: tvsArray.length,
      tvs: tvsArray,
      sender: senderSummary
    });
  }

  for (const tvId of tvClients.keys()) {
    io.to(tvId).emit('sender-info', senderSummary);
  }
}

io.on('connection', (socket) => {
  const rawAddr = socket.handshake.address;
  const clientIp = extractClientIPv4(rawAddr);
  const isLocalClient = isRequestFromThisMachine(rawAddr);

  socket.on('register-sender', (payload = {}) => {
    senderSocketId = socket.id;
    senderDeviceInfo = payload.device || null;

    socket.emit('sender-registered', {
      hostName: HOST_NAME,
      localIp: getLocalIPv4()
    });

    broadcastDevicesState();
  });

  socket.on('sender-start-stream', (meta = {}) => {
    senderSocketId = socket.id;
    isSenderStreaming = true;
    streamMeta = {
      qualityLabel: meta.qualityLabel || '1080p',
      hasAudio: Boolean(meta.hasAudio)
    };

    socket.emit('tv-list', {
      tvs: Array.from(tvClients.values())
    });

    for (const tvId of tvClients.keys()) {
      io.to(tvId).emit('stream-available', streamMeta);
    }

    broadcastDevicesState();
  });

  socket.on('sender-update-stream-meta', (meta = {}) => {
    if (socket.id !== senderSocketId) return;
    streamMeta = {
      qualityLabel: meta.qualityLabel || (streamMeta && streamMeta.qualityLabel) || '1080p',
      hasAudio: typeof meta.hasAudio === 'boolean' ? meta.hasAudio : Boolean(streamMeta && streamMeta.hasAudio)
    };
    broadcastDevicesState();
  });

  socket.on('sender-stop-stream', () => {
    if (socket.id === senderSocketId) {
      isSenderStreaming = false;
      streamMeta = null;
      for (const tvId of tvClients.keys()) {
        io.to(tvId).emit('stream-stopped');
      }
      broadcastDevicesState();
    }
  });

  socket.on('sender-disconnect-tv', ({ tvId } = {}) => {
    if (socket.id !== senderSocketId || !tvId) return;
    const targetSocket = io.sockets.sockets.get(tvId);
    if (targetSocket) {
      targetSocket.emit('force-disconnected');
      targetSocket.disconnect(true);
    }
  });

  socket.on('sender-refresh-tv', ({ tvId } = {}) => {
    if (socket.id !== senderSocketId || !tvId) return;
    if (isSenderStreaming && tvClients.has(tvId)) {
      socket.emit('tv-joined', tvClients.get(tvId));
    }
  });

  socket.on('sender-toggle-tv-mute', (payload = {}) => {
    if (socket.id !== senderSocketId) return;
    for (const [tvId, info] of tvClients.entries()) {
      const nextMuted =
        typeof payload.muted === 'boolean' ? payload.muted : !Boolean(info.tvMuted);
      info.tvMuted = nextMuted;
      tvClients.set(tvId, info);
      io.to(tvId).emit('remote-set-mute', { muted: nextMuted });
    }
    broadcastDevicesState();
  });

  socket.on('register-tv', (payload = {}) => {
    const tvInfo = {
      id: socket.id,
      ip: clientIp || (isLocalClient ? 'Local (127.0.0.1)' : 'LAN'),
      rawIp: clientIp,
      isLocal: isLocalClient,
      device: payload.device || null,
      audioReady: Boolean(payload.audioReady),
      tvMuted: typeof payload.tvMuted === 'boolean' ? payload.tvMuted : !Boolean(payload.audioReady),
      connectedAt: Date.now()
    };
    tvClients.set(socket.id, tvInfo);

    socket.emit('tv-registered', {
      tvId: socket.id,
      tvIp: clientIp,
      serverIp: getLocalIPv4(),
      hostName: HOST_NAME,
      isSenderStreaming,
      sender: getPublicSenderSummary()
    });

    broadcastDevicesState();

    if (senderSocketId && isSenderStreaming) {
      io.to(senderSocketId).emit('tv-joined', tvInfo);
    }
  });

  socket.on('tv-update-state', (payload = {}) => {
    const existing = tvClients.get(socket.id);
    if (!existing) return;
    if (typeof payload.audioReady === 'boolean') {
      existing.audioReady = payload.audioReady;
    }
    if (typeof payload.tvMuted === 'boolean') {
      existing.tvMuted = payload.tvMuted;
    }
    if (payload.device) {
      existing.device = payload.device;
    }
    tvClients.set(socket.id, existing);
    broadcastDevicesState();
  });

  socket.on('tv-request-stream', () => {
    const tvInfo = tvClients.get(socket.id);
    if (senderSocketId && isSenderStreaming && tvInfo) {
      io.to(senderSocketId).emit('tv-joined', tvInfo);
    }
  });

  socket.on('webrtc-offer', ({ targetId, sdp }) => {
    if (!targetId || !sdp) return;
    io.to(targetId).emit('webrtc-offer', {
      senderId: socket.id,
      senderIp: getLocalIPv4(),
      sdp
    });
  });

  socket.on('webrtc-answer', ({ targetId, sdp }) => {
    if (!targetId || !sdp) return;
    const tvInfo = tvClients.get(socket.id);
    io.to(targetId).emit('webrtc-answer', {
      tvId: socket.id,
      tvIp: tvInfo ? tvInfo.rawIp : clientIp,
      sdp
    });
  });

  socket.on('webrtc-ice-candidate', ({ targetId, candidate }) => {
    if (!targetId || !candidate) return;
    const peerIp =
      socket.id === senderSocketId
        ? getLocalIPv4()
        : (tvClients.get(socket.id)?.rawIp || clientIp);

    io.to(targetId).emit('webrtc-ice-candidate', {
      fromId: socket.id,
      peerIp,
      candidate
    });
  });

  socket.on('disconnect', () => {
    if (socket.id === senderSocketId) {
      senderSocketId = null;
      senderDeviceInfo = null;
      isSenderStreaming = false;
      streamMeta = null;
      for (const tvId of tvClients.keys()) {
        io.to(tvId).emit('stream-stopped');
      }
      broadcastDevicesState();
    }

    if (tvClients.has(socket.id)) {
      tvClients.delete(socket.id);
      if (senderSocketId) {
        io.to(senderSocketId).emit('tv-left', { tvId: socket.id });
      }
      broadcastDevicesState();
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const localIp = getLocalIPv4();
  console.log('');
  console.log('====================================================');
  console.log('  Mirra — Espelhamento de Tela via WebRTC Local');
  console.log('====================================================');
  console.log(`  Dispositivo Host:         ${HOST_NAME}`);
  console.log(`  URL do PC (Emissor):      http://localhost:${PORT}`);
  console.log(`  URL da Smart TV (Wi-Fi):  http://${localIp}:${PORT}/tv`);
  console.log(`  Acesso Rápido (Auto):     http://${localIp}:${PORT}`);
  console.log('====================================================');
  console.log('');
});
