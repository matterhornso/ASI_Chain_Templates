// ============================================================================
// Structure Tests — verify all templates have required files and README sections
// ============================================================================

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

function assert(condition, message) {
	if (!condition) {
		const err = new Error(message)
		throw err
	}
}

// Discover template directories
const templateDirs = readdirSync(ROOT)
	.filter(d => /^\d{2}-/.test(d) && statSync(join(ROOT, d)).isDirectory())
	.sort()

const REQUIRED_FILES = ['.rho', 'deploy.mjs', 'package.json', 'README.md']

// Each entry is [sectionLabel, ...alternatives] — at least one alternative must appear
const REQUIRED_README_SECTIONS = [
	['Architecture', 'architecture'],
	['Public API', 'public api', '| channel call', '| method'],
	['Correctness', 'correctness', 'invariant'],
	['Deploy', 'deploy'],
	['Security', 'security'],
]

const tests = []

// Test: all template directories exist
tests.push({
	name: 'Template library has 7 template directories',
	fn: () => {
		assert(templateDirs.length === 7, `Expected 7 template dirs, found ${templateDirs.length}: ${templateDirs.join(', ')}`)
	},
})

// For each template, check required files
for (const dir of templateDirs) {
	const fullDir = join(ROOT, dir)

	tests.push({
		name: `${dir}/ has a .rho contract file`,
		fn: () => {
			const rhoFiles = readdirSync(fullDir).filter(f => f.endsWith('.rho'))
			assert(rhoFiles.length > 0, `No .rho file found in ${dir}/`)
		},
	})

	tests.push({
		name: `${dir}/ has deploy.mjs`,
		fn: () => {
			assert(existsSync(join(fullDir, 'deploy.mjs')), `Missing deploy.mjs in ${dir}/`)
		},
	})

	tests.push({
		name: `${dir}/ has package.json`,
		fn: () => {
			assert(existsSync(join(fullDir, 'package.json')), `Missing package.json in ${dir}/`)
		},
	})

	tests.push({
		name: `${dir}/ has README.md`,
		fn: () => {
			assert(existsSync(join(fullDir, 'README.md')), `Missing README.md in ${dir}/`)
		},
	})

	tests.push({
		name: `${dir}/package.json has a deploy script`,
		fn: () => {
			const pkgPath = join(fullDir, 'package.json')
			if (!existsSync(pkgPath)) throw new Error(`Missing package.json in ${dir}/`)
			const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
			assert(pkg.scripts && pkg.scripts.deploy, `package.json in ${dir}/ missing "deploy" script`)
		},
	})

	tests.push({
		name: `${dir}/README.md has required sections`,
		fn: () => {
			const readmePath = join(fullDir, 'README.md')
			if (!existsSync(readmePath)) throw new Error(`Missing README.md in ${dir}/`)
			const readme = readFileSync(readmePath, 'utf8').toLowerCase()

			const missing = []
			for (const sectionAlts of REQUIRED_README_SECTIONS) {
				// Check if any alternative appears in the README
				const found = sectionAlts.some(alt => readme.includes(alt.toLowerCase()))
				if (!found) {
					missing.push(sectionAlts[0])
				}
			}

			assert(missing.length === 0, `README.md in ${dir}/ missing sections: ${missing.join(', ')}`)
		},
	})
}

export default tests
export { tests }
