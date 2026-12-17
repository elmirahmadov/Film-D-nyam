export function isHlsUrl(url) {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.m3u8');
  } catch {
    return false;
  }
}

export function mediaErrorText(url) {
  let host = 'video kaynağı';
  try {
    host = new URL(url).host;
  } catch {
    // Keep the generic label when the address cannot be parsed.
  }
  return `Videoya ulaşılamadı (${host}). Bunny’de HLS (playlist.m3u8) veya MP4 adresini kullan. Token süresi dolduysa yeni link yapıştır. Hotlink koruması açıksa bu sitenin adresine izin ver.`;
}

export function createPlayer(video, hooks = {}) {
  let hls = null;
  let hlsMode = false;
  let networkTries = 0;

  function detach() {
    if (hls) {
      hls.destroy();
      hls = null;
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
    hlsMode = false;
  }

  function load(url) {
    detach();
    networkTries = 0;
    hlsMode = isHlsUrl(url);

    if (hlsMode && window.Hls?.isSupported()) {
      const Hls = window.Hls;
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        capLevelToPlayerSize: true,
        maxBufferLength: 30,
        backBufferLength: 30,
      });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => hooks.onReady?.());
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data?.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkTries < 2) {
          networkTries += 1;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && networkTries < 2) {
          networkTries += 1;
          hls.recoverMediaError();
          return;
        }
        hooks.onError?.(mediaErrorText(url));
      });
      return true;
    }

    if (hlsMode && !video.canPlayType('application/vnd.apple.mpegurl')) {
      hooks.onError?.('HLS oynatıcı yüklenemedi. Sayfayı yenile.');
      return true;
    }

    video.src = url;
    return hlsMode;
  }

  return {
    load,
    detach,
    isHls: () => hlsMode,
  };
}
