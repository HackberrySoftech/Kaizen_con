const COLORS = ['#AA2D7B', '#D81B72', '#D85A9A', '#55355E', '#7C3AED', '#F5B83D', '#F48FB1'];
const FADE_START = 5.5; // seconds
const DURATION = 6.8;
const BURST_GAP = 0.55;

const random = (min, max) => min + Math.random() * (max - min);

const createPieces = (width, height) => {
  const isMobile = width < 700;
  const power = Math.min(1, width / 1400 + 0.25) * (isMobile ? 1.25 : 1);

  return Array.from({ length: isMobile ? 170 : 520 }, (_, i) => {
    const fromLeft = i % 2 === 0;
    const angle = random(isMobile ? 0.95 : 0.6, isMobile ? 1.45 : 1.4);
    const speed = random(900, 3300) * power;
    return {
      x: fromLeft ? -10 : width + 10,
      y: height * 0.88,
      vx: Math.cos(angle) * speed * (fromLeft ? 1 : -1),
      vy: -Math.sin(angle) * speed,
      delay: (i % 3) * BURST_GAP + random(0, 0.15),
      drag: random(1.3, 1.9),
      fall: random(150, 270),
      width: random(6, 11),
      height: random(9, 17),
      phase: random(0, Math.PI * 2),
      spin: random(4, 10),
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      isRound: i % 5 === 0,
    };
  });
};

const drawPiece = (ctx, piece, time, canvasHeight) => {
  const t = time - piece.delay;
  if (t < 0) return;

  // Shot out fast, slowed by air drag, then falling at a steady speed
  const eased = (1 - Math.exp(-piece.drag * t)) / piece.drag;
  const x = piece.x + piece.vx * eased + Math.sin(t * 2.4 + piece.phase) * 14 * Math.min(1, t);
  const y = piece.y + piece.vy * eased + piece.fall * (t - eased);
  if (y > canvasHeight + 30) return;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(piece.phase + t * piece.spin * 0.35);
  ctx.scale(1, Math.cos(t * piece.spin + piece.phase));
  ctx.fillStyle = piece.color;
  if (piece.isRound) {
    ctx.beginPath();
    ctx.arc(0, 0, piece.width * 0.55, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillRect(-piece.width / 2, -piece.height / 2, piece.width, piece.height);
  }
  ctx.restore();
};

/**
 * Shoots confetti from both sides of the screen, then removes itself.
 * In a background tab it waits, because browsers only draw frames for visible tabs.
 *
 * @param {{ delay?: number, onStart?: () => void }} options delay in milliseconds
 * @returns {() => void} stops the animation and removes the canvas
 */
export function launchConfetti({ delay = 0, onStart } = {}) {
  let frame = 0;
  let canvas = null;

  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    canvas?.remove();
  };

  const begin = (startedAt) => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);

    canvas = document.createElement('canvas');
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'countdown-confetti';
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      stop();
      return;
    }
    ctx.scale(ratio, ratio);
    const pieces = createPieces(width, height);
    onStart?.();

    const draw = (now) => {
      const time = (now - startedAt) / 1000;
      if (time >= DURATION) {
        stop();
        return;
      }
      ctx.clearRect(0, 0, width, height);
      pieces.forEach((piece) => drawPiece(ctx, piece, time, height));
      if (time > FADE_START) {
        canvas.style.opacity = String(1 - (time - FADE_START) / (DURATION - FADE_START));
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  };

  const timer = setTimeout(() => {
    frame = requestAnimationFrame(begin);
  }, delay);

  return stop;
}
