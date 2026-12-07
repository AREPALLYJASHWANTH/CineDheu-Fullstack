export interface RecommendationFeedbackState {
  hiddenRecommendationLinks?: string[];
  likedRecommendationLinks?: string[];
}

export type RecommendationFeedbackAction = "more_like_this" | "not_interested";

export interface NormalizedRecommendationFeedbackState {
  hiddenRecommendationLinks: string[];
  likedRecommendationLinks: string[];
}

function cleanLink(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function uniqueLinks(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(new Set(values.map(cleanLink).filter(Boolean)));
}

export function normalizeRecommendationFeedback(state: RecommendationFeedbackState = {}): NormalizedRecommendationFeedbackState {
  return {
    hiddenRecommendationLinks: uniqueLinks(state.hiddenRecommendationLinks),
    likedRecommendationLinks: uniqueLinks(state.likedRecommendationLinks)
  };
}

export function applyRecommendationFeedback(
  state: RecommendationFeedbackState,
  link: string,
  action: RecommendationFeedbackAction,
  maxLinks = 500
): NormalizedRecommendationFeedbackState {
  const current = normalizeRecommendationFeedback(state);
  const clean = cleanLink(link);
  if (!clean) return current;

  const hidden = current.hiddenRecommendationLinks.filter((value) => value !== clean);
  const liked = current.likedRecommendationLinks.filter((value) => value !== clean);

  if (action === "more_like_this") liked.push(clean);
  else hidden.push(clean);

  return {
    hiddenRecommendationLinks: hidden.slice(-Math.max(1, maxLinks)),
    likedRecommendationLinks: liked.slice(-Math.max(1, maxLinks))
  };
}

export function restoreHiddenRecommendations(state: RecommendationFeedbackState): NormalizedRecommendationFeedbackState {
  return { ...normalizeRecommendationFeedback(state), hiddenRecommendationLinks: [] };
}

export function scoreRecommendation(
  item: { type?: string; language?: string },
  historyTokens: Iterable<string>,
  likedTokens: Iterable<string>
): number {
  const history = new Set(Array.from(historyTokens, (token) => token.trim().toLowerCase()).filter(Boolean));
  const liked = new Set(Array.from(likedTokens, (token) => token.trim().toLowerCase()).filter(Boolean));
  const type = item.type?.trim().toLowerCase() || "";
  const language = item.language?.trim().toLowerCase() || "";
  let score = 0;

  if (type && history.has(type)) score += 2;
  if (type && liked.has(type)) score += 4;
  if (language) {
    for (const token of history) if (language.includes(token)) score += 2;
    for (const token of liked) if (language.includes(token)) score += 4;
  }
  return score;
}
