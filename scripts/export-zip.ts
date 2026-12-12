import fs from 'node:fs';
import path from 'node:path';
import { generateProjectZipBuffer } from '../src/lib/zipExporter.ts';

async function main() {
  const outDir = path.resolve(process.cwd(), 'exports');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.resolve(outDir, 'nexscan-pro-production.zip');
  const { buffer, fileCount } = await generateProjectZipBuffer(process.cwd());
  fs.writeFileSync(outPath, buffer);
  console.log(`Generated ${outPath} (${fileCount} files, ${(buffer.length / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error('ZIP export failed:', err);
  process.exit(1);
});
