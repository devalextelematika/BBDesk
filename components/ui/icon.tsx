import type { ReactNode, SVGProps } from "react";

// Plugin-owned control artwork; unknown host icon names otherwise become Zap.
// Launcher destinations still use BB's SidebarNavigationIcon for their artwork.
const paths = {
  PanelLeftClose: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m7-11-3 3 3 3"/></>,
  PanelLeftOpen: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m5-11 3 3-3 3"/></>,
  Settings2: <><path d="M4 6h3m4 0h9M4 12h9m4 0h3M4 18h3m4 0h9"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/></>,
  LayoutGrid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  AppWindow: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/></>,
  Columns2: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/></>,
  FolderOpen: <><path d="M3 8V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v2M3 8h18l-3 12H3Z"/></>,
  MoreHorizontal: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  Plus: <path d="M12 5v14M5 12h14"/>,
  X: <path d="m6 6 12 12M18 6 6 18"/>,
  Check: <path d="m5 12.5 4.5 4.5L19 7.5"/>,
  ChevronUp: <path d="m6 15 6-6 6 6"/>,
  ChevronDown: <path d="m6 9 6 6 6-6"/>,
  Maximize2: <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>,
  Restore: <><path d="M8 8V4h12v12h-4"/><rect x="4" y="8" width="12" height="12" rx="1"/></>,
  Trash2: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></>,
  ChartColumn: <path d="M4 19h16M7 16v-4m5 4V8m5 8V4"/>,
  TriangleAlert: <><path d="M10.3 4.8 2.6 18.2A1.9 1.9 0 0 0 4.2 21h15.6a1.9 1.9 0 0 0 1.6-2.8L13.7 4.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></>,
  Pin: <><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;
export type IconProps = SVGProps<SVGSVGElement> & { name: IconName };
export function Icon({ name, ...props }: IconProps) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-icon-root="" {...props}>{paths[name]}</svg>;
}
