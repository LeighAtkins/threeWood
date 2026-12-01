import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Which build this is: friends in a room must be running the same one
function buildId() {
  const sha = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || process.env.VERCEL_GIT_COMMIT_SHA;
  if (sha) return sha.slice(0, 7);
  try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'dev'; }
}

// The skin, its joint map and the separate driver clip must reach cached clients together.
const golferHash = createHash('sha256');
for (const file of ['golfer.glb', 'golfer.json', 'driver.glb']) {
  golferHash.update(readFileSync(new URL('./public/models/golfer/' + file, import.meta.url)));
}

export default defineConfig({
  define: {
    __BUILD__: JSON.stringify(buildId()),
    __GOLFER_REVISION__: JSON.stringify(golferHash.digest('hex').slice(0, 12)),
  },
  server: {
    open: false,
    port: 3000, // Set a specific port
    watch: {
      // Required on Windows-mounted drives (Drvfs/9P): inotify events don't
      // fire reliably, so without polling Vite serves stale modules.
      usePolling: true,
      interval: 300,
    },
  },
  build: {
    outDir: 'dist', // Output directory for build
    sourcemap: true, // Enable source maps
  },
}); 
