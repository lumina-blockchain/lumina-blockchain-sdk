import { ethers } from 'ethers';
import { bech32m } from 'bech32';
import nacl from 'tweetnacl';
import { blake3 } from '@noble/hashes/blake3.js';

/**
 * Prefix address Bech32m yang digunakan oleh jaringan.
 * Harus sesuai dengan field `address_prefix` di genesis.json node.
 * Contoh valid: 'lum', 'lumina', 'nod', 'chain' (2-6 huruf kecil a-z)
 */
export const ADDRESS_PREFIX = 'big';

// Helper: Bincode Varint Encoding (Rust compatibility)
const encodeVarint = (value) => {
  const v = BigInt(value);
  if (v <= 250n) return new Uint8Array([Number(v)]);
  if (v <= 0xFFFFn) {
    const buf = new Uint8Array(3); buf[0] = 251;
    new DataView(buf.buffer).setUint16(1, Number(v), true); return buf;
  }
  if (v <= 0xFFFFFFFFn) {
    const buf = new Uint8Array(5); buf[0] = 252;
    new DataView(buf.buffer).setUint32(1, Number(v), true); return buf;
  }
  if (v <= 0xFFFFFFFFFFFFFFFFn) {
    const buf = new Uint8Array(9); buf[0] = 253;
    new DataView(buf.buffer).setBigUint64(1, v, true); return buf;
  }
  const buf = new Uint8Array(17); buf[0] = 254;
  const view = new DataView(buf.buffer);
  view.setBigUint64(1, v & 0xFFFFFFFFFFFFFFFFn, true);
  view.setBigUint64(9, v >> 64n, true);
  return buf;
};

export class LuminaUtils {
  static DECIMALS = 18;

  // Generate Zero Address (20 bytes of 0) using Bech32m
  static getZeroAddress() {
    const zeroBytes = new Uint8Array(20).fill(0);
    const words = bech32m.toWords(zeroBytes);
    return bech32m.encode(ADDRESS_PREFIX, words);
  }

  // Convert Lumlets (smallest unit) to LUM string
  static toLumina(amount) {
    return ethers.formatUnits(amount.toString(), this.DECIMALS);
  }

  // Convert LUM (string/number) to Lumlets (BigInt)
  static toUnits(amount) {
    return ethers.parseUnits(amount.toString(), this.DECIMALS);
  }

  // Format address for UI (e.g. lumina1...abcd)
  static formatAddress(address, chars = 4) {
    if (!address) return '';
    if (address.length <= chars * 2 + 7) return address;
    return `${address.substring(0, chars + 7)}...${address.substring(address.length - chars)}`;
  }

  // Validate Lumina address (prefix harus sesuai ADDRESS_PREFIX aktif)
  static isValidAddress(address) {
    try {
      const decoded = bech32m.decode(address);
      return decoded.prefix === ADDRESS_PREFIX;
    } catch (e) {
      return false;
    }
  }

  // Check if address is Zero Address
  static isZeroAddress(address) {
    if (!address) return false;
    return address === this.getZeroAddress();
  }
}

export class LuminaWallet {
  constructor(privateKey) {
    this.privateKey = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
    const seed = ethers.getBytes(this.privateKey).slice(0, 32);
    this.keypair = nacl.sign.keyPair.fromSeed(seed);
    this.address = this._deriveAddress();
  }

  static createRandom() {
    const wallet = ethers.Wallet.createRandom();
    return new LuminaWallet(wallet.privateKey);
  }

  // Enhanced fromMnemonic to support HD derivation index
  static fromMnemonic(mnemonic, index = 0) {
    // Path: m/44'/616'/0'/0/index (LUMINA Coin Type 616)
    const path = `m/44'/616'/0'/0/${index}`;
    const wallet = ethers.HDNodeWallet.fromPhrase(mnemonic, undefined, path);
    return new LuminaWallet(wallet.privateKey);
  }

  _deriveAddress() {
    const hash = blake3(this.keypair.publicKey);
    const addrBytes = hash.slice(0, 20);
    const words = bech32m.toWords(addrBytes);
    return bech32m.encode(ADDRESS_PREFIX, words);
  }

  getAddress() {
    return this.address;
  }

  getPublicKey() {
    return Array.from(this.keypair.publicKey);
  }

  signTransaction(to, valueLumina, nonce, data = [], feePayer = null, feeLumina = 0) {
    const fromRaw = new Uint8Array(bech32m.fromWords(bech32m.decode(this.address).words));
    const toRaw = new Uint8Array(bech32m.fromWords(bech32m.decode(to).words));

    // Strict: Always treat inputs as raw units (Lumlets). 
    // Devs should use LuminaUtils.toUnits() if they have LUM values.
    const value = BigInt(valueLumina);
    const fee = BigInt(feeLumina);

    let feePayerRaw = null;
    if (feePayer) {
      feePayerRaw = new Uint8Array(bech32m.fromWords(bech32m.decode(feePayer).words));
    }

    // Serialization for hashing (Matching Rust Bincode)
    const parts = [
      fromRaw,
      toRaw,
      encodeVarint(value),
      encodeVarint(nonce),
      encodeVarint(data.length)
    ];
    if (data.length > 0) parts.push(new Uint8Array(data));

    // Fee (Baru ditambahkan untuk pasar fee)
    parts.push(encodeVarint(fee));

    // Fee Payer (Option<Address> in Rust Bincode)
    if (feePayerRaw) {
      parts.push(new Uint8Array([1])); // Some
      parts.push(feePayerRaw);
    } else {
      parts.push(new Uint8Array([0])); // None
    }

    const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
    const txBytes = new Uint8Array(totalLen);
    let offset = 0;
    for (const p of parts) { txBytes.set(p, offset); offset += p.length; }

    // Hash & Sign
    const hash = blake3(txBytes);
    const signature = nacl.sign.detached(hash, this.keypair.secretKey);

    return {
      payload: {
        transaction: {
          from: Array.from(fromRaw),
          to: Array.from(toRaw),
          value: 0, // Placeholder for JSON hack (replaced by valueString in RPC)
          nonce: nonce,
          data: data,
          fee: 0,   // Placeholder for JSON hack (replaced by feeString in RPC)
          fee_payer: feePayerRaw ? Array.from(feePayerRaw) : null
        },
        signature: Array.from(signature),
        pubkey: Array.from(this.keypair.publicKey),
        fee_payer_signature: null,
        fee_payer_pubkey: null
      },
      valueString: value.toString(),
      feeString: fee.toString(),
      txHash: hash // Useful for secondary signing
    };
  }

  // Fungsi khusus untuk menandatangani transaksi sebagai pembayar fee
  signAsFeePayer(signedTx) {
    // Pastikan transaksi ini memang mengharapkan kita sebagai fee payer
    if (!signedTx.payload.transaction.fee_payer) {
      throw new Error("This transaction does not have a fee payer specified");
    }

    // Ambil hash transaksi untuk ditandatangani
    // Jika tidak ada txHash (misal dapet dari network), kita harus re-hash (TODO)
    const hash = signedTx.txHash || blake3(this._serializeTransaction(signedTx.payload.transaction, signedTx.valueString, signedTx.feeString));

    const signature = nacl.sign.detached(hash, this.keypair.secretKey);

    // Update payload dengan signature fee payer
    signedTx.payload.fee_payer_signature = Array.from(signature);
    signedTx.payload.fee_payer_pubkey = Array.from(this.keypair.publicKey);

    return signedTx;
  }

  // Internal helper to serialize transaction for re-hashing
  _serializeTransaction(tx, valueString, feeString = "0") {
    const fromRaw = new Uint8Array(tx.from);
    const toRaw = new Uint8Array(tx.to);
    const value = BigInt(valueString);
    const fee = BigInt(feeString);
    const nonce = tx.nonce;
    const data = tx.data;
    const feePayerRaw = tx.fee_payer ? new Uint8Array(tx.fee_payer) : null;

    const parts = [
      fromRaw, toRaw, encodeVarint(value), encodeVarint(nonce), encodeVarint(data.length)
    ];
    if (data.length > 0) parts.push(new Uint8Array(data));
    parts.push(encodeVarint(fee));
    if (feePayerRaw) {
      parts.push(new Uint8Array([1])); parts.push(feePayerRaw);
    } else {
      parts.push(new Uint8Array([0]));
    }

    const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
    const txBytes = new Uint8Array(totalLen);
    let offset = 0;
    for (const p of parts) { txBytes.set(p, offset); offset += p.length; }
    return txBytes;
  }

  async createStakeTransaction(client, { amount, nodeId, blsPubKey = null, nonce = null, feePayer = null }) {
    if (nonce === null) {
      const state = await client.getBalance(this.address);
      nonce = state.next_nonce || 0;
    }

    // Metadata for staking: [S, T, A, K, E, ...nodeId] or [S, T, A, K, E, ...nodeId, ':', ...blsPubKeyHex]
    const stakePrefix = [83, 84, 65, 75, 69]; // ASCII for 'STAKE'
    let payloadStr = nodeId;
    if (blsPubKey) {
      payloadStr = `${nodeId}:${blsPubKey}`;
    }
    const nodeIdBytes = Array.from(new TextEncoder().encode(payloadStr));
    const data = [...stakePrefix, ...nodeIdBytes];

    // Stake transactions can be sent to self, Rust will handle it as Staking
    const targetAddr = this.address;

    return this.signTransaction(targetAddr, amount, nonce, data, feePayer);
  }
}

export class LuminaClient {
  constructor(rpcUrl) {
    this.rpcUrl = rpcUrl;
  }

  async getBalance(address) {
    const res = await fetch(`${this.rpcUrl}/balance/${address}`);
    return res.json();
  }

  async getTransaction(hash) {
    const cleanHash = hash.startsWith('0x') ? hash.substring(2) : hash;
    const res = await fetch(`${this.rpcUrl}/tx/${cleanHash}`);
    return res.json();
  }

  /**
   * Mengambil estimasi fee dari jaringan berdasarkan data transaksi
   * @param {Uint8Array|Array|string} data Data/Payload transaksi
   * @returns {Promise<string>} Fee dalam satuan Lumlets (String)
   */
  async estimateFee(data) {
    let size = 0;
    if (data) {
      if (typeof data === 'string') {
        const cleanHex = data.startsWith('0x') ? data.substring(2) : data;
        size = cleanHex.length / 2;
      } else {
        size = data.length || 0;
      }
    }
    
    const res = await fetch(`${this.rpcUrl}/fee?size=${size}`);
    if (!res.ok) throw new Error("Failed to fetch fee estimation from node");
    const json = await res.json();
    return json.fee; // Kembalikan string fee-nya saja biar tegas
  }

  async waitForConfirmationWS(hash) {
    const wsUrl = this.rpcUrl
      .replace(/^http:/, 'ws:')
      .replace(/^https:/, 'wss:') + '/explorer/ws';

    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        if (ws) ws.close();
        reject(new Error("Timeout waiting for transaction confirmation via WebSocket"));
      }, 60000);

      let ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch (e) {
        clearTimeout(timeoutId);
        reject(new Error(`WebSocket initialization failed: ${e.message}`));
        return;
      }

      ws.onopen = () => {};

      ws.onmessage = async (event) => {
        try {
          if (!event.data.startsWith('{')) return;
          const data = JSON.parse(event.data);
          if (data.type === "new_block" && data.transactions) {
            const found = data.transactions.find(tx => tx.hash.toLowerCase() === hash.toLowerCase());
            if (found) {
              clearTimeout(timeoutId);
              ws.close();
              const txDetail = await this.getTransaction(hash);
              resolve(txDetail);
            }
          }
        } catch (err) {
          // Ignore
        }
      };

      ws.onerror = (err) => {
        clearTimeout(timeoutId);
        ws.close();
        reject(new Error("WebSocket connection error"));
      };
    });
  }

  async waitForConfirmationPolling(hash) {
    const startTime = Date.now();
    const timeout = 60000;
    
    while (Date.now() - startTime < timeout) {
      try {
        const txDetail = await this.getTransaction(hash);
        if (txDetail && !txDetail.error) {
          const status = txDetail.status;
          if (status && status !== "Pending") {
            return txDetail;
          }
        }
      } catch (err) {
        // Ignore
      }
      await new Promise(resolve => setTimeout(resolve, 4000));
    }
    throw new Error("Timeout waiting for transaction confirmation after 60 seconds");
  }

  async waitForConfirmation(hash) {
    try {
      if (typeof WebSocket !== 'undefined') {
        return await this.waitForConfirmationWS(hash);
      }
    } catch (e) {
      // Fallback
    }
    return await this.waitForConfirmationPolling(hash);
  }

  async sendTransaction(walletOrTx, to, amount, nonce = null, options = {}) {
    let txData;

    // Parse options dynamically
    let opts = { wait: true }; // Default wait to true
    if (typeof to === 'object' && to !== null && !Array.isArray(to) && to.getAddress === undefined) {
      opts = { ...opts, ...to };
    } else if (typeof nonce === 'object' && nonce !== null) {
      opts = { ...opts, ...nonce };
    } else if (typeof options === 'object' && options !== null) {
      opts = { ...opts, ...options };
    }

    // Case 1: walletOrTx is a pre-signed transaction object
    if (walletOrTx.payload && walletOrTx.valueString) {
      txData = walletOrTx;
    }
    // Case 2: walletOrTx is a LuminaWallet instance
    else {
      let actualNonce = nonce;
      if (actualNonce === null || typeof actualNonce === 'object') {
        const state = await this.getBalance(walletOrTx.getAddress());
        actualNonce = state.next_nonce || 0;
      }
      
      // Ambil data payload dan fee dari options jika ada
      const txDataPayload = opts.data || [];
      const fee = opts.fee || await this.estimateFee(txDataPayload);
      txData = walletOrTx.signTransaction(to, amount, actualNonce, txDataPayload, null, fee);
    }

    const { payload, valueString, feeString } = txData;

    // Send with high-precision strings wrapper
    const requestBody = {
      valueString,
      feeString,
      payload
    };

    const response = await fetch(`${this.rpcUrl}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });

    const text = await response.text();
    let result;
    try {
      result = JSON.parse(text);
    } catch (e) {
      throw new Error(`Server returned non-JSON response: ${text.substring(0, 200)}...`);
    }

    if (opts.wait !== false && (result.status === "ok" || result.status === "success")) {
      try {
        const txDetail = await this.waitForConfirmation(result.hash);
        return {
          status: "success",
          hash: result.hash,
          message: "Transaction confirmed successfully",
          txDetail: txDetail
        };
      } catch (err) {
        return {
          status: "submitted",
          hash: result.hash,
          message: `Transaction submitted but wait failed: ${err.message}`
        };
      }
    }

    return result;
  }

  // === Kueri Blok & Explorer ===
  async getLatestBlock() {
    const res = await fetch(`${this.rpcUrl}/latest_block`);
    if (!res.ok) throw new Error("Failed to fetch latest block");
    return res.json();
  }

  async getRecentBlocks() {
    const res = await fetch(`${this.rpcUrl}/recent_blocks`);
    if (!res.ok) throw new Error("Failed to fetch recent blocks");
    return res.json();
  }

  async getRecentTxs() {
    const res = await fetch(`${this.rpcUrl}/recent_txs`);
    if (!res.ok) throw new Error("Failed to fetch recent txs");
    return res.json();
  }

  async getBlocks(limit = 10, offset = 0) {
    const res = await fetch(`${this.rpcUrl}/blocks?limit=${limit}&offset=${offset}`);
    if (!res.ok) throw new Error("Failed to fetch blocks list");
    return res.json();
  }

  async getBlock(height) {
    const res = await fetch(`${this.rpcUrl}/block/${height}`);
    if (!res.ok) throw new Error(`Failed to fetch block at height ${height}`);
    return res.json();
  }

  async getBlockEvents(height) {
    const res = await fetch(`${this.rpcUrl}/block/${height}/events`);
    if (!res.ok) throw new Error(`Failed to fetch block events at height ${height}`);
    return res.json();
  }

  // === Kueri Akun & Mempool ===
  async getTopAccounts() {
    const res = await fetch(`${this.rpcUrl}/accounts/top`);
    if (!res.ok) throw new Error("Failed to fetch top accounts");
    return res.json();
  }

  async getAllTransactions() {
    const res = await fetch(`${this.rpcUrl}/txs_all`);
    if (!res.ok) throw new Error("Failed to fetch all transactions");
    return res.json();
  }

  async getMempoolByAddress(address) {
    const res = await fetch(`${this.rpcUrl}/mempool/${address}`);
    if (!res.ok) throw new Error(`Failed to fetch mempool for address ${address}`);
    return res.json();
  }

  async getRecentMempool() {
    const res = await fetch(`${this.rpcUrl}/mempool/recent`);
    if (!res.ok) throw new Error("Failed to fetch recent mempool");
    return res.json();
  }

  async getTransactionsByAddress(address, page = 0, limit = 10) {
    const res = await fetch(`${this.rpcUrl}/txs/${address}?page=${page}&limit=${limit}`);
    if (!res.ok) throw new Error(`Failed to fetch transactions for address ${address}`);
    return res.json();
  }

  async getInternalTxsByAddress(address, page = 0, limit = 10) {
    const res = await fetch(`${this.rpcUrl}/internal_txs/${address}?page=${page}&limit=${limit}`);
    if (!res.ok) throw new Error(`Failed to fetch internal transactions for address ${address}`);
    return res.json();
  }

  async getTokens(address) {
    const res = await fetch(`${this.rpcUrl}/tokens/${address}`);
    if (!res.ok) throw new Error(`Failed to fetch tokens for address ${address}`);
    return res.json();
  }

  // === Kueri Smart Contract ===
  async getContractMetadata(address) {
    const res = await fetch(`${this.rpcUrl}/contract/${address}`);
    if (!res.ok) throw new Error(`Failed to fetch metadata for contract ${address}`);
    return res.json();
  }

  async getContractStorage(address) {
    const res = await fetch(`${this.rpcUrl}/contract/${address}/storage`);
    if (!res.ok) throw new Error(`Failed to fetch storage for contract ${address}`);
    return res.json();
  }

  async getContractEvents(address, limit = 50) {
    const res = await fetch(`${this.rpcUrl}/contract/${address}/events?limit=${limit}`);
    if (!res.ok) throw new Error(`Failed to fetch events for contract ${address}`);
    return res.json();
  }

  async getContractCall(address, method, args = []) {
    const argsQuery = args.length > 0 ? `?args=${args.join(',')}` : '';
    const res = await fetch(`${this.rpcUrl}/contract/${address}/call/${method}${argsQuery}`);
    if (!res.ok) throw new Error(`Failed to call method ${method} on contract ${address}`);
    return res.json();
  }

  async getContractBytecode(address) {
    const res = await fetch(`${this.rpcUrl}/contract/${address}/bytecode`);
    if (!res.ok) throw new Error(`Failed to fetch bytecode for contract ${address}`);
    return res.json();
  }

  // === Kueri Node & Database ===
  async getNetworkStats() {
    const res = await fetch(`${this.rpcUrl}/network/stats`);
    if (!res.ok) throw new Error("Failed to fetch network stats");
    return res.json();
  }

  async getNetworkPeers() {
    const res = await fetch(`${this.rpcUrl}/network/peers`);
    if (!res.ok) throw new Error("Failed to fetch network peers");
    return res.json();
  }

  async globalSearch(query) {
    const res = await fetch(`${this.rpcUrl}/search?q=${query}`);
    if (!res.ok) throw new Error(`Failed to perform global search for query: ${query}`);
    return res.json();
  }

  async getDbTrees() {
    const res = await fetch(`${this.rpcUrl}/db/trees`);
    if (!res.ok) throw new Error("Failed to fetch DB trees");
    return res.json();
  }

  async getDbKeys(tree) {
    const res = await fetch(`${this.rpcUrl}/db/keys/${tree}`);
    if (!res.ok) throw new Error(`Failed to fetch keys for tree ${tree}`);
    return res.json();
  }

  async getDbGet(tree, key) {
    const res = await fetch(`${this.rpcUrl}/db/get/${tree}?key=${key}`);
    if (!res.ok) throw new Error(`Failed to fetch value for key ${key} from tree ${tree}`);
    return res.json();
  }

  async getHealth() {
    const res = await fetch(`${this.rpcUrl}/health`);
    if (!res.ok) throw new Error("Failed to fetch node health");
    return res.text();
  }
}

export class LuminaWsClient {
  constructor(wsUrlOrRpcUrl) {
    let wsUrl = wsUrlOrRpcUrl;
    if (wsUrl.startsWith('http://') || wsUrl.startsWith('https://')) {
      wsUrl = wsUrl
        .replace(/^http:/, 'ws:')
        .replace(/^https:/, 'wss:');
    }
    if (!wsUrl.endsWith('/ws')) {
      wsUrl = wsUrl + '/ws';
    }
    this.wsUrl = wsUrl;
    this.ws = null;
    this.subscriptions = new Map(); // subId -> callback
    this.subscriptionTopics = new Map(); // subId -> { topic, params, callback }
    this.pendingSubRequests = new Map(); // reqId -> { resolve, reject, topic, params, callback }
    this.pendingUnsubRequests = new Map(); // reqId -> { resolve, reject, subId }
    this.nextReqId = 1;
    this.autoReconnect = true;
    this.isConnected = false;
    this.reconnectTimer = null;
    this._connect();
  }

  _connect() {
    const WSImpl = typeof WebSocket !== 'undefined' ? WebSocket : globalThis.WebSocket;
    if (!WSImpl) {
      throw new Error("WebSocket is not defined in this environment. Please run in a browser or Node.js environment with native WebSocket support.");
    }

    if (this.ws) {
      try { this.ws.close(); } catch (e) {}
    }

    this.ws = new WSImpl(this.wsUrl);

    this.ws.onopen = () => {
      this.isConnected = true;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      // Re-subscribe to active subscriptions on reconnect
      for (const [subId, subInfo] of this.subscriptionTopics.entries()) {
        this._sendSubscribe(subInfo.topic, subInfo.params).then(newSubId => {
          // Update subId mapping
          this.subscriptions.delete(subId);
          this.subscriptions.set(newSubId, subInfo.callback);
          
          this.subscriptionTopics.delete(subId);
          this.subscriptionTopics.set(newSubId, subInfo);
        }).catch(err => {
          console.error(`Failed to re-subscribe to ${subInfo.topic} on reconnect:`, err);
        });
      }
    };

    this.ws.onmessage = (event) => {
      try {
        if (!event.data.startsWith('{')) return;
        const msg = JSON.parse(event.data);

        // 1. Handle JSON-RPC 2.0 WebSockets Pub/Sub Notifications
        if (msg.method === "lumina_subscription" && msg.params) {
          const subId = msg.params.subscription;
          const callback = this.subscriptions.get(subId);
          if (callback) {
            callback(msg.params.result);
          }
        }
        
        // 2. Handle Subscription / Unsubscription Responses
        if (msg.id !== undefined && msg.id !== null) {
          const reqId = Number(msg.id);
          if (this.pendingSubRequests.has(reqId)) {
            const { resolve, reject, topic, params, callback } = this.pendingSubRequests.get(reqId);
            this.pendingSubRequests.delete(reqId);

            if (msg.error) {
              reject(new Error(`Subscription error: ${msg.error.message}`));
            } else if (msg.result) {
              const subId = msg.result;
              this.subscriptions.set(subId, callback);
              this.subscriptionTopics.set(subId, { topic, params, callback });
              resolve(subId);
            } else {
              reject(new Error("Invalid subscription response"));
            }
          } else if (this.pendingUnsubRequests.has(reqId)) {
            const { resolve, reject, subId } = this.pendingUnsubRequests.get(reqId);
            this.pendingUnsubRequests.delete(reqId);

            if (msg.error) {
              reject(new Error(`Unsubscription error: ${msg.error.message}`));
            } else {
              this.subscriptions.delete(subId);
              this.subscriptionTopics.delete(subId);
              resolve(msg.result === true);
            }
          }
        }
      } catch (err) {
        // Ignore parsing errors
      }
    };

    this.ws.onclose = () => {
      this.isConnected = false;
      if (this.autoReconnect) {
        this.reconnectTimer = setTimeout(() => this._connect(), 3000);
      }
    };

    this.ws.onerror = (err) => {
      this.isConnected = false;
    };
  }

  _sendSubscribe(topic, params) {
    return new Promise((resolve, reject) => {
      if (!this.isConnected) {
        return reject(new Error("WebSocket is not connected"));
      }

      const reqId = this.nextReqId++;
      const payload = {
        jsonrpc: "2.0",
        id: reqId,
        method: "lumina_subscribe",
        params: params ? [topic, params] : [topic]
      };

      this.pendingSubRequests.set(reqId, { 
        resolve, 
        reject, 
        topic, 
        params, 
        callback: () => {}
      });

      this.ws.send(JSON.stringify(payload));
    });
  }

  async subscribe(topic, params, callback) {
    if (typeof callback !== 'function') {
      throw new Error("Callback must be a function");
    }

    if (!this.isConnected) {
      // Wait for connection to open
      return new Promise((resolve, reject) => {
        const checkInterval = setInterval(() => {
          if (this.isConnected) {
            clearInterval(checkInterval);
            this.subscribe(topic, params, callback).then(resolve).catch(reject);
          }
        }, 100);
        
        // Timeout after 10s
        setTimeout(() => {
          clearInterval(checkInterval);
          reject(new Error("Timeout waiting for WebSocket connection to establish"));
        }, 10000);
      });
    }

    const reqId = this.nextReqId++;
    const payload = {
      jsonrpc: "2.0",
      id: reqId,
      method: "lumina_subscribe",
      params: params ? [topic, params] : [topic]
    };

    return new Promise((resolve, reject) => {
      this.pendingSubRequests.set(reqId, { resolve, reject, topic, params, callback });
      this.ws.send(JSON.stringify(payload));
    });
  }

  async subscribeNewHeads(callback) {
    return this.subscribe("newHeads", null, callback);
  }

  async subscribePendingTransactions(callback) {
    return this.subscribe("pendingTransactions", null, callback);
  }

  async subscribeAddressTransactions(address, callback) {
    return this.subscribe("addressTransactions", { address }, callback);
  }

  async subscribeLogs(filter, callback) {
    return this.subscribe("logs", filter, callback);
  }

  async unsubscribe(subId) {
    if (!this.isConnected) {
      this.subscriptions.delete(subId);
      this.subscriptionTopics.delete(subId);
      return true;
    }

    const reqId = this.nextReqId++;
    const payload = {
      jsonrpc: "2.0",
      id: reqId,
      method: "lumina_unsubscribe",
      params: [subId]
    };

    return new Promise((resolve, reject) => {
      this.pendingUnsubRequests.set(reqId, { resolve, reject, subId });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    this.autoReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
    }
    this.isConnected = false;
  }
}

// export { LuminaGrpcClient } from './grpc.js';
