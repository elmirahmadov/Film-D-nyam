// The server clock is the only timeline. Admin actions move that clock;
// every player catches up to it instead of trusting its own playback.
export function createSync(video) {
  let playback = null;
  let clockOffset = 0;
  let hasPing = false;
  let applyDepth = 0;
  let seeking = false;
  let seekLockUntil = 0;
  let playAttemptUntil = 0;
  let holdUntil = 0;
  let endedSent = false;
  let hls = false;
  let timer = 0;
  let onVisible = null;
  let hooks = {
    onBlocked: () => {},
    onDrift: () => {},
    onEnded: () => {},
    onState: () => {},
    isScrubbing: () => false,
  };

  function beginApply() {
    applyDepth += 1;
  }

  function endApply() {
    setTimeout(() => {
      applyDepth = Math.max(0, applyDepth - 1);
    }, 80);
  }

  function serverNow() {
    return Date.now() + clockOffset;
  }

  function expected() {
    if (!playback) return 0;
    if (playback.status !== 'playing') return playback.position;
    const elapsed = Math.max(0, (serverNow() - playback.anchor) / 1000);
    return playback.position + elapsed;
  }

  function noteServerNow(stamp) {
    if (hasPing || typeof stamp !== 'number') return;
    clockOffset = stamp - Date.now();
  }

  function seekTo(target) {
    if (seeking) return;
    seeking = true;
    beginApply();
    const release = () => {
      seeking = false;
      seekLockUntil = Date.now() + 700;
      endApply();
    };
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      release();
    };
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = Math.max(0, target);
    } catch {
      video.removeEventListener('seeked', onSeeked);
      release();
      return;
    }
    setTimeout(() => {
      if (!seeking) return;
      video.removeEventListener('seeked', onSeeked);
      release();
    }, 2000);
  }

  function tick() {
    if (!playback || hooks.isScrubbing() || Date.now() < holdUntil) return;
    if (video.readyState < 1) return;

    const target = expected();
    const duration = video.duration;
    const atEnd = Number.isFinite(duration) && duration > 1 && target >= duration - 0.25;
    if (atEnd && playback.status === 'playing') {
      if (video.currentTime < duration - 0.5 && !seeking && Date.now() > seekLockUntil) {
        seekTo(Math.max(0, duration - 0.05));
      }
      if (!endedSent) {
        endedSent = true;
        hooks.onEnded?.(Math.max(0, duration - 0.05));
      }
      hooks.onDrift?.(video.currentTime - target, playback.status);
      return;
    }

    const drift = video.currentTime - target;
    hooks.onDrift?.(drift, playback.status);
    const threshold = hls ? 0.8 : 0.4;

    if (playback.status === 'paused') {
      if (video.playbackRate !== 1) video.playbackRate = 1;
      if (!video.paused) {
        beginApply();
        video.pause();
        endApply();
      }
      if (Math.abs(drift) > 0.25 && !seeking && Date.now() > seekLockUntil) seekTo(target);
      return;
    }

    if (Math.abs(drift) > threshold && !seeking && Date.now() > seekLockUntil) {
      if (video.playbackRate !== 1) video.playbackRate = 1;
      seekTo(target);
    } else if (!seeking && Math.abs(drift) > 0.12) {
      const rate = 1 - Math.max(-0.5, Math.min(0.5, drift)) * 0.08;
      video.playbackRate = Math.max(0.96, Math.min(1.04, rate));
    } else if (video.playbackRate !== 1) {
      video.playbackRate = 1;
    }

    if (video.paused && !seeking && Date.now() > playAttemptUntil) {
      playAttemptUntil = Date.now() + 1500;
      beginApply();
      video.play().catch(() => hooks.onBlocked?.()).finally(endApply);
    }
  }

  function setPlayback(next) {
    if (!next) return;
    if (playback && next.seq < playback.seq) return;
    const seqChanged = !playback || next.seq !== playback.seq;
    if (!seqChanged && Date.now() < holdUntil) return;
    playback = next;
    noteServerNow(next.serverNow);
    if (seqChanged) {
      endedSent = false;
      holdUntil = 0;
    }
    hooks.onState?.(playback);
    tick();
  }

  function start() {
    stop();
    onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    timer = window.setInterval(tick, 250);
    tick();
  }

  function stop() {
    window.clearInterval(timer);
    if (onVisible) document.removeEventListener('visibilitychange', onVisible);
    onVisible = null;
  }

  return {
    setPlayback,
    setClockOffset(offset) {
      hasPing = true;
      clockOffset = offset;
    },
    setHls(value) {
      hls = Boolean(value);
    },
    setHooks(next) {
      hooks = { ...hooks, ...next };
    },
    hold(ms) {
      holdUntil = Date.now() + ms;
    },
    expected,
    start,
    stop,
    tick,
    isApplying: () => applyDepth > 0 || seeking,
    getPlayback: () => playback,
    async unlock() {
      playAttemptUntil = 0;
      beginApply();
      try {
        await video.play();
        return true;
      } catch {
        return false;
      } finally {
        endApply();
      }
    },
  };
}
