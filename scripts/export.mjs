// Renders an MP4 frame by frame. Start `npm run dev` first, then:
//   npm i --no-save playwright && npx playwright install chromium
//   npm run export                      (16:9)
//   npm run export -- 1080x1920         (9:16, add a name at the end if you like)
// Needs ffmpeg on your PATH.
import { chromium } from "playwright";
import { spawn } from "node:child_process";

const [format = "1920x1080", name = ""] = process.argv.slice(2);
const URL_ = process.env.URL || "http://localhost:5173";
const FROM = Number(process.env.FROM || 0);
const TQR = Number(process.env.QR_AT || 16.5); // the tree turns into the QR code here
const TO = Number(process.env.TO || 23);
const LINK = process.env.LINK; // optional: QR link
const FPS = 30;
const OUT = process.env.OUT || `ascii-christmas-${format}.mp4`;
const [W, H] = format.split("x").map(Number);

// The tree builds itself, then a cursor sweeps across it from t = 11s to 16s.
const path = [];
for (let i = 0; i <= 220; i++) {
  const u = i / 220;
  path.push([
    11 + u * 5,
    W / 2 + Math.sin(u * Math.PI * 4) * Math.min(W * 0.36, H * 0.3),
    H * (0.18 + 0.52 * u),
  ]);
}

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage();
await page.goto(URL_);
await page.waitForFunction(() => window.app);
await page.evaluate(([format, name, path, tqr, link]) => {
  window.app.set({ format, name, auto: true, intro: false, link });
  window.app.setCursorPath(path);
  window.app.setQR([tqr]);
}, [format, name, path, TQR, LINK]);

const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", OUT], { stdio: ["pipe", "inherit", "inherit"] });

for (let f = Math.round(FROM * FPS); f < TO * FPS; f++) {
  const data = await page.evaluate((t) => {
    window.app.renderAt(t);
    return document.getElementById("canvas").toDataURL("image/jpeg", 0.95).split(",")[1];
  }, f / FPS);
  if (!ffmpeg.stdin.write(Buffer.from(data, "base64"))) await new Promise((r) => ffmpeg.stdin.once("drain", r));
}
ffmpeg.stdin.end();
await new Promise((r) => ffmpeg.on("close", r));
await browser.close();
console.log("Saved", OUT);
