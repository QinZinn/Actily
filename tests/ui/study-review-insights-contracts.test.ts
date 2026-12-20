import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ReviewQueue } from "@/components/review/ReviewView";
import { FractionBarVisual } from "@/components/study/FractionBarVisual";
import type { FlashcardDto, ReviewQueueDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import messages from "@/locales/en.json";

const destinations = ["study", "review", "insights"] as const;
const source = destinations.flatMap((route) => {
  const files = ["app", "components"].flatMap((folder) => {
    const directory = path.join("src", folder, route);
    return readdirSync(directory, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => readFileSync(path.join(directory, file), "utf8"));
  });
  return [...files, JSON.stringify(messages[route])];
}).join("\n");

const card: FlashcardDto = {
  id: "one", objectiveId: "a", front: "Visible question", back: "Unrevealed answer",
  sourcePassageId: null, origin: "passage", status: "accepted", dueAt: "2026-12-20", snoozedUntil: null,
};
const queue: ReviewQueueDto = {
  user: {
    id: "learner", displayName: null, isGuest: true, email: null, grade: null, country: null,
    schoolAffiliation: null, reminderOptIn: false, interfaceLanguage: "en", studyLanguage: "en",
    createdAt: "", updatedAt: "",
  },
  now: "2026-12-20", totalAcceptedCards: 2,
  dueDelayedTasks: [{
    id: "due", objectiveId: "b", objectiveTitle: "Reserved objective", practiceItemId: "reserved",
    scheduledFor: "2026-12-19", status: "due", snoozedUntil: null, outcome: null,
    interveningPracticeCount: 0, actualDelaySeconds: null, promptPreview: "Hidden preview",
  }],
  upcomingDelayedTasks: [],
  dueCards: [card, { ...card, id: "two", objectiveId: "c", gatedByDelayedTaskId: "due", front: "Locked front", back: "Locked answer" }],
  suggestedCards: [{ ...card, id: "three", objectiveId: "b", status: "suggested", front: "Related suggestion", back: "Related answer" }],
};

describe("Study, Review and Insights contracts", () => {
  beforeAll(() => { vi.stubGlobal("React", React); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it("keeps provider model choices and raw HTML out of the UI", () => {
    expect(source).not.toMatch(/\b(?:gpt|claude|gemini|llama|mistral|deepseek|qwen)[-/.:\d]|\b(?:model|modelId)\s*[:=]\s*["']/i);
    expect(source).not.toContain("dangerouslySetInnerHTML");
  });

  it("uses independent evidence instead of percentage or score gauges", () => {
    const content = source.replace(/(?:max-|min-)?w-\[\d+%\]/g, "");
    expect(content.match(/<progress\b|<meter\b|progressbar|aria-valuenow|(?:\d+|})\s*%|\b(?:mastery|understanding)[\s_-]*(?:score|percent|gauge)|style:\s*["']percent/i)).toBeNull();
    expect(source.match(/<EvidenceBadges\b/g)).toHaveLength(2);
  });

  it("places delayed checks before recall and withholds answers and related suggestions", () => {
    const html = renderToStaticMarkup(createElement(ReviewQueue, {
      initial: queue, refreshUser: async () => {}, navigate: () => {},
    }));
    const check = html.indexOf(t("review.startDelayedCta"));
    const cards = html.indexOf(t("review.cardsHeading"));
    expect(check).toBeGreaterThan(-1);
    expect(cards).toBeGreaterThan(check);
    expect(html.indexOf(t("review.suggestionsHeading"))).toBeGreaterThan(cards);
    expect(html).toContain("Visible question");
    expect(html).toContain(t("review.recallPrompt"));
    expect(html.split(t("review.revealAnswer"))).toHaveLength(2);
    expect(html.split(t("review.cardsGatedNotice"))).toHaveLength(3);
    for (const text of ["Hidden preview", "Locked front", "Locked answer", "Related suggestion",
      "Related answer", "Unrevealed answer", ...Object.values(messages.review.ratings)]) {
      expect(html).not.toContain(text);
    }
  });

  it("draws both fractions against equal wholes and names them for screen readers", () => {
    const html = renderToStaticMarkup(createElement(FractionBarVisual, {
      visual: {
        type: "fraction_bars", title: "Compare", caption: "Same whole",
        bars: [{ label: "1/3", numerator: 1, denominator: 3 }, { label: "3/5", numerator: 3, denominator: 5 }],
      },
    }));
    expect(html.match(/role="img"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="1/3');
    expect(html).toContain('aria-label="3/5');
    expect(html).toContain('width="100"');
    expect(html).toContain('width="180"');
  });
});
