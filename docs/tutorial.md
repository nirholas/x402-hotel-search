# Tutorial: from clone to your first paid hotel query

Install → env → run → first 402 → paid call → reading the artifact → mainnet.

## 1. Install

```bash
git clone https://github.com/nirholas/x402-hotel-search
cd x402-hotel-search
npm install
```

Requires Node `^22.20.0 || >=24.5.0`.

## 2. Configure

```bash
cp .env.example .env
```

`.env.example` ships with working defaults for **both payment rails**, so the
service runs immediately. Change these two to receive funds yourself:

```
# EVM (Base / Base Sepolia) USDC receive address
PAY_TO_ADDRESS=0x40252CFDF8B20Ed757D61ff157719F33Ec332402
# Solana USDC receive address
SOLANA_PAY_TO_ADDRESS=WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW
```

Every paid route offers both rails and the caller picks. If you only want one,
delete the other address — that rail is dropped from the 402 challenge with a
warning, and the remaining rail keeps working.

### Live hotel data (optional)

Amadeus is a keyed API, so it is env-gated. Without keys the server returns
deterministic fixtures and the demo still works end to end:

```
AMADEUS_CLIENT_ID=
AMADEUS_CLIENT_SECRET=
```

Free sandbox keys, no card required: create an app at
[developers.amadeus.com](https://developers.amadeus.com) and copy the key and
secret. With both set, `/search` and `/offer` hit the real Hotel Search API.

**Every response carries a `source` field** (`"amadeus"` or `"fixture"`) so a
caller always knows which it got. Do not quote a fixture rate as a real price.

## 3. Run the server

```bash
npm run dev
```

The startup banner shows both rails, the active data source, and every paid
route with its price:

```
  Payment rails (USDC — the client picks):
    evm    eip155:84532                            USDC → 0x40252CFDF8B20Ed757D61ff157719F33Ec332402  via https://x402.org/facilitator
    solana solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1 USDC → WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW  via https://x402.org/facilitator

  Data source: fixtures (deterministic) — set AMADEUS_CLIENT_ID + AMADEUS_CLIENT_SECRET for live data

  Paid routes (x402, USDC on Base or Solana):
    GET /search              $0.005  hotel offers by city/date
    GET /offer/:offerId      $0.003  priced offer detail
```

## 4. Your first 402

```bash
curl -s "http://localhost:4023/search?cityCode=NYC&checkInDate=2026-09-15&checkOutDate=2026-09-18" \
  | jq '.accepts[] | {network, asset, payTo, amount}'
```

```json
{
  "network": "eip155:84532",
  "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  "payTo": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402",
  "amount": "5000"
}
{
  "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW",
  "amount": "5000"
}
```

`HTTP/1.1 402 Payment Required` with an `accepts[]` array holding **one entry per
rail** — price in atomic USDC (6 decimals, so `5000` = $0.005), the CAIP-2
network (`eip155:84532` is Base Sepolia, `solana:EtWT…` is Solana Devnet), the
`payTo` address, and the USDC contract or mint. The same object comes base64 in
the `PAYMENT-REQUIRED` header, which is what x402 v2 clients read. The client chooses which rail to
settle on.

## 5. A paid call

### Base (EVM)

You need a wallet with Base Sepolia USDC (free from the
[Circle faucet](https://faucet.circle.com)). Base Sepolia ETH is **not** needed —
x402 uses gasless EIP-3009 transfers.

```bash
export PRIVATE_KEY=0xYourTestKey
npm run client
```

`examples/agent-client.ts` inspects the 402, searches NYC for three nights
($0.005), pulls detail on the cheapest room ($0.003), and prints the decoded
`PAYMENT-RESPONSE` settlement receipt.

### Solana

Pick the Solana entry from `accepts[]` instead, sign an SPL USDC transfer to
its `payTo`, and send it in the same base64 `PAYMENT-SIGNATURE` header. With
`@x402/fetch`, register `ExactSvmScheme` from `@x402/svm/exact/client` for
`"solana:*"` and it does this for you. Both rails end at the same 200 and the
same artifact — only `PAYMENT-RESPONSE` differs, naming the network that settled.

The payment is settled only after the route answers below 400, so a bad
parameter or an upstream error costs nothing.

## 6. Reading the artifacts

`/search` gives you complete offers, cheapest first:

```json
{
  "source": "fixture",
  "nights": 3,
  "currency": "USD",
  "offers": [
    {
      "offerId": "fx-NYC-2026-09-15-2026-09-18-2-1-0",
      "hotel": {
        "name": "Lantern Inn New York", "rating": 2,
        "address": { "cityName": "New York", "countryCode": "US", "line": "57 Market St" },
        "geo": { "latitude": 40.74049, "longitude": -73.98414 },
        "amenities": ["AIRPORT_SHUTTLE", "SPA", "RESTAURANT"]
      },
      "room": { "type": "SUPERIOR_KING", "beds": 1, "bedType": "KING" },
      "boardType": "ROOM_ONLY",
      "price": { "total": "643.39", "perNight": "214.46", "currency": "USD" },
      "cancellation": { "refundable": false, "policy": "Non-refundable rate — no cancellation or date change." }
    }
  ]
}
```

Note what is already here: hotel, star rating, location, amenities, room type,
board type, cancellation policy, and both total and per-night price. **You often
do not need the `/offer` call at all** — pay for it when you want the breakdown
spelled out or a fresh re-price on a candidate you are actually choosing.

`/offer/:offerId` returns the same offer plus a `priceBreakdown` and a
`priceGuarantee` string describing exactly how firm the number is:

```json
{
  "priceBreakdown": {
    "nights": 3, "perNight": "214.46", "total": "643.39", "currency": "USD",
    "note": "214.46 USD per night x 3 night(s), 2 adult(s)."
  },
  "priceGuarantee": "Fixture mode — deterministic price, stable for identical queries."
}
```

> **Live offer ids are time-limited.** Amadeus expires hotel offers, so an `am-…`
> id may 404 after a while — re-run `/search` for fresh ids. If the upstream offer
> is gone but this server still cached it from your `/search`, you get that copy
> with a `priceGuarantee` saying so. Fixture `fx-…` ids encode their own query and
> never expire.

## 7. Going to mainnet

```
NETWORK=base                     # Base mainnet; Solana follows to mainnet
# FACILITATOR_URL defaults to https://facilitator.payai.network on mainnet
PUBLIC_BASE_URL=https://hotels.example.com
AMADEUS_HOST=https://api.amadeus.com
```

- One facilitator settles both rails. On mainnet it defaults to
  `https://facilitator.payai.network` (free, no key); a custom `FACILITATOR_URL`
  must list Base and Solana mainnet in its `/supported` response, or the rail it
  lacks is left out of the 402. The Solana fee payer is read from the
  facilitator, so there is nothing to configure for it.
- `PAY_TO_ADDRESS` and `SOLANA_PAY_TO_ADDRESS` now receive real USDC.
- `PUBLIC_BASE_URL` makes the `resource` field in your 402 quotes match your
  public URL — agents and facilitators check it.
- Swap `AMADEUS_HOST` to the production host once you have production Amadeus
  credentials; the free sandbox host serves a limited, non-live hotel set.
- `/search` resolves a city to hotel ids and then fetches offers, so it costs two
  upstream Amadeus calls. Price the route above that combined cost.

## Where to next

- [API reference](api.md)
- [For AI agents](agents.md) — discovery, MCP, listings
- [examples/curl.md](https://github.com/nirholas/x402-hotel-search/blob/main/examples/curl.md) — the raw wire flow
