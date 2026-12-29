import axios from "axios";
import { Request, Response } from "express";
import { updates } from "../../controllers/VersionController";

jest.mock("axios");
jest.mock("../../services/SettingServices/GetPublicSettingService");

const installedVersion = process.env.WECHATS_VERSION;
const request = {} as Request;
const response = { json: jest.fn() } as unknown as Response;
const release = (tag_name: string, prerelease = false, draft = false) => ({
  tag_name,
  prerelease,
  draft,
  published_at: draft ? null : "2026-01-01T00:00:00Z"
});

beforeAll(() => jest.useFakeTimers());

beforeEach(() => jest.advanceTimersByTime(5 * 60 * 1000));

afterAll(() => {
  jest.useRealTimers();
  if (installedVersion === undefined) delete process.env.WECHATS_VERSION;
  else process.env.WECHATS_VERSION = installedVersion;
});

it("returns an error when the release check fails", async () => {
  process.env.WECHATS_VERSION = "wechats-v0.1.0";
  (axios.get as jest.Mock).mockRejectedValueOnce(new Error("Network error"));

  await expect(updates(request, response)).rejects.toMatchObject({
    statusCode: 503
  });
});

it.each([
  ["wechats-v0.0.9", "wechats-v0.1.0", true],
  ["wechats-v0.1.0", "wechats-v0.1.0", false],
  ["wechats-v0.2.0-rc.9", "wechats-v0.2.0-rc.10", true]
])("checks eligible releases for %s", async (installed, latest, available) => {
  process.env.WECHATS_VERSION = installed;
  (axios.get as jest.Mock).mockResolvedValue({
    data: [
      release("v9.0.0"),
      release("wechats-v0.3.0", false, true),
      release("wechats-v0.2.0-rc.9", true),
      release("wechats-v0.2.0-rc.10", true),
      release("wechats-v0.1.0")
    ]
  });

  await updates(request, response);

  expect(response.json).toHaveBeenCalledWith({
    installedVersion: installed,
    latestVersion: latest,
    updateAvailable: available,
    releaseUrl: available
      ? `https://github.com/jcerantola/ticketz/releases/tag/${latest}`
      : null
  });
});
