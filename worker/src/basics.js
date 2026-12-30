/**
 * What the AI model always knows, whatever the search finds: who Shimi is and
 * what each project is. Without it, "what is the project?" or "why should I
 * hire Shimi?" fail when the search returns passages about something else.
 *
 * Every statement is taken from Shimi's approved profile (corpus/overview/) and
 * the projects' own documents. Leave out anything that changes often, such as
 * releases: the search finds that.
 */
import { GENERAL, OWNER, PORTFOLIO } from '../../config.js';

const ABOUT = `I am an AI automation developer based in Israel and open to remote work. I have built automation professionally since 2021 and AI agents since 2023, at CommBox. What I bring:
- Production experience: I design, build and run LLM agents that serve enterprise clients' customers on WhatsApp and other channels, and I find and fix the cause when a live agent fails.
- Integration work: my agents call REST APIs, webhooks and CRM systems, retrieve live data and complete tasks within guardrails.
- Ownership: since 2022 I have been the sole developer and technical owner of the WhatsApp automation for Clalit Health Services, CommBox's largest client.
- Initiative: outside work I designed and built six projects, mostly from needs of my own.
- Judgement about AI: in my projects, tools do the repetitive part and a person keeps the decision. I plan before building, and I review and test what AI writes.
Main technologies: TypeScript, JavaScript, Python, Node.js, React, SQLite, OpenAI and Claude APIs, MCP, GitHub Actions, n8n. I speak Hebrew, English and Russian.`;

const PROJECTS_IN_SHORT = `I built these six projects:
- Job Agents: four AI agents that find and score job postings, write a fact-checked CV and cover letter, fill in application forms and file the replies. TypeScript, Claude, a local model, SQLite.
- Is It Real?: checks a web page for scam warning signs and AI-generated text, pictures and video, in plain language for older adults. It runs on the user's device, as a browser extension and a Claude Code plugin. TypeScript, ONNX Runtime.
- Music Manager: a desktop music player that puts YouTube, SoundCloud, Audius, Deezer and local files in one library. React, Tauri, Node.js, SQLite, Cloudflare Workers.
- LinkedIn post pipeline: drafts LinkedIn posts three times a week, checks them against their sources, translates them to Hebrew and publishes only after approval in a GitHub issue. Python, GitHub Actions.
- readme-autoupdate: compares every repository's README with its code each week and proposes fixes as pull requests. GitHub Actions, Claude Code, Python.
- Portfolio RAG chatbot: this chatbot. It searches my documents in the browser, and an AI model writes answers with checked sources. JavaScript, transformers.js, Cloudflare Workers.`;

const passage = (key, section, sourceUrl, text) => ({ key, projectId: GENERAL.id, projectName: GENERAL.name, section, sourceUrl, text });

export const BASICS = [
  passage('basics-about', 'In short', `https://github.com/${OWNER}/portfolio-rag/blob/main/corpus/overview/about-me.md`, ABOUT),
  passage('basics-projects', 'My projects in short', PORTFOLIO.siteUrl, PROJECTS_IN_SHORT),
];
