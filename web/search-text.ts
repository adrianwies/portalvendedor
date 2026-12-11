export const normalizeSearch = (value: string) => value.normalize("NFD")
  .replace(/\p{Diacritic}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

export function matchesSearch(query: string, ...fields: string[]) {
  const text = normalizeSearch(fields.join(" "));
  return normalizeSearch(query).split(" ").every(term => text.includes(term));
}
