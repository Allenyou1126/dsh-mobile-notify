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
function shortId(value) {
  return value.length <= 8 ? value : value.slice(0, 8);
}

// src/host/events.ts
function isTitleService(value) {
  return typeof value === "object" && value !== null && "get" in value && typeof value.get === "function";
}
function sessionTitle(ctx, sessionId) {
  const service = ctx.get("sessionTitle");
  if (!isTitleService(service)) return shortId(sessionId);
  try {
    const session = ctx.sessions.get(sessionId);
    if (session === void 0) return shortId(sessionId);
    const title = service.get(session)?.title;
    if (typeof title === "string" && title.trim() !== "") return title.trim();
  } catch {
  }
  return shortId(sessionId);
}
function eventId(kind, sessionId, callId) {
  return `${sessionId}:${kind}:${callId ?? "none"}:${Date.now()}`;
}
function approvalEvent(ctx, req) {
  const sessionId = req.agent?.id;
  if (typeof sessionId !== "string" || sessionId === "") return void 0;
  const reason = cleanText(req.reason, 200) ?? cleanText(req.displayReason?.en, 200);
  const toolName = cleanText(req.toolName, 60);
  return {
    eventId: eventId("approval", sessionId, req.callId),
    kind: "approval",
    sessionId,
    sessionTitle: sessionTitle(ctx, sessionId),
    createdAt: Date.now(),
    ...typeof req.callId === "string" && req.callId !== "" ? { callId: req.callId } : {},
    ...toolName === void 0 ? {} : { toolName },
    ...reason === void 0 ? {} : { reason }
  };
}
function questionEvent(ctx, req) {
  const sessionId = req.agent?.id;
  if (typeof sessionId !== "string" || sessionId === "") return void 0;
  const questions = Array.isArray(req.questions) ? req.questions : [];
  const planReview = questions.some((question) => question.intent?.kind === "plan-review");
  const firstQuestion = cleanText(questions[0]?.question, 200);
  const callId = typeof req.wait?.callId === "string" && req.wait.callId !== "" ? req.wait.callId : void 0;
  return {
    eventId: eventId(planReview ? "plan-review" : "question", sessionId, callId),
    kind: planReview ? "plan-review" : "question",
    sessionId,
    sessionTitle: sessionTitle(ctx, sessionId),
    createdAt: Date.now(),
    ...callId === void 0 ? {} : { callId },
    ...firstQuestion === void 0 ? {} : { question: firstQuestion }
  };
}
function turnEvent(ctx, session, event) {
  if (event.type !== "turn/end") return void 0;
  if (session.header?.origin === "subagent") return void 0;
  const sessionId = session.id;
  if (typeof sessionId !== "string" || sessionId === "") return void 0;
  const turn = event.data?.turn;
  return {
    eventId: eventId("turn", sessionId),
    kind: "turn",
    sessionId,
    sessionTitle: sessionTitle(ctx, sessionId),
    createdAt: Date.now(),
    ...typeof turn === "number" ? { turn } : {}
  };
}
function registerEventObservers(ctx, sink, options) {
  ctx.on("approval/request", async (req, next) => {
    let event;
    let accepted = false;
    try {
      event = approvalEvent(ctx, req);
      if (event !== void 0 && options.enabled(event.kind)) accepted = sink.begin(event);
    } catch (error) {
      ctx.logger.warn("dsh-mobile-notify: approval observer failed", error);
    }
    try {
      return await next();
    } finally {
      if (event !== void 0 && accepted) {
        try {
          sink.resolve(event);
        } catch (error) {
          ctx.logger.warn("dsh-mobile-notify: approval resolve failed", error);
        }
      }
    }
  }, true);
  ctx.on("user-questions/request", async (req, next) => {
    let event;
    let accepted = false;
    try {
      event = questionEvent(ctx, req);
      if (event !== void 0 && options.enabled(event.kind)) accepted = sink.begin(event);
    } catch (error) {
      ctx.logger.warn("dsh-mobile-notify: question observer failed", error);
    }
    try {
      return await next();
    } finally {
      if (event !== void 0 && accepted) {
        try {
          sink.resolve(event);
        } catch (error) {
          ctx.logger.warn("dsh-mobile-notify: question resolve failed", error);
        }
      }
    }
  }, true);
  ctx.on("session/event", (session, event) => {
    if (event.type !== "turn/end") return;
    let enabled = false;
    try {
      enabled = options.turnDone(session);
    } catch (error) {
      ctx.logger.warn("dsh-mobile-notify: turnDone predicate failed", error);
      return;
    }
    if (!enabled) return;
    try {
      const normalized = turnEvent(ctx, session, event);
      if (normalized !== void 0) {
        sink.begin({ ...normalized, oneShot: true });
      }
    } catch (error) {
      ctx.logger.warn("dsh-mobile-notify: turn observer failed", error);
    }
  });
}

// src/host/service.ts
var MOBILE_NOTIFY_SERVICE = "mobileNotify";
var MOBILE_NOTIFY_EVENTS_SERVICE = "mobileNotifyEvents";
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

// src/events-plugin.ts
var name = "dsh-mobile-notify-events";
var inject = ["sessions", "mobileNotify"];
var EVENT_KINDS = ["approval", "question", "plan-review", "turn"];
function enabledFor(core, kind) {
  switch (kind) {
    case "approval":
      return core.config.notify.approval;
    case "question":
      return core.config.notify.question;
    case "plan-review":
      return core.config.notify.planReview;
    default:
      return false;
  }
}
function apply(ctx) {
  ctx.provide(MOBILE_NOTIFY_EVENTS_SERVICE, { contract: 1 });
  const sink = {
    begin: (event) => mobileNotifyOf(ctx)?.begin(event) ?? false,
    resolve: (event) => {
      mobileNotifyOf(ctx)?.resolve(event);
    }
  };
  const options = {
    enabled: (kind) => {
      const core = mobileNotifyOf(ctx);
      return core === void 0 ? false : enabledFor(core, kind);
    },
    turnDone: (session) => {
      const core = mobileNotifyOf(ctx);
      if (core === void 0) return false;
      return core.turnDoneFor(session) ?? core.config.notify.turnDone;
    }
  };
  registerEventObservers(ctx, sink, options);
  ctx.effect(
    () => () => {
      mobileNotifyOf(ctx)?.cancelKinds(EVENT_KINDS);
    },
    "dsh-mobile-notify: events layer cleanup"
  );
}
export {
  apply,
  inject,
  name
};
//# sourceMappingURL=events.js.map
