'use strict';

/**
 * Derive the dark-surface logo from the supplied artwork.
 *
 *   node scripts/build-dark-logo.js
 *
 * Run this whenever public/logo-img.png is replaced. It writes the light
 * treatment to two places - the web app's public folder and the mobile app's
 * assets - because both render the mark on a dark panel and neither can do it
 * with a filter:
 *
 *   - CSS can lift the dark grey wordmark with `invert`, but nothing puts the
 *     arrow back afterwards. `hue-rotate(180deg)` turns #f58220 into #cd5a00,
 *     a burnt brown that is not the company's colour.
 *   - React Native has no filters at all; `tintColor` would flatten the whole
 *     lockup to one colour and take the arrow with it.
 *
 * So the wordmark is recoloured by hand and the arrow is left exactly alone.
 * The test is which pixels carry colour: the wordmark is grey (all three
 * channels within a few points of each other), the arrow is not.
 */

const path = require('path');
const sharp = require('sharp');

const SOURCE = path.join(__dirname, '..', 'public', 'logo-img.png');
const TARGETS = [
  path.join(__dirname, '..', 'public', 'logo-img-dark.png'),
  path.join(__dirname, '..', '..', 'App', 'assets', 'images', 'logo-on-dark.png'),
];

/** Below this much channel spread a pixel counts as grey, not coloured. */
const GREY_SPREAD = 40;

/**
 * Specks below this size are debris, not artwork.
 *
 * The supplied file carries a few stray pixels well below the wordmark, left
 * behind by whatever removed the "PARTNERS" line. At alpha 68 on white they
 * are invisible, which is how they survived; lifting the wordmark to white
 * would promote them to visible flecks on a dark panel.
 *
 * The rule is blob size, not position. Judging by row - "nothing this far down
 * is real" - looks reasonable and is wrong: it also throws away the small
 * marks that sit alone, and the first version of this script silently deleted
 * the superscript trademark, which is a hundred-odd pixels off on its own
 * above the arrow. Every real mark here is a solid shape; the debris is one
 * and two pixels across, so size separates them with room to spare.
 */
const MIN_BLOB = 20;

/**
 * Sizes every connected run of ink, so the small ones can be dropped.
 *
 * Eight-way, because antialiased strokes routinely touch only at a corner and
 * four-way connectivity would saw a letter into pieces small enough to look
 * like debris.
 */
function findDebris(data, width, height) {
  const seen = new Uint8Array(width * height);
  const debris = new Uint8Array(width * height);
  const stack = [];

  const ink = (p) => data[p * 4 + 3] > 0;

  for (let start = 0; start < width * height; start += 1) {
    if (seen[start] || !ink(start)) continue;

    const blob = [];
    stack.push(start);
    seen[start] = 1;

    while (stack.length) {
      const p = stack.pop();
      blob.push(p);
      const x = p % width;
      const y = (p / width) | 0;

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (seen[q] || !ink(q)) continue;
          seen[q] = 1;
          stack.push(q);
        }
      }
    }

    if (blob.length < MIN_BLOB) for (const p of blob) debris[p] = 1;
  }

  return debris;
}

async function main() {
  const { data, info } = await sharp(SOURCE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const debris = findDebris(data, width, height);

  let lifted = 0;
  let coloured = 0;
  let dropped = 0;

  for (let p = 0; p < width * height; p += 1) {
    const i = p * 4;
    if (data[i + 3] === 0) continue;

    if (debris[p]) {
      data[i + 3] = 0;
      dropped += 1;
      continue;
    }

    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (Math.max(r, g, b) - Math.min(r, g, b) < GREY_SPREAD) {
      // Only the colour changes; the alpha carries the antialiasing through.
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      lifted += 1;
    } else {
      coloured += 1;
    }
  }

  const png = sharp(data, { raw: { width, height, channels: 4 } }).png();
  for (const target of TARGETS) await png.toFile(target);

  console.log(`source      ${width}x${height}`);
  console.log(`wordmark    ${lifted} px lifted to white`);
  console.log(`arrow       ${coloured} px left untouched`);
  console.log(`debris      ${dropped} px cleared from outside the artwork`);
  TARGETS.forEach((t) => console.log(`wrote       ${path.relative(path.join(__dirname, '..', '..'), t)}`));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
