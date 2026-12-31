export interface TextClause {
  id: string;
  messageId: string;
  text: string;
  charStart: number;
  charEnd: number;
}

/**
 * Splits a message into sentence/clause spans while preserving exact
 * UTF-16 character offsets into the original text.
 */
export function segmentClauses(messageId: string, text: string): TextClause[] {
  const clauses: TextClause[] = [];
  const regex = /[^.!?\n;]+(?:[.!?;]+|$)/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const leadTrim = raw.length - raw.trimStart().length;
    const trailTrim = raw.length - raw.trimEnd().length;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    clauses.push({
      id: `${messageId}-c${idx + 1}`,
      messageId,
      text: trimmed,
      charStart: match.index + leadTrim,
      charEnd: match.index + raw.length - trailTrim,
    });
    idx += 1;
  }

  return clauses;
}

/**
 * Locates a quote inside original text, returning exact character offsets.
 * Falls back to normalized-whitespace matching while mapping back to original indices.
 */
export function findQuoteSpan(
  sourceText: string,
  quote: string,
): { charStart: number; charEnd: number; exact: boolean } | null {
  if (!quote || !quote.trim()) return null;

  const directIndex = sourceText.indexOf(quote);
  if (directIndex !== -1) {
    return {
      charStart: directIndex,
      charEnd: directIndex + quote.length,
      exact: true,
    };
  }

  // Case-insensitive exact match
  const lowerSrc = sourceText.toLowerCase();
  const lowerQuote = quote.toLowerCase();
  const ciIndex = lowerSrc.indexOf(lowerQuote);
  if (ciIndex !== -1) {
    return {
      charStart: ciIndex,
      charEnd: ciIndex + quote.length,
      exact: false,
    };
  }

  // Whitespace-collapsed match with index mapping back to sourceText
  const escaped = quote
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  const flexRegex = new RegExp(escaped, "i");
  const match = flexRegex.exec(sourceText);
  if (match) {
    return {
      charStart: match.index,
      charEnd: match.index + match[0].length,
      exact: false,
    };
  }

  return null;
}

/**
 * Returns the full enclosing sentence around a character span so negation
 * and qualifiers ("No payments.", "Only coordinators may view...") are never stripped.
 */
export function getEnclosingSentence(
  sourceText: string,
  charStart: number,
  charEnd: number,
): { sentence: string; start: number; end: number } {
  const boundaryRe = /[.!?\n]/;
  let start = charStart;
  while (start > 0 && !boundaryRe.test(sourceText[start - 1])) {
    start -= 1;
  }
  while (start < charStart && /\s/.test(sourceText[start])) {
    start += 1;
  }

  let end = charEnd;
  while (end < sourceText.length && !boundaryRe.test(sourceText[end])) {
    end += 1;
  }
  if (end < sourceText.length && /[.!?]/.test(sourceText[end])) {
    end += 1;
  }
  return {
    sentence: sourceText.slice(start, end).trim(),
    start,
    end,
  };
}
