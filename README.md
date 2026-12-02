# Mirra

Aplicação web local leve para espelhar a tela do PC (**Monitor 1** + **áudio do sistema em estéreo 256 kbps**) diretamente para o navegador de uma **Smart TV** na mesma rede local (Wi-Fi / LAN), com **WebRTC peer-to-peer** nativo (**H.264 Level 4.2** acelerado por hardware) e **Controle Remoto PWA pelo Celular**.

## Requisitos

- **Node.js** 18+ instalado no PC
- PC, Smart TV e celular (opcional) conectados à **mesma rede local**
- Navegador baseado em Chromium no PC (Chrome, Edge ou Brave) para captura de **áudio do sistema**

## Como Executar

### Opção A — App Desktop no Windows (Recomendado — Seletor Próprio sem Popup do Chrome)
Dê duplo clique em **`Iniciar-Mirra-Silencioso.vbs`** ou **`Iniciar-Mirra.bat`**. O Mirra abre diretamente como aplicativo Desktop (Electron) com seletor próprio de **Tela inteira**, **Janela** e **Navegador / Guias** em tempo real e áudio do sistema sem abrir o popup nativo do Chrome — enquanto a **Smart TV** (`/tv`) e o **celular** (`/remote`) acessam normalmente pelo navegador Wi-Fi.

### Opção B — Via Terminal
```bash
npm install
npm run app   # Abre o App Desktop (Electron + Servidor Local integrado)
# ou apenas o servidor web:
npm start
```

Endereços exibidos ao iniciar:
- **PC (Emissor):** `http://localhost:3000` (ou `/sender`)
- **Smart TV (Receptor):** `http://<SEU_IP_LOCAL>:3000/tv`
- **Celular (Controle Remoto PWA):** `http://<SEU_IP_LOCAL>:3000/remote`
- **Visual & UI Kit:** `http://localhost:3000/kit`

## Recursos Principais

- **Abertura em 1 Clique na Smart TV Samsung (Zero Digitação):** botão **Detectar e Abrir na TV** varre a rede Wi-Fi (SSDP + API Tizen), acorda a TV via Wake-on-LAN e abre automaticamente o navegador Tizen direto em `/tv` (pede **Permitir** no controle apenas na 1ª vez e salva o token localmente).
- **Perfis Otimizados + Memória (`localStorage`):** *1080p · 30 Hz (Filmes)*, *1080p · 60 Hz (Baixa Latência)*, *Nitidez Texto* e *Alcance Wi-Fi*, salvando automaticamente suas preferências e exibindo telemetria ao vivo a cada 1s (**FPS**, **Mbps**, **RTT** e **Codec**).
- **Troca Instantânea de Tela (`replaceTrack`):** botão **Trocar Tela** permite alternar entre monitores, janelas ou abas sem desconectar a TV nem sair da tela cheia.
- **Controle do Player do PC + TV pelo Celular (`/remote`):** instalável na tela inicial do celular (PWA), controla o player do Windows (**Play/Pause**, **-10s**, **+10s**, **Tela Cheia [F]**) e a Smart TV (**Volume**, **Mudo**, **Pausa**, **Modo Áudio OLED** e **Corte 21:9**).
- **Wake Lock & PIN Opcional:** mantém a tela da TV/celular acesa durante filmes longos e oferece PIN opcional de 4 dígitos na aba *Sistema* para redes compartilhadas.

## Dicas Rápidas (DRM e Firewall)

- **Tela preta em streamings com DRM (Netflix, Prime Video, Disney+):** no navegador onde o filme estiver aberto, acesse `Configurações → Sistema` e desative **Usar aceleração gráfica quando disponível**.
- **Liberar Porta 3000 no Firewall do Windows** (execute no PowerShell como Administrador):

```powershell
New-NetFirewallRule -DisplayName "Mirra - Porta 3000 (LAN)" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private,Domain
```
