export function BrandMark({
  className = 'w-9 h-9',
  inverted = false,
}: {
  className?: string;
  inverted?: boolean;
}) {
  const shieldFill = inverted ? '#C89B2B' : '#0B1F3A';
  const strokeColor = inverted ? '#FCF9EF' : '#C89B2B';
  const crownColor = inverted ? '#0B1F3A' : '#DFC06C';

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M20 3L5 8.5V19.5C5 28.6 11.4 35.6 20 38C28.6 35.6 35 28.6 35 19.5V8.5L20 3Z"
        fill={shieldFill}
        stroke={strokeColor}
        strokeWidth="1.75"
      />
      <path
        d="M12.5 23.5L14.5 14.5L20 18.8L25.5 14.5L27.5 23.5H12.5Z"
        fill={crownColor}
      />
      <rect x="13" y="25.2" width="14" height="2" rx="1" fill={crownColor} />
    </svg>
  );
}
