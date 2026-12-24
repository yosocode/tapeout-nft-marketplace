// Compiles contracts with solc 0.8.26 and writes artifacts to contracts/build/.
const fs = require("fs"), path = require("path"), solc = require("solc");
const root = path.join(__dirname, "..");
const sources = {};
for (const f of ["TapeOutMarketplaceOKB.sol", "Mocks.sol"]) sources[f] = { content: fs.readFileSync(path.join(root, "src", f), "utf8") };
const input = { language: "Solidity", sources, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.gasEstimates"] } } } };
const out = JSON.parse(solc.compile(JSON.stringify(input)));
const errs = (out.errors || []).filter(e => e.severity === "error");
(out.errors || []).forEach(e => console.log(e.formattedMessage));
if (errs.length) process.exit(1);
fs.mkdirSync(path.join(root, "build"), { recursive: true });
for (const file of Object.keys(out.contracts)) for (const name of Object.keys(out.contracts[file])) {
  const c = out.contracts[file][name];
  fs.writeFileSync(path.join(root, "build", name + ".json"), JSON.stringify({ contractName: name, abi: c.abi, bytecode: "0x" + c.evm.bytecode.object, deployedBytecode: "0x" + c.evm.deployedBytecode.object, compiler: solc.version() }, null, 1));
  console.log(name, "bytecode bytes:", c.evm.bytecode.object.length / 2, "deployed bytes:", c.evm.deployedBytecode.object.length / 2);
}
