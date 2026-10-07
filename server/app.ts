import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  randomUUID,
  createHash,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import { emptyState } from "../src/empty";
import { State, balances, processRenewals } from "../src/domain";
import { validateState } from "./validation";

const scrypt = promisify(scryptCb);
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const safeUser = (u: any) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  provider: u.google_sub ? "google" : "password",
});
const person = (u: any) => ({
  id: u.id,
  name: u.name,
  initials: u.name
    .split(" ")
    .map((s: string) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase(),
  color: "#dce8d7",
});
const emailSchema = z
  .string()
  .email()
  .max(254)
  .transform((s) => s.trim().toLowerCase());
const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128);
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function createApi({
  dbPath = ":memory:",
  origins = ["http://localhost:8081", "http://127.0.0.1:8081"],
  googleClientId = "",
  production = false,
  disableLimits = false,
} = {}) {
  const db = new DatabaseSync(dbPath);
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;",
  );
  db.exec(`CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT, salt TEXT, google_sub TEXT UNIQUE, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK(kind IN ('personal','social')), name TEXT NOT NULL, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, invite_hash TEXT UNIQUE, invite_expires INTEGER);
    CREATE TABLE IF NOT EXISTS memberships(workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, PRIMARY KEY(workspace_id,account_id));
    CREATE TABLE IF NOT EXISTS google_challenges(nonce_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY, workspace_id TEXT, actor_id TEXT, action TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  const app = express(),
    google = new OAuth2Client(googleClientId);
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
      credentials: true,
      allowedHeaders: ["Content-Type", "X-Finora-Client", "Authorization"],
    }),
  );
  app.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    const origin = req.get("Origin");
    if (origin && !origins.includes(origin))
      return res.status(403).json({ error: "Origin is not allowed." });
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      (!["web", "native"].includes(req.get("X-Finora-Client") || "") ||
        !req.is("application/json"))
    )
      return res
        .status(403)
        .json({ error: "Invalid request origin or content type." });
    next();
  });
  app.use(express.json({ limit: "5mb" }));
  if (!disableLimits)
    app.use(
      "/api",
      rateLimit({
        windowMs: 60_000,
        limit: 180,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many requests. Please wait a minute." },
      }),
    );
  const authLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 25,
    skip: () => disableLimits,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many sign-in attempts. Please try again in 15 minutes.",
    },
  });
  function audit(workspace: string, actor: string, action: string) {
    db.prepare("INSERT INTO audit VALUES (?,?,?,?,?)").run(
      randomUUID(),
      workspace,
      actor,
      action,
      Date.now(),
    );
  }
  function token(req: Request) {
    const bearer = req.get("Authorization");
    if (bearer?.startsWith("Bearer ")) return bearer.slice(7);
    return (
      req.headers.cookie
        ?.split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith("finora_session="))
        ?.slice(15) || ""
    );
  }
  function session(req: Request) {
    const u = db
      .prepare(
        "SELECT a.* FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>?",
      )
      .get(hash(token(req)), Date.now()) as any;
    if (!u) throw new HttpError(401, "Please sign in to continue.");
    return u;
  }
  function issueSession(req: Request, res: Response, u: any) {
    const raw = randomBytes(32).toString("base64url");
    db.prepare("DELETE FROM sessions WHERE expires_at<?").run(Date.now());
    db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
      hash(raw),
      u.id,
      Date.now() + 7 * 86400000,
    );
    res.cookie("finora_session", raw, {
      httpOnly: true,
      secure: production,
      sameSite: "lax",
      maxAge: 7 * 86400000,
      path: "/api",
    });
    res.json({
      user: safeUser(u),
      ...(req.get("X-Finora-Client") === "native" ? { token: raw } : {}),
    });
  }
  function privateWorkspace(u: any) {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO workspaces(id,owner_id,kind,name,data) VALUES (?,?,?,?,?)",
    ).run(
      id,
      u.id,
      "personal",
      "Personal",
      JSON.stringify(emptyState(u.name, u.email)),
    );
    db.prepare("INSERT INTO memberships VALUES (?,?)").run(id, u.id);
  }
  function access(id: string, userId: string) {
    const w = db
      .prepare(
        "SELECT w.* FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE w.id=? AND m.account_id=?",
      )
      .get(id, userId) as any;
    if (!w) throw new HttpError(404, "Workspace not found or access removed.");
    return w;
  }
  function meta(w: any, userId: string) {
    return {
      id: w.id,
      kind: w.kind,
      name: w.name,
      ownerId: w.owner_id,
      isOwner: w.owner_id === userId,
      revision: w.revision,
    };
  }
  function store(w: any, data: State) {
    db.prepare(
      "UPDATE workspaces SET data=?,revision=revision+1 WHERE id=?",
    ).run(JSON.stringify(data), w.id);
  }
  function outstanding(s: State, id: string) {
    return [undefined, ...s.groups.map((g) => g.id)].some(
      (g) =>
        Math.abs(
          balances(
            s.expenses.filter((e) => e.groupId === g),
            s.settlements.filter((p) => p.groupId === g),
          )[id] || 0,
        ) > 0,
    );
  }

  app.get("/api/health", (_req, res) =>
    res.json({ ok: true, database: "connected" }),
  );
  app.get("/api/auth/config", (_req, res) => res.json({ googleClientId }));
  app.get("/api/auth/me", (req, res) =>
    res.json({ user: safeUser(session(req)) }),
  );
  app.post("/api/auth/register", authLimit, async (req, res) => {
    const { name, email, password } = z
      .object({
        name: z.string().trim().min(1).max(100),
        email: emailSchema,
        password: passwordSchema,
      })
      .parse(req.body);
    if (db.prepare("SELECT id FROM accounts WHERE email=?").get(email))
      throw new HttpError(
        409,
        "An account with this email already exists. Sign in instead.",
      );
    const salt = randomBytes(16).toString("hex"),
      passwordHash = ((await scrypt(password, salt, 64)) as Buffer).toString(
        "hex",
      );
    const u = {
      id: randomUUID(),
      email,
      name,
      password_hash: passwordHash,
      salt,
      google_sub: null,
    };
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run(
        u.id,
        email,
        name,
        passwordHash,
        salt,
        null,
        Date.now(),
      );
      privateWorkspace(u);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    issueSession(req, res, u);
  });
  app.post("/api/auth/login", authLimit, async (req, res) => {
    const { email, password } = z
      .object({ email: emailSchema, password: z.string().min(1).max(128) })
      .parse(req.body);
    const u = db
      .prepare("SELECT * FROM accounts WHERE email=?")
      .get(email) as any;
    const candidate = (await scrypt(
      password,
      u?.salt || "finora-missing-account",
      64,
    )) as Buffer;
    if (
      !u?.password_hash ||
      !timingSafeEqual(candidate, Buffer.from(u.password_hash, "hex"))
    )
      throw new HttpError(401, "Email or password is incorrect.");
    issueSession(req, res, u);
  });
  app.post("/api/auth/logout", (req, res) => {
    db.prepare("DELETE FROM sessions WHERE token_hash=?").run(hash(token(req)));
    res.clearCookie("finora_session", {
      path: "/api",
      httpOnly: true,
      secure: production,
      sameSite: "lax",
    });
    res.json({ ok: true });
  });
  app.post("/api/auth/google-challenge", authLimit, (_req, res) => {
    if (!googleClientId)
      throw new HttpError(
        503,
        "Google sign-in is waiting for a Google OAuth client ID.",
      );
    const nonce = randomBytes(32).toString("base64url");
    db.prepare("DELETE FROM google_challenges WHERE expires_at<?").run(
      Date.now(),
    );
    db.prepare("INSERT INTO google_challenges VALUES (?,?)").run(
      hash(nonce),
      Date.now() + 300000,
    );
    res.json({ nonce });
  });
  app.post("/api/auth/google", authLimit, async (req, res) => {
    if (!googleClientId)
      throw new HttpError(503, "Google sign-in is not configured.");
    const { credential } = z
      .object({ credential: z.string().min(50).max(10000) })
      .parse(req.body);
    let p;
    try {
      p = (
        await google.verifyIdToken({
          idToken: credential,
          audience: googleClientId,
        })
      ).getPayload() as any;
    } catch {
      throw new HttpError(
        401,
        "Google could not verify this sign-in. Please try again.",
      );
    }
    if (!p?.sub || !p.email || !p.email_verified || !p.nonce)
      throw new HttpError(401, "A verified Google account is required.");
    const challenge = db
      .prepare(
        "DELETE FROM google_challenges WHERE nonce_hash=? AND expires_at>?",
      )
      .run(hash(p.nonce), Date.now());
    if (!challenge.changes)
      throw new HttpError(401, "This Google sign-in expired. Try again.");
    let u = db
      .prepare("SELECT * FROM accounts WHERE google_sub=?")
      .get(p.sub) as any;
    if (!u) {
      const email = String(p.email).toLowerCase();
      if (db.prepare("SELECT id FROM accounts WHERE email=?").get(email))
        throw new HttpError(
          409,
          "This email has a password account. Sign in with your password.",
        );
      u = {
        id: randomUUID(),
        email,
        name: String(p.name || p.email).slice(0, 100),
        google_sub: p.sub,
      };
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run(
          u.id,
          u.email,
          u.name,
          null,
          null,
          p.sub,
          Date.now(),
        );
        privateWorkspace(u);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
    issueSession(req, res, u);
  });
  app.patch("/api/account", (req, res) => {
    const u = session(req);
    const { name } = z
      .object({ name: z.string().trim().min(1).max(100) })
      .parse(req.body);
    db.prepare("UPDATE accounts SET name=? WHERE id=?").run(name, u.id);
    res.json({ user: safeUser({ ...u, name }) });
  });
  app.post("/api/account/password", authLimit, async (req, res) => {
    const u = session(req);
    const body = z
      .object({
        currentPassword: z.string().max(128),
        newPassword: passwordSchema,
      })
      .parse(req.body);
    if (!u.password_hash)
      throw new HttpError(
        400,
        "Manage this account’s password through Google.",
      );
    const candidate = (await scrypt(
      body.currentPassword,
      u.salt,
      64,
    )) as Buffer;
    if (!timingSafeEqual(candidate, Buffer.from(u.password_hash, "hex")))
      throw new HttpError(403, "Current password is incorrect.");
    const salt = randomBytes(16).toString("hex"),
      newHash = ((await scrypt(body.newPassword, salt, 64)) as Buffer).toString(
        "hex",
      );
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE accounts SET password_hash=?,salt=? WHERE id=?").run(
        newHash,
        salt,
        u.id,
      );
      db.prepare("DELETE FROM sessions WHERE account_id=?").run(u.id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    issueSession(req, res, u);
  });

  app.get("/api/workspaces", (req, res) => {
    const u = session(req);
    const rows = db
      .prepare(
        "SELECT w.* FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE m.account_id=? ORDER BY w.kind,w.name",
      )
      .all(u.id);
    res.json({ workspaces: rows.map((w) => meta(w, u.id)) });
  });
  app.post("/api/workspaces", (req, res) => {
    const u = session(req);
    const { name } = z
      .object({ name: z.string().trim().min(1).max(100) })
      .parse(req.body);
    const id = randomUUID(),
      data = emptyState();
    data.users = [person(u)];
    data.profile = { name: "", email: "" };
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "INSERT INTO workspaces(id,owner_id,kind,name,data) VALUES (?,?,?,?,?)",
      ).run(id, u.id, "social", name, JSON.stringify(data));
      db.prepare("INSERT INTO memberships VALUES (?,?)").run(id, u.id);
      audit(id, u.id, "create-space");
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    res.status(201).json({ workspace: meta(access(id, u.id), u.id) });
  });
  app.get("/api/workspaces/:id", (req, res) => {
    const u = session(req),
      w = access(String(req.params.id), u.id);
    let data: State = JSON.parse(w.data);
    if (w.kind === "personal") {
      const renewed = processRenewals(data);
      if (JSON.stringify(renewed) !== w.data) {
        store(w, renewed);
        w.revision++;
        data = renewed;
      }
    }
    data.profile = { name: u.name, email: u.email };
    res.json({ workspace: meta(w, u.id), state: data });
  });
  app.put("/api/workspaces/:id", (req, res) => {
    const u = session(req),
      w = access(String(req.params.id), u.id);
    const revision = z.number().int().min(0).parse(req.body.revision);
    if (revision !== w.revision)
      throw new HttpError(
        409,
        "Someone updated this workspace. The latest version has been loaded; please try your change again.",
      );
    const data = validateState(req.body.state),
      old = JSON.parse(w.data) as State;
    if (w.kind === "social") {
      if (JSON.stringify(data.users) !== JSON.stringify(old.users))
        throw new HttpError(
          403,
          "Manage social members through invitations and member controls.",
        );
      if (
        data.goals.length ||
        data.subscriptions.length ||
        Object.values(data.budgets).some((n) => n !== 0)
      )
        throw new HttpError(
          400,
          "Savings, budgets, and subscriptions belong in Personal mode.",
        );
      const active = new Set(
        data.users.filter((p) => !p.archived).map((p) => p.id),
      );
      for (const e of data.expenses)
        if (
          !old.expenses.some(
            (prev) => JSON.stringify(prev) === JSON.stringify(e),
          ) &&
          ![e.paidBy, ...e.splits.map((p) => p.userId)].every((id) =>
            active.has(id),
          )
        )
          throw new HttpError(
            400,
            "New expenses may only include active members.",
          );
      data.profile = { name: "", email: "" };
    } else if (!data.users.some((p) => p.id === "me" && !p.archived))
      throw new HttpError(400, "Your personal profile cannot be removed.");
    const result = db
      .prepare(
        "UPDATE workspaces SET data=?,revision=revision+1 WHERE id=? AND revision=?",
      )
      .run(JSON.stringify(data), w.id, revision);
    if (!result.changes)
      throw new HttpError(409, "Workspace changed. Refresh and retry.");
    audit(w.id, u.id, "update-ledger");
    res.json({ revision: revision + 1 });
  });
  app.post("/api/workspaces/:id/invite", (req, res) => {
    const u = session(req),
      w = access(String(req.params.id), u.id);
    if (w.kind !== "social" || w.owner_id !== u.id)
      throw new HttpError(
        403,
        "Only the social space owner can create invitations.",
      );
    const code = randomBytes(18).toString("base64url");
    db.prepare(
      "UPDATE workspaces SET invite_hash=?,invite_expires=? WHERE id=?",
    ).run(hash(code), Date.now() + 7 * 86400000, w.id);
    res.json({ code, expiresAt: Date.now() + 7 * 86400000 });
  });
  app.delete("/api/workspaces/:id/invite", (req, res) => {
    const u = session(req),
      w = access(String(req.params.id), u.id);
    if (w.owner_id !== u.id)
      throw new HttpError(403, "Only the owner can revoke invitations.");
    db.prepare(
      "UPDATE workspaces SET invite_hash=NULL,invite_expires=NULL WHERE id=?",
    ).run(w.id);
    res.json({ ok: true });
  });
  app.post("/api/workspaces/join", authLimit, (req, res) => {
    const u = session(req),
      { code } = z
        .object({ code: z.string().min(15).max(100) })
        .parse(req.body);
    const w = db
      .prepare(
        "SELECT * FROM workspaces WHERE invite_hash=? AND invite_expires>? AND kind='social'",
      )
      .get(hash(code), Date.now()) as any;
    if (!w)
      throw new HttpError(404, "Invitation is invalid, revoked, or expired.");
    if (
      !db
        .prepare(
          "SELECT 1 FROM memberships WHERE workspace_id=? AND account_id=?",
        )
        .get(w.id, u.id)
    ) {
      const data = JSON.parse(w.data) as State;
      data.users = [...data.users.filter((p) => p.id !== u.id), person(u)];
      if (data.users.length > 300)
        throw new HttpError(
          400,
          "This workspace has reached its member limit.",
        );
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("INSERT INTO memberships VALUES (?,?)").run(w.id, u.id);
        store(w, data);
        audit(w.id, u.id, "join-space");
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
    res.json({ workspace: meta(access(w.id, u.id), u.id) });
  });
  app.delete("/api/workspaces/:id/members/:member", (req, res) => {
    const u = session(req),
      w = access(String(req.params.id), u.id),
      member = String(req.params.member);
    if (w.kind !== "social" || (w.owner_id !== u.id && member !== u.id))
      throw new HttpError(403, "Only the owner can remove other members.");
    if (member === w.owner_id)
      throw new HttpError(
        400,
        "The owner cannot leave. Delete the social space instead.",
      );
    const data = JSON.parse(w.data) as State;
    if (outstanding(data, member))
      throw new HttpError(
        409,
        "Settle this person’s balances in every group before removing them.",
      );
    data.users = data.users.map((p) =>
      p.id === member ? { ...p, archived: true } : p,
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "DELETE FROM memberships WHERE workspace_id=? AND account_id=?",
      ).run(w.id, member);
      store(w, data);
      audit(w.id, u.id, "remove-member");
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    res.json({ ok: true });
  });
  app.delete("/api/workspaces/:id", (req, res) => {
    const u = session(req),
      w = access(String(req.params.id), u.id);
    if (w.kind !== "social" || w.owner_id !== u.id)
      throw new HttpError(403, "Only the owner can delete a social space.");
    audit(w.id, u.id, "delete-space");
    db.prepare("DELETE FROM workspaces WHERE id=?").run(w.id);
    res.json({ ok: true });
  });
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError)
      return res
        .status(400)
        .json({ error: err.issues[0]?.message || "Invalid input." });
    if (err instanceof HttpError)
      return res.status(err.status).json({ error: err.message });
    if (err.type === "entity.too.large")
      return res
        .status(413)
        .json({ error: "This workspace is too large to save." });
    if (err instanceof SyntaxError)
      return res.status(400).json({ error: "Invalid JSON." });
    if (
      /shares|group|Duplicate|participants|settlement/i.test(err.message || "")
    )
      return res.status(400).json({ error: err.message });
    console.error("API request failed:", err.message);
    res
      .status(500)
      .json({
        error: "The server could not complete this request. Please retry.",
      });
  });
  return { app, db };
}
