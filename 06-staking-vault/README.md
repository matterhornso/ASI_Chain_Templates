# ASI Staking Vault — Stake/Unstake with Reward Distribution

A production-quality staking vault for ASI:Chain DevNet. Implements stake/unstake, epoch-based reward calculation, reward claiming, compounding, and admin controls.

- **Network**: ASI:Chain DevNet
- **Contract**: [`staking.rho`](./staking.rho)
- **Deploy script**: [`deploy.mjs`](./deploy.mjs)
- **Discovery channel**: `@"asi_staking_v1"`

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                      staking.rho deploy                          │
│                                                                  │
│   ┌──────────────────────┐       ┌────────────────────────────┐  │
│   │  Staking (public)    │       │  StakingAdmin (capability) │  │
│   │                      │       │                            │  │
│   │ stake                │       │ addRewards                 │  │
│   │ unstake              │       │ setRewardRate              │  │
│   │ claimRewards         │       │ pause                      │  │
│   │ compound             │       │ unpause                    │  │
│   │ getStake             │       │                            │  │
│   │ getTotalStaked       │       │                            │  │
│   │ getRewardPool        │       │                            │  │
│   │ paused               │       │                            │  │
│   └───────────┬──────────┘       └──────────────┬─────────────┘  │
│               │                                 │                │
│        bundle+{Staking}               bundle+{StakingAdmin}      │
│               │                                 │                │
│               ▼                                 ▼                │
│          stakingUri                        adminUri              │
│        (public — on                      (private —             │
│         @"asi_staking_v1")                admin only)            │
│                                                                  │
│   ┌──────────── shared private state (new block) ─────────────┐  │
│   │  stakes: { addr → { amount, lastClaimEpoch, pending } }   │  │
│   │  config: { rewardRate, epochLength }                      │  │
│   │  rewardPool: integer                                      │  │
│   │  totalStaked: integer                                     │  │
│   │  paused: boolean                                          │  │
│   └───────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘

Reward Calculation:
  pending = stakedAmount × rewardRate × (currentEpoch − lastClaimEpoch)

  stake → accumulate pending → update lastClaimEpoch
  claim → pay out pending → reset to 0
  compound → add pending to stake → reset to 0
```

---

## Public API

### Query methods

| Channel call | Returns |
|---|---|
| `Staking!("getStake", addr, *ack)` | `{ "amount": N, "lastClaimEpoch": E, "pendingRewards": R }` |
| `Staking!("getTotalStaked", *ack)` | integer |
| `Staking!("getRewardPool", *ack)` | integer |
| `Staking!("paused", *ack)` | `true` / `false` |

### Action methods (gated by `paused`)

| Channel call | Returns |
|---|---|
| `Staking!("stake", staker, amount, currentEpoch, *ack)` | `("ok", newTotal)` or error |
| `Staking!("unstake", staker, amount, currentEpoch, *ack)` | `("ok", remaining)` or error |
| `Staking!("claimRewards", staker, currentEpoch, *ack)` | `("ok", rewardAmount)` or error |
| `Staking!("compound", staker, currentEpoch, *ack)` | `("ok", newStakeTotal)` or error |

### Admin methods

| Channel call | Returns |
|---|---|
| `StakingAdmin!("addRewards", amount, *ack)` | `("ok", newPoolTotal)` or error |
| `StakingAdmin!("setRewardRate", rate, *ack)` | `"ok"` or error |
| `StakingAdmin!("pause", *ack)` | `"ok"` or error |
| `StakingAdmin!("unpause", *ack)` | `"ok"` or error |

---

## Correctness Invariants

| ID | Invariant |
|---|---|
| **I1** | `stakes` always holds exactly one message |
| **I2** | `config` always holds exactly one message |
| **I3** | `rewardPool` always holds exactly one message (integer ≥ 0) |
| **I4** | `totalStaked` always holds exactly one message (integer ≥ 0) |
| **I5** | `paused` always holds exactly one message (boolean) |
| **I6** | Conservation: totalStaked == sum of all individual stake amounts |
| **I7** | Rewards claimed never exceed rewardPool |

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
| `stake`, `unstake` | `500_000` |
| `claimRewards`, `compound` | `500_000` |
| `addRewards` | `300_000` |
| Read methods | `100_000` |

---

## Interaction Examples

### Stake and earn rewards

```rholang
// Admin funds the reward pool
StakingAdmin!("addRewards", 1000000, *ack)

// Alice stakes 5000 tokens at epoch 100
Staking!("stake", "1111Alice...", 5000, 100, *ack)

// At epoch 110, Alice claims rewards (5000 × 1 × 10 = 50000)
Staking!("claimRewards", "1111Alice...", 110, *ack)
// Returns ("ok", 50000)
```

### Compound rewards

```rholang
// At epoch 120, Alice compounds (5000 × 1 × 10 = 50000 added to stake)
Staking!("compound", "1111Alice...", 120, *ack)
// Returns ("ok", 55000) — new stake is 5000 + 50000
```

---

## Security Considerations

- **Epoch oracle.** The `currentEpoch` parameter is caller-provided. In production, derive from block numbers or use a trusted oracle.
- **Reward pool solvency.** The contract prevents claiming more than the pool holds. Admin must keep the pool funded.
- **Reward rate changes.** Changing the rate does not retroactively affect pending rewards already calculated. Stakers should claim before rate changes.
- **No lock period.** This template allows immediate unstaking. Add a cooldown period for production use.

---

## Project Layout

```
06-staking-vault/
├── staking.rho          # The staking vault contract
├── deploy.mjs           # CLI deploy script
├── deployment.json      # Written after successful deploy
├── package.json
└── README.md
```
