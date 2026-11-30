# Mirra

Aplicação web local leve para espelhar a tela do PC (**Monitor 1** + **áudio do sistema em estéreo 256 kbps**) diretamente para o navegador de uma **Smart TV** na mesma rede local (Wi-Fi / LAN), utilizando **WebRTC peer-to-peer** nativo em **1080p · 60 Hz** (**H.264 Level 4.2** acelerado por hardware) com mínima latência.

## Requisitos

- **Node.js** 18+ instalado no PC
- PC e Smart TV conectados à **mesma rede local** (Wi-Fi / cabo no mesmo roteador)
- Navegador baseado em Chromium no PC (Chrome, Edge ou Brave) para suporte completo à captura de **áudio do sistema**

## Como Executar

```bash
npm install
npm start
```

Ao iniciar, o terminal exibirá automaticamente os endereços:

- **PC (Emissor):** `http://localhost:3000` (ou `http://localhost:3000/sender`)
- **Smart TV (Acesso Rápido Auto):** `http://<SEU_IP_LOCAL>:3000` (ou `/tv`)
- **Visual & UI Kit:** `http://localhost:3000/kit`

## Passo a Passo de Uso

1. **No PC**, abra `http://localhost:3000` no Chrome, Edge ou Brave *(obrigatório `localhost` para o navegador permitir `getDisplayMedia` sem exigir HTTPS)*.
2. **Na Smart TV**, abra o navegador e digite `http://<IP_LOCAL>:3000` (o servidor detecta automaticamente a TV e abre a tela receptora; também é possível ler o QR Code).
3. **No PC**, escolha um dos perfis de sinal (*1080p · 60 Hz*, *Baixa Latência*, *Nitidez Texto* ou *Alcance Wi-Fi*), clique em **Iniciar Espelhamento**, selecione **Tela cheia → Tela 1** e ative a chave **Compartilhar também o áudio do sistema**.
4. **Na Smart TV**, pressione **OK** no botão central **Conectar e Ativar Áudio / Tela Cheia**.

## Rotas e Recursos

- `/sender` — Painel clean do emissor com detecção mútua de dispositivos, telemetria em tempo real (resolução, FPS, codec e Mbps), seletor de placa de rede IPv4 e botão **Testar 1080p · 60Hz** na aba *Sistema*.
- `/tv` — Tela receptora `#000000` em tela cheia com reconexão automática e menu lateral retrátil (som, volume, tela cheia e ajuste de proporção *Conter*, *Preencher* ou *Esticar*).
- `/kit` — Documentação visual do ícone oficial, logotipo, paleta de sinal e componentes (`ui-kit.css`).

## Liberando a Porta 3000 no Firewall do Windows

Caso o navegador da Smart TV não consiga carregar `http://<IP_LOCAL>:3000`:

### Opção 1 — PowerShell (como Administrador)

```powershell
New-NetFirewallRule -DisplayName "Mirra - Porta 3000 (LAN)" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private,Domain
```

### Opção 2 — Painel Gráfico do Windows

1. Pressione `Win + R`, digite `wf.msc` e pressione **Enter**.
2. Clique em **Regras de Entrada** → **Nova Regra...**.
3. Escolha **Porta** → **TCP** → portas locais específicas: `3000`.
4. Selecione **Permitir a conexão**, mantenha o perfil **Particular (Privado)** marcado e conclua.
