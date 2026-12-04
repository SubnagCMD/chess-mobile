let context;
const samples = new Map();
const impacts = {
  move: [[0, 0.75, 1]],
  capture: [
    [0, 0.57, 1.22],
    [0.035, 0.84, 0.78],
  ],
  check: [[0, 0.82, 1.12]],
  mate: [
    [0, 0.84, 0.8],
    [0.1, 0.55, 0.65],
  ],
  brilliant: [
    [0, 0.56, 1.05],
    [0.075, 0.48, 1.3],
  ],
};

function wood(pitch) {
  if (samples.has(pitch)) return samples.get(pitch);
  const rate = context.sampleRate;
  const sample = context.createBuffer(1, Math.ceil(rate * 0.12), rate);
  const data = sample.getChannelData(0);
  let filteredNoise = 0;
  for (let frame = 0; frame < data.length; frame++) {
    const t = frame / rate;
    filteredNoise = 0.55 * filteredNoise + 0.45 * (Math.random() * 2 - 1);
    const ring =
      Math.sin(2 * Math.PI * 330 * pitch * t) * Math.exp(-t * 145) +
      0.42 * Math.sin(2 * Math.PI * 930 * pitch * t) * Math.exp(-t * 220);
    data[frame] =
      Math.min(1, t * 2200) *
      (0.45 * ring + 0.6 * filteredNoise * Math.exp(-t * 320));
  }
  samples.set(pitch, sample);
  return sample;
}

export function unlockSound() {
  try {
    context ??= new (window.AudioContext || window.webkitAudioContext)();
    if (context.state !== 'running') context.resume().catch(() => {});
  } catch {
    // Audio is optional on devices that do not expose Web Audio.
  }
}

export function sound(kind) {
  if (!context) return;
  for (const [delay, volume, pitch] of impacts[kind]) {
    const source = context.createBufferSource();
    const gain = context.createGain();
    gain.gain.value = volume;
    source.buffer = wood(pitch);
    source.connect(gain).connect(context.destination);
    source.start(context.currentTime + delay);
  }
}
