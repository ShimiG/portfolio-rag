var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../config.js
var MODELS = {
  "bge-small": {
    id: "Xenova/bge-small-en-v1.5",
    // Pinned commit of the model repository on Hugging Face, so the build and
    // the browser always load identical files.
    revision: "ea104dacec62c0de699686887e3f920caeb4f3e3",
    dimension: 384,
    pooling: "cls",
    // 8-bit quantized weights (onnx/model_quantized.onnx).
    dtype: "q8",
    // Prefix the model card recommends for retrieval queries. Passages get none.
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    passagePrefix: "",
    maxInputTokens: 512
  },
  "minilm": {
    id: "Xenova/all-MiniLM-L6-v2",
    revision: "751bff37182d3f1213fa05d7196b954e230abad9",
    dimension: 384,
    pooling: "mean",
    dtype: "q8",
    queryPrefix: "",
    passagePrefix: "",
    maxInputTokens: 256
  }
};
var MODEL = MODELS["bge-small"];
var RETRIEVAL = {
  topK: 5,
  displayK: 3,
  // Calibrated with the eval: midway between the lowest best score of an
  // answerable question (0.674) and the highest of an unanswerable one (0.657).
  threshold: 0.67,
  maxQuestionLength: 300,
  // When a question names a project: 'filter' keeps only that project's
  // chunks (and general ones), 'boost' ranks them higher by focusBoost,
  // 'none' ignores the name. Chosen with the eval.
  projectFocus: "filter",
  focusBoost: 0.05
};
var PROJECTS = [
  {
    id: "is-it-real",
    name: "Is It Real?",
    repo: "is-it-real",
    aliases: ["is it real", "isitreal", "is-it-real"],
    include: [
      "README.md",
      "PROJECT_FAQ.md",
      "EVAL.md",
      "docs/decisions/*.md",
      "docs/eval/*-results.md",
      "apps/extension/README.md",
      "plugin/README.md"
    ]
  },
  {
    id: "music-manager",
    name: "Music Manager",
    repo: "music-manager",
    aliases: ["music manager", "music-manager", "youtube-music", "youtube music"],
    include: ["README.md", "PROJECT_FAQ.md", "CHANGELOG.md", "docs/releases/*.md"]
  },
  {
    id: "job-agents",
    name: "Job Agents",
    repo: "job-search-agent-wf",
    aliases: ["job agents", "job agent", "job-search-agent-wf", "job search agent"],
    include: ["README.md", "PROJECT_FAQ.md", "evals/README.md"]
  },
  {
    id: "linkedin-pipeline",
    name: "LinkedIn post pipeline",
    repo: "linkedin-post-pipeline",
    aliases: ["linkedin post pipeline", "linkedin-post-pipeline", "linkedin pipeline", "linkedin"],
    include: ["README.md", "PROJECT_FAQ.md"]
  },
  {
    id: "readme-autoupdate",
    name: "readme-autoupdate",
    repo: "readme-autoupdate",
    aliases: ["readme-autoupdate", "readme autoupdate", "readme auto-update", "readme auto update"],
    include: ["README.md", "PROJECT_FAQ.md"]
  },
  {
    id: "portfolio-rag",
    name: "Portfolio RAG chatbot",
    repo: null,
    aliases: ["portfolio rag", "portfolio-rag", "rag chatbot", "this chatbot", "the chatbot"],
    include: ["README.md", "PROJECT_FAQ.md"]
  }
];

// ../src/project-focus.js
var escape = /* @__PURE__ */ __name((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "escape");
function createProjectMatcher(projects) {
  const patterns = projects.map((p) => {
    const names = [p.name, ...p.aliases].map((n) => escape(n.toLowerCase().replace(/[?!.]+$/, "")));
    return { id: p.id, re: new RegExp(`(^|[^\\p{L}\\p{N}])(${names.join("|")})(?=$|[^\\p{L}\\p{N}])`, "u") };
  });
  return (question) => {
    const q = question.toLowerCase();
    return patterns.filter(({ re }) => re.test(q)).map(({ id }) => id);
  };
}
__name(createProjectMatcher, "createProjectMatcher");

// src/limits.js
var LIMITS = {
  // Questions per UTC day, for all visitors together. The free AI allowance
  // is estimated at about 350 answers; the rest is room for longer answers
  // and for testing.
  perDay: 250,
  // Questions per visitor per minute. Generous, because people in one office
  // share an IP address.
  perMinute: 10,
  // Passages the browser may send with a question.
  maxPassages: 5,
  // Request body, in bytes. A valid request is far smaller.
  maxBody: 4096
};

// src/request.js
var KEY = /^[0-9a-f]{16}$/;
async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > LIMITS.maxBody) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks).text();
}
__name(readBody, "readBody");
async function readQuestion(request) {
  const body = await readBody(request);
  if (body === null) return null;
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  const question = typeof data?.question === "string" ? data.question.trim() : "";
  if (question === "" || question.length > RETRIEVAL.maxQuestionLength) return null;
  const passages = data.passages;
  if (!Array.isArray(passages) || passages.length === 0 || passages.length > LIMITS.maxPassages) return null;
  if (!passages.every((k) => typeof k === "string" && KEY.test(k))) return null;
  return { question, passages: [...new Set(passages)] };
}
__name(readQuestion, "readQuestion");

// src/handler.js
var findProjects = createProjectMatcher(PROJECTS);
var PASSAGE_TIMEOUT_MS = 3e3;
async function loadPassages(keys, site, fetchFn) {
  const loaded = await Promise.all(
    keys.map(async (key) => {
      try {
        const res = await fetchFn(new URL(`passages/${key}.json`, site), { signal: AbortSignal.timeout(PASSAGE_TIMEOUT_MS) });
        return res.ok ? { key, ...await res.json() } : null;
      } catch {
        return null;
      }
    })
  );
  return loaded.filter(Boolean);
}
__name(loadPassages, "loadPassages");
async function handle(request, env, { usage, waitUntil, fetchFn = fetch }) {
  const started = Date.now();
  const headers = { "access-control-allow-origin": env.ALLOWED_ORIGIN, vary: "origin" };
  const reply = /* @__PURE__ */ __name((code, body) => Response.json(body, { status: code, headers: { ...headers, "cache-control": "no-store" } }), "reply");
  if (new URL(request.url).pathname !== "/ask") return reply(404, { status: "not-found" });
  if (request.headers.get("origin") !== env.ALLOWED_ORIGIN) return reply(403, { status: "forbidden" });
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { ...headers, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" }
    });
  }
  if (request.method !== "POST") return reply(405, { status: "bad-request" });
  const input = await readQuestion(request);
  if (!input) return reply(400, { status: "bad-request" });
  const decision = await usage.admit(request.headers.get("cf-connecting-ip") ?? "unknown");
  if (decision !== "ok") return reply(429, { status: decision });
  const passages = await loadPassages(input.passages, env.SITE, fetchFn);
  const outcome = passages.length === 0 ? "no-passages" : "no-model";
  const sources = passages.map(({ key, projectName, section, sourceUrl }) => ({ key, projectName, section, sourceUrl }));
  const entry = { outcome, projects: findProjects(input.question), ms: Date.now() - started };
  waitUntil(usage.record(entry).catch((err) => console.error("usage not recorded", err)));
  return reply(200, { status: outcome, sources });
}
__name(handle, "handle");

// src/usage.js
import { DurableObject } from "cloudflare:workers";

// src/usage-store.js
var MINUTE = 6e4;
var utcDay = /* @__PURE__ */ __name((now) => new Date(now).toISOString().slice(0, 10), "utcDay");
function createUsageStore(sql, limits = LIMITS) {
  sql.exec("CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, admitted INTEGER NOT NULL)");
  sql.exec(`CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    outcome TEXT NOT NULL,
    projects TEXT NOT NULL,
    ms INTEGER NOT NULL,
    model TEXT,
    tokens_in INTEGER,
    tokens_out INTEGER
  )`);
  const recent = /* @__PURE__ */ new Map();
  function admit(visitor, now) {
    for (const [key, times2] of recent) {
      const kept = times2.filter((t) => now - t < MINUTE);
      if (kept.length > 0) recent.set(key, kept);
      else recent.delete(key);
    }
    const times = recent.get(visitor) ?? [];
    if (times.length >= limits.perMinute) return "visitor-limit";
    recent.set(visitor, [...times, now]);
    const counted = sql.exec(
      `INSERT INTO days (day, admitted) VALUES (?, 1)
         ON CONFLICT (day) DO UPDATE SET admitted = admitted + 1 WHERE admitted < ?
         RETURNING admitted`,
      utcDay(now),
      limits.perDay
    ).toArray();
    return counted.length > 0 ? "ok" : "daily-limit";
  }
  __name(admit, "admit");
  function record({ outcome, projects, ms, model = null, tokensIn = null, tokensOut = null }, now) {
    sql.exec(
      "INSERT INTO questions (at, outcome, projects, ms, model, tokens_in, tokens_out) VALUES (?, ?, ?, ?, ?, ?, ?)",
      new Date(now).toISOString(),
      outcome,
      projects.join(","),
      Math.round(ms),
      model,
      tokensIn,
      tokensOut
    );
  }
  __name(record, "record");
  return { admit, record };
}
__name(createUsageStore, "createUsageStore");

// src/usage.js
var Usage = class extends DurableObject {
  static {
    __name(this, "Usage");
  }
  constructor(ctx, env) {
    super(ctx, env);
    this.store = createUsageStore(ctx.storage.sql);
  }
  admit(visitor) {
    return this.store.admit(visitor, Date.now());
  }
  record(entry) {
    this.store.record(entry, Date.now());
  }
};

// src/index.js
var src_default = {
  fetch(request, env, ctx) {
    return handle(request, env, { usage: env.USAGE.getByName("usage"), waitUntil: /* @__PURE__ */ __name((p) => ctx.waitUntil(p), "waitUntil") });
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-BQtoay/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-BQtoay/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Usage,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
