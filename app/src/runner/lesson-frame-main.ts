/**
 * Entry of lesson-frame.html: the frame in which an archived web page runs (Req 49.4, 49.5).
 *
 * The frame is sandboxed without allow-same-origin, so its origin is opaque. It waits for one message
 * from the page that holds it: the assembled page and the policy it must run under. Before it writes
 * any lesson text it adds the policy as a meta element and asks the browser to load an address the
 * policy blocks. Only if the browser reports the violation is the page written. If it does not, the
 * frame writes nothing and says it refused.
 *
 * Nothing here reads the lesson. The text goes from the message to `document.write` unchanged.
 */

import { POLICY_PROBE_ADDRESS } from "../../../core/src/html-lesson";
import { makeFrameStatus, parseToFrame, type FrameState } from "../../../core/src/frame-messages";

/** How long the frame waits for the browser to report the probe violation. */
export const PROBE_TIMEOUT_MS = 1500;

function post(state: FrameState): void {
  if (window.parent === window) return;
  // The parent's origin is unknown to an opaque-origin frame, so the target is "*". The message holds no lesson text.
  window.parent.postMessage(makeFrameStatus(state), "*");
}

/** Adds the policy, then true when the browser reports that it blocked the probe address. */
function applyPolicy(policy: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      document.removeEventListener("securitypolicyviolation", onViolation);
      resolve(ok);
    };
    const onViolation = (event: Event): void => {
      const blocked = (event as SecurityPolicyViolationEvent).blockedURI ?? "";
      if (blocked.includes("csp-probe.invalid")) finish(true);
    };
    const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
    document.addEventListener("securitypolicyviolation", onViolation);
    const meta = document.createElement("meta");
    meta.httpEquiv = "Content-Security-Policy";
    meta.content = policy;
    document.head.append(meta);
    const probe = new Image();
    probe.src = POLICY_PROBE_ADDRESS;
  });
}

let used = false;

window.addEventListener("message", (event: MessageEvent) => {
  // Opaque origin: event.origin proves nothing. Only the page that holds this frame may send the page.
  if (window.parent === window || event.source !== window.parent || used) return;
  const message = parseToFrame(event.data);
  if (message === null) return;
  used = true;
  void applyPolicy(message.csp).then((applied) => {
    if (!applied) {
      post("refused");
      return;
    }
    document.open();
    document.write(message.html);
    document.close();
    post("shown");
  });
});

post("ready");
