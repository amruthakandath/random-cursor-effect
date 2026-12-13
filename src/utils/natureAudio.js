const TRACKS = {
  day: "/sounds/day.mp3",
  dawn: "/dawn.mp3",
  night: "/sounds/night.mp3",
};

const LEVEL = 0.55;
const FADE = 1.35;

function clipFor(id) {
  if (id === "day") {
    const existing = document.getElementById("meadow-day");
    if (existing) return existing;
  }
  const audio = new Audio(TRACKS[id]);
  audio.preload = "auto";
  return audio;
}

export function createNature() {
  const clips = {};
  let toId = null;
  let fromId = null;
  let fade = 1;
  let enabled = true;
  let alive = true;
  let last = performance.now();
  let unlock = null;

  const clearUnlock = () => {
    if (!unlock) return;
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
    unlock = null;
  };

  const clip = (id) => {
    if (!TRACKS[id]) return null;
    if (!clips[id]) {
      const audio = clipFor(id);
      audio.loop = true;
      audio.autoplay = true;
      audio.playsInline = true;
      audio.volume = 0;
      clips[id] = audio;
    }
    return clips[id];
  };

  const play = (audio) => {
    if (!audio.paused) return;
    const now = performance.now();
    if (audio.nextTry && now < audio.nextTry) return;
    audio.nextTry = now + 500;
    audio.play().then(() => {
      audio.nextTry = 0;
      clearUnlock();
    }).catch(() => {
      if (!enabled || unlock) return;
      unlock = () => {
        clearUnlock();
        if (!toId) return;
        const audio = clip(toId);
        audio.nextTry = 0;
        play(audio);
      };
      window.addEventListener("pointerdown", unlock);
      window.addEventListener("keydown", unlock);
    });
  };

  const retarget = (id) => {
    const next = TRACKS[id] ? id : null;
    if (next === toId) return;
    fromId = toId;
    toId = next;
    fade = 0;
  };

  const tick = (now) => {
    if (!alive) return;
    const delta = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (fade < 1) fade = Math.min(1, fade + delta / FADE);

    for (const id of Object.keys(TRACKS)) {
      const audio = clips[id];
      if (!audio) continue;
      let level = 0;
      if (enabled && id === toId) level = LEVEL * fade;
      if (enabled && id === fromId) level = LEVEL * (1 - fade);
      if (level <= 0.004) {
        audio.volume = 0;
        if (!audio.paused) audio.pause();
      } else {
        audio.volume = level;
        play(audio);
      }
    }
    window.requestAnimationFrame(tick);
  };

  window.requestAnimationFrame(tick);

  return {
    start(id) {
      enabled = true;
      retarget(id || "day");
      if (toId) play(clip(toId));
    },
    setMood(id) {
      if (!enabled) {
        toId = TRACKS[id] ? id : null;
        fromId = null;
        fade = 1;
        return;
      }
      retarget(id || "day");
      if (fromId && TRACKS[fromId]) clip(fromId);
      if (toId) play(clip(toId));
    },
    setEnabled(on) {
      enabled = Boolean(on);
      if (!enabled) clearUnlock();
      if (enabled && toId) play(clip(toId));
    },
    stop() {
      alive = false;
      enabled = false;
      clearUnlock();
      Object.values(clips).forEach((audio) => {
        audio.pause();
      });
    },
  };
}

if (window.__meadowNature) window.__meadowNature.stop();
export const nature = createNature();
window.__meadowNature = nature;
