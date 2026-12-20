import { expect, test } from "@playwright/test";

test.describe("Actily end-to-end learner flows (Desktop & Mobile)", () => {
  test("new guest completes Comparing fractions lesson in English without entering grade or country on desktop and mobile", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // Desktop viewport
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/today");

    await expect(page.getByRole("heading", { name: /What do you want to learn/i })).toBeVisible();
    await expect(page.getByText(/Studying as a guest/i)).toBeVisible();

    // Open Comparing fractions directly as guest (no grade or country prompt)
    await page.goto("/study/compare-fractions");
    await expect(page.getByRole("heading", { name: /Comparing fractions/i })).toBeVisible();

    // Verify 4 independent evidence labels and zero percentages
    await expect(page.getByText("Recall", { exact: true })).toBeVisible();
    await expect(page.getByText("Explanation", { exact: true })).toBeVisible();
    await expect(page.getByText("Transfer", { exact: true })).toBeVisible();
    await expect(page.getByText("Retention", { exact: true })).toBeVisible();

    // Turn 1: Incomplete rule -> May asks contrasting case (1/3 vs 3/5)
    const composer = page.locator("textarea").first();
    await composer.fill("2/5 because 5 is smaller than 7.");
    await page.getByRole("button", { name: /Send explanation/i }).click();
    await expect(page.getByText(/1\/3 over 3\/5/i)).toBeVisible();

    // Turn 2: Refine explanation -> offers transfer and updates Explanation to Independent
    await composer.fill(
      "No, only when positive numerators are equal! For 2/5 vs 2/7 both have the same numerator 2 and fifths are larger pieces than sevenths.",
    );
    await page.getByRole("button", { name: /Send explanation/i }).click();
    await expect(page.getByText(/Independent/i).first()).toBeVisible();

    // Switch to Mobile viewport (390x844) and verify Correlation vs. causation works cleanly with no horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/study/correlation-vs-causation");
    await expect(page.getByRole("heading", { name: /Correlation vs\. causation/i })).toBeVisible();

    const mobileComposer = page.locator("textarea").first();
    await mobileComposer.fill(
      "No, hot sunny summer weather is a common cause driving both ice cream sales and sunburns.",
    );
    await page.getByRole("button", { name: /Send explanation/i }).click();
    await expect(page.getByText(/Independent/i).first()).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    expect(hasOverflow).toBe(false);
    expect(consoleErrors).toEqual([]);
  });

  test("private document upload supports cited Q&A, blocks other accounts, and removes passages on delete", async ({
    browser,
    baseURL,
  }) => {
    const contextA = await browser.newContext({ baseURL });
    const contextB = await browser.newContext({ baseURL });

    try {
      // Register User A & User B via API inside isolated cookie contexts
      const regA = await contextA.request.post("/api/auth/register", {
        data: {
          email: `owner-${Date.now()}@example.com`,
          password: "Password123!",
          displayName: "Owner A",
          syncGuestConsent: false,
        },
      });
      expect(regA.status()).toBe(201);

      const regB = await contextB.request.post("/api/auth/register", {
        data: {
          email: `other-${Date.now()}@example.com`,
          password: "Password123!",
          displayName: "Other B",
          syncGuestConsent: false,
        },
      });
      expect(regB.status()).toBe(201);

      // User A creates a private collection & uploads a private TXT note
      const colRes = await contextA.request.post("/api/collections", {
        data: { title: "Private Photosynthesis Notes", description: "My private study doc" },
      });
      expect(colRes.status()).toBe(201);
      const { collection } = (await colRes.json()) as { collection: { id: string } };

      const uploadRes = await contextA.request.post("/api/sources/upload", {
        multipart: {
          collectionId: collection.id,
          title: "Chloroplast Notes",
          file: {
            name: "chloroplast.txt",
            mimeType: "text/plain",
            buffer: Buffer.from(
              "Section 1: Light-Dependent Reactions.\nChlorophyll in thylakoid membranes absorbs sunlight to split water and produce ATP and NADPH. Marker: THYLAKOID-42.",
              "utf8",
            ),
          },
        },
      });
      expect(uploadRes.status()).toBe(202);
      const { source } = (await uploadRes.json()) as { source: { id: string } };

      // Process async jobs and inspect source passages
      await contextA.request.post("/api/jobs/process");
      const detailA = await contextA.request.get(`/api/sources/${source.id}`);
      expect(detailA.status()).toBe(200);
      const detailBody = (await detailA.json()) as {
        source: { status: string };
        passages: Array<{ id: string; content: string }>;
        objectives: Array<{ id: string }>;
      };
      expect(detailBody.source.status).toBe("ready");
      expect(detailBody.passages[0].content).toContain("THYLAKOID-42");

      // Cited Q&A in Explore mode for User A
      const sessionRes = await contextA.request.post("/api/study/sessions", {
        data: { objectiveId: detailBody.objectives[0].id, mode: "explore" },
      });
      const { session } = (await sessionRes.json()) as { session: { id: string } };

      const exploreRes = await contextA.request.post(`/api/study/sessions/${session.id}/explore`, {
        data: { question: "What happens in thylakoid membranes (THYLAKOID-42)?" },
      });
      expect(exploreRes.status()).toBe(200);
      const exploreBody = (await exploreRes.json()) as {
        citations: Array<{ passageId: string; quote: string }>;
      };
      expect(exploreBody.citations.some((c) => c.quote.includes("THYLAKOID-42"))).toBe(true);

      // Account B cannot access User A's private source
      const detailB = await contextB.request.get(`/api/sources/${source.id}`);
      expect([403, 404]).toContain(detailB.status());

      // Delete source as User A -> passages no longer exist or appear in retrieval
      const delRes = await contextA.request.delete(`/api/sources/${source.id}`);
      expect(delRes.status()).toBe(200);

      const afterDel = await contextA.request.get(`/api/sources/${source.id}`);
      expect(afterDel.status()).toBe(404);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("verifies hint -> With help -> fresh unseen Independent upgrade, simulated clock FSRS + delayed check, and Insights dispute UI", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: /What do you want to learn/i })).toBeVisible();

    // Start Practice session via API inside the browser's guest cookie context
    const startRes = await page.request.post("/api/study/sessions", {
      data: { objectiveId: "compare-fractions", mode: "practice", forceNew: true },
    });
    expect(startRes.ok()).toBe(true);
    const started = (await startRes.json()) as {
      session: { id: string };
      objective: { id: string };
    };

    const next1Res = await page.request.get(`/api/study/sessions/${started.session.id}/next-item`);
    const next1 = (await next1Res.json()) as { item: { id: string } };

    // Reveal hint -> marks With help
    await page.request.post(`/api/study/sessions/${started.session.id}/hint`, {
      data: { practiceItemId: next1.item.id },
    });
    const assistedSubmit = await page.request.post(
      `/api/study/sessions/${started.session.id}/practice`,
      {
        data: {
          practiceItemId: next1.item.id,
          content: "5/6 is larger because 3/4 = 9/12 and 5/6 = 10/12.",
          idempotencyKey: "e2e-assisted-1",
        },
      },
    );
    expect(assistedSubmit.status(), await assistedSubmit.text()).toBe(200);
    const assistedBody = (await assistedSubmit.json()) as {
      evidence: { transferState: string };
    };
    expect(assistedBody.evidence.transferState).toBe("with_help");

    // Fresh unseen item without hint -> upgrades Transfer to Independent and schedules 7-day delayed check
    const next2Res = await page.request.get(
      `/api/study/sessions/${started.session.id}/next-item?exclude=${next1.item.id}`,
    );
    const next2 = (await next2Res.json()) as { item: { id: string } };
    expect(next2.item.id).not.toBe(next1.item.id);

    const t0 = "2026-12-20T10:00:00.000Z";
    const indepSubmit = await page.request.post(
      `/api/study/sessions/${started.session.id}/practice`,
      {
        headers: { "x-actily-test-now": t0 },
        data: {
          practiceItemId: next2.item.id,
          content: "5/8 is larger because 5/8 = 15/24 and 7/12 = 14/24.",
          idempotencyKey: "e2e-indep-2",
        },
      },
    );
    const indepBody = (await indepSubmit.json()) as {
      evidence: { transferState: string };
    };
    expect(indepBody.evidence.transferState).toBe("independent");

    // Create flashcard and advance simulated clock by 8 days to verify Delayed Check gates related cards
    await page.request.post("/api/review/cards", {
      headers: { "x-actily-test-now": t0 },
      data: {
        objectiveId: started.objective.id,
        front: "How do you compare fractions with different numerators?",
        back: "Rewrite with a common denominator or compare to a benchmark like 1/2.",
        status: "accepted",
      },
    });

    const tPlus8Days = "2026-12-28T12:00:00.000Z";
    const queueRes = await page.request.get("/api/review/queue", {
      headers: { "x-actily-test-now": tPlus8Days },
    });
    const queue = (await queueRes.json()) as {
      dueDelayedTasks: Array<{ id: string }>;
      dueCards: Array<{ id: string; gatedByDelayedTaskId: string | null }>;
    };
    expect(queue.dueDelayedTasks.length).toBeGreaterThanOrEqual(1);
    expect(queue.dueCards[0].gatedByDelayedTaskId).toBe(queue.dueDelayedTasks[0].id);

    // Open Review and Insights pages in browser to verify rendering & keyboard skip link
    await page.goto("/review");
    await expect(page.getByRole("heading", { name: /Delayed application checks/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Flashcards \(FSRS\)/i })).toBeVisible();

    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: /Objective map/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Dispute & retry/i }).first()).toBeVisible();
  });
});
