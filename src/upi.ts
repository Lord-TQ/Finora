const upiPattern = /^[a-z0-9][a-z0-9._-]{0,63}@[a-z0-9][a-z0-9.-]{1,63}$/;

export function normalizeUpiAddress(input: string) {
  const address = input.trim().toLowerCase();
  if (!upiPattern.test(address)) throw new Error("Enter a UPI ID such as name@provider.");
  return address;
}

export function upiPaymentUrl(input: { address: string; verifiedAddress: string; name: string; amount: number; requestId: string }) {
  const address = normalizeUpiAddress(input.address);
  if (normalizeUpiAddress(input.verifiedAddress) !== address) throw new Error("Enter the recipient’s UPI ID after verifying it with them.");
  if (!Number.isSafeInteger(input.amount) || input.amount<1 || input.amount>10000000000) throw new Error("Invalid payment amount.");
  if (!/^[0-9a-f-]{36}$/i.test(input.requestId)) throw new Error("Invalid payment reference.");
  const amount = `${Math.floor(input.amount/100)}.${String(input.amount%100).padStart(2,"0")}`;
  const params = { pa:address,pn:input.name,am:amount,cu:"INR",tr:input.requestId.replaceAll("-",""),tn:"Finora balance payment" };
  return `upi://pay?${Object.entries(params).map(([key,value])=>`${key}=${encodeURIComponent(value)}`).join("&")}`;
}
