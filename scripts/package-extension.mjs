// Copies the production build into ./extension (load it via chrome://extensions → Load unpacked).
import { cp, rm, access } from 'node:fs/promises';
import path from 'node:path';

const from = path.join(process.cwd(), '.output/chrome-mv3');
const to = path.join(process.cwd(), 'extension');
await access(path.join(from, 'manifest.json'));
await rm(to, { recursive: true, force: true });
await cp(from, to, { recursive: true });
console.log(`Installable extension ready at ${to}`);
