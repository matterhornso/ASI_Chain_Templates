#!/usr/bin/env node
// ============================================================================
// Test Runner — ASI:Chain Template Library
// ============================================================================
//
// Runs all test suites and reports results.
// Usage: node tests/run-all.mjs
//        npm test
// ============================================================================

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ANSI colors
const c = {
	reset: '\x1b[0m',
	bold: '\x1b[1m',
	red: '\x1b[31m',
	green: '\x1b[32m',
	yellow: '\x1b[33m',
	cyan: '\x1b[36m',
	dim: '\x1b[2m',
}

class TestRunner {
	constructor() {
		this.suites = []
		this.totalPassed = 0
		this.totalFailed = 0
		this.totalSkipped = 0
	}

	async runSuite(name, importPath) {
		const suite = { name, tests: [], passed: 0, failed: 0, skipped: 0 }
		console.log(`\n${c.bold}${c.cyan}━━━ ${name} ━━━${c.reset}`)

		try {
			const mod = await import(importPath)
			const tests = mod.default || mod.tests

			if (!tests || !Array.isArray(tests)) {
				console.log(`  ${c.yellow}⚠ No tests exported from ${importPath}${c.reset}`)
				suite.skipped = 1
				this.totalSkipped++
				this.suites.push(suite)
				return
			}

			for (const test of tests) {
				const startTime = Date.now()
				try {
					await test.fn()
					const elapsed = Date.now() - startTime
					console.log(`  ${c.green}✓${c.reset} ${test.name} ${c.dim}(${elapsed}ms)${c.reset}`)
					suite.passed++
					this.totalPassed++
				} catch (err) {
					const elapsed = Date.now() - startTime
					console.log(`  ${c.red}✗${c.reset} ${test.name} ${c.dim}(${elapsed}ms)${c.reset}`)
					console.log(`    ${c.red}${err.message}${c.reset}`)
					if (err.expected !== undefined && err.actual !== undefined) {
						console.log(`    ${c.dim}expected: ${JSON.stringify(err.expected)}${c.reset}`)
						console.log(`    ${c.dim}actual:   ${JSON.stringify(err.actual)}${c.reset}`)
					}
					suite.failed++
					this.totalFailed++
				}
			}
		} catch (err) {
			console.log(`  ${c.red}✗ Suite failed to load: ${err.message}${c.reset}`)
			suite.failed = 1
			this.totalFailed++
		}

		this.suites.push(suite)
	}

	printSummary() {
		const total = this.totalPassed + this.totalFailed + this.totalSkipped
		console.log(`\n${c.bold}══════════════════════════════════════════════════════════════${c.reset}`)
		console.log(`${c.bold}  Test Results${c.reset}`)
		console.log(`${c.bold}══════════════════════════════════════════════════════════════${c.reset}`)
		console.log(`  ${c.green}Passed:  ${this.totalPassed}${c.reset}`)
		if (this.totalFailed > 0) {
			console.log(`  ${c.red}Failed:  ${this.totalFailed}${c.reset}`)
		}
		if (this.totalSkipped > 0) {
			console.log(`  ${c.yellow}Skipped: ${this.totalSkipped}${c.reset}`)
		}
		console.log(`  Total:   ${total}`)
		console.log(`${c.bold}══════════════════════════════════════════════════════════════${c.reset}`)

		if (this.totalFailed === 0) {
			console.log(`\n  ${c.green}${c.bold}All tests passed.${c.reset}\n`)
		} else {
			console.log(`\n  ${c.red}${c.bold}${this.totalFailed} test(s) failed.${c.reset}\n`)
		}
	}
}

async function main() {
	console.log(`${c.bold}╔══════════════════════════════════════════════════════════════╗${c.reset}`)
	console.log(`${c.bold}║       ASI:Chain Template Library — Test Suite               ║${c.reset}`)
	console.log(`${c.bold}╚══════════════════════════════════════════════════════════════╝${c.reset}`)

	const runner = new TestRunner()

	await runner.runSuite('Structure Tests', resolve(__dirname, 'structure.test.mjs'))
	await runner.runSuite('Syntax Validation Tests', resolve(__dirname, 'syntax.test.mjs'))
	await runner.runSuite('Invariant Verification Tests', resolve(__dirname, 'invariants.test.mjs'))
	await runner.runSuite('Deploy Script Tests', resolve(__dirname, 'deploy.test.mjs'))

	runner.printSummary()
	process.exit(runner.totalFailed > 0 ? 1 : 0)
}

main().catch(err => {
	console.error(`Fatal: ${err.message}`)
	process.exit(1)
})
