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

1. **No PC**, abra `http://localhost:3000` *(importante usar o navegador do sistema como Chrome/Edge/Brave em `localhost` para liberar `getDisplayMedia` sem HTTPS)*.
2. **Na Smart TV**, abra o navegador e digite apenas `http://<IP_LOCAL>:3000` (o sistema detecta automaticamente que é uma TV/receptor e abre o modo tela cheia; você também pode escanear o QR Code ou acessar `/tv`).
3. Ambos os aparelhos exibem automaticamente **qual dispositivo está conectado na outra ponta** (modelo/SO da Smart TV, celular ou PC + Hostname) e contam com um **Menu Unificado** completo:
   - **No PC (`/sender`):** abas *Transmitir*, *Dispositivos* (reconectar/desconectar receptores), *QR & Rede* (seleção de placa de rede IPv4), *Diagnóstico* e troca rápida para *Modo Receptor*.
   - **Na Smart TV (`/tv`):** botão *☰ Menu* retrátil com controle de som, volume, tela cheia, ajuste de proporção (*Conter*, *Preencher*, *Esticar*), reconexão rápida e alternância de modo.
4. **No PC**, clique em **Iniciar Espelhamento**, selecione **Tela Cheia → Monitor 1** e marque **Compartilhar áudio do sistema**.
5. **Na Smart TV**, pressione **OK** no botão central **Conectar e Ativar Áudio / Tela Cheia**.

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
