package lumina

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"strings"

	"github.com/btcsuite/btcutil/bech32"
	"github.com/zeebo/blake3"
)

// AddressPrefix adalah prefix Bech32m yang digunakan jaringan.
// Harus sesuai dengan field `address_prefix` di genesis.json node.
// Contoh valid: "lum", "lumina", "nod", "chain" (2-6 huruf kecil a-z)
const AddressPrefix = "lum"

// Helper: Bincode-compatible Varint Encoding
func encodeVarint(value uint64) []byte {
	if value <= 250 {
		return []byte{byte(value)}
	}
	if value <= 0xFFFF {
		buf := make([]byte, 3)
		buf[0] = 251
		binary.LittleEndian.PutUint16(buf[1:], uint16(value))
		return buf
	}
	if value <= 0xFFFFFFFF {
		buf := make([]byte, 5)
		buf[0] = 252
		binary.LittleEndian.PutUint32(buf[1:], uint32(value))
		return buf
	}
	buf := make([]byte, 9)
	buf[0] = 253
	binary.LittleEndian.PutUint64(buf[1:], value)
	return buf
}

type Wallet struct {
	PrivateKey ed25519.PrivateKey
	PublicKey  ed25519.PublicKey
	Address    string
}

func NewRandomWallet() (*Wallet, error) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	
	hash := blake3.Sum256(pub)
	addrBytes := hash[:20]
	words, _ := bech32.ConvertBits(addrBytes, 8, 5, true)
	address, _ := EncodeBech32m(AddressPrefix, words)

	return &Wallet{
		PrivateKey: priv,
		PublicKey:  pub,
		Address:    address,
	}, nil
}

func NewWalletFromHex(hexKey string) (*Wallet, error) {
	hexKey = strings.TrimPrefix(hexKey, "0x")
	seed, err := hex.DecodeString(hexKey)
	if err != nil {
		return nil, err
	}
	if len(seed) > 32 {
		seed = seed[:32]
	}

	priv := ed25519.NewKeyFromSeed(seed)
	pub := priv.Public().(ed25519.PublicKey)

	hash := blake3.Sum256(pub)
	addrBytes := hash[:20]
	words, _ := bech32.ConvertBits(addrBytes, 8, 5, true)
	address, _ := EncodeBech32m(AddressPrefix, words)

	return &Wallet{
		PrivateKey: priv,
		PublicKey:  pub,
		Address:    address,
	}, nil
}

type Transaction struct {
	From  []int  `json:"from"`
	To    []int  `json:"to"`
	Value uint64 `json:"value"`
	Nonce uint64 `json:"nonce"`
	Data  []int  `json:"data"`
}

func toIntArray(buf []byte) []int {
	if buf == nil {
		return []int{}
	}
	res := make([]int, len(buf))
	for i, b := range buf {
		res[i] = int(b)
	}
	return res
}

type Payload struct {
	Transaction Transaction `json:"transaction"`
	Signature   []int       `json:"signature"`
	PublicKey   []int       `json:"pubkey"`
}

func (w *Wallet) SignTransaction(toAddr string, valueStr string, nonce uint64, data []byte) (*Payload, string, error) {
	_, fromWords, err := DecodeBech32m(w.Address)
	if err != nil { return nil, "", err }
	fromBytes, err := bech32.ConvertBits(fromWords, 5, 8, false)
	if err != nil { return nil, "", err }

	_, toWords, err := DecodeBech32m(toAddr)
	if err != nil { return nil, "", err }
	toBytes, err := bech32.ConvertBits(toWords, 5, 8, false)
	if err != nil { return nil, "", err }

	valBig := new(big.Int)
	valBig.SetString(valueStr, 10)

	var buf bytes.Buffer
	buf.Write(fromBytes)
	buf.Write(toBytes)
	buf.Write(encodeVarint(valBig.Uint64()))
	buf.Write(encodeVarint(nonce))
	buf.Write(encodeVarint(uint64(len(data))))
	if len(data) > 0 {
		buf.Write(data)
	}

	hash := blake3.Sum256(buf.Bytes())
	sig := ed25519.Sign(w.PrivateKey, hash[:])

	payload := &Payload{
		Transaction: Transaction{
			From:  toIntArray(fromBytes),
			To:    toIntArray(toBytes),
			Value: 0,
			Nonce: nonce,
			Data:  toIntArray(data),
		},
		Signature: toIntArray(sig),
		PublicKey: toIntArray(w.PublicKey),
	}

	return payload, valBig.String(), nil
}

type Client struct {
	RPCUrl string
}

func NewClient(url string) *Client {
	return &Client{RPCUrl: url}
}

func (c *Client) getJson(path string) (map[string]interface{}, error) {
	resp, err := http.Get(fmt.Sprintf("%s%s", c.RPCUrl, path))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	
	var res map[string]interface{}
	err = json.NewDecoder(resp.Body).Decode(&res)
	return res, err
}

func (c *Client) GetBalance(address string) (map[string]interface{}, error) {
	return c.getJson("/balance/" + address)
}

func (c *Client) GetTransaction(hash string) (map[string]interface{}, error) {
	return c.getJson("/tx/" + hash)
}

func (c *Client) GetNetworkStats() (map[string]interface{}, error) {
	return c.getJson("/network/stats")
}

func (c *Client) SendTransaction(w *Wallet, to string, amountStr string) (map[string]interface{}, error) {
	state, err := c.GetBalance(w.Address)
	if err != nil {
		return nil, err
	}
	
	nonce := uint64(0)
	if n, ok := state["next_nonce"].(float64); ok {
		nonce = uint64(n)
	}

	payload, valStr, err := w.SignTransaction(to, amountStr, nonce, nil)
	if err != nil {
		return nil, err
	}

	payloadBytes, _ := json.Marshal(payload)
	payloadStr := strings.Replace(string(payloadBytes), `"value":0`, `"value":`+valStr, 1)

	resp, err := http.Post(fmt.Sprintf("%s/submit", c.RPCUrl), "application/json", strings.NewReader(payloadStr))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	var result map[string]interface{}
	json.NewDecoder(resp.Body).Decode(&result)

	// Ensure hash is captured if status is ok
	if result["status"] == "ok" && result["hash"] == nil {
		if val, ok := result["tx_hash"]; ok { result["hash"] = val }
		if val, ok := result["id"]; ok { result["hash"] = val }
	}
	
	return result, nil
}

// BECH32M Implementation
func EncodeBech32m(hrp string, data []byte) (string, error) {
	checksum := bech32mCreateChecksum(hrp, data)
	combined := append(data, checksum...)
	var b strings.Builder
	b.WriteString(hrp)
	b.WriteString("1")
	for _, v := range combined {
		b.WriteByte("qpzry9x8gf2tvdw0s3jn54khce6mua7l"[v])
	}
	return b.String(), nil
}

func DecodeBech32m(bech string) (string, []byte, error) {
	pos := strings.LastIndex(bech, "1")
	if pos < 1 || pos+7 > len(bech) { return "", nil, fmt.Errorf("invalid format") }
	hrp := bech[:pos]
	dataStr := bech[pos+1:]
	data := make([]byte, len(dataStr))
	for i := 0; i < len(dataStr); i++ {
		idx := strings.IndexByte("qpzry9x8gf2tvdw0s3jn54khce6mua7l", dataStr[i])
		if idx == -1 { return "", nil, fmt.Errorf("invalid character") }
		data[i] = byte(idx)
	}
	if bech32mPolymod(append(bech32mHrpExpand(hrp), data...)) != 0x2bc830a3 {
		return "", nil, fmt.Errorf("checksum failed")
	}
	return hrp, data[:len(data)-6], nil
}

func bech32mCreateChecksum(hrp string, data []byte) []byte {
	values := append(bech32mHrpExpand(hrp), data...)
	values = append(values, []byte{0, 0, 0, 0, 0, 0}...)
	polymod := bech32mPolymod(values) ^ 0x2bc830a3
	res := make([]byte, 6)
	for i := 0; i < 6; i++ {
		res[i] = byte((polymod >> uint(5*(5-i))) & 31)
	}
	return res
}

func bech32mHrpExpand(hrp string) []byte {
	v := make([]byte, len(hrp)*2+1)
	for i := 0; i < len(hrp); i++ {
		v[i] = hrp[i] >> 5
		v[i+len(hrp)+1] = hrp[i] & 31
	}
	v[len(hrp)] = 0
	return v
}

func bech32mPolymod(values []byte) uint32 {
	gen := []uint32{0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3}
	chk := uint32(1)
	for _, v := range values {
		b := chk >> 25
		chk = (chk&0x1ffffff)<<5 ^ uint32(v)
		for i := 0; i < 5; i++ {
			if (b>>uint(i))&1 == 1 {
				chk ^= gen[i]
			}
		}
	}
	return chk
}
