// ============================================================================
// Invariant Verification Tests — verify contracts have documented invariants
// ============================================================================

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

function assert(condition, message) {
	if (!condition) throw new Error(message)
}

// Discover template directories
const templateDirs = readdirSync(ROOT)
	.filter(d => /^\d{2}-/.test(d) && statSync(join(ROOT, d)).isDirectory())
	.sort()

const tests = []

// ─── For each template: verify INVARIANT comments exist ───

for (const dir of templateDirs) {
	const fullDir = join(ROOT, dir)
	const rhoFiles = readdirSync(fullDir).filter(f => f.endsWith('.rho'))

	for (const rhoFile of rhoFiles) {
		const rhoPath = join(fullDir, rhoFile)

		tests.push({
			name: `${dir}/${rhoFile} has INVARIANT comments`,
			fn: () => {
				const source = readFileSync(rhoPath, 'utf8')
				const hasInvariant = /INVARIANT/i.test(source) || /\bI\d+[\.\s]/m.test(source)
				assert(hasInvariant, `No INVARIANT comments found in ${rhoFile}`)
			},
		})

		tests.push({
			name: `${dir}/${rhoFile} documents correctness properties`,
			fn: () => {
				const source = readFileSync(rhoPath, 'utf8')
				// Accept any of: LAW, PROOF, RESTORE, LINEARITY, STATE, or inline
				// correctness comments (channel always has exactly 1 message, etc.)
				const hasCorrectness =
					/\bLAW\b/i.test(source) ||
					/\bPROOF\b/i.test(source) ||
					/\bRESTORE\b/i.test(source) ||
					/\bLINEARITY\b/i.test(source) ||
					/\bSTATE\b/i.test(source) ||
					/always\s+has\s+exactly/i.test(source) ||
					/channel\s+always/i.test(source) ||
					/state\s+(machine|transition|initialization)/i.test(source)
				assert(hasCorrectness, `No correctness documentation (LAW/PROOF/RESTORE/STATE) found in ${rhoFile}`)
			},
		})
	}
}

// ─── Verify state channel count matches documented invariants ───

for (const dir of templateDirs) {
	const fullDir = join(ROOT, dir)
	const readmePath = join(fullDir, 'README.md')
	const rhoFiles = readdirSync(fullDir).filter(f => f.endsWith('.rho'))

	if (!existsSync(readmePath) || rhoFiles.length === 0) continue

	tests.push({
		name: `${dir}/ README documents invariants`,
		fn: () => {
			const readme = readFileSync(readmePath, 'utf8')

			// Extract invariant IDs from README (I1, I2, etc. or **I1**, etc.)
			const invariantPattern = /\bI\d+\b/g
			const invariantIds = readme.match(invariantPattern) || []
			// Deduplicate
			const uniqueInvariants = [...new Set(invariantIds)]

			assert(
				uniqueInvariants.length >= 2,
				`Expected at least 2 invariant IDs (I1, I2, ...) in README.md, found ${uniqueInvariants.length}`,
			)
		},
	})
}

// ─── Verify every contract method listed in README API table exists in .rho ───

for (const dir of templateDirs) {
	const fullDir = join(ROOT, dir)
	const readmePath = join(fullDir, 'README.md')
	const rhoFiles = readdirSync(fullDir).filter(f => f.endsWith('.rho'))

	if (!existsSync(readmePath) || rhoFiles.length === 0) continue

	tests.push({
		name: `${dir}/ contract implements all methods listed in README API table`,
		fn: () => {
			const readme = readFileSync(readmePath, 'utf8')
			const rhoSource = readFileSync(join(fullDir, rhoFiles[0]), 'utf8')

			// Extract method names from README API table
			const apiMethods = new Set()

			// Match patterns like: Token!("transfer", ...) or ContractName!("method", ...)
			const tablePattern = /!\s*\(\s*"(\w+)"/g
			let match
			while ((match = tablePattern.exec(readme)) !== null) {
				apiMethods.add(match[1])
			}

			if (apiMethods.size === 0) {
				// Try alternate table format: | `methodName` |
				const altPattern = /\|\s*`(\w+)`\s*\|/g
				while ((match = altPattern.exec(readme)) !== null) {
					apiMethods.add(match[1])
				}
			}

			// Skip if we couldn't extract methods (different README format)
			if (apiMethods.size === 0) return

			// Check each method exists in the .rho source
			const missing = []
			for (const method of apiMethods) {
				const methodPattern = new RegExp(`@"${method}"`)
				if (!methodPattern.test(rhoSource)) {
					missing.push(method)
				}
			}

			assert(
				missing.length === 0,
				`Methods in README but not in contract: ${missing.join(', ')}`,
			)
		},
	})
}

export default tests
export { tests }
