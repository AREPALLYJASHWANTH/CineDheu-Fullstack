import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import { HomeHeroSlider } from "@/components/user/hero-slider";

vi.mock("next/link", async () => {
  const ReactModule = await import("react");
  return {
    default: ({
      href,
      children,
      ...props
    }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: React.ReactNode }) =>
      ReactModule.createElement("a", { href, ...props }, children)
  };
});

function makeItem(index: number): CatalogueItem {
  return {
    id: `item-${index}`,
    title: `Film ${index}`,
    link: `https://example.com/film-${index}`,
    image: `https://example.com/film-${index}.jpg`,
    backdrop: `https://example.com/film-${index}-backdrop.jpg`,
    type: "movie",
    quality: "1080p",
    language: "English",
    views: "0",
    uploadTime: "",
    isPinned: true,
    seasonTag: "",
    episodeTag: "",
    rating: "8.0",
    source: "test"
  };
}

const items = [makeItem(1), makeItem(2), makeItem(3)];

describe("HomeHeroSlider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("advances automatically and gives a manual slide change a full interval", () => {
    render(<HomeHeroSlider items={items} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 1");

    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 2");

    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 3");

    act(() => vi.advanceTimersByTime(6900));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 3");

    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 1");
  });

  it("pauses rotation on hover and while the pause control is active", () => {
    render(<HomeHeroSlider items={items} />);
    const carousel = screen.getByRole("region", { name: "Featured titles" });

    fireEvent.mouseEnter(carousel);
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 1");

    fireEvent.mouseLeave(carousel);
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 2");

    fireEvent.click(screen.getByRole("button", { name: "Pause featured rotation" }));
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 2");

    fireEvent.click(screen.getByRole("button", { name: "Resume featured rotation" }));
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 3");
  });

  it("does not auto-rotate when reduced motion is requested", () => {
    render(<HomeHeroSlider items={items} reduceMotion />);
    act(() => vi.advanceTimersByTime(30000));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Film 1");
    expect(screen.queryByRole("button", { name: /pause featured rotation/i })).toBeNull();
  });
});
