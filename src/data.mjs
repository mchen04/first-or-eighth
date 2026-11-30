export async function loadData() {
  const data = window.__data;
  if (!data) throw new Error("Game data is missing from the document; run npm run build.");
  return data;
}
