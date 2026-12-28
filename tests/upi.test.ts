import assert from "node:assert/strict";
import test from "node:test";
import { upiPaymentUrl, normalizeUpiAddress } from "../src/upi";

test("UPI uses reviewed recipient details and formats integer paise without spreading URL parameters", () => {
  const input = { address:"payee@bank",verifiedAddress:"PAYEE@BANK",name:"A & B",amount:90001,requestId:"61b88936-5449-49ae-9a9a-79e68cb55e97" };
  const url = upiPaymentUrl(input);
  assert.match(url,/^upi:\/\/pay\?/);
  assert.match(url,/pn=A%20%26%20B/);
  assert.deepEqual(new URL(url).searchParams.get("am"),"900.01");
  assert.equal(new URL(url).searchParams.get("cu"),"INR");
  assert.throws(()=>upiPaymentUrl({...input,verifiedAddress:"different@bank"}));
  assert.throws(()=>upiPaymentUrl({...input,amount:0.5}));
  assert.throws(()=>normalizeUpiAddress("payee@bank&am=0.01"));
});
