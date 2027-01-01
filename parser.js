/**
 * StoryCompass — FanFiction.net Card Parser & Filter Engine
 * Exposed on `window.SC_FFN_PARSER` in browser and `module.exports` in Node for testing.
 */
(function (root) {
  'use strict';

  function parseNumber(raw) {
    if (!raw) return 0;
    const cleaned = String(raw).replace(/,/g, '').trim();
    const num = parseInt(cleaned, 10);
    return Number.isFinite(num) ? num : 0;
  }

  /**
   * Normalize a character or pairing token for forgiving matching:
   * - lowercases
   * - strips trailing initials/punctuation differences cleanly
   */
  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[’'`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Matches a whole keyword or phrase on word boundaries (case-insensitive).
   * Prevents partial substring matches like "king" inside "walking".
   */
  function matchesKeyword(haystack, keyword) {
    const h = normalizeText(haystack);
    const k = normalizeText(keyword);
    if (!h || !k) return false;
    const startBound = /^\w/.test(k) ? '\\b' : '(?:^|[^\\w])';
    const endBound = /\w$/.test(k) ? '\\b' : '(?:$|[^\\w])';
    return new RegExp(`${startBound}${escapeRegex(k)}${endBound}`, 'i').test(h);
  }
  /**
   * Matches a user-typed character token (e.g. "Harry", "Harry P.", "Harry Potter", "Dumbledore")
   * against an FFN card character name (e.g. "Harry P.", "A. Dumbledore").
   */
  function matchesCharacterName(cardName, queryToken) {
    const c = normalizeText(cardName);
    const q = normalizeText(queryToken);
    if (!c || !q) return false;
    if (c === q) return true;

    // Exact substring match for full/partial names (e.g. "dumbledore" in "a. dumbledore")
    if (c.includes(q)) return true;

    // Handle "Harry Potter" matching FFN's abbreviated "Harry P."
    const cParts = c.replace(/\./g, '').split(/\s+/).filter(Boolean);
    const qParts = q.replace(/\./g, '').split(/\s+/).filter(Boolean);
    if (qParts.length >= 2 && cParts.length >= 2) {
      const firstMatch =
        cParts[0] === qParts[0] ||
        (cParts[0].length === 1 && qParts[0].startsWith(cParts[0])) ||
        (qParts[0].length === 1 && cParts[0].startsWith(qParts[0]));
      const lastC = cParts[cParts.length - 1];
      const lastQ = qParts[qParts.length - 1];
      const lastMatch =
        lastC === lastQ ||
        (lastC.length === 1 && lastQ.startsWith(lastC)) ||
        (lastQ.length === 1 && lastC.startsWith(lastQ));
      if (firstMatch && lastMatch) return true;
    }

    // Handle single token matching first or last name (word boundary)
    if (qParts.length === 1) {
      return cParts.some((part) => part === qParts[0]);
    }

    return false;
  }

  /**
   * Checks if a pairing query (e.g. "Harry/Daphne" or "Jon Snow/Daenerys")
   * matches any bracketed pairing group on the story card (in either order: A/B or B/A).
   */
  function matchesAnyPairing(cardPairings, pairingQuery) {
    const raw = normalizeText(pairingQuery);
    if (!raw) return false;
    const sep = raw.includes('/') ? '/' : raw.includes('&') ? '&' : raw.includes('x') ? 'x' : null;
    if (!sep) {
      // Fallback: match against flattened pairing text
      return cardPairings.some((group) =>
        group.some((member) => matchesCharacterName(member, raw))
      );
    }

    const wantedMembers = raw
      .split(sep)
      .map((s) => s.trim())
      .filter(Boolean);
    if (wantedMembers.length < 2) return false;

    return cardPairings.some((group) => {
      if (group.length < wantedMembers.length) return false;
      // Ensure each wanted member matches a distinct member in this bracket group
      const usedIndices = new Set();
      return wantedMembers.every((wanted) => {
        const idx = group.findIndex(
          (member, i) => !usedIndices.has(i) && matchesCharacterName(member, wanted)
        );
        if (idx === -1) return false;
        usedIndices.add(idx);
        return true;
      });
    });
  }

  /**
   * Parses the character & pairing segment from FFN's metadata line.
   * Example: "[Harry P., Hermione G.] Ron W., Daphne G."
   */
  function parseCharactersAndPairings(metaText) {
    const pairings = [];
    const characters = [];

    const chunks = String(metaText || '')
      .split(' - ')
      .map((s) => s.trim())
      .filter(Boolean);

    let charChunk = '';
    for (const chunk of chunks) {
      if (
        /^(Rated:|Chapters:|Words:|Reviews:|Favs:|Follows:|Updated:|Published:|Complete$|id:|Crossover$)/i.test(
          chunk
        )
      ) {
        continue;
      }
      // Heuristic: character segment contains brackets OR comma-separated short names after Language/Genre
      if (chunk.includes('[') && chunk.includes(']')) {
        charChunk = chunk;
        break;
      }
    }

    // Fallback: look for segment right before `Chapters:`
    if (!charChunk) {
      const chapIdx = chunks.findIndex((c) => /^Chapters:/i.test(c));
      if (chapIdx > 0) {
        const candidate = chunks[chapIdx - 1];
        if (
          !/^(Rated:|English|Spanish|French|German|Portuguese|Russian|Chinese|Japanese|Korean|Italian|Polish|Dutch|Swedish|Norwegian|Finnish|Czech|Hungarian|Turkish|Arabic|Hebrew|Indonesian|Vietnamese|Thai|Greek|Ukrainian|Romanian|Crossover|Complete)/i.test(
            candidate
          ) &&
          !candidate.includes('/') // likely genres like Fantasy/Adventure
        ) {
          charChunk = candidate;
        }
      }
    }

    if (!charChunk) return { characters, pairings };

    // Extract bracketed pairing groups: [Harry P., Daphne G.]
    const bracketRe = /\[([^\]]+)\]/g;
    let m;
    while ((m = bracketRe.exec(charChunk)) !== null) {
      const members = m[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (members.length >= 2) {
        pairings.push(members);
      }
      for (const member of members) {
        characters.push(member);
      }
    }

    // Remaining non-bracketed characters
    const remainder = charChunk.replace(/\[[^\]]*\]/g, ' ');
    for (const name of remainder.split(',')) {
      const clean = name.trim();
      if (clean && !characters.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        characters.push(clean);
      }
    }

    return { characters, pairings };
  }

  /**
   * Parses a `.z-list` DOM element into a structured story object.
   */
  function parseStoryCard(cardEl) {
    const titleLink = cardEl.querySelector('a.stitle');
    const href = titleLink ? titleLink.getAttribute('href') || '' : '';
    const idMatch = href.match(/\/s\/(\d+)/);
    const storyId = idMatch ? idMatch[1] : href || titleLink?.textContent?.trim() || '';

    const title = titleLink ? titleLink.textContent.trim() : '';
    const authorLink = cardEl.querySelector('a[href^="/u/"]');
    const author = authorLink ? authorLink.textContent.trim() : '';

    const indent = cardEl.querySelector('.z-indent');
    const metaEl = cardEl.querySelector('.z-padtop2.xgray');
    const metaText = metaEl ? metaEl.textContent.replace(/\s+/g, ' ').trim() : '';

    let summary = '';
    if (indent) {
      // Summary is the text of .z-indent excluding .z-padtop2.xgray
      const clone = indent.cloneNode(true);
      const cloneMeta = clone.querySelector('.z-padtop2.xgray');
      if (cloneMeta) cloneMeta.remove();
      summary = clone.textContent.replace(/\s+/g, ' ').trim();
    }

    const wordsMatch = metaText.match(/Words:\s*([\d,]+)/i);
    const chaptersMatch = metaText.match(/Chapters:\s*([\d,]+)/i);
    const reviewsMatch = metaText.match(/Reviews:\s*([\d,]+)/i);
    const favsMatch = metaText.match(/Favs:\s*([\d,]+)/i);
    const followsMatch = metaText.match(/Follows:\s*([\d,]+)/i);
    const ratingMatch = metaText.match(/Rated:\s*(?:Fiction\s+)?(K\+|K|T|M)\b/i);

    const words = parseNumber(wordsMatch?.[1]);
    const chapters = parseNumber(chaptersMatch?.[1]) || 1;
    const reviews = parseNumber(reviewsMatch?.[1]);
    const favs = parseNumber(favsMatch?.[1]);
    const follows = parseNumber(followsMatch?.[1]);
    const rating = ratingMatch ? ratingMatch[1].toUpperCase() : '';
    const complete = /(?:^|\s-\s)Complete(?:\s|$)/i.test(metaText);

    // Extract Updated / Published Unix timestamp via FFN's `data-xutime` attribute
    let updatedMs = 0;
    if (metaEl) {
      const spans = metaEl.querySelectorAll('span[data-xutime]');
      // Usually first span is Updated (if present) and second is Published
      if (spans.length > 0) {
        const ts = parseInt(spans[0].getAttribute('data-xutime'), 10);
        if (Number.isFinite(ts) && ts > 0) updatedMs = ts * 1000;
      }
    }

    const { characters, pairings } = parseCharactersAndPairings(metaText);

    return {
      storyId,
      title,
      author,
      summary,
      metaText,
      words,
      chapters,
      reviews,
      favs,
      follows,
      rating,
      complete,
      updatedMs,
      characters,
      pairings,
      searchHaystack: normalizeText(`${title} ${author} ${summary}`),
    };
  }

  /**
   * Default empty filter state.
   */
  const DEFAULT_FILTERS = {
    enabled: true,
    minWords: 0,
    maxWords: 0,
    status: 'any', // 'any' | 'complete' | 'in-progress'
    ratings: [], // [] means any; subset of ['K','K+','T','M']
    updatedWithinDays: 0, // 0 = any, 30, 90, 365
    includeChars: [],
    includeCharsMode: 'all', // 'all' | 'any'
    excludeChars: [],
    includePairings: [],
    excludePairings: [],
    includeKeywords: [],
    excludeKeywords: [],
    minFavs: 0,
    minFollows: 0,
    minReviews: 0,
    sortBy: 'default', // 'default' | 'words' | 'favs' | 'follows' | 'reviews' | 'updated'
    hideRead: true,
  };

  /**
   * Evaluates whether a parsed story matches the active filter state.
   * Returns `{ match: boolean, reason: string }`.
   */
  function evaluateStory(story, filters, hiddenIdsSet) {
    if (!filters.enabled) return { match: true, reason: '' };

    if (filters.hideRead && hiddenIdsSet && hiddenIdsSet.has(story.storyId)) {
      return { match: false, reason: 'Hidden' };
    }

    if (filters.minWords > 0 && story.words < filters.minWords) {
      return { match: false, reason: `< ${filters.minWords.toLocaleString()} words` };
    }
    if (filters.maxWords > 0 && story.words > filters.maxWords) {
      return { match: false, reason: `> ${filters.maxWords.toLocaleString()} words` };
    }

    if (filters.status === 'complete' && !story.complete) {
      return { match: false, reason: 'In Progress' };
    }
    if (filters.status === 'in-progress' && story.complete) {
      return { match: false, reason: 'Complete' };
    }

    if (filters.ratings && filters.ratings.length > 0 && story.rating) {
      if (!filters.ratings.includes(story.rating)) {
        return { match: false, reason: `Rated ${story.rating}` };
      }
    }

    if (filters.updatedWithinDays > 0 && story.updatedMs > 0) {
      const cutoffMs = Date.now() - filters.updatedWithinDays * 86400 * 1000;
      if (story.updatedMs < cutoffMs) {
        return { match: false, reason: `Older than ${filters.updatedWithinDays}d` };
      }
    }

    if (filters.minFavs > 0 && story.favs < filters.minFavs) {
      return { match: false, reason: `< ${filters.minFavs} favs` };
    }
    if (filters.minFollows > 0 && story.follows < filters.minFollows) {
      return { match: false, reason: `< ${filters.minFollows} follows` };
    }
    if (filters.minReviews > 0 && story.reviews < filters.minReviews) {
      return { match: false, reason: `< ${filters.minReviews} reviews` };
    }

    // Include Characters (ALL or ANY)
    if (filters.includeChars && filters.includeChars.length > 0) {
      const checkChar = (wanted) =>
        story.characters.some((c) => matchesCharacterName(c, wanted));
      const ok =
        filters.includeCharsMode === 'any'
          ? filters.includeChars.some(checkChar)
          : filters.includeChars.every(checkChar);
      if (!ok) return { match: false, reason: 'Missing required character' };
    }

    // Exclude Characters (unlimited!)
    if (filters.excludeChars && filters.excludeChars.length > 0) {
      for (const excluded of filters.excludeChars) {
        if (story.characters.some((c) => matchesCharacterName(c, excluded))) {
          return { match: false, reason: `Excluded char: ${excluded}` };
        }
      }
    }

    // Include Pairings (unlimited, order-insensitive A/B or B/A)
    if (filters.includePairings && filters.includePairings.length > 0) {
      const hasMatch = filters.includePairings.some((p) =>
        matchesAnyPairing(story.pairings, p)
      );
      if (!hasMatch) return { match: false, reason: 'Missing required pairing' };
    }

    // Exclude Pairings (unlimited, order-insensitive A/B or B/A)
    if (filters.excludePairings && filters.excludePairings.length > 0) {
      for (const excludedPair of filters.excludePairings) {
        if (matchesAnyPairing(story.pairings, excludedPair)) {
          return { match: false, reason: `Excluded ship: ${excludedPair}` };
        }
      }
    }

    // Include Keywords (title + author + summary, whole word/phrase matching)
    if (filters.includeKeywords && filters.includeKeywords.length > 0) {
      for (const kw of filters.includeKeywords) {
        if (!matchesKeyword(story.searchHaystack, kw)) {
          return { match: false, reason: `Missing "${kw}"` };
        }
      }
    }

    // Exclude Keywords (title + author + summary, whole word/phrase matching)
    if (filters.excludeKeywords && filters.excludeKeywords.length > 0) {
      for (const kw of filters.excludeKeywords) {
        if (matchesKeyword(story.searchHaystack, kw)) {
          return { match: false, reason: `Excluded "${kw}"` };
        }
      }
    }

    return { match: true, reason: '' };
  }

  const api = {
    DEFAULT_FILTERS,
    parseNumber,
    normalizeText,
    matchesKeyword,
    matchesCharacterName,
    matchesAnyPairing,
    parseCharactersAndPairings,
    parseStoryCard,
    evaluateStory,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SC_FFN_PARSER = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
