import { Request, Response } from "express";
import axios from "axios";
import AppError from "../errors/AppError";
import GetPublicSettingService from "../services/SettingServices/GetPublicSettingService";
import { GitInfo } from "../gitinfo";

const repository = "jcerantola/ticketz";
const versionPattern = /^wechats-v(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/;
const cacheDuration = 5 * 60 * 1000;

interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
}

let releaseCache: { expiresAt: number; releases: Promise<Release[]> };

const compareVersions = (a: RegExpExecArray, b: RegExpExecArray): number => {
  for (const index of [1, 2, 3]) {
    const difference = Number(a[index]) - Number(b[index]);
    if (difference) return difference;
  }
  if (!a[4] || !b[4]) return Number(!a[4]) - Number(!b[4]);
  return Number(a[4]) - Number(b[4]);
};

const listWeChatsReleases = (): Promise<Release[]> => {
  if (releaseCache && releaseCache.expiresAt > Date.now()) {
    return releaseCache.releases;
  }
  const releases = axios
    .get<Release[]>(`https://api.github.com/repos/${repository}/releases`, {
      params: { per_page: 100 },
      headers: { Accept: "application/vnd.github+json" },
      timeout: 5000
    })
    .then(({ data }) => data)
    .catch(() => {
      releaseCache = undefined;
      throw new AppError("ERR_WECHATS_UPDATES_UNAVAILABLE", 503);
    });
  releaseCache = { expiresAt: Date.now() + cacheDuration, releases };
  return releases;
};

export const version = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const appName = await GetPublicSettingService({ key: "appName" });

  const data = {
    name: appName || "Ticketz - Chat Based Ticket System",
    ...GitInfo
  };

  return res.status(200).json(data);
};

export const updates = async (
  _req: Request,
  res: Response
): Promise<Response> => {
  const installedVersion = process.env.WECHATS_VERSION || "";
  const installed = versionPattern.exec(installedVersion);
  if (!installed) throw new AppError("ERR_WECHATS_UPDATES_UNAVAILABLE", 404);

  let latest: RegExpExecArray;
  for (const release of await listWeChatsReleases()) {
    const candidate = versionPattern.exec(release.tag_name);
    if (
      !candidate ||
      release.draft ||
      !release.published_at ||
      release.prerelease !== Boolean(candidate[4]) ||
      (release.prerelease && !installed[4])
    ) {
      continue;
    }
    if (!latest || compareVersions(candidate, latest) > 0) latest = candidate;
  }

  const updateAvailable = Boolean(
    latest && compareVersions(latest, installed) > 0
  );
  return res.json({
    installedVersion,
    latestVersion: latest?.[0] || null,
    updateAvailable,
    releaseUrl: updateAvailable
      ? `https://github.com/${repository}/releases/tag/${latest[0]}`
      : null
  });
};
