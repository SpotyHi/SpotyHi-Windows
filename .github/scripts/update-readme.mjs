// Rewrites the latest-release block in README.md from a GitHub release.
// Run by .github/workflows/tauri.yml when a release is published:
//   node .github/scripts/update-readme.mjs v1.10.0
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const tag = process.argv[2];
if (!tag) {
  console.error('usage: node .github/scripts/update-readme.mjs <tag>');
  process.exit(1);
}

const release = JSON.parse(
  execFileSync('gh', ['release', 'view', tag, '--json', 'name,tagName,url,publishedAt,assets'], {
    encoding: 'utf8',
  }),
);

const repo = process.env.GITHUB_REPOSITORY ?? 'SpotyHi/SpotyHi-Windows';
const date = (release.publishedAt ?? '').slice(0, 10);
const title = release.name || release.tagName || tag;

const kindOf = (name) => {
  const lower = name.toLowerCase();
  if (lower.endsWith('.exe')) return 'NSIS installer';
  if (lower.endsWith('.msi')) return 'MSI installer';
  if (lower.endsWith('.dmg')) return 'macOS disk image';
  if (lower.endsWith('.appimage')) return 'AppImage';
  if (lower.endsWith('.deb')) return 'Debian package';
  return '';
};

const assets =
  (release.assets ?? [])
    .filter((asset) => /\.(exe|msi|dmg|AppImage|deb)$/i.test(asset.name))
    .map((asset) => {
      const url = `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(asset.name)}`;
      const kind = kindOf(asset.name);
      return `- [\`${asset.name}\`](${url})${kind ? ` - ${kind}` : ''}`;
    })
    .join('\n') || '_No installers on this release yet._';

const block = [
  '<!-- latest-release:start -->',
  `**Latest Windows release:** [${title}](${release.url})${date ? ` (${date})` : ''}`,
  '',
  assets,
  '<!-- latest-release:end -->',
].join('\n');

const path = 'README.md';
const readme = readFileSync(path, 'utf8');
const pattern = /<!-- latest-release:start -->[\s\S]*?<!-- latest-release:end -->/;
if (!pattern.test(readme)) {
  console.error('README.md has no latest-release markers');
  process.exit(1);
}
writeFileSync(path, readme.replace(pattern, block));
console.log(`README updated for ${tag}`);
