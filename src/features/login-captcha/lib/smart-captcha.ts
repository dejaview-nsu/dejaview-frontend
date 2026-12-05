type SmartCaptcha = {
  render: (container: HTMLElement, options: { sitekey: string; hl: "ru"; callback: (token: string) => void }) => number;
  destroy: (widget: number) => void;
  subscribe: (
    widget: number,
    event: "token-expired" | "network-error" | "javascript-error",
    callback: () => void,
  ) => () => void;
};

declare global {
  interface Window {
    smartCaptcha?: SmartCaptcha;
    onDejaViewSmartCaptchaReady?: () => void;
  }
}

let loading: Promise<SmartCaptcha> | undefined;

export const loadSmartCaptcha = (): Promise<SmartCaptcha> => {
  if (window.smartCaptcha) return Promise.resolve(window.smartCaptcha);
  if (loading) return loading;

  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      delete window.onDejaViewSmartCaptchaReady;
      loading = undefined;
      reject(new Error("SmartCaptcha unavailable"));
    };
    const timeout = window.setTimeout(fail, 15000);

    window.onDejaViewSmartCaptchaReady = () => {
      if (!window.smartCaptcha) return fail();

      window.clearTimeout(timeout);
      script.onerror = null;
      delete window.onDejaViewSmartCaptchaReady;
      resolve(window.smartCaptcha);
    };
    script.async = true;
    script.src = "https://smartcaptcha.cloud.yandex.ru/captcha.js?render=onload&onload=onDejaViewSmartCaptchaReady";
    script.onerror = fail;
    document.head.append(script);
  });

  return loading;
};
