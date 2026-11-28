import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const ignoredDirectories = new Set(['.git', 'node_modules', '.wxt', 'coverage', 'playwright-report', 'test-results']);
const secretPatterns = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /(?:GEMINI|GOOGLE)_API_KEY\s*[:=]\s*["'`]?[A-Za-z0-9_.-]{12,}/gi,
  /AQ\.[A-Za-z0-9_-]{20,}/g,
];

async function walk(directory, files = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(target, files);
    else files.push(target);
  }
  return files;
}

export async function scanDirectory(root) {
  const findings = [];
  for (const file of await walk(root)) {
    let content;
    try { content = await readFile(file, 'utf8'); } catch { continue; }
    if (content.includes('\u0000')) continue;
    for (const pattern of secretPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(content)) findings.push(file);
    }
  }
  return [...new Set(findings)];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = path.resolve(process.argv[2] ?? process.cwd());
  const findings = await scanDirectory(root);
  if (findings.length > 0) {
    console.error(`Potential credential pattern found in ${findings.length} file(s):`);
    for (const file of findings) console.error(`- ${path.relative(root, file)}`);
    process.exitCode = 1;
  } else {
    console.log('No credential patterns found.');
  }
}
