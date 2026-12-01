/**
 * Standard ISO/IEC 15417 Code 128B SVG Barcode Generator (zero dependencies).
 * Produces crisp vector <svg> markup suitable for both React previews and print HTML.
 */

const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
];

const START_B = 104;
const STOP = 106;

/**
 * Encodes a string into Code 128B module widths and returns an inline SVG string.
 * Returns empty string if input is empty or contains no encodable ASCII characters.
 *
 * @param {string} value
 * @param {{ height?: number, barWidth?: number, quietZone?: number, className?: string }} [options]
 * @returns {string}
 */
export function generateCode128Svg(value, options = {}) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  const codes = [];
  for (let i = 0; i < raw.length; i++) {
    const charCode = raw.charCodeAt(i);
    if (charCode >= 32 && charCode <= 126) {
      codes.push(charCode - 32);
    }
  }
  if (codes.length === 0) return '';

  let checksum = START_B;
  for (let i = 0; i < codes.length; i++) {
    checksum += codes[i] * (i + 1);
  }
  checksum %= 103;

  const sequence = [START_B, ...codes, checksum, STOP];
  const quietZone = options.quietZone ?? 8;
  const barWidth = options.barWidth ?? 1.4;
  const height = options.height ?? 24;

  let x = quietZone;
  const rects = [];

  for (const symbol of sequence) {
    const pattern = CODE128_PATTERNS[symbol];
    for (let i = 0; i < pattern.length; i++) {
      const width = Number(pattern[i]);
      // Even indices are bars, odd indices are spaces
      if (i % 2 === 0) {
        rects.push(`<rect x="${x}" y="0" width="${width}" height="${height}" fill="#000000"/>`);
      }
      x += width;
    }
  }

  const totalWidth = x + quietZone;
  const displayWidth = Math.round(totalWidth * barWidth);
  const classAttr = options.className ? ` class="${options.className}"` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" width="${displayWidth}" height="${height}" shape-rendering="crispEdges"${classAttr}>${rects.join('')}</svg>`;
}
