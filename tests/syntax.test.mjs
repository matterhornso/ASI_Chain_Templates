// ============================================================================
// Syntax Validation Tests — run static analyzer on all templates + fixtures
// ============================================================================

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
	checkChannelLinearity,
	checkBannedPatterns,
	analyzeFile,
	discoverTemplateFiles,
} from '../tools/rholang-analyzer.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURES = resolve(__dirname, 'fixtures')

function assert(condition, message) {
	if (!condition) throw new Error(message)
}

const tests = []

// ─── Template validation: all templates should pass ───

const templates = discoverTemplateFiles()

for (const template of templates) {
	tests.push({
		name: `Template ${template.dir}/${template.file} passes all static checks`,
		fn: async () => {
			const result = await analyzeFile(template.path, false)
			const errors = result.issues.filter(i => i.severity === 'error')
			if (errors.length > 0) {
				const details = errors.map(e => `  line ${e.line}: [${e.check}] ${e.message}`).join('\n')
				throw new Error(`${errors.length} error(s) in ${template.file}:\n${details}`)
			}
		},
	})
}

// ─── Negative fixtures: should be caught by the analyzer ───

tests.push({
	name: 'Fixture: invalid-missing-restore.rho triggers channel-linearity error',
	fn: async () => {
		const result = await analyzeFile(resolve(FIXTURES, 'invalid-missing-restore.rho'), false)
		const linearityErrors = result.issues.filter(i => i.check === 'channel-linearity')
		assert(
			linearityErrors.length > 0,
			`Expected channel-linearity error but got none. Issues: ${JSON.stringify(result.issues)}`,
		)
	},
})

tests.push({
	name: 'Fixture: invalid-nested-for.rho triggers join-pattern warning',
	fn: async () => {
		const result = await analyzeFile(resolve(FIXTURES, 'invalid-nested-for.rho'), false)
		const joinWarnings = result.issues.filter(i => i.check === 'join-pattern')
		assert(
			joinWarnings.length > 0,
			`Expected join-pattern warning but got none. Issues: ${JSON.stringify(result.issues)}`,
		)
	},
})

tests.push({
	name: 'Fixture: invalid-let-in.rho triggers banned-let-in error',
	fn: async () => {
		const result = await analyzeFile(resolve(FIXTURES, 'invalid-let-in.rho'), false)
		const letErrors = result.issues.filter(i => i.check === 'banned-let-in')
		assert(
			letErrors.length > 0,
			`Expected banned-let-in error but got none. Issues: ${JSON.stringify(result.issues)}`,
		)
	},
})

tests.push({
	name: 'Fixture: invalid-some-none.rho triggers banned-some-none error',
	fn: async () => {
		const result = await analyzeFile(resolve(FIXTURES, 'invalid-some-none.rho'), false)
		const someNoneErrors = result.issues.filter(i => i.check === 'banned-some-none')
		assert(
			someNoneErrors.length > 0,
			`Expected banned-some-none error but got none. Issues: ${JSON.stringify(result.issues)}`,
		)
	},
})

tests.push({
	name: 'Fixture: valid-minimal.rho passes all checks with no errors',
	fn: async () => {
		const result = await analyzeFile(resolve(FIXTURES, 'valid-minimal.rho'), false)
		const errors = result.issues.filter(i => i.severity === 'error')
		assert(
			errors.length === 0,
			`Expected no errors but got ${errors.length}: ${JSON.stringify(errors)}`,
		)
	},
})

// ─── Unit tests for individual checks ───

tests.push({
	name: 'checkBannedPatterns detects Some(...)',
	fn: () => {
		const source = 'match data.get(key) {\n  Some(value) => { ack!(value) }\n}'
		const issues = checkBannedPatterns(source)
		const someErrors = issues.filter(i => i.check === 'banned-some-none')
		assert(someErrors.length > 0, 'Should detect Some(...)')
	},
})

tests.push({
	name: 'checkBannedPatterns detects None',
	fn: () => {
		const source = 'match data.get(key) {\n  None => { ack!("not found") }\n}'
		const issues = checkBannedPatterns(source)
		const noneErrors = issues.filter(i => i.check === 'banned-some-none')
		assert(noneErrors.length > 0, 'Should detect None')
	},
})

tests.push({
	name: 'checkBannedPatterns detects Map(...) constructor',
	fn: () => {
		const source = 'new store in { store!(Map("a", 1, "b", 2)) }'
		const issues = checkBannedPatterns(source)
		const mapErrors = issues.filter(i => i.check === 'banned-constructors')
		assert(mapErrors.length > 0, 'Should detect Map(...)')
	},
})

tests.push({
	name: 'checkBannedPatterns detects Set(...) constructor',
	fn: () => {
		const source = 'new store in { store!(Set(1, 2, 3)) }'
		const issues = checkBannedPatterns(source)
		const setErrors = issues.filter(i => i.check === 'banned-constructors')
		assert(setErrors.length > 0, 'Should detect Set(...)')
	},
})

tests.push({
	name: 'checkBannedPatterns ignores comments',
	fn: () => {
		const source = '// Some(value) is not supported\n// None is banned\nnew x in { x!(1) }'
		const issues = checkBannedPatterns(source)
		assert(issues.length === 0, `Should ignore comments, got: ${JSON.stringify(issues)}`)
	},
})

tests.push({
	name: 'checkChannelLinearity detects missing restore on state channel',
	fn: () => {
		const source = 'new counter in {\n  counter!(0) |\n  contract @"bad"(ack) = {\n    for (@n <- counter) {\n      ack!(n + 1)\n    }\n  }\n}'
		const issues = checkChannelLinearity(source)
		const errors = issues.filter(i => i.check === 'channel-linearity')
		assert(errors.length > 0, 'Should detect missing counter restore')
	},
})

tests.push({
	name: 'checkChannelLinearity passes when state channel is restored',
	fn: () => {
		const source = 'new counter in {\n  counter!(0) |\n  contract @"good"(ack) = {\n    for (@n <- counter) {\n      counter!(n + 1) | ack!(n + 1)\n    }\n  }\n}'
		const issues = checkChannelLinearity(source)
		const errors = issues.filter(i => i.check === 'channel-linearity' && i.severity === 'error')
		assert(errors.length === 0, `Should pass, got: ${JSON.stringify(errors)}`)
	},
})

export default tests
export { tests }
