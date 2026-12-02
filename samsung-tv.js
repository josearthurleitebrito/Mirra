const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const WebSocket = require('ws');

const TOKENS_FILE = path.join(__dirname, '.mirra-tv-tokens.json');
const APP_NAME_B64 = Buffer.from('Mirra').toString('base64');
const BROWSER_APP_IDS = ['3202010022079', '3201907018784', 'org.tizen.browser'];

// Watchers temporários de teclado (IME) por IP da TV para auto-digitar a URL sem controle remoto
const activeImeWatchers = new Map();

function isPrivateLanIPv4(ip) {
  if (!ip || typeof ip !== 'string') return false;
  const trimmed = ip.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed)) return false;
  const parts = trimmed.split('.').map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function normalizeMac(mac) {
  if (!mac || typeof mac !== 'string') return '';
  const hex = mac.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length !== 12) return '';
  return hex.match(/.{2}/g).join(':');
}

function loadSavedTvStore() {
  try {
    if (!fs.existsSync(TOKENS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_err) {
    return {};
  }
}

function saveTvStore(store) {
  try {
    fs.writeFileSync(TOKENS_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (_err) {}
}

/**
 * Localiza registro salvo priorizando endereço MAC (resiste a troca de IP via DHCP no roteador)
 * e migrando automaticamente para o IP atual quando necessário.
 */
function findSavedEntry(store, ip, wifiMac) {
  const normMac = normalizeMac(wifiMac);
  if (normMac) {
    for (const [savedIp, entry] of Object.entries(store)) {
      if (entry && normalizeMac(entry.wifiMac) === normMac) {
        if (savedIp !== ip && isPrivateLanIPv4(ip)) {
          store[ip] = { ...entry, ...(store[ip] || {}), wifiMac: normMac };
          delete store[savedIp];
        }
        return store[ip] || entry;
      }
    }
  }
  return (ip && store[ip]) || {};
}

function cleanSamsungName(rawName, modelName) {
  const decoded = String(rawName || '')
    .replace(/^\[TV\]\s*/i, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .trim();
  return decoded || modelName || 'Samsung Smart TV';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendWakeOnLan(macAddress) {
  return new Promise((resolve) => {
    const normMac = normalizeMac(macAddress);
    if (!normMac) return resolve(false);
    const macBuf = Buffer.from(normMac.replace(/:/g, ''), 'hex');

    const magicPacket = Buffer.alloc(102);
    magicPacket.fill(0xff, 0, 6);
    for (let i = 0; i < 16; i++) {
      macBuf.copy(magicPacket, 6 + i * 6);
    }

    const sock = dgram.createSocket('udp4');
    sock.once('error', () => {
      try {
        sock.close();
      } catch (_e) {}
      resolve(false);
    });
    sock.bind(0, () => {
      try {
        sock.setBroadcast(true);
        sock.send(magicPacket, 0, magicPacket.length, 9, '255.255.255.255', () => {
          try {
            sock.close();
          } catch (_e) {}
          resolve(true);
        });
      } catch (_err) {
        try {
          sock.close();
        } catch (_e) {}
        resolve(false);
      }
    });
  });
}

function httpJsonRequest(url, { method = 'GET', body = null, timeoutMs = 1400 } = {}) {
  return new Promise((resolve) => {
    const isHttps = url.startsWith('https:');
    const mod = isHttps ? https : http;
    const payload = body !== null ? String(body) : null;

    const headers = { Connection: 'close' };
    if (payload !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(payload));
    }

    const req = mod.request(
      url,
      {
        method,
        headers,
        agent: false,
        rejectUnauthorized: false,
        servername: '',
        timeout: timeoutMs
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          if (raw.length < 32_768) raw += chunk;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = raw ? JSON.parse(raw) : null;
          } catch (_e) {}
          resolve({ status: res.statusCode || 0, json, raw });
        });
      }
    );

    req.on('error', () => resolve({ status: 0, json: null, raw: '' }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 0, json: null, raw: '' });
    });

    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

async function probeSamsungHttpApi(ip, timeoutMs = 700) {
  if (!isPrivateLanIPv4(ip)) return null;

  const { status, json } = await httpJsonRequest(`http://${ip}:8001/api/v2/`, {
    method: 'GET',
    timeoutMs
  });

  if (status !== 200 || !json) return null;

  const dev = json.device || {};
  const isSamsung =
    /samsung|tizen/i.test(String(json.type || '')) ||
    /samsung|tizen/i.test(String(dev.OS || '')) ||
    /samsung/i.test(String(dev.type || '')) ||
    Boolean(dev.modelName);

  if (!isSamsung) return null;

  const modelName = String(dev.modelName || dev.model || '').trim();
  const name = cleanSamsungName(dev.name || json.name, modelName);
  const tokenAuth = String(dev.TokenAuthSupport || 'true').toLowerCase() !== 'false';
  const imeSynced = String(dev.ImeSyncedSupport || 'false').toLowerCase() === 'true';

  return {
    ip,
    id: String(dev.id || json.id || ip),
    name,
    modelName: modelName || 'Tizen OS',
    resolution: String(dev.resolution || ''),
    wifiMac: normalizeMac(dev.wifiMac || ''),
    tokenAuth,
    imeSynced
  };
}

async function getSamsungAppStatus(ip, appId, timeoutMs = 1200) {
  const plain = await httpJsonRequest(
    `http://${ip}:8001/api/v2/applications/${encodeURIComponent(appId)}`,
    { method: 'GET', timeoutMs }
  );
  if (plain.status === 200 && plain.json) {
    return {
      found: true,
      appId,
      running: Boolean(plain.json.running),
      visible: Boolean(plain.json.visible)
    };
  }

  const secure = await httpJsonRequest(
    `https://${ip}:8002/api/v2/applications/${encodeURIComponent(appId)}`,
    { method: 'GET', timeoutMs }
  );
  if (secure.status === 200 && secure.json) {
    return {
      found: true,
      appId,
      running: Boolean(secure.json.running),
      visible: Boolean(secure.json.visible)
    };
  }

  return { found: false, appId, running: false, visible: false };
}

async function detectBrowserApp(ip) {
  for (const candidateId of BROWSER_APP_IDS) {
    const st = await getSamsungAppStatus(ip, candidateId, 1100);
    if (st.found) return st;
  }
  return { found: false, appId: '3202010022079', running: false, visible: false };
}

async function restStartSamsungApp(ip, appId) {
  // Envia '{}' explícito (Content-Length: 2) pois modelos Tizen rejeitam POST vazio sem corpo JSON
  const plain = await httpJsonRequest(
    `http://${ip}:8001/api/v2/applications/${encodeURIComponent(appId)}`,
    { method: 'POST', body: '{}', timeoutMs: 4500 }
  );
  if (plain.status >= 200 && plain.status < 300) {
    return true;
  }

  const secure = await httpJsonRequest(
    `https://${ip}:8002/api/v2/applications/${encodeURIComponent(appId)}`,
    { method: 'POST', body: '{}', timeoutMs: 4500 }
  );
  return secure.status >= 200 && secure.status < 300;
}

function collectSsdpCandidateIps(localIp, durationMs = 750) {
  return new Promise((resolve) => {
    const foundIps = new Set();
    let sock = null;

    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch (_err) {
      return resolve([]);
    }

    const targets = [
      'urn:samsung.com:device:RemoteControlReceiver:1',
      'urn:dial-multiscreen-org:service:dial:1',
      'urn:schemas-upnp-org:service:RenderingControl:1'
    ];

    sock.on('message', (_msg, rinfo) => {
      if (rinfo && isPrivateLanIPv4(rinfo.address) && rinfo.address !== localIp) {
        foundIps.add(rinfo.address);
      }
    });

    sock.on('error', () => {});

    const bindHost = isPrivateLanIPv4(localIp) ? localIp : '0.0.0.0';
    sock.bind(0, bindHost, () => {
      for (const st of targets) {
        const packet = Buffer.from(
          [
            'M-SEARCH * HTTP/1.1',
            'HOST: 239.255.255.250:1900',
            'MAN: "ssdp:discover"',
            'MX: 1',
            `ST: ${st}`,
            '',
            ''
          ].join('\r\n')
        );
        try {
          sock.send(packet, 0, packet.length, 1900, '239.255.255.250');
        } catch (_err) {}
      }
    });

    setTimeout(() => {
      try {
        sock.close();
      } catch (_err) {}
      resolve([...foundIps]);
    }, durationMs);
  });
}

function sortDiscoveredTvs(list) {
  return list.sort((a, b) => {
    if (Boolean(a.online) !== Boolean(b.online)) {
      return a.online ? -1 : 1;
    }
    const aHasNick = Boolean(a.nickname);
    const bHasNick = Boolean(b.nickname);
    if (aHasNick !== bHasNick) {
      return aHasNick ? -1 : 1;
    }
    const aUsed = Number(a.lastUsedAt || 0);
    const bUsed = Number(b.lastUsedAt || 0);
    if (aUsed !== bUsed) {
      return bUsed - aUsed;
    }
    return String(a.displayName || a.name).localeCompare(String(b.displayName || b.name), 'pt-BR');
  });
}

async function discoverSamsungTvs(localIp) {
  const store = loadSavedTvStore();
  const candidateIps = new Set();

  for (const savedIp of Object.keys(store)) {
    if (isPrivateLanIPv4(savedIp) && savedIp !== localIp) {
      candidateIps.add(savedIp);
    }
  }

  const ssdpPromise = collectSsdpCandidateIps(localIp, 700);

  if (isPrivateLanIPv4(localIp)) {
    const prefix = localIp.split('.').slice(0, 3).join('.');
    for (let host = 1; host <= 254; host++) {
      const ip = `${prefix}.${host}`;
      if (ip !== localIp) candidateIps.add(ip);
    }
  }

  const ssdpIps = await ssdpPromise;
  for (const ip of ssdpIps) candidateIps.add(ip);

  const allIps = [...candidateIps];
  const discovered = new Map();
  const batchSize = 64;
  let storeChanged = false;

  for (let i = 0; i < allIps.length; i += batchSize) {
    const slice = allIps.slice(i, i + batchSize);
    const results = await Promise.all(slice.map((ip) => probeSamsungHttpApi(ip, 650)));
    for (const item of results) {
      if (item) {
        const prev = findSavedEntry(store, item.ip, item.wifiMac);
        const nickname = String(prev.nickname || '').trim();
        const displayName = nickname || item.name;

        discovered.set(item.ip, {
          ...item,
          nickname,
          displayName,
          online: true,
          paired: Boolean(prev.token),
          lastUsedAt: Number(prev.lastUsedAt || 0)
        });

        store[item.ip] = {
          ...prev,
          name: item.name,
          nickname,
          modelName: item.modelName,
          wifiMac: item.wifiMac || normalizeMac(prev.wifiMac) || '',
          lastSeen: Date.now()
        };
        storeChanged = true;
      }
    }
  }

  if (storeChanged) {
    saveTvStore(store);
  }

  // Inclui TVs Samsung salvas em standby (permite identificar pelo apelido e acordar via Wake-on-LAN)
  for (const [savedIp, entry] of Object.entries(store)) {
    if (!discovered.has(savedIp) && isPrivateLanIPv4(savedIp) && entry && entry.name) {
      const nickname = String(entry.nickname || '').trim();
      discovered.set(savedIp, {
        ip: savedIp,
        id: savedIp,
        name: entry.name,
        nickname,
        displayName: nickname || entry.name,
        modelName: entry.modelName || 'Samsung Tizen (Salva)',
        resolution: '',
        wifiMac: normalizeMac(entry.wifiMac || ''),
        online: false,
        paired: Boolean(entry.token),
        imeSynced: true,
        lastUsedAt: Number(entry.lastUsedAt || 0)
      });
    }
  }

  return sortDiscoveredTvs([...discovered.values()]);
}

function setTvNickname({ tvIp, wifiMac, nickname }) {
  if (!isPrivateLanIPv4(tvIp)) {
    throw new Error('Endereço IP da Smart TV inválido.');
  }

  const cleanNick = String(nickname || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);

  const store = loadSavedTvStore();
  const prev = findSavedEntry(store, tvIp, wifiMac);

  store[tvIp] = {
    ...prev,
    name: prev.name || `Samsung TV (${tvIp})`,
    wifiMac: normalizeMac(wifiMac) || normalizeMac(prev.wifiMac) || '',
    nickname: cleanNick,
    lastSeen: prev.lastSeen || Date.now()
  };

  saveTvStore(store);

  return {
    ok: true,
    ip: tvIp,
    nickname: cleanNick,
    displayName: cleanNick || store[tvIp].name
  };
}

function getSavedTvInfoByIp(ip) {
  if (!ip) return null;
  const cleanIp = String(ip).replace(/^::ffff:/, '').trim();
  const store = loadSavedTvStore();
  const entry = store[cleanIp];
  if (!entry) return null;
  const nickname = String(entry.nickname || '').trim();
  return {
    name: entry.name || '',
    nickname,
    displayName: nickname || entry.name || '',
    modelName: entry.modelName || ''
  };
}

function openRemoteWsSession(wsUrl, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;

    const ws = new WebSocket(wsUrl, {
      rejectUnauthorized: false,
      servername: '',
      handshakeTimeout: 5500
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        ws.terminate();
      } catch (_e) {}
      const err = new Error(
        'Tempo esgotado aguardando confirmação na TV. Olhe para o topo da tela da Samsung e aperte OK em "Permitir".'
      );
      err.code = 'TV_PAIR_TIMEOUT';
      reject(err);
    }, timeoutMs);

    ws.on('message', (data) => {
      let msg = null;
      try {
        msg = JSON.parse(String(data));
      } catch (_err) {
        return;
      }

      if (msg.event === 'ms.channel.connect') {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const token = msg.data && msg.data.token ? String(msg.data.token) : '';
        resolve({ ws, token });
      } else if (!settled && msg.event === 'ms.channel.unauthorized') {
        settled = true;
        clearTimeout(timer);
        try {
          ws.terminate();
        } catch (_e) {}
        const err = new Error(
          'Acesso negado na TV. Clique novamente e escolha "Permitir" na notificação da sua Samsung.'
        );
        err.code = 'TV_UNAUTHORIZED';
        reject(err);
      } else if (!settled && msg.event === 'ms.channel.timeOut') {
        settled = true;
        clearTimeout(timer);
        try {
          ws.terminate();
        } catch (_e) {}
        const err = new Error(
          'O pedido de permissão na TV expirou. Clique novamente e aperte OK em "Permitir" no controle.'
        );
        err.code = 'TV_PAIR_TIMEOUT';
        reject(err);
      }
    });

    ws.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.terminate();
      } catch (_e) {}
      reject(err);
    });

    ws.on('close', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const err = new Error('Conexão encerrada pela Smart TV antes da autorização.');
      err.code = 'TV_CLOSED';
      reject(err);
    });
  });
}

function wsSendJson(ws, payload) {
  return new Promise((resolve) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return resolve(false);
    try {
      ws.send(JSON.stringify(payload), (err) => resolve(!err));
    } catch (_err) {
      resolve(false);
    }
  });
}

async function injectImeUrlOverWs(ws, targetUrl) {
  const b64Url = Buffer.from(targetUrl, 'utf8').toString('base64');

  await wsSendJson(ws, {
    method: 'ms.channel.emit',
    params: {
      event: 'custom.remote.textReceived',
      to: 'broadcast'
    }
  });
  await sleep(120);

  await wsSendJson(ws, {
    method: 'ms.remote.control',
    params: {
      Cmd: b64Url,
      DataOfCmd: 'base64',
      TypeOfRemote: 'SendInputString'
    }
  });
  await sleep(320);

  await wsSendJson(ws, {
    method: 'ms.remote.control',
    params: {
      TypeOfRemote: 'SendInputEnd'
    }
  });
  await sleep(260);

  await wsSendJson(ws, {
    method: 'ms.remote.control',
    params: {
      Cmd: 'Click',
      DataOfCmd: 'KEY_ENTER',
      Option: 'false',
      TypeOfRemote: 'SendRemoteKey'
    }
  });
}

function cancelImeWatchForIp(ip) {
  if (!ip) return;
  const cleanIp = String(ip).replace(/^::ffff:/, '').trim();
  const prev = activeImeWatchers.get(cleanIp);
  if (prev) {
    clearTimeout(prev.timer);
    try {
      prev.ws.close();
    } catch (_e) {}
    activeImeWatchers.delete(cleanIp);
  }
}

/**
 * Mantém escuta leve por 75s após abrir o navegador da Samsung: se o usuário abrir a barra
 * de endereços da TV (evento ms.remote.ime.start), o Mirra preenche a URL e aperta Enter sozinho!
 */
function armImeAutoUrlWatcher(tvIp, ws, targetUrl) {
  cancelImeWatchForIp(tvIp);
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  let injectedRecently = false;

  const onMessage = async (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg && msg.event === 'ms.remote.ime.start' && !injectedRecently) {
        injectedRecently = true;
        await sleep(350);
        await injectImeUrlOverWs(ws, targetUrl);
        setTimeout(() => {
          injectedRecently = false;
        }, 4000);
      }
    } catch (_e) {}
  };

  ws.on('message', onMessage);
  ws.on('ping', (data) => {
    try {
      ws.pong(data);
    } catch (_e) {}
  });

  const timer = setTimeout(() => {
    cancelImeWatchForIp(tvIp);
  }, 75_000);

  ws.once('close', () => {
    const current = activeImeWatchers.get(tvIp);
    if (current && current.ws === ws) {
      clearTimeout(current.timer);
      activeImeWatchers.delete(tvIp);
    }
  });

  activeImeWatchers.set(tvIp, { ws, timer });
}

async function launchUrlOnSamsungTv({ tvIp, targetUrl }) {
  if (!isPrivateLanIPv4(tvIp)) {
    throw new Error('Informe um endereço IPv4 local válido da Smart TV (ex: 192.168.1.50).');
  }

  cancelImeWatchForIp(tvIp);

  const store = loadSavedTvStore();
  const initialSaved = findSavedEntry(store, tvIp, '');

  if (initialSaved.wifiMac) {
    await sendWakeOnLan(initialSaved.wifiMac);
  }

  const [info, browserApp] = await Promise.all([
    probeSamsungHttpApi(tvIp, 1800),
    detectBrowserApp(tvIp)
  ]);

  const savedEntry = findSavedEntry(store, tvIp, info && info.wifiMac);
  const tvName = (info && info.name) || savedEntry.name || `Samsung TV (${tvIp})`;
  const nickname = String(savedEntry.nickname || '').trim();
  const displayName = nickname || tvName;
  const useSecurePort = info ? info.tokenAuth !== false : true;
  let activeToken = savedEntry.token || '';

  const buildSecureWsUrl = (tok) =>
    `wss://${tvIp}:8002/api/v2/channels/samsung.remote.control?name=${APP_NAME_B64}${
      tok ? `&token=${encodeURIComponent(tok)}` : ''
    }`;
  const plainWsUrl = `ws://${tvIp}:8001/api/v2/channels/samsung.remote.control?name=${APP_NAME_B64}`;

  let sessionWs = null;

  try {
    const waitTimeout = activeToken ? 9000 : 30000;
    const initialWsUrl = useSecurePort ? buildSecureWsUrl(activeToken) : plainWsUrl;
    const firstConn = await openRemoteWsSession(initialWsUrl, waitTimeout);
    sessionWs = firstConn.ws;

    // Salva o token imediatamente após o "Permitir" na TV!
    if (firstConn.token) {
      const wasUntokenized = !activeToken;
      activeToken = firstConn.token;

      store[tvIp] = {
        ...savedEntry,
        name: tvName,
        nickname,
        modelName: (info && info.modelName) || savedEntry.modelName || 'Tizen OS',
        wifiMac: (info && info.wifiMac) || normalizeMac(savedEntry.wifiMac) || '',
        token: activeToken,
        lastSeen: Date.now(),
        lastUsedAt: Date.now()
      };
      saveTvStore(store);

      // Em TVs Tizen 7/8 (2022+), o socket inicial de pareamento só entrega o token;
      // reconectamos já autenticados com &token=... para habilitar envio real de comandos.
      if (wasUntokenized && useSecurePort) {
        try {
          sessionWs.close();
        } catch (_e) {}
        await sleep(250);
        const authedConn = await openRemoteWsSession(buildSecureWsUrl(activeToken), 7000);
        sessionWs = authedConn.ws;
      }
    }

    // 1) Tenta abertura com deep-link direto da URL via EDEN WebSocket (funciona em Tizen 2017–2021 e firmwares compatíveis)
    const wsLaunchPayloads = [
      {
        appId: browserApp.appId,
        action_type: 'DEEP_LINK',
        metaTag: targetUrl
      },
      {
        appId: browserApp.appId,
        action_type: 'NATIVE_LAUNCH',
        metaTag: targetUrl
      },
      {
        appId: 'org.tizen.browser',
        action_type: 'NATIVE_LAUNCH',
        metaTag: targetUrl
      }
    ];

    for (const data of wsLaunchPayloads) {
      await wsSendJson(sessionWs, {
        method: 'ms.channel.emit',
        params: {
          event: 'ed.apps.launch',
          to: 'host',
          data
        }
      });
      await sleep(160);
    }

    await sleep(450);

    // 2) Verifica se o navegador já entrou em primeiro plano; caso contrário (Tizen 2022–2025 que ignora ed.apps.launch),
    // dispara abertura garantida via HTTP REST POST /api/v2/applications/3202010022079!
    let statusAfterWs = await getSamsungAppStatus(tvIp, browserApp.appId, 1100);
    let browserVisible = statusAfterWs.visible;

    if (!browserVisible) {
      const candidatesToTry = [
        browserApp.appId,
        ...BROWSER_APP_IDS.filter((id) => id !== browserApp.appId)
      ];
      for (const candidateId of candidatesToTry) {
        const launched = await restStartSamsungApp(tvIp, candidateId);
        if (launched) {
          for (let check = 0; check < 4; check++) {
            await sleep(420);
            const st = await getSamsungAppStatus(tvIp, candidateId, 1000);
            if (st.visible || st.running) {
              browserVisible = st.visible || st.running;
              if (st.visible) break;
            }
          }
          break;
        }
      }
    }

    // Reenvia o deep-link após o navegador estar aberto (alguns modelos aceitam o metaTag com o app já ativo)
    await wsSendJson(sessionWs, {
      method: 'ms.channel.emit',
      params: {
        event: 'ed.apps.launch',
        to: 'host',
        data: {
          appId: browserApp.appId,
          action_type: 'NATIVE_LAUNCH',
          metaTag: targetUrl
        }
      }
    });

    store[tvIp] = {
      ...savedEntry,
      name: tvName,
      nickname,
      modelName: (info && info.modelName) || savedEntry.modelName || 'Tizen OS',
      wifiMac: (info && info.wifiMac) || normalizeMac(savedEntry.wifiMac) || '',
      token: activeToken,
      lastSeen: Date.now(),
      lastUsedAt: Date.now()
    };
    saveTvStore(store);

    // 3) Arma o auto-preenchimento de URL no teclado da TV (ms.remote.ime.start) por 75s
    armImeAutoUrlWatcher(tvIp, sessionWs, targetUrl);

    return {
      ok: true,
      ip: tvIp,
      name: tvName,
      nickname,
      displayName,
      paired: Boolean(activeToken),
      browserVisible,
      imeAutoReady: true
    };
  } catch (err) {
    if (sessionWs) {
      try {
        sessionWs.terminate();
      } catch (_e) {}
    }

    if (err && err.code === 'TV_UNAUTHORIZED' && activeToken) {
      if (store[tvIp]) {
        delete store[tvIp].token;
        saveTvStore(store);
      }
    }

    // Mesmo se o WebSocket falhar em modelos antigos, ainda tenta abrir o navegador via REST se disponível
    if (err && err.code !== 'TV_UNAUTHORIZED' && err.code !== 'TV_PAIR_TIMEOUT') {
      const restOk = await restStartSamsungApp(tvIp, browserApp.appId);
      if (restOk) {
        return {
          ok: true,
          ip: tvIp,
          name: tvName,
          nickname,
          displayName,
          paired: Boolean(activeToken),
          browserVisible: true,
          imeAutoReady: false
        };
      }
    }

    if (err && (err.code === 'TV_UNAUTHORIZED' || err.code === 'TV_PAIR_TIMEOUT')) {
      throw err;
    }

    throw new Error(
      `Não foi possível conectar à ${displayName} (${tvIp}). Verifique se a TV está ligada na mesma rede Wi-Fi.`
    );
  }
}

/**
 * Digita automaticamente a URL do Mirra + Enter quando o teclado virtual da barra
 * de endereços da Samsung TV estiver aberto na tela.
 */
async function sendUrlTextToSamsungTv({ tvIp, targetUrl }) {
  if (!isPrivateLanIPv4(tvIp)) {
    throw new Error('Informe um endereço IP válido da Smart TV.');
  }

  // Se já temos o socket watcher aberto para esta TV, reutiliza imediatamente!
  const existing = activeImeWatchers.get(tvIp);
  if (existing && existing.ws && existing.ws.readyState === WebSocket.OPEN) {
    await injectImeUrlOverWs(existing.ws, targetUrl);
    return { ok: true, ip: tvIp };
  }

  const store = loadSavedTvStore();
  const savedEntry = findSavedEntry(store, tvIp, '');
  const token = savedEntry.token || '';
  const wsUrl = `wss://${tvIp}:8002/api/v2/channels/samsung.remote.control?name=${APP_NAME_B64}${
    token ? `&token=${encodeURIComponent(token)}` : ''
  }`;

  const { ws, token: newToken } = await openRemoteWsSession(wsUrl, token ? 8000 : 25000);
  if (newToken && newToken !== token) {
    store[tvIp] = { ...savedEntry, token: newToken, lastSeen: Date.now() };
    saveTvStore(store);
  }

  await injectImeUrlOverWs(ws, targetUrl);
  armImeAutoUrlWatcher(tvIp, ws, targetUrl);

  return { ok: true, ip: tvIp };
}

/**
 * Envia silenciosamente uma tecla (ex: KEY_ENTER) para uma TV Samsung JÁ PAREADA,
 * permitindo destravar automaticamente o autoplay de áudio e tela cheia no navegador Tizen.
 */
async function sendRemoteKeyToSamsungTv({ tvIp, key = 'KEY_ENTER' }) {
  const cleanIp = String(tvIp || '').replace(/^::ffff:/, '').trim();
  if (!isPrivateLanIPv4(cleanIp)) return false;

  const store = loadSavedTvStore();
  const savedEntry = findSavedEntry(store, cleanIp, '');
  const token = savedEntry && savedEntry.token ? String(savedEntry.token) : '';
  if (!token) return false;

  const wsUrl = `wss://${cleanIp}:8002/api/v2/channels/samsung.remote.control?name=${APP_NAME_B64}&token=${encodeURIComponent(
    token
  )}`;

  try {
    const { ws } = await openRemoteWsSession(wsUrl, 4500);
    await wsSendJson(ws, {
      method: 'ms.remote.control',
      params: {
        Cmd: 'Click',
        DataOfCmd: key,
        Option: 'false',
        TypeOfRemote: 'SendRemoteKey'
      }
    });
    setTimeout(() => {
      try {
        ws.close();
      } catch (_e) {}
    }, 350);
    return true;
  } catch (_err) {
    return false;
  }
}

module.exports = {
  discoverSamsungTvs,
  launchUrlOnSamsungTv,
  sendUrlTextToSamsungTv,
  sendRemoteKeyToSamsungTv,
  setTvNickname,
  getSavedTvInfoByIp,
  cancelImeWatchForIp,
  isPrivateLanIPv4
};
