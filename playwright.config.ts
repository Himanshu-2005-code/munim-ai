import { defineConfig, devices } from "@playwright/test";

const chrome = process.env.PW_CHROME ? { launchOptions: { executablePath: process.env.PW_CHROME } } : {};
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure", ...chrome },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 }, ...chrome } },
    { name: "phone", use: { ...devices["Pixel 7"], ...chrome } },
  ],
  webServer: [
    { command: "npm run preview -- --port 4173 --strictPort", port: 4173, reuseExistingServer: true },
    { command: "npx tsx scripts/mock-api.ts", port: 4174, reuseExistingServer: true },
  ],
});
