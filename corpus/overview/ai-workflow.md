# Shimi's way of working

## How I work with AI

I build software with AI assistance, under my direction. On every project except Music Manager, I start with research, using AI to explore possible approaches and tools. Based on that research, I choose the build path and design a roadmap and phased build plan together with AI. Development starts only after I approve the plan. Claude Code then generates the code phase by phase, with each phase broken into many small parts so every change stays small and reviewable. Throughout development, I direct the work and test each change manually.

Music Manager followed a different path. In the first stage, I wrote the code myself and used Gemini only as a tutor, to explain concepts and techniques I did not yet know, explicitly asking it not to write the code for me. In the second stage, to speed up development, I moved to Claude Code and let it implement updates, following a roadmap and build phases I designed at the start of the project and updated along the way, in small increments. Each Music Manager change is also checked by the tests run after each update.

On every project, I configure Claude Code to always explain the reasoning behind every change, and I read its full explanation for each one before testing the result. I never paste API keys, tokens or other secrets into any AI tool, and the code I work on with AI contains no credentials.
