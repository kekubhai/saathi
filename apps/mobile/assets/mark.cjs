// Two speech strokes and a saffron dot, rasterized at launcher resolution.
const { PNG } = require("pngjs");
const { writeFileSync } = require("node:fs");
const logo = new PNG({ width: 1024, height: 1024 });
for (let y = 0; y < 1024; y++)
  for (let x = 0; x < 1024; x++) {
    const capsule = (cx, top, bottom, r) =>
      Math.hypot(x - cx, y - Math.min(bottom, Math.max(top, y))) <= r;
    const ink =
      capsule(352, 458, 566, 52) ||
      capsule(512, 318, 706, 52) ||
      capsule(672, 525, 620, 52);
    const color = capsule(672, 361, 361, 62)
      ? [255, 180, 92]
      : ink
        ? [249, 251, 244]
        : [23, 107, 82];
    logo.data.set([...color, 255], (y * 1024 + x) * 4);
  }
writeFileSync(__dirname + "/mark.png", PNG.sync.write(logo));
