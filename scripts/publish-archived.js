// The marketplace only reads a README when a new version is published, so each archived
// extension gets one last patch release: the published tarball with the deprecation README.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const process = require('node:process');

const dryRun = process.argv.includes('--dry-run');
const failed = [];

function npm(args, cwd, stderr = 'inherit') {
	return execFileSync('npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', stderr] });
}

function findReadme(dir) {
	return fs.readdirSync(dir).find((file) => /^readme\.md$/i.test(file));
}

for (const entry of fs.readdirSync('./archived', { withFileTypes: true })) {
	const source = path.join('archived', entry.name);
	const readme = entry.isDirectory() && findReadme(source);

	if (!readme || !fs.existsSync(path.join(source, 'package.json'))) continue;

	const notice = fs.readFileSync(path.join(source, readme), 'utf8');

	if (!notice.startsWith('# DEPRECATED')) continue;

	const { name } = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
	let published;

	try {
		published = JSON.parse(npm(['view', name, 'version', 'readme', '--json'], undefined, 'ignore'));
	}
	catch {
		console.log(`skip ${name}: not on npm`);
		continue;
	}

	if (published.readme?.startsWith('# DEPRECATED')) {
		console.log(`skip ${name}: npm already has the deprecation README`);
		continue;
	}

	const [, major, minor, patch] = published.version.match(/^(\d+)\.(\d+)\.(\d+)$/) ?? [];

	if (!major) {
		console.error(`fail ${name}: can't bump ${published.version}`);
		failed.push(name);
		continue;
	}

	const version = `${major}.${minor}.${Number(patch) + 1}`;
	const work = fs.mkdtempSync(path.join(os.tmpdir(), 'archived-'));

	try {
		const tarball = npm(['pack', `${name}@${published.version}`, '--pack-destination', work, '--silent'], work).trim();
		execFileSync('tar', ['-xzf', tarball], { cwd: work });

		const pkgDir = path.join(work, 'package');
		const old = findReadme(pkgDir);
		if (old) fs.rmSync(path.join(pkgDir, old));
		fs.writeFileSync(path.join(pkgDir, 'README.md'), notice);

		const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
		pkg.version = version;
		if (pkg.description && !pkg.description.startsWith('Deprecated')) pkg.description = `Deprecated: ${pkg.description}`;
		if (pkg.repository?.directory) pkg.repository.directory = source;
		fs.writeFileSync(path.join(pkgDir, 'package.json'), `${JSON.stringify(pkg, null, '\t')}\n`);

		npm(['publish', '--access=public', ...(dryRun ? ['--dry-run'] : [])], pkgDir);
		console.log(`${dryRun ? 'would publish' : 'published'} ${name}@${version}`);
	}
	catch {
		console.error(`fail ${name}`);
		failed.push(name);
	}
	finally {
		fs.rmSync(work, { recursive: true, force: true });
	}
}

if (failed.length > 0) {
	console.error(`\n${failed.length} failed: ${failed.join(', ')}`);
	process.exit(1);
}
