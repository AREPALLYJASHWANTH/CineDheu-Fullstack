import { describe, expect, it } from "vitest";
import {
  normalizeFeedbackStatus,
  serializeUserStreamReport,
  serializeUserTitleRequest,
  sortFeedbackNewest
} from "@/lib/user-feedback";

describe("user feedback serialization", () => {
  it("normalizes status values and defaults unknown statuses to pending", () => {
    expect(normalizeFeedbackStatus("pending")).toBe("pending");
    expect(normalizeFeedbackStatus("in_progress")).toBe("in_progress");
    expect(normalizeFeedbackStatus("resolved")).toBe("resolved");
    expect(normalizeFeedbackStatus("rejected")).toBe("rejected");
    expect(normalizeFeedbackStatus("REJECTED")).toBe("pending");
    expect(normalizeFeedbackStatus(null)).toBe("pending");
    expect(normalizeFeedbackStatus(3)).toBe("pending");
  });

  it("serializes a title request without leaking internal submitter fields", () => {
    const summary = serializeUserTitleRequest("req_1", {
      id: "req_1",
      title: "<b>Dune</b> Part Two",
      mediaType: "movie",
      language: "English",
      notes: "Please add the 4K version.",
      status: "in_progress",
      adminNote: "Licensing in progress.",
      uid: "u_secret",
      email: "secret@example.com",
      streamUrl: "https://secret.example/stream",
      createdAt: { toDate: () => new Date("2026-12-03T12:00:00.000Z") },
      updatedAt: { toDate: () => new Date("2026-12-04T12:00:00.000Z") }
    });

    expect(summary).toEqual({
      id: "req_1",
      title: "Dune Part Two",
      mediaType: "movie",
      language: "English",
      notes: "Please add the 4K version.",
      status: "in_progress",
      adminNote: "Licensing in progress.",
      createdAt: "2026-12-03T12:00:00.000Z"
    });
    expect(Object.keys(summary).sort()).not.toContain("uid");
    expect(Object.keys(summary).sort()).not.toContain("email");
    expect(Object.keys(summary).sort()).not.toContain("streamUrl");
  });

  it("serializes a stream report with safe defaults", () => {
    expect(serializeUserStreamReport("rep_1", {})).toEqual({
      id: "rep_1",
      title: "",
      contentUrl: "",
      episodeId: "",
      server: "",
      reason: "",
      status: "pending",
      adminNote: "",
      createdAt: null
    });

    expect(
      serializeUserStreamReport("rep_2", {
        title: "Night Show",
        contentUrl: "https://example.test/show",
        episodeId: "4",
        server: "Server 2",
        reason: "Stream buffers forever.",
        status: "resolved",
        adminNote: "Switched the mirror.",
        uid: "u_secret",
        createdAt: "2026-12-06T09:00:00.000Z"
      })
    ).toEqual({
      id: "rep_2",
      title: "Night Show",
      contentUrl: "https://example.test/show",
      episodeId: "4",
      server: "Server 2",
      reason: "Stream buffers forever.",
      status: "resolved",
      adminNote: "Switched the mirror.",
      createdAt: "2026-12-06T09:00:00.000Z"
    });
  });

  it("sorts newest first without mutating the input", () => {
    const input = [
      { id: "old", createdAt: "2026-11-01T00:00:00.000Z" },
      { id: "unknown", createdAt: null },
      { id: "new", createdAt: "2026-12-01T00:00:00.000Z" },
      { id: "invalid", createdAt: "not-a-date" }
    ];

    expect(sortFeedbackNewest(input).map((item) => item.id)).toEqual(["new", "old", "unknown", "invalid"]);
    expect(input.map((item) => item.id)).toEqual(["old", "unknown", "new", "invalid"]);
  });
});
