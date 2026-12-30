// High-detail offscreen cached procedural blade sprite generator (up to 192px)

const spriteCache = new Map();

export function getBladeSprite(blade, size = 192) {
  const key = `${blade.id}:${size}`;
  if (spriteCache.has(key)) return spriteCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.44;
  const { primary, secondary, core, accent, metal } = blade.colors;

  ctx.save();
  ctx.translate(cx, cy);

  // Outer shadow ring
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fill();

  // Outer metallic fusion wheel base
  const wheelGrad = ctx.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.08, 0, 0, r);
  wheelGrad.addColorStop(0, '#FFFFFF');
  wheelGrad.addColorStop(0.28, metal);
  wheelGrad.addColorStop(0.7, secondary);
  wheelGrad.addColorStop(1, '#111215');
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.87, 0, Math.PI * 2);
  ctx.fillStyle = wheelGrad;
  ctx.fill();

  // Distinct outer contact blades for all 10 archetypes
  const count = blade.blades || 6;
  for (let i = 0; i < count; i++) {
    ctx.save();
    ctx.rotate((i / count) * Math.PI * 2);
    ctx.beginPath();

    switch (blade.shape) {
      case 'wings':
        ctx.moveTo(r * 0.42, -r * 0.16);
        ctx.quadraticCurveTo(r * 0.92, -r * 0.36, r * 1.04, r * 0.06);
        ctx.lineTo(r * 0.72, r * 0.24);
        ctx.closePath();
        break;
      case 'shield':
        ctx.roundRect(r * 0.54, -r * 0.25, r * 0.42, r * 0.5, r * 0.12);
        break;
      case 'spiral':
        ctx.moveTo(r * 0.44, -r * 0.26);
        ctx.bezierCurveTo(r * 0.82, -r * 0.44, r * 1.06, -r * 0.02, r * 0.9, r * 0.26);
        ctx.lineTo(r * 0.52, r * 0.16);
        ctx.closePath();
        break;
      case 'flame':
        ctx.moveTo(r * 0.44, -r * 0.22);
        ctx.quadraticCurveTo(r * 1.08, -r * 0.12, r * 0.96, r * 0.26);
        ctx.quadraticCurveTo(r * 0.72, r * 0.08, r * 0.44, r * 0.18);
        ctx.closePath();
        break;
      case 'crown':
        ctx.moveTo(r * 0.48, -r * 0.24);
        ctx.lineTo(r * 0.98, -r * 0.16);
        ctx.lineTo(r * 0.84, 0);
        ctx.lineTo(r * 0.98, r * 0.16);
        ctx.lineTo(r * 0.48, r * 0.24);
        ctx.closePath();
        break;
      case 'scythe':
        ctx.moveTo(r * 0.4, -r * 0.1);
        ctx.quadraticCurveTo(r * 1.1, -r * 0.54, r * 1.0, r * 0.14);
        ctx.lineTo(r * 0.68, r * 0.05);
        ctx.closePath();
        break;
      case 'tusk':
        ctx.moveTo(r * 0.46, -r * 0.28);
        ctx.quadraticCurveTo(r * 0.98, -r * 0.24, r * 1.02, r * 0.04);
        ctx.lineTo(r * 0.88, r * 0.28);
        ctx.lineTo(r * 0.46, r * 0.2);
        ctx.closePath();
        break;
      case 'fang':
        ctx.moveTo(r * 0.42, -r * 0.34);
        ctx.lineTo(r * 1.06, 0);
        ctx.lineTo(r * 0.46, r * 0.3);
        ctx.closePath();
        break;
      case 'feather':
        ctx.moveTo(r * 0.44, -r * 0.12);
        ctx.quadraticCurveTo(r * 1.04, -r * 0.3, r * 1.04, r * 0.02);
        ctx.quadraticCurveTo(r * 0.78, r * 0.2, r * 0.48, r * 0.12);
        ctx.closePath();
        break;
      default:
        ctx.moveTo(r * 0.46, -r * 0.22);
        ctx.lineTo(r * 1.0, -r * 0.14);
        ctx.quadraticCurveTo(r * 1.04, r * 0.14, r * 0.9, r * 0.22);
        ctx.lineTo(r * 0.46, r * 0.18);
        ctx.closePath();
        break;
    }

    const bladeGrad = ctx.createLinearGradient(r * 0.4, -r * 0.25, r * 1.0, r * 0.25);
    bladeGrad.addColorStop(0, i % 2 === 0 ? primary : '#FFFFFF');
    bladeGrad.addColorStop(0.55, i % 2 === 0 ? primary : metal);
    bladeGrad.addColorStop(1, secondary);
    ctx.fillStyle = bladeGrad;
    ctx.fill();
    ctx.lineWidth = Math.max(1.8, size * 0.016);
    ctx.strokeStyle = secondary;
    ctx.stroke();

    // Accent edge rivet
    ctx.beginPath();
    ctx.arc(r * 0.74, 0, r * 0.072, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.lineWidth = Math.max(1, size * 0.008);
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.restore();
  }

  // Inner metallic energy ring
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
  ctx.fillStyle = secondary;
  ctx.fill();
  ctx.lineWidth = Math.max(2.5, size * 0.022);
  ctx.strokeStyle = primary;
  ctx.stroke();

  // Energy ring directional chevrons
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate((i / 3) * Math.PI * 2 + 0.4);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.47, -0.45, 0.45);
    ctx.lineWidth = Math.max(2.8, size * 0.032);
    ctx.lineCap = 'round';
    ctx.strokeStyle = core;
    ctx.stroke();
    ctx.restore();
  }

  // Face bolt hexagonal housing
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * r * 0.34;
    const y = Math.sin(a) * r * 0.34;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#18181B';
  ctx.fill();

  // Face bolt core gem
  const coreGrad = ctx.createRadialGradient(-r * 0.08, -r * 0.09, r * 0.03, 0, 0, r * 0.28);
  coreGrad.addColorStop(0, '#FFFFFF');
  coreGrad.addColorStop(0.5, core);
  coreGrad.addColorStop(1, accent);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.27, 0, Math.PI * 2);
  ctx.fillStyle = coreGrad;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, size * 0.015);
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // Inner original geometric emblem unique to each top archetype
  ctx.save();
  ctx.fillStyle = secondary;
  ctx.strokeStyle = '#111215';
  ctx.lineWidth = Math.max(1.2, size * 0.012);
  ctx.beginPath();
  if (blade.shape === 'shield' || blade.shape === 'tusk') {
    // Fortress diamond/crest
    ctx.moveTo(0, -r * 0.17);
    ctx.lineTo(r * 0.14, -r * 0.04);
    ctx.lineTo(r * 0.09, r * 0.14);
    ctx.lineTo(0, r * 0.19);
    ctx.lineTo(-r * 0.09, r * 0.14);
    ctx.lineTo(-r * 0.14, -r * 0.04);
  } else if (blade.shape === 'spiral' || blade.shape === 'helix') {
    // Clean twin-arc vortex mark
    ctx.arc(0, 0, r * 0.13, 0, Math.PI * 2);
  } else if (blade.shape === 'fang' || blade.shape === 'scythe') {
    // Tri-blade chevron crest
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
      ctx.lineTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
      ctx.lineTo(Math.cos(a + Math.PI / 3) * r * 0.06, Math.sin(a + Math.PI / 3) * r * 0.06);
    }
  } else if (blade.shape === 'crown') {
    // Symmetrical relic crown
    ctx.moveTo(-r * 0.14, r * 0.12);
    ctx.lineTo(-r * 0.14, -r * 0.1);
    ctx.lineTo(-r * 0.05, r * 0.01);
    ctx.lineTo(0, -r * 0.15);
    ctx.lineTo(r * 0.05, r * 0.01);
    ctx.lineTo(r * 0.14, -r * 0.1);
    ctx.lineTo(r * 0.14, r * 0.12);
  } else {
    // 4- or 6-point bold arcade star
    const pts = blade.shape === 'wings' || blade.shape === 'feather' ? 4 : 6;
    for (let i = 0; i < pts * 2; i++) {
      const a = (i / (pts * 2)) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 === 0 ? r * 0.18 : r * 0.075;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  spriteCache.set(key, canvas);
  return canvas;
}
