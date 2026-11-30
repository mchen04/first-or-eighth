export function planChunks(total, headSize, chunkSize) {
  const head = Math.min(total, headSize);
  const chunks = [];
  for (let start = head; start < total; start += chunkSize) {
    chunks.push([start, Math.min(total, start + chunkSize)]);
  }
  return { head, chunks };
}
