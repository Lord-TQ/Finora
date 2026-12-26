import type { Session, SupabaseClient } from "@supabase/supabase-js";

export type OnlineProfile = {
  username: string;
  display_name: string;
  finora_id: string;
};
const profileFields = "username,display_name,finora_id";

export function createAccountService(client: SupabaseClient) {
  return {
    async restoreSession() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data.session;
    },
    onSessionChange(callback: (session: Session | null) => void) {
      const { data } = client.auth.onAuthStateChange((_event, session) => callback(session));
      return () => data.subscription.unsubscribe();
    },
    async register(email: string, password: string) {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) throw error;
      return data.session;
    },
    async signIn(email: string, password: string) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data.session;
    },
    async signOut() {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw error;
    },
    async sendVerificationCode(email: string) {
      const { error } = await client.auth.resend({ type: "signup", email });
      if (error) throw error;
    },
    async requestPasswordReset(email: string) {
      const { error } = await client.auth.resetPasswordForEmail(email);
      if (error) throw error;
    },
    async verifyCode(email: string, token: string, type: "email" | "recovery") {
      if (!/^\d{6}$/.test(token)) throw new Error("Enter the six-digit code from your email.");
      const { data, error } = await client.auth.verifyOtp({ email, token, type });
      if (error) throw error;
      if (!data.session) throw new Error("Finora could not start your account session. Try signing in.");
      return data.session;
    },
    async updatePassword(password: string) {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
    },
    async readProfile(userId: string): Promise<OnlineProfile | null> {
      const { data, error } = await client.from("profiles").select(profileFields).eq("id", userId).maybeSingle();
      if (error) throw error;
      return data;
    },
    async saveProfile(userId: string, displayName: string, username: string, exists: boolean): Promise<OnlineProfile> {
      const name = displayName.trim();
      const handle = username.trim().toLowerCase();
      if (!name || name.length > 80) throw new Error("Enter a display name of 1–80 characters.");
      if (!/^[a-z0-9_]{3,24}$/.test(handle)) throw new Error("Use 3–24 letters, numbers, or underscores for your username.");
      const profile = { display_name: name, username: handle };
      const table = client.from("profiles");
      const write = exists ? table.update(profile).eq("id", userId) : table.insert({ id: userId, ...profile });
      const { data, error } = await write.select(profileFields).single();
      if (error?.code === "23505") throw new Error("That username is already taken. Choose another.");
      if (error) throw error;
      return data;
    },
  };
}
