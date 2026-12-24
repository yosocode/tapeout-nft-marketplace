
const { ethers } = require("ethers");
const ganache = require("ganache");
const art = require("../build/TapeOutUserCollection.json");
(async () => {
  const provider = new ethers.BrowserProvider(ganache.provider());
  const [a, b] = await Promise.all([provider.getSigner(0), provider.getSigner(1)]);
  const enc = ethers.AbiCoder.defaultAbiCoder().encode(["string", "string", "string", "uint256"], ["My TapeOut Collection", "MTOC", "https://example.com/metadata/", 100]);
  const tx = await a.sendTransaction({ data: art.bytecode + enc.slice(2) });
  const rc = await tx.wait();
  const c = new ethers.Contract(rc.contractAddress, art.abi, a);
  const checks = [];
  checks.push(["owner is deployer", (await c.owner()) === (await a.getAddress())]);
  checks.push(["name/symbol", (await c.name()) === "My TapeOut Collection" && (await c.symbol()) === "MTOC"]);
  await (await c.mint(await a.getAddress(), 7)).wait();
  checks.push(["mint + tokenURI", (await c.ownerOf(7)) === (await a.getAddress()) && (await c.tokenURI(7)) === "https://example.com/metadata/7"]);
  checks.push(["erc721 interface", await c.supportsInterface("0x80ac58cd")]);
  let denied = false;
  try { await (await c.connect(b).mint(await b.getAddress(), 8)).wait(); } catch (e) { denied = true; }
  checks.push(["non-owner cannot mint", denied]);
  for (const [n, ok] of checks) console.log(ok ? "ok -" : "FAIL -", n);
  if (checks.some(x => !x[1])) process.exit(1);
  console.log("user collection tests passed:", checks.length);
})();
