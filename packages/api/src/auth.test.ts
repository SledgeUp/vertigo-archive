import { it, expect, afterEach } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { Store } from "./store";
import { Auth } from "./auth";
const stores: Store[] = [];
afterEach(() => stores.splice(0).forEach((s) => s.close()));
const key =
  "0x1111111111111111111111111111111111111111111111111111111111111111";
it("authenticates a real wallet signature and consumes the challenge once", async () => {
  const store = new Store();
  stores.push(store);
  const auth = new Auth(store, "http://127.0.0.1:3000"),
    account = privateKeyToAccount(key);
  const c = await auth.challenge(account.address),
    sig = await account.signMessage({ message: c.message });
  const result = await auth.verify(c.id, sig);
  expect((await auth.session(result.token)).wallet).toBe(account.address);
  await expect(auth.verify(c.id, sig)).rejects.toThrow(/already used/);
});
it("rejects a signature from another wallet", async () => {
  const store = new Store();
  stores.push(store);
  const auth = new Auth(store, "http://127.0.0.1:3000");
  const c = await auth.challenge("0x0000000000000000000000000000000000000001"),
    sig = await privateKeyToAccount(key).signMessage({ message: c.message });
  await expect(auth.verify(c.id, sig)).rejects.toThrow(/invalid/);
});
