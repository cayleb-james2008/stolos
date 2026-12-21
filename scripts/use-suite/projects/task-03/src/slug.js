export function slugify(text) {
  return text.toLowerCase().trim().replace(/ /g, "-");
}
