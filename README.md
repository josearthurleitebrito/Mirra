# Mirra

Aplicação web local leve para espelhar a tela do PC (**Monitor 1** + **áudio do sistema em estéreo 256 kbps**) diretamente para o navegador de uma **Smart TV** na mesma rede local (Wi-Fi / LAN), com **WebRTC peer-to-peer** nativo (**H.264 Level 4.2** acelerado por hardware) e **Controle Remoto pelo Celular**.

## Requisitos

- **Node.js** 18+ instalado no PC
- PC, Smart TV e celular (opcional) conectados à **mesma rede local**
- Navegador baseado em Chromium no PC (Chrome, Edge ou Brave) para captura de **áudio do sistema**

## Como Executar

### Opção A — 1 Clique no Windows (Sem abrir terminal)
Dê um duplo clique no arquivo **`Iniciar-Mirra.bat`**. Ele instala as dependências automaticamente caso seja a primeira vez, sobe o servidor na porta `3000` e já abre o painel no seu navegador padrão.

### Opção B — Via Terminal
```bash
npm install
npm start
```

Endereços exibidos ao iniciar:
- **PC (Emissor):** `http://localhost:3000` (ou `/sender`)
- **Smart TV (Receptor):** `http://<SEU_IP_LOCAL>:3000/tv`
- **Celular (Controle Remoto):** `http://<SEU_IP_LOCAL>:3000/remote`
- **Visual & UI Kit:** `http://localhost:3000/kit`

## Recursos Principais

- **Perfis Otimizados:** *1080p · 30 Hz (Filmes)*, *1080p · 60 Hz (Baixa Latência)*, *Nitidez Texto* e *Alcance Wi-Fi*, com telemetria ao vivo a cada 1s (**FPS**, **Mbps**, **RTT** e **Codec**).
- **Controle da TV pelo PC e pelo Celular (`/remote`):** ajuste volume (`0–100%`), mudo, pausa de quadro, modo somente áudio (tela OLED apagada), proporção (*16:9*, *21:9 sem barras* ou *Esticar*) e qualidade direto do sofá.
- **Wake Lock Automático:** impede que a tela da Smart TV ou do celular entre em descanso durante filmes longos.
- **PIN Opcional de 4 Dígitos:** desativado por padrão em casa e ativável com 1 clique na aba *Sistema* quando estiver em redes compartilhadas.

## Dicas Rápidas (DRM e Firewall)

- **Tela preta em streamings com DRM (Netflix, Prime Video, Disney+):** no navegador onde o filme estiver aberto, acesse `Configurações → Sistema` e desative **Usar aceleração gráfica quando disponível**.
- **Liberar Porta 3000 no Firewall do Windows** (caso a TV não carregue o IP local — execute no PowerShell como Administrador):

```powershell
New-NetFirewallRule -DisplayName "Mirra - Porta 3000 (LAN)" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private,Domain
```
