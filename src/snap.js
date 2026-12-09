// Listens for a finger snap (or clap): a sudden, sharp, high-pitched spike.
// The audio is only measured, never recorded or sent anywhere.
export async function listenForSnaps(onSnap) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const audio = new AudioContext();
  await audio.resume();
  const filter = new BiquadFilterNode(audio, { type: "highpass", frequency: 1800 });
  const analyser = new AnalyserNode(audio, { fftSize: 2048 });
  // Keep hold of the source, or the browser may quietly throw it away.
  const source = audio.createMediaStreamSource(stream);
  source.connect(filter).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let quiet = 0.01, last = 0;

  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    let peak = 0;
    for (const v of samples) peak = Math.max(peak, Math.abs(v));
    const now = performance.now();
    if (peak > Math.max(0.12, quiet * 5) && now - last > 800) {
      last = now;
      onSnap();
    }
    quiet = quiet * 0.95 + Math.min(peak, 0.2) * 0.05; // follows the room noise
  }, 20);

  return () => {
    clearInterval(timer);
    source.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    audio.close();
  };
}
