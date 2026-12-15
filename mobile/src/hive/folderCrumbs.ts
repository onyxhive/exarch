export interface FolderCrumb {
  readonly label: string;
  readonly path: string;
}

const SEPARATOR = "/";
const ROOT = "/";
const HOME_LABEL = "~";

function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}${SEPARATOR}`);
}

export function parentFolder(path: string): string {
  return path.slice(0, path.lastIndexOf(SEPARATOR)) || ROOT;
}

export function folderName(path: string): string {
  return path.slice(path.lastIndexOf(SEPARATOR) + 1) || ROOT;
}

export function folderCrumbs(path: string, home: string | null): FolderCrumb[] {
  const base = home !== null && isInside(path, home) ? { label: HOME_LABEL, path: home } : { label: ROOT, path: ROOT };
  const names = path.slice(base.path.length).split(SEPARATOR).filter(Boolean);
  const prefix = base.path === ROOT ? "" : base.path;
  return [
    base,
    ...names.map((label, index) => ({
      label,
      path: [prefix, ...names.slice(0, index + 1)].join(SEPARATOR),
    })),
  ];
}

export function shortPath(path: string, home: string | null): string {
  return home !== null && isInside(path, home) ? `${HOME_LABEL}${path.slice(home.length)}` : path;
}
