export type AwakeState = "pending" | "active" | "paused" | "denied" | "unsupported";

export function maintainScreen(report: (state: AwakeState) => void) {
  let lock: WakeLockSentinel | null = null;
  let closed = false, inFlight = false, hidden = false;
  let delay = 2500;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const visible = () => !hidden && document.visibilityState === "visible";
  function retryLater() {
    clearTimeout(timer);
    if (!closed && visible()) {
      timer = setTimeout(acquire, delay);
      delay = Math.min(delay * 2, 30000);
    }
  }
  function release() {
    const old = lock;
    lock = null;
    if (old && !old.released) void old.release().catch(()=>{});
  }
  async function acquire() {
    if (closed || inFlight || !visible() || (lock && !lock.released)) return;
    if (!navigator.wakeLock?.request) { report("unsupported"); return; }
    clearTimeout(timer);
    inFlight = true;
    try {
      const current = await navigator.wakeLock.request("screen");
      if (closed || !visible()) {
        void current.release().catch(()=>{});
        return;
      }
      if (current.released) {report("denied");retryLater();return;}
      lock = current;
      current.addEventListener("release", () => {
        if (closed || lock !== current) return;
        lock = null;
        report(visible() ? "denied" : "paused");
        retryLater();
      }, {once:true});
      delay = 2500;
      report("active");
    } catch {
      if (!closed && visible()) {report("denied");retryLater();}
    } finally { inFlight = false; }
  }
  function refresh() {
    if (closed) return;
    if (!visible()) {
      clearTimeout(timer); release(); report("paused");
    } else {
      if (!lock || lock.released) report("pending");
      void acquire();
    }
  }
  function hide(){hidden=true;refresh();}
  function show(){hidden=false;refresh();}
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("pageshow",show);
  window.addEventListener("pagehide",hide);
  window.addEventListener("focus",refresh);
  refresh();
  return {
    retry:refresh,
    stop(){
      closed=true;clearTimeout(timer);release();
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("pageshow",show);
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("focus",refresh);
    }
  };
}
