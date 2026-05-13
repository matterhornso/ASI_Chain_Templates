# ASI Multisig — N-of-M Threshold Signature Wallet

A production-quality multisig wallet for ASI:Chain DevNet. Implements propose/approve/execute pattern with configurable threshold, duplicate approval prevention, and owner management.

- **Network**: ASI:Chain DevNet
- **Contract**: [`multisig.rho`](./multisig.rho)
- **Deploy script**: [`deploy.mjs`](./deploy.mjs)
- **Discovery channel**: `@"asi_multisig_v1"`

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                      multisig.rho deploy                         │
│                                                                  │
│   ┌──────────────────────┐       ┌────────────────────────────┐  │
│   │  Multisig (public)   │       │  MultisigAdmin (capability)│  │
│   │                      │       │                            │  │
│   │ propose              │       │ init                       │  │
│   │ approve              │       │ addOwner                   │  │
│   │ getProposal          │       │ removeOwner               │  │
│   │ getConfig            │       │ changeThreshold            │  │
│   │ getProposalCount     │       │                            │  │
│   └───────────┬──────────┘       └──────────────┬─────────────┘  │
│               │                                 │                │
│         bundle+{Multisig}              bundle+{MultisigAdmin}    │
│               │                                 │                │
│               ▼                                 ▼                │
│          msigUri                           adminUri              │
│        (public — on                      (private —             │
│         @"asi_multisig_v1")               governance)           │
│                                                                  │
│   ┌──────────── shared private state (new block) ─────────────┐  │
│   │  config: { owners: [...], threshold: N }                  │  │
│   │  proposals: { id → { action, approvals, executed } }      │  │
│   │  nextId: counter                                          │  │
│   └───────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘

Proposal Lifecycle:
  propose (1 approval) → approve → approve → ... → threshold met → EXECUTED
```

---

## Public API

### Query methods

| Channel call | Returns |
|---|---|
| `Multisig!("getConfig", *ack)` | `{ "owners": [...], "threshold": N }` |
| `Multisig!("getProposal", id, *ack)` | proposal map or error |
| `Multisig!("getProposalCount", *ack)` | integer |

### Action methods (owners only)

| Channel call | Returns |
|---|---|
| `Multisig!("propose", signer, action, *ack)` | `("proposed", id)` or `("executed", id, action)` |
| `Multisig!("approve", signer, proposalId, *ack)` | `("approved", count, threshold)` or `("executed", ...)` |

### Admin methods

| Channel call | Returns |
|---|---|
| `MultisigAdmin!("init", owners, threshold, *ack)` | `"ok"` or error |
| `MultisigAdmin!("addOwner", addr, *ack)` | `("ok", newOwnersList)` or error |
| `MultisigAdmin!("changeThreshold", n, *ack)` | `"ok"` or error |

---

## Correctness Invariants

| ID | Invariant |
|---|---|
| **I1** | `config` always holds exactly one message |
| **I2** | `proposals` always holds exactly one message |
| **I3** | `nextId` always holds exactly one message (≥ 1) |
| **I4** | threshold ≤ length(owners) at all times |
| **I5** | Each proposal can only be executed once |
| **I6** | Each signer can only approve a proposal once |
| **I7** | Only current owners can propose or approve |

---

## Deploying

```bash
npm install
PRIVATE_KEY=<64-hex> npm run deploy
```

### Phlo budget

| Operation | Recommended phlo |
|---|---|
| Deploy (initial) | `2_000_000` |
| `init` | `500_000` |
| `propose`, `approve` | `500_000` |
| Read methods | `100_000` |

---

## Interaction Examples

### Initialize a 2-of-3 multisig

```rholang
MultisigAdmin!("init", ["1111Alice...", "1111Bob...", "1111Carol..."], 2, *ack)
```

### Propose and approve

```rholang
// Alice proposes an action (her approval is auto-counted)
Multisig!("propose", "1111Alice...", "transfer:1111Dest...:1000000", *ack)
// Returns ("proposed", 1)

// Bob approves — threshold met, auto-executes
Multisig!("approve", "1111Bob...", 1, *ack)
// Returns ("executed", 1, "transfer:1111Dest...:1000000")
```

---

## Security Considerations

- **Owner set integrity.** Owner management should go through the proposal flow in production. The admin methods are provided for initial setup.
- **Threshold validation.** The contract prevents setting threshold > owner count.
- **Duplicate prevention.** Each signer can only approve once per proposal.
- **Action encoding.** The `action` field is an opaque string. Integrate with an executor contract for on-chain action dispatch.

---

## Project Layout

```
04-multisig/
├── multisig.rho         # The multisig contract
├── deploy.mjs           # CLI deploy script
├── deployment.json      # Written after successful deploy
├── package.json
└── README.md
```
