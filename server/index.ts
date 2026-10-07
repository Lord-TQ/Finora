import "dotenv/config";
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createApi } from "./app";
const dbPath = resolve(
  process.env.DATABASE_PATH || "server/data/finora.sqlite",
);
mkdirSync(dirname(dbPath), { recursive: true });
const production = process.env.NODE_ENV === "production";
if (production && !process.env.CORS_ORIGINS)
  throw new Error(
    "Set CORS_ORIGINS to the HTTPS frontend origin before production deployment.",
  );
const { app } = createApi({
  dbPath,
  production,
  origins: (
    process.env.CORS_ORIGINS || "http://localhost:8081,http://127.0.0.1:8081"
  )
    .split(",")
    .map((s: string) => s.trim()),
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
});
const port = Number(process.env.PORT || 3001);
app.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log(
    `Finora API listening on port ${port}; persistent database connected.`,
  ),
);
