# Lumina Blockchain Multi-Language SDK

Repositori ini berisi pustaka pengembangan (**Software Development Kit / SDK**) resmi untuk berinteraksi dengan jaringan **Lumina L1 Blockchain**. SDK ini mempermudah integrasi aplikasi eksternal (dApp, bot, penjelajah blockchain, dll.) dengan menyediakan API klien untuk JavaScript (Node.js/Browser) dan Go.

---

## Struktur Repositori

```text
├── go/                 # Pustaka SDK untuk bahasa pemrograman Go
│   ├── go.mod          # Manajer modul Go
│   └── lumina.go       # Logika client, transaksi, tanda tangan, dan query RPC Go
│
└── js/                 # Pustaka SDK untuk bahasa pemrograman JavaScript/TypeScript
    ├── src/            # Kode utama API client (HTTP REST & gRPC)
    ├── package.json    # Konfigurasi dependensi Node.js
    └── README.md       # Panduan detail penggunaan JavaScript SDK
```

---

## 1. Go SDK (`go`)

Pustaka Go berkinerja tinggi untuk integrasi backend server, bot otomatisasi, atau validator helper.

### Cara Penggunaan Singkat:
1. Hubungkan modul ke proyek Go Anda:
   ```bash
   go get github.com/lumina-blockchain/lumina-blockchain-sdk/go
   ```
2. Contoh inisialisasi client dan query saldo:
   ```go
   package main

   import (
       "fmt"
       "log"
       "github.com/lumina-blockchain/lumina-blockchain-sdk/go"
   )

   func main() {
       client := lumina.NewClient("https://rpc1.bariscode.my.id")
       balance, err := client.GetBalance("lumina1...")
       if err != nil {
           log.Fatalf("Error: %v", err)
       }
       fmt.Printf("Balance: %s LUM\n", balance)
   }
   ```

---

## 2. JavaScript/TypeScript SDK (`js`)

Pustaka JavaScript modern (ES Module/CommonJS) untuk pengembangan web frontend, dApp, atau bot backend Node.js. Mendukung panggilan API HTTP REST, integrasi WebSocket kustom, dan gRPC Tonic endpoint.

### Cara Penggunaan Singkat:
1. Pasang paket ke proyek Anda:
   ```bash
   npm install github:lumina-blockchain/lumina-blockchain-sdk#js
   ```
2. Contoh inisialisasi client:
   ```javascript
   import { LuminaClient, LuminaWallet, LuminaUtils } from 'lumina-blockchain-sdk';

   const client = new LuminaClient("https://rpc1.bariscode.my.id");
   const wallet = new LuminaWallet("YOUR_PRIVATE_KEY");

   // Query saldo dompet
   const info = await client.getBalance(wallet.address);
   console.log(`Balance: ${LuminaUtils.toLumina(info.balance)} LUM`);
   ```

*Untuk panduan lengkap dan dokumentasi API JavaScript, baca [js/README.md](js/README.md).*
