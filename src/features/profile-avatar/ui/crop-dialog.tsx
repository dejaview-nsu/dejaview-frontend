import { useUnit } from "effector-react";
import { X } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";

import { cn } from "@/shared/lib/cn";
import { Alert, Button } from "@/shared/ui";

import { type AvatarImage, type Corner, type Crop, initialCrop, moveCrop, resizeCrop } from "../lib/image";
import { $$profileAvatar } from "../model/avatar";

const handles = [
  {
    corner: "nw",
    label: "верхний левый",
    position: "top-0 left-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
  },
  {
    corner: "ne",
    label: "верхний правый",
    position: "top-0 right-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
  },
  {
    corner: "sw",
    label: "нижний левый",
    position: "bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize",
  },
  {
    corner: "se",
    label: "нижний правый",
    position: "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize",
  },
] as const;

const arrowOffsets: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowRight: [1, 0],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
};

type Drag = { pointerId: number; x: number; y: number; crop: Crop; scale: number; corner?: Corner };

const CropControls = ({
  image,
  disabled,
  onCropChanged,
}: {
  image: AvatarImage;
  disabled: boolean;
  onCropChanged: (crop: Crop) => void;
}) => {
  const [url, setUrl] = useState<string>();
  const [crop, setCrop] = useState(() => initialCrop(image));
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(null);

  useEffect(() => {
    const source = URL.createObjectURL(image.file);
    setUrl(source);

    return () => URL.revokeObjectURL(source);
  }, [image]);

  const change = (next: Crop) => {
    setCrop(next);
    onCropChanged(next);
  };

  const start = (event: PointerEvent<HTMLButtonElement>, corner?: Corner) => {
    const width = viewport.current?.getBoundingClientRect().width;
    if (!width || disabled || drag.current || event.button !== 0) return;

    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      crop,
      scale: image.width / width,
      corner,
    };
  };

  const move = (event: PointerEvent) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId || disabled) return;

    const dx = (event.clientX - active.x) * active.scale;
    const dy = (event.clientY - active.y) * active.scale;
    if (!active.corner) {
      change(moveCrop(active.crop, image, dx, dy));
      return;
    }

    const horizontal = active.corner.endsWith("w") ? -dx : dx;
    const vertical = active.corner.startsWith("n") ? -dy : dy;
    change(resizeCrop(active.crop, image, active.corner, (horizontal + vertical) / 2));
  };

  const stop = (event: PointerEvent) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };

  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, corner?: Corner) => {
    const offset = arrowOffsets[event.key];
    if (!offset) return;

    event.preventDefault();
    const step = event.shiftKey ? 20 : 5;
    const [dx, dy] = offset;

    if (corner) {
      const direction = (corner.endsWith("w") ? -dx : dx) + (corner.startsWith("n") ? -dy : dy);
      change(resizeCrop(crop, image, corner, direction * step));
    } else {
      change(moveCrop(crop, image, dx * step, dy * step));
    }
  };

  const style = {
    left: `${(crop.x / image.width) * 100}%`,
    top: `${(crop.y / image.height) * 100}%`,
    width: `${(crop.side / image.width) * 100}%`,
    height: `${(crop.side / image.height) * 100}%`,
  };

  return (
    <div
      ref={viewport}
      className="relative mx-auto w-fit max-w-full select-none"
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    >
      <img
        src={url}
        width={image.width}
        height={image.height}
        alt="Исходная фотография"
        draggable={false}
        className="block h-auto max-h-[45dvh] w-auto max-w-full object-contain"
      />
      {url && (
        <div className="absolute inset-0 overflow-hidden">
          <div style={style} className="absolute border border-card shadow-[0_0_0_100vmax_rgb(36_24_18/55%)]">
            <button
              type="button"
              aria-label="Переместить область обрезки"
              aria-describedby="avatar-crop-help"
              disabled={disabled}
              onPointerDown={(event) => start(event)}
              onKeyDown={(event) => keyDown(event)}
              className="absolute inset-0 size-full cursor-move touch-none rounded-full border border-dashed border-card focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-gold"
            />
            {handles.map(({ corner, label, position }) => (
              <button
                key={corner}
                type="button"
                aria-label={`Изменить размер области обрезки, ${label} угол`}
                aria-describedby="avatar-crop-help"
                disabled={disabled}
                onPointerDown={(event) => start(event, corner)}
                onKeyDown={(event) => keyDown(event, corner)}
                className={cn(
                  "absolute z-10 grid size-8 touch-none place-items-center focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand-gold",
                  position,
                )}
              >
                <span aria-hidden="true" className="size-3.5 border-2 border-border-strong bg-card" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const CropForm = ({
  image,
  pending,
  error,
  cancel,
  confirm,
}: {
  image: AvatarImage;
  pending: boolean;
  error: string | null;
  cancel: () => void;
  confirm: (crop: Crop) => void;
}) => {
  const crop = useRef(initialCrop(image));

  return (
    <Dialog aria-busy={pending} className="flex flex-col gap-4 px-8 py-6 outline-none sm:gap-8 sm:px-7.5 sm:py-10">
      <div className="flex items-center justify-between gap-2">
        <Heading slot="title" className="font-heading text-2xl font-bold">
          Обрезка фото
        </Heading>
        <Button
          variant="brand-control"
          aria-label="Закрыть"
          isDisabled={pending}
          onPress={cancel}
          className="size-11 shrink-0 text-ink hover:text-link max-sm:justify-end max-sm:pr-1"
        >
          <X size={20} aria-hidden="true" />
        </Button>
      </div>

      <CropControls image={image} disabled={pending} onCropChanged={(value) => (crop.current = value)} />

      <p className="text-[13px] leading-5 text-ink sm:text-base sm:leading-relaxed sm:text-muted">
        Перетащи рамку, чтобы выбрать область. Потяни за угол, чтобы изменить размер
      </p>
      <p id="avatar-crop-help" className="sr-only">
        Используйте стрелки для перемещения рамки или изменения размера выбранным углом. Удерживайте Shift для большего
        шага.
      </p>

      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid grid-cols-2 gap-3 sm:gap-2.5">
        <Button variant="brand-secondary" className="min-w-0 px-1" isDisabled={pending} onPress={cancel}>
          Отмена
        </Button>
        <Button variant="brand" className="min-w-0 px-1" isDisabled={pending} onPress={() => confirm(crop.current)}>
          {pending ? "Сохраняем…" : "Сохранить"}
        </Button>
      </div>
    </Dialog>
  );
};

export const AvatarCropDialog = () => {
  const { image, pending, error, cancel, confirm } = useUnit({
    image: $$profileAvatar.outputs.$draft,
    pending: $$profileAvatar.outputs.$pending,
    error: $$profileAvatar.outputs.$error,
    cancel: $$profileAvatar.inputs.cropCancelled,
    confirm: $$profileAvatar.inputs.cropConfirmed,
  });

  return (
    <ModalOverlay
      isOpen={image !== null}
      isDismissable={!pending}
      isKeyboardDismissDisabled={pending}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-header/60 px-4 py-6 font-body"
    >
      <Modal className="w-full max-w-140 border-2 border-border-strong bg-card text-ink shadow-hard-xl outline-none">
        {image && <CropForm image={image} pending={pending} error={error} cancel={cancel} confirm={confirm} />}
      </Modal>
    </ModalOverlay>
  );
};
