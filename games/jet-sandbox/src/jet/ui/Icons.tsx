import type { ReactNode } from "react";

const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const IconXray = () => (
  <Svg>
    <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" />
    <circle cx="9" cy="10" r="1.4" />
    <circle cx="15" cy="9" r="1" />
    <circle cx="13" cy="15" r="1.7" />
  </Svg>
);
export const IconThermal = () => (
  <Svg>
    <path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z" />
    <path d="M12 9v8" />
  </Svg>
);
export const IconMoon = () => (
  <Svg>
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />
  </Svg>
);
export const IconSound = ({ off }: { off: boolean }) => (
  <Svg>
    <path d="M4 9v6h4l5 4V5L8 9H4Z" />
    {off ? <path d="m17 9 5 6M22 9l-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11" />}
  </Svg>
);
export const IconPause = ({ paused }: { paused: boolean }) => <Svg>{paused ? <path d="M7 5v14l12-7L7 5Z" /> : <path d="M8 5v14M16 5v14" />}</Svg>;
export const IconFlag = () => (
  <Svg>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </Svg>
);
export const IconHelp = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.5v.4M12 17h.01" />
  </Svg>
);
export const IconZoom = () => (
  <Svg>
    <circle cx="11" cy="11" r="6" />
    <path d="m20 20-4.5-4.5M8.5 11h5M11 8.5v5" />
  </Svg>
);
export const IconDrop = () => (
  <Svg>
    <path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11Z" />
  </Svg>
);
export const IconShake = () => (
  <Svg>
    <rect x="8" y="6" width="8" height="14" rx="2" />
    <path d="M9 3h6M4 9l-1.5 2L4 13M20 9l1.5 2L20 13" />
  </Svg>
);
export const IconFlame = () => (
  <Svg>
    <path d="M12 3c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-2.5 1.2-4 2.5-5 0 2 1 3 2 3 1.500-2.500-.5-6 1.500-9Z" />
  </Svg>
);
export const IconCap = () => (
  <Svg>
    <path d="M6 18V9a6 6 0 0 1 12 0v9M4 18h16M12 3V1.500" />
  </Svg>
);
export const IconWind = () => (
  <Svg>
    <path d="M3 8h10a2.500 2.500 0 1 0-2.500-2.500M3 12h15a2.500 2.500 0 1 1-2.500 2.500M3 16h7" />
  </Svg>
);
export const IconWater = () => (
  <Svg>
    <path d="M9 3h6v3l2 3v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9l2-3V3ZM7 13c2-1.500 3 1.500 5 0s3 0 5 0" />
  </Svg>
);
export const IconNew = () => (
  <Svg>
    <path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6" />
  </Svg>
);
export const IconExt = () => (
  <Svg>
    <rect x="8" y="9" width="8" height="12" rx="3" />
    <path d="M12 9V6M9 6h7l3 2M9 6 5 9v3" />
  </Svg>
);
export const IconSpark = () => (
  <Svg>
    <path d="M13 2 5 13h6l-1 9 9-12h-6l0-8Z" />
  </Svg>
);
export const IconPower = () => (
  <Svg>
    <path d="M12 3v8M7 6a8 8 0 1 0 10 0" />
  </Svg>
);
export const IconStop = () => (
  <Svg>
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </Svg>
);
export const IconFan = () => (
  <Svg>
    <circle cx="12" cy="12" r="2" />
    <path d="M12 10c-1-4 1-7 4-6s1 5-2 7M14 12.500c4 .5 6 3.500 4 6s-5-.5-5.500-3.500M10.500 13.500c-2.500 3-6 3.500-7 .5s3-4.500 6.500-3" />
  </Svg>
);
export const IconClose = () => (
  <Svg>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);
