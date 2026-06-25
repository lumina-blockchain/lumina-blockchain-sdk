import { LuminaGrpcClient } from './src/index.js';

async function run() {
  console.log("📡 Menguji JS SDK LuminaGrpcClient terhadap server di 127.0.0.1:50051...");
  try {
    const client = new LuminaGrpcClient("127.0.0.1:50051");
    
    // 1. Uji getAccountState
    const testAddr = "big1u68qksp3jf6pqe9wf6sayshr64cfk5pt6drhkd"; // Founder 3 (prefix: big)
    console.log(`🔍 Mengirim getAccountState untuk ${testAddr}...`);
    const state = await client.getAccountState(testAddr);
    console.log("📥 [gRPC SDK Response] State:", state);
    
    // 2. Uji getBlockByHeight untuk Blok Genesis (0)
    console.log("🔍 Mengirim getBlockByHeight untuk height: 0...");
    const block = await client.getBlockByHeight(0);
    console.log("📥 [gRPC SDK Response] Block:", block);
    
    console.log("🎉 JS SDK gRPC Integration Test sukses!");
  } catch (err) {
    console.error("❌ Terjadi error saat pengetesan SDK:", err);
  }
}

run();
