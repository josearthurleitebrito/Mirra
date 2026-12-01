(function (global) {
  function detectDevice() {
    var ua = (navigator.userAgent || '').trim();
    var platform = (navigator.platform || '').trim();
    var maxTouch = navigator.maxTouchPoints || 0;

    var isMirraDesktopApp = Boolean(global.mirraDesktop && global.mirraDesktop.isDesktopApp);
    var isEmbeddedWebview =
      !isMirraDesktopApp && /\bElectron\/|\bVSCode\b|\bWebView\b|\bwv\)/i.test(ua);

    // Identificação de Smart TVs
    var kind = 'pc';
    var deviceName = 'Computador';
    var osName = 'Desktop';
    var icon = 'pc';

    if (/Tizen|SMART-TV|SmartTV|Maple/i.test(ua)) {
      kind = 'tv';
      deviceName = 'Samsung Smart TV';
      osName = 'Tizen OS';
      icon = 'tv';
    } else if (/Web0S|webOS|NetCast|LG Browser|LGE/i.test(ua)) {
      kind = 'tv';
      deviceName = 'LG Smart TV';
      osName = 'webOS';
      icon = 'tv';
    } else if (/BRAVIA/i.test(ua)) {
      kind = 'tv';
      deviceName = 'Sony Bravia Smart TV';
      osName = 'Android TV';
      icon = 'tv';
    } else if (/AFT[A-Z0-9]+|Fire TV/i.test(ua)) {
      kind = 'tv';
      deviceName = 'Amazon Fire TV';
      osName = 'Fire OS';
      icon = 'tv';
    } else if (/VIDAA|Hisense/i.test(ua)) {
      kind = 'tv';
      deviceName = 'Smart TV VIDAA';
      osName = 'VIDAA OS';
      icon = 'tv';
    } else if (/PhilipsTV|PHTV/i.test(ua)) {
      kind = 'tv';
      deviceName = 'Philips Smart TV';
      osName = 'Smart TV';
      icon = 'tv';
    } else if (/Roku/i.test(ua)) {
      kind = 'tv';
      deviceName = 'Roku TV';
      osName = 'Roku OS';
      icon = 'tv';
    } else if (/Android TV|GoogleTV|MIBOX|CrKey|HbbTV|CE-HTML|Viera|WhaleTV|TV Safari/i.test(ua)) {
      kind = 'tv';
      deviceName = 'Smart TV';
      osName = /Android/i.test(ua) ? 'Android TV / Google TV' : 'Sistema de TV';
      icon = 'tv';
    } else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1)) {
      kind = 'tablet';
      deviceName = 'iPad';
      osName = 'iPadOS';
      icon = 'mobile';
    } else if (/iPhone|iPod/i.test(ua)) {
      kind = 'mobile';
      deviceName = 'iPhone';
      osName = 'iOS';
      icon = 'mobile';
    } else if (/Android/i.test(ua)) {
      if (/Mobile/i.test(ua)) {
        kind = 'mobile';
        deviceName = 'Celular Android';
      } else {
        kind = 'tablet';
        deviceName = 'Tablet / TV Box Android';
      }
      osName = 'Android';
      icon = 'mobile';
    } else if (/Windows/i.test(ua) || /Win/i.test(platform)) {
      kind = 'pc';
      deviceName = 'PC Windows';
      osName = 'Windows';
      icon = 'pc';
    } else if (/Macintosh|Mac OS X/i.test(ua) || /Mac/i.test(platform)) {
      kind = 'pc';
      deviceName = 'Mac';
      osName = 'macOS';
      icon = 'pc';
    } else if (/CrOS/i.test(ua)) {
      kind = 'pc';
      deviceName = 'Chromebook';
      osName = 'ChromeOS';
      icon = 'pc';
    } else if (/Linux/i.test(ua) || /Linux/i.test(platform)) {
      kind = 'pc';
      deviceName = 'PC Linux';
      osName = 'Linux';
      icon = 'pc';
    }

    // Identificação do Navegador
    var browser = 'Navegador Web';
    if (isMirraDesktopApp) {
      browser = 'Mirra App Desktop';
    } else if (isEmbeddedWebview) {
      browser = 'Navegador Interno (IDE / WebView)';
    } else if (/Edg\//i.test(ua)) {
      browser = 'Microsoft Edge';
    } else if (/OPR\/|Opera/i.test(ua)) {
      browser = 'Opera';
    } else if (navigator.brave) {
      browser = 'Brave';
    } else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) {
      browser = kind === 'tv' ? 'Navegador da TV (Chromium)' : 'Google Chrome';
    } else if (/Chromium\//i.test(ua)) {
      browser = 'Chromium';
    } else if (/Firefox\//i.test(ua)) {
      browser = 'Mozilla Firefox';
    } else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) {
      browser = 'Safari';
    } else if (kind === 'tv') {
      browser = 'Navegador Nativo da TV';
    }

    var hostname = window.location.hostname || '';
    var isLocalhost =
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
    var isSecure = Boolean(window.isSecureContext);
    var hasGetDisplayMedia = Boolean(
      navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function'
    );
    var canCaptureScreen = Boolean(isSecure && hasGetDisplayMedia && !isEmbeddedWebview && kind === 'pc');
    var canCaptureSystemAudio = Boolean(
      canCaptureScreen && /Chrome|Chromium|Edg|OPR/i.test(ua) && !/Firefox/i.test(ua)
    );
    var hasWebRTC = typeof RTCPeerConnection !== 'undefined';

    var screenWidth = (window.screen && window.screen.width) || window.innerWidth || 0;
    var screenHeight = (window.screen && window.screen.height) || window.innerHeight || 0;
    var resolution = screenWidth && screenHeight ? screenWidth + 'x' + screenHeight : 'Desconhecida';

    var recommendedRole = kind === 'pc' && isLocalhost ? 'sender' : 'tv';

    return {
      kind: kind,
      icon: icon,
      deviceName: deviceName,
      osName: osName,
      browser: browser,
      label: deviceName + ' • ' + browser,
      resolution: resolution,
      isLocalhost: isLocalhost,
      isSecureContext: isSecure,
      isEmbeddedWebview: isEmbeddedWebview,
      canCaptureScreen: canCaptureScreen,
      canCaptureSystemAudio: canCaptureSystemAudio,
      hasWebRTC: hasWebRTC,
      recommendedRole: recommendedRole
    };
  }

  global.MirraDevice = {
    detect: detectDevice
  };
})(window);
