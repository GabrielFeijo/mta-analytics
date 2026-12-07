import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, '..');
const srcDir = path.resolve(rootDir, 'src');

function collectSpecFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSpecFiles(fullPath));
    } else if (entry.isFile() && /\.spec\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function collectTestOutputs(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTestOutputs(fullPath));
    } else if (entry.isFile() && /\.spec\.(mjs|cjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

const specFiles = collectSpecFiles(srcDir);
if (specFiles.length === 0) {
  console.error('No *.spec.ts or *.spec.tsx files found under frontend/src.');
  process.exit(1);
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mta-frontend-tests-'));

try {
  const nodeModulesTarget = path.resolve(rootDir, 'node_modules');
  const nodeModulesLink = path.join(tempDir, 'node_modules');
  fs.symlinkSync(nodeModulesTarget, nodeModulesLink, 'dir');

  await esbuild.build({
    entryPoints: specFiles,
    outdir: tempDir,
    outbase: srcDir,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    packages: 'external',
    alias: {
      '@': srcDir,
    },
    outExtension: {
      '.js': '.cjs',
    },
  });

  const builtFiles = collectTestOutputs(tempDir);
  const result = spawnSync(process.execPath, ['--test', ...builtFiles], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_PATH: nodeModulesTarget,
    },
  });

  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
