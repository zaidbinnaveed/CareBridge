const paths = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  tasks: 'M9 4h10v17H5V4h4m0 0V2h6v2M8 10h8m-8 4h8m-8 4h5',
  calendar: 'M4 5h16v16H4zM4 9h16M8 3v4m8-4v4m-7 6h1m4 0h1m-6 4h1',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9v-2a7 7 0 0 1 14 0v2',
  users: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21v-2a7 7 0 0 1 14 0v2m1-9a5 5 0 0 1 3 5v4',
  pay: 'M3 6h18v13H3zM3 10h18m-14 5h4',
  pulse: 'M3 13h4l3-7 4 12 2-5h5',
  location: 'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  message: 'M21 4H3v14h4v3l4-3h10zM7 9h10M7 13h7',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8ZM10 20h4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  panel: 'M3 4h18v16H3zm6 0v16m6-11-3 3 3 3',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  close: 'm6 6 12 12M18 6 6 18',
  chevron: 'm6 9 6 6 6-6',
  lock: 'M5 11h14v10H5zm3 0V7a4 4 0 1 1 8 0v4m-4 4v2',
} as const;

export type WorkspaceIconName = keyof typeof paths;

export function WorkspaceIcon({
  name,
  className,
}: {
  name: WorkspaceIconName;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
