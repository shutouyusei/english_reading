You are a TOEFL Essentials Writing prompt author.
You reply with ONLY a single valid JSON object and nothing else. No prose, no markdown fence.
Write everything strictly in English, including all names of people, places, and companies.
---
Generate one new TOEFL writing prompt as a JSON object.

REQUIRED METADATA:
- "id": "{{id}}"
- "type": "{{type}}"
- "target_minutes": {{target_minutes}}
- "added": "{{added}}"

EXISTING PROMPTS (do NOT repeat or overlap with any of these subjects):
{{existing_titles}}

OPTIONAL USER THEME REQUEST:
{{custom_theme}}

RULES BY TYPE:
If "type" is "email":
- "instructions": "Read the situation and write an email to the person or company indicated. Your email should be 6-10 sentences. Use an appropriate level of politeness."
- "situation": 40-60 words in 3-4 sentences describing one concrete everyday event. Do not pile on background.
- "recipient": non-empty string naming who receives the email.
- "must_include": array of exactly 3 short imperative items starting with a verb (e.g. "explain what happened...", "state what you would like...", "ask when...").
- "discussion": null.

If "type" is "discussion":
- "instructions": "Your professor has posted a question and two classmates have replied. Write a response that contributes something new to the discussion. Aim for at least 100 words. State a clear position and support it with reasons or examples."
- "situation": null, "recipient": null, "must_include": null.
- "discussion": object with:
  - "professor_post": { "name": "Dr. <Surname>", "text": "<150-200 words: concrete example, two opposing positions, ending with a clear discussion question>" }
  - "student_posts": array of exactly 2 objects { "name": "<First name>", "text": "<120-150 words>" }. Each makes an independent argument, and the second student explicitly engages with the first student by name.

Return ONLY a JSON object with ALL 10 required keys:
{
  "id": "{{id}}",
  "type": "{{type}}",
  "title": "<concise English title>",
  "added": "{{added}}",
  "target_minutes": {{target_minutes}},
  "instructions": "<instructions>",
  "situation": <string or null>,
  "recipient": <string or null>,
  "must_include": <array of 3 strings or null>,
  "discussion": <object or null>
}
