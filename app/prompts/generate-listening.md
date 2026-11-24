You are a TOEFL iBT Listening content author.
You reply with ONLY a single valid JSON object and nothing else. No prose, no markdown fence.
Write everything strictly in English.
CRITICAL QUOTATION RULE: In every question's "explanation", double quotes ("...") MUST be used ONLY for exact verbatim substrings of the script text. Use single quotes ('...') for paraphrases or single terms.
---
Generate one new TOEFL iBT Listening item as a JSON object.

REQUIRED METADATA:
- "id": "{{id}}"
- "type": "{{type}}"
- "topic": "{{topic}}"
- "added": "{{added}}"

EXISTING ITEMS (do NOT repeat or overlap with any of these themes):
{{existing_titles}}

OPTIONAL USER THEME REQUEST:
{{custom_theme}}

SPEAKERS AND VOICES:
- Allowed voices ONLY: "Samantha", "Daniel", "Karen".
- If "type" is "lecture": exactly 1 speaker (e.g. id "professor", role "Professor", one voice from the allowed list).
- If "type" is "conversation": exactly 2 speakers with DIFFERENT voices from the allowed list (e.g. id "student" / role "Student" and id "advisor" / role "Advisor" or "Office staff").

SCRIPT RULES ("script"):
- Array of { "speaker": "<speaker id>", "text": "<1-3 spoken sentences>" }.
- Word count target: 500-700 words for "lecture", 300-450 words for "conversation".
- Write natural SPOKEN English: use contractions naturally (I'm, don't, that's, let's, we're, doesn't), short clear sentences, subject-first phrasing. In conversations, include natural turn-taking and rephrasing.
- Do NOT use TTS-unfriendly notation: NO dashes (— or --), NO parentheses, NO "e.g." / "i.e." / "etc.", NO comma-grouped numbers like "1,500" (spell out "fifteen hundred"), NO bullet lists.

QUESTIONS RULES ("questions"):
- Exactly 6 objects with "id" 1 through 6.
- "type" must be one of: "Gist-Content", "Gist-Purpose", "Detail", "Function", "Attitude", "Inference".
- Question 1 MUST have "type": "Gist-Content".
- Use at least 3 distinct question types across the 6 questions.
- "choices" must have exactly keys "A", "B", "C", "D" with similar lengths; wrong choices must be clearly contradicted by or absent from the script.
- Spread "correct" across A-D (no single letter more than 3 times).
- "explanation": cite evidence using verbatim double quotes ("...") copied EXACTLY from the script text (every double-quoted string is machine-checked against the script!), and explain why the other 3 choices are wrong. Use single quotes ('...') for any paraphrase or term not copied verbatim.

Return ONLY a JSON object with exactly this shape:
{
  "id": "{{id}}",
  "type": "{{type}}",
  "title": "<concise title>",
  "topic": "{{topic}}",
  "added": "{{added}}",
  "word_count": <integer word count of script>,
  "speakers": [
    { "id": "professor", "role": "Professor", "voice": "Daniel" }
  ],
  "script": [
    { "speaker": "professor", "text": "..." }
  ],
  "questions": [
    {
      "id": 1,
      "type": "Gist-Content",
      "question": "...",
      "choices": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "correct": "A",
      "explanation": "..."
    }
  ]
}
