import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(rootDir, '..');

function listTsFiles(dir: string): readonly string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      results.push(full);
    }
  }
  return results;
}

describe('architecture invariants', () => {
  it('uses no class declarations inside src/model/ or src/store/', () => {
    const files = [
      ...listTsFiles(path.join(projectRoot, 'src', 'model')),
      ...listTsFiles(path.join(projectRoot, 'src', 'store')),
    ];
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `unexpected class in ${path.relative(projectRoot, file)}`).not.toMatch(
        /\bclass\s+[A-Z]/,
      );
    }
  });

  it('contains no embedded </script> closing tags in src/ sources and uses LF line endings', () => {
    const files = listTsFiles(path.join(projectRoot, 'src'));
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content.toLowerCase(), `closing script tag in ${path.relative(projectRoot, file)}`).not.toContain(
        '</script>',
      );
      expect(content, `CRLF detected in ${path.relative(projectRoot, file)}`).not.toContain('\r\n');
    }
  });

  it('uses Horizontal/Vertikal consistently without Waagerecht/Waagrecht/Senkrecht in src/ or README.md', () => {
    const files = [
      ...listTsFiles(path.join(projectRoot, 'src')),
      path.join(projectRoot, 'README.md'),
    ];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(
        content,
        `forbidden orientation term in ${path.relative(projectRoot, file)}`,
      ).not.toMatch(/waagerecht|waagrecht|senkrecht/i);
    }
  });

  it('defines no explicit color literals outside :root blocks in src/styles/main.css', () => {
    const cssPath = path.join(projectRoot, 'src', 'styles', 'main.css');
    const content = fs.readFileSync(cssPath, 'utf8');
    expect(content, 'CRLF detected in src/styles/main.css').not.toContain('\r\n');

    const stripped = content
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/:root(?:\[[^\]]+\])?\s*\{[^}]*\}/g, '');

    const matches = stripped.match(
      /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\((?!\s*var\()|\bhsla?\s*\(|:\s*(?:white|black|red|green|blue|orange|yellow|purple|gray|grey)\b/gi,
    );
    expect(matches ?? [], 'explicit color literals found outside :root in main.css').toEqual([]);
  });
});
