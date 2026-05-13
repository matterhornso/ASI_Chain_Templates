#!/usr/bin/env node
// ============================================================================
// Rholang Static Analyzer — ASI:Chain DevNet
// ============================================================================
//
// Performs offline static analysis on .rho files, checking for common errors
// and DevNet-incompatible patterns.
//
// Usage:
//   node tools/rholang-analyzer.mjs contracts/fungible-token.rho   # single file
//   node tools/rholang-analyzer.mjs --all                          # all templates
//   node tools/rholang-analyzer.mjs --all --online                 # + on-chain parse
//
// Exit codes:
//   0 — all checks pass (or only warnings)
//   1 — one or more checks failed
// ============================================================================

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

const VALIDATOR_URL = 'https://ihmps4dkpg.execute-api.us-east-1.amazonaws.com/prod/bb93eaa595aaddf6912e372debc73eef/endpoint_0/HTTP_API'

// ============================================================================
// Analysis checks
// ============================================================================

/**
 * Check 1: Channel linearity
 * State channels must be restored after consumption. We identify state channels
 * as those initialized at the top level of the contract (before any `contract`
 * keyword) and NOT created inside contract bodies (temporary channels).
 *
 * Heuristic: channels ending in "Ch" that are created inside `new` blocks
 * within contract bodies are temporary one-shot channels and are excluded.
 */
function checkChannelLinearity(source) {
	const issues = []
	const lines = source.split('\n')
	const stateChannels = identifyStateChannels(source)

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]
		if (line.trim().startsWith('//')) continue

		const singleForRegex = /for\s*\(\s*[@*]?\w+\s*<-\s*(\w+)\s*\)/g
		let match
		while ((match = singleForRegex.exec(line)) !== null) {
			const channelName = match[1]
			if (!stateChannels.has(channelName)) continue

			const restorePattern = new RegExp(`\\b${escapeRegex(channelName)}\\s*!\\s*\\(`)
			const blockEnd = findBlockEnd(lines, i)
			// Strip comments before checking for restore pattern
			const blockContent = lines.slice(i, blockEnd + 1)
				.map(l => l.replace(/\/\/.*$/, ''))
				.join('\n')

			if (!restorePattern.test(blockContent)) {
				issues.push({
					line: i + 1,
					severity: 'error',
					message: `State channel '${channelName}' consumed at line ${i + 1} but never restored in this block`,
					check: 'channel-linearity',
				})
			}
		}
	}

	return issues
}

/**
 * Identify state channels: channels declared in the outermost new block
 * and initialized with a value BEFORE the first contract definition.
 * Excludes temporary channels (created inside contract bodies).
 */
function identifyStateChannels(source) {
	const stateChannels = new Set()
	const lines = source.split('\n')

	// Find the first `contract` keyword line
	let firstContractLine = lines.length
	for (let i = 0; i < lines.length; i++) {
		if (/^\s*contract\b/.test(lines[i])) {
			firstContractLine = i
			break
		}
	}

	// Collect all `new` declarations that appear BEFORE the first contract
	for (let i = 0; i < firstContractLine; i++) {
		const line = lines[i]
		const newMatch = /\bnew\s+([^{]+?)\s+in\s*\{/.exec(line)
		if (newMatch) {
			const names = newMatch[1].split(',')
				.map(n => n.trim().split('(')[0].split('`')[0].trim())
				.filter(n => n && !n.includes('`') && /^\w+$/.test(n))
			for (const name of names) {
				stateChannels.add(name)
			}
		}
	}

	// Only keep channels that are actually initialized with a value
	const confirmed = new Set()
	for (const name of stateChannels) {
		// Check for initialization: name!(value) appearing before the first contract
		const initBlock = lines.slice(0, firstContractLine + 5).join('\n')
		const initPattern = new RegExp(`\\b${escapeRegex(name)}!\\s*\\(`)
		if (initPattern.test(initBlock)) {
			confirmed.add(name)
		}
	}

	// Remove non-state channels
	const exclude = new Set([
		'stdout', 'insertArbitrary', 'lookup', 'ack', 'ret', 'result',
		'reply', 'callback', 'ch', 'msg', 'world', 'Nil',
	])
	for (const name of exclude) {
		confirmed.delete(name)
	}
	for (const ch of confirmed) {
		if (/Uri(Ch)?$/i.test(ch)) confirmed.delete(ch)
		if (/^[A-Z]/.test(ch)) confirmed.delete(ch)
	}

	return confirmed
}

/**
 * Check 2: JOIN pattern enforcement
 * Detect nested for blocks reading multiple state channels instead of a JOIN.
 */
function checkJoinPatterns(source) {
	const issues = []
	const lines = source.split('\n')
	const stateChannels = identifyStateChannels(source)

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]
		if (line.trim().startsWith('//')) continue

		const outerFor = /for\s*\(\s*[@*]?\w+\s*<-\s*(\w+)\s*\)\s*\{/.exec(line)
		if (outerFor) {
			const outerChannel = outerFor[1]
			if (!stateChannels.has(outerChannel)) continue

			for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
				const innerLine = lines[j]
				if (innerLine.trim().startsWith('//')) continue
				const innerFor = /for\s*\(\s*[@*]?\w+\s*<-\s*(\w+)\s*\)\s*\{/.exec(innerLine)
				if (innerFor) {
					const innerChannel = innerFor[1]
					if (!stateChannels.has(innerChannel)) continue

					issues.push({
						line: i + 1,
						severity: 'warning',
						message: `Nested for on '${outerChannel}' (line ${i + 1}) and '${innerChannel}' (line ${j + 1}) — consider using a JOIN: for (@a <- ${outerChannel}; @b <- ${innerChannel})`,
						check: 'join-pattern',
					})
					break
				}
			}
		}
	}

	return issues
}

/**
 * Check 3: Banned DevNet patterns
 */
function checkBannedPatterns(source) {
	const issues = []
	const lines = source.split('\n')

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]
		if (line.trim().startsWith('//')) continue

		if (/\bSome\s*\(/.test(line)) {
			issues.push({
				line: i + 1, severity: 'error',
				message: 'Some(...) pattern matching is not supported on ASI:Chain DevNet',
				check: 'banned-some-none',
			})
		}

		if (/\bNone\b/.test(line)) {
			issues.push({
				line: i + 1, severity: 'error',
				message: 'None pattern matching is not supported on ASI:Chain DevNet',
				check: 'banned-some-none',
			})
		}

		if (/\blet\b/.test(line)) {
			const block = lines.slice(i, Math.min(i + 4, lines.length)).join(' ')
			if (/\blet\b[^]*?\bin\b/.test(block)) {
				issues.push({
					line: i + 1, severity: 'error',
					message: 'let...in syntax is not supported on ASI:Chain DevNet',
					check: 'banned-let-in',
				})
			}
		}

		if (/\bSet\s*\(/.test(line)) {
			issues.push({
				line: i + 1, severity: 'error',
				message: 'Set(...) constructor not supported — use {} literals',
				check: 'banned-constructors',
			})
		}

		if (/\bMap\s*\(/.test(line)) {
			issues.push({
				line: i + 1, severity: 'error',
				message: 'Map(...) constructor not supported — use {} literals',
				check: 'banned-constructors',
			})
		}
	}

	return issues
}

/**
 * Check 4: Event format consistency
 */
function checkEventFormat(source) {
	const issues = []
	const lines = source.split('\n')

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]
		if (line.trim().startsWith('//')) continue

		const stdoutMatch = /stdout!\s*\(\s*\(/.exec(line)
		if (stdoutMatch) {
			const tupleContent = extractTupleContent(lines, i)
			if (tupleContent && tupleContent.startsWith('"Event"')) {
				const parts = splitTupleParts(tupleContent)
				if (parts.length < 3) {
					issues.push({
						line: i + 1, severity: 'warning',
						message: `Event tuple should have at least 3 parts: ("Event", "ContractName", "Type", ...args) — found ${parts.length} parts`,
						check: 'event-format',
					})
				}
			}
		}
	}

	return issues
}

/**
 * Check 5: Registry publication check
 */
function checkRegistryPublication(source) {
	const issues = []
	const lines = source.split('\n')

	if (!/insertArbitrary/.test(source)) return issues

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]
		if (line.trim().startsWith('//')) continue

		if (/insertArbitrary!\s*\(/.test(line)) {
			const callBlock = lines.slice(i, Math.min(i + 3, lines.length)).join(' ')
			if (!/bundle\+/.test(callBlock) && !/bundle\s*\+/.test(callBlock)) {
				const argMatch = /insertArbitrary!\s*\(\s*([^,]+)/.exec(callBlock)
				if (argMatch) {
					const arg = argMatch[1].trim()
					const bundlePattern = new RegExp(`bundle\\+\\s*\\{\\s*\\*?${escapeRegex(arg.replace(/^\*/, ''))}`)
					if (!bundlePattern.test(source)) {
						issues.push({
							line: i + 1, severity: 'warning',
							message: `Registry publication without bundle+ wrapping — consider using bundle+{${arg}} for the registered value`,
							check: 'registry-bundle',
						})
					}
				}
			}
		}
	}

	return issues
}

/**
 * Check 6: ASI:Chain DevNet syntax validation (online mode)
 */
async function checkOnlineSyntax(source) {
	const issues = []

	try {
		const res = await fetch(`${VALIDATOR_URL}/api/explore-deploy`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ term: source }),
			signal: AbortSignal.timeout(30000),
		})

		const text = await res.text()

		if (!res.ok) {
			if (text.includes('SyntaxError') || text.includes('ParseError') || text.includes('parse')) {
				issues.push({ line: 0, severity: 'error', message: `On-chain parse error: ${text.slice(0, 200)}`, check: 'online-syntax' })
			}
		} else {
			if (typeof text === 'string' && (text.includes('SyntaxError') || text.includes('ParseError'))) {
				issues.push({ line: 0, severity: 'error', message: `On-chain parse error: ${text.slice(0, 200)}`, check: 'online-syntax' })
			}
		}
	} catch (err) {
		const msg = err.name === 'TimeoutError'
			? 'Online validation timed out (30s) — endpoint may be down'
			: `Online validation failed: ${err.message}`
		issues.push({ line: 0, severity: 'warning', message: msg, check: 'online-syntax' })
	}

	return issues
}

// ============================================================================
// Helpers
// ============================================================================

function escapeRegex(str) {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function findBlockEnd(lines, startLine) {
	let depth = 0
	let started = false
	for (let i = startLine; i < lines.length; i++) {
		for (const ch of lines[i]) {
			if (ch === '{') { depth++; started = true }
			if (ch === '}') { depth-- }
			if (started && depth === 0) return i
		}
	}
	return Math.min(startLine + 50, lines.length - 1)
}

function extractTupleContent(lines, startLine) {
	const combined = lines.slice(startLine, Math.min(startLine + 5, lines.length)).join(' ')
	const match = /stdout!\s*\(\s*\(([^)]*(?:\([^)]*\))*[^)]*)\)/.exec(combined)
	return match ? match[1].trim() : null
}

function splitTupleParts(content) {
	const parts = []
	let depth = 0
	let current = ''
	for (const ch of content) {
		if (ch === '(' || ch === '[' || ch === '{') depth++
		if (ch === ')' || ch === ']' || ch === '}') depth--
		if (ch === ',' && depth === 0) { parts.push(current.trim()); current = '' }
		else { current += ch }
	}
	if (current.trim()) parts.push(current.trim())
	return parts
}

// ============================================================================
// File discovery
// ============================================================================

function discoverTemplateFiles() {
	const templates = []
	const dirs = readdirSync(ROOT).filter(d => {
		const full = join(ROOT, d)
		return statSync(full).isDirectory() && /^\d{2}-/.test(d)
	}).sort()

	for (const dir of dirs) {
		const fullDir = join(ROOT, dir)
		const rhoFiles = readdirSync(fullDir).filter(f => f.endsWith('.rho'))
		for (const rho of rhoFiles) {
			templates.push({ dir, file: rho, path: join(fullDir, rho) })
		}
	}
	return templates
}

// ============================================================================
// Report formatting
// ============================================================================

function formatReport(results) {
	let hasErrors = false
	const output = []

	output.push('')
	output.push('╔══════════════════════════════════════════════════════════════════╗')
	output.push('║          Rholang Static Analyzer — ASI:Chain DevNet            ║')
	output.push('╚══════════════════════════════════════════════════════════════════╝')
	output.push('')

	for (const result of results) {
		const errors = result.issues.filter(i => i.severity === 'error')
		const warnings = result.issues.filter(i => i.severity === 'warning')

		let status
		if (errors.length > 0) { status = '✗ FAIL'; hasErrors = true }
		else if (warnings.length > 0) { status = '⚠ WARN' }
		else { status = '✓ PASS' }

		output.push(`  ${status}  ${result.file}`)

		for (const issue of result.issues) {
			const icon = issue.severity === 'error' ? '✗' : '⚠'
			const lineInfo = issue.line > 0 ? `:${issue.line}` : ''
			output.push(`         ${icon} [${issue.check}]${lineInfo} ${issue.message}`)
		}

		if (result.issues.length === 0) {
			output.push(`         All checks passed (linearity, joins, banned patterns, events, registry)`)
		}
		output.push('')
	}

	const total = results.length
	const passed = results.filter(r => r.issues.filter(i => i.severity === 'error').length === 0).length
	const failed = total - passed
	const totalWarnings = results.reduce((sum, r) => sum + r.issues.filter(i => i.severity === 'warning').length, 0)

	output.push('──────────────────────────────────────────────────────────────────')
	output.push(`  Summary: ${total} files analyzed, ${passed} passed, ${failed} failed, ${totalWarnings} warnings`)
	output.push('──────────────────────────────────────────────────────────────────')
	output.push('')

	return { text: output.join('\n'), hasErrors }
}

// ============================================================================
// Main
// ============================================================================

async function analyzeFile(filePath, online = false) {
	const source = readFileSync(filePath, 'utf8')

	const issues = [
		...checkChannelLinearity(source),
		...checkJoinPatterns(source),
		...checkBannedPatterns(source),
		...checkEventFormat(source),
		...checkRegistryPublication(source),
	]

	if (online) {
		const onlineIssues = await checkOnlineSyntax(source)
		issues.push(...onlineIssues)
	}

	return { file: filePath, issues }
}

async function main() {
	const args = process.argv.slice(2)
	const online = args.includes('--online')
	const allMode = args.includes('--all')
	const fileArgs = args.filter(a => !a.startsWith('--'))

	let files = []

	if (allMode) {
		const templates = discoverTemplateFiles()
		files = templates.map(t => t.path)
		if (files.length === 0) {
			console.error('No template .rho files found. Run from the template library root.')
			process.exit(1)
		}
	} else if (fileArgs.length > 0) {
		files = fileArgs.map(f => resolve(f))
	} else {
		console.log('Usage:')
		console.log('  node tools/rholang-analyzer.mjs <file.rho>        # single file')
		console.log('  node tools/rholang-analyzer.mjs --all             # all templates')
		console.log('  node tools/rholang-analyzer.mjs --all --online    # + on-chain parse check')
		process.exit(0)
	}

	console.log(`  Mode: ${online ? 'offline + online (explore-deploy endpoint)' : 'offline only (no network required)'}`)
	console.log(`  Files: ${files.length}`)
	console.log('')

	const results = []
	for (const file of files) {
		const result = await analyzeFile(file, online)
		result.file = basename(file)
		results.push(result)
	}

	const { text, hasErrors } = formatReport(results)
	console.log(text)
	process.exit(hasErrors ? 1 : 0)
}

// ============================================================================
// Exports for testing
// ============================================================================
export {
	checkChannelLinearity,
	checkJoinPatterns,
	checkBannedPatterns,
	checkEventFormat,
	checkRegistryPublication,
	checkOnlineSyntax,
	analyzeFile,
	discoverTemplateFiles,
}

// Only run main() when executed directly
const runningDirectly = import.meta.url === `file://${process.argv[1]}` ||
	process.argv[1]?.endsWith('rholang-analyzer.mjs')

if (runningDirectly) {
	main().catch(err => { console.error(`Fatal: ${err.message}`); process.exit(1) })
}
