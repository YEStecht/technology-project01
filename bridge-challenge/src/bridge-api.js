// Vite alone may serve an HTML fallback or a bare 404 for Netlify Functions.
export async function bridgeRequest(input, { token, signal, fetcher = fetch, timeout = 20000 } = {}) {
  // Support classroom browsers which lack AbortSignal.any or AbortSignal.timeout.
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, timeout);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    if (signal?.aborted) cancel();
    const response = await fetcher("/.netlify/functions/bridge-auth", {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(input), signal: controller.signal
    });
    let data;
    try { data = await response.json(); }
    catch (error) {
      if (controller.signal.aborted) throw error;
    }
    const valid = data && typeof data === "object" && !Array.isArray(data);
    if (!response.ok || !valid) {
      const missing = [404, 405].includes(response.status) || response.ok;
      const code = valid && typeof data.error === "string" ? data.error :
        missing ? "function-missing" : "unavailable";
      throw Object.assign(Error("Bridge API request failed"), { code, status: response.status });
    }
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export function serviceNotice(error) {
  if (error?.code === "function-missing") return "수업 서버를 찾을 수 없습니다. Netlify Functions 실행과 경로를 확인해 주세요.";
  if (error?.code === "service-not-configured") return "수업 서버 설정이 필요합니다. 관리자에게 문의해 주세요.";
  if (error?.status === 503) return "수업 서버를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.";
  if (error?.status === 429) return "요청이 많습니다. 잠시 후 다시 시도해 주세요.";
  return "";
}
