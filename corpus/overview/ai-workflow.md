# Shimi's way of working

## How Shimi works with AI

Shimi builds software with AI assistance, under Shimi's own direction. On every project except Music Manager, the work starts with research, using AI to explore possible approaches and tools. Based on that research, Shimi chooses the build path and designs a roadmap and phased build plan together with AI. Development starts only after Shimi approves the plan. Claude Code then generates the code phase by phase, with each phase broken into many small parts so every change stays small and reviewable. Throughout development, Shimi directs the work and tests each change manually.

Music Manager followed a different path. In the first stage, Shimi wrote the code by hand and used Gemini only as a tutor, to explain concepts and techniques Shimi did not yet know, explicitly asking it not to write the code. In the second stage, to speed up development, Shimi moved to Claude Code and let it implement updates, following a roadmap and build phases designed at the start of the project and updated along the way, in small increments. Each Music Manager change is also checked by the tests run after each update.

On every project, Shimi configures Claude Code to always explain the reasoning behind every change, and reads its full explanation for each one before testing the result. Shimi never pastes API keys, tokens or other secrets into any AI tool, and the code Shimi works on with AI contains no credentials.
