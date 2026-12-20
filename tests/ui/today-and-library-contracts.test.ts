import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CollectionMaterials } from "@/components/library/CollectionMaterials";
import { Recommendation } from "@/components/today/TodayView";
import { EvidenceBadges } from "@/components/ui/EvidenceBadges";
import { StarterUnits } from "@/components/ui/StarterUnits";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { ApiClientError } from "@/lib/api-client";
import { t } from "@/lib/i18n";

describe("Today and Library UI contracts", () => {
  // The project preserves JSX for Next. Vitest can compile it using the classic runtime.
  beforeAll(() => { vi.stubGlobal("React", React); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it("exposes both reviewed units as direct study links", () => {
    const html = renderToStaticMarkup(createElement(StarterUnits, {
      objectives: [
        { id: "one", slug: "compare-fractions", title: "Comparing fractions", domain: "math_fractions" },
        { id: "two", slug: "correlation-vs-causation", title: "Correlation vs. causation", domain: "conceptual" },
      ],
    }));
    expect(html).toContain('href="/study/compare-fractions"');
    expect(html).toContain('href="/study/correlation-vs-causation"');
  });

  it("presents one review action without showing the scheduling probability", () => {
    const html = renderToStaticMarkup(createElement(Recommendation, {
      data: {
        lastSession: null,
        starterObjectives: [],
        recommendation: {
          type: "review_cards",
          title: "Review a card",
          href: "/review",
          demonstrated: "You saved a card.",
          uncertain: "Can you recall it?",
          reason: "Raw scheduler threshold",
        },
      },
    }));
    expect(html.match(/href="/g)).toHaveLength(1);
    expect(html).toContain('href="/review"');
    expect(html).toContain("You saved a card.");
    expect(html).toContain("Can you recall it?");
    expect(html).toContain(t("today.reviewReason"));
    expect(html).not.toContain("Raw scheduler threshold");
  });

  it("labels all four evidence dimensions and their independent states", () => {
    const evidence = {
      recall: "with_help",
      explanation: "independent",
      transfer: "needs_recheck",
      retention: "not_attempted",
    } as const;
    const html = renderToStaticMarkup(createElement(EvidenceBadges, { evidence }));
    for (const [dimension, state] of Object.entries(evidence)) {
      expect(html).toContain(t(`evidence.dimensions.${dimension}`));
      expect(html).toContain(t(`evidence.states.${state}`));
    }
    expect(html).not.toContain("progressbar");
  });

  it("discloses all limits before the file picker is usable", () => {
    const html = renderToStaticMarkup(createElement(CollectionMaterials, {
      collection: { id: "collection", sources: [] },
      refresh: async () => {},
    }));
    const notice = html.indexOf(t("library.uploadLimitsNotice"));
    expect(notice).toBeGreaterThan(-1);
    expect(html.indexOf('type="file"')).toBeGreaterThan(notice);
    expect(html).toContain('accept=".pdf,.docx,.txt"');
  });

  it("offers a retry instead of exposing raw provider details on a 503", () => {
    const html = renderToStaticMarkup(createElement(ErrorBanner, {
      error: new ApiClientError(503, "AI_UNAVAILABLE", "Provider details"),
      onRetry: () => {},
    }));
    expect(html).toContain(t("app.aiUnavailableTitle"));
    expect(html).toContain(t("app.retry"));
    expect(html).not.toContain("Provider details");
  });
});
