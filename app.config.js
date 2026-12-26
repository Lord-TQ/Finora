const { isPublicKey } = require("./src/supabase/publicKey.cjs");

module.exports = ({ config }) => {
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (key && !isPublicKey(key)) {
    throw new Error("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY must contain a Supabase publishable or legacy anon key.");
  }
  return config;
};
