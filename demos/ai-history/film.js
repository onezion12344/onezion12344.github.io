// The unenhanced page keeps the native player, default captions and transcript.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const video = byId('video');
  const player = byId('player');
  const play = byId('toggle');
  const cover = byId('start');
  const time = byId('time');
  const seek = byId('seek');
  const duration = player.querySelector('.duration');
  // The authored range is available even before the first media request.
  const previewSeconds = Number(seek.max);
  const sound = byId('sound');
  const cc = byId('captions');
  const full = byId('fullscreen');
  const status = byId('status');
  const error = byId('video-error');
  const track = video.querySelector('track');
  const scenes = Array.from(document.querySelectorAll('[data-start]'));
  const sources = video.querySelectorAll('source');
  let pendingTime = null;
  let currentScene = null;

  function label(button, text) {
    button.setAttribute('aria-label', text);
    button.title = text;
  }

  function fail() {
    video.pause();
    status.textContent = '';
    error.hidden = false;
    cover.hidden = true;
    pendingTime = null;
    showPlaying(false);
  }
  // A rejected MP4 is not a terminal error: let the browser try WebM.
  sources[sources.length - 1].addEventListener('error', fail);
  video.addEventListener('error', fail);
  error.querySelector('a[href="#transcript"]').addEventListener('click', () => {
    byId('transcript').open = true;
  });

  function captionError() {
    byId('cc-error').hidden = false;
    byId('caption-info').textContent = 'Transcript available';
    cc.setAttribute('aria-pressed', 'false');
    cc.disabled = true;
  }
  track.addEventListener('error', captionError);
  if (!track.track || !video.canPlayType) return;
  if (track.readyState === HTMLTrackElement.ERROR) captionError();

  function showPlaying(playing) {
    play.classList.toggle('playing', playing);
    label(play, playing ? 'Pause' : 'Play');
    if (playing && !cover.hidden) {
      if (document.activeElement === cover) video.focus({preventScroll: true});
      cover.hidden = true;
    }
  }

  function start(at) {
    if (!error.hidden) {
      error.hidden = true;
      video.load();
    }
    if (at !== undefined) {
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) video.currentTime = at;
      else pendingTime = at;
    }
    const result = video.play();
    if (result) result.catch(reason => {
      // Pausing or seeking before a frame arrives cancels an in-flight play.
      if (reason.name !== 'AbortError') fail();
    });
  }
  function toggle() {
    if (video.paused || !error.hidden) start();
    else video.pause();
  }
  function clock(seconds) {
    const whole = Math.floor(seconds);
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  }
  function showTime(now) {
    const text = clock(now);
    time.dateTime = 'PT' + Math.floor(now) + 'S';
    time.textContent = text;
    seek.value = now;
    seek.setAttribute('aria-valuetext', text + ' of ' + duration.textContent);
    const active = scenes.filter(scene => Number(scene.dataset.start) <= now).pop();
    if (currentScene !== active) {
      if (currentScene) currentScene.removeAttribute('aria-current');
      if (active) active.setAttribute('aria-current', 'time');
      currentScene = active;
    }
  }

  function syncDuration() {
    // A fallback encode can have a slightly different final timestamp.
    const seconds = Number.isFinite(video.duration) && video.duration > 0
      ? video.duration : previewSeconds;
    seek.max = seconds;
    duration.textContent = clock(seconds);
    showTime(pendingTime ?? video.currentTime);
  }
  video.addEventListener('durationchange', syncDuration);
  video.addEventListener('loadedmetadata', () => {
    byId('format').textContent = video.videoHeight + 'p ' +
      (/\.webm(?:[?#]|$)/i.test(video.currentSrc) ? 'WebM' : 'MP4');
    if (pendingTime !== null) {
      video.currentTime = pendingTime;
      pendingTime = null;
    }
    syncDuration();
  });
  video.addEventListener('timeupdate', () => showTime(pendingTime ?? video.currentTime));
  video.addEventListener('play', () => showPlaying(true));
  video.addEventListener('waiting', () => {
    if (error.hidden && !video.paused) status.textContent = 'Loading film…';
  });
  video.addEventListener('playing', () => {
    status.textContent = '';
    error.hidden = true;
  });
  video.addEventListener('pause', () => {
    status.textContent = '';
    showPlaying(false);
  });
  video.addEventListener('keydown', event => {
    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault();
      toggle();
    }
  });
  play.addEventListener('click', toggle);
  cover.addEventListener('click', () => start());
  video.addEventListener('click', toggle);
  byId('retry').addEventListener('click', () => {
    play.focus({ preventScroll: true });
    start(0);
  });

  seek.addEventListener('input', () => {
    const at = Number(seek.value);
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) video.currentTime = at;
    else pendingTime = at;
    showTime(at);
  });
  player.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = Number(seek.value) + (event.key === 'ArrowRight' ? 5 : -5);
      seek.value = Math.max(0, Math.min(next, Number(seek.max)));
      seek.dispatchEvent(new Event('input'));
    } else if (event.code === 'Space' && event.target === seek) {
      event.preventDefault();
      toggle();
    } else if (event.key === 'Escape' && document.fullscreenElement === player) {
      full.click();
    }
  });
  scenes.forEach(scene => {
    scene.disabled = false;
    scene.addEventListener('click', () => {
      start(Number(scene.dataset.start));
      // Keep the picture in view on phones without starting a scroll animation.
      player.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      if (document.activeElement === scene && scene.getBoundingClientRect().bottom > innerHeight) {
        play.focus({ preventScroll: true });
      }
    });
  });
  byId('chapters-title').textContent = 'Play a scene';

  sound.addEventListener('click', () => { video.muted = !video.muted; });
  video.addEventListener('volumechange', () => {
    sound.classList.toggle('muted', video.muted);
    label(sound, video.muted ? 'Unmute' : 'Mute');
  });
  track.track.mode = 'showing';
  cc.addEventListener('click', () => {
    const enabled = track.track.mode !== 'showing';
    track.track.mode = enabled ? 'showing' : 'disabled';
    cc.setAttribute('aria-pressed', String(enabled));
  });

  if (document.fullscreenEnabled && player.requestFullscreen) {
    full.hidden = false;
    full.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement === player) await document.exitFullscreen();
        else await player.requestFullscreen();
      } catch {
        status.textContent = 'Fullscreen is unavailable.';
      }
    });
    document.addEventListener('fullscreenchange', () => {
      label(full, document.fullscreenElement === player ? 'Exit fullscreen' : 'Enter fullscreen');
    });
  } else if (video.webkitEnterFullscreen) {
    full.hidden = false;
    full.addEventListener('click', () => {
      if (video.readyState) video.webkitEnterFullscreen();
      else status.textContent = 'Play the film before entering fullscreen.';
    });
  }

  video.controls = false;
  player.querySelector('.controls').hidden = false;
  cover.hidden = !error.hidden;
  // Only a real error is a failure. With preload=none the network state can be
  // IDLE before Play and is not evidence that the sources are unusable.
  if (video.error) fail();
})();
