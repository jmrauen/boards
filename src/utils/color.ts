/**
 * Lesbare Textfarbe für einen Hintergrund: dunkler Text auf hellen Farben
 * (z. B. Gelb, Hellgrün, Grau), weißer Text auf dunklen.
 */
export function readableTextColor(bg: string): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(bg.trim());
  if (!m) return '#ffffff';
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  // Relative Luminanz nach WCAG
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  // Kontrast gegen Weiß vs. gegen Dunkelblau (#172b4d, Luminanz ≈ 0,025)
  const contrastWhite = 1.05 / (lum + 0.05);
  const contrastDark = (lum + 0.05) / 0.075;
  return contrastDark > contrastWhite ? '#172b4d' : '#ffffff';
}

/** Inline-Style für ein Label: Hintergrund + passende Textfarbe. */
export function labelStyle(color: string) {
  return { backgroundColor: color, color: readableTextColor(color) };
}
