const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*'
  }
});

const PUBLIC_DIR = path.join(__dirname, 'public');

/**
 * Detecta o melhor endereço IPv4 da rede local (Wi-Fi / Ethernet),
 * priorizando interfaces físicas e sub-redes domésticas (192.168.x.x)
 * sobre adaptadores virtuais e VPNs (ex.: Radmin VPN, WSL, Hyper-V, Docker).
 */
function getLocalIPv4() {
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

      if (virtualPattern.test(name)) {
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

      candidates.push({ name, ip, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.length > 0 ? candidates[0].ip : '127.0.0.1';
}

function extractClientIPv4(rawAddress) {
  if (!rawAddress || typeof rawAddress !== 'string') return null;
  const cleaned = rawAddress.replace(/^::ffff:/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned) && !cleaned.startsWith('127.')) {
    return cleaned;
  }
  return null;
}

app.use(express.static(PUBLIC_DIR));

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

app.get('/api/info', async (_req, res) => {
  try {
    const ip = getLocalIPv4();
    const senderUrl = `http://localhost:${PORT}`;
    const tvUrl = `http://${ip}:${PORT}/tv`;
    const qrCodeDataUrl = await QRCode.toDataURL(tvUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    });

    res.json({
      ip,
      port: PORT,
      senderUrl,
      tvUrl,
      qrCodeDataUrl
    });
  } catch (error) {
    res.status(500).json({ error: 'Falha ao gerar informações de rede e QR Code.' });
  }
});

function sendPageOrFallback(res, filename, title) {
  const filePath = path.join(PUBLIC_DIR, filename);
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  return res.status(200).send(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>${title}</title></head><body><p>${title}</p></body></html>`);
}

app.get('/', (_req, res) => {
  sendPageOrFallback(res, 'sender.html', 'Mirra — Emissor (PC)');
});

app.get('/sender', (_req, res) => {
  sendPageOrFallback(res, 'sender.html', 'Mirra — Emissor (PC)');
});

app.get('/tv', (_req, res) => {
  sendPageOrFallback(res, 'tv.html', 'Mirra — Receptor (Smart TV)');
});

// Estado de sinalização WebRTC em memória
let senderSocketId = null;
let isSenderStreaming = false;
const tvClients = new Map(); // socketId -> { id, ip }

function notifySenderTvStatus() {
  if (!senderSocketId) return;
  io.to(senderSocketId).emit('tv-status', {
    count: tvClients.size,
    tvs: Array.from(tvClients.values())
  });
}

io.on('connection', (socket) => {
  const clientIp = extractClientIPv4(socket.handshake.address);

  socket.on('register-sender', () => {
    senderSocketId = socket.id;
    socket.emit('sender-registered', {
      localIp: getLocalIPv4()
    });
    notifySenderTvStatus();
  });

  socket.on('sender-start-stream', () => {
    senderSocketId = socket.id;
    isSenderStreaming = true;
    socket.emit('tv-list', {
      tvs: Array.from(tvClients.values())
    });
    for (const tvId of tvClients.keys()) {
      io.to(tvId).emit('stream-available');
    }
  });

  socket.on('sender-stop-stream', () => {
    if (socket.id === senderSocketId) {
      isSenderStreaming = false;
      for (const tvId of tvClients.keys()) {
        io.to(tvId).emit('stream-stopped');
      }
    }
  });

  socket.on('register-tv', () => {
    const tvInfo = { id: socket.id, ip: clientIp };
    tvClients.set(socket.id, tvInfo);

    socket.emit('tv-registered', {
      tvId: socket.id,
      tvIp: clientIp,
      serverIp: getLocalIPv4(),
      isSenderStreaming
    });

    notifySenderTvStatus();

    if (senderSocketId && isSenderStreaming) {
      io.to(senderSocketId).emit('tv-joined', tvInfo);
    }
  });

  socket.on('tv-request-stream', () => {
    const tvInfo = tvClients.get(socket.id) || { id: socket.id, ip: clientIp };
    tvClients.set(socket.id, tvInfo);
    if (senderSocketId && isSenderStreaming) {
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
      tvIp: tvInfo ? tvInfo.ip : clientIp,
      sdp
    });
  });

  socket.on('webrtc-ice-candidate', ({ targetId, candidate }) => {
    if (!targetId || !candidate) return;
    const peerIp =
      socket.id === senderSocketId
        ? getLocalIPv4()
        : (tvClients.get(socket.id)?.ip || clientIp);

    io.to(targetId).emit('webrtc-ice-candidate', {
      fromId: socket.id,
      peerIp,
      candidate
    });
  });

  socket.on('disconnect', () => {
    if (socket.id === senderSocketId) {
      senderSocketId = null;
      isSenderStreaming = false;
      for (const tvId of tvClients.keys()) {
        io.to(tvId).emit('stream-stopped');
      }
    }

    if (tvClients.has(socket.id)) {
      tvClients.delete(socket.id);
      if (senderSocketId) {
        io.to(senderSocketId).emit('tv-left', { tvId: socket.id });
      }
      notifySenderTvStatus();
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const localIp = getLocalIPv4();
  console.log('');
  console.log('====================================================');
  console.log('  Mirra — Espelhamento de Tela via WebRTC Local');
  console.log('====================================================');
  console.log(`  URL do PC (Emissor):      http://localhost:${PORT}`);
  console.log(`  URL da Smart TV (Wi-Fi):  http://${localIp}:${PORT}/tv`);
  console.log('====================================================');
  console.log('');
});
