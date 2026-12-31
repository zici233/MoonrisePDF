import pkg from "../../package.json";

export const GITHUB_REPO = "zici233/MoonrisePDF";
export const APP_VERSION: string = pkg.version;

const UPDATE_PREFS_KEY = "moonrise_pdf_update_prefs_v1";

export interface UpdatePreferences {
  autoCheck: boolean;
  ignoredVersion: string | null;
}

export interface ReleaseInfo {
  version: string;
  tagName: string;
  name: string;
  body: string;
  htmlUrl: string;
  downloadUrl: string;
  downloadFileName: string | null;
  publishedAt: string;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latest: ReleaseInfo | null;
}

const DEFAULT_PREFS: UpdatePreferences = {
  autoCheck: true,
  ignoredVersion: null,
};

export function loadUpdatePrefs(): UpdatePreferences {
  try {
    const raw = localStorage.getItem(UPDATE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    return {
      autoCheck: typeof parsed.autoCheck === "boolean" ? parsed.autoCheck : true,
      ignoredVersion:
        typeof parsed.ignoredVersion === "string" ? parsed.ignoredVersion : null,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveUpdatePrefs(patch: Partial<UpdatePreferences>): UpdatePreferences {
  const next = { ...loadUpdatePrefs(), ...patch };
  try {
    localStorage.setItem(UPDATE_PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

/** Normalize version string like "v0.2.0" -> "0.2.0" */
export function normalizeVersion(v: string): string {
  return v.trim().replace(/^v/i, "");
}

/** Compare two semver strings: returns 1 if a > b, -1 if a < b, 0 if equal */
export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split("-")[0]
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split("-")[0]
    .split(".")
    .map((n) => parseInt(n, 10) || 0);

  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAsset[];
}

export async function checkLatestRelease(
  signal?: AbortSignal
): Promise<UpdateCheckResult> {
  const res = await fetch(
    `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
    {
      headers: {
        Accept: "application/vnd.github+json",
      },
      signal,
    }
  );

  if (res.status === 404) {
    return { hasUpdate: false, currentVersion: APP_VERSION, latest: null };
  }

  if (!res.ok) {
    throw new Error(`检查更新失败 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as GitHubReleaseResponse;
  if (!data.tag_name || data.draft) {
    return { hasUpdate: false, currentVersion: APP_VERSION, latest: null };
  }

  const latestVersion = normalizeVersion(data.tag_name);
  const assets = Array.isArray(data.assets) ? data.assets : [];

  // Prefer Windows NSIS .exe installer, then .msi installer
  const exeAsset = assets.find(
    (a) => a.name && a.name.toLowerCase().endsWith(".exe") && a.browser_download_url
  );
  const msiAsset = assets.find(
    (a) => a.name && a.name.toLowerCase().endsWith(".msi") && a.browser_download_url
  );
  const preferredAsset = exeAsset || msiAsset;

  const htmlUrl =
    data.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`;

  const release: ReleaseInfo = {
    version: latestVersion,
    tagName: data.tag_name,
    name: data.name || data.tag_name,
    body: data.body || "",
    htmlUrl,
    downloadUrl: preferredAsset?.browser_download_url || htmlUrl,
    downloadFileName: preferredAsset?.name || null,
    publishedAt: data.published_at || "",
  };

  return {
    hasUpdate: compareSemver(latestVersion, APP_VERSION) > 0,
    currentVersion: APP_VERSION,
    latest: release,
  };
}
