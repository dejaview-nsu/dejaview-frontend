import { useUnit } from "effector-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/shared/ui";

import { loadSmartCaptcha } from "../lib/smart-captcha";
import { type LoginCaptchaModel } from "../model/captcha";

export const LoginCaptcha = ({ model }: { model: LoginCaptchaModel }) => {
  const { challenge, required, tokenChanged } = useUnit({
    challenge: model.outputs.$challenge,
    required: model.outputs.$required,
    tokenChanged: model.inputs.tokenChanged,
  });

  return required ? <CaptchaWidget key={challenge} challenge={challenge} onToken={tokenChanged} /> : null;
};

const CaptchaWidget = ({
  challenge,
  onToken,
}: {
  challenge: number;
  onToken: (event: { challenge: number; token: string }) => void;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const sitekey = import.meta.env.VITE_SMARTCAPTCHA_SITE_KEY?.trim();

  useEffect(() => {
    const container = containerRef.current;
    if (!sitekey || !container) return;

    let active = true;
    let destroy: (() => void) | undefined;

    const updateToken = (token: string) => {
      if (active) onToken({ challenge, token });
    };

    const showError = () => {
      if (!active) return;

      updateToken("");
      active = false;
      setFailed(true);
    };

    loadSmartCaptcha()
      .then((api) => {
        if (!active) return;

        const widget = api.render(container, { sitekey, hl: "ru", callback: updateToken });
        destroy = () => api.destroy(widget);
        api.subscribe(widget, "token-expired", () => updateToken(""));
        api.subscribe(widget, "network-error", showError);
        api.subscribe(widget, "javascript-error", showError);
      })
      .catch(showError);

    return () => {
      active = false;
      destroy?.();
    };
  }, [attempt, challenge, onToken, sitekey]);

  return (
    <div aria-label="Проверка SmartCaptcha" role="group">
      <div ref={containerRef} className={failed || !sitekey ? "hidden" : "min-h-16"} />
      {(failed || !sitekey) && (
        <div className="flex flex-col items-start gap-2 text-sm text-error-text">
          <p role="status">
            Не удалось загрузить проверку.{" "}
            {sitekey ? "Проверьте подключение и повторите попытку." : "Обратитесь в службу поддержки."}
          </p>
          {sitekey && (
            <Button
              type="button"
              onPress={() => {
                setFailed(false);
                setAttempt((previous) => previous + 1);
              }}
            >
              Повторить проверку
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
