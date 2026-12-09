import { createScene } from "./scene.js";
import { listenForSnaps } from "./snap.js";

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);
const ui = {
  format: $("format"), name: $("name"), palette: $("palette"), intro: $("intro"),
  auto: $("auto"), snap: $("snap"), mic: $("mic"), link: $("link"), qr: $("qr"),
  replay: $("replay"), fullscreen: $("fullscreen"), record: $("record"), status: $("status"),
};
const RECORD_SECONDS = 30;

let scene;
let start = performance.now();
let manual = false;    // true while a script is rendering exact frames
let pointer = null;    // live cursor position, in canvas pixels
let recorder = null;
let drag = null;       // set while the mouse button is held
let yaw = 0;           // extra spin from dragging
let stopMic = null;

const now = () => (performance.now() - start) / 1000;

function build() {
  const [width, height] = ui.format.value.split("x").map(Number);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  scene = createScene({ width, height, name: ui.name.value.trim(), palette: ui.palette.value, intro: ui.intro.checked, auto: ui.auto.checked, link: ui.link.value.trim() || undefined });
  scene.setCursor(() => pointer, () => yaw);
  pointer = null;
  yaw = 0;
  manual = false;
  start = performance.now();
}

function frame() {
  if (!manual) scene.draw(ctx, now(), { pointer: !!recorder });
  requestAnimationFrame(frame);
}

// ---------- Mouse / touch ----------
// The canvas is letterboxed in full screen (object-fit: contain), so map carefully.
function toCanvas(e) {
  const r = canvas.getBoundingClientRect();
  const s = Math.min(r.width / canvas.width, r.height / canvas.height);
  return {
    x: (e.clientX - r.left - (r.width - canvas.width * s) / 2) / s,
    y: (e.clientY - r.top - (r.height - canvas.height * s) / 2) / s,
  };
}
function snap() {
  if (!manual) scene.next(now());
}

// Move = sparkles. Drag = spin the tree. Click = same as a snap.
canvas.addEventListener("pointerdown", (e) => {
  drag = { x: e.clientX, moved: 0 };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (manual) return;
  const p = toCanvas(e);
  if (drag) {
    const dx = e.clientX - drag.x;
    drag.x = e.clientX;
    drag.moved += Math.abs(dx);
    yaw -= dx * 0.008;
  }
  scene.trail(pointer, p, now());
  pointer = p;
});
canvas.addEventListener("pointerup", () => {
  if (drag && drag.moved < 6) snap();
  drag = null;
});
for (const type of ["pointerleave", "pointercancel"]) {
  canvas.addEventListener(type, () => {
    pointer = null;
    drag = null;
  });
}

async function toggleMic() {
  if (stopMic) {
    stopMic();
    stopMic = null;
  } else {
    try {
      stopMic = await listenForSnaps(snap);
    } catch (err) {
      ui.status.textContent = "Microphone blocked: use Space instead";
      return;
    }
  }
  ui.mic.textContent = stopMic ? "Snap mic: on (M)" : "Snap mic: off (M)";
  ui.status.textContent = stopMic ? "Listening for snaps" : "";
}

// ---------- Controls ----------
async function goFullscreen() {
  try {
    await canvas.requestFullscreen();
  } catch (err) {
    ui.status.textContent = "Full screen blocked: " + err.message;
    return;
  }
  build(); // restart so you can film from the very first frame
}

function stopRecording() {
  if (recorder?.state === "recording") recorder.stop();
}

function record() {
  if (recorder) return stopRecording();
  build();
  // H.264 MP4 first: it is the format phones and Instagram handle best.
  const type = ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1", "video/mp4", "video/webm"]
    .find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 12_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(chunks, { type }));
    a.download = `ascii-christmas.${type.includes("mp4") ? "mp4" : "webm"}`;
    a.click();
    clearTimeout(timer);
    recorder = null;
    ui.record.textContent = "Record video";
    ui.status.textContent = "Saved ✓";
  };
  const timer = setTimeout(stopRecording, RECORD_SECONDS * 1000);
  recorder = rec;
  rec.start();
  ui.record.textContent = "Stop & save";
  ui.status.textContent = "Recording… snap to build the tree";
}

ui.replay.addEventListener("click", build);
ui.snap.addEventListener("click", snap);
ui.qr.addEventListener("click", () => !manual && scene.toggleQR(now()));
ui.mic.addEventListener("click", toggleMic);
ui.fullscreen.addEventListener("click", goFullscreen);
ui.record.addEventListener("click", record);
for (const el of [ui.format, ui.name, ui.palette, ui.intro, ui.auto, ui.link]) el.addEventListener("change", build);

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; // keep Cmd+R, Cmd+F
  if (e.target === ui.name || e.target === ui.link || e.target.tagName === "SELECT") {
    if (e.key === "Enter") e.target.blur();
    return;
  }
  const key = e.key.toLowerCase();
  if (key === "f") goFullscreen();
  if (key === "m") toggleMic();
  if (key === "q" && !manual) scene.toggleQR(now());
  if (key === "p") {
    ui.palette.selectedIndex = (ui.palette.selectedIndex + 1) % ui.palette.options.length;
    build();
  }
  if (key === "r") build();
  if (key === " ") {
    e.preventDefault(); // stops space from also "clicking" a focused button
    if (!e.repeat) snap();
  }
});
window.addEventListener("keyup", (e) => e.key === " " && e.target !== ui.name && e.target !== ui.link && e.preventDefault());

// ---------- For scripts (Playwright + ffmpeg) ----------
window.app = {
  set({ format, name, palette, intro, auto, link } = {}) {
    if (format) ui.format.value = format;
    if (name !== undefined) ui.name.value = name;
    if (palette) ui.palette.value = palette;
    if (intro !== undefined) ui.intro.checked = intro;
    if (auto !== undefined) ui.auto.checked = auto;
    if (link !== undefined) ui.link.value = link;
    build();
    manual = true;
  },
  setQR(times) {
    manual = true;
    scene.setQR(times);
  },
  setCursorPath(path) {
    manual = true;
    scene.setPath(path);
  },
  renderAt(t, { pointer: showPointer = true } = {}) {
    manual = true;
    scene.draw(ctx, t, { pointer: showPointer });
  },
  replay: build,
};

build();
requestAnimationFrame(frame);
