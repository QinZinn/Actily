import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { seedStarterUnits } from "@/server/db/seed";
import {
  collections,
  flashcards,
  objectiveEvidence,
  studySessions,
  users,
} from "@/server/db/schema";
import { hashPassword, verifyPassword } from "@/server/auth/crypto";
import { createSessionToken, verifySessionToken } from "@/server/auth/session";
import {
  createGuestUser,
  deleteUserAccount,
  exportUserData,
  loginUser,
  registerUser,
  syncGuestToUser,
  updateUserPreferences,
} from "@/server/auth/service";
import { assertResourceOwner, ForbiddenError } from "@/server/auth/guards";

describe("Task 2: Auth, guest sessions, consent-based sync, ownership, export & deletion", () => {
  it("creates a guest user without grade/country and hashes/verifies passwords + JWT tokens", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      const guest = await createGuestUser(db);

      expect(guest.isGuest).toBe(true);
      expect(guest.interfaceLanguage).toBe("en");
      expect(guest.studyLanguage).toBe("en");
      expect(guest.grade).toBeNull();
      expect(guest.country).toBeNull();

      const hashed = await hashPassword("Sup3rS3cret!");
      expect(hashed).not.toContain("Sup3rS3cret!");
      expect(await verifyPassword("Sup3rS3cret!", hashed)).toBe(true);
      expect(await verifyPassword("wrong-pass", hashed)).toBe(false);

      const token = await createSessionToken({ userId: guest.id, isGuest: true });
      const payload = await verifySessionToken(token);
      expect(payload?.userId).toBe(guest.id);
      expect(payload?.isGuest).toBe(true);
    } finally {
      await close();
    }
  });

  it("registers, logs in, and syncs guest progress only with explicit consent (idempotently)", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      const { objectiveIds } = await seedStarterUnits(db);
      const guest = await createGuestUser(db);

      await db.insert(studySessions).values({
        userId: guest.id,
        objectiveId: objectiveIds[0],
        activeMode: "teach",
        status: "active",
      });
      await db.insert(objectiveEvidence).values({
        userId: guest.id,
        objectiveId: objectiveIds[0],
        explanationState: "independent",
      });
      await db.insert(flashcards).values({
        userId: guest.id,
        objectiveId: objectiveIds[0],
        front: "Why is 2/5 > 2/7?",
        back: "Same numerator, smaller denominator means larger pieces.",
      });

      const registered = await registerUser(db, {
        email: "learner@example.com",
        password: "Password123!",
        displayName: "Alex",
      });
      expect(registered.isGuest).toBe(false);
      expect(registered.email).toBe("learner@example.com");

      const loggedIn = await loginUser(db, {
        email: "learner@example.com",
        password: "Password123!",
      });
      expect(loggedIn.id).toBe(registered.id);

      await expect(
        syncGuestToUser(db, {
          guestUserId: guest.id,
          targetUserId: registered.id,
          consentGranted: false,
        }),
      ).rejects.toThrow(/consent/i);

      const firstSync = await syncGuestToUser(db, {
        guestUserId: guest.id,
        targetUserId: registered.id,
        consentGranted: true,
      });
      expect(firstSync.syncedSessions).toBe(1);
      expect(firstSync.syncedEvidence).toBe(1);
      expect(firstSync.syncedFlashcards).toBe(1);

      const secondSync = await syncGuestToUser(db, {
        guestUserId: guest.id,
        targetUserId: registered.id,
        consentGranted: true,
      });
      expect(secondSync.syncedSessions).toBe(0);

      const userSessions = await db
        .select()
        .from(studySessions)
        .where(eq(studySessions.userId, registered.id));
      expect(userSessions).toHaveLength(1);
    } finally {
      await close();
    }
  });

  it("enforces ownership, supports separate interface/study languages, exports JSON, and deletes account data", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      const userA = await registerUser(db, {
        email: "a@example.com",
        password: "Password123!",
      });
      const userB = await registerUser(db, {
        email: "b@example.com",
        password: "Password123!",
      });

      expect(() => assertResourceOwner(userA.id, userA.id)).not.toThrow();
      expect(() => assertResourceOwner(userB.id, userA.id)).toThrow(ForbiddenError);
      expect(() => assertResourceOwner(userB.id, null, true)).not.toThrow();
      expect(() => assertResourceOwner(userB.id, null, false)).toThrow(ForbiddenError);

      const updated = await updateUserPreferences(db, userA.id, {
        interfaceLanguage: "en",
        studyLanguage: "es",
        grade: "University",
        country: "US",
        reminderOptIn: false,
      });
      expect(updated.interfaceLanguage).toBe("en");
      expect(updated.studyLanguage).toBe("es");
      expect(updated.reminderOptIn).toBe(false);

      await db.insert(collections).values({
        ownerId: userA.id,
        title: "Private Notes",
        description: "My own material",
        isStarter: false,
      });

      const exported = await exportUserData(db, userA.id);
      expect(exported.user.email).toBe("a@example.com");
      expect(exported.collections).toHaveLength(1);
      expect(exported.collections[0].title).toBe("Private Notes");

      await deleteUserAccount(db, userA.id);
      const remainingUsers = await db.select().from(users).where(eq(users.id, userA.id));
      expect(remainingUsers).toHaveLength(0);
      const remainingCollections = await db
        .select()
        .from(collections)
        .where(eq(collections.ownerId, userA.id));
      expect(remainingCollections).toHaveLength(0);
    } finally {
      await close();
    }
  });
});
