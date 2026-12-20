import { and, eq } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import {
  backgroundJobs,
  cardReviews,
  collections,
  delayedTasks,
  evidenceEvents,
  flashcards,
  itemExposures,
  objectiveEvidence,
  objectives,
  passages,
  sessionTurns,
  sources,
  studySessions,
  users,
} from "@/server/db/schema";
import { hashPassword, verifyPassword } from "./crypto";
import { BadRequestError, NotFoundError, UnauthorizedError } from "./guards";

export type UserRow = typeof users.$inferSelect;

export interface PublicUser {
  id: string;
  email: string | null;
  isGuest: boolean;
  displayName: string | null;
  interfaceLanguage: string;
  studyLanguage: string;
  grade: string | null;
  country: string | null;
  schoolAffiliation: string | null;
  reminderOptIn: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    isGuest: row.isGuest,
    displayName: row.displayName,
    interfaceLanguage: row.interfaceLanguage,
    studyLanguage: row.studyLanguage,
    grade: row.grade,
    country: row.country,
    schoolAffiliation: row.schoolAffiliation,
    reminderOptIn: row.reminderOptIn,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function createGuestUser(db: ActilyDb): Promise<PublicUser> {
  const [inserted] = await db
    .insert(users)
    .values({
      isGuest: true,
      interfaceLanguage: "en",
      studyLanguage: "en",
      reminderOptIn: true,
    })
    .returning();
  return toPublicUser(inserted);
}

export async function registerUser(
  db: ActilyDb,
  input: { email: string; password: string; displayName?: string | null },
): Promise<PublicUser> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new BadRequestError("Please enter a valid email address.");
  }
  if (input.password.length < 8) {
    throw new BadRequestError("Password must be at least 8 characters long.");
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);
  if (existing[0]) {
    throw new BadRequestError("An account with this email already exists.", "EMAIL_IN_USE");
  }

  const passwordHash = await hashPassword(input.password);
  const [inserted] = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      passwordHash,
      isGuest: false,
      displayName: input.displayName?.trim() || null,
      interfaceLanguage: "en",
      studyLanguage: "en",
      reminderOptIn: true,
    })
    .returning();
  return toPublicUser(inserted);
}

export async function loginUser(
  db: ActilyDb,
  input: { email: string; password: string },
): Promise<PublicUser> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);
  const user = rows[0];
  if (!user || !user.passwordHash) {
    throw new UnauthorizedError("Invalid email or password.");
  }
  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    throw new UnauthorizedError("Invalid email or password.");
  }
  return toPublicUser(user);
}

export async function updateUserPreferences(
  db: ActilyDb,
  userId: string,
  patch: {
    displayName?: string | null;
    interfaceLanguage?: string;
    studyLanguage?: string;
    grade?: string | null;
    country?: string | null;
    schoolAffiliation?: string | null;
    reminderOptIn?: boolean;
  },
): Promise<PublicUser> {
  const [updated] = await db
    .update(users)
    .set({
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.interfaceLanguage !== undefined
        ? { interfaceLanguage: patch.interfaceLanguage }
        : {}),
      ...(patch.studyLanguage !== undefined ? { studyLanguage: patch.studyLanguage } : {}),
      ...(patch.grade !== undefined ? { grade: patch.grade } : {}),
      ...(patch.country !== undefined ? { country: patch.country } : {}),
      ...(patch.schoolAffiliation !== undefined
        ? { schoolAffiliation: patch.schoolAffiliation }
        : {}),
      ...(patch.reminderOptIn !== undefined ? { reminderOptIn: patch.reminderOptIn } : {}),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  if (!updated) throw new NotFoundError("User not found");
  return toPublicUser(updated);
}

export async function syncGuestToUser(
  db: ActilyDb,
  params: { guestUserId: string; targetUserId: string; consentGranted: boolean },
): Promise<{
  syncedCollections: number;
  syncedSessions: number;
  syncedEvidence: number;
  syncedFlashcards: number;
  syncedDelayedTasks: number;
}> {
  if (!params.consentGranted) {
    throw new BadRequestError(
      "Explicit consent is required before syncing guest progress to an account.",
      "CONSENT_REQUIRED",
    );
  }
  if (params.guestUserId === params.targetUserId) {
    return {
      syncedCollections: 0,
      syncedSessions: 0,
      syncedEvidence: 0,
      syncedFlashcards: 0,
      syncedDelayedTasks: 0,
    };
  }

  const [guest] = await db
    .select()
    .from(users)
    .where(eq(users.id, params.guestUserId))
    .limit(1);
  if (!guest || !guest.isGuest) {
    return {
      syncedCollections: 0,
      syncedSessions: 0,
      syncedEvidence: 0,
      syncedFlashcards: 0,
      syncedDelayedTasks: 0,
    };
  }

  const movedCollections = await db
    .update(collections)
    .set({ ownerId: params.targetUserId })
    .where(eq(collections.ownerId, params.guestUserId))
    .returning({ id: collections.id });

  await db
    .update(sources)
    .set({ ownerId: params.targetUserId })
    .where(eq(sources.ownerId, params.guestUserId));

  await db
    .update(passages)
    .set({ ownerId: params.targetUserId })
    .where(eq(passages.ownerId, params.guestUserId));

  await db
    .update(objectives)
    .set({ ownerId: params.targetUserId })
    .where(eq(objectives.ownerId, params.guestUserId));

  const movedSessions = await db
    .update(studySessions)
    .set({ userId: params.targetUserId })
    .where(eq(studySessions.userId, params.guestUserId))
    .returning({ id: studySessions.id });

  await db
    .update(sessionTurns)
    .set({ userId: params.targetUserId })
    .where(eq(sessionTurns.userId, params.guestUserId));

  // Merge objective_evidence without violating unique (userId, objectiveId)
  const guestEvRows = await db
    .select()
    .from(objectiveEvidence)
    .where(eq(objectiveEvidence.userId, params.guestUserId));
  let syncedEvidence = 0;
  for (const ev of guestEvRows) {
    const existingTarget = await db
      .select()
      .from(objectiveEvidence)
      .where(
        and(
          eq(objectiveEvidence.userId, params.targetUserId),
          eq(objectiveEvidence.objectiveId, ev.objectiveId),
        ),
      )
      .limit(1);
    if (!existingTarget[0]) {
      await db
        .update(objectiveEvidence)
        .set({ userId: params.targetUserId })
        .where(eq(objectiveEvidence.id, ev.id));
      syncedEvidence++;
    } else {
      await db.delete(objectiveEvidence).where(eq(objectiveEvidence.id, ev.id));
    }
  }

  await db
    .update(evidenceEvents)
    .set({ userId: params.targetUserId })
    .where(eq(evidenceEvents.userId, params.guestUserId));

  await db
    .update(itemExposures)
    .set({ userId: params.targetUserId })
    .where(eq(itemExposures.userId, params.guestUserId));

  const movedCards = await db
    .update(flashcards)
    .set({ userId: params.targetUserId })
    .where(eq(flashcards.userId, params.guestUserId))
    .returning({ id: flashcards.id });

  await db
    .update(cardReviews)
    .set({ userId: params.targetUserId })
    .where(eq(cardReviews.userId, params.guestUserId));

  const movedDelayed = await db
    .update(delayedTasks)
    .set({ userId: params.targetUserId })
    .where(eq(delayedTasks.userId, params.guestUserId))
    .returning({ id: delayedTasks.id });

  await db
    .update(backgroundJobs)
    .set({ userId: params.targetUserId })
    .where(eq(backgroundJobs.userId, params.guestUserId));

  return {
    syncedCollections: movedCollections.length,
    syncedSessions: movedSessions.length,
    syncedEvidence,
    syncedFlashcards: movedCards.length,
    syncedDelayedTasks: movedDelayed.length,
  };
}

export async function exportUserData(db: ActilyDb, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new NotFoundError("User not found");

  const [
    userCollections,
    userSources,
    userObjectives,
    userSessions,
    userTurns,
    userEvidence,
    userEvents,
    userCards,
    userReviews,
    userDelayed,
  ] = await Promise.all([
    db.select().from(collections).where(eq(collections.ownerId, userId)),
    db.select().from(sources).where(eq(sources.ownerId, userId)),
    db.select().from(objectives).where(eq(objectives.ownerId, userId)),
    db.select().from(studySessions).where(eq(studySessions.userId, userId)),
    db.select().from(sessionTurns).where(eq(sessionTurns.userId, userId)),
    db.select().from(objectiveEvidence).where(eq(objectiveEvidence.userId, userId)),
    db.select().from(evidenceEvents).where(eq(evidenceEvents.userId, userId)),
    db.select().from(flashcards).where(eq(flashcards.userId, userId)),
    db.select().from(cardReviews).where(eq(cardReviews.userId, userId)),
    db.select().from(delayedTasks).where(eq(delayedTasks.userId, userId)),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    user: toPublicUser(user),
    collections: userCollections,
    sources: userSources,
    objectives: userObjectives,
    studySessions: userSessions,
    sessionTurns: userTurns,
    objectiveEvidence: userEvidence,
    evidenceEvents: userEvents,
    flashcards: userCards,
    cardReviews: userReviews,
    delayedTasks: userDelayed,
  };
}

export async function deleteUserAccount(
  db: ActilyDb,
  userId: string,
  deleteStorageObject?: (storageKey: string) => Promise<void>,
): Promise<void> {
  if (deleteStorageObject) {
    const userSources = await db
      .select({ storageKey: sources.storageKey })
      .from(sources)
      .where(eq(sources.ownerId, userId));
    for (const s of userSources) {
      if (s.storageKey) {
        await deleteStorageObject(s.storageKey).catch(() => {});
      }
    }
  }
  await db.delete(users).where(eq(users.id, userId));
}
