/**
 * Agent client example: shop hotels in a city, then pull the full detail and
 * price breakdown for the cheapest offer — paying per query with x402.
 *
 * This service is dual-rail: every 402 quotes USDC on **Base** and on **Solana**,
 * and the client picks. This example registers the official EVM scheme with
 * `@x402/fetch` (x402 v2), so it pays on Base; the commented section at the
 * bottom shows the Solana signer, and examples/curl.md has the raw wire format.
 *
 * Usage:
 *   export PRIVATE_KEY=0x…                  # testnet wallet with Base Sepolia USDC
 *   export BASE_URL=http://localhost:4023   # optional
 *   npm run client
 *
 * Free testnet USDC on Base Sepolia: https://faucet.circle.com
 */
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { privateKeyToAccount } from "viem/accounts";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4023";
const pk = process.env.PRIVATE_KEY;
if (!pk) {
  console.error(
    "Set PRIVATE_KEY to a funded Base Sepolia wallet key (free USDC: https://faucet.circle.com)",
  );
  process.exit(1);
}

const client = new x402Client().register(
  "eip155:*",
  new ExactEvmScheme(privateKeyToAccount(pk as `0x${string}`)),
);
// Refuse any single payment above 100000 atomic USDC units = $0.10.
const MAX_PER_CALL = 100_000n;
client.onBeforePaymentCreation(async ({ selectedRequirements }) => {
  if (BigInt(selectedRequirements.amount) > MAX_PER_CALL) {
    return { abort: true, reason: `price ${selectedRequirements.amount} is above the per-call cap` };
  }
});
const payFetch = wrapFetchWithPayment(fetch, client);

// 1. Free: which data source is this deployment on?
const health = await (await fetch(`${BASE_URL}/health`)).json();
console.log(`Service: ${health.service}  data source: ${health.source}  rails: ${health.rails}`);
if (health.source === "fixture") {
  console.log("(fixtures — set AMADEUS_CLIENT_ID/SECRET on the server for live rates)");
}

// 2. Free: inspect the unpaid 402 to see both rails and the exact price.
const query = "cityCode=NYC&checkInDate=2026-09-15&checkOutDate=2026-09-18&adults=2&max=3";
const unpaid = await fetch(`${BASE_URL}/search?${query}`);
const required = unpaid.headers.get("PAYMENT-REQUIRED");
if (unpaid.status === 402 && required) {
  console.log("\n402 quote — accepted rails:");
  for (const a of decodePaymentRequiredHeader(required).accepts) {
    console.log(`  ${a.network.padEnd(42)} ${a.amount.padStart(8)} atomic USDC → ${a.payTo}`);
  }
}

// 3. Paid ($0.005): search.
console.log("\nSearching hotels in NYC, 3 nights, 2 adults …");
const searchRes = await payFetch(`${BASE_URL}/search?${query}`);
if (!searchRes.ok) {
  console.error(`Search failed: ${searchRes.status}`, await searchRes.text());
  process.exit(1);
}
const search = await searchRes.json();
console.log(`Source: ${search.source}  nights: ${search.nights}  offers: ${search.offers.length}`);
for (const o of search.offers) {
  console.log(
    `  ${o.hotel.name.padEnd(32)} ${"*".repeat(o.hotel.rating).padEnd(5)} ` +
      `${(o.price.total + " " + o.price.currency).padStart(12)} total  ` +
      `${o.price.perNight}/night  ${o.boardType}  ` +
      `${o.cancellation.refundable ? "refundable" : "non-refundable"}`,
  );
}

const receipt = searchRes.headers.get("PAYMENT-RESPONSE");
if (receipt) {
  console.log("\nPAYMENT-RESPONSE (settlement receipt):");
  console.log(JSON.stringify(decodePaymentResponseHeader(receipt), null, 2));
}

// 4. Paid ($0.003): full detail on the cheapest offer.
const cheapest = search.offers[0];
console.log(`\nPulling detail for ${cheapest.offerId} …`);
const detail = await (await payFetch(`${BASE_URL}/offer/${cheapest.offerId}`)).json();
console.log(`  ${detail.offer.hotel.name} — ${detail.offer.hotel.address.line}`);
console.log(`  Room: ${detail.offer.room.type} (${detail.offer.room.beds} x ${detail.offer.room.bedType})`);
console.log(`  ${detail.offer.room.description}`);
console.log(`  Amenities: ${detail.offer.hotel.amenities.join(", ")}`);
console.log(`  ${detail.priceBreakdown.note}`);
console.log(`  Cancellation: ${detail.offer.cancellation.policy}`);
console.log(`  ${detail.priceGuarantee}`);

console.log("\nTotal spent this run: $0.008 (search $0.005 + offer detail $0.003)");

// ————— Paying on the Solana rail instead —————
//
// Same routes, same prices, same artifacts — only the signer differs. Register
// the official SVM scheme next to (or instead of) the EVM one; the client picks
// whichever rail it has a signer for. The Solana entry in `accepts` looks like
// this on an unmodified server (Solana Devnet next to Base Sepolia):
//
//   {
//     "scheme": "exact",
//     "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
//     "amount": "5000",                                          // $0.005
//     "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",   // USDC mint
//     "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW",
//     "extra": { "feePayer": "<the facilitator's fee payer>" }
//   }
//
// The facilitator's fee payer covers the SOL network fee, so the buyer needs
// USDC only.
//
//   import { ExactSvmScheme } from "@x402/svm/exact/client";
//   import { createKeyPairSignerFromBytes } from "@solana/kit";
//   import { base58 } from "@scure/base";
//
//   const signer = await createKeyPairSignerFromBytes(base58.decode(process.env.SOLANA_PRIVATE_KEY!));
//   const client = new x402Client().register("solana:*", new ExactSvmScheme(signer));
//   const payFetch = wrapFetchWithPayment(fetch, client);
//   const res = await payFetch(`${BASE_URL}/search?${query}`);   // identical shape to the EVM path
