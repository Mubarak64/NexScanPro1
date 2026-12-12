import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.aistudio',
  '.netlify',
  'exports',
]);

const EXCLUDED_FILE_PATTERNS = [
  /^\.env($|\.)/i,
  /\.zip$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /service[-_]?account.*\.json$/i,
];

function isSafeToInclude(relPath: string, name: string): boolean {
  if (name === '.env.example') return true;
  for (const pat of EXCLUDED_FILE_PATTERNS) {
    if (pat.test(name) || pat.test(relPath)) return false;
  }
  return true;
}

function walkDirectory(rootDir: string, currentDir: string, zip: JSZip, fileList: string[]) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const absPath = path.resolve(currentDir, entry.name);
    if (!absPath.startsWith(rootDir + path.sep) && absPath !== rootDir) {
      continue;
    }
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      walkDirectory(rootDir, absPath, zip, fileList);
    } else if (entry.isFile()) {
      if (!isSafeToInclude(relPath, entry.name)) continue;
      const content = fs.readFileSync(absPath);
      zip.file(relPath, content);
      fileList.push(relPath);
    }
  }
}

export async function generateProjectZipBuffer(projectRoot = process.cwd()): Promise<{
  buffer: Buffer;
  fileCount: number;
  files: string[];
}> {
  const resolvedRoot = path.resolve(projectRoot);
  const zip = new JSZip();
  const fileList: string[] = [];

  walkDirectory(resolvedRoot, resolvedRoot, zip, fileList);

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { buffer, fileCount: fileList.length, files: fileList };
}
