# ASI Payment Splitter — Revenue Share Contract

A production-quality payment splitter for ASI:Chain DevNet. Implements payee registration with share weights, proportional fund distribution, pull-based withdrawal, and immutable share locking.

- **Network**: ASI:Chain DevNet
- **Contract**: [`payment-splitter.rho`](./payment-splitter.rho)
- **Deploy script**: [`deploy.mjs`](./deploy.mjs)
- **Discovery channel**: `@"asi_splitter_v1"`

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                   payment-splitter.rho deploy                    │
│                                                                  │
│   ┌──────────────────────┐       ┌────────────────────────────┐  │
│   │  Splitter (public)   │       │  SplitterAdmin (capability)│  │
│   │                      │       │                            │  │
│   │ deposit              │       │ addPayee                   │  │
│   │ withdraw             │       │ lock                       │  │
│   │ getShares            │       │                            │  │
│   │ getOwed              │       │                            │  │
│   │ getTotalShares       │       │                            │  │
│   │ getTotalDeposited    │       │                            │  │
│   │ getBalance           │       │                            │  │
│   │ isLocked             │       │                            │  │
│   └───────────┬──────────┘       └──────────────┬─────────────┘  │
│               │                                 │                │
│       bundle+{Splitter}              bundle+{SplitterAdmin}      │
│               │                                 │                │
│               ▼                                 ▼                │
│          splitterUri                       adminUri              │
│        (public — on                      (private —             │
│         @"asi_splitter_v1")               admin only)            │
│                                                                  │
│   ┌──────────── shared private state (new block) ─────────────┐  │
│   │  payees: { addr → shares }                                │  │
│   │  balances: { addr → alreadyPaid }                         │  │
│   │  pool: integer (unallocated funds)                        │  │
│   │  totalShares: integer                                     │  │
│   │  totalDeposited: integer (all-time deposits)              │  │
│   │  locked: boolean                                          │  │
│   └───────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘

Revenue Flow:
  deposit(amount) → pool += amount → totalDeposited += amount

  withdraw(payee):
    totalOwed = totalDeposited × (payeeShares / totalShares)
    owedNow = totalOwed − alreadyPaid
    pool -= owedNow
    alreadyPaid += owedNow
    → payee receives owedNow
```

---

## Public API

### Query methods

| Channel call | Returns |
|---|---|
| `Splitter!("getShares", addr, *ack)` | integer share weight (0 if not registered) |
| `Splitter!("getOwed", addr, *ack)` | integer amount currently withdrawable |
| `Splitter!("getTotalShares", *ack)` | integer sum of all shares |
| `Splitter!("getTotalDeposited", *ack)` | integer all-time deposits |
| `Splitter!("getBalance", *ack)` | integer remaining in pool |
| `Splitter!("isLocked", *ack)` | `true` / `false` |

### Action methods

| Channel call | Returns |
|---|---|
| `Splitter!("deposit", amount, *ack)` | `("ok", newTotalDeposited)` or error |
| `Splitter!("withdraw", payee, *ack)` | `("ok", withdrawnAmount)` or error |

### Admin methods

| Channel call | Returns |
|---|---|
| `SplitterAdmin!("addPayee", addr, shares, *ack)` | `("ok", newTotalShares)` or error |
| `SplitterAdmin!("lock", *ack)` | `"ok"` or error |

---

## Correctness Invariants

| ID | Invariant |
|---|---|
| **I1** | `payees` always holds exactly one message |
| **I2** | `balances` always holds exactly one message |
| **I3** | `pool` always holds exactly one message (integer ≥ 0) |
| **I4** | `totalShares` always holds exactly one message (integer ≥ 0) |
| **I5** | `totalDeposited` always holds exactly one message (integer ≥ 0) |
| **I6** | `locked` always holds exactly one message (boolean) |
| **I7** | Conservation: totalDeposited == sum(all withdrawals) + pool |
| **I8** | After lock, payee set and shares are immutable |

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
| `addPayee` | `500_000` |
| `deposit` | `300_000` |
| `withdraw` | `500_000` |
| `lock` | `200_000` |
| Read methods | `100_000` |

---

## Interaction Examples

### Setup payees and lock

```rholang
// Register three payees: Alice 50%, Bob 30%, Carol 20%
SplitterAdmin!("addPayee", "1111Alice...", 50, *ack)
SplitterAdmin!("addPayee", "1111Bob...", 30, *ack)
SplitterAdmin!("addPayee", "1111Carol...", 20, *ack)

// Lock shares — no more changes allowed
SplitterAdmin!("lock", *ack)
```

### Deposit and withdraw

```rholang
// Someone deposits 10000 tokens
Splitter!("deposit", 10000, *ack)

// Alice withdraws her share (10000 × 50/100 = 5000)
Splitter!("withdraw", "1111Alice...", *ack)
// Returns ("ok", 5000)

// Bob withdraws (10000 × 30/100 = 3000)
Splitter!("withdraw", "1111Bob...", *ack)
// Returns ("ok", 3000)

// Another deposit of 5000
Splitter!("deposit", 5000, *ack)

// Alice withdraws again (5000 × 50/100 = 2500)
Splitter!("withdraw", "1111Alice...", *ack)
// Returns ("ok", 2500)
```

### Check owed amount

```rholang
Splitter!("getOwed", "1111Carol...", *ack)
// Returns amount Carol can currently withdraw
```

---

## Security Considerations

- **Integer division.** Rholang integer division truncates. Small rounding dust may accumulate in the pool. This is by design — no value is lost, just not perfectly distributed.
- **Lock irreversibility.** Once locked, shares cannot be changed. Verify payee configuration before locking.
- **Pull model.** Payees must actively withdraw. Unclaimed funds remain in the pool indefinitely.
- **No payee removal.** Once added, a payee cannot be removed (even before lock). Deploy a new instance if the payee set needs to change.
- **Admin URI custody.** The admin URI controls payee registration and locking. Treat as a private key.

---

## Project Layout

```
07-payment-splitter/
├── payment-splitter.rho # The payment splitter contract
├── deploy.mjs           # CLI deploy script
├── deployment.json      # Written after successful deploy
├── package.json
└── README.md
```
