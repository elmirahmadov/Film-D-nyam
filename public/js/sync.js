// The server clock is the only timeline. Small gaps are eased with playback
// speed. A hard seek only happens when someone is genuinely far behind,
// because seeking a Bunny file every second makes the picture jump.
export function planCorrection({
  drift,
  status,
  acceptedError = 0,
  canSeek = false,
  seekable = false,
  giveUp = false,
}) {
  const extra = drift - acceptedError;
  const gap = Math.abs(extra);
  const allowSeek = canSeek && seekable && !giveUp;
  if (status !== 'playing') {
    return { rate: 1, seek: allowSeek && gap > 5 };
  }
  if (allowSeek && gap > 4) return { rate: 1, seek: true };
  if (gap < 0.35) return { rate: 1, seek: false };
  return { rate: extra > 0 ? 0.995 : 1.005, seek: false };
}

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
  let acceptedError = 0;
  let seekFailures = 0;
  let giveUp = false;
  let roughClockSet = false;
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
    if (hasPing || roughClockSet || typeof stamp !== 'number') return;
    clockOffset = stamp - Date.now();
    roughClockSet = true;
  }

  function setRate(rate) {
    if (Math.abs(video.playbackRate - rate) < 0.005) return;
    video.playbackRate = rate;
  }

  function timeIsSeekable(time) {
    if (!Number.isFinite(time) || time < 0) return false;
    const ranges = video.seekable;
    if (!ranges || ranges.length === 0) return false;
    for (let i = 0; i < ranges.length; i += 1) {
      const start = ranges.start(i);
      const end = ranges.end(i);
      if (end - start < 1) continue;
      if (time >= start && time <= end + 0.25) return true;
    }
    return false;
  }

  function seekTo(target) {
    if (seeking || giveUp || !timeIsSeekable(target)) return;
    const before = video.currentTime;
    seeking = true;
    beginApply();
    let settled = false;
    const finish = (landed) => {
      if (settled) return;
      settled = true;
      seeking = false;
      const missed = !Number.isFinite(landed) || Math.abs(landed) > 2 || Math.abs(video.currentTime - before) < 0.35;
      if (missed && Math.abs(target - before) > 2) {
        seekFailures += 1;
        acceptedError = Number.isFinite(landed) ? landed : before - target;
        seekLockUntil = Date.now() + 8000;
        if (seekFailures >= 2) giveUp = true;
      } else {
        seekFailures = 0;
        acceptedError = 0;
        seekLockUntil = Date.now() + 2500;
      }
      endApply();
    };
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      finish(video.currentTime - expected());
    };
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = Math.max(0, target);
    } catch {
      video.removeEventListener('seeked', onSeeked);
      finish(video.currentTime - expected());
      return;
    }
    setTimeout(() => {
      if (!seeking) return;
      video.removeEventListener('seeked', onSeeked);
      finish(video.currentTime - expected());
    }, 2000);
  }

  function tick() {
    if (!playback || hooks.isScrubbing() || Date.now() < holdUntil) return;
    if (video.readyState < 1) return;

    const target = expected();
    const duration = video.duration;
    const atEnd = Number.isFinite(duration) && duration > 60 && target >= duration - 0.4;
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
    const plan = planCorrection({
      drift,
      status: playback.status,
      acceptedError,
      canSeek: !seeking && Date.now() > seekLockUntil,
      seekable: timeIsSeekable(target),
      giveUp,
    });
    hooks.onDrift?.(drift - acceptedError, playback.status);

    if (playback.status === 'paused') {
      setRate(1);
      if (!video.paused) {
        beginApply();
        video.pause();
        endApply();
      }
      if (plan.seek) seekTo(target);
      return;
    }

    if (plan.seek) {
      setRate(1);
      seekTo(target);
    } else if (!seeking) {
      setRate(plan.rate);
    }

    if (video.ended || seeking || Date.now() < playAttemptUntil) return;
    if (video.paused) {
      playAttemptUntil = Date.now() + 3000;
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
      acceptedError = 0;
      seekFailures = 0;
      giveUp = false;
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
    timer = window.setInterval(tick, 500);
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
      if (!Number.isFinite(offset)) return;
      if (!hasPing) {
        clockOffset = offset;
        hasPing = true;
        return;
      }
      const delta = offset - clockOffset;
      if (Math.abs(delta) > 1000) return;
      clockOffset += delta * 0.2;
    },
    setHls() {},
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
