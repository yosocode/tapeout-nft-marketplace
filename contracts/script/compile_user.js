const fs=require("fs"), solc=require("solc");
const src=fs.readFileSync("src/TapeOutUserCollection.sol","utf8");
const input={language:"Solidity",sources:{"TapeOutUserCollection.sol":{content:src}},settings:{optimizer:{enabled:true,runs:200},evmVersion:"paris",outputSelection:{"*":{"*":["abi","evm.bytecode.object"]}}}};
const out=JSON.parse(solc.compile(JSON.stringify(input)));
(out.errors||[]).forEach(e=>console.log(e.formattedMessage));
if((out.errors||[]).some(e=>e.severity==="error"))process.exit(1);
const c=out.contracts["TapeOutUserCollection.sol"].TapeOutUserCollection;
fs.writeFileSync("build/TapeOutUserCollection.json",JSON.stringify({contractName:"TapeOutUserCollection",abi:c.abi,bytecode:"0x"+c.evm.bytecode.object,compiler:solc.version()}));
console.log("bytes",c.evm.bytecode.object.length/2);
