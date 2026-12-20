import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT || 3105);
const baseURL = `http://127.0.0.1:${port}`;

function resolveChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath();
  if (fs.existsSync(defaultPath)) {
    return undefined;
  }
  const cacheDir =
    process.platform === "win32"
      ? path.join(os.homedir(), "AppData", "Local", "ms-playwright")
      : path.join(os.homedir(), ".cache", "ms-playwright");

  if (fs.existsSync(cacheDir)) {
    const entries = fs
      .readdirSync(cacheDir)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const dir of entries) {
      const candidates = [
        path.join(cacheDir, dir, "chrome-win", "chrome.exe"),
        path.join(cacheDir, dir, "chrome-win64", "chrome.exe"),
        path.join(cacheDir, dir, "chrome-linux", "chrome"),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }
  return undefined;
}

const executablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  webServer: {
    command: `pnpm next dev -H 127.0.0.1 -p ${port}`,
    url: `${baseURL}/today`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      ...process.env,
      DATABASE_URL: "pglite://memory",
      ACTILY_TEST_AI_MODE: "deterministic",
      ENABLE_TEST_CLOCK: "true",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
