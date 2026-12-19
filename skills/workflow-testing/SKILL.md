---
name: workflow-testing
description: Use when deciding what to test in a new or changed workflow, investigating a gap in existing coverage, or reviewing which tests to keep, combine, or remove.
---

# Workflow Testing

## Establish the expected outcome

Start with something a user is trying to finish. Follow what they actually do, including a second edit, a change of mind, or a return after an interruption when those are ordinary parts of the task. What should they have in hand at the end? What must they still be able to do if one step fails? Derive that expectation from the intended use and accepted product decisions. Use the code to find where the behavior occurs. An implementation branch or the implementer's recollection alone cannot establish what the user should get.

An author asks for a change to document A and gets proposal B. As the conversation continues, the author asks for a second edit to B. The agent mistakenly starts from A again and creates proposal C. Accepting either proposal changes A, leaving the other stuck on the old version even if the two edits affect different passages. A test that checks only that one proposal cannot overwrite another passes. Follow both rounds of editing through acceptance: does the second edit build on the first, and does the accepted document contain both changes?

## Find the points where failure matters

Give priority to failures that lose completed work, silently apply a change to the wrong object, or leave the user with no reasonable way to continue. Choose the smallest test that can observe that consequence. A focused test may be enough for a calculation; a save-and-reopen failure requires reading the saved result through the normal loading path.

Look for states that meet during ordinary use. If a single operation can change two fields and one of them conflicts with a later edit, what does accepting the operation commit? Separate examples for each field and for a conflict leave that question unanswered. If the product has no agreed answer, resolve the design question before writing an assertion. Exercise combinations that change a consequential outcome; the list of technically possible permutations is a poor guide to priority.

## Decide what earns a lasting test

For an existing or proposed test, name a plausible fault it would catch and the consequence for the user. Would the test actually fail if that happened? Prefer durable coverage for costly failures and significant regressions seen in use. A visible, reversible defect that is cheap to fix may need only a check during development. Confirming a retired component is gone is usually a one-time migration check.

When several tests mock away the handoff where a workflow can fail, consider replacing them with one scenario that crosses it. Keep focused tests that catch a distinct failure. Update or retire expectations when the product decision changes. Judge coverage by the outcomes it distinguishes: a green suite says little about a workflow none of its assertions follow to completion.
