# ASI:Chain Rholang Template Library

Production-quality smart contract templates for ASI:Chain DevNet. Each template is a standalone project with a complete Rholang contract, deploy script, and comprehensive documentation.

- **Network**: ASI:Chain DevNet (BlockDAG, CBC Casper consensus)
- **Language**: Rholang (concurrent process calculus, rho-calculus)
- **Signing**: Blake2b-256 + secp256k1 (DER)
- **Gas**: Phlo (Phlogiston)

---

## Templates

| # | Template | Description | Complexity |
|---|----------|-------------|------------|
| 01 | [Fungible Token](./01-fungible-token/) | ERC20-equivalent with mint/burn/pause, OCAP admin, allowances | ★★★ |
| 02 | [NFT / Non-Fungible Token](./02-nft/) | Mint with metadata, transfer, approval/operator, enumeration | ★★★ |
| 03 | [Escrow](./03-escrow/) | Two-party escrow with arbiter, deposit/release/refund/dispute, timeout, partial release | ★★★ |
| 04 | [Multisig Wallet](./04-multisig/) | N-of-M threshold signatures, propose/approve/execute, owner management | ★★★★ |
| 05 | [DAO Governance](./05-dao-governance/) | Proposal creation, token-weighted voting, quorum, timelock execution | ★★★★★ |
| 06 | [Staking Vault](./06-staking-vault/) | Stake/unstake, reward distribution, compound rewards, admin controls | ★★★★ |
| 07 | [Payment Splitter](./07-payment-splitter/) | Register payees with shares, deposit, proportional withdrawal, immutable lock | ★★★ |

---

## Common Patterns

All templates follow these ASI:Chain DevNet-verified patterns:

- **State as messages on channels** — no global variables; state channels hold exactly one message at all times
- **Channel linearity** — every `for (@x <- ch)` is paired with `ch!(...)` on ALL code paths (including errors)
- **JOIN for atomicity** — multi-state operations use `for (@a <- ch1; @b <- ch2)` not nested `for`
- **OCAP admin** — admin authority = possession of a capability channel, not address comparison
- **Map lookups** — `map.contains(key)` + `map.get(key)` (NOT `None`/`Some` — unsupported on DevNet)
- **Event logging** — `stdout!(("Event", "ContractName", "EventType", ...args))` for off-chain indexers
- **Registry publication** — `rho:registry:insertArbitrary` with `bundle+` for public facets

---

## Quick Start

Each template follows the same workflow:

```bash
cd <template-directory>
npm install

# Export your ASI:Chain DevNet private key (64 hex chars, no 0x prefix)
export PRIVATE_KEY=<your-key>

# Deploy
npm run deploy
```

### Prerequisites

1. **Node.js ≥ 18.17**
2. **ASI:Chain DevNet account** — create at [wallet.dev.asichain.io](https://wallet.dev.asichain.io)
3. **Test tokens** — fund via the [faucet](https://faucet.dev.asichain.io)
4. **Private key** — export from wallet Settings → Export Key

---

## Network Endpoints

| Component | URL |
|-----------|-----|
| Wallet IDE | https://wallet.dev.asichain.io |
| Block Explorer | https://explorer.dev.asichain.io |
| Faucet | https://faucet.dev.asichain.io |
| GraphQL Indexer | https://indexer.dev.asichain.io/v1/graphql |
| Documentation | https://docs.asichain.io |

---

## Testing & Static Analysis

The library includes automated testing infrastructure and a Rholang static analyzer.

### Run Tests

```bash
npm test
```

Runs 4 test suites (101 tests total):
- **Structure tests** — verifies all templates have required files and README sections
- **Syntax validation** — runs static analyzer on all contracts + negative fixtures
- **Invariant verification** — confirms correctness documentation and API coverage
- **Deploy script tests** — validates proto3 serialization and signing algorithm

### Static Analyzer

```bash
# Offline analysis (no network required)
npm run validate

# With on-chain syntax validation via ASI:Chain DevNet
npm run validate:online
```

The analyzer checks for:
- Channel linearity violations (state consumed but not restored)
- Nested `for` that should be JOINs (race condition risk)
- Banned DevNet patterns (`Some`/`None`, `let...in`, `Set()`/`Map()`)
- Event format consistency
- Registry publication without `bundle+` wrapping

---

## Verification

Every deploy script writes a `deployment.json` with the deploy ID, block number, and status. Verify any deployment:

```bash
curl -sS -X POST 'https://indexer.dev.asichain.io/v1/graphql' \
  -H 'Content-Type: application/json' \
  --data '{"query":"{ deployments(where: {deploy_id: {_eq: \"<DEPLOY_ID>\"}}) { deploy_id errored error_message block_number block_hash } }"}'
```

---

## License

MIT
