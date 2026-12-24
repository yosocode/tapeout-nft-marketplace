# TapeOut NFT Marketplace (unofficial concept)

A static, TapeOut-themed NFT marketplace concept website with a **Main account only** (no Demo account) and a local **faucet**.

> Unofficial community concept. Not affiliated with or endorsed by TapeOut or X Layer. All collections and NFTs are original example artwork.

Live site: https://yosocode.github.io/tapeout-nft-marketplace/

## Main account
- Connects an injected browser wallet (MetaMask, Rabby, or another EVM wallet) with `eth_requestAccounts`. A wallet that already shared its address is restored with the read-only `eth_accounts`.
- Shows the wallet address, the network, and the **real $BEM balance** on BNB Chain, read with a read-only `eth_call` (`balanceOf`) on the BEM token `0x5ce033B2bFCa3Af30b3e8C8457DeaF776A8b695a` (8 decimals). If the wallet is on another network, the balance is read through a public read-only BNB Chain RPC.
- Never asks for a private key or seed phrase, and never sends or signs a transaction.
- **Live on-chain $BEM buying and selling is not deployed.**

## Faucet
- Inside the Main account, a connected wallet can claim **500 faucet $BEM (test)** once per hour.
- The faucet balance is stored in the browser (localStorage), separately for each wallet address. It is labeled "faucet $BEM (test)" everywhere and shown separately from the real on-chain $BEM balance.
- Faucet $BEM (test) has no value, cannot be withdrawn, and is not real $BEM.

## Marketplace (local, faucet $BEM only)
- 5 original example collections (Circuit Sigils, Tape Reels, DeWEB Nodes, Fab X Wafers, TapeTape Agents), 8 example NFTs each, with original procedural SVG circuit artwork.
- Explore with collection filters, search, status filter and sorting; collection pages; NFT detail pages with traits, offers and item activity.
- **Mint** an NFT for 25 faucet $BEM (test).
- **Buy** a listed NFT with faucet $BEM (test).
- **Sell**: list your NFT (simulated collectors may buy it over time) or accept an offer on an NFT you own.
- **Offers**: make an offer (held in escrow), cancel it, accept or decline offers on your NFTs.
- **Profile**: wallet details, faucet and real $BEM balances, owned, listed, offers made, offers received, activity, and a reset for this wallet's local data. No deposit or withdraw.
- **Activity** feed with masked collector names (for example `Ci*****x` or `0x7a3f…2a91`).

All mints, listings, offers, buys and sales are **local to this browser**. Nothing is written on-chain, and the example listings are not on-chain listings.

## Run locally
```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Tests
```bash
node --test tests/logic.test.js
python3 tests/browser_test.py   # needs Python Playwright + Google Chrome
```

## Structure
- `index.html`: page shell
- `css/styles.css`: styling (original design)
- `js/art.js`: original procedural SVG artwork
- `js/logic.js`: faucet and marketplace logic (no DOM, unit tested)
- `js/app.js`: UI, routing, local state, read-only wallet connection
- `tests/`: unit and browser tests

## Redesign and TapeCode-Test1 (real X Layer collection)
- The site uses an original dark marketplace layout inspired by the structure of OpenSea, Magic Eden and OKX (no copied logos).
- **TapeCode-Test1** (X Layer, chain 196, ERC-721 `0x0e91460D6823C711643e650A9a4C0cc21DE41614`) has a collection page `#/collection/tapecode-test1` and item pages `#/tapecode/<id>`.
  - Owners, tokenURI and metadata (images, traits) are read live from X Layer RPC and nft.taperelay.com.
  - `data/tapecode-owners.json` is an owner snapshot used only to find token numbers (for paging and "Owned by me"); displayed owners are re-read live.
- OKB List / Buy / Offer buttons are shown disabled and marked **Not live** until `TapeOutMarketplaceOKB` is deployed and `MARKETPLACE` in `js/tapecode.js` is set.
- Listings on OKX belong to OKX's marketplace contracts and cannot be bought through our contract.
- Contract source: `contracts/src/TapeOutMarketplaceOKB.sol`; tests: `cd contracts && node script/compile.js && node --test test/marketplace.test.js`.
