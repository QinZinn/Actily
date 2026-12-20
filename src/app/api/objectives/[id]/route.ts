import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { updateObjectiveMetadata } from "@/server/library/service";
import { handleApiError } from "@/server/http/errors";

const PatchObjectiveSchema = z.object({
  title: z.string().min(2).max(160).optional(),
  description: z.string().min(5).max(1000).optional(),
  keyIdeas: z.array(z.string()).optional(),
  commonErrors: z.array(z.string()).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = PatchObjectiveSchema.parse(await req.json());
    const objective = await updateObjectiveMetadata(db, {
      userId: user.id,
      objectiveId: id,
      ...body,
    });
    return NextResponse.json({ objective });
  } catch (err) {
    return handleApiError(err);
  }
}
