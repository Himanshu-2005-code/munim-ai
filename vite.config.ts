/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  test: { include: ["lib/**/*.test.ts", "src/**/*.test.ts"] },
  plugins: [react()],
});
