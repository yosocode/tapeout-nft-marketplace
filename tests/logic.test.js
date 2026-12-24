const test = require("node:test");
const assert = require("node:assert");
const L = require("../js/logic.js");

const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";
const T0 = Date.UTC(2026, 11, 24, 8, 0, 0);

function funded(addr) { return L.claimFaucet(L.newMarketState(T0), addr || A, T0).state; }
function listedNotMine(s, addr) { return s.nfts.find(n => n.listed && n.owner !== L.userOwner(addr || A)); }

test("market starts with 5 example collections x 8 NFTs, all owned by fictional collectors", () => {
  const s = L.newMarketState(T0);
  assert.equal(L.COLLECTIONS.length, 5);
  assert.equal(s.nfts.length, 40);
  assert.ok(s.nfts.every(n => n.owner.startsWith("bot:")));
  assert.ok(s.nfts.some(n => n.listed));
  assert.equal(L.FAUCET_CURRENCY, "faucet $BEM (test)");
});

test("faucet needs a wallet, gives 500 faucet $BEM, then has a cooldown", () => {
  const s0 = L.newMarketState(T0);
  assert.equal(L.claimFaucet(s0, null, T0).ok, false);
  const r = L.claimFaucet(s0, A, T0);
  assert.ok(r.ok);
  assert.equal(L.faucetBalance(r.state, A), 500);
  assert.equal(L.faucetBalance(s0, A), 0, "original not mutated");
  const again = L.claimFaucet(r.state, A, T0 + 60000);
  assert.equal(again.ok, false);
  assert.match(again.error, /cooldown/);
  const later = L.claimFaucet(r.state, A, T0 + L.FAUCET_COOLDOWN_MS);
  assert.ok(later.ok);
  assert.equal(L.faucetBalance(later.state, A), 1000);
});

test("faucet balances are kept per wallet", () => {
  const s = funded(A);
  assert.equal(L.faucetBalance(s, B), 0);
  assert.equal(L.faucetBalance(s, A.toUpperCase().replace("0X", "0x")), 500);
});

test("mint costs the mint fee and creates an NFT owned by the wallet", () => {
  const s = funded(A);
  const r = L.mintNft(s, A, "reels", T0 + 1);
  assert.ok(r.ok, r.error);
  assert.equal(L.faucetBalance(r.state, A), 500 - L.MINT_FEE);
  assert.equal(r.nft.owner, L.userOwner(A));
  assert.equal(r.nft.collectionId, "reels");
  assert.equal(L.ownedBy(r.state, A).length, 1);
  assert.equal(L.mintNft(s, A, "nope", T0).ok, false);
  const poor = L.newMarketState(T0);
  assert.match(L.mintNft(poor, A, "reels", T0).error, /Not enough faucet/);
});

test("buy transfers the NFT and deducts its price; cannot buy unlisted or own", () => {
  let s = funded(A);
  const n = listedNotMine(s);
  const r = L.buyNft(s, A, n.id, T0 + 2);
  assert.ok(r.ok, r.error);
  assert.equal(L.faucetBalance(r.state, A), 500 - n.price);
  assert.equal(L.findNft(r.state, n.id).owner, L.userOwner(A));
  assert.equal(L.findNft(r.state, n.id).listed, false);
  assert.equal(L.buyNft(r.state, A, n.id, T0 + 3).ok, false);
  const unlisted = s.nfts.find(x => !x.listed);
  assert.equal(L.buyNft(s, A, unlisted.id, T0).ok, false);
  const pricey = L.newMarketState(T0);
  assert.match(L.buyNft(pricey, A, listedNotMine(pricey).id, T0).error, /Not enough faucet/);
});

test("list, reprice and unlist only by owner with valid prices", () => {
  let s = L.mintNft(funded(A), A, "sigils", T0).state;
  const id = L.ownedBy(s, A)[0].id;
  assert.equal(L.listNft(s, B, id, 50, T0).ok, false);
  assert.equal(L.listNft(s, A, id, 0, T0).ok, false);
  assert.equal(L.listNft(s, A, id, "abc", T0).ok, false);
  let r = L.listNft(s, A, id, 80, T0);
  assert.ok(r.ok);
  assert.equal(L.findNft(r.state, id).price, 80);
  r = L.listNft(r.state, A, id, 95.555, T0);
  assert.equal(L.findNft(r.state, id).price, 95.56);
  r = L.unlistNft(r.state, A, id, T0);
  assert.equal(L.findNft(r.state, id).listed, false);
});

test("selling: a simulated collector buying a user's listing pays the seller", () => {
  let s = L.mintNft(funded(A), A, "wafers", T0).state;
  const id = L.ownedBy(s, A)[0].id;
  s = L.listNft(s, A, id, 100, T0).state;
  const before = L.faucetBalance(s, A);
  // force a bot buy: roll < 0.4, choose first candidate
  let seq = [0.1, 0, 0]; let i = 0;
  const rand = () => seq[Math.min(i++, seq.length - 1)];
  // only the user's NFT is a candidate if we unlist all others
  s.nfts.forEach(n => { if (n.id !== id) n.listed = false; });
  const r = L.botTick(s, T0 + 10, rand);
  assert.ok(r.changed);
  assert.notEqual(L.findNft(r.state, id).owner, L.userOwner(A));
  assert.equal(L.faucetBalance(r.state, A), before + 100);
});

test("offers are escrowed, cancellable, and accepting pays the owner and moves the NFT", () => {
  let s = funded(A);
  const target = s.nfts.find(n => !n.listed);
  let r = L.makeOffer(s, A, target.id, 40, T0);
  assert.ok(r.ok, r.error);
  assert.equal(L.faucetBalance(r.state, A), 460);
  assert.equal(L.makeOffer(r.state, A, target.id, 10, T0).ok, false, "duplicate offer rejected");
  const oid = L.offersBy(r.state, A)[0].offer.id;
  const c = L.cancelOffer(r.state, A, target.id, oid, T0);
  assert.equal(L.faucetBalance(c.state, A), 500);

  // user owns an NFT and accepts a bot offer
  s = L.mintNft(funded(A), A, "nodes", T0).state;
  const mine = L.ownedBy(s, A)[0];
  mine.offers.push({ id: "bot-offer", from: "bot:b2", amount: 70, at: null });
  const before = L.faucetBalance(s, A);
  assert.equal(L.acceptOffer(s, B, mine.id, "bot-offer", T0).ok, false);
  const acc = L.acceptOffer(s, A, mine.id, "bot-offer", T0);
  assert.ok(acc.ok, acc.error);
  assert.equal(L.faucetBalance(acc.state, A), before + 70);
  assert.equal(L.findNft(acc.state, mine.id).owner, "bot:b2");
});

test("accepting another wallet's escrowed offer moves escrowed funds to the seller", () => {
  let s = L.mintNft(funded(A), A, "agents", T0).state;
  const mine = L.ownedBy(s, A)[0].id;
  s = L.claimFaucet(s, B, T0).state;
  s = L.makeOffer(s, B, mine, 60, T0).state;
  assert.equal(L.faucetBalance(s, B), 440);
  const oid = s.nfts.find(n => n.id === mine).offers.find(o => o.from === L.userOwner(B)).id;
  const r = L.acceptOffer(s, A, mine, oid, T0);
  assert.ok(r.ok);
  assert.equal(L.findNft(r.state, mine).owner, L.userOwner(B));
  assert.equal(L.faucetBalance(r.state, A), 500 - L.MINT_FEE + 60);
});

test("declining a wallet offer refunds the bidder", () => {
  let s = L.mintNft(funded(A), A, "agents", T0).state;
  const mine = L.ownedBy(s, A)[0].id;
  s = L.makeOffer(L.claimFaucet(s, B, T0).state, B, mine, 30, T0).state;
  const oid = s.nfts.find(n => n.id === mine).offers.find(o => o.from === L.userOwner(B)).id;
  const r = L.declineOffer(s, A, mine, oid, T0);
  assert.equal(L.faucetBalance(r.state, B), 500);
});

test("masked owner labels never show full names", () => {
  assert.equal(L.ownerLabel("bot:b1"), "Ci*****x");
  assert.match(L.ownerLabel("bot:b3"), /^0x7a3f…2a91$/);
  assert.equal(L.ownerLabel(L.userOwner(A), A), "You");
  assert.equal(L.ownerLabel(L.userOwner(B), A), "0x2222…2222");
});

test("BEM balance formatting uses 8 decimals", () => {
  assert.equal(L.formatBemUnits("0x" + (12345678900n).toString(16)), "123.4567");
  assert.equal(L.formatBemUnits("0x0"), "0");
});

test("reset clears one wallet's faucet data only", () => {
  let s = L.mintNft(funded(A), A, "sigils", T0).state;
  s = L.claimFaucet(s, B, T0).state;
  const r = L.resetWallet(s, A);
  assert.equal(L.faucetBalance(r, A), 0);
  assert.equal(L.ownedBy(r, A).length, 0);
  assert.equal(L.faucetBalance(r, B), 500);
});
