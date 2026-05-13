#!/usr/bin/env node
// ============================================================================
// ASI Sample Token (ASIS) — Deploy Script
// ============================================================================
// Signs and submits fungible-token.rho to ASI:Chain DevNet, polls the GraphQL
// indexer for block inclusion, writes deployment.json.
//
// Usage:
//   PRIVATE_KEY=<64-hex> node deploy.mjs
//   PRIVATE_KEY=<64-hex> PHLO_LIMIT=3000000 node deploy.mjs
// ============================================================================

import { secp256k1 as secp } from '@noble/curves/secp256k1'
import { blake2b } from '@noble/hashes/blake2b'
import { bytesToHex, hexToBytes, utf8ToBytes, concatBytes } from '@noble/hashes/utils'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// --- Network config ---
const NET = {
	validatorUrl: 'https://ihmps4dkpg.execute-api.us-east-1.amazonaws.com/prod/bb93eaa595aaddf6912e372debc73eef/endpoint_0/HTTP_API',
	indexerUrl: 'https://indexer.dev.asichain.io/v1/graphql',
	explorerUrl: 'https://explorer.dev.asichain.io',
	shardId: 'root',
}

// --- Proto3 helpers ---
function encodeVarint(value) {
	const bytes = []
	let v = BigInt(value)
	while (v > 127n) { bytes.push(Number((v & 0xffn) | 0x80n)); v >>= 7n }
	bytes.push(Number(v))
	return new Uint8Array(bytes)
}
const tag = (field, wire) => encodeVarint((field << 3) | wire)

function pbString(field, value) {
	if (!value) return new Uint8Array(0)
	const bytes = utf8ToBytes(value)
	return concatBytes(tag(field, 2), encodeVarint(bytes.length), bytes)
}
function pbInt64(field, value) {
	if (!value) return new Uint8Array(0)
	return concatBytes(tag(field, 0), encodeVarint(value))
}

// --- Deploy ---
async function deploy(term, privateKeyHex, phloLimit) {
	const privateKey = hexToBytes(privateKeyHex)
	const timestamp = Date.now()

	const blocksRes = await fetch(`${NET.validatorUrl}/api/blocks/1`)
	if (!blocksRes.ok) throw new Error(`Block lookup failed: ${blocksRes.status}`)
	const blocks = await blocksRes.json()
	const validAfterBlockNumber = blocks?.[0]?.blockNumber ?? 0

	const projection = concatBytes(
		pbString(2, term),
		pbInt64(3, timestamp),
		pbInt64(7, 1),
		pbInt64(8, phloLimit),
		pbInt64(10, validAfterBlockNumber),
		pbString(11, NET.shardId),
	)
	const hash = blake2b(projection, { dkLen: 32 })
	const sigObj = secp.sign(hash, privateKey, { lowS: true })
	const sig = sigObj.toDERRawBytes()
	const pub = secp.getPublicKey(privateKey, false)

	const body = {
		data: { term, timestamp, phloPrice: 1, phloLimit, validAfterBlockNumber, shardId: NET.shardId, language: 'rholang' },
		deployer: bytesToHex(pub),
		signature: bytesToHex(sig),
		sigAlgorithm: 'secp256k1',
	}

	const res = await fetch(`${NET.validatorUrl}/api/deploy`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	})
	const text = await res.text()
	if (!res.ok) throw new Error(`Deploy failed (${res.status}): ${text}`)
	const match = text.match(/[0-9a-f]{100,}/i)
	if (!match) throw new Error(`Unexpected response: ${text}`)
	return { deployId: match[0], timestamp, validAfterBlockNumber }
}

// --- Confirmation polling ---
async function waitForConfirmation(deployId, { timeoutMs = 180_000, pollMs = 10_000 } = {}) {
	const query = `query($id: String!) {
    deployments(where: {deploy_id: {_eq: $id}}) {
      deploy_id errored error_message block_number block_hash
    }
  }`
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		try {
			const res = await fetch(NET.indexerUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ query, variables: { id: deployId } }),
			})
			const json = await res.json()
			const row = json?.data?.deployments?.[0]
			if (row) return row
		} catch (err) {
			process.stderr.write(`  (poll error: ${err.message})\n`)
		}
		await new Promise(r => setTimeout(r, pollMs))
	}
	return null
}

// --- Main ---
async function main() {
	const privateKey = process.env.PRIVATE_KEY
	if (!privateKey) {
		console.error('error: PRIVATE_KEY env var required (64 hex chars, no 0x prefix)')
		process.exit(1)
	}
	if (!/^[0-9a-fA-F]{64}$/.test(privateKey)) {
		console.error('error: PRIVATE_KEY must be 64 hex chars')
		process.exit(1)
	}

	const contractPath = resolve(__dirname, 'fungible-token.rho')
	const term = readFileSync(contractPath, 'utf8')
	const phloLimit = Number(process.env.PHLO_LIMIT ?? 3_000_000)

	console.log('Deploying ASI Sample Token (ASIS) to ASI:Chain DevNet')
	console.log(`  contract        fungible-token.rho`)
	console.log(`  phlo limit      ${phloLimit.toLocaleString()}`)

	const { deployId, timestamp, validAfterBlockNumber } = await deploy(term, privateKey, phloLimit)

	console.log(`\n  deploy id       ${deployId}`)
	console.log(`  explorer        ${NET.explorerUrl}/transaction/${deployId}`)
	console.log(`  validAfter      ${validAfterBlockNumber}`)
	console.log(`\n  waiting for block inclusion (≤3 min)…`)

	const status = await waitForConfirmation(deployId)

	const deployment = {
		network: 'asi-chain-devnet',
		contract: 'ASI Sample Token (ASIS) — Fungible Token',
		deployId,
		timestamp,
		validAfterBlockNumber,
		phloLimit,
		status: status ? (status.errored ? 'errored' : 'confirmed') : 'pending',
		blockNumber: status?.block_number ?? null,
		blockHash: status?.block_hash ?? null,
		errored: status?.errored ?? null,
		errorMessage: status?.error_message ?? null,
		explorerUrl: `${NET.explorerUrl}/transaction/${deployId}`,
		discoveryChannel: '@"asi_stoken_v1"',
		verification: {
			method: 'ASI:Chain GraphQL indexer',
			endpoint: NET.indexerUrl,
		},
	}

	const outPath = resolve(__dirname, 'deployment.json')
	writeFileSync(outPath, JSON.stringify(deployment, null, 2))
	console.log(`\n  ${status?.errored === false ? '✓' : '⚠'} block ${status?.block_number ?? 'pending'}`)
	console.log(`  Wrote deployment.json`)
}

main().catch(err => { console.error(err); process.exit(1) })
