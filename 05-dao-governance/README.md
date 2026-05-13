# ASI DAO — Governance Contract

A production-quality DAO governance contract for ASI:Chain DevNet. Implements proposal creation, token-weighted voting, quorum requirements, timelock execution, and proposal lifecycle management.

- **Network**: ASI:Chain DevNet
- **Contract**: [`dao.rho`](./dao.rho)
- **Deploy script**: [`deploy.mjs`](./deploy.mjs)
- **Discovery channel**: `@"asi_dao_v1"`

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                        dao.rho deploy                            │
│                                                                  │
│   ┌──────────────────────┐       ┌────────────────────────────┐  │
│   │  DAO (public)        │       │  DAOAdmin (capability)     │  │
│   │                      │       │                            │  │
│   │ createProposal       │       │ registerVoter              │  │
│   │ vote                 │       │ setQuorum                  │  │
│   │ execute              │       │ setVotingPeriod            │  │
│   │ cancel               │       │                            │  │
│   │ getProposal          │       │                            │  │
│   │ getVoteWeight        │       │                            │  │
│   │ getConfig            │       │                            │  │
│   │ getProposalCount     │       │                            │  │
│   └───────────┬──────────┘       └──────────────┬─────────────┘  │
│               │                                 │                │
│         bundle+{DAO}                   bundle+{DAOAdmin}         │
│               │                                 │                │
│               ▼                                 ▼                │
│           daoUri                            adminUri             │
│         (public — on                     (private —             │
│          @"asi_dao_v1")                   admin only)            │
│                                                                  │
│   ┌──────────── shared private state (new block) ─────────────┐  │
│   │  proposals: { id → { title, action, forVotes, ... } }     │  │
│   │  voters: { addr → weight }                                │  │
│   │  config: { quorum, votingPeriod, proposalThreshold }      │  │
│   │  nextId: counter                                          │  │
│   └───────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘

Proposal Lifecycle:
  createProposal → [active] → vote → vote → ... → [endBlock passed]
                                                        │
                                    ┌───────────────────┼───────────────┐
                                    ▼                   ▼               ▼
                               succeeded           defeated         cancelled
                                    │
                                    ▼
                               executed
```

---

## Public API

### Query methods

| Channel call | Returns |
|---|---|
| `DAO!("getProposal", id, *ack)` | proposal map or error |
| `DAO!("getVoteWeight", addr, *ack)` | integer weight |
| `DAO!("getConfig", *ack)` | config map |
| `DAO!("getProposalCount", *ack)` | integer |

### Action methods

| Channel call | Returns |
|---|---|
| `DAO!("createProposal", proposer, title, desc, action, startBlock, *ack)` | `("ok", id)` or error |
| `DAO!("vote", voter, proposalId, support, currentBlock, *ack)` | `("ok", weight)` or error |
| `DAO!("execute", proposalId, currentBlock, *ack)` | `("executed", action)` or error/defeated |
| `DAO!("cancel", caller, proposalId, *ack)` | `"ok"` or error |

### Admin methods

| Channel call | Returns |
|---|---|
| `DAOAdmin!("registerVoter", addr, weight, *ack)` | `"ok"` or error |
| `DAOAdmin!("setQuorum", newQuorum, *ack)` | `"ok"` or error |
| `DAOAdmin!("setVotingPeriod", newPeriod, *ack)` | `"ok"` or error |

---

## Correctness Invariants

| ID | Invariant |
|---|---|
| **I1** | `proposals` always holds exactly one message |
| **I2** | `voters` always holds exactly one message |
| **I3** | `config` always holds exactly one message |
| **I4** | `nextId` always holds exactly one message (≥ 1) |
| **I5** | Each voter can only vote once per proposal |
| **I6** | Quorum: total votes cast ≥ config.quorum for success |
| **I7** | A proposal can only be executed once, only if succeeded |

---

## Deploying

```bash
npm install
PRIVATE_KEY=<64-hex> npm run deploy
```

### Phlo budget

| Operation | Recommended phlo |
|---|---|
| Deploy (initial) | `3_000_000` |
| `createProposal` | `500_000` |
| `vote` | `500_000` |
| `execute` | `500_000` |
| `registerVoter` | `300_000` |
| Read methods | `100_000` |

---

## Interaction Examples

### Setup and create a proposal

```rholang
// Register voters with weights
DAOAdmin!("registerVoter", "1111Alice...", 100, *ack)
DAOAdmin!("registerVoter", "1111Bob...", 50, *ack)
DAOAdmin!("registerVoter", "1111Carol...", 75, *ack)

// Alice creates a proposal (starts at block 1000)
DAO!("createProposal", "1111Alice...", "Treasury Grant", "Fund dev team 5000 tokens", "grant:dev:5000", 1000, *ack)
// Returns ("ok", 1)
```

### Vote and execute

```rholang
// Alice votes for (at block 1010)
DAO!("vote", "1111Alice...", 1, true, 1010, *ack)

// Bob votes for (at block 1020)
DAO!("vote", "1111Bob...", 1, true, 1020, *ack)

// After voting period ends (block > 1050), execute
DAO!("execute", 1, 1051, *ack)
// Returns ("executed", "grant:dev:5000") — quorum met (150 >= 100), for > against
```

---

## Security Considerations

- **Block number oracle.** Rholang has no native `block.number`. The `currentBlock` parameter is caller-provided. In production, integrate a trusted block oracle or use deploy timestamps.
- **Vote weight manipulation.** Admin controls voter registration. In production, derive weights from on-chain token balances via a snapshot mechanism.
- **Proposal threshold.** Prevents spam proposals. Only voters with weight ≥ `proposalThreshold` can propose.
- **No on-chain execution.** The `action` field is an opaque string. Integrate with an executor contract for automated on-chain dispatch.
- **Quorum gaming.** Set quorum high enough to prevent minority capture.

---

## Project Layout

```
05-dao-governance/
├── dao.rho              # The DAO governance contract
├── deploy.mjs           # CLI deploy script
├── deployment.json      # Written after successful deploy
├── package.json
└── README.md
```
