(() => {
  'use strict';

  function oval(ctx, x, y, rx, ry, fill, rotation = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function sprout(ctx, time, pose) {
    ctx.save();
    ctx.translate(0.04, -0.81);
    ctx.rotate(Math.sin(time * 2.4 - 0.6) * 0.065 + pose * 0.22);
    ctx.strokeStyle = '#386f48';
    ctx.lineWidth = 0.045;
    ctx.beginPath();
    ctx.moveTo(0, 0.04);
    ctx.quadraticCurveTo(-0.07, -0.18, 0.06, -0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -0.21);
    ctx.bezierCurveTo(-0.21, -0.17, -0.35, -0.29, -0.36, -0.49);
    ctx.bezierCurveTo(-0.12, -0.50, 0.01, -0.42, 0, -0.21);
    ctx.fillStyle = '#64b779';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0.02, -0.27);
    ctx.bezierCurveTo(0.02, -0.54, 0.23, -0.65, 0.44, -0.63);
    ctx.bezierCurveTo(0.41, -0.39, 0.27, -0.25, 0.02, -0.27);
    ctx.fillStyle = '#a5dc76';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function starTail(ctx, time, pose) {
    ctx.save();
    ctx.translate(0.66, 0.35);
    ctx.rotate(Math.sin(time * 2.4 - 0.8) * 0.095 - pose * 0.17);
    ctx.beginPath();
    ctx.moveTo(0, 0.12);
    ctx.bezierCurveTo(0.19, 0.34, 0.42, 0.22, 0.46, -0.05);
    ctx.strokeStyle = '#9d7246';
    ctx.lineWidth = 0.10;
    ctx.stroke();
    ctx.strokeStyle = '#ffe293';
    ctx.lineWidth = 0.046;
    ctx.stroke();
    ctx.translate(0.48, -0.12);
    ctx.rotate(0.18);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5 - Math.PI / 2;
      const radius = i % 2 === 0 ? 0.27 : 0.155;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffdc67';
    ctx.strokeStyle = '#a87840';
    ctx.lineWidth = 0.04;
    ctx.fill();
    ctx.stroke();
    oval(ctx, -0.045, -0.065, 0.075, 0.035, '#fff3b0', -0.6);
    ctx.restore();
  }

  function draw(ctx, { x = 0, y = 0, size = 32, color = '#ffab87', snacks = 0, pose = 0, time = 0 } = {}) {
    if (!(size > 0)) return;
    const strength = Math.max(0, Math.min(1, pose));
    const breath = Math.sin(time * 2.4);
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.scale(size, size);
      ctx.translate(0, -0.016 * breath - 0.040 * strength);
      ctx.scale(1 - 0.012 * breath - 0.065 * strength, 1 + 0.016 * breath + 0.095 * strength);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (snacks >= 3) starTail(ctx, time, strength);
      for (const side of [-1, 1]) {
        oval(ctx, side * 0.46, 0.74, 0.22, 0.14, '#514458', side * 0.12);
        oval(ctx, side * 0.46, 0.72, 0.19, 0.11, color, side * 0.12);
      }
      if (snacks >= 1) sprout(ctx, time, strength);

      // A wide base and slightly narrower crown give the body a soft mochi silhouette.
      ctx.beginPath();
      ctx.moveTo(0, -0.89);
      ctx.bezierCurveTo(0.59, -0.90, 0.93, -0.43, 0.96, 0.07);
      ctx.bezierCurveTo(1.00, 0.52, 0.70, 0.77, 0.26, 0.80);
      ctx.bezierCurveTo(-0.48, 0.89, -0.99, 0.65, -0.96, 0.13);
      ctx.bezierCurveTo(-0.94, -0.40, -0.62, -0.87, 0, -0.89);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      const glaze = ctx.createLinearGradient(-0.2, -0.84, 0.35, 0.80);
      glaze.addColorStop(0, 'rgba(255,255,255,0.48)');
      glaze.addColorStop(0.55, 'rgba(255,255,255,0)');
      glaze.addColorStop(1, 'rgba(82,52,91,0.18)');
      ctx.fillStyle = glaze;
      ctx.fill();
      ctx.lineWidth = 0.041;
      ctx.strokeStyle = '#514458';
      ctx.stroke();
      oval(ctx, -0.42, -0.54, 0.18, 0.065, 'rgba(255,255,255,0.64)', -0.52);
      oval(ctx, -0.17, -0.66, 0.047, 0.032, 'rgba(255,255,255,0.64)', -0.15);

      const blinkPhase = (time + 0.43) % 4.7;
      const blink = Math.abs(blinkPhase - 3.3) < 0.095;
      const faceInk = '#40364c';
      for (const side of [-1, 1]) {
        const eyeX = side * 0.27;
        oval(ctx, side * 0.45, 0.21, 0.14, 0.071, 'rgba(238,111,132,0.56)', side * 0.13);
        if (blink) {
          ctx.beginPath();
          ctx.moveTo(eyeX - 0.055, 0.055);
          ctx.quadraticCurveTo(eyeX, 0.085, eyeX + 0.055, 0.05);
          ctx.lineWidth = 0.044;
          ctx.strokeStyle = faceInk;
          ctx.stroke();
        } else {
          oval(ctx, eyeX, 0.035, 0.065, 0.090, faceInk);
          oval(ctx, eyeX - 0.014, 0.004, 0.019, 0.023, '#fffdf5');
        }
        ctx.beginPath();
        ctx.moveTo(side * 0.80, 0.36 - 0.15 * strength);
        ctx.quadraticCurveTo(side * 0.72, 0.44 - 0.14 * strength, side * 0.65, 0.40 - 0.19 * strength);
        ctx.strokeStyle = 'rgba(84,57,78,0.48)';
        ctx.lineWidth = 0.035;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-0.095, 0.18);
      ctx.quadraticCurveTo(0, 0.32 + strength * 0.03, 0.095, 0.18);
      ctx.strokeStyle = faceInk;
      ctx.lineWidth = 0.040;
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  window.DongleArt = { draw };
})();
