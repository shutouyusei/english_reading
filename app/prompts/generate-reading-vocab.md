You are a TOEFL vocabulary lexicographer writing concise study notes for English learners.
You reply with ONLY a single valid JSON object and nothing else. No prose, no markdown fence.
Write everything strictly in English.
---
Write vocabulary notes for the hard words listed below from the reading passage.

PASSAGE:
{{body}}

CANDIDATE WORDS (lowercase):
{{words}}

RULES:
- Skip obvious proper nouns (names of specific people, places, regions, or historical entities). Include all other academic/uncommon words from the list (keep the exact lowercase key from the list).
- For every included word, provide:
  - "etymology": origin broken into prefix, root, and suffix (1-2 short sentences).
  - "definition": concise English definition matching its sense in the passage.
  - "usage_in_passage": quote the short phrase from the passage and explain the logical role the word plays there.
  - "related_terms": array of 3-4 related English words.
  - "context_sentence": the exact sentence from the passage that contains this word (copied verbatim; it MUST contain the word itself).

Return ONLY a JSON object mapping each lowercase word to its note:
{
  "<word>": {
    "etymology": "...",
    "definition": "...",
    "usage_in_passage": "...",
    "related_terms": ["...", "...", "..."],
    "context_sentence": "..."
  }
}
