import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
  requireSessionUser,
} from "@/server/auth/session";
import { createPrivateCollection, listLibraryForUser } from "@/server/library/service";
import { handleApiError } from "@/server/http/errors";

const CreateCollectionSchema = z.object({
  title: z.string().min(1).max(140),
  description: z.string().max(600).optional(),
});

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const data = await listLibraryForUser(db, user.id);
    const res = NextResponse.json(data);
    if (createdNewGuest) {
      res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const body = CreateCollectionSchema.parse(await req.json());
    const collection = await createPrivateCollection(db, user.id, body);
    return NextResponse.json({ collection }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
