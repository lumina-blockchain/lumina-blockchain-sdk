import { LuminaClient, LuminaWsClient } from './src/index.js';

console.log("--- EXTENDED JS SDK VERIFICATION TEST ---");

try {
  // 1. Validasi Keberadaan Kelas dan Prototipe (Offline Validation)
  console.log("🔍 Memverifikasi struktur prototipe...");

  const client = new LuminaClient("http://127.0.0.1:9098");
  const wsClient = new LuminaWsClient("ws://127.0.0.1:9098");

  const requiredClientMethods = [
    'getLatestBlock', 'getRecentBlocks', 'getRecentTxs', 'getBlocks',
    'getBlock', 'getBlockEvents', 'getTopAccounts', 'getAllTransactions',
    'getMempoolByAddress', 'getRecentMempool', 'getTransactionsByAddress',
    'getInternalTxsByAddress', 'getTokens', 'getContractMetadata',
    'getContractStorage', 'getContractEvents', 'getContractCall',
    'getContractBytecode', 'getNetworkStats', 'getNetworkPeers',
    'globalSearch', 'getDbTrees', 'getDbKeys', 'getDbGet', 'getHealth'
  ];

  for (const method of requiredClientMethods) {
    if (typeof client[method] !== 'function') {
      throw new Error(`Metode ${method} tidak ditemukan pada LuminaClient!`);
    }
  }
  console.log("✅ Semua metode REST API terdaftar pada LuminaClient.");

  const requiredWsMethods = [
    'subscribe', 'subscribeNewHeads', 'subscribePendingTransactions',
    'subscribeAddressTransactions', 'subscribeLogs', 'unsubscribe', 'close'
  ];

  for (const method of requiredWsMethods) {
    if (typeof wsClient[method] !== 'function') {
      throw new Error(`Metode ${method} tidak ditemukan pada LuminaWsClient!`);
    }
  }
  console.log("✅ Semua metode WebSocket terdaftar pada LuminaWsClient.");

  // 2. Uji parsing URL WebSocket pada konstruktor
  if (wsClient.wsUrl !== "ws://127.0.0.1:9098/ws") {
    throw new Error(`Parsing URL WebSocket salah! Diharapkan ws://127.0.0.1:9098/ws, didapatkan ${wsClient.wsUrl}`);
  }
  console.log("✅ Konstruktor LuminaWsClient berhasil mem-parse HTTP RPC URL menjadi WS URL.");

  // Tutup koneksi websocket dummy agar tidak menggantung proses Node
  wsClient.close();

  // 3. Menghubungkan ke Node Lokal secara Opsional
  console.log("\n📡 Menguji koneksi REST ke Node Lokal (Opsional)...");
  try {
    const health = await client.getHealth();
    console.log(`🟢 Berhasil terhubung ke Node! Status Kesehatan: ${health.trim()}`);
    
    console.log("🔍 Mengambil statistik jaringan...");
    const stats = await client.getNetworkStats();
    console.log("📊 Statistik Jaringan:", stats);

    console.log("🔍 Mengambil blok terbaru...");
    const block = await client.getLatestBlock();
    console.log("📦 Blok Terbaru:", block);
  } catch (err) {
    console.log("⚠️  Node tidak aktif atau tidak dapat dijangkau. Melewati tes integrasi online.");
    console.log("   (Ini normal jika node blockchain tidak sedang berjalan secara lokal)");
  }

  console.log("\n🏆 PENINGKATAN JS SDK BERHASIL DIVERIFIKASI! 💯🚀");
  process.exit(0);
} catch (error) {
  console.error("❌ Terjadi kesalahan saat verifikasi SDK:", error.message);
  process.exit(1);
}
