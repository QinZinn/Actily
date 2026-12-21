import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { createGuestUser, type PublicUser, toPublicUser } from "./service";
import { ServerConfigError, UnauthorizedError } from "./guards";

export const SESSION_COOKIE_NAME = "actily_session";
export const GUEST_BACKUP_COOKIE_NAME = "actily_guest_id";

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

let ephemeralDevSecret: Uint8Array | null = null;

function getSecretKey(): Uint8Array {
  const configured =
    process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return new TextEncoder().encode(configured);
  }
  if (process.env.NODE_ENV === "production") {
    throw new ServerConfigError(
      "Server auth secret is not configured. Set AUTH_SECRET (at least 16 characters) in your Vercel Environment Variables.",
      "MISSING_AUTH_SECRET",
    );
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = new TextEncoder().encode(
      process.env.ACTILY_DEV_AUTH_SECRET ||
        `actily-local-dev-secret-${crypto.createHash("sha256").update(process.cwd()).digest("hex")}`,
    );
  }
  return ephemeralDevSecret;
}

export interface SessionTokenPayload {
  userId: string;
  isGuest: boolean;
}

export async function createSessionToken(payload: SessionTokenPayload): Promise<string> {
  return new SignJWT({ isGuest: payload.isGuest })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.sub) return null;
    return {
      userId: payload.sub,
      isGuest: Boolean(payload.isGuest),
    };
  } catch {
    return null;
  }
}

export function buildSessionCookieHeader(token: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
}

export function buildClearSessionCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

export async function readSessionTokenFromRequest(req?: Request): Promise<string | null> {
  if (req) {
    const parsed = parseCookieHeader(req.headers.get("cookie"));
    if (parsed[SESSION_COOKIE_NAME]) return parsed[SESSION_COOKIE_NAME];
  }
  try {
    const store = await cookies();
    return store.get(SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export async function getOrCreateSessionUser(
  db: ActilyDb,
  req?: Request,
): Promise<{ user: PublicUser; token: string; createdNewGuest: boolean }> {
  const rawToken = await readSessionTokenFromRequest(req);
  if (rawToken) {
    const verified = await verifySessionToken(rawToken);
    if (verified) {
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.id, verified.userId))
        .limit(1);
      if (rows[0]) {
        return {
          user: toPublicUser(rows[0]),
          token: rawToken,
          createdNewGuest: false,
        };
      }
    }
  }

  const guest = await createGuestUser(db);
  const token = await createSessionToken({ userId: guest.id, isGuest: true });
  return { user: guest, token, createdNewGuest: true };
}

export async function requireSessionUser(
  db: ActilyDb,
  req?: Request,
): Promise<PublicUser> {
  const rawToken = await readSessionTokenFromRequest(req);
  if (!rawToken) throw new UnauthorizedError();
  const verified = await verifySessionToken(rawToken);
  if (!verified) throw new UnauthorizedError();

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, verified.userId))
    .limit(1);
  if (!rows[0]) throw new UnauthorizedError();
  return toPublicUser(rows[0]);
}
