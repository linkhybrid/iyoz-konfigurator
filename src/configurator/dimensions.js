// Length, height and width dimension lines drawn on top of the 3D preview.

const OFFSET = 18; // mm between the stand and a dimension line

/**
 * @param ctx     canvas 2D context, already scaled for device pixels
 * @param project camera space → canvas pixels
 * @param toCam   model space (mm) → camera space
 * @param length  stand length (mm)
 * @param maxH    height of the tallest loop (mm)
 * @param depth   front to back (mm)
 * @param w       canvas width in CSS pixels
 */
export function drawDimensions(ctx, project, toCam, length, maxH, depth, w) {
  const P = (x, y, z) => project(toCam([x, y, z]));
  const off = OFFSET;
  // a→b is the dimension line; e holds the two extension lines from the stand to it.
  // `side` places the label beside the line when it doesn't fit inside (-1 left, 1 right).
  const dims = [
    {
      name: "Length",
      value: length,
      a: [0, -off, 0],
      b: [length, -off, 0],
      e: [
        [[0, 0, 0], [0, -off - 4, 0]],
        [[length, 0, 0], [length, -off - 4, 0]],
      ],
    },
    {
      name: "Height",
      side: -1,
      value: maxH,
      a: [-off, 0, 0],
      b: [-off, maxH, 0],
      e: [
        [[0, 0, 0], [-off - 4, 0, 0]],
        [[0, maxH, 0], [-off - 4, maxH, 0]],
      ],
    },
    {
      name: "Width",
      side: 1,
      value: depth,
      a: [length + off, 0, 0],
      b: [length + off, 0, depth],
      e: [
        [[length, 0, 0], [length + off + 4, 0, 0]],
        [[length, 0, depth], [length + off + 4, 0, depth]],
      ],
    },
  ];

  const line = (p, q) => {
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
  };

  ctx.save();
  ctx.font = '11px "Work Sans",sans-serif';
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (const d of dims) {
    const A = P(...d.a);
    const B = P(...d.b);
    const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    const narrow = w < 520;
    const text = (narrow ? "" : d.name + "  ") + Math.round(d.value) + " mm";
    const tw = ctx.measureText(text).width;
    const dx = B[0] - A[0];
    const dy = B[1] - A[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // Leave a gap in the middle of the line for the label, if there is room.
    const gap = (tw / 2) * Math.abs(ux) + 7 * Math.abs(uy) + 8;
    const fits = len > 2 * gap + 12;

    ctx.strokeStyle = "rgba(29,27,24,0.16)";
    ctx.lineWidth = 1;
    for (const [p, q] of d.e) line(P(...p), P(...q));

    ctx.strokeStyle = "rgba(29,27,24,0.34)";
    if (fits) {
      line(A, [M[0] - ux * gap, M[1] - uy * gap]);
      line([M[0] + ux * gap, M[1] + uy * gap], B);
    } else {
      line(A, B);
    }
    // End ticks
    for (const p of [A, B]) {
      const nx = -uy * 4;
      const ny = ux * 4;
      line([p[0] - nx, p[1] - ny], [p[0] + nx, p[1] + ny]);
    }

    ctx.fillStyle = "rgba(29,27,24,0.5)";
    if (fits) {
      ctx.fillText(text, M[0], M[1]);
    } else if (d.side) {
      ctx.textAlign = d.side < 0 ? "right" : "left";
      ctx.fillText(text, M[0] + d.side * 9, M[1]);
      ctx.textAlign = "center";
    }
  }
  ctx.restore();
}
