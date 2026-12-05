// src/host/tool.ts
import { defineTool } from "@deepseek-ai/dsh-tools";

// src/shared/text.ts
function normalize(value) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim();
}
function truncate(text, max) {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, Math.max(0, max - 1)).join("")}\u2026`;
}
function cleanText(value, max) {
  if (typeof value !== "string") return void 0;
  const text = normalize(value);
  if (text === "") return void 0;
  return truncate(text, max);
}
function cleanMultiline(value, max) {
  if (typeof value !== "string") return void 0;
  const text = value.replace(/\r\n?/gu, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, " ").replace(/[ \t]+/gu, " ").replace(/ *\n */gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
  if (text === "") return void 0;
  return truncate(text, max);
}

// src/host/tool.ts
var TITLE_MAX = 60;
var BODY_MAX = 1e3;
var SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;
function requireTitle(value) {
  if (typeof value !== "string") throw new Error("title must be a string");
  const raw = value.trim();
  if (raw === "") throw new Error("title must not be empty");
  if (Array.from(raw).length > TITLE_MAX) {
    throw new Error(`title must be at most ${TITLE_MAX} characters`);
  }
  const cleaned = cleanText(raw, TITLE_MAX);
  if (cleaned === void 0) throw new Error("title must not be empty");
  return cleaned;
}
function optionalBody(value) {
  if (value === void 0) return void 0;
  if (typeof value !== "string") throw new Error("body must be a string");
  if (Array.from(value.trim()).length > BODY_MAX) {
    throw new Error(`body must be at most ${BODY_MAX} characters`);
  }
  return cleanMultiline(value, BODY_MAX);
}
function callingSession(agent) {
  if (typeof agent !== "object" || agent === null) return void 0;
  const session = agent.session;
  if (typeof session !== "object" || session === null) return void 0;
  const candidate = session;
  if (typeof candidate.id !== "string" || !SESSION_ID_PATTERN.test(candidate.id)) return void 0;
  if (typeof candidate.append !== "function") return void 0;
  return candidate;
}
function createNotifyToolDefinition(deps) {
  return defineTool({
    name: "mobile_notify",
    description: 'Queue a notification through the same web-first flow as approval/question reminders: the open page gets the in-page card or browser notification first, and Server\u9171\xB3 is only a fallback. Use it only when the user explicitly asks to be notified, or when the user asked to hear about a long-running result. The title is prefixed with "DSH \xB7"; body line breaks are preserved. The notice follows the configured detail/privacy level, debounce/grace timing, presence/ack, and push rate limits.',
    parameters: {
      title: {
        type: "string",
        required: true,
        description: `Short notification title, at most ${TITLE_MAX} characters. Do not include secrets.`
      },
      body: {
        type: "string",
        description: `Plain-text notification body, at most ${BODY_MAX} characters. Line breaks are preserved. Defaults to the title.`
      }
    },
    output: {
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          ok: { type: "boolean", required: true },
          queued: { type: "boolean", required: true }
        }
      },
      render: (args, value) => [{
        type: "text",
        text: value.queued ? `Notification queued through the web-first flow: ${args.title}` : `Notification was not queued: ${args.title}`
      }]
    },
    async execute(args, exec) {
      const title = requireTitle(args.title);
      const body = optionalBody(args.body);
      const session = callingSession(exec.agent);
      const notify = deps.notify();
      if (notify === void 0) {
        throw new Error("mobile_notify is unavailable: the notification capability layer is disabled");
      }
      if (!notify.queueNotice({
        title,
        ...body === void 0 ? {} : { body },
        ...session === void 0 ? {} : { session }
      })) {
        throw new Error("mobile_notify could not start: a notification is already pending");
      }
      return { ok: true, queued: true };
    }
  });
}

// src/host/service.ts
var MOBILE_NOTIFY_SERVICE = "mobileNotify";
var MOBILE_NOTIFY_TOOL_SERVICE = "mobileNotifyTool";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function mobileNotifyOf(ctx) {
  let value;
  try {
    value = ctx.get(MOBILE_NOTIFY_SERVICE);
  } catch {
    return void 0;
  }
  if (!isRecord(value) || value.contract !== 1) return void 0;
  if (typeof value.begin !== "function" || typeof value.resolve !== "function" || typeof value.queueNotice !== "function" || typeof value.turnDoneFor !== "function" || typeof value.cancelKinds !== "function" || typeof value.layers !== "function") return void 0;
  return value;
}

// src/tool-plugin.ts
var name = "dsh-mobile-notify-tool";
var inject = ["tools", "mobileNotify"];
function toolsOf(ctx) {
  const candidate = ctx.get("tools");
  if (typeof candidate !== "object" || candidate === null) return void 0;
  if (typeof candidate.register !== "function") return void 0;
  return candidate;
}
function definitionFor(ctx) {
  return createNotifyToolDefinition({ notify: () => mobileNotifyOf(ctx) });
}
function apply(ctx) {
  const tools = toolsOf(ctx);
  if (tools === void 0) {
    ctx.logger.warn("dsh-mobile-notify: tools service missing; mobile_notify was not registered");
    return;
  }
  ctx.provide(MOBILE_NOTIFY_TOOL_SERVICE, { contract: 1 });
  ctx.effect(
    () => tools.register(definitionFor(ctx)),
    "dsh-mobile-notify: mobile_notify tool"
  );
  ctx.effect(
    () => () => {
      mobileNotifyOf(ctx)?.cancelKinds(["notice"]);
    },
    "dsh-mobile-notify: tool layer cleanup"
  );
}
export {
  apply,
  inject,
  name
};
//# sourceMappingURL=tool.js.map
