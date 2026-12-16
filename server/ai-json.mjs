export function parseAiJson(content) {
  if (typeof content !== 'string' || !content.trim()) return
  try {
    return JSON.parse(content)
  } catch {
    // Some providers send raw TeX backslashes inside an otherwise valid JSON string.
    const repaired = content.replace(/\\(?:["\\/bfnrt]|u[\da-fA-F]{4}|[A-Za-z()[\]])/g, (escape) =>
      /^\\(?:["\\/bfnrt]|u[\da-fA-F]{4})$/.test(escape) ? escape : '\\' + escape)
    if (repaired === content) return
    try { return JSON.parse(repaired) } catch { return undefined }
  }
}
