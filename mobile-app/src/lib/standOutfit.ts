import type { Outfit } from "@/lib/mobileApi";

export type ListedOutfit = Outfit & { thumbnail: string };
export type Look = "everyday" | "stage";
export const LOOKS: readonly Look[] = ["everyday", "stage"];

export type OutfitCard = {
  id: string;
  name: string;
  type: string;
  everyday: ListedOutfit | null;
  stage: ListedOutfit | null;
};

export function readOutfitList(list: unknown, listUrl: string): OutfitCard[] {
  const cards = isRecord(list) && Array.isArray(list.cards) ? list.cards : [];
  const read: OutfitCard[] = [];
  for (const card of cards) {
    if (!isRecord(card) || !isString(card.id) || !isString(card.name) || !isString(card.type)) continue;
    const everyday = readOutfit(card.everyday, listUrl);
    const stage = readOutfit(card.stage, listUrl);
    if (everyday || stage) read.push({ id: card.id, name: card.name, type: card.type, everyday, stage });
  }
  return read;
}

function readOutfit(outfit: unknown, listUrl: string): ListedOutfit | null {
  if (!isRecord(outfit) || !isString(outfit.id) || !isString(outfit.url) || !isString(outfit.thumbnail)) return null;
  try {
    return {
      id: outfit.id,
      url: new URL(outfit.url, listUrl).href,
      thumbnail: new URL(outfit.thumbnail, listUrl).href,
    };
  } catch {
    return null;
  }
}

const STORAGE_KEY = "eidolon.mobile.standOutfits";

export function loadOutfitChoice(characterId: string): string | null {
  const choice = loadChoices()[characterId];
  return isString(choice) ? choice : null;
}

export function saveOutfitChoice(characterId: string, outfitId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadChoices(), [characterId]: outfitId }));
  } catch {
    // Ignore storage quota errors
  }
}

function loadChoices(): Record<string, unknown> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return isRecord(stored) ? stored : {};
  } catch {
    return {};
  }
}

export function findOutfit(
  cards: readonly OutfitCard[],
  outfitId: string,
): { card: OutfitCard; look: Look; outfit: ListedOutfit } | null {
  for (const card of cards) {
    for (const look of LOOKS) {
      const outfit = card[look];
      if (outfit?.id === outfitId) return { card, look, outfit };
    }
  }
  return null;
}

const OUTFIT_ID = /^stand(_costume)?\/\d+$/;

export function wornOutfit(
  choice: string | null,
  cards: readonly OutfitCard[] | null,
  fallback: Outfit,
  listUrl: string,
): Outfit {
  if (choice === null) return fallback;
  if (cards) {
    const found = findOutfit(cards, choice);
    return found ? { id: found.outfit.id, url: found.outfit.url } : fallback;
  }
  if (!OUTFIT_ID.test(choice)) return fallback;
  return { id: choice, url: new URL(`../spine/idols/${choice}/`, listUrl).href };
}

export function outfitsToTry(worn: Outfit, fallback: Outfit): Outfit[] {
  return worn.url === fallback.url ? [fallback] : [worn, fallback];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}
