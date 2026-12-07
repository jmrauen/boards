import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';

/**
 * Font-Awesome-Icon als Inline-SVG — dieselbe Symbolsprache wie ChurchTools.
 * Nur die Pfaddaten aus @fortawesome/free-solid-svg-icons, ohne Font/CSS;
 * der Build übernimmt nur die tatsächlich importierten Icons.
 */
export function Icon({ icon, className, title }: { icon: IconDefinition; className?: string; title?: string }) {
  const [width, height, , , path] = icon.icon;
  return (
    <svg
      className={`fa-icon${className ? ` ${className}` : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      width="1em"
      height="1em"
      fill="currentColor"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      <path d={Array.isArray(path) ? path.join(' ') : path} />
    </svg>
  );
}
