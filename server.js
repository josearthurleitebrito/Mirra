const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const {
  discoverSamsungTvs,
  launchUrlOnSamsungTv,
  sendUrlTextToSamsungTv,
  sendRemoteKeyToSamsungTv,
  setTvNickname,
  getSavedTvInfoByIp,
  cancelImeWatchForIp
} = require('./samsung-tv');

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

function isSmartTvUserAgent(ua = '') {
  return /Tizen|SMART-TV|SmartTV|Web0S|webOS|NetCast|BRAVIA|VIDAA|Hisense|Roku|HbbTV|AFT|Android TV|GoogleTV|CrKey|PhilipsTV|Viera|WhaleTV/i.test(
    ua
  );
}

function isMobilePhoneUserAgent(ua = '') {
  if (isSmartTvUserAgent(ua)) return false;
  return /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua);
}

function generateFourDigitPin() {
  return String(crypto.randomInt(1000, 10000));
}

/**
 * Worker PowerShell persistente e leve no Windows para disparar teclas de mídia/player
 * com latência < 15ms sem exigir compilação C++ nativa. Aceita apenas códigos fixos mapeados.
 */
const ALLOWED_MEDIA_VK = {
  play_pause: 0xb3, // VK_MEDIA_PLAY_PAUSE (funciona globalmente no Chrome, VLC, Spotify, etc.)
  space: 0x20, // VK_SPACE (fallback p/ players web focados)
  seek_back: 0x25, // VK_LEFT (-5s / -10s no player ativo)
  seek_forward: 0x27, // VK_RIGHT (+5s / +10s no player ativo)
  fullscreen: 0x46 // Tecla 'F' (tela cheia na maioria dos players de vídeo)
};

let winKeyWorker = null;

function ensureWinKeyWorker() {
  if (process.platform !== 'win32') return null;
  if (winKeyWorker && !winKeyWorker.killed) return winKeyWorker;

  const psScript = [
    'Add-Type -TypeDefinition @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public class MirraKey {',
    '  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);',
    '}',
    '"@',
    'while (($line = [Console]::In.ReadLine()) -ne $null) {',
    '  $vk = 0',
    '  if ([byte]::TryParse($line.Trim(), [ref]$vk)) {',
    '    [MirraKey]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)',
    '    [MirraKey]::keybd_event($vk, 0, 2, [UIntPtr]::Zero)',
    '  }',
    '}'
  ].join('\n');

  try {
    winKeyWorker = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
      {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true
      }
    );
    winKeyWorker.on('exit', () => {
      winKeyWorker = null;
    });
    winKeyWorker.on('error', () => {
      winKeyWorker = null;
    });
  } catch (_err) {
    winKeyWorker = null;
  }

  return winKeyWorker;
}

function triggerHostPlayerKey(keyAction) {
  const vk = ALLOWED_MEDIA_VK[keyAction];
  if (!vk || process.platform !== 'win32') return false;

  const worker = ensureWinKeyWorker();
  if (!worker || !worker.stdin || !worker.stdin.writable) return false;

  try {
    worker.stdin.write(`${vk}\n`);
    return true;
  } catch (_err) {
    return false;
  }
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

    const tvUrl = `http://${requestedIp}:${PORT}/tv`;
    const remoteUrl = `http://${requestedIp}:${PORT}/remote`;

    const qrOpts = {
      width: 232,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#09090B',
        light: '#E4E4E7'
      }
    };

    const [qrCodeDataUrl, remoteQrCodeDataUrl] = await Promise.all([
      QRCode.toDataURL(tvUrl, qrOpts),
      QRCode.toDataURL(remoteUrl, qrOpts)
    ]);

    res.json({
      hostName: HOST_NAME,
      ip: requestedIp,
      tvUrl,
      remoteUrl,
      interfaces: interfaces.map(({ name, ip, isVirtual }) => ({ name, ip, isVirtual })),
      qrCodeDataUrl,
      remoteQrCodeDataUrl
    });
  } catch (_error) {
    res.status(500).json({ error: 'Falha ao gerar informações de rede e QR Code.' });
  }
});

/**
 * Abre http://localhost:PORT/sender no navegador padrão do sistema operacional.
 * Permitido exclusivamente para chamadas originadas na própria máquina local (PC Host).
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

/**
 * Inicia ou foca o aplicativo Desktop do Mirra (Electron) para usar o seletor próprio
 * de telas/janelas/áudio sem o popup nativo do navegador.
 */
app.post('/api/open-desktop-app', (req, res) => {
  if (!isRequestFromThisMachine(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Permitido apenas no próprio PC local.' });
  }

  try {
    const vbsLauncher = path.join(__dirname, 'Iniciar-Mirra-Silencioso.vbs');
    if (process.platform === 'win32' && fs.existsSync(vbsLauncher)) {
      execFile('explorer.exe', [vbsLauncher]);
      return res.json({ ok: true });
    }

    const electronBinary = require('electron');
    const mainScript = path.join(__dirname, 'electron', 'main.js');
    const cleanEnv = { ...process.env };
    delete cleanEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronBinary, [mainScript], {
      cwd: __dirname,
      env: cleanEnv,
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    return res.json({ ok: true });
  } catch (_err) {
    return res.status(500).json({ error: 'Não foi possível iniciar o App Desktop do Mirra.' });
  }
});

/**
 * Descobre automaticamente Smart TVs Samsung (Tizen) na rede local (SSDP + API 8001).
 * Permitido exclusivamente a partir do próprio PC Host.
 */
app.get('/api/discover-tvs', async (req, res) => {
  if (!isRequestFromThisMachine(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Permitido apenas no próprio PC local.' });
  }

  try {
    const interfaces = listNetworkInterfaces();
    const defaultIp = interfaces.length > 0 ? interfaces[0].ip : '127.0.0.1';
    const activeLocalIp =
      req.query.ip && interfaces.some((item) => item.ip === req.query.ip)
        ? String(req.query.ip)
        : defaultIp;

    const tvs = await discoverSamsungTvs(activeLocalIp);
    return res.json({ tvs, localIp: activeLocalIp });
  } catch (err) {
    return res.status(500).json({ error: String(err.message || 'Falha ao buscar TVs na rede.') });
  }
});

/**
 * Envia comando via rede local para acordar (Wake-on-LAN) e abrir automaticamente o navegador
 * da Smart TV Samsung já no endereço /tv do Mirra, sem digitar nada no controle remoto.
 */
app.post('/api/launch-tv', async (req, res) => {
  if (!isRequestFromThisMachine(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Permitido apenas no próprio PC local.' });
  }

  const tvIp = req.body && req.body.tvIp ? String(req.body.tvIp).trim() : '';
  if (!tvIp) {
    return res.status(400).json({ error: 'Informe o IP da Smart TV.' });
  }

  const interfaces = listNetworkInterfaces();
  const defaultIp = interfaces.length > 0 ? interfaces[0].ip : '127.0.0.1';
  const activeLocalIp =
    req.body &&
    req.body.localIp &&
    interfaces.some((item) => item.ip === req.body.localIp)
      ? String(req.body.localIp)
      : defaultIp;

  const targetUrl = `http://${activeLocalIp}:${PORT}/tv`;

  try {
    const result = await launchUrlOnSamsungTv({ tvIp, targetUrl });
    return res.json({ ...result, targetUrl });
  } catch (err) {
    return res.status(502).json({
      error: String(err.message || 'Não foi possível abrir o endereço na Smart TV.')
    });
  }
});

/**
 * Define ou remove um apelido amigável para uma Smart TV (ex: "TV do Quarto", "TV da Sala").
 */
app.post('/api/tv-nickname', (req, res) => {
  if (!isRequestFromThisMachine(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Permitido apenas no próprio PC local.' });
  }

  const tvIp = req.body && req.body.tvIp ? String(req.body.tvIp).trim() : '';
  const wifiMac = req.body && req.body.wifiMac ? String(req.body.wifiMac).trim() : '';
  const nickname = req.body && typeof req.body.nickname === 'string' ? req.body.nickname : '';

  try {
    const result = setTvNickname({ tvIp, wifiMac, nickname });
    broadcastDevicesState();
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: String(err.message || 'Falha ao salvar apelido.') });
  }
});

/**
 * Envia automaticamente a URL do Mirra + Enter para o teclado virtual aberto na Samsung TV.
 */
app.post('/api/send-tv-url', async (req, res) => {
  if (!isRequestFromThisMachine(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Permitido apenas no próprio PC local.' });
  }

  const tvIp = req.body && req.body.tvIp ? String(req.body.tvIp).trim() : '';
  if (!tvIp) {
    return res.status(400).json({ error: 'Informe o IP da Smart TV.' });
  }

  const interfaces = listNetworkInterfaces();
  const defaultIp = interfaces.length > 0 ? interfaces[0].ip : '127.0.0.1';
  const activeLocalIp =
    req.body &&
    req.body.localIp &&
    interfaces.some((item) => item.ip === req.body.localIp)
      ? String(req.body.localIp)
      : defaultIp;

  const targetUrl = `http://${activeLocalIp}:${PORT}/tv`;

  try {
    const result = await sendUrlTextToSamsungTv({ tvIp, targetUrl });
    return res.json({ ...result, targetUrl });
  } catch (err) {
    return res.status(502).json({
      error: String(err.message || 'Não foi possível preencher o link na Smart TV.')
    });
  }
});

/**
 * Encerra o servidor local de forma limpa (permitido exclusivamente a partir do próprio PC Host),
 * útil quando iniciado em segundo plano via Iniciar-Mirra-Silencioso.vbs.
 */
app.post('/api/shutdown', (req, res) => {
  if (!isRequestFromThisMachine(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Permitido apenas no próprio PC local.' });
  }

  for (const tvId of tvClients.keys()) {
    io.to(tvId).emit('stream-stopped');
  }

  if (winKeyWorker && !winKeyWorker.killed) {
    try {
      winKeyWorker.kill();
    } catch (_err) {}
  }

  res.json({ ok: true });

  setTimeout(() => {
    io.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 400);
  }, 150);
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
 * - Celular na rede -> abre /remote (Controle Remoto de sofá, com atalho p/ /tv se quiser assistir no celular)
 * - Smart TV ou outro receptor na LAN -> redireciona p/ /tv
 * - Próprio PC local -> abre /sender (garantindo localhost p/ getDisplayMedia)
 */
app.get('/', (req, res) => {
  const mode = String(req.query.mode || '').toLowerCase();
  if (mode === 'tv') return res.redirect('/tv');
  if (mode === 'remote') return res.redirect('/remote');
  if (mode === 'sender') return sendPageOrFallback(res, 'sender.html', 'Mirra — Emissor (PC)');

  const fromHostPc = isRequestFromThisMachine(req.socket.remoteAddress);
  const ua = req.headers['user-agent'] || '';

  if (!fromHostPc) {
    if (isMobilePhoneUserAgent(ua)) {
      return res.redirect('/remote');
    }
    return res.redirect('/tv');
  }

  if (isSmartTvUserAgent(ua)) {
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

app.get('/remote', (_req, res) => {
  sendPageOrFallback(res, 'remote.html', 'Mirra — Controle Remoto');
});

app.get('/kit', (_req, res) => {
  sendPageOrFallback(res, 'kit.html', 'Mirra — UI Kit & Identidade Visual');
});

app.use(express.static(PUBLIC_DIR));

// Estado em memória de dispositivos, controle remoto, segurança por PIN e sinalização WebRTC
let senderSocketId = null;
let senderDeviceInfo = null;
let isSenderStreaming = false;
let activePresetKey = '1080p30_cinema';
let streamMeta = null; // { qualityLabel, fps, bitrate, rtt, codec, hasAudio }

let securityPinEnabled = false;
let securityPinCode = generateFourDigitPin();

const tvClients = new Map(); // socketId -> { id, ip, rawIp, isLocal, device, authorized, audioReady, tvMuted, volume, fitMode, paused, blackout, connectedAt }
const remoteClients = new Map(); // socketId -> { id, ip, device, authorized }

function getAuthorizedTvs() {
  return Array.from(tvClients.values()).filter((tv) => !securityPinEnabled || tv.authorized);
}

function getPrimaryTvPlaybackState() {
  const list = getAuthorizedTvs();
  if (list.length === 0) {
    return {
      connectedCount: 0,
      tvMuted: true,
      volume: 100,
      fitMode: 'contain',
      paused: false,
      blackout: false
    };
  }
  const p = list[0];
  return {
    connectedCount: list.length,
    tvMuted: Boolean(p.tvMuted),
    volume: typeof p.volume === 'number' ? p.volume : 100,
    fitMode: p.fitMode || 'contain',
    paused: Boolean(p.paused),
    blackout: Boolean(p.blackout)
  };
}

function getPublicSenderSummary() {
  return {
    connected: Boolean(senderSocketId),
    hostName: HOST_NAME,
    ip: getLocalIPv4(),
    isStreaming: isSenderStreaming,
    activePresetKey,
    streamMeta: isSenderStreaming ? streamMeta : null,
    device: senderSocketId ? senderDeviceInfo : null,
    tvPlayback: getPrimaryTvPlaybackState()
  };
}

function broadcastDevicesState() {
  const enrichWithNickname = (tv) => {
    const saved = getSavedTvInfoByIp(tv.rawIp || tv.ip);
    return {
      ...tv,
      nickname: saved && saved.nickname ? saved.nickname : ''
    };
  };

  const allTvs = Array.from(tvClients.values()).map(enrichWithNickname);
  const authorizedTvs = getAuthorizedTvs().map(enrichWithNickname);
  const senderSummary = getPublicSenderSummary();

  if (senderSocketId) {
    io.to(senderSocketId).emit('tv-status', {
      tvs: allTvs,
      pinEnabled: securityPinEnabled,
      pinCode: securityPinCode
    });
  }

  for (const [tvId, tv] of tvClients.entries()) {
    if (!securityPinEnabled || tv.authorized) {
      io.to(tvId).emit('sender-info', senderSummary);
    }
  }

  for (const [remId, rem] of remoteClients.entries()) {
    if (!securityPinEnabled || rem.authorized) {
      io.to(remId).emit('remote-state', {
        sender: senderSummary,
        tvs: authorizedTvs.map((t) => ({
          id: t.id,
          ip: t.ip,
          device: t.device,
          tvMuted: t.tvMuted,
          volume: t.volume,
          fitMode: t.fitMode,
          paused: t.paused,
          blackout: t.blackout
        }))
      });
    }
  }
}

function applyCommandToTvs(command, payload = {}) {
  for (const [tvId, info] of tvClients.entries()) {
    if (securityPinEnabled && !info.authorized) continue;

    if (command === 'set-mute') {
      const nextMuted =
        typeof payload.muted === 'boolean' ? payload.muted : !Boolean(info.tvMuted);
      info.tvMuted = nextMuted;
      io.to(tvId).emit('remote-set-mute', { muted: nextMuted });
    } else if (command === 'set-volume') {
      let nextVol = Number(payload.volume);
      if (Number.isNaN(nextVol)) {
        const delta = Number(payload.delta) || 0;
        nextVol = (typeof info.volume === 'number' ? info.volume : 100) + delta;
      }
      nextVol = Math.max(0, Math.min(100, Math.round(nextVol)));
      info.volume = nextVol;
      if (nextVol > 0 && info.tvMuted && payload.unmuteOnVolumeUp) {
        info.tvMuted = false;
      }
      io.to(tvId).emit('remote-control-tv', {
        action: 'volume',
        volume: nextVol,
        unmute: Boolean(payload.unmuteOnVolumeUp && nextVol > 0)
      });
    } else if (command === 'set-fit') {
      const modes = ['contain', 'cover', 'fill'];
      const nextFit = modes.includes(payload.fitMode)
        ? payload.fitMode
        : modes[(modes.indexOf(info.fitMode || 'contain') + 1) % modes.length];
      info.fitMode = nextFit;
      io.to(tvId).emit('remote-control-tv', { action: 'fit', fitMode: nextFit });
    } else if (command === 'set-pause') {
      const nextPaused =
        typeof payload.paused === 'boolean' ? payload.paused : !Boolean(info.paused);
      info.paused = nextPaused;
      io.to(tvId).emit('remote-control-tv', { action: 'pause', paused: nextPaused });
    } else if (command === 'set-blackout') {
      const nextBlackout =
        typeof payload.blackout === 'boolean' ? payload.blackout : !Boolean(info.blackout);
      info.blackout = nextBlackout;
      io.to(tvId).emit('remote-control-tv', { action: 'blackout', blackout: nextBlackout });
    } else if (command === 'reconnect') {
      if (senderSocketId && isSenderStreaming) {
        io.to(senderSocketId).emit('tv-joined', info);
      }
    }

    tvClients.set(tvId, info);
  }
  broadcastDevicesState();
}

io.on('connection', (socket) => {
  const rawAddr = socket.handshake.address;
  const clientIp = extractClientIPv4(rawAddr);
  const isLocalClient = isRequestFromThisMachine(rawAddr);

  // --- EMISSOR (PC) ---
  socket.on('register-sender', (payload = {}) => {
    senderSocketId = socket.id;
    senderDeviceInfo = payload.device || null;
    if (payload.presetKey) activePresetKey = payload.presetKey;

    socket.emit('sender-registered', {
      hostName: HOST_NAME,
      localIp: getLocalIPv4(),
      pinEnabled: securityPinEnabled,
      pinCode: securityPinCode
    });

    broadcastDevicesState();
  });

  socket.on('sender-set-pin-config', (payload = {}) => {
    if (socket.id !== senderSocketId && !isLocalClient) return;
    if (typeof payload.enabled === 'boolean') {
      securityPinEnabled = payload.enabled;
    }
    if (payload.regenerate) {
      securityPinCode = generateFourDigitPin();
    }

    if (securityPinEnabled) {
      // Exige validação de clientes externos ainda não autenticados
      for (const [tvId, tv] of tvClients.entries()) {
        if (!tv.isLocal && !tv.authorized) {
          io.to(tvId).emit('pin-required');
        }
      }
      for (const [remId, rem] of remoteClients.entries()) {
        if (!rem.isLocal && !rem.authorized) {
          io.to(remId).emit('pin-required');
        }
      }
    } else {
      // Se desativou o PIN, libera imediatamente TVs e controles em espera
      for (const [tvId, tv] of tvClients.entries()) {
        tv.authorized = true;
        tvClients.set(tvId, tv);
        io.to(tvId).emit('pin-verified');
        if (senderSocketId && isSenderStreaming) {
          io.to(senderSocketId).emit('tv-joined', tv);
        }
      }
      for (const [remId, rem] of remoteClients.entries()) {
        rem.authorized = true;
        remoteClients.set(remId, rem);
        io.to(remId).emit('pin-verified');
      }
    }

    broadcastDevicesState();
  });

  socket.on('sender-start-stream', (meta = {}) => {
    senderSocketId = socket.id;
    isSenderStreaming = true;
    if (meta.presetKey) activePresetKey = meta.presetKey;
    streamMeta = {
      qualityLabel: meta.qualityLabel || '1080p',
      fps: meta.fps || null,
      bitrate: meta.bitrate || null,
      rtt: meta.rtt || null,
      codec: meta.codec || null,
      hasAudio: Boolean(meta.hasAudio)
    };

    const authorizedTvs = getAuthorizedTvs();
    socket.emit('tv-list', { tvs: authorizedTvs });

    for (const tv of authorizedTvs) {
      io.to(tv.id).emit('stream-available', streamMeta);
    }

    broadcastDevicesState();
  });

  socket.on('sender-update-stream-meta', (meta = {}) => {
    if (socket.id !== senderSocketId) return;
    if (meta.presetKey) activePresetKey = meta.presetKey;
    streamMeta = {
      qualityLabel: meta.qualityLabel || (streamMeta && streamMeta.qualityLabel) || '1080p',
      fps: meta.fps ?? (streamMeta && streamMeta.fps) ?? null,
      bitrate: meta.bitrate ?? (streamMeta && streamMeta.bitrate) ?? null,
      rtt: meta.rtt ?? (streamMeta && streamMeta.rtt) ?? null,
      codec: meta.codec ?? (streamMeta && streamMeta.codec) ?? null,
      hasAudio:
        typeof meta.hasAudio === 'boolean'
          ? meta.hasAudio
          : Boolean(streamMeta && streamMeta.hasAudio)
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
    const tv = tvClients.get(tvId);
    if (isSenderStreaming && tv && (!securityPinEnabled || tv.authorized)) {
      socket.emit('tv-joined', tv);
    }
  });

  socket.on('sender-toggle-tv-mute', (payload = {}) => {
    if (socket.id !== senderSocketId) return;
    applyCommandToTvs('set-mute', payload);
  });

  socket.on('sender-control-tv', (payload = {}) => {
    if (socket.id !== senderSocketId) return;
    if (payload.command) {
      applyCommandToTvs(payload.command, payload);
    }
  });

  // --- RECEPTOR (SMART TV) ---
  let autoGestureSentForSocket = false;

  socket.on('tv-request-auto-gesture', () => {
    if (autoGestureSentForSocket || isLocalClient || !clientIp) return;
    const tv = tvClients.get(socket.id);
    if (securityPinEnabled && (!tv || !tv.authorized)) return;

    autoGestureSentForSocket = true;
    setTimeout(() => {
      sendRemoteKeyToSamsungTv({ tvIp: clientIp, key: 'KEY_ENTER' }).catch(() => {});
    }, 450);
  });

  socket.on('register-tv', (payload = {}) => {
    if (clientIp) {
      cancelImeWatchForIp(clientIp);
    }
    const preAuthorized =
      !securityPinEnabled ||
      isLocalClient ||
      (payload.pin && String(payload.pin).trim() === securityPinCode);

    const tvInfo = {
      id: socket.id,
      ip: clientIp || (isLocalClient ? 'Local (127.0.0.1)' : 'LAN'),
      rawIp: clientIp,
      isLocal: isLocalClient,
      device: payload.device || null,
      authorized: preAuthorized,
      audioReady: Boolean(payload.audioReady),
      tvMuted: typeof payload.tvMuted === 'boolean' ? payload.tvMuted : !Boolean(payload.audioReady),
      volume: typeof payload.volume === 'number' ? payload.volume : 100,
      fitMode: payload.fitMode || 'contain',
      paused: false,
      blackout: false,
      connectedAt: Date.now()
    };
    tvClients.set(socket.id, tvInfo);

    if (!preAuthorized) {
      socket.emit('pin-required', { hostName: HOST_NAME });
      broadcastDevicesState();
      return;
    }

    socket.emit('tv-registered', {
      serverIp: getLocalIPv4(),
      isSenderStreaming,
      sender: getPublicSenderSummary()
    });

    broadcastDevicesState();

    if (senderSocketId && isSenderStreaming) {
      io.to(senderSocketId).emit('tv-joined', tvInfo);
    }
  });

  socket.on('verify-pin', ({ pin, role } = {}) => {
    const cleanPin = String(pin || '').trim();
    const valid = !securityPinEnabled || cleanPin === securityPinCode;

    if (!valid) {
      socket.emit('pin-invalid');
      return;
    }

    socket.emit('pin-verified');

    if (role === 'remote' || remoteClients.has(socket.id)) {
      const rem = remoteClients.get(socket.id);
      if (rem) {
        rem.authorized = true;
        remoteClients.set(socket.id, rem);
      }
      broadcastDevicesState();
      return;
    }

    const tv = tvClients.get(socket.id);
    if (tv) {
      tv.authorized = true;
      tvClients.set(socket.id, tv);
      socket.emit('tv-registered', {
        serverIp: getLocalIPv4(),
        isSenderStreaming,
        sender: getPublicSenderSummary()
      });
      if (senderSocketId && isSenderStreaming) {
        io.to(senderSocketId).emit('tv-joined', tv);
      }
      broadcastDevicesState();
    }
  });

  socket.on('tv-update-state', (payload = {}) => {
    const existing = tvClients.get(socket.id);
    if (!existing) return;
    if (typeof payload.audioReady === 'boolean') existing.audioReady = payload.audioReady;
    if (typeof payload.tvMuted === 'boolean') existing.tvMuted = payload.tvMuted;
    if (typeof payload.volume === 'number') existing.volume = payload.volume;
    if (typeof payload.fitMode === 'string') existing.fitMode = payload.fitMode;
    if (typeof payload.paused === 'boolean') existing.paused = payload.paused;
    if (typeof payload.blackout === 'boolean') existing.blackout = payload.blackout;
    if (payload.device) existing.device = payload.device;
    tvClients.set(socket.id, existing);
    broadcastDevicesState();
  });

  socket.on('tv-request-stream', () => {
    const tvInfo = tvClients.get(socket.id);
    if (
      senderSocketId &&
      isSenderStreaming &&
      tvInfo &&
      (!securityPinEnabled || tvInfo.authorized)
    ) {
      io.to(senderSocketId).emit('tv-joined', tvInfo);
    }
  });

  // --- CONTROLE REMOTO PELO CELULAR (/remote) ---
  socket.on('register-remote', (payload = {}) => {
    const preAuthorized =
      !securityPinEnabled ||
      isLocalClient ||
      (payload.pin && String(payload.pin).trim() === securityPinCode);

    remoteClients.set(socket.id, {
      id: socket.id,
      ip: clientIp || (isLocalClient ? 'Local' : 'LAN'),
      isLocal: isLocalClient,
      device: payload.device || null,
      authorized: preAuthorized
    });

    if (!preAuthorized) {
      socket.emit('pin-required', { hostName: HOST_NAME });
      broadcastDevicesState();
      return;
    }

    socket.emit('remote-registered', {
      hostName: HOST_NAME,
      sender: getPublicSenderSummary()
    });
    broadcastDevicesState();
  });

  socket.on('remote-command', (payload = {}) => {
    const rem = remoteClients.get(socket.id);
    if (!rem || (securityPinEnabled && !rem.authorized)) {
      socket.emit('pin-required', { hostName: HOST_NAME });
      return;
    }

    const { command } = payload;
    if (
      command === 'set-mute' ||
      command === 'set-volume' ||
      command === 'set-fit' ||
      command === 'set-pause' ||
      command === 'set-blackout' ||
      command === 'reconnect'
    ) {
      applyCommandToTvs(command, payload);
    } else if (command === 'pc-media-key' && payload.key) {
      triggerHostPlayerKey(String(payload.key));
    } else if (command === 'set-preset' && senderSocketId && payload.presetKey) {
      activePresetKey = payload.presetKey;
      io.to(senderSocketId).emit('remote-change-preset', { presetKey: payload.presetKey });
    } else if (command === 'stop-stream' && senderSocketId) {
      io.to(senderSocketId).emit('remote-stop-stream');
    }
  });

  // --- WEBRTC SIGNALING ---
  socket.on('webrtc-offer', ({ targetId, sdp }) => {
    if (!targetId || !sdp) return;
    const tv = tvClients.get(targetId);
    if (tv && securityPinEnabled && !tv.authorized) return;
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

    if (remoteClients.has(socket.id)) {
      remoteClients.delete(socket.id);
      broadcastDevicesState();
    }
  });
});

function startServer(port = PORT) {
  return new Promise((resolve, reject) => {
    if (server.listening) {
      return resolve({ alreadyRunning: true, port });
    }

    const onError = (err) => {
      if (err && err.code === 'EADDRINUSE') {
        if (require.main === module) {
          console.error(`\n[Mirra] A porta ${port} já está em uso. Acesse http://localhost:${port}\n`);
          process.exit(0);
        }
        return resolve({ alreadyRunning: true, port });
      }
      if (require.main === module) {
        console.error('[Mirra] Erro ao iniciar servidor:', err);
        process.exit(1);
      }
      return reject(err);
    };

    server.once('error', onError);

    server.listen(port, '0.0.0.0', () => {
      server.removeListener('error', onError);
      const localIp = getLocalIPv4();
      console.log('');
      console.log('======================================================');
      console.log('  Mirra — Espelhamento Local via WebRTC');
      console.log('======================================================');
      console.log(`  PC (Emissor):           http://localhost:${port}`);
      console.log(`  Smart TV (Receptor):    http://${localIp}:${port}/tv`);
      console.log(`  Celular (Controle):     http://${localIp}:${port}/remote`);
      console.log('======================================================');
      console.log('');
      resolve({ alreadyRunning: false, port });
    });
  });
}

if (require.main === module) {
  startServer(PORT);
}

module.exports = { app, server, io, startServer };
