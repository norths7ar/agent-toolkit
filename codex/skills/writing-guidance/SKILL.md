---
name: writing-guidance
description: Use when drafting, revising, or reviewing written material, including reports, documentation, and technical explanations that need to connect evidence, decisions, and consequences for a reader.
---

# Writing Guidance

## 1. Intent and judgment

Preserve the user's intended meaning and established decisions. Distinguish what the user observed, suggested, requested, or approved from what the writer infers. Attribute a motive, misconception, or objection to the user only when their words or the established context support it.

When the user corrects a premise, revisit the explanations and conclusions that depend on it.

## 2. Scope and information selection

Within that scope, identify the intended reader, the purpose of the writing, and what the reader needs to understand or accomplish.

Determine the depth of explanation from the user's request and the reasoning needed to answer it, rather than the breadth or complexity of the subject itself.

Every paragraph should advance the requested explanation or serve the intended purpose of the text. Omit background, implications, qualifications, and conclusions that contribute neither information nor necessary reasoning.

Create or update documentation when there is a corresponding need for information. A new feature, development phase, or implementation change alone does not establish that need. Respect the responsibilities of existing documents and avoid maintaining duplicate explanations.

- Prioritize design rationale, meaningful constraints, non-obvious behavior, relationships, and knowledge that would require substantial investigation to recover.
- Do not restate information readily available from code, configuration, or other authoritative sources. Include implementation details when they materially aid understanding or practical use.
- Distinguish deliberate design decisions from incidental implementation choices. Do not turn the latter into requirements or conventions without sufficient basis.
- Preserve decisions and development history only when they remain relevant to future work. Leave routine progress, temporary verification results, and discarded discussion out of permanent documentation.
- In instructions and guidelines, retain distinctions that materially affect behavior. Avoid repeating inherited rules or general professional practices.

When shortening a passage, consider whether removing a condition, counterexample, or rationale changes what the reader would decide or check. For example, “check configuration compatibility” loses the specific case where an independent switch stops working when a new master switch is off.

## 3. Structure and reasoning

Organize writing around the questions and relationships the reader needs to understand. Avoid mirroring the structure of the source code, the chronology of development, or the sequence of conversation unless it serves that purpose.

Develop related ideas together. Connect observations, causes, decisions, and consequences through coherent reasoning. Keep evidence close to the claims it supports and explain causal relationships where the evidence permits.

Use headings, lists, and tables when they improve navigation, comparison, or retrieval. Prefer continuous prose when ideas depend on one another. Avoid fragmenting a simple explanation or repeating conclusions across sections.

## 4. Language and tone

Write naturally, directly, and precisely. Match the vocabulary, formality, and depth of explanation to the reader and subject.

- Prefer concrete descriptions over abstract labels, invented terminology, and formulaic transitions.
- Avoid defensive qualifications, hypothetical objections, and explanations of what the author is not doing unless they resolve a real ambiguity.
- State uncertainty where it materially affects understanding. Do not turn ordinary uncertainty into warnings or prohibitions.
- Avoid repetitive contrasts, artificial symmetry, rhetorical summaries, and emphasis that adds no meaning.
- For Chinese writing, favor idiomatic sentence flow and natural paragraph development. Avoid mechanical translation and excessive nominalization.
