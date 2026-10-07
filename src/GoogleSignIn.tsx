import React, { useEffect, useRef, useState } from "react";
import { View, Platform } from "react-native";
import { T, Button } from "./ui";
import { request, Account } from "./api";
export default function GoogleSignIn({
  clientId,
  onSuccess,
}: {
  clientId: string;
  onSuccess: (u: Account) => void;
}) {
  const holder = useRef<View>(null),
    callback = useRef(onSuccess),
    [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  callback.current = onSuccess;
  useEffect(() => {
    if (!clientId || Platform.OS !== "web") return;
    let active = true;
    async function setup() {
      try {
        if (!(window as any).google?.accounts?.id)
          await new Promise<void>((resolve, reject) => {
            let script = document.querySelector<HTMLScriptElement>(
              "script[data-finora-google]",
            );
            if (!script) {
              script = document.createElement("script");
              script.src = "https://accounts.google.com/gsi/client";
              script.async = true;
              script.dataset.finoraGoogle = "true";
              document.head.appendChild(script);
            }
            script.addEventListener("load", () => resolve(), { once: true });
            script.addEventListener(
              "error",
              () =>
                reject(
                  new Error(
                    "Google sign-in could not load. Please check your connection.",
                  ),
                ),
              { once: true },
            );
          });
        const { nonce } = await request("/auth/google-challenge", "POST", {});
        if (!active || !holder.current) return;
        const google = (window as any).google;
        google.accounts.id.initialize({
          client_id: clientId,
          nonce,
          callback: async ({ credential }: { credential: string }) => {
            try {
              const data = await request("/auth/google", "POST", {
                credential,
              });
              if (active) callback.current(data.user);
            } catch (e) {
              setError((e as Error).message);
            }
          },
        });
        google.accounts.id.renderButton(holder.current, {
          theme: "outline",
          size: "large",
          width: 300,
          text: "continue_with",
          shape: "pill",
        });
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    setup();
    return () => {
      active = false;
    };
  }, [clientId, attempt]);
  if (!clientId)
    return (
      <View style={{ gap: 12 }}><Button title="Continue with Google" variant="secondary" disabled onPress={() => {}} /><T muted style={{ fontSize: 12, textAlign: "center", lineHeight: 19 }}>
        Google sign-in is awaiting configuration. You can create an account with
        email now.
      </T></View>
    );
  if (Platform.OS !== "web")
    return (
      <T muted style={{ fontSize: 12 }}>
        Google sign-in is available in Finora’s web app. Use email sign-in on
        this device.
      </T>
    );
  return (
    <View style={{ alignItems: "center", gap: 8 }}>
      <View ref={holder} />
      {!!error && (
        <><T accessibilityRole="alert" style={{ color: "#b45b50" }}>
          {error}
        </T><Button title="Try Google again" variant="secondary" onPress={() => { setError(''); setAttempt(n => n + 1); }} /></>
      )}
    </View>
  );
}
