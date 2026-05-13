# ASI Escrow — Two-Party Escrow with Arbiter

A production-quality escrow contract for ASI:Chain DevNet. Supports deposit, release, refund, dispute resolution, partial release, and timeout-based auto-refund.

- **Network**: ASI:Chain DevNet
- **Contract**: [`escrow.rho`](./escrow.rho)
- **Deploy script**: [`deploy.mjs`](./deploy.mjs)
- **Discovery channel**: `@"asi_escrow_v1"`

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                       escrow.rho deploy                          │
│                                                                  │
│   ┌─────────────────────┐         ┌───────────────────────────┐  │
│   │  Escrow (public)    │         │  EscrowAdmin (capability) │  │
│   │                     │         │                           │  │
│   │ deposit             │         │ create                    │  │
│   │ release             │         │                           │  │
│   │ refund              │         │                           │  │
│   │ dispute             │         │                           │  │
│   │ partialRelease      │         │                           │  │
│   │ timeout             │         │                           │  │
│   │ getStatus           │         │                           │  │
│   │ getBalance          │         │                           │  │
│   │ getParties          │         │                           │  │
│   └──────────┬──────────┘         └─────────────┬─────────────┘  │
│              │                                  │                │
│        bundle+{Escrow}                 bundle+{EscrowAdmin}      │
│              │                                  │                │
│              ▼                                  ▼                │
│         escrowUri                          adminUri              │
│       (public — on                       (private —             │
│        @"asi_escrow_v1")                  create only)           │
│                                                                  │
│   ┌──────────── shared private state (new block) ─────────────┐  │
│   │                        state                              │  │
│   │  { status, buyer, seller, arbiter, amount,                │  │
│   │    deposited, deadline }                                  │  │
│   └───────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘

State Machine:
  uninitialized → created → funded → released
                                   → refunded
                                   → disputed → resolved (partial release)
                                              → released
                                              → refunded
```

---

## Public API

### Query methods

| Channel call | Returns |
|---|---|
| `Escrow!("getStatus", *ack)` | status string |
| `Escrow!("getBalance", *ack)` | deposited amount |
| `Escrow!("getParties", *ack)` | `(buyer, seller, arbiter)` |

### Action methods

| Channel call | Who | Returns |
|---|---|---|
| `Escrow!("deposit", caller, amount, *ack)` | buyer | `"ok"` or error |
| `Escrow!("release", caller, *ack)` | arbiter | `("released", seller, amount)` |
| `Escrow!("refund", caller, *ack)` | arbiter | `("refunded", buyer, amount)` |
| `Escrow!("dispute", caller, *ack)` | buyer/seller | `"ok"` or error |
| `Escrow!("partialRelease", caller, sellerAmt, buyerAmt, *ack)` | arbiter | `("resolved", ...)` |
| `Escrow!("timeout", caller, currentTime, *ack)` | buyer | `("refunded", ...)` or error |

### Admin methods

| Channel call | Returns |
|---|---|
| `EscrowAdmin!("create", buyer, seller, arbiter, amount, deadline, *ack)` | `"ok"` or error |

---

## Correctness Invariants

| ID | Invariant |
|---|---|
| **I1** | `state` always holds exactly one message |
| **I2** | Conservation: deposited = released + refunded (no value creation/loss) |
| **I3** | Only arbiter can release/refund/partialRelease |
| **I4** | Only buyer/seller can dispute |
| **I5** | Timeout only valid after deadline, only by buyer |
| **I6** | State transitions are monotonic (no backward transitions) |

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
| `create` | `500_000` |
| `deposit`, `release`, `refund` | `300_000` |
| `dispute`, `partialRelease` | `300_000` |
| Read methods | `100_000` |

---

## Interaction Examples

### Create and fund an escrow

```rholang
// Step 1: Admin creates the escrow
EscrowAdmin!("create", "1111Buyer...", "1111Seller...", "1111Arbiter...", 1000000, 1750000000000, *ack)

// Step 2: Buyer deposits
Escrow!("deposit", "1111Buyer...", 1000000, *ack)

// Step 3: Arbiter releases to seller
Escrow!("release", "1111Arbiter...", *ack)
```

### Dispute and partial release

```rholang
// Buyer disputes
Escrow!("dispute", "1111Buyer...", *ack)

// Arbiter splits: 700k to seller, 300k to buyer
Escrow!("partialRelease", "1111Arbiter...", 700000, 300000, *ack)
```

---

## Security Considerations

- **Arbiter trust.** The arbiter has full control over fund disposition. Choose a trusted third party or a multisig-controlled address.
- **Timeout oracle.** Rholang has no native block timestamp access. The `currentTime` parameter is caller-provided. In production, integrate a trusted time oracle.
- **Single-use.** Each escrow instance handles one transaction. Deploy a new instance for each deal.
- **No re-entrancy.** Channel linearity prevents re-entrancy — state is consumed atomically.

---

## Project Layout

```
03-escrow/
├── escrow.rho           # The escrow contract
├── deploy.mjs           # CLI deploy script
├── deployment.json      # Written after successful deploy
├── package.json
└── README.md
```
