import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store') continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

export function buildDist() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  // 1. Copy public frontend & optimized assets
  copyRecursive(path.join(ROOT, 'public'), DIST);

  // 2. Copy shared stadium configuration
  copyRecursive(path.join(ROOT, 'src/shared'), path.join(DIST, 'shared'));

  // 3. Copy only the Three.js runtime modules imported by the frontend (not full node_modules)
  const threeSrc = path.join(ROOT, 'node_modules/three');
  const threeDest = path.join(DIST, 'vendor/three');
  const threeEntries = [
    'build/three.module.js',
    'build/three.core.js',
    'examples/jsm/controls',
    'examples/jsm/geometries',
    'examples/jsm/loaders',
    'examples/jsm/math',
    'examples/jsm/postprocessing',
    'examples/jsm/renderers',
    'examples/jsm/shaders',
    'examples/jsm/utils',
  ];
  for (const rel of threeEntries) {
    copyRecursive(path.join(threeSrc, rel), path.join(threeDest, rel));
  }

  // 4. Write Cloudflare _headers file with security headers + long cache lifetimes
  const headers = `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: default-src 'self'; script-src 'self' https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://i.ytimg.com; connect-src 'self' blob: data: https://www.youtube.com; worker-src 'self' blob:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/vendor/*
  Cache-Control: public, max-age=31536000, immutable

/js/*
  Cache-Control: public, max-age=3600

/css/*
  Cache-Control: public, max-age=3600

/shared/*
  Cache-Control: public, max-age=3600

/index.html
  Cache-Control: no-cache
`;
  fs.writeFileSync(path.join(DIST, '_headers'), headers, 'utf-8');

  // Compute total size
  let totalBytes = 0;
  let fileCount = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else {
        fileCount++;
        totalBytes += fs.statSync(p).size;
      }
    }
  };
  walk(DIST);

  return { distDir: DIST, fileCount, totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = buildDist();
  console.log(`Built ${result.distDir}: ${result.fileCount} files (${result.totalMB} MB)`);
}
