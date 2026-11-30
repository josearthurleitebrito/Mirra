# Mirra

Aplicação web local leve para espelhar a tela do PC (**Monitor 1** + **áudio do sistema**) diretamente para o navegador de uma **Smart TV** na mesma rede local (Wi-Fi/LAN), utilizando **WebRTC peer-to-peer** nativo com prioridade para o codec **H.264** e mínima latência.

## Requisitos

- **Node.js** 18+ instalado no PC
- PC e Smart TV conectados à **mesma rede local** (Wi-Fi / cabo no mesmo roteador)
- Navegador baseado em Chromium no PC (Chrome, Edge ou Brave) para suporte completo à captura de **áudio do sistema**

## Como Executar

```bash
npm install
npm start
```

Ao iniciar, o terminal exibirá automaticamente os dois endereços:

- **No PC (Emissor):** `http://localhost:3000` (ou `http://localhost:3000/sender`)
- **Na Smart TV (Receptor):** `http://<SEU_IP_LOCAL>:3000/tv`

## Passo a Passo de Uso

1. **No PC**, abra `http://localhost:3000` *(importante usar `localhost` para o navegador permitir `getDisplayMedia` sem exigir HTTPS)*.
2. **Na Smart TV**, abra o navegador e digite o endereço `http://<IP_LOCAL>:3000/tv` mostrado na tela do PC (ou escaneie o QR Code).
3. **No PC**, selecione a qualidade desejada (`720p 30fps`, `1080p 30fps` ou `1080p 60fps`) e clique em **Iniciar Espelhamento**.
4. Na janela do navegador, escolha **Tela Cheia → Monitor 1** e marque **Compartilhar áudio do sistema**.
5. **Na Smart TV**, clique com o controle remoto no botão central **Conectar e Ativar Áudio / Tela Cheia**.

## Liberando a Porta 3000 no Firewall do Windows

Caso o navegador da Smart TV não consiga carregar `http://<IP_LOCAL>:3000/tv`:

### Opção 1 — PowerShell (como Administrador)

Abra o PowerShell como **Administrador** e execute:

```powershell
New-NetFirewallRule -DisplayName "Mirra - Porta 3000 (LAN)" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private,Domain
```

### Opção 2 — Painel Gráfico do Windows

1. Pressione `Win + R`, digite `wf.msc` e pressione **Enter**.
2. Clique em **Regras de Entrada** → **Nova Regra...**.
3. Escolha **Porta** → **TCP** → portas locais específicas: `3000`.
4. Selecione **Permitir a conexão**, mantenha o perfil **Particular (Privado)** marcado e conclua.

> **Dica:** Certifique-se também nas configurações de rede do Windows de que sua conexão Wi-Fi/Ethernet está configurada como **Rede Privada** (e não Pública), para que dispositivos da mesma casa possam se comunicar.
