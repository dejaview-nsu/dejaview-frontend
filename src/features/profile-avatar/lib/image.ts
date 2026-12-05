export const MIN_SIDE = 200;
export const MAX_SIDE = 1024;
export const MAX_BYTES = 5 * 1024 * 1024;

export const AVATAR_ERRORS = {
  UNSUPPORTED_FORMAT: "Неподдерживаемый формат файла. Пожалуйста, загрузите изображение в формате JPG или PNG.",
  FILE_TOO_LARGE: "Файл слишком большой. Максимальный размер — 5 МБ.",
  INVALID_IMAGE_DIMENSIONS:
    "Неподходящее разрешение. Минимальное разрешение — 200x200 пикселей, максимальное — 1024x1024 пикселя.",
  FILE_CORRUPTED: "Не удалось прочитать изображение. Загрузите другой файл.",
} as const;

export type AvatarImage = { file: File; width: number; height: number };
export type Crop = { x: number; y: number; side: number };
export type Corner = "nw" | "ne" | "sw" | "se";
type Size = Pick<AvatarImage, "width" | "height">;

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const jpegSignature = [255, 216, 255];

export const validateAvatar = async (file: File): Promise<AvatarImage> => {
  if (file.size > MAX_BYTES) throw new Error(AVATAR_ERRORS.FILE_TOO_LARGE);

  const header = new Uint8Array(await file.slice(0, pngSignature.length).arrayBuffer());
  const matches = (signature: number[]) => signature.every((byte, index) => byte === header[index]);
  const type = matches(pngSignature) ? "image/png" : matches(jpegSignature) ? "image/jpeg" : null;

  if (!type) throw new Error(AVATAR_ERRORS.UNSUPPORTED_FORMAT);

  const image = file.type === type ? file : new File([file], file.name, { type });
  const bitmap = await createImageBitmap(image).catch(() => {
    throw new Error(AVATAR_ERRORS.FILE_CORRUPTED);
  });
  const { width, height } = bitmap;

  bitmap.close();

  if ([width, height].some((side) => side < MIN_SIDE || side > MAX_SIDE)) {
    throw new Error(AVATAR_ERRORS.INVALID_IMAGE_DIMENSIONS);
  }

  return { file: image, width, height };
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

export const initialCrop = ({ width, height }: Size): Crop => {
  if (width === height) return { x: 0, y: 0, side: width };

  const side = Math.max(MIN_SIDE, Math.round(Math.min(width, height) * 0.83));

  return { x: Math.round((width - side) / 2), y: Math.round((height - side) / 2), side };
};

export const moveCrop = (crop: Crop, { width, height }: Size, dx: number, dy: number): Crop => ({
  ...crop,
  x: clamp(crop.x + dx, 0, width - crop.side),
  y: clamp(crop.y + dy, 0, height - crop.side),
});

export const resizeCrop = (crop: Crop, { width, height }: Size, corner: Corner, delta: number): Crop => {
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  const anchorX = west ? crop.x + crop.side : crop.x;
  const anchorY = north ? crop.y + crop.side : crop.y;
  const limit = Math.min(west ? anchorX : width - anchorX, north ? anchorY : height - anchorY);
  const side = clamp(crop.side + delta, MIN_SIDE, limit);

  return { x: west ? anchorX - side : anchorX, y: north ? anchorY - side : anchorY, side };
};

export const cropAvatar = async ({ file }: AvatarImage, { x, y, side }: Crop): Promise<File> => {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");

  canvas.width = side;
  canvas.height = side;

  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error(AVATAR_ERRORS.FILE_CORRUPTED);

    context.drawImage(bitmap, x, y, side, side, 0, 0, side, side);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, 0.92));
    if (!blob) throw new Error(AVATAR_ERRORS.FILE_CORRUPTED);
    if (blob.size > MAX_BYTES) throw new Error(AVATAR_ERRORS.FILE_TOO_LARGE);

    return new File([blob], file.name, { type: blob.type });
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
};
