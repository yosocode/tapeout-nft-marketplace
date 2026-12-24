// One-time deployment of TapeOutMarketplaceOKB on X Layer mainnet. Never prints the key.
const fs = require("fs");
const { ethers } = require("ethers");
const D = "0xfe7295890D7051147778351cAD25a154334852bA";
const PREDICTED = "0xaaDfEE02d7dB14d8B38443eb0584d7867fa810DE";
const OUT = __dirname + "/deployment.json";
(async () => {
  if (fs.existsSync(OUT)) { console.log("deployment.json exists; refusing to deploy again"); process.exit(2); }
  const provider = new ethers.JsonRpcProvider("https://rpc.xlayer.tech", 196, { staticNetwork: true });
  const net = await provider.getNetwork();
  if (net.chainId !== 196n) throw new Error("wrong chain " + net.chainId);
  const w = JSON.parse(fs.readFileSync("/home/box/wallets/tapeout-okb-marketplace-deployer.json", "utf8"));
  const wallet = new ethers.Wallet(w.privateKey, provider);
  if (wallet.address.toLowerCase() !== D.toLowerCase()) throw new Error("wallet address mismatch");
  const nonce = await provider.getTransactionCount(D, "latest");
  const code = await provider.getCode(PREDICTED);
  if (nonce !== 0 || code !== "0x") { console.log("precheck failed: nonce", nonce, "code length", code.length); process.exit(3); }
  const bal = await provider.getBalance(D);
  const art = require("../build/TapeOutMarketplaceOKB.json");
  const factory = new ethers.ContractFactory(art.abi, art.bytecode, wallet);
  const deployTx = await factory.getDeployTransaction("0x0e91460D6823C711643e650A9a4C0cc21DE41614", D, 0);
  const gas = await provider.estimateGas({ from: D, data: deployTx.data });
  const fee = await provider.getFeeData();
  const gasPrice = fee.gasPrice;
  const gasLimit = gas * 120n / 100n;
  console.log("balance OKB", ethers.formatEther(bal), "est gas", gas.toString(), "gasPrice", gasPrice.toString(), "max cost OKB", ethers.formatEther(gasLimit * gasPrice));
  if (bal < gasLimit * gasPrice) { console.log("insufficient balance"); process.exit(4); }
  const tx = await wallet.sendTransaction({ data: deployTx.data, gasLimit, gasPrice, nonce: 0, chainId: 196 });
  console.log("sent", tx.hash);
  fs.writeFileSync(__dirname + "/deployment-sent.json", JSON.stringify({ txHash: tx.hash, sentAt: new Date().toISOString() }, null, 2));
  const rc = await tx.wait(1, 180000);
  const rec = { contract: rc.contractAddress, txHash: rc.hash, blockNumber: rc.blockNumber, status: rc.status, gasUsed: rc.gasUsed.toString(), gasPriceWei: rc.gasPrice.toString(), feeOKB: ethers.formatEther(rc.gasUsed * rc.gasPrice) };
  fs.writeFileSync(OUT, JSON.stringify(rec, null, 2));
  console.log(JSON.stringify(rec));
})().catch(e => { console.error("deploy error:", e.shortMessage || e.message); process.exit(1); });
