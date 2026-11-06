# Community event catalog

Created 15 Sepolia events in two new, independently funded pools. Each pool received 500 vTEST. Existing pools and ENS routing were not modified. New pools use the factory default 1inch venue and creator-wallet resolution, not an automated oracle.

**Trading closes:** 8 November 2026, 00:00 UTC / 05:30 IST. **Measured day:** 8 November UTC. **Resolver:** the existing deployer wallet.

Each question compares English Wikipedia pageviews for two exact article titles. Yes means A has strictly more views; ties resolve No. If either count is unavailable by 10 November, 12:00 UTC, resolve Void. Settlement is manual after the source publishes both daily counts; evidence must include both API responses.

Source: [Wikimedia Analytics API](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/reference/page-views.html). Article titles are URL-encoded; use all-access/user daily views, without redirect aggregation.

| Pool | Event | Category | Question |
|---|---:|---|---|
| Internet Pulse | 0 | Crypto | Will Bitcoin draw more readers than Ethereum? |
| Internet Pulse | 1 | Crypto | Can Dogecoin beat Solana for attention? |
| Internet Pulse | 2 | Crypto | Will Ethereum outrank Dogecoin? |
| Internet Pulse | 3 | Technology | Will ChatGPT outdraw Google Gemini? |
| Internet Pulse | 4 | Technology | Will Python beat JavaScript? |
| Internet Pulse | 5 | Technology | Will AI get more readers than Bitcoin? |
| Internet Pulse | 6 | Space | Will SpaceX outdraw NASA? |
| Internet Pulse | 7 | Space | Will Mars beat the Moon? |
| Culture Club | 0 | Space | Will Webb outdraw the space station? |
| Culture Club | 1 | Sport | Will Messi beat Ronaldo for attention? |
| Culture Club | 2 | Sport | Will cricket outdraw football? |
| Culture Club | 3 | Sport | Will Hamilton beat Verstappen? |
| Culture Club | 4 | Film | Will Interstellar outdraw Dune? |
| Culture Club | 5 | Film | Will Barbie beat Oppenheimer? |
| Culture Club | 6 | Film | Will Batman beat Spider-Man? |

## Public deployment proof

- **Internet Pulse**: [engine](https://sepolia.etherscan.io/address/0x3a807299333FfFd8E42A9bEF8A0cE1ac308eEBA3) · [creation](https://sepolia.etherscan.io/tx/0x8cfb61d26343f7ffbebf4fbcd56dc000b92294b96e87aa85559a7a90c5ac3e4b).
- **Culture Club**: [engine](https://sepolia.etherscan.io/address/0xa460CE1E5fD527af14ED0A434f0D78b912ED18bd) · [creation](https://sepolia.etherscan.io/tx/0x73c3e29c9694306cd35308b83db6cd1325824e042080826d42f1c80fbac1fbd4).

Full immutable criteria, hashes, addresses and all confirmed publication receipts: `deployments/community-events.json`. The creation script resumes by factory identity and checks each frozen event before publishing, so retries do not redeploy existing pools. It reads the signing key from hidden stdin; no key is saved.

UI changes: collection shortcuts, category filters, pool search, compact event titles, visible measurement date and expandable settlement rules. Removed the large network banner and repetitive protocol copy. Initial loading no longer flashes sample markets. Essential network/token information and wallet approval checks are retained.
