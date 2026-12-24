// Local tests for TapeOutMarketplaceOKB on an in-process Ganache chain. No real network is used.
const assert = require("node:assert");
const fs = require("fs"), path = require("path");
const ganache = require("ganache");
const { ethers } = require("ethers");

const art = n => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "build", n + ".json"), "utf8"));
const OKB = ethers.parseEther;
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { console.log("FAIL -", name, "\n", e.message || e); process.exitCode = 1; } }
async function bal(a) { if (a && a.getAddress) a = await a.getAddress(); return BigInt(await provider.send("eth_getBalance", [a, "latest"])); }
async function reverts(p, why) { let failed = false; try { const t = await p; if (t && t.wait) { const r = await t.wait(); if (r.status === 0) failed = true; } } catch (e) { failed = true; } assert.ok(failed, "expected revert: " + why); }

async function main() {
  globalThis.provider = new ethers.BrowserProvider(ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 8, defaultBalance: 1000 } }));
  const [deployer, seller, buyer, bidder, bidder2, feeTo, other] = await Promise.all([0,1,2,3,4,5,6].map(i => provider.getSigner(i)));
  const nftArt = art("MockERC721"), mArt = art("TapeOutMarketplaceOKB"), rArt = art("RejectETH");
  const nft = await new ethers.ContractFactory(nftArt.abi, nftArt.bytecode, deployer).deploy();
  const feeBps = 200n; // 2% for fee tests
  const market = await new ethers.ContractFactory(mArt.abi, mArt.bytecode, deployer).deploy(await nft.getAddress(), await feeTo.getAddress(), feeBps);
  const M = await market.getAddress();
  const gas = {};

  const s = await seller.getAddress(), b = await buyer.getAddress();
  for (let i = 1; i <= 10; i++) await (await nft.mint(s, i)).wait();

  await test("constructor stores collection, fee and owner", async () => {
    assert.equal((await market.nft()).toLowerCase(), (await nft.getAddress()).toLowerCase());
    assert.equal(await market.feeBps(), feeBps);
    assert.equal((await market.owner()).toLowerCase(), (await deployer.getAddress()).toLowerCase());
  });

  await test("cannot list without owning the token or without approval", async () => {
    await reverts(market.connect(buyer).list(1, OKB("1"), { gasLimit: 600000 }), "not owner");
    await reverts(market.connect(seller).list(1, OKB("1"), { gasLimit: 600000 }), "not approved");
  });

  await test("seller lists after approving the marketplace; price must be > 0", async () => {
    await (await nft.connect(seller).approve(M, 1)).wait();
    await reverts(market.connect(seller).list(1, 0, { gasLimit: 600000 }), "price zero");
    const tx = await market.connect(seller).list(1, OKB("1"), { gasLimit: 400000 });
    const rc = await tx.wait(); gas.list = rc.gasUsed;
    const [ls, price, , valid] = await market.getListing(1);
    assert.equal(ls.toLowerCase(), s.toLowerCase()); assert.equal(price, OKB("1")); assert.equal(valid, true);
    assert.equal((await nft.ownerOf(1)).toLowerCase(), s.toLowerCase(), "non-custodial: NFT stays with seller");
  });

  await test("seller can update price; others cannot", async () => {
    await reverts(market.connect(other).updateListing(1, OKB("2"), { gasLimit: 600000 }), "not seller");
    await (await market.connect(seller).updateListing(1, OKB("2"), { gasLimit: 600000 })).wait();
    assert.equal((await market.getListing(1))[1], OKB("2"));
  });

  await test("buy requires exact OKB payment", async () => {
    await reverts(market.connect(buyer).buy(1, { value: OKB("1.9"), gasLimit: 600000 }), "underpaid");
    await reverts(market.connect(buyer).buy(1, { value: OKB("2.1"), gasLimit: 600000 }), "overpaid");
    await reverts(market.connect(seller).buy(1, { value: OKB("2"), gasLimit: 600000 }), "own listing");
  });

  await test("buy transfers NFT to buyer and pays seller minus fee, fee to feeRecipient", async () => {
    const sBefore = await bal(s), fBefore = await bal(await feeTo.getAddress());
    const bBefore = await bal(b);
    const rc = await (await market.connect(buyer).buy(1, { value: OKB("2"), gasLimit: 600000 })).wait(); gas.buy = rc.gasUsed;
    assert.equal((await nft.ownerOf(1)).toLowerCase(), b.toLowerCase());
    const fee = OKB("2") * feeBps / 10000n;
    assert.equal((await bal(await feeTo.getAddress())) - fBefore, fee);
    assert.equal((await market.getListing(1))[0], ethers.ZeroAddress);
    await reverts(market.connect(buyer).buy(1, { value: OKB("2"), gasLimit: 600000 }), "no longer listed");
  });

  await test("listing becomes invalid if seller moves the NFT; buy reverts; anyone can clear stale listing", async () => {
    await (await nft.connect(seller).setApprovalForAll(M, true)).wait();
    await (await market.connect(seller).list(2, OKB("1"), { gasLimit: 600000 })).wait();
    await (await nft.connect(seller).transferFrom(s, await other.getAddress(), 2)).wait();
    assert.equal((await market.getListing(2))[3], false);
    await reverts(market.connect(buyer).buy(2, { value: OKB("1"), gasLimit: 600000 }), "stale");
    await (await market.connect(other).cancelListing(2, { gasLimit: 600000 })).wait();
    assert.equal((await market.getListing(2))[0], ethers.ZeroAddress);
  });

  await test("seller can cancel own listing; others cannot cancel a valid listing", async () => {
    await (await market.connect(seller).list(3, OKB("1"), { gasLimit: 600000 })).wait();
    await reverts(market.connect(other).cancelListing(3, { gasLimit: 600000 }), "not seller");
    const rc = await (await market.connect(seller).cancelListing(3, { gasLimit: 600000 })).wait(); gas.cancel = rc.gasUsed;
    await reverts(market.connect(buyer).buy(3, { value: OKB("1"), gasLimit: 600000 }), "cancelled");
  });

  await test("offers escrow OKB, must outbid, previous bidder refunded", async () => {
    await reverts(market.connect(seller).makeOffer(4, 0, { value: OKB("1"), gasLimit: 600000 }), "owner offer");
    let rc = await (await market.connect(bidder).makeOffer(4, 0, { value: OKB("1"), gasLimit: 600000 })).wait(); gas.makeOffer = rc.gasUsed;
    await reverts(market.connect(bidder2).makeOffer(4, 0, { value: OKB("1"), gasLimit: 600000 }), "not higher");
    const b1Before = await bal(await bidder.getAddress());
    await (await market.connect(bidder2).makeOffer(4, 0, { value: OKB("1.5"), gasLimit: 600000 })).wait();
    assert.equal((await bal(await bidder.getAddress())) - b1Before, OKB("1"), "outbid refund");
    const [bd, amt, , active] = await market.getOffer(4);
    assert.equal(bd.toLowerCase(), (await bidder2.getAddress()).toLowerCase()); assert.equal(amt, OKB("1.5")); assert.equal(active, true);
  });

  await test("bidder can cancel offer and get escrow back", async () => {
    await reverts(market.connect(bidder).cancelOffer(4, { gasLimit: 600000 }), "not bidder");
    const before = await bal(await bidder2.getAddress());
    const rc = await (await market.connect(bidder2).cancelOffer(4, { gasLimit: 600000 })).wait(); gas.cancelOffer = rc.gasUsed;
    const gasCost = rc.gasUsed * rc.gasPrice;
    assert.equal((await bal(await bidder2.getAddress())) - before + gasCost, OKB("1.5"));
  });

  await test("owner accepts offer: NFT goes to bidder, seller gets OKB minus fee, listing cleared", async () => {
    await (await market.connect(seller).list(5, OKB("3"), { gasLimit: 600000 })).wait();
    await (await market.connect(bidder).makeOffer(5, 0, { value: OKB("2.5"), gasLimit: 600000 })).wait();
    await reverts(market.connect(other).acceptOffer(5, { gasLimit: 600000 }), "not owner");
    const sBefore = await bal(s);
    const rc = await (await market.connect(seller).acceptOffer(5, { gasLimit: 600000 })).wait(); gas.acceptOffer = rc.gasUsed;
    const gasCost = rc.gasUsed * rc.gasPrice;
    assert.equal((await nft.ownerOf(5)).toLowerCase(), (await bidder.getAddress()).toLowerCase());
    assert.equal((await bal(s)) - sBefore + gasCost, OKB("2.5") - OKB("2.5") * feeBps / 10000n);
    assert.equal((await market.getListing(5))[0], ethers.ZeroAddress);
    assert.equal((await market.getOffer(5))[0], ethers.ZeroAddress);
  });

  await test("expired offers cannot be accepted and can be refunded by anyone", async () => {
    const now = (await provider.getBlock("latest")).timestamp;
    await (await market.connect(bidder).makeOffer(6, now + 100, { value: OKB("1"), gasLimit: 600000 })).wait();
    await provider.send("evm_increaseTime", [200]); await provider.send("evm_mine", []);
    assert.equal((await market.getOffer(6))[3], false);
    await reverts(market.connect(seller).acceptOffer(6, { gasLimit: 600000 }), "expired");
    const before = await bal(await bidder.getAddress());
    await (await market.connect(other).refundExpiredOffer(6, { gasLimit: 600000 })).wait();
    assert.equal((await bal(await bidder.getAddress())) - before, OKB("1"));
  });

  await test("buyer with an escrowed offer on the same token is refunded when buying", async () => {
    await (await market.connect(seller).list(7, OKB("1"), { gasLimit: 600000 })).wait();
    await (await market.connect(buyer).makeOffer(7, 0, { value: OKB("0.5"), gasLimit: 600000 })).wait();
    const before = await bal(b);
    const rc = await (await market.connect(buyer).buy(7, { value: OKB("1"), gasLimit: 600000 })).wait();
    const gasCost = rc.gasUsed * rc.gasPrice;
    assert.equal(before - (await bal(b)) - gasCost, OKB("1") - OKB("0.5"));
  });

  await test("pause blocks listing, buying and offers, but cancel still works", async () => {
    await reverts(market.connect(seller).setPaused(true), "not admin");
    await (await market.connect(deployer).setPaused(true)).wait();
    await (await market.connect(seller).list(8, OKB("1"), { gasLimit: 600000 })).wait().catch(() => {});
    await reverts(market.connect(seller).list(8, OKB("1"), { gasLimit: 600000 }), "paused");
    await (await market.connect(deployer).setPaused(false)).wait();
    await (await market.connect(seller).list(8, OKB("1"), { gasLimit: 600000 })).wait();
    await (await market.connect(deployer).setPaused(true)).wait();
    await reverts(market.connect(buyer).buy(8, { value: OKB("1"), gasLimit: 600000 }), "paused");
    await reverts(market.connect(bidder).makeOffer(8, 0, { value: OKB("1"), gasLimit: 600000 }), "paused");
    await (await market.connect(seller).cancelListing(8, { gasLimit: 600000 })).wait();
    await (await market.connect(deployer).setPaused(false)).wait();
  });

  await test("fee is capped at 5%", async () => {
    await reverts(market.connect(deployer).setFee(501, await feeTo.getAddress()), "fee too high");
    await (await market.connect(deployer).setFee(0, await feeTo.getAddress())).wait();
    assert.equal(await market.feeBps(), 0n);
  });

  await test("seller that rejects OKB gets proceeds credited for withdrawal", async () => {
    const rej = await new ethers.ContractFactory(rArt.abi, rArt.bytecode, deployer).deploy();
    const R = await rej.getAddress();
    await (await nft.mint(R, 99)).wait();
    await (await rej.listOn(M, await nft.getAddress(), 99, OKB("1"), { gasLimit: 600000 })).wait();
    await (await market.connect(buyer).buy(99, { value: OKB("1"), gasLimit: 600000 })).wait();
    assert.equal(await market.pendingWithdrawals(R), OKB("1"));
    assert.equal((await nft.ownerOf(99)).toLowerCase(), b.toLowerCase());
  });

  await test("direct OKB transfers to the marketplace are rejected", async () => {
    await reverts(buyer.sendTransaction({ to: M, value: 1n }), "no receive");
  });

  // Deployment gas
  const deployTx = market.deploymentTransaction();
  const drc = await provider.getTransactionReceipt(deployTx.hash);
  gas.deploy = drc.gasUsed;
  console.log("gas:", Object.fromEntries(Object.entries(gas).map(([k, v]) => [k, v.toString()])));
  console.log("contract tests passed:", passed);
}
main().catch(e => { console.error(e); process.exit(1); });
