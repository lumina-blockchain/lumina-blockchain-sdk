import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class LuminaGrpcClient {
  /**
   * @param {string} host Host target gRPC server (default: "127.0.0.1:50051")
   * @param {string} [protoPath] Custom path ke file lumina.proto
   */
  constructor(host = "127.0.0.1:50051", protoPath = null) {
    this.host = host;
    
    // Default proto path mengarah ke crates/api/proto/lumina.proto
    const defaultProtoPath = path.resolve(__dirname, '../../../crates/api/proto/lumina.proto');
    const finalProtoPath = protoPath || defaultProtoPath;

    const packageDefinition = protoLoader.loadSync(finalProtoPath, {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true
    });

    const protoDescriptor = grpc.loadPackageDefinition(packageDefinition);
    
    // Sesuai dengan package lumina.api.v1 di proto
    const luminaProto = protoDescriptor.lumina.api.v1;
    
    this.client = new luminaProto.LuminaGrpcService(
      this.host,
      grpc.credentials.createInsecure()
    );
  }

  /**
   * Mengambil saldo dan nonce untuk Bech32m address
   * @param {string} address Bech32m address (e.g. lum1...)
   * @returns {Promise<{balance: string, nonce: number, exists: boolean}>}
   */
  async getAccountState(address) {
    return new Promise((resolve, reject) => {
      this.client.getAccountState({ address }, (err, response) => {
        if (err) {
          reject(err);
        } else {
          resolve(response);
        }
      });
    });
  }

  /**
   * Mengambil data detail blok berdasarkan tinggi blok
   * @param {number} height Tinggi blok
   * @returns {Promise<{found: boolean, height: string, hash: string, previous_hash: string, timestamp: string, transactions: string[]}>}
   */
  async getBlockByHeight(height) {
    return new Promise((resolve, reject) => {
      this.client.getBlockByHeight({ height: BigInt(height) }, (err, response) => {
        if (err) {
          reject(err);
        } else {
          resolve(response);
        }
      });
    });
  }

  /**
   * Mengirim raw signed transaction bytes (bincode) ke mempool node
   * @param {Uint8Array} rawTransaction Uint8Array raw transaction bytes
   * @returns {Promise<{tx_hash: string, success: boolean, error_message: string}>}
   */
  async submitTransaction(rawTransaction) {
    return new Promise((resolve, reject) => {
      this.client.submitTransaction({ raw_transaction: Buffer.from(rawTransaction) }, (err, response) => {
        if (err) {
          reject(err);
        } else {
          resolve(response);
        }
      });
    });
  }

  /**
   * Melakukan streaming real-time untuk pemantauan blok baru
   * @param {number} startHeight Tinggi blok awal streaming
   * @param {function(object)} onNotification Callback saat menerima BlockNotification baru
   * @param {function(Error)} onError Callback jika terjadi error streaming
   * @returns {object} gRPC stream instance
   */
  subscribeBlocks(startHeight, onNotification, onError = () => {}) {
    const stream = this.client.subscribeBlocks({ start_height: BigInt(startHeight) });
    
    stream.on('data', (notification) => {
      onNotification(notification);
    });

    stream.on('error', (err) => {
      onError(err);
    });

    return stream;
  }
}
