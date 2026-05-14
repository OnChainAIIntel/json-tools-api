# JSON Tools API

x402-monetized JSON utilities. $0.005 USDC per call on Base or Solana.

## Endpoints

All endpoints accept `POST` with `Content-Type: application/json`. Each call requires an `X-PAYMENT` header carrying a valid x402 payment payload.

| Path | Body | Returns |
|---|---|---|
| `/api/validate` | `{ json: string }` | `{ valid: true }` or `{ valid: false, error, line, column }` |
| `/api/format` | `{ json: string, indent?: 0..10 }` | `{ formatted: string }` |
| `/api/minify` | `{ json: string }` | `{ minified: string, savings_pct: number }` |
| `/api/compare` | `{ json1: string, json2: string }` | `{ equal: bool, diffs: [{ path, type, value1, value2 }] }` |

## Pricing

`$0.005` USDC per call (5000 atomic units, 6 decimals). Settled on-chain via x402 facilitator.

## Env vars

- `X402_PAY_TO_EVM` — receive Base USDC payments at this 0x address
- `X402_PAY_TO_SOL` — receive Solana USDC payments at this base58 address
- `X402_FACILITATOR_URL` — defaults to `https://facilitator.coinbase.com`
