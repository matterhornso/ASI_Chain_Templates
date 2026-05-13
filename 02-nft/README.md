# ASI NFT — Non-Fungible Token

A full-featured NFT contract for ASI:Chain DevNet, written in Rholang. Supports minting with metadata, ownership transfer, single-token approvals, blanket operator approvals, and enumeration.

- **Network**: ASI:Chain DevNet
- **Contract**: [`nft.rho`](./nft.rho)
- **Deploy script**: [`deploy.mjs`](./deploy.mjs)
- **Discovery channel**: `@"asi_nft_v1"`

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        nft.rho deploy                           │
│                                                                 │
│   ┌────────────────────┐          ┌──────────────────────────┐  │
│   │   NFT (public)     │          │   NFTAdmin (capability)  │  │
│   │                    │          │                          │  │
│   │ ownerOf            │          │ mint                     │  │
│   │ tokenURI           │          │ pause                    │  │
│   │ totalSupply        │          │ unpause                  │  │
│   │ tokenByIndex       │          │                          │  │
│   │ tokensOfOwner      │          │                          │  │
│   │ getApproved        │          │                          │  │
│   │ isApprovedForAll   │          │                          │  │
│   │ transfer           │          │                          │  │
│   │ approve            │          │                          │  │
│   │ setApprovalForAll  │          │                          │  │
│   │ paused             │          │                          │  │
│   └─────────┬──────────┘          └────────────┬─────────────┘  │
│             │                                  │                │
│       bundle+{NFT}                    bundle+{NFTAdmin}         │
│             │                                  │                │
│     rho:registry:insertArbitrary    rho:registry:insertArbitrary│
│             │                                  │                │
│             ▼                                  ▼                │
│        nftFacetUri                       adminFacetUri          │
│      (public — on                      (private — mint         │
│       @"asi_nft_v1")                    authority only)         │
│                                                                 │
│   ┌──────────── shared private state (new block) ────────────┐  │
│   │  owners  │  metadata  │  approvals  │  operators         │  │
│   │                    nextId  │  paused                      │  │
│   └──────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

### OCAP admin model

Admin authority = possession of `adminFacetUri`. Only the admin can mint new tokens and pause/unpause the contract. No on-chain owner address.

---

## Public API

### Read methods

| Channel call | Returns |
|---|---|
| `NFT!("totalSupply", *ack)` | integer — number of minted tokens |
| `NFT!("ownerOf", tokenId, *ack)` | address string or error |
| `NFT!("tokenURI", tokenId, *ack)` | metadata URI string or error |
| `NFT!("tokenByIndex", idx, *ack)` | token ID at index (0-based) |
| `NFT!("tokensOfOwner", addr, *ack)` | owners map (filter client-side) |
| `NFT!("getApproved", tokenId, *ack)` | approved address or `""` |
| `NFT!("isApprovedForAll", owner, operator, *ack)` | `true` / `false` |
| `NFT!("paused", *ack)` | `true` / `false` |

### User methods (gated by `paused`)

| Channel call | Returns |
|---|---|
| `NFT!("transfer", from, to, tokenId, *ack)` | `"ok"` or error |
| `NFT!("approve", owner, spender, tokenId, *ack)` | `"ok"` or error |
| `NFT!("setApprovalForAll", owner, operator, approved, *ack)` | `"ok"` or error |

### Admin methods (require `adminFacetUri`)

| Channel call | Returns |
|---|---|
| `NFTAdmin!("mint", to, metadataUri, *ack)` | `("ok", newTokenId)` |
| `NFTAdmin!("pause", *ack)` | `"ok"` or error |
| `NFTAdmin!("unpause", *ack)` | `"ok"` or error |

---

## Correctness Invariants

| ID | Invariant |
|---|---|
| **I1** | `owners` always holds exactly one message (map: tokenId → addr) |
| **I2** | `metadata` always holds exactly one message (map: tokenId → uri) |
| **I3** | `approvals` always holds exactly one message (map: tokenId → addr) |
| **I4** | `operators` always holds exactly one message (map: "owner:operator" → bool) |
| **I5** | `nextId` always holds exactly one message (integer ≥ 1) |
| **I6** | `paused` always holds exactly one message (boolean) |
| **I7** | totalSupply == size(owners map) at every observable state |
| **I8** | Every token in owners has a corresponding entry in metadata |

---

## Deploying

### Prerequisites

1. Node.js ≥ 18.17
2. Funded ASI:Chain DevNet key — [wallet](https://wallet.dev.asichain.io) + [faucet](https://faucet.dev.asichain.io)

### Deploy

```bash
npm install
PRIVATE_KEY=<64-hex> npm run deploy
```

### Phlo budget

| Operation | Recommended phlo |
|---|---|
| Deploy (initial) | `3_000_000` |
| `mint` | `500_000` |
| `transfer` | `500_000` |
| `approve`, `setApprovalForAll` | `300_000` |
| Read methods | `100_000` |

---

## Interaction Examples

### Mint an NFT

```rholang
new lookup(`rho:registry:lookup`), adminCh, ack in {
  lookup!(`rho:id:<ADMIN_URI>`, *adminCh) |
  for (NFTAdmin <- adminCh) {
    NFTAdmin!("mint", "1111RecipientAddr...", "ipfs://QmMetadataHash...", *ack) |
    for (@result <- ack) { Nil }
  }
}
```

### Transfer an NFT

```rholang
new lookup(`rho:registry:lookup`), nftCh, ack in {
  lookup!(`rho:id:<NFT_URI>`, *nftCh) |
  for (NFT <- nftCh) {
    NFT!("transfer", "1111FromAddr...", "1111ToAddr...", 1, *ack) |
    for (@result <- ack) { Nil }
  }
}
```

### Query owner

```rholang
new lookup(`rho:registry:lookup`), nftCh, ack, stdout(`rho:io:stdout`) in {
  lookup!(`rho:id:<NFT_URI>`, *nftCh) |
  for (NFT <- nftCh) {
    NFT!("ownerOf", 1, *ack) |
    for (@owner <- ack) { stdout!(("owner of token 1:", owner)) }
  }
}
```

---

## Security Considerations

- **Admin URI custody.** `adminFacetUri` controls minting. Treat as a private key.
- **No on-chain caller identity.** Rholang has no `msg.sender`. Authorization is OCAP — possession of the channel IS permission. Transfer validation relies on the caller providing correct `from`.
- **Approval clearing.** Single-token approvals are cleared on transfer (standard ERC721 behavior).
- **Operator trust.** `setApprovalForAll` grants blanket transfer rights. Only approve trusted operators.

---

## Project Layout

```
02-nft/
├── nft.rho              # The NFT contract
├── deploy.mjs           # CLI deploy script
├── deployment.json      # Written after successful deploy
├── package.json
└── README.md
```
